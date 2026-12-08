use std::path::Path;

use rusqlite::types::Value;
use rusqlite::{params, params_from_iter, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};

use crate::error::AppError;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum FileCategory {
    Document,
    Code,
    Image,
    Archive,
    Other,
}

impl FileCategory {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Document => "document",
            Self::Code => "code",
            Self::Image => "image",
            Self::Archive => "archive",
            Self::Other => "other",
        }
    }

    pub fn from_db(value: &str) -> Self {
        match value {
            "document" => Self::Document,
            "code" => Self::Code,
            "image" => Self::Image,
            "archive" => Self::Archive,
            _ => Self::Other,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum FileStatus {
    Active,
    Missing,
    Inaccessible,
}

impl FileStatus {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Active => "active",
            Self::Missing => "missing",
            Self::Inaccessible => "inaccessible",
        }
    }

    pub fn from_db(value: &str) -> Self {
        match value {
            "active" => Self::Active,
            "missing" => Self::Missing,
            _ => Self::Inaccessible,
        }
    }
}

#[derive(Debug, Clone)]
pub struct FileUpsert {
    pub id: String,
    pub directory_id: String,
    pub path: String,
    pub parent_dir: String,
    pub name: String,
    pub stem: String,
    pub extension: String,
    pub category: FileCategory,
    pub mime_type: Option<String>,
    pub size_bytes: u64,
    pub created_at: Option<String>,
    pub modified_at: Option<String>,
    pub last_indexed_at: String,
    pub content_hash: Option<String>,
    pub fs_dev: Option<u64>,
    pub fs_ino: Option<u64>,
    pub status: FileStatus,
    pub extracted_text: Option<String>,
    pub text_indexed_at: Option<String>,
}

#[derive(Debug, Clone)]
pub struct ExistingFileSnapshot {
    pub id: String,
    pub path: String,
    pub size_bytes: u64,
    pub modified_at: Option<String>,
    pub fs_dev: Option<u64>,
    pub fs_ino: Option<u64>,
    pub status: FileStatus,
}

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CategoryCounts {
    pub document: u64,
    pub code: u64,
    pub image: u64,
    pub archive: u64,
    pub other: u64,
}

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct IndexStats {
    pub directories_count: u64,
    pub active_files_count: u64,
    pub missing_files_count: u64,
    pub total_size_bytes: u64,
    pub category_counts: CategoryCounts,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileRecord {
    pub id: String,
    pub directory_id: Option<String>,
    pub path: String,
    pub parent_dir: String,
    pub name: String,
    pub stem: String,
    pub extension: String,
    pub category: FileCategory,
    pub mime_type: Option<String>,
    pub size_bytes: u64,
    pub created_at: Option<String>,
    pub modified_at: Option<String>,
    pub last_indexed_at: String,
    pub content_hash: Option<String>,
    pub status: FileStatus,
    pub is_favorite: bool,
    pub last_opened_at: Option<String>,
}

#[derive(Debug, Clone, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct FileListQuery {
    pub category: Option<FileCategory>,
    pub directory_id: Option<String>,
    pub status: Option<FileStatus>,
    pub search: Option<String>,
    pub favorites_only: bool,
    pub recent_only: bool,
    pub sort_by: Option<String>,
    pub sort_dir: Option<String>,
    pub limit: Option<u64>,
    pub offset: Option<u64>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PagedFileList {
    pub items: Vec<FileRecord>,
    pub total: u64,
    pub has_more: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LinkedEntitySummary {
    pub id: String,
    pub name: String,
    pub icon: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileDetail {
    pub file: FileRecord,
    pub collections: Vec<LinkedEntitySummary>,
    pub workspaces: Vec<LinkedEntitySummary>,
    pub note_count: u64,
    pub tags: Vec<String>,
}

pub const FILE_SELECT_FROM: &str = "
    SELECT
        f.id,
        f.directory_id,
        f.path,
        f.parent_dir,
        f.name,
        f.stem,
        f.extension,
        f.category,
        f.mime_type,
        f.size_bytes,
        f.created_at,
        f.modified_at,
        f.last_indexed_at,
        f.content_hash,
        f.status,
        EXISTS(
            SELECT 1 FROM favorites fav
            WHERE fav.entity_type = 'file' AND fav.entity_id = f.id
        ) AS is_favorite,
        (
            SELECT MAX(ra.occurred_at)
            FROM recent_activity ra
            WHERE ra.entity_type = 'file' AND ra.entity_id = f.id AND ra.action = 'opened'
        ) AS last_opened_at
    FROM files f
";

pub fn map_file_record(row: &rusqlite::Row<'_>) -> rusqlite::Result<FileRecord> {
    let category_raw: String = row.get(7)?;
    let size_raw: i64 = row.get(9)?;
    let status_raw: String = row.get(14)?;
    let is_fav_raw: i64 = row.get(15)?;

    Ok(FileRecord {
        id: row.get(0)?,
        directory_id: row.get(1)?,
        path: row.get(2)?,
        parent_dir: row.get(3)?,
        name: row.get(4)?,
        stem: row.get(5)?,
        extension: row.get(6)?,
        category: FileCategory::from_db(&category_raw),
        mime_type: row.get(8)?,
        size_bytes: u64::try_from(size_raw.max(0)).unwrap_or(0),
        created_at: row.get(10)?,
        modified_at: row.get(11)?,
        last_indexed_at: row.get(12)?,
        content_hash: row.get(13)?,
        status: FileStatus::from_db(&status_raw),
        is_favorite: is_fav_raw != 0,
        last_opened_at: row.get(16)?,
    })
}

pub fn load_directory_file_snapshots(
    conn: &Connection,
    directory_id: &str,
) -> Result<Vec<ExistingFileSnapshot>, AppError> {
    let mut stmt = conn.prepare(
        "SELECT id, path, size_bytes, modified_at, fs_dev, fs_ino, status
         FROM files
         WHERE directory_id = ?1",
    )?;
    let rows = stmt.query_map(params![directory_id], |row| {
        let size_raw: i64 = row.get(2)?;
        let dev_raw: Option<i64> = row.get(4)?;
        let ino_raw: Option<i64> = row.get(5)?;
        let status_raw: String = row.get(6)?;

        Ok(ExistingFileSnapshot {
            id: row.get(0)?,
            path: row.get(1)?,
            size_bytes: u64::try_from(size_raw.max(0)).unwrap_or(0),
            modified_at: row.get(3)?,
            fs_dev: dev_raw.map(|v| v as u64),
            fs_ino: ino_raw.map(|v| v as u64),
            status: FileStatus::from_db(&status_raw),
        })
    })?;

    let mut result = Vec::new();
    for item in rows {
        result.push(item?);
    }
    Ok(result)
}

fn upsert_fts_entry(
    tx: &rusqlite::Transaction<'_>,
    file_id: &str,
    item: &FileUpsert,
) -> Result<(), AppError> {
    tx.execute("DELETE FROM files_fts WHERE file_id = ?1", params![file_id])?;
    tx.execute(
        "INSERT INTO files_fts (file_id, name, extension, parent_dir, path, extracted_text)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
        params![
            file_id,
            item.name,
            item.extension,
            item.parent_dir,
            item.path,
            item.extracted_text.as_deref().unwrap_or("")
        ],
    )?;
    Ok(())
}

pub fn upsert_file_in_tx(
    tx: &rusqlite::Transaction<'_>,
    item: &FileUpsert,
) -> Result<String, AppError> {
    let size_i64 = i64::try_from(item.size_bytes).unwrap_or(i64::MAX);
    let dev_i64 = item.fs_dev.map(|v| v as i64);
    let ino_i64 = item.fs_ino.map(|v| v as i64);
    let dir_id_opt = if item.directory_id.is_empty() {
        None
    } else {
        Some(item.directory_id.as_str())
    };

    let existing_id: Option<String> = tx
        .query_row(
            "SELECT id FROM files WHERE path = ?1",
            params![item.path],
            |row| row.get(0),
        )
        .optional()?;

    let resolved_id = existing_id.unwrap_or_else(|| item.id.clone());

    tx.execute(
        "INSERT INTO files (
            id, directory_id, path, parent_dir, name, stem, extension,
            category, mime_type, size_bytes, created_at, modified_at,
            last_indexed_at, content_hash, fs_dev, fs_ino, status, text_indexed_at
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18)
        ON CONFLICT(path) DO UPDATE SET
            directory_id = COALESCE(excluded.directory_id, files.directory_id),
            parent_dir = excluded.parent_dir,
            name = excluded.name,
            stem = excluded.stem,
            extension = excluded.extension,
            category = excluded.category,
            mime_type = excluded.mime_type,
            size_bytes = excluded.size_bytes,
            created_at = COALESCE(files.created_at, excluded.created_at),
            modified_at = excluded.modified_at,
            last_indexed_at = excluded.last_indexed_at,
            content_hash = COALESCE(excluded.content_hash, files.content_hash),
            fs_dev = excluded.fs_dev,
            fs_ino = excluded.fs_ino,
            status = excluded.status,
            text_indexed_at = COALESCE(excluded.text_indexed_at, files.text_indexed_at)",
        params![
            resolved_id,
            dir_id_opt,
            item.path,
            item.parent_dir,
            item.name,
            item.stem,
            item.extension,
            item.category.as_str(),
            item.mime_type,
            size_i64,
            item.created_at,
            item.modified_at,
            item.last_indexed_at,
            item.content_hash,
            dev_i64,
            ino_i64,
            item.status.as_str(),
            item.text_indexed_at,
        ],
    )?;

    upsert_fts_entry(tx, &resolved_id, item)?;
    Ok(resolved_id)
}

pub fn upsert_file_batch(conn: &mut Connection, items: &[FileUpsert]) -> Result<(), AppError> {
    if items.is_empty() {
        return Ok(());
    }

    let tx = conn.transaction()?;

    for item in items {
        upsert_file_in_tx(&tx, item)?;
    }

    tx.commit()?;
    Ok(())
}

pub fn reconcile_moved_file(
    conn: &mut Connection,
    file_id: &str,
    item: &FileUpsert,
) -> Result<(), AppError> {
    let dir_opt = if item.directory_id.is_empty() {
        None
    } else {
        Some(item.directory_id.as_str())
    };
    reconcile_moved_file_with_dir(conn, file_id, dir_opt, item)
}

pub fn reconcile_moved_file_with_dir(
    conn: &mut Connection,
    file_id: &str,
    directory_id: Option<&str>,
    item: &FileUpsert,
) -> Result<(), AppError> {
    let tx = conn.transaction()?;

    let occupant_id: Option<String> = tx
        .query_row(
            "SELECT id FROM files WHERE path = ?1 AND id <> ?2",
            params![item.path, file_id],
            |row| row.get(0),
        )
        .optional()?;

    if let Some(stale_id) = occupant_id {
        tx.execute(
            "DELETE FROM files_fts WHERE file_id = ?1",
            params![stale_id],
        )?;
        tx.execute("DELETE FROM files WHERE id = ?1", params![stale_id])?;
    }

    let size_i64 = i64::try_from(item.size_bytes).unwrap_or(i64::MAX);
    let dev_i64 = item.fs_dev.map(|v| v as i64);
    let ino_i64 = item.fs_ino.map(|v| v as i64);

    tx.execute(
        "UPDATE files
         SET directory_id = ?2,
             path = ?3,
             parent_dir = ?4,
             name = ?5,
             stem = ?6,
             extension = ?7,
             category = ?8,
             mime_type = ?9,
             size_bytes = ?10,
             modified_at = ?11,
             last_indexed_at = ?12,
             content_hash = COALESCE(?13, content_hash),
             fs_dev = ?14,
             fs_ino = ?15,
             status = 'active',
             text_indexed_at = COALESCE(?16, text_indexed_at)
         WHERE id = ?1",
        params![
            file_id,
            directory_id,
            item.path,
            item.parent_dir,
            item.name,
            item.stem,
            item.extension,
            item.category.as_str(),
            item.mime_type,
            size_i64,
            item.modified_at,
            item.last_indexed_at,
            item.content_hash,
            dev_i64,
            ino_i64,
            item.text_indexed_at,
        ],
    )?;

    upsert_fts_entry(&tx, file_id, item)?;

    tx.execute(
        "UPDATE note_file_relations
         SET file_path_snapshot = ?2,
             file_name_snapshot = ?3
         WHERE file_id = ?1",
        params![file_id, item.path, item.name],
    )?;

    tx.commit()?;
    Ok(())
}

pub fn mark_files_missing(conn: &mut Connection, file_ids: &[String]) -> Result<usize, AppError> {
    if file_ids.is_empty() {
        return Ok(0);
    }

    let tx = conn.transaction()?;
    let mut updated_count = 0usize;
    for id in file_ids {
        updated_count += tx.execute(
            "UPDATE files SET status = 'missing' WHERE id = ?1 AND status <> 'missing'",
            params![id],
        )?;
    }
    tx.commit()?;
    Ok(updated_count)
}

pub fn mark_path_missing(
    conn: &Connection,
    directory_id: &str,
    path: &str,
) -> Result<bool, AppError> {
    let changed = conn.execute(
        "UPDATE files
         SET status = 'missing'
         WHERE directory_id = ?1 AND path = ?2 AND status <> 'missing'",
        params![directory_id, path],
    )?;
    Ok(changed > 0)
}

pub fn find_directory_containing_path(
    conn: &Connection,
    target_path: &Path,
) -> Result<Option<String>, AppError> {
    let mut stmt = conn.prepare("SELECT id, path FROM indexed_directories")?;
    let rows = stmt.query_map([], |row| {
        Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
    })?;

    let mut best_match: Option<(usize, String)> = None;
    for item in rows {
        let (dir_id, dir_path_str) = item?;
        let dir_path = Path::new(&dir_path_str);
        if target_path.starts_with(dir_path) {
            let len = dir_path_str.len();
            if best_match
                .as_ref()
                .is_none_or(|(best_len, _)| len > *best_len)
            {
                best_match = Some((len, dir_id));
            }
        }
    }
    Ok(best_match.map(|(_, id)| id))
}

pub fn get_file_record(conn: &Connection, file_id: &str) -> Result<FileRecord, AppError> {
    let sql = format!("{FILE_SELECT_FROM} WHERE f.id = ?1");
    conn.query_row(&sql, params![file_id], map_file_record)
        .optional()?
        .ok_or_else(|| AppError::NotFound(format!("Indexed file not found: {file_id}")))
}

pub fn get_file_detail(conn: &Connection, file_id: &str) -> Result<FileDetail, AppError> {
    let file = get_file_record(conn, file_id)?;

    let mut col_stmt = conn.prepare(
        "SELECT c.id, c.name, c.icon
         FROM collections c
         JOIN collection_files cf ON cf.collection_id = c.id
         WHERE cf.file_id = ?1
         ORDER BY c.sort_order ASC, c.name COLLATE NOCASE ASC",
    )?;
    let collections = col_stmt
        .query_map(params![file_id], |row| {
            Ok(LinkedEntitySummary {
                id: row.get(0)?,
                name: row.get(1)?,
                icon: row.get(2)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;

    let mut ws_stmt = conn.prepare(
        "SELECT w.id, w.name, w.icon
         FROM workspaces w
         JOIN workspace_files wf ON wf.workspace_id = w.id
         WHERE wf.file_id = ?1
         ORDER BY w.sort_order ASC, w.name COLLATE NOCASE ASC",
    )?;
    let workspaces = ws_stmt
        .query_map(params![file_id], |row| {
            Ok(LinkedEntitySummary {
                id: row.get(0)?,
                name: row.get(1)?,
                icon: row.get(2)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;

    let note_count_raw: i64 = conn.query_row(
        "SELECT COUNT(DISTINCT note_id) FROM note_file_relations WHERE file_id = ?1",
        params![file_id],
        |row| row.get(0),
    )?;

    let mut tag_stmt = conn.prepare(
        "SELECT t.name
         FROM tags t
         JOIN file_tags ft ON ft.tag_id = t.id
         WHERE ft.file_id = ?1
         ORDER BY t.name COLLATE NOCASE ASC",
    )?;
    let tags = tag_stmt
        .query_map(params![file_id], |row| row.get::<_, String>(0))?
        .collect::<Result<Vec<_>, _>>()?;

    Ok(FileDetail {
        file,
        collections,
        workspaces,
        note_count: u64::try_from(note_count_raw.max(0)).unwrap_or(0),
        tags,
    })
}

pub fn list_files_paged(
    conn: &Connection,
    query: &FileListQuery,
) -> Result<PagedFileList, AppError> {
    let mut clauses: Vec<String> = Vec::new();
    let mut bind_values: Vec<Value> = Vec::new();

    if let Some(status) = query.status {
        clauses.push("f.status = ?".to_string());
        bind_values.push(Value::Text(status.as_str().to_string()));
    } else {
        clauses.push("f.status != 'missing'".to_string());
    }

    if let Some(category) = query.category {
        clauses.push("f.category = ?".to_string());
        bind_values.push(Value::Text(category.as_str().to_string()));
    }

    if let Some(ref directory_id) = query.directory_id {
        let trimmed = directory_id.trim();
        if !trimmed.is_empty() {
            clauses.push("f.directory_id = ?".to_string());
            bind_values.push(Value::Text(trimmed.to_string()));
        }
    }

    if query.favorites_only {
        clauses.push(
            "EXISTS(SELECT 1 FROM favorites fav WHERE fav.entity_type = 'file' AND fav.entity_id = f.id)"
                .to_string(),
        );
    }

    if query.recent_only {
        clauses.push(
            "(EXISTS(SELECT 1 FROM recent_activity ra WHERE ra.entity_type = 'file' AND ra.entity_id = f.id) OR f.modified_at IS NOT NULL)"
                .to_string(),
        );
    }

    if let Some(ref search_raw) = query.search {
        let trimmed = search_raw.trim();
        if !trimmed.is_empty() {
            let escaped = trimmed
                .replace('\\', "\\\\")
                .replace('%', "\\%")
                .replace('_', "\\_");
            let pattern = format!("%{escaped}%");
            clauses.push(
                "(f.name LIKE ? ESCAPE '\\' OR f.parent_dir LIKE ? ESCAPE '\\' OR f.extension LIKE ? ESCAPE '\\')"
                    .to_string(),
            );
            bind_values.push(Value::Text(pattern.clone()));
            bind_values.push(Value::Text(pattern.clone()));
            bind_values.push(Value::Text(pattern));
        }
    }

    let where_sql = if clauses.is_empty() {
        String::new()
    } else {
        format!("WHERE {}", clauses.join(" AND "))
    };

    let count_sql = format!("SELECT COUNT(*) FROM files f {where_sql}");
    let total_raw: i64 = conn.query_row(&count_sql, params_from_iter(bind_values.iter()), |r| {
        r.get(0)
    })?;
    let total = u64::try_from(total_raw.max(0)).unwrap_or(0);

    let sort_dir = match query.sort_dir.as_deref() {
        Some("asc") => "ASC",
        Some("desc") => "DESC",
        _ => match query.sort_by.as_deref() {
            Some("name") | Some("type") => "ASC",
            _ => "DESC",
        },
    };

    let order_by_sql = match query.sort_by.as_deref() {
        Some("name") => format!("f.name COLLATE NOCASE {sort_dir}, f.id ASC"),
        Some("size") => format!("f.size_bytes {sort_dir}, f.name COLLATE NOCASE ASC"),
        Some("type") => {
            format!("f.category {sort_dir}, f.extension COLLATE NOCASE {sort_dir}, f.name COLLATE NOCASE ASC")
        }
        Some("recent") => format!(
            "COALESCE((SELECT MAX(ra.occurred_at) FROM recent_activity ra WHERE ra.entity_type = 'file' AND ra.entity_id = f.id), f.modified_at, f.last_indexed_at) {sort_dir}, f.name COLLATE NOCASE ASC"
        ),
        _ => format!("COALESCE(f.modified_at, f.last_indexed_at) {sort_dir}, f.name COLLATE NOCASE ASC"),
    };

    let limit = query.limit.unwrap_or(200).clamp(1, 1000);
    let offset = query.offset.unwrap_or(0);

    let list_sql =
        format!("{FILE_SELECT_FROM} {where_sql} ORDER BY {order_by_sql} LIMIT ? OFFSET ?");
    let mut query_values = bind_values;
    query_values.push(Value::Integer(limit as i64));
    query_values.push(Value::Integer(offset as i64));

    let mut stmt = conn.prepare(&list_sql)?;
    let items = stmt
        .query_map(params_from_iter(query_values.iter()), map_file_record)?
        .collect::<Result<Vec<_>, _>>()?;

    let has_more = offset.saturating_add(items.len() as u64) < total;

    Ok(PagedFileList {
        items,
        total,
        has_more,
    })
}

pub fn list_recent_opened_files(
    conn: &Connection,
    limit: u64,
) -> Result<Vec<FileRecord>, AppError> {
    let capped = limit.clamp(1, 50) as i64;
    let sql = format!(
        "{FILE_SELECT_FROM}
         WHERE f.status = 'active'
           AND EXISTS (
             SELECT 1 FROM recent_activity ra
             WHERE ra.entity_type = 'file' AND ra.entity_id = f.id AND ra.action = 'opened'
           )
         ORDER BY last_opened_at DESC, f.name COLLATE NOCASE ASC
         LIMIT ?1"
    );
    let mut stmt = conn.prepare(&sql)?;
    let items = stmt
        .query_map(params![capped], map_file_record)?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(items)
}

pub fn list_recently_modified_files(
    conn: &Connection,
    limit: u64,
) -> Result<Vec<FileRecord>, AppError> {
    let capped = limit.clamp(1, 50) as i64;
    let sql = format!(
        "{FILE_SELECT_FROM}
         WHERE f.status = 'active'
         ORDER BY COALESCE(f.modified_at, f.last_indexed_at) DESC, f.name COLLATE NOCASE ASC
         LIMIT ?1"
    );
    let mut stmt = conn.prepare(&sql)?;
    let items = stmt
        .query_map(params![capped], map_file_record)?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(items)
}

pub fn list_favorite_files(conn: &Connection, limit: u64) -> Result<Vec<FileRecord>, AppError> {
    let capped = limit.clamp(1, 50) as i64;
    let sql = format!(
        "{FILE_SELECT_FROM}
         JOIN favorites fav ON fav.entity_type = 'file' AND fav.entity_id = f.id
         WHERE f.status != 'missing'
         ORDER BY fav.sort_order ASC, fav.created_at DESC
         LIMIT ?1"
    );
    let mut stmt = conn.prepare(&sql)?;
    let items = stmt
        .query_map(params![capped], map_file_record)?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(items)
}

pub fn get_index_stats(conn: &Connection) -> Result<IndexStats, AppError> {
    let directories_count: i64 =
        conn.query_row("SELECT COUNT(*) FROM indexed_directories", [], |r| r.get(0))?;

    let (active_raw, missing_raw, total_size_raw): (i64, i64, i64) = conn.query_row(
        "SELECT
            COALESCE(SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END), 0),
            COALESCE(SUM(CASE WHEN status = 'missing' THEN 1 ELSE 0 END), 0),
            COALESCE(SUM(CASE WHEN status = 'active' THEN size_bytes ELSE 0 END), 0)
         FROM files",
        [],
        |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
    )?;

    let mut category_counts = CategoryCounts::default();
    let mut stmt = conn.prepare(
        "SELECT category, COUNT(*)
         FROM files
         WHERE status = 'active'
         GROUP BY category",
    )?;
    let rows = stmt.query_map([], |row| {
        let cat: String = row.get(0)?;
        let count: i64 = row.get(1)?;
        Ok((cat, count))
    })?;

    for item in rows {
        let (cat, count) = item?;
        let val = u64::try_from(count.max(0)).unwrap_or(0);
        match cat.as_str() {
            "document" => category_counts.document = val,
            "code" => category_counts.code = val,
            "image" => category_counts.image = val,
            "archive" => category_counts.archive = val,
            _ => category_counts.other = val,
        }
    }

    Ok(IndexStats {
        directories_count: u64::try_from(directories_count.max(0)).unwrap_or(0),
        active_files_count: u64::try_from(active_raw.max(0)).unwrap_or(0),
        missing_files_count: u64::try_from(missing_raw.max(0)).unwrap_or(0),
        total_size_bytes: u64::try_from(total_size_raw.max(0)).unwrap_or(0),
        category_counts,
    })
}
