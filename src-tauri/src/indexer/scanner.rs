use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

use chrono::Utc;
use serde::Serialize;
use uuid::Uuid;
use walkdir::WalkDir;

use crate::db::directories::{update_directory_scan_status, IndexedDirectory};
use crate::db::files::{
    load_directory_file_snapshots, mark_files_missing, mark_path_missing, reconcile_moved_file,
    upsert_file_batch, ExistingFileSnapshot, FileStatus, FileUpsert,
};
use crate::db::Database;
use crate::error::AppError;
use crate::indexer::exclusions::ExclusionMatcher;
use crate::indexer::metadata::{
    compute_sampled_hash, extract_file_metadata, extract_indexable_text, ExtractedMetadata,
};

const BATCH_SIZE: usize = 250;
const PROGRESS_INTERVAL: Duration = Duration::from_millis(120);

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScanProgressEvent {
    pub job_id: String,
    pub directory_id: String,
    pub directory_label: String,
    pub scanned_files: u64,
    pub indexed_files: u64,
    pub skipped_files: u64,
    pub errors_count: u64,
    pub current_path: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScanSummary {
    pub directory_id: String,
    pub scanned_files: u64,
    pub added: u64,
    pub updated: u64,
    pub moved: u64,
    pub unchanged: u64,
    pub marked_missing: u64,
    pub errors_count: u64,
    pub cancelled: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SinglePathChange {
    Added,
    Updated,
    Moved,
    Missing,
    Unchanged,
    Ignored,
}

fn build_file_upsert(
    id: String,
    directory_id: &str,
    path: &Path,
    meta: ExtractedMetadata,
    now_iso: &str,
) -> FileUpsert {
    let content_hash = compute_sampled_hash(path, meta.size_bytes);
    let extracted_text = extract_indexable_text(path, meta.category, meta.size_bytes);
    let text_indexed_at = extracted_text.as_ref().map(|_| now_iso.to_string());

    FileUpsert {
        id,
        directory_id: directory_id.to_string(),
        path: meta.path,
        parent_dir: meta.parent_dir,
        name: meta.name,
        stem: meta.stem,
        extension: meta.extension,
        category: meta.category,
        mime_type: meta.mime_type,
        size_bytes: meta.size_bytes,
        created_at: meta.created_at,
        modified_at: meta.modified_at,
        last_indexed_at: now_iso.to_string(),
        content_hash,
        fs_dev: meta.fs_dev,
        fs_ino: meta.fs_ino,
        status: FileStatus::Active,
        extracted_text,
        text_indexed_at,
    }
}

fn take_reconcilable_inode_match(
    by_inode: &mut HashMap<(u64, u64), Vec<ExistingFileSnapshot>>,
    dev: Option<u64>,
    ino: Option<u64>,
    seen_ids: &HashSet<String>,
) -> Option<ExistingFileSnapshot> {
    let (Some(d), Some(i)) = (dev, ino) else {
        return None;
    };
    let candidates = by_inode.get_mut(&(d, i))?;
    let pos = candidates
        .iter()
        .position(|snap| !seen_ids.contains(&snap.id) && !Path::new(&snap.path).exists())?;
    Some(candidates.remove(pos))
}

pub fn scan_directory(
    db: &Database,
    directory: &IndexedDirectory,
    job_id: &str,
    cancel: &AtomicBool,
    mut on_progress: impl FnMut(ScanProgressEvent),
) -> Result<ScanSummary, AppError> {
    let root_path = Path::new(&directory.path);
    if !root_path.exists() || !root_path.is_dir() {
        let msg = format!("Indexed root is inaccessible: {}", directory.path);
        db.with_conn(|conn| {
            update_directory_scan_status(conn, &directory.id, "error", None, Some(&msg))
        })?;
        return Err(AppError::NotFound(msg));
    }

    let matcher = ExclusionMatcher::new(&directory.exclusions)?;
    db.with_conn(|conn| update_directory_scan_status(conn, &directory.id, "scanning", None, None))?;

    let existing_snapshots =
        db.with_conn(|conn| load_directory_file_snapshots(conn, &directory.id))?;
    let mut by_path: HashMap<String, ExistingFileSnapshot> =
        HashMap::with_capacity(existing_snapshots.len());
    let mut by_inode: HashMap<(u64, u64), Vec<ExistingFileSnapshot>> = HashMap::new();

    for snap in existing_snapshots {
        if let (Some(d), Some(i)) = (snap.fs_dev, snap.fs_ino) {
            by_inode.entry((d, i)).or_default().push(snap.clone());
        }
        by_path.insert(snap.path.clone(), snap);
    }

    let mut summary = ScanSummary {
        directory_id: directory.id.clone(),
        scanned_files: 0,
        added: 0,
        updated: 0,
        moved: 0,
        unchanged: 0,
        marked_missing: 0,
        errors_count: 0,
        cancelled: false,
    };

    let mut seen_ids: HashSet<String> = HashSet::with_capacity(by_path.len());
    let mut pending_batch: Vec<FileUpsert> = Vec::with_capacity(BATCH_SIZE);
    let mut last_progress_emit = Instant::now();
    let mut last_seen_path = String::new();

    let walker = WalkDir::new(root_path)
        .follow_links(false)
        .into_iter()
        .filter_entry(|entry| {
            if entry.depth() == 0 {
                return true;
            }
            if entry.file_type().is_symlink() && entry.file_type().is_dir() {
                return false;
            }
            !matcher.is_excluded(root_path, entry.path())
        });

    for entry_result in walker {
        if cancel.load(Ordering::Relaxed) {
            summary.cancelled = true;
            break;
        }

        let entry = match entry_result {
            Ok(e) => e,
            Err(_) => {
                summary.errors_count += 1;
                continue;
            }
        };

        let file_type = entry.file_type();
        if file_type.is_dir() || file_type.is_symlink() {
            continue;
        }

        let path = entry.path();
        if matcher.is_excluded(root_path, path) {
            continue;
        }

        let fs_meta = match entry.metadata() {
            Ok(m) if m.is_file() => m,
            Ok(_) => continue,
            Err(_) => {
                summary.errors_count += 1;
                continue;
            }
        };

        let meta = match extract_file_metadata(path, &fs_meta) {
            Ok(m) => m,
            Err(_) => {
                summary.errors_count += 1;
                continue;
            }
        };

        summary.scanned_files += 1;
        last_seen_path = meta.path.clone();
        let now_iso = Utc::now().to_rfc3339();

        if let Some(existing) = by_path.get(&meta.path) {
            seen_ids.insert(existing.id.clone());

            let is_unchanged = existing.status == FileStatus::Active
                && existing.size_bytes == meta.size_bytes
                && existing.modified_at == meta.modified_at;

            if is_unchanged {
                summary.unchanged += 1;
            } else {
                let upsert =
                    build_file_upsert(existing.id.clone(), &directory.id, path, meta, &now_iso);
                pending_batch.push(upsert);
                summary.updated += 1;
            }
        } else if let Some(moved_snap) =
            take_reconcilable_inode_match(&mut by_inode, meta.fs_dev, meta.fs_ino, &seen_ids)
        {
            seen_ids.insert(moved_snap.id.clone());
            let upsert =
                build_file_upsert(moved_snap.id.clone(), &directory.id, path, meta, &now_iso);
            // Flush batch first so any path conflicts stay ordered, then reconcile move immediately.
            if !pending_batch.is_empty() {
                let batch = std::mem::take(&mut pending_batch);
                db.with_conn_mut(|conn| upsert_file_batch(conn, &batch))?;
            }
            db.with_conn_mut(|conn| reconcile_moved_file(conn, &moved_snap.id, &upsert))?;
            summary.moved += 1;
        } else {
            let new_id = Uuid::new_v4().to_string();
            seen_ids.insert(new_id.clone());
            let upsert = build_file_upsert(new_id, &directory.id, path, meta, &now_iso);
            pending_batch.push(upsert);
            summary.added += 1;
        }

        if pending_batch.len() >= BATCH_SIZE {
            let batch = std::mem::take(&mut pending_batch);
            db.with_conn_mut(|conn| upsert_file_batch(conn, &batch))?;
        }

        if summary.scanned_files.is_multiple_of(25)
            || last_progress_emit.elapsed() >= PROGRESS_INTERVAL
        {
            on_progress(ScanProgressEvent {
                job_id: job_id.to_string(),
                directory_id: directory.id.clone(),
                directory_label: directory.label.clone(),
                scanned_files: summary.scanned_files,
                indexed_files: summary.added + summary.updated + summary.moved,
                skipped_files: summary.unchanged,
                errors_count: summary.errors_count,
                current_path: last_seen_path.clone(),
            });
            last_progress_emit = Instant::now();
        }
    }

    if !pending_batch.is_empty() {
        db.with_conn_mut(|conn| upsert_file_batch(conn, &pending_batch))?;
    }

    if !summary.cancelled {
        let missing_ids: Vec<String> = by_path
            .values()
            .filter(|snap| snap.status == FileStatus::Active && !seen_ids.contains(&snap.id))
            .map(|snap| snap.id.clone())
            .collect();

        if !missing_ids.is_empty() {
            let count = db.with_conn_mut(|conn| mark_files_missing(conn, &missing_ids))?;
            summary.marked_missing = count as u64;
        }
    }

    let final_status = if directory.is_paused {
        "paused"
    } else {
        "idle"
    };
    let finished_at = Utc::now().to_rfc3339();
    let error_note = if summary.cancelled {
        Some("Scan cancelled by user")
    } else {
        None
    };

    db.with_conn(|conn| {
        update_directory_scan_status(
            conn,
            &directory.id,
            final_status,
            Some(&finished_at),
            error_note,
        )
    })?;

    on_progress(ScanProgressEvent {
        job_id: job_id.to_string(),
        directory_id: directory.id.clone(),
        directory_label: directory.label.clone(),
        scanned_files: summary.scanned_files,
        indexed_files: summary.added + summary.updated + summary.moved,
        skipped_files: summary.unchanged,
        errors_count: summary.errors_count,
        current_path: last_seen_path,
    });

    Ok(summary)
}

pub fn sync_single_path(
    db: &Database,
    directory: &IndexedDirectory,
    path: &Path,
) -> Result<SinglePathChange, AppError> {
    let root_path = Path::new(&directory.path);
    let matcher = ExclusionMatcher::new(&directory.exclusions)?;
    if matcher.is_excluded(root_path, path) {
        return Ok(SinglePathChange::Ignored);
    }

    let path_str = path.to_string_lossy().into_owned();
    let sym_meta = fs::symlink_metadata(path);

    match sym_meta {
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => {
            let marked = db.with_conn(|conn| mark_path_missing(conn, &directory.id, &path_str))?;
            Ok(if marked {
                SinglePathChange::Missing
            } else {
                SinglePathChange::Ignored
            })
        }
        Err(_) => Ok(SinglePathChange::Ignored),
        Ok(m) if m.file_type().is_symlink() || m.is_dir() || !m.is_file() => {
            Ok(SinglePathChange::Ignored)
        }
        Ok(fs_meta) => {
            let meta = extract_file_metadata(path, &fs_meta)?;
            let now_iso = Utc::now().to_rfc3339();

            let snapshots =
                db.with_conn(|conn| load_directory_file_snapshots(conn, &directory.id))?;
            if let Some(existing) = snapshots.iter().find(|s| s.path == meta.path) {
                let is_unchanged = existing.status == FileStatus::Active
                    && existing.size_bytes == meta.size_bytes
                    && existing.modified_at == meta.modified_at;
                if is_unchanged {
                    return Ok(SinglePathChange::Unchanged);
                }
                let upsert =
                    build_file_upsert(existing.id.clone(), &directory.id, path, meta, &now_iso);
                db.with_conn_mut(|conn| upsert_file_batch(conn, &[upsert]))?;
                return Ok(SinglePathChange::Updated);
            }

            if let (Some(d), Some(i)) = (meta.fs_dev, meta.fs_ino) {
                if let Some(moved_snap) = snapshots.iter().find(|s| {
                    s.fs_dev == Some(d) && s.fs_ino == Some(i) && !Path::new(&s.path).exists()
                }) {
                    let upsert = build_file_upsert(
                        moved_snap.id.clone(),
                        &directory.id,
                        path,
                        meta,
                        &now_iso,
                    );
                    db.with_conn_mut(|conn| reconcile_moved_file(conn, &moved_snap.id, &upsert))?;
                    return Ok(SinglePathChange::Moved);
                }
            }

            let upsert = build_file_upsert(
                Uuid::new_v4().to_string(),
                &directory.id,
                path,
                meta,
                &now_iso,
            );
            db.with_conn_mut(|conn| upsert_file_batch(conn, &[upsert]))?;
            Ok(SinglePathChange::Added)
        }
    }
}

#[cfg(test)]
mod tests {
    use std::fs;
    use std::path::Path;
    use std::sync::atomic::AtomicBool;

    use chrono::Utc;
    use rusqlite::params;
    use tempfile::tempdir;

    use super::{scan_directory, sync_single_path, SinglePathChange};
    use crate::db::directories::{
        delete_directory_preserving_notes, insert_directory, list_directories,
        update_directory_exclusions, update_directory_scan_status, validate_directory_path,
    };
    use crate::db::files::get_index_stats;
    use crate::db::Database;

    #[test]
    fn scans_mixed_directory_respects_exclusions_symlinks_and_zero_copy() {
        let workspace = tempdir().expect("workspace tempdir");
        let app_data = tempdir().expect("app_data tempdir");

        let root = workspace.path().join("research");
        fs::create_dir_all(root.join("notes")).unwrap();
        fs::create_dir_all(root.join("src")).unwrap();
        fs::create_dir_all(root.join("assets")).unwrap();
        fs::create_dir_all(root.join("node_modules/pkg")).unwrap();
        fs::create_dir_all(root.join(".git/objects")).unwrap();
        fs::create_dir_all(root.join("dist")).unwrap();
        fs::create_dir_all(root.join("target/debug")).unwrap();

        let original_md = b"# Architecture Notes\nLocal-first file indexing.";
        fs::write(root.join("notes/overview.md"), original_md).unwrap();
        fs::write(root.join("notes/paper.pdf"), b"%PDF-1.4\nfake-pdf").unwrap();
        fs::write(root.join("notes/todo.txt"), b"verify sqlite fts5").unwrap();
        fs::write(root.join("src/train.py"), b"def train():\n    return 42\n").unwrap();
        fs::write(root.join("src/lib.rs"), b"pub fn pilot() {}\n").unwrap();
        fs::write(root.join("src/app.ts"), b"export const ok = true;\n").unwrap();
        fs::write(root.join("assets/diagram.png"), [0x89, 0x50, 0x4e, 0x47]).unwrap();
        fs::write(root.join("assets/archive.zip"), [0x50, 0x4b, 0x03, 0x04]).unwrap();
        fs::write(root.join("assets/weights.bin"), [1u8, 2, 3, 4]).unwrap();

        // Excluded files that MUST NOT be indexed.
        fs::write(
            root.join("node_modules/pkg/index.js"),
            b"module.exports = 1;",
        )
        .unwrap();
        fs::write(root.join(".git/objects/abc"), b"gitblob").unwrap();
        fs::write(root.join("dist/bundle.js"), b"console.log(1);").unwrap();
        fs::write(root.join("target/debug/app"), b"elf").unwrap();

        // Circular symlink inside root must never hang or escape.
        #[cfg(unix)]
        std::os::unix::fs::symlink(&root, root.join("loop_link")).unwrap();

        let db_path = app_data.path().join("filepilot.db");
        let db = Database::open(&db_path).expect("open db");
        let canonical = validate_directory_path(root.to_str().unwrap()).unwrap();
        let dir = db
            .with_conn(|conn| insert_directory(conn, &canonical, None))
            .expect("insert dir");

        let cancel = AtomicBool::new(false);
        let mut progress_events = 0usize;
        let summary = scan_directory(&db, &dir, "job-1", &cancel, |_| {
            progress_events += 1;
        })
        .expect("scan succeeds");

        assert!(!summary.cancelled);
        assert_eq!(summary.added, 9);
        assert_eq!(summary.updated, 0);
        assert_eq!(summary.scanned_files, 9);
        assert!(progress_events >= 1);

        let stats = db.with_conn(get_index_stats).unwrap();
        assert_eq!(stats.directories_count, 1);
        assert_eq!(stats.active_files_count, 9);
        assert_eq!(stats.category_counts.document, 3);
        assert_eq!(stats.category_counts.code, 3);
        assert_eq!(stats.category_counts.image, 1);
        assert_eq!(stats.category_counts.archive, 1);
        assert_eq!(stats.category_counts.other, 1);

        // Verify FTS5 indexed text content for code and markdown files.
        let matched_name: String = db
            .with_conn(|conn| {
                conn.query_row(
                    "SELECT f.name FROM files_fts fts
                     JOIN files f ON f.id = fts.file_id
                     WHERE files_fts MATCH 'sqlite'",
                    [],
                    |r| r.get(0),
                )
                .map_err(Into::into)
            })
            .unwrap();
        assert_eq!(matched_name, "todo.txt");

        // Zero-copy check: app_data only contains SQLite DB files, never user files.
        let app_files: Vec<_> = fs::read_dir(app_data.path())
            .unwrap()
            .filter_map(Result::ok)
            .map(|e| e.file_name().to_string_lossy().into_owned())
            .collect();
        assert!(app_files
            .iter()
            .all(|name| name.starts_with("filepilot.db")));
        assert_eq!(
            fs::read(root.join("notes/overview.md")).unwrap(),
            original_md
        );

        // Incremental re-scan with no changes -> 0 writes, 9 unchanged.
        let inc1 = scan_directory(&db, &dir, "job-2", &cancel, |_| {}).unwrap();
        assert_eq!(inc1.added, 0);
        assert_eq!(inc1.updated, 0);
        assert_eq!(inc1.unchanged, 9);

        // Modify 1 file and add 1 file -> 1 updated, 1 added, 8 unchanged.
        fs::write(root.join("notes/todo.txt"), b"updated todo content").unwrap();
        fs::write(root.join("notes/extra.md"), b"# Extra").unwrap();
        let inc2 = scan_directory(&db, &dir, "job-3", &cancel, |_| {}).unwrap();
        assert_eq!(inc2.added, 1);
        assert_eq!(inc2.updated, 1);
        assert_eq!(inc2.unchanged, 8);
    }

    #[test]
    fn preserves_notes_across_rename_missing_and_directory_removal() {
        let workspace = tempdir().unwrap();
        let root = workspace.path().join("docs");
        fs::create_dir_all(&root).unwrap();
        let orig_path = root.join("paper.md");
        fs::write(&orig_path, b"Deep learning notes").unwrap();

        let db = Database::open_in_memory().unwrap();
        let canonical = validate_directory_path(root.to_str().unwrap()).unwrap();
        let dir = db
            .with_conn(|conn| insert_directory(conn, &canonical, None))
            .unwrap();

        let cancel = AtomicBool::new(false);
        scan_directory(&db, &dir, "j1", &cancel, |_| {}).unwrap();

        let file_id: String = db
            .with_conn(|conn| {
                conn.query_row("SELECT id FROM files WHERE name = 'paper.md'", [], |r| {
                    r.get(0)
                })
                .map_err(Into::into)
            })
            .unwrap();

        // Attach a note in SQLite to this file.
        let now = Utc::now().to_rfc3339();
        db.with_conn(|conn| {
            conn.execute(
                "INSERT INTO notes (id, title, content_md, created_at, updated_at)
                 VALUES ('note-1', 'Paper Summary', 'Important idea', ?1, ?1)",
                params![now],
            )?;
            conn.execute(
                "INSERT INTO note_file_relations (id, note_id, file_id, file_path_snapshot, file_name_snapshot, pdf_page, created_at)
                 VALUES ('rel-1', 'note-1', ?1, ?2, 'paper.md', NULL, ?3)",
                params![file_id, canonical.join("paper.md").to_string_lossy().into_owned(), now],
            )?;
            Ok(())
        })
        .unwrap();

        // Rename file on disk -> re-scan should preserve exact file_id & note link.
        let renamed_path = root.join("paper_v2.md");
        fs::rename(&orig_path, &renamed_path).unwrap();
        let move_summary = scan_directory(&db, &dir, "j2", &cancel, |_| {}).unwrap();
        assert_eq!(move_summary.moved, 1);
        assert_eq!(move_summary.marked_missing, 0);

        let (updated_id, updated_name): (String, String) = db
            .with_conn(|conn| {
                conn.query_row(
                    "SELECT id, name FROM files WHERE id = ?1",
                    params![file_id],
                    |r| Ok((r.get(0)?, r.get(1)?)),
                )
                .map_err(Into::into)
            })
            .unwrap();
        assert_eq!(updated_id, file_id);
        assert_eq!(updated_name, "paper_v2.md");

        // Delete file on disk -> marked missing, note preserved.
        fs::remove_file(&renamed_path).unwrap();
        let del_summary = scan_directory(&db, &dir, "j3", &cancel, |_| {}).unwrap();
        assert_eq!(del_summary.marked_missing, 1);

        let status: String = db
            .with_conn(|conn| {
                conn.query_row(
                    "SELECT status FROM files WHERE id = ?1",
                    params![file_id],
                    |r| r.get(0),
                )
                .map_err(Into::into)
            })
            .unwrap();
        assert_eq!(status, "missing");

        // Remove directory -> file with linked note is retained with directory_id = NULL.
        db.with_conn_mut(|conn| delete_directory_preserving_notes(conn, &dir.id))
            .unwrap();

        let (note_count, rel_file_id): (i64, Option<String>) = db
            .with_conn(|conn| {
                let nc: i64 = conn.query_row("SELECT COUNT(*) FROM notes", [], |r| r.get(0))?;
                let rf: Option<String> = conn.query_row(
                    "SELECT file_id FROM note_file_relations WHERE id = 'rel-1'",
                    [],
                    |r| r.get(0),
                )?;
                Ok((nc, rf))
            })
            .unwrap();
        assert_eq!(note_count, 1);
        assert_eq!(rel_file_id, Some(file_id));
    }

    #[test]
    fn supports_custom_exclusions_cancellation_and_startup_recovery() {
        let workspace = tempdir().unwrap();
        let app_data = tempdir().unwrap();
        let root = workspace.path().join("proj");
        fs::create_dir_all(root.join("logs")).unwrap();
        fs::write(root.join("keep.txt"), b"keep").unwrap();
        fs::write(root.join("logs/debug.log"), b"skip me").unwrap();

        let db_path = app_data.path().join("recovery.db");
        let db = Database::open(&db_path).unwrap();
        let canonical = validate_directory_path(root.to_str().unwrap()).unwrap();
        let dir = db
            .with_conn(|conn| insert_directory(conn, &canonical, None))
            .unwrap();

        // Update exclusions to ignore logs/, then verify logs/debug.log is not indexed.
        let updated_dir = db
            .with_conn(|conn| update_directory_exclusions(conn, &dir.id, vec!["logs".to_string()]))
            .unwrap();
        let cancel = AtomicBool::new(false);
        let summary = scan_directory(&db, &updated_dir, "j-excl", &cancel, |_| {}).unwrap();
        assert_eq!(summary.added, 1);

        // Cancelled scan stops early without marking missing.
        let cancel_now = AtomicBool::new(true);
        let cancelled = scan_directory(&db, &updated_dir, "j-cancel", &cancel_now, |_| {}).unwrap();
        assert!(cancelled.cancelled);
        assert_eq!(cancelled.marked_missing, 0);

        // Single-path sync adds a newly created file directly.
        let added_file = root.join("added.rs");
        fs::write(&added_file, b"fn main() {}").unwrap();
        let change = sync_single_path(&db, &updated_dir, &added_file).unwrap();
        assert_eq!(change, SinglePathChange::Added);

        // Simulate crash mid-scan and verify reopening DB recovers scanning -> idle.
        db.with_conn(|conn| update_directory_scan_status(conn, &dir.id, "scanning", None, None))
            .unwrap();
        drop(db);

        let reopened = Database::open(&db_path).unwrap();
        let dirs = reopened.with_conn(list_directories).unwrap();
        assert_eq!(dirs[0].last_scan_status, "idle");
        assert!(Path::new(&db_path).exists());
    }
}
