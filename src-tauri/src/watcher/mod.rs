use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::atomic::AtomicBool;
use std::sync::mpsc::{self, RecvTimeoutError};
use std::sync::{Arc, Mutex};
use std::thread::{self, JoinHandle};
use std::time::{Duration, Instant};

use notify::{Config, Event, RecommendedWatcher, RecursiveMode, Watcher};
use serde::Serialize;

use crate::db::directories::{update_directory_scan_status, IndexedDirectory};
use crate::db::Database;
use crate::error::AppError;
use crate::indexer::exclusions::ExclusionMatcher;
use crate::indexer::scanner::{scan_directory, sync_single_path, SinglePathChange};

const DEBOUNCE_WINDOW: Duration = Duration::from_millis(250);
const MAX_BATCH_AGE: Duration = Duration::from_millis(1000);

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FsChangedEvent {
    pub directory_id: String,
    pub added: u64,
    pub updated: u64,
    pub moved: u64,
    pub marked_missing: u64,
}

pub type ChangeCallback = Arc<dyn Fn(FsChangedEvent) + Send + Sync>;

#[derive(Clone)]
struct WatchedEntry {
    directory: IndexedDirectory,
    root_path: PathBuf,
    matcher: ExclusionMatcher,
}

pub struct WatcherManager {
    watcher: Option<RecommendedWatcher>,
    watched: Arc<Mutex<HashMap<String, WatchedEntry>>>,
    worker: Option<JoinHandle<()>>,
}

impl WatcherManager {
    pub fn new(db: Database, on_change: Option<ChangeCallback>) -> Result<Self, AppError> {
        let (tx, rx) = mpsc::channel::<notify::Result<Event>>();
        let watcher = RecommendedWatcher::new(
            move |res| {
                let _ = tx.send(res);
            },
            Config::default(),
        )
        .map_err(|err| AppError::Watcher(err.to_string()))?;

        let watched = Arc::new(Mutex::new(HashMap::<String, WatchedEntry>::new()));
        let watched_for_worker = Arc::clone(&watched);

        let worker = thread::Builder::new()
            .name("filepilot-fs-watcher".to_string())
            .spawn(move || {
                run_debounce_loop(rx, db, watched_for_worker, on_change);
            })
            .map_err(AppError::Io)?;

        Ok(Self {
            watcher: Some(watcher),
            watched,
            worker: Some(worker),
        })
    }

    pub fn watch_directory(&mut self, directory: &IndexedDirectory) -> Result<(), AppError> {
        if directory.is_paused {
            return self.unwatch_directory(&directory.id);
        }

        let root_path = PathBuf::from(&directory.path);
        if !root_path.exists() || !root_path.is_dir() {
            return Err(AppError::NotFound(format!(
                "Cannot watch missing directory: {}",
                directory.path
            )));
        }

        let matcher = ExclusionMatcher::new(&directory.exclusions)?;

        // Register in watched map first so early events can resolve the root.
        {
            let mut guard = self
                .watched
                .lock()
                .map_err(|err| AppError::LockPoisoned(err.to_string()))?;
            guard.insert(
                directory.id.clone(),
                WatchedEntry {
                    directory: directory.clone(),
                    root_path: root_path.clone(),
                    matcher,
                },
            );
        }

        if let Some(watcher) = self.watcher.as_mut() {
            if let Err(err) = watcher.watch(&root_path, RecursiveMode::Recursive) {
                let mut guard = self
                    .watched
                    .lock()
                    .map_err(|e| AppError::LockPoisoned(e.to_string()))?;
                guard.remove(&directory.id);
                return Err(AppError::Watcher(err.to_string()));
            }
        }

        Ok(())
    }

    pub fn unwatch_directory(&mut self, directory_id: &str) -> Result<(), AppError> {
        let removed = {
            let mut guard = self
                .watched
                .lock()
                .map_err(|err| AppError::LockPoisoned(err.to_string()))?;
            guard.remove(directory_id)
        };

        if let Some(entry) = removed {
            if let Some(watcher) = self.watcher.as_mut() {
                let _ = watcher.unwatch(&entry.root_path);
            }
        }
        Ok(())
    }

    pub fn refresh_directory(&mut self, directory: &IndexedDirectory) -> Result<(), AppError> {
        self.unwatch_directory(&directory.id)?;
        if !directory.is_paused {
            self.watch_directory(directory)?;
        }
        Ok(())
    }

    pub fn sync_directories(&mut self, directories: &[IndexedDirectory], db: &Database) {
        for dir in directories {
            if dir.is_paused {
                continue;
            }
            if let Err(err) = self.watch_directory(dir) {
                let msg = format!("Watcher error: {err}");
                let _ = db.with_conn(|conn| {
                    update_directory_scan_status(conn, &dir.id, "error", None, Some(&msg))
                });
            }
        }
    }
}

impl Drop for WatcherManager {
    fn drop(&mut self) {
        // Dropping the watcher drops its mpsc::Sender, closing the channel so the worker exits.
        self.watcher.take();
        if let Some(handle) = self.worker.take() {
            let _ = handle.join();
        }
    }
}

fn find_matching_entry<'a>(
    entries: &'a HashMap<String, WatchedEntry>,
    path: &Path,
) -> Option<&'a WatchedEntry> {
    entries
        .values()
        .filter(|entry| path.starts_with(&entry.root_path))
        .max_by_key(|entry| entry.root_path.as_os_str().len())
}

fn run_debounce_loop(
    rx: mpsc::Receiver<notify::Result<Event>>,
    db: Database,
    watched: Arc<Mutex<HashMap<String, WatchedEntry>>>,
    on_change: Option<ChangeCallback>,
) {
    let mut pending_paths: HashMap<String, HashSet<PathBuf>> = HashMap::new();
    let mut rescan_dirs: HashSet<String> = HashSet::new();
    let mut batch_started: Option<Instant> = None;

    loop {
        let timeout = if batch_started.is_some() {
            DEBOUNCE_WINDOW
        } else {
            Duration::from_secs(60)
        };

        match rx.recv_timeout(timeout) {
            Ok(Ok(event)) => {
                if batch_started.is_none() {
                    batch_started = Some(Instant::now());
                }

                let entries_snapshot = match watched.lock() {
                    Ok(guard) => guard.clone(),
                    Err(_) => break,
                };

                if event.need_rescan() {
                    for path in &event.paths {
                        if let Some(entry) = find_matching_entry(&entries_snapshot, path) {
                            if !entry.directory.is_paused {
                                rescan_dirs.insert(entry.directory.id.clone());
                            }
                        }
                    }
                    if event.paths.is_empty() {
                        for entry in entries_snapshot.values() {
                            if !entry.directory.is_paused {
                                rescan_dirs.insert(entry.directory.id.clone());
                            }
                        }
                    }
                } else {
                    for path in event.paths {
                        if let Some(entry) = find_matching_entry(&entries_snapshot, &path) {
                            if entry.directory.is_paused {
                                continue;
                            }
                            if entry.matcher.is_excluded(&entry.root_path, &path) {
                                continue;
                            }
                            pending_paths
                                .entry(entry.directory.id.clone())
                                .or_default()
                                .insert(path);
                        }
                    }
                }

                if batch_started.is_some_and(|start| start.elapsed() >= MAX_BATCH_AGE) {
                    flush_pending_changes(
                        &db,
                        &watched,
                        &mut pending_paths,
                        &mut rescan_dirs,
                        on_change.as_ref(),
                    );
                    batch_started = None;
                }
            }
            Ok(Err(_)) => {
                // Transient watcher error; continue listening.
            }
            Err(RecvTimeoutError::Timeout) => {
                if batch_started.is_some() {
                    flush_pending_changes(
                        &db,
                        &watched,
                        &mut pending_paths,
                        &mut rescan_dirs,
                        on_change.as_ref(),
                    );
                    batch_started = None;
                }
            }
            Err(RecvTimeoutError::Disconnected) => {
                if !pending_paths.is_empty() || !rescan_dirs.is_empty() {
                    flush_pending_changes(
                        &db,
                        &watched,
                        &mut pending_paths,
                        &mut rescan_dirs,
                        on_change.as_ref(),
                    );
                }
                break;
            }
        }
    }
}

fn flush_pending_changes(
    db: &Database,
    watched: &Arc<Mutex<HashMap<String, WatchedEntry>>>,
    pending_paths: &mut HashMap<String, HashSet<PathBuf>>,
    rescan_dirs: &mut HashSet<String>,
    on_change: Option<&ChangeCallback>,
) {
    let entries_snapshot = match watched.lock() {
        Ok(guard) => guard.clone(),
        Err(_) => return,
    };

    let cancel = AtomicBool::new(false);

    for dir_id in rescan_dirs.drain() {
        pending_paths.remove(&dir_id);
        let Some(entry) = entries_snapshot.get(&dir_id) else {
            continue;
        };
        if entry.directory.is_paused {
            continue;
        }
        if let Ok(summary) = scan_directory(db, &entry.directory, "watcher-rescan", &cancel, |_| {})
        {
            let total = summary.added + summary.updated + summary.moved + summary.marked_missing;
            if total > 0 {
                if let Some(cb) = on_change {
                    cb(FsChangedEvent {
                        directory_id: dir_id,
                        added: summary.added,
                        updated: summary.updated,
                        moved: summary.moved,
                        marked_missing: summary.marked_missing,
                    });
                }
            }
        }
    }

    for (dir_id, paths) in pending_paths.drain() {
        let Some(entry) = entries_snapshot.get(&dir_id) else {
            continue;
        };
        if entry.directory.is_paused {
            continue;
        }

        // If any newly added/moved subdirectory appeared, run incremental scan on the root
        // so nested files inside pasted folders are captured cleanly.
        let contains_new_dir = paths.iter().any(|p| {
            p != &entry.root_path
                && std::fs::symlink_metadata(p)
                    .is_ok_and(|m| m.is_dir() && !m.file_type().is_symlink())
        });

        if contains_new_dir {
            if let Ok(summary) =
                scan_directory(db, &entry.directory, "watcher-subdir", &cancel, |_| {})
            {
                let total =
                    summary.added + summary.updated + summary.moved + summary.marked_missing;
                if total > 0 {
                    if let Some(cb) = on_change {
                        cb(FsChangedEvent {
                            directory_id: dir_id,
                            added: summary.added,
                            updated: summary.updated,
                            moved: summary.moved,
                            marked_missing: summary.marked_missing,
                        });
                    }
                }
            }
            continue;
        }

        // Process existing files first so renames reconcile by inode before missing checks run.
        let mut sorted_paths: Vec<PathBuf> = paths.into_iter().collect();
        sorted_paths.sort_by_key(|p| i32::from(!p.exists()));

        let mut added = 0u64;
        let mut updated = 0u64;
        let mut moved = 0u64;
        let mut marked_missing = 0u64;

        for path in sorted_paths {
            if let Ok(change) = sync_single_path(db, &entry.directory, &path) {
                match change {
                    SinglePathChange::Added => added += 1,
                    SinglePathChange::Updated => updated += 1,
                    SinglePathChange::Moved => moved += 1,
                    SinglePathChange::Missing => marked_missing += 1,
                    SinglePathChange::Unchanged | SinglePathChange::Ignored => {}
                }
            }
        }

        if added + updated + moved + marked_missing > 0 {
            if let Some(cb) = on_change {
                cb(FsChangedEvent {
                    directory_id: dir_id,
                    added,
                    updated,
                    moved,
                    marked_missing,
                });
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use std::fs;
    use std::sync::atomic::AtomicBool;
    use std::sync::{Arc, Mutex};
    use std::time::{Duration, Instant};

    use rusqlite::params;
    use tempfile::tempdir;

    use super::{FsChangedEvent, WatcherManager};
    use crate::db::directories::{insert_directory, validate_directory_path};
    use crate::db::files::get_index_stats;
    use crate::db::Database;
    use crate::indexer::scanner::scan_directory;

    #[test]
    fn watches_real_directory_for_creates_modifies_and_deletes() {
        let workspace = tempdir().unwrap();
        let root = workspace.path().join("watched");
        fs::create_dir_all(&root).unwrap();
        fs::write(root.join("initial.txt"), b"hello").unwrap();

        let db = Database::open_in_memory().unwrap();
        let canonical = validate_directory_path(root.to_str().unwrap()).unwrap();
        let dir = db
            .with_conn(|conn| insert_directory(conn, &canonical, None))
            .unwrap();
        scan_directory(&db, &dir, "init", &AtomicBool::new(false), |_| {}).unwrap();

        let events = Arc::new(Mutex::new(Vec::<FsChangedEvent>::new()));
        let events_cb = Arc::clone(&events);
        let mut manager = WatcherManager::new(
            db.clone(),
            Some(Arc::new(move |evt| {
                events_cb.lock().unwrap().push(evt);
            })),
        )
        .unwrap();
        manager.watch_directory(&dir).unwrap();

        // Give inotify a moment to settle, then create a live file + an excluded temp file.
        std::thread::sleep(Duration::from_millis(80));
        fs::create_dir_all(root.join("node_modules")).unwrap();
        fs::write(root.join("node_modules/skip.js"), b"ignored").unwrap();
        fs::write(root.join("live.md"), b"# Live Note").unwrap();

        let deadline = Instant::now() + Duration::from_secs(5);
        while Instant::now() < deadline {
            let stats = db.with_conn(get_index_stats).unwrap();
            if stats.active_files_count == 2 {
                break;
            }
            std::thread::sleep(Duration::from_millis(80));
        }

        let stats_after_create = db.with_conn(get_index_stats).unwrap();
        assert_eq!(stats_after_create.active_files_count, 2);

        // Delete live.md -> watcher marks it missing without deleting the row.
        fs::remove_file(root.join("live.md")).unwrap();

        let deadline_del = Instant::now() + Duration::from_secs(5);
        while Instant::now() < deadline_del {
            let stats = db.with_conn(get_index_stats).unwrap();
            if stats.missing_files_count == 1 {
                break;
            }
            std::thread::sleep(Duration::from_millis(80));
        }

        let stats_after_delete = db.with_conn(get_index_stats).unwrap();
        assert_eq!(stats_after_delete.active_files_count, 1);
        assert_eq!(stats_after_delete.missing_files_count, 1);

        let live_status: String = db
            .with_conn(|conn| {
                conn.query_row(
                    "SELECT status FROM files WHERE name = 'live.md'",
                    params![],
                    |r| r.get(0),
                )
                .map_err(Into::into)
            })
            .unwrap();
        assert_eq!(live_status, "missing");
        assert!(!events.lock().unwrap().is_empty());
    }
}
