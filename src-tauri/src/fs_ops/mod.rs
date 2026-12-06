use std::fs::{self, File};
use std::path::{Path, PathBuf};

use chrono::Utc;
use rusqlite::{params, Connection};
use uuid::Uuid;

use crate::db::activity::record_activity;
use crate::db::directories::validate_directory_path;
use crate::db::files::{
    find_directory_containing_path, get_file_record, reconcile_moved_file_with_dir,
    upsert_file_batch, FileRecord, FileStatus, FileUpsert,
};
use crate::db::Database;
use crate::error::AppError;
use crate::indexer::metadata::{
    compute_sampled_hash, extract_file_metadata, extract_indexable_text,
};

pub fn validate_new_filename(raw: &str) -> Result<String, AppError> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err(AppError::InvalidInput(
            "Filename cannot be empty".to_string(),
        ));
    }
    if trimmed == "." || trimmed == ".." {
        return Err(AppError::InvalidInput(
            "Filename cannot be '.' or '..'".to_string(),
        ));
    }
    if trimmed.contains('/') || trimmed.contains('\\') || trimmed.contains('\0') {
        return Err(AppError::InvalidInput(
            "Filename cannot contain path separators or NUL bytes".to_string(),
        ));
    }
    Ok(trimmed.to_string())
}

pub fn validate_destination_dir(raw_dir: &str) -> Result<PathBuf, AppError> {
    validate_directory_path(raw_dir)
}

fn build_upsert_from_disk(
    id: String,
    directory_id: String,
    path: &Path,
) -> Result<FileUpsert, AppError> {
    let fs_meta = fs::metadata(path)?;
    let meta = extract_file_metadata(path, &fs_meta)?;
    let now_iso = Utc::now().to_rfc3339();
    let content_hash = compute_sampled_hash(path, meta.size_bytes);
    let extracted_text = extract_indexable_text(path, meta.category, meta.size_bytes);
    let text_indexed_at = extracted_text.as_ref().map(|_| now_iso.clone());

    Ok(FileUpsert {
        id,
        directory_id,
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
        last_indexed_at: now_iso,
        content_hash,
        fs_dev: meta.fs_dev,
        fs_ino: meta.fs_ino,
        status: FileStatus::Active,
        extracted_text,
        text_indexed_at,
    })
}

fn move_across_filesystems_or_rename(source: &Path, target: &Path) -> Result<(), AppError> {
    match fs::rename(source, target) {
        Ok(()) => Ok(()),
        Err(rename_err) => {
            let parent = target.parent().ok_or_else(|| {
                AppError::PathResolution("Target path has no parent directory".to_string())
            })?;
            let tmp_name = format!(".filepilot_move_{}.tmp", Uuid::new_v4());
            let tmp_target = parent.join(tmp_name);

            if let Err(copy_err) = fs::copy(source, &tmp_target) {
                let _ = fs::remove_file(&tmp_target);
                return Err(AppError::Io(std::io::Error::new(
                    copy_err.kind(),
                    format!("Rename failed ({rename_err}); copy fallback failed ({copy_err})"),
                )));
            }

            if let Ok(file) = File::open(&tmp_target) {
                let _ = file.sync_all();
            }

            if let Err(err) = fs::rename(&tmp_target, target) {
                let _ = fs::remove_file(&tmp_target);
                return Err(AppError::Io(err));
            }

            fs::remove_file(source)?;
            Ok(())
        }
    }
}

pub fn rename_file(db: &Database, file_id: &str, new_name: &str) -> Result<FileRecord, AppError> {
    let clean_name = validate_new_filename(new_name)?;
    let existing = db.with_conn(|conn| get_file_record(conn, file_id))?;

    let source_path = PathBuf::from(&existing.path);
    if !source_path.exists() {
        return Err(AppError::NotFound(format!(
            "Original file no longer exists on disk: {}",
            existing.path
        )));
    }

    let parent = source_path.parent().ok_or_else(|| {
        AppError::PathResolution("Source file has no parent directory".to_string())
    })?;
    let target_path = parent.join(&clean_name);

    if target_path == source_path {
        return Ok(existing);
    }
    if target_path.exists() {
        return Err(AppError::Conflict(format!(
            "A file named '{clean_name}' already exists in this folder"
        )));
    }

    fs::rename(&source_path, &target_path)?;

    let dir_id = existing.directory_id.clone().unwrap_or_default();
    let upsert = build_upsert_from_disk(existing.id.clone(), dir_id, &target_path)?;

    db.with_conn_mut(|conn| {
        reconcile_moved_file_with_dir(
            conn,
            &existing.id,
            existing.directory_id.as_deref(),
            &upsert,
        )?;
        let meta_json = serde_json::json!({
            "oldPath": existing.path,
            "newPath": upsert.path,
        })
        .to_string();
        record_activity(conn, "file", &existing.id, "renamed", Some(&meta_json))?;
        get_file_record(conn, &existing.id)
    })
}

pub fn move_file(db: &Database, file_id: &str, target_dir: &str) -> Result<FileRecord, AppError> {
    let dest_dir = validate_destination_dir(target_dir)?;
    let existing = db.with_conn(|conn| get_file_record(conn, file_id))?;

    let source_path = PathBuf::from(&existing.path);
    if !source_path.exists() {
        return Err(AppError::NotFound(format!(
            "Original file no longer exists on disk: {}",
            existing.path
        )));
    }

    let target_path = dest_dir.join(&existing.name);
    if target_path == source_path {
        return Ok(existing);
    }
    if target_path.exists() {
        return Err(AppError::Conflict(format!(
            "Destination already contains '{}'",
            existing.name
        )));
    }

    move_across_filesystems_or_rename(&source_path, &target_path)?;

    let new_dir_id = db.with_conn(|conn| find_directory_containing_path(conn, &target_path))?;
    let effective_dir = new_dir_id.or(existing.directory_id.clone());
    let upsert = build_upsert_from_disk(
        existing.id.clone(),
        effective_dir.clone().unwrap_or_default(),
        &target_path,
    )?;

    db.with_conn_mut(|conn| {
        reconcile_moved_file_with_dir(conn, &existing.id, effective_dir.as_deref(), &upsert)?;
        let meta_json = serde_json::json!({
            "oldPath": existing.path,
            "newPath": upsert.path,
        })
        .to_string();
        record_activity(conn, "file", &existing.id, "moved", Some(&meta_json))?;
        get_file_record(conn, &existing.id)
    })
}

pub fn copy_file(
    db: &Database,
    file_id: &str,
    target_dir: &str,
    new_name: Option<&str>,
) -> Result<FileRecord, AppError> {
    let dest_dir = validate_destination_dir(target_dir)?;
    let existing = db.with_conn(|conn| get_file_record(conn, file_id))?;

    let source_path = PathBuf::from(&existing.path);
    if !source_path.exists() {
        return Err(AppError::NotFound(format!(
            "Original file no longer exists on disk: {}",
            existing.path
        )));
    }

    let target_name = match new_name {
        Some(raw) => validate_new_filename(raw)?,
        None => existing.name.clone(),
    };
    let target_path = dest_dir.join(&target_name);
    if target_path.exists() {
        return Err(AppError::Conflict(format!(
            "Destination already contains '{target_name}'"
        )));
    }

    let tmp_target = dest_dir.join(format!(".filepilot_copy_{}.tmp", Uuid::new_v4()));
    if let Err(err) = fs::copy(&source_path, &tmp_target) {
        let _ = fs::remove_file(&tmp_target);
        return Err(AppError::Io(err));
    }
    if let Err(err) = fs::rename(&tmp_target, &target_path) {
        let _ = fs::remove_file(&tmp_target);
        return Err(AppError::Io(err));
    }

    let contained_dir = db.with_conn(|conn| find_directory_containing_path(conn, &target_path))?;
    if let Some(dir_id) = contained_dir {
        let new_id = Uuid::new_v4().to_string();
        let upsert = build_upsert_from_disk(new_id.clone(), dir_id, &target_path)?;
        return db.with_conn_mut(|conn| {
            upsert_file_batch(conn, &[upsert])?;
            record_activity(conn, "file", &new_id, "created", None)?;
            get_file_record(conn, &new_id)
        });
    }

    let fs_meta = fs::metadata(&target_path)?;
    let meta = extract_file_metadata(&target_path, &fs_meta)?;
    Ok(FileRecord {
        id: Uuid::new_v4().to_string(),
        directory_id: None,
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
        last_indexed_at: Utc::now().to_rfc3339(),
        content_hash: None,
        status: FileStatus::Active,
        is_favorite: false,
        last_opened_at: None,
    })
}

fn has_preserved_references(conn: &Connection, file_id: &str) -> Result<bool, AppError> {
    let referenced: bool = conn.query_row(
        "SELECT EXISTS(SELECT 1 FROM note_file_relations WHERE file_id = ?1)
             OR EXISTS(SELECT 1 FROM pdf_annotations WHERE file_id = ?1)",
        params![file_id],
        |row| row.get(0),
    )?;
    Ok(referenced)
}

pub fn delete_file(
    db: &Database,
    file_id: &str,
    permanent: bool,
    confirmed: bool,
) -> Result<(), AppError> {
    if !confirmed {
        return Err(AppError::InvalidInput(
            "Explicit confirmation is required before deleting a file".to_string(),
        ));
    }

    let existing = db.with_conn(|conn| get_file_record(conn, file_id))?;
    let path = PathBuf::from(&existing.path);

    if path.exists() {
        if permanent {
            fs::remove_file(&path)?;
        } else {
            trash::delete(&path).map_err(|err| {
                AppError::Io(std::io::Error::other(format!(
                    "Failed to move file to trash: {err}"
                )))
            })?;
        }
    }

    db.with_conn_mut(|conn| {
        if has_preserved_references(conn, file_id)? {
            conn.execute(
                "UPDATE files SET status = 'missing' WHERE id = ?1",
                params![file_id],
            )?;
        } else {
            let tx = conn.transaction()?;
            tx.execute(
                "DELETE FROM favorites WHERE entity_type = 'file' AND entity_id = ?1",
                params![file_id],
            )?;
            tx.execute("DELETE FROM files_fts WHERE file_id = ?1", params![file_id])?;
            tx.execute("DELETE FROM files WHERE id = ?1", params![file_id])?;
            tx.commit()?;
        }
        Ok(())
    })
}

#[cfg(test)]
mod tests {
    use std::fs;
    use std::sync::atomic::AtomicBool;

    use chrono::Utc;
    use rusqlite::params;
    use tempfile::tempdir;

    use super::{copy_file, delete_file, move_file, rename_file, validate_new_filename};
    use crate::db::directories::{insert_directory, validate_directory_path};
    use crate::db::files::{get_file_record, FileStatus};
    use crate::db::Database;
    use crate::indexer::scanner::scan_directory;

    #[test]
    fn validates_filenames_and_blocks_traversal() {
        assert!(validate_new_filename("").is_err());
        assert!(validate_new_filename("..").is_err());
        assert!(validate_new_filename("../evil.txt").is_err());
        assert!(validate_new_filename("sub\\file.txt").is_err());
        assert_eq!(validate_new_filename(" clean.txt ").unwrap(), "clean.txt");
    }

    #[test]
    fn rename_move_copy_delete_and_note_survivability() {
        let workspace = tempdir().unwrap();
        let dir_a = workspace.path().join("alpha");
        let dir_b = workspace.path().join("beta");
        fs::create_dir_all(&dir_a).unwrap();
        fs::create_dir_all(&dir_b).unwrap();

        fs::write(dir_a.join("draft.md"), b"hello world").unwrap();
        fs::write(dir_a.join("existing.md"), b"already here").unwrap();

        let db = Database::open_in_memory().unwrap();
        let can_a = validate_directory_path(dir_a.to_str().unwrap()).unwrap();
        let can_b = validate_directory_path(dir_b.to_str().unwrap()).unwrap();
        let root_a = db
            .with_conn(|conn| insert_directory(conn, &can_a, None))
            .unwrap();
        let _root_b = db
            .with_conn(|conn| insert_directory(conn, &can_b, None))
            .unwrap();

        scan_directory(&db, &root_a, "s1", &AtomicBool::new(false), |_| {}).unwrap();
        let draft_id: String = db
            .with_conn(|conn| {
                conn.query_row("SELECT id FROM files WHERE name = 'draft.md'", [], |r| {
                    r.get(0)
                })
                .map_err(Into::into)
            })
            .unwrap();

        // Attach note to draft_id.
        let now = Utc::now().to_rfc3339();
        db.with_conn(|conn| {
            conn.execute(
                "INSERT INTO notes (id, title, content_md, created_at, updated_at)
                 VALUES ('n1', 'Draft Note', 'Keep me', ?1, ?1)",
                params![now],
            )?;
            conn.execute(
                "INSERT INTO note_file_relations (id, note_id, file_id, file_path_snapshot, file_name_snapshot, pdf_page, created_at)
                 VALUES ('r1', 'n1', ?1, '/tmp/draft.md', 'draft.md', NULL, ?2)",
                params![draft_id, now],
            )?;
            Ok(())
        })
        .unwrap();

        // Overwrite protection on rename.
        let conflict = rename_file(&db, &draft_id, "existing.md").unwrap_err();
        assert_eq!(conflict.code(), "CONFLICT");

        // Safe rename preserves file_id and updates path.
        let renamed = rename_file(&db, &draft_id, "final.md").unwrap();
        assert_eq!(renamed.id, draft_id);
        assert_eq!(renamed.name, "final.md");
        assert!(can_a.join("final.md").exists());
        assert!(!can_a.join("draft.md").exists());

        // Safe copy into indexed dir_b creates new indexed record.
        let copied = copy_file(
            &db,
            &draft_id,
            can_b.to_str().unwrap(),
            Some("final_copy.md"),
        )
        .unwrap();
        assert_ne!(copied.id, draft_id);
        assert!(can_b.join("final_copy.md").exists());

        // Move draft into dir_b preserves draft_id and updates directory_id.
        let moved = move_file(&db, &draft_id, can_b.to_str().unwrap()).unwrap();
        assert_eq!(moved.id, draft_id);
        assert!(can_b.join("final.md").exists());
        assert!(!can_a.join("final.md").exists());

        // Unconfirmed delete is rejected.
        let unconfirmed = delete_file(&db, &draft_id, true, false).unwrap_err();
        assert_eq!(unconfirmed.code(), "INVALID_INPUT");
        assert!(can_b.join("final.md").exists());

        // Confirmed permanent delete removes file on disk while preserving note-linked DB row as missing.
        delete_file(&db, &draft_id, true, true).unwrap();
        assert!(!can_b.join("final.md").exists());

        let missing_rec = db
            .with_conn(|conn| get_file_record(conn, &draft_id))
            .unwrap();
        assert_eq!(missing_rec.status, FileStatus::Missing);

        // Unreferenced copy deletes row cleanly from SQLite.
        delete_file(&db, &copied.id, true, true).unwrap();
        assert!(db
            .with_conn(|conn| get_file_record(conn, &copied.id))
            .is_err());
    }
}
