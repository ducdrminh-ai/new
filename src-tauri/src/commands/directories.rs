use std::sync::Arc;

use chrono::Utc;
use serde::Serialize;
use tauri::Emitter;

use crate::db::directories::{
    delete_directory_preserving_notes, get_directory, insert_directory, list_directories,
    normalize_exclusions, set_directory_paused,
    update_directory_exclusions as persist_directory_exclusions, update_directory_scan_status,
    validate_directory_path, IndexedDirectory,
};
use crate::db::files::{get_index_stats, IndexStats};
use crate::error::AppError;
use crate::indexer::exclusions::ExclusionMatcher;
use crate::state::{spawn_directory_scan, AppState, IndexJobHandle, IndexingStatusEvent};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct IndexingOverview {
    pub directories: Vec<IndexedDirectory>,
    pub stats: IndexStats,
    pub active_job_ids: Vec<String>,
}

#[tauri::command]
pub fn list_indexed_directories(
    state: tauri::State<'_, AppState>,
) -> Result<Vec<IndexedDirectory>, AppError> {
    state.db.with_conn(list_directories)
}

#[tauri::command]
pub fn get_indexing_overview(
    state: tauri::State<'_, AppState>,
) -> Result<IndexingOverview, AppError> {
    let (directories, stats) = state.db.with_conn(|conn| {
        let dirs = list_directories(conn)?;
        let st = get_index_stats(conn)?;
        Ok((dirs, st))
    })?;
    let active_job_ids = state.active_job_ids()?;

    Ok(IndexingOverview {
        directories,
        stats,
        active_job_ids,
    })
}

#[tauri::command]
pub fn add_indexed_directory(
    app: tauri::AppHandle,
    state: tauri::State<'_, AppState>,
    path: String,
    exclusions: Option<Vec<String>>,
) -> Result<IndexedDirectory, AppError> {
    let canonical = validate_directory_path(&path)?;
    if let Some(ref patterns) = exclusions {
        let normalized = normalize_exclusions(patterns.clone());
        let _ = ExclusionMatcher::new(&normalized)?;
    }

    let inserted = state
        .db
        .with_conn(|conn| insert_directory(conn, &canonical, exclusions))?;

    if let Ok(mut watcher) = state.watcher.lock() {
        if let Err(err) = watcher.watch_directory(&inserted) {
            let msg = format!("Watcher registration failed: {err}");
            let _ = state.db.with_conn(|conn| {
                update_directory_scan_status(conn, &inserted.id, "error", None, Some(&msg))
            });
        }
    }

    spawn_directory_scan(
        app,
        state.db.clone(),
        inserted.clone(),
        Arc::clone(&state.active_jobs),
    )?;

    state.db.with_conn(|conn| get_directory(conn, &inserted.id))
}

#[tauri::command]
pub fn remove_indexed_directory(
    app: tauri::AppHandle,
    state: tauri::State<'_, AppState>,
    id: String,
) -> Result<(), AppError> {
    let _ = state.cancel_directory_jobs(&id);
    if let Ok(mut watcher) = state.watcher.lock() {
        let _ = watcher.unwatch_directory(&id);
    }

    state
        .db
        .with_conn_mut(|conn| delete_directory_preserving_notes(conn, &id))?;

    let remaining = state.active_job_ids().map(|ids| ids.len()).unwrap_or(0);
    let _ = app.emit(
        "indexer:status",
        IndexingStatusEvent {
            status: if remaining > 0 {
                "scanning".to_string()
            } else {
                "idle".to_string()
            },
            active_jobs: remaining,
            directory_id: Some(id),
            last_completed_at: Some(Utc::now().to_rfc3339()),
            error: None,
        },
    );

    Ok(())
}

#[tauri::command]
pub fn toggle_directory_pause(
    app: tauri::AppHandle,
    state: tauri::State<'_, AppState>,
    id: String,
    paused: bool,
) -> Result<IndexedDirectory, AppError> {
    if paused {
        let _ = state.cancel_directory_jobs(&id);
    }

    let updated = state
        .db
        .with_conn(|conn| set_directory_paused(conn, &id, paused))?;

    if let Ok(mut watcher) = state.watcher.lock() {
        if let Err(err) = watcher.refresh_directory(&updated) {
            let msg = format!("Watcher update failed: {err}");
            let _ = state.db.with_conn(|conn| {
                update_directory_scan_status(conn, &updated.id, "error", None, Some(&msg))
            });
        }
    }

    if !paused {
        spawn_directory_scan(
            app,
            state.db.clone(),
            updated.clone(),
            Arc::clone(&state.active_jobs),
        )?;
    }

    state.db.with_conn(|conn| get_directory(conn, &updated.id))
}

#[tauri::command]
pub fn update_directory_exclusions(
    app: tauri::AppHandle,
    state: tauri::State<'_, AppState>,
    id: String,
    exclusions: Vec<String>,
    reindex: Option<bool>,
) -> Result<IndexedDirectory, AppError> {
    let normalized = normalize_exclusions(exclusions);
    let _ = ExclusionMatcher::new(&normalized)?;

    let updated = state
        .db
        .with_conn(|conn| persist_directory_exclusions(conn, &id, normalized))?;

    if let Ok(mut watcher) = state.watcher.lock() {
        let _ = watcher.refresh_directory(&updated);
    }

    if reindex.unwrap_or(true) && !updated.is_paused {
        spawn_directory_scan(
            app,
            state.db.clone(),
            updated.clone(),
            Arc::clone(&state.active_jobs),
        )?;
    }

    state.db.with_conn(|conn| get_directory(conn, &updated.id))
}

#[tauri::command]
pub fn trigger_reindex(
    app: tauri::AppHandle,
    state: tauri::State<'_, AppState>,
    directory_id: Option<String>,
) -> Result<Vec<IndexJobHandle>, AppError> {
    let targets = match directory_id {
        Some(id) => {
            let dir = state.db.with_conn(|conn| get_directory(conn, &id))?;
            if dir.is_paused {
                return Err(AppError::InvalidInput(format!(
                    "Directory '{}' is paused. Resume it before re-indexing.",
                    dir.label
                )));
            }
            vec![dir]
        }
        None => state
            .db
            .with_conn(list_directories)?
            .into_iter()
            .filter(|d| !d.is_paused)
            .collect(),
    };

    let mut handles = Vec::with_capacity(targets.len());
    for dir in targets {
        let handle = spawn_directory_scan(
            app.clone(),
            state.db.clone(),
            dir,
            Arc::clone(&state.active_jobs),
        )?;
        handles.push(handle);
    }
    Ok(handles)
}

#[tauri::command]
pub fn cancel_indexing(
    state: tauri::State<'_, AppState>,
    job_id: Option<String>,
) -> Result<usize, AppError> {
    state.cancel_job(job_id.as_deref())
}
