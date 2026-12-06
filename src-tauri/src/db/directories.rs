use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};

use chrono::Utc;
use rusqlite::{params, Connection, OptionalExtension};
use serde::Serialize;
use uuid::Uuid;

use crate::error::AppError;

pub const DEFAULT_EXCLUSION_PATTERNS: &[&str] = &[
    "node_modules",
    ".git",
    "build",
    "dist",
    "target",
    "__pycache__",
    ".cache",
    ".venv",
    ".next",
    ".nuxt",
    ".DS_Store",
    "Thumbs.db",
];

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct IndexedDirectory {
    pub id: String,
    pub path: String,
    pub label: String,
    pub is_paused: bool,
    pub exclusions: Vec<String>,
    pub last_scan_at: Option<String>,
    pub last_scan_status: String,
    pub last_error: Option<String>,
    pub file_count: u64,
    pub total_size_bytes: u64,
    pub created_at: String,
    pub updated_at: String,
}

pub fn default_exclusions_vec() -> Vec<String> {
    DEFAULT_EXCLUSION_PATTERNS
        .iter()
        .map(|s| (*s).to_string())
        .collect()
}

pub fn normalize_exclusions(patterns: Vec<String>) -> Vec<String> {
    let mut seen = HashSet::new();
    let mut normalized = Vec::new();
    for raw in patterns {
        let trimmed = raw.trim();
        if trimmed.is_empty() {
            continue;
        }
        let owned = trimmed.to_string();
        if seen.insert(owned.clone()) {
            normalized.push(owned);
        }
    }
    normalized
}

pub fn validate_directory_path(raw_path: &str) -> Result<PathBuf, AppError> {
    let trimmed = raw_path.trim();
    if trimmed.is_empty() {
        return Err(AppError::InvalidInput(
            "Directory path cannot be empty".to_string(),
        ));
    }

    let candidate = Path::new(trimmed);
    if !candidate.exists() {
        return Err(AppError::NotFound(format!(
            "Directory does not exist: {trimmed}"
        )));
    }
    if !candidate.is_dir() {
        return Err(AppError::InvalidInput(format!(
            "Selected path is not a directory: {trimmed}"
        )));
    }

    let canonical = fs::canonicalize(candidate)?;

    if canonical.parent().is_none() {
        return Err(AppError::InvalidInput(
            "Indexing the filesystem root is not allowed; select a specific folder".to_string(),
        ));
    }

    #[cfg(unix)]
    {
        for forbidden in ["/proc", "/sys", "/dev", "/run"] {
            let forbidden_path = Path::new(forbidden);
            if canonical == forbidden_path || canonical.starts_with(forbidden_path) {
                return Err(AppError::InvalidInput(format!(
                    "Indexing system virtual directory {forbidden} is not allowed"
                )));
            }
        }
    }

    Ok(canonical)
}

fn directory_label_from_path(path: &Path) -> String {
    path.file_name()
        .and_then(|n| n.to_str())
        .filter(|s| !s.is_empty())
        .map(ToOwned::to_owned)
        .unwrap_or_else(|| path.to_string_lossy().into_owned())
}

fn map_directory_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<IndexedDirectory> {
    let exclusions_json: String = row.get(4)?;
    let exclusions = serde_json::from_str::<Vec<String>>(&exclusions_json).unwrap_or_default();
    let file_count_raw: i64 = row.get(8)?;
    let total_size_raw: i64 = row.get(9)?;

    Ok(IndexedDirectory {
        id: row.get(0)?,
        path: row.get(1)?,
        label: row.get(2)?,
        is_paused: row.get::<_, i64>(3)? != 0,
        exclusions,
        last_scan_at: row.get(5)?,
        last_scan_status: row.get(6)?,
        last_error: row.get(7)?,
        file_count: u64::try_from(file_count_raw.max(0)).unwrap_or(0),
        total_size_bytes: u64::try_from(total_size_raw.max(0)).unwrap_or(0),
        created_at: row.get(10)?,
        updated_at: row.get(11)?,
    })
}

const SELECT_DIRECTORY_SQL: &str = "
    SELECT
        d.id,
        d.path,
        d.label,
        d.is_paused,
        d.exclusions_json,
        d.last_scan_at,
        d.last_scan_status,
        d.last_error,
        COALESCE(COUNT(CASE WHEN f.status = 'active' THEN 1 END), 0) AS file_count,
        COALESCE(SUM(CASE WHEN f.status = 'active' THEN f.size_bytes ELSE 0 END), 0) AS total_size_bytes,
        d.created_at,
        d.updated_at
    FROM indexed_directories d
    LEFT JOIN files f ON f.directory_id = d.id
";

pub fn list_directories(conn: &Connection) -> Result<Vec<IndexedDirectory>, AppError> {
    let sql = format!("{SELECT_DIRECTORY_SQL} GROUP BY d.id ORDER BY d.created_at ASC");
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map([], map_directory_row)?;

    let mut result = Vec::new();
    for item in rows {
        result.push(item?);
    }
    Ok(result)
}

pub fn get_directory(conn: &Connection, id: &str) -> Result<IndexedDirectory, AppError> {
    let sql = format!("{SELECT_DIRECTORY_SQL} WHERE d.id = ?1 GROUP BY d.id");
    let dir = conn
        .query_row(&sql, params![id], map_directory_row)
        .optional()?
        .ok_or_else(|| AppError::NotFound(format!("Indexed directory not found: {id}")))?;
    Ok(dir)
}

pub fn insert_directory(
    conn: &Connection,
    canonical_path: &Path,
    exclusions: Option<Vec<String>>,
) -> Result<IndexedDirectory, AppError> {
    let path_str = canonical_path.to_string_lossy().into_owned();
    let existing_id: Option<String> = conn
        .query_row(
            "SELECT id FROM indexed_directories WHERE path = ?1",
            params![path_str],
            |row| row.get(0),
        )
        .optional()?;

    if existing_id.is_some() {
        return Err(AppError::Conflict(format!(
            "Directory is already indexed: {path_str}"
        )));
    }

    let id = Uuid::new_v4().to_string();
    let label = directory_label_from_path(canonical_path);
    let resolved_exclusions = match exclusions {
        Some(items) => normalize_exclusions(items),
        None => default_exclusions_vec(),
    };
    let exclusions_json = serde_json::to_string(&resolved_exclusions)?;
    let now = Utc::now().to_rfc3339();

    conn.execute(
        "INSERT INTO indexed_directories (
            id, path, label, is_paused, exclusions_json,
            last_scan_at, last_scan_status, last_error, created_at, updated_at
        ) VALUES (?1, ?2, ?3, 0, ?4, NULL, 'idle', NULL, ?5, ?6)",
        params![id, path_str, label, exclusions_json, now, now],
    )?;

    get_directory(conn, &id)
}

pub fn set_directory_paused(
    conn: &Connection,
    id: &str,
    paused: bool,
) -> Result<IndexedDirectory, AppError> {
    let now = Utc::now().to_rfc3339();
    let new_status = if paused { "paused" } else { "idle" };
    let updated = conn.execute(
        "UPDATE indexed_directories
         SET is_paused = ?2,
             last_scan_status = ?3,
             updated_at = ?4
         WHERE id = ?1",
        params![id, i64::from(paused), new_status, now],
    )?;

    if updated == 0 {
        return Err(AppError::NotFound(format!(
            "Indexed directory not found: {id}"
        )));
    }

    get_directory(conn, id)
}

pub fn update_directory_exclusions(
    conn: &Connection,
    id: &str,
    exclusions: Vec<String>,
) -> Result<IndexedDirectory, AppError> {
    let normalized = normalize_exclusions(exclusions);
    let exclusions_json = serde_json::to_string(&normalized)?;
    let now = Utc::now().to_rfc3339();

    let updated = conn.execute(
        "UPDATE indexed_directories
         SET exclusions_json = ?2,
             updated_at = ?3
         WHERE id = ?1",
        params![id, exclusions_json, now],
    )?;

    if updated == 0 {
        return Err(AppError::NotFound(format!(
            "Indexed directory not found: {id}"
        )));
    }

    get_directory(conn, id)
}

pub fn update_directory_scan_status(
    conn: &Connection,
    id: &str,
    status: &str,
    last_scan_at: Option<&str>,
    last_error: Option<&str>,
) -> Result<(), AppError> {
    let now = Utc::now().to_rfc3339();
    conn.execute(
        "UPDATE indexed_directories
         SET last_scan_status = ?2,
             last_scan_at = COALESCE(?3, last_scan_at),
             last_error = ?4,
             updated_at = ?5
         WHERE id = ?1",
        params![id, status, last_scan_at, last_error, now],
    )?;
    Ok(())
}

pub fn delete_directory_preserving_notes(conn: &mut Connection, id: &str) -> Result<(), AppError> {
    let tx = conn.transaction()?;

    let exists: bool = tx.query_row(
        "SELECT EXISTS(SELECT 1 FROM indexed_directories WHERE id = ?1)",
        params![id],
        |row| row.get(0),
    )?;
    if !exists {
        return Err(AppError::NotFound(format!(
            "Indexed directory not found: {id}"
        )));
    }

    // Preserve any file records referenced by user notes, collections, or workspaces.
    tx.execute(
        "UPDATE files
         SET directory_id = NULL,
             status = 'missing'
         WHERE directory_id = ?1
           AND (
             EXISTS (SELECT 1 FROM note_file_relations nfr WHERE nfr.file_id = files.id)
             OR EXISTS (SELECT 1 FROM collection_files cf WHERE cf.file_id = files.id)
             OR EXISTS (SELECT 1 FROM workspace_files wf WHERE wf.file_id = files.id)
             OR EXISTS (SELECT 1 FROM pdf_annotations pa WHERE pa.file_id = files.id)
           )",
        params![id],
    )?;

    // Delete remaining unreferenced file records and their FTS entries.
    tx.execute(
        "DELETE FROM files_fts
         WHERE file_id IN (SELECT id FROM files WHERE directory_id = ?1)",
        params![id],
    )?;
    tx.execute("DELETE FROM files WHERE directory_id = ?1", params![id])?;

    tx.execute("DELETE FROM indexed_directories WHERE id = ?1", params![id])?;

    tx.commit()?;
    Ok(())
}
