use std::fs::{self, File};
use std::io::Write;
use std::path::Path;

use base64::engine::general_purpose::STANDARD as BASE64_STANDARD;
use base64::Engine;
use chrono::Utc;
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::db::activity::record_activity;
use crate::db::files::get_file_record;
use crate::error::AppError;
use crate::indexer::metadata::{compute_sampled_hash, extract_file_metadata};

pub const MAX_TEXT_VIEWER_BYTES: u64 = 4 * 1024 * 1024;
pub const MAX_BINARY_VIEWER_BYTES: u64 = 50 * 1024 * 1024;
const MAX_FTS_PREVIEW_BYTES: usize = 64 * 1024;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TextFilePayload {
    pub file_id: String,
    pub name: String,
    pub path: String,
    pub extension: String,
    pub size_bytes: u64,
    pub modified_at: Option<String>,
    pub content: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BinaryFilePayload {
    pub file_id: String,
    pub name: String,
    pub path: String,
    pub extension: String,
    pub mime_type: Option<String>,
    pub size_bytes: u64,
    pub modified_at: Option<String>,
    pub data_base64: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveTextFileResult {
    pub file_id: String,
    pub size_bytes: u64,
    pub modified_at: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PdfAnnotationRecord {
    pub id: String,
    pub file_id: String,
    pub page_number: i64,
    pub annotation_type: String,
    pub label: String,
    pub color: String,
    pub rects_json: String,
    pub note_id: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreatePdfAnnotationInput {
    pub file_id: String,
    pub page_number: i64,
    pub annotation_type: String,
    #[serde(default)]
    pub label: String,
    #[serde(default = "default_annotation_color")]
    pub color: String,
    #[serde(default = "default_rects_json")]
    pub rects_json: String,
    #[serde(default)]
    pub note_id: Option<String>,
}

fn default_annotation_color() -> String {
    "#5B8DEF".to_string()
}

fn default_rects_json() -> String {
    "[]".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenTabRecord {
    pub id: String,
    pub tab_type: String,
    pub entity_id: String,
    pub title: String,
    #[serde(default)]
    pub pane_index: i64,
    #[serde(default)]
    pub sort_order: i64,
    #[serde(default)]
    pub is_active: bool,
    #[serde(default = "default_state_json")]
    pub state_json: String,
    #[serde(default)]
    pub updated_at: String,
}

fn default_state_json() -> String {
    "{}".to_string()
}

fn truncate_utf8(input: &str, max_bytes: usize) -> &str {
    if input.len() <= max_bytes {
        return input;
    }
    let mut end = max_bytes;
    while end > 0 && !input.is_char_boundary(end) {
        end -= 1;
    }
    &input[..end]
}

fn ensure_indexed_regular_file(
    conn: &Connection,
    file_id: &str,
) -> Result<(crate::db::files::FileRecord, fs::Metadata), AppError> {
    let record = get_file_record(conn, file_id)?;
    let path = Path::new(&record.path);
    if !path.exists() {
        return Err(AppError::NotFound(format!(
            "Original file no longer exists on disk: {}",
            record.path
        )));
    }
    let meta = fs::metadata(path)?;
    if !meta.is_file() {
        return Err(AppError::InvalidInput(format!(
            "Path is not a regular file: {}",
            record.path
        )));
    }
    Ok((record, meta))
}

pub fn read_text_file(conn: &Connection, file_id: &str) -> Result<TextFilePayload, AppError> {
    let (record, fs_meta) = ensure_indexed_regular_file(conn, file_id)?;
    let path = Path::new(&record.path);
    let size_bytes = fs_meta.len();
    if size_bytes > MAX_TEXT_VIEWER_BYTES {
        return Err(AppError::InvalidInput(format!(
            "File exceeds 4 MiB text viewer limit ({size_bytes} bytes). Open externally instead."
        )));
    }

    let bytes = fs::read(path)?;
    let sample_len = bytes.len().min(8192);
    if bytes[..sample_len].contains(&0) {
        return Err(AppError::InvalidInput(
            "File appears to contain binary NUL bytes and cannot be opened as plain text"
                .to_string(),
        ));
    }

    let extracted = extract_file_metadata(path, &fs_meta)?;
    let content = String::from_utf8_lossy(&bytes).into_owned();

    Ok(TextFilePayload {
        file_id: record.id,
        name: record.name,
        path: record.path,
        extension: record.extension,
        size_bytes,
        modified_at: extracted.modified_at,
        content,
    })
}

pub fn save_text_file_atomic(
    conn: &Connection,
    file_id: &str,
    content: &str,
    expected_modified_at: Option<&str>,
) -> Result<SaveTextFileResult, AppError> {
    if content.len() as u64 > MAX_TEXT_VIEWER_BYTES {
        return Err(AppError::InvalidInput(
            "Edited content exceeds 4 MiB save limit".to_string(),
        ));
    }

    let (record, fs_meta) = ensure_indexed_regular_file(conn, file_id)?;
    let path = Path::new(&record.path);
    let pre_save_meta = extract_file_metadata(path, &fs_meta)?;

    if let Some(expected) = expected_modified_at
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        if pre_save_meta.modified_at.as_deref() != Some(expected) {
            return Err(AppError::Conflict(
                "File was modified outside FilePilot since it was opened".to_string(),
            ));
        }
    }

    let parent = path.parent().ok_or_else(|| {
        AppError::PathResolution("Target file has no parent directory".to_string())
    })?;
    let tmp_path = parent.join(format!(".filepilot-save-{}.tmp", Uuid::new_v4()));

    let write_res = (|| -> Result<(), AppError> {
        let mut tmp_file = File::create(&tmp_path)?;
        tmp_file.write_all(content.as_bytes())?;
        tmp_file.sync_all()?;
        drop(tmp_file);
        fs::rename(&tmp_path, path)?;
        Ok(())
    })();

    if let Err(err) = write_res {
        let _ = fs::remove_file(&tmp_path);
        return Err(err);
    }

    let updated_fs_meta = fs::metadata(path)?;
    let updated_meta = extract_file_metadata(path, &updated_fs_meta)?;
    let now_iso = Utc::now().to_rfc3339();
    let content_hash = compute_sampled_hash(path, updated_meta.size_bytes);

    conn.execute(
        "UPDATE files
         SET size_bytes = ?2,
             modified_at = ?3,
             last_indexed_at = ?4,
             content_hash = ?5,
             fs_dev = ?6,
             fs_ino = ?7,
             status = 'active',
             text_indexed_at = ?4
         WHERE id = ?1",
        params![
            record.id,
            updated_meta.size_bytes as i64,
            updated_meta.modified_at,
            now_iso,
            content_hash,
            updated_meta.fs_dev.map(|v| v as i64),
            updated_meta.fs_ino.map(|v| v as i64),
        ],
    )?;

    let preview = truncate_utf8(content.trim(), MAX_FTS_PREVIEW_BYTES);
    conn.execute(
        "DELETE FROM files_fts WHERE file_id = ?1",
        params![record.id],
    )?;
    conn.execute(
        "INSERT INTO files_fts (file_id, name, extension, parent_dir, path, extracted_text)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
        params![
            record.id,
            updated_meta.name,
            updated_meta.extension,
            updated_meta.parent_dir,
            updated_meta.path,
            preview,
        ],
    )?;

    let meta_json = serde_json::json!({
        "sizeBytes": updated_meta.size_bytes,
    })
    .to_string();
    record_activity(conn, "file", &record.id, "modified", Some(&meta_json))?;

    Ok(SaveTextFileResult {
        file_id: record.id,
        size_bytes: updated_meta.size_bytes,
        modified_at: updated_meta.modified_at,
    })
}

pub fn read_binary_file(
    conn: &Connection,
    file_id: &str,
    max_bytes: Option<u64>,
) -> Result<BinaryFilePayload, AppError> {
    let (record, fs_meta) = ensure_indexed_regular_file(conn, file_id)?;
    let path = Path::new(&record.path);
    let size_bytes = fs_meta.len();
    let limit = max_bytes
        .unwrap_or(MAX_BINARY_VIEWER_BYTES)
        .clamp(1, MAX_BINARY_VIEWER_BYTES);

    if size_bytes > limit {
        return Err(AppError::InvalidInput(format!(
            "File size ({size_bytes} bytes) exceeds preview limit ({limit} bytes). Open externally instead."
        )));
    }

    let extracted = extract_file_metadata(path, &fs_meta)?;
    let bytes = fs::read(path)?;
    let data_base64 = BASE64_STANDARD.encode(&bytes);

    Ok(BinaryFilePayload {
        file_id: record.id,
        name: record.name,
        path: record.path,
        extension: record.extension,
        mime_type: record.mime_type,
        size_bytes,
        modified_at: extracted.modified_at,
        data_base64,
    })
}

pub fn list_pdf_annotations(
    conn: &Connection,
    file_id: &str,
) -> Result<Vec<PdfAnnotationRecord>, AppError> {
    let mut stmt = conn.prepare(
        "SELECT id, file_id, page_number, annotation_type, label, color, rects_json, note_id, created_at, updated_at
         FROM pdf_annotations
         WHERE file_id = ?1
         ORDER BY page_number ASC, created_at ASC",
    )?;

    let rows = stmt.query_map(params![file_id], |row| {
        Ok(PdfAnnotationRecord {
            id: row.get(0)?,
            file_id: row.get(1)?,
            page_number: row.get(2)?,
            annotation_type: row.get(3)?,
            label: row.get(4)?,
            color: row.get(5)?,
            rects_json: row.get(6)?,
            note_id: row.get(7)?,
            created_at: row.get(8)?,
            updated_at: row.get(9)?,
        })
    })?;

    rows.collect::<Result<Vec<_>, _>>().map_err(Into::into)
}

pub fn create_pdf_annotation(
    conn: &Connection,
    input: CreatePdfAnnotationInput,
) -> Result<PdfAnnotationRecord, AppError> {
    get_file_record(conn, &input.file_id)?;

    if input.page_number < 1 {
        return Err(AppError::InvalidInput(
            "PDF annotation pageNumber must be >= 1".to_string(),
        ));
    }

    let annotation_type = match input.annotation_type.as_str() {
        "highlight" | "bookmark" | "note_anchor" => input.annotation_type,
        other => {
            return Err(AppError::InvalidInput(format!(
                "Unsupported PDF annotation type: {other}"
            )));
        }
    };

    let rects_json = if input.rects_json.trim().is_empty() {
        "[]".to_string()
    } else {
        serde_json::from_str::<serde_json::Value>(&input.rects_json)?;
        input.rects_json
    };

    let color = if input.color.trim().is_empty() {
        default_annotation_color()
    } else {
        input.color.trim().to_string()
    };

    let label = input.label.trim().to_string();
    let note_id = input
        .note_id
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());

    let id = Uuid::new_v4().to_string();
    let now = Utc::now().to_rfc3339();

    conn.execute(
        "INSERT INTO pdf_annotations (id, file_id, page_number, annotation_type, label, color, rects_json, note_id, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?9)",
        params![
            id,
            input.file_id,
            input.page_number,
            annotation_type,
            label,
            color,
            rects_json,
            note_id,
            now,
        ],
    )?;

    let meta_json = serde_json::json!({
        "pageNumber": input.page_number,
        "annotationType": annotation_type,
    })
    .to_string();
    record_activity(conn, "file", &input.file_id, "annotated", Some(&meta_json))?;

    Ok(PdfAnnotationRecord {
        id,
        file_id: input.file_id,
        page_number: input.page_number,
        annotation_type,
        label,
        color,
        rects_json,
        note_id,
        created_at: now.clone(),
        updated_at: now,
    })
}

pub fn delete_pdf_annotation(conn: &Connection, id: &str) -> Result<(), AppError> {
    let affected = conn.execute("DELETE FROM pdf_annotations WHERE id = ?1", params![id])?;
    if affected == 0 {
        return Err(AppError::NotFound(format!(
            "PDF annotation not found: {id}"
        )));
    }
    Ok(())
}

pub fn list_open_tabs(conn: &Connection) -> Result<Vec<OpenTabRecord>, AppError> {
    let mut stmt = conn.prepare(
        "SELECT id, tab_type, entity_id, title, pane_index, sort_order, is_active, state_json, updated_at
         FROM open_tabs
         ORDER BY pane_index ASC, sort_order ASC",
    )?;

    let rows = stmt.query_map([], |row| {
        Ok(OpenTabRecord {
            id: row.get(0)?,
            tab_type: row.get(1)?,
            entity_id: row.get(2)?,
            title: row.get(3)?,
            pane_index: row.get(4)?,
            sort_order: row.get(5)?,
            is_active: row.get::<_, i64>(6)? != 0,
            state_json: row.get(7)?,
            updated_at: row.get(8)?,
        })
    })?;

    rows.collect::<Result<Vec<_>, _>>().map_err(Into::into)
}

pub fn save_open_tabs(
    conn: &mut Connection,
    tabs: Vec<OpenTabRecord>,
) -> Result<Vec<OpenTabRecord>, AppError> {
    for tab in &tabs {
        match tab.tab_type.as_str() {
            "file" | "note" | "workspace" => {}
            other => {
                return Err(AppError::InvalidInput(format!(
                    "Unsupported tab type: {other}"
                )));
            }
        }
    }

    let now = Utc::now().to_rfc3339();
    let tx = conn.transaction()?;
    tx.execute("DELETE FROM open_tabs", [])?;

    let mut saved = Vec::with_capacity(tabs.len());
    for (idx, tab) in tabs.into_iter().enumerate() {
        let sort_order = idx as i64;
        let state_json = if tab.state_json.trim().is_empty() {
            "{}".to_string()
        } else {
            tab.state_json
        };
        let pane_index = tab.pane_index.clamp(0, 1);

        tx.execute(
            "INSERT INTO open_tabs (id, tab_type, entity_id, title, pane_index, sort_order, is_active, state_json, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
            params![
                tab.id,
                tab.tab_type,
                tab.entity_id,
                tab.title,
                pane_index,
                sort_order,
                if tab.is_active { 1_i64 } else { 0_i64 },
                state_json,
                now,
            ],
        )?;

        saved.push(OpenTabRecord {
            id: tab.id,
            tab_type: tab.tab_type,
            entity_id: tab.entity_id,
            title: tab.title,
            pane_index,
            sort_order,
            is_active: tab.is_active,
            state_json,
            updated_at: now.clone(),
        });
    }

    tx.commit()?;
    Ok(saved)
}

#[cfg(test)]
mod tests {
    use std::sync::atomic::AtomicBool;

    use super::*;
    use crate::db::directories::{insert_directory, validate_directory_path};
    use crate::db::Database;
    use crate::indexer::scanner::scan_directory;
    use crate::search::{search_global, SearchQuery};
    use tempfile::TempDir;

    #[test]
    fn reads_saves_atomically_checks_conflicts_and_updates_fts() {
        let temp = TempDir::new().expect("temp dir");
        let note_file = temp.path().join("notes.md");
        fs::write(&note_file, "# Initial Title\nOld body text").expect("write md");
        let bin_file = temp.path().join("blob.bin");
        fs::write(&bin_file, [0x46, 0x50, 0x00, 0x01, 0x02]).expect("write bin");

        let db = Database::open_in_memory().expect("in-memory db");
        let canonical = validate_directory_path(temp.path().to_str().unwrap()).expect("valid path");
        let dir = db
            .with_conn(|conn| insert_directory(conn, &canonical, None))
            .expect("insert dir");
        scan_directory(&db, &dir, "viewer-test-1", &AtomicBool::new(false), |_| {})
            .expect("scan dir");

        let md_id: String = db
            .with_conn(|conn| {
                conn.query_row("SELECT id FROM files WHERE name = 'notes.md'", [], |row| {
                    row.get(0)
                })
                .map_err(Into::into)
            })
            .expect("md id");
        let bin_id: String = db
            .with_conn(|conn| {
                conn.query_row("SELECT id FROM files WHERE name = 'blob.bin'", [], |row| {
                    row.get(0)
                })
                .map_err(Into::into)
            })
            .expect("bin id");

        // Binary NUL guard rejects blob.bin as plain text
        let bin_err = db
            .with_conn(|conn| read_text_file(conn, &bin_id))
            .expect_err("binary file rejected from text reader");
        assert_eq!(bin_err.code(), "INVALID_INPUT");

        // Read text payload
        let payload = db
            .with_conn(|conn| read_text_file(conn, &md_id))
            .expect("read text");
        assert!(payload.content.contains("Initial Title"));

        // Mismatched expectedModifiedAt triggers AppError::Conflict
        let conflict_err = db
            .with_conn(|conn| {
                save_text_file_atomic(conn, &md_id, "Overwrite", Some("1999-01-01T00:00:00Z"))
            })
            .expect_err("stale timestamp triggers conflict");
        assert_eq!(conflict_err.code(), "CONFLICT");

        // Valid atomic save updates disk, FTS index, and activity table
        let saved = db
            .with_conn(|conn| {
                save_text_file_atomic(
                    conn,
                    &md_id,
                    "# Updated Architecture\nUniquePhaseFiveToken inside note.",
                    payload.modified_at.as_deref(),
                )
            })
            .expect("atomic save succeeds");
        assert_eq!(
            fs::read_to_string(&note_file).expect("read saved disk file"),
            "# Updated Architecture\nUniquePhaseFiveToken inside note."
        );
        assert!(saved.size_bytes > 0);

        let search_res = db
            .with_conn(|conn| {
                search_global(
                    conn,
                    &SearchQuery {
                        query: "UniquePhaseFiveToken".to_string(),
                        limit: Some(10),
                        ..Default::default()
                    },
                )
            })
            .expect("search updated fts");
        assert_eq!(search_res.total_files, 1);

        let activity_count: i64 = db
            .with_conn(|conn| {
                conn.query_row(
                    "SELECT COUNT(*) FROM recent_activity WHERE entity_id = ?1 AND action = 'modified'",
                    params![md_id],
                    |row| row.get(0),
                )
                .map_err(Into::into)
            })
            .expect("activity count");
        assert_eq!(activity_count, 1);
    }

    #[test]
    fn binary_pdf_annotations_and_open_tabs_round_trip() {
        let temp = TempDir::new().expect("temp dir");
        let pdf_file = temp.path().join("paper.pdf");
        fs::write(&pdf_file, b"%PDF-1.4\n%sample").expect("write pdf");

        let db = Database::open_in_memory().expect("in-memory db");
        let canonical = validate_directory_path(temp.path().to_str().unwrap()).expect("valid path");
        let dir = db
            .with_conn(|conn| insert_directory(conn, &canonical, None))
            .expect("insert dir");
        scan_directory(&db, &dir, "viewer-test-2", &AtomicBool::new(false), |_| {})
            .expect("scan dir");

        let pdf_id: String = db
            .with_conn(|conn| {
                conn.query_row("SELECT id FROM files WHERE name = 'paper.pdf'", [], |row| {
                    row.get(0)
                })
                .map_err(Into::into)
            })
            .expect("pdf id");

        let binary = db
            .with_conn(|conn| read_binary_file(conn, &pdf_id, Some(1024 * 1024)))
            .expect("read binary pdf");
        let decoded = BASE64_STANDARD
            .decode(binary.data_base64)
            .expect("decode base64");
        assert_eq!(decoded, b"%PDF-1.4\n%sample");

        let ann = db
            .with_conn(|conn| {
                create_pdf_annotation(
                    conn,
                    CreatePdfAnnotationInput {
                        file_id: pdf_id.clone(),
                        page_number: 2,
                        annotation_type: "bookmark".to_string(),
                        label: "Key Architecture Diagram".to_string(),
                        color: "#5B8DEF".to_string(),
                        rects_json: "[]".to_string(),
                        note_id: None,
                    },
                )
            })
            .expect("create pdf annotation");

        let list = db
            .with_conn(|conn| list_pdf_annotations(conn, &pdf_id))
            .expect("list pdf annotations");
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].label, "Key Architecture Diagram");

        db.with_conn(|conn| delete_pdf_annotation(conn, &ann.id))
            .expect("delete annotation");
        let after_del = db
            .with_conn(|conn| list_pdf_annotations(conn, &pdf_id))
            .expect("list after delete");
        assert!(after_del.is_empty());

        let tabs = vec![OpenTabRecord {
            id: "tab-1".to_string(),
            tab_type: "file".to_string(),
            entity_id: pdf_id,
            title: "paper.pdf".to_string(),
            pane_index: 0,
            sort_order: 0,
            is_active: true,
            state_json: r#"{"page":2}"#.to_string(),
            updated_at: String::new(),
        }];
        db.with_conn_mut(|conn| save_open_tabs(conn, tabs))
            .expect("save tabs");

        let loaded_tabs = db.with_conn(list_open_tabs).expect("load tabs");
        assert_eq!(loaded_tabs.len(), 1);
        assert!(loaded_tabs[0].is_active);
        assert_eq!(loaded_tabs[0].state_json, r#"{"page":2}"#);
    }
}
