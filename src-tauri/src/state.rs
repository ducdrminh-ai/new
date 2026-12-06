use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;

use chrono::Utc;
use serde::Serialize;
use tauri::{AppHandle, Emitter};
use uuid::Uuid;

use crate::db::directories::{update_directory_scan_status, IndexedDirectory};
use crate::db::Database;
use crate::error::AppError;
use crate::indexer::scanner::scan_directory;
use crate::watcher::WatcherManager;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct IndexJobHandle {
    pub job_id: String,
    pub directory_id: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct IndexingStatusEvent {
    pub status: String,
    pub active_jobs: usize,
    pub directory_id: Option<String>,
    pub last_completed_at: Option<String>,
    pub error: Option<String>,
}

pub struct ActiveIndexJob {
    pub job_id: String,
    pub directory_id: String,
    pub cancel: Arc<AtomicBool>,
}

pub struct AppState {
    pub db: Database,
    pub watcher: Mutex<WatcherManager>,
    pub active_jobs: Arc<Mutex<HashMap<String, ActiveIndexJob>>>,
}

impl AppState {
    pub fn new(db: Database, watcher: WatcherManager) -> Self {
        Self {
            db,
            watcher: Mutex::new(watcher),
            active_jobs: Arc::new(Mutex::new(HashMap::new())),
        }
    }

    pub fn active_job_ids(&self) -> Result<Vec<String>, AppError> {
        let guard = self
            .active_jobs
            .lock()
            .map_err(|err| AppError::LockPoisoned(err.to_string()))?;
        Ok(guard.keys().cloned().collect())
    }

    pub fn cancel_directory_jobs(&self, directory_id: &str) -> Result<usize, AppError> {
        let guard = self
            .active_jobs
            .lock()
            .map_err(|err| AppError::LockPoisoned(err.to_string()))?;
        let mut count = 0usize;
        for job in guard.values() {
            if job.directory_id == directory_id {
                job.cancel.store(true, Ordering::Relaxed);
                count += 1;
            }
        }
        Ok(count)
    }

    pub fn cancel_job(&self, job_id: Option<&str>) -> Result<usize, AppError> {
        let guard = self
            .active_jobs
            .lock()
            .map_err(|err| AppError::LockPoisoned(err.to_string()))?;
        let mut count = 0usize;
        for job in guard.values() {
            if job_id.is_none_or(|target| job.job_id == target) {
                job.cancel.store(true, Ordering::Relaxed);
                count += 1;
            }
        }
        Ok(count)
    }
}

pub fn spawn_directory_scan(
    app: AppHandle,
    db: Database,
    directory: IndexedDirectory,
    active_jobs: Arc<Mutex<HashMap<String, ActiveIndexJob>>>,
) -> Result<IndexJobHandle, AppError> {
    {
        let guard = active_jobs
            .lock()
            .map_err(|err| AppError::LockPoisoned(err.to_string()))?;
        if let Some(existing) = guard.values().find(|job| job.directory_id == directory.id) {
            return Ok(IndexJobHandle {
                job_id: existing.job_id.clone(),
                directory_id: directory.id,
            });
        }
    }

    let job_id = Uuid::new_v4().to_string();
    let cancel = Arc::new(AtomicBool::new(false));
    let directory_id = directory.id.clone();

    let active_count = {
        let mut guard = active_jobs
            .lock()
            .map_err(|err| AppError::LockPoisoned(err.to_string()))?;
        guard.insert(
            job_id.clone(),
            ActiveIndexJob {
                job_id: job_id.clone(),
                directory_id: directory_id.clone(),
                cancel: Arc::clone(&cancel),
            },
        );
        guard.len()
    };

    let _ = app.emit(
        "indexer:status",
        IndexingStatusEvent {
            status: "scanning".to_string(),
            active_jobs: active_count,
            directory_id: Some(directory_id.clone()),
            last_completed_at: None,
            error: None,
        },
    );

    let handle = IndexJobHandle {
        job_id: job_id.clone(),
        directory_id: directory_id.clone(),
    };

    thread::Builder::new()
        .name(format!("filepilot-scan-{}", &job_id[..8]))
        .spawn(move || {
            let app_progress = app.clone();
            let jid_progress = job_id.clone();

            let result = scan_directory(&db, &directory, &jid_progress, &cancel, |evt| {
                let _ = app_progress.emit("indexer:progress", evt);
            });

            let error_msg = match result {
                Ok(_) => None,
                Err(err) => {
                    let msg = err.to_string();
                    let _ = db.with_conn(|conn| {
                        update_directory_scan_status(conn, &directory.id, "error", None, Some(&msg))
                    });
                    Some(msg)
                }
            };

            let remaining = if let Ok(mut guard) = active_jobs.lock() {
                guard.remove(&job_id);
                guard.len()
            } else {
                0
            };

            let status = if error_msg.is_some() {
                "error"
            } else if remaining > 0 {
                "scanning"
            } else {
                "idle"
            };

            let _ = app.emit(
                "indexer:status",
                IndexingStatusEvent {
                    status: status.to_string(),
                    active_jobs: remaining,
                    directory_id: Some(directory_id),
                    last_completed_at: Some(Utc::now().to_rfc3339()),
                    error: error_msg,
                },
            );
        })
        .map_err(AppError::Io)?;

    Ok(handle)
}
