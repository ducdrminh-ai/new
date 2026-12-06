use chrono::Utc;
use rusqlite::{params, Connection, OptionalExtension};
use serde::Serialize;
use uuid::Uuid;

use crate::db::activity::{record_activity, ActivityRecord};
use crate::db::collections::{get_collection_summary, CollectionSummary};
use crate::db::files::{map_file_record, FileRecord, FILE_SELECT_FROM};
use crate::error::AppError;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceSummary {
    pub id: String,
    pub name: String,
    pub description: String,
    pub icon: String,
    pub sort_order: i64,
    pub file_count: u64,
    pub pinned_count: u64,
    pub note_count: u64,
    pub last_opened_at: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceFileItem {
    pub file: FileRecord,
    pub is_pinned: bool,
    pub sort_order: i64,
    pub added_at: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceDetail {
    pub workspace: WorkspaceSummary,
    pub files: Vec<WorkspaceFileItem>,
    pub collections: Vec<CollectionSummary>,
    pub recent_activity: Vec<ActivityRecord>,
}

const SELECT_WORKSPACE_SQL: &str = "
    SELECT
        w.id,
        w.name,
        w.description,
        w.icon,
        w.sort_order,
        (SELECT COUNT(*) FROM workspace_files wf WHERE wf.workspace_id = w.id) AS file_count,
        (SELECT COUNT(*) FROM workspace_files wf WHERE wf.workspace_id = w.id AND wf.is_pinned = 1) AS pinned_count,
        (SELECT COUNT(*) FROM notes n WHERE n.workspace_id = w.id) AS note_count,
        w.last_opened_at,
        w.created_at,
        w.updated_at
    FROM workspaces w
";

fn map_workspace_summary(row: &rusqlite::Row<'_>) -> rusqlite::Result<WorkspaceSummary> {
    let fc: i64 = row.get(5)?;
    let pc: i64 = row.get(6)?;
    let nc: i64 = row.get(7)?;
    Ok(WorkspaceSummary {
        id: row.get(0)?,
        name: row.get(1)?,
        description: row.get(2)?,
        icon: row.get(3)?,
        sort_order: row.get(4)?,
        file_count: u64::try_from(fc.max(0)).unwrap_or(0),
        pinned_count: u64::try_from(pc.max(0)).unwrap_or(0),
        note_count: u64::try_from(nc.max(0)).unwrap_or(0),
        last_opened_at: row.get(8)?,
        created_at: row.get(9)?,
        updated_at: row.get(10)?,
    })
}

pub fn list_workspaces(conn: &Connection) -> Result<Vec<WorkspaceSummary>, AppError> {
    let sql =
        format!("{SELECT_WORKSPACE_SQL} ORDER BY w.sort_order ASC, w.name COLLATE NOCASE ASC");
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt
        .query_map([], map_workspace_summary)?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(rows)
}

pub fn get_workspace_summary(
    conn: &Connection,
    workspace_id: &str,
) -> Result<WorkspaceSummary, AppError> {
    let sql = format!("{SELECT_WORKSPACE_SQL} WHERE w.id = ?1");
    conn.query_row(&sql, params![workspace_id], map_workspace_summary)
        .optional()?
        .ok_or_else(|| AppError::NotFound(format!("Workspace not found: {workspace_id}")))
}

pub fn get_workspace_detail(
    conn: &Connection,
    workspace_id: &str,
) -> Result<WorkspaceDetail, AppError> {
    let workspace = get_workspace_summary(conn, workspace_id)?;

    let files_sql = "
        SELECT
            f.id, f.directory_id, f.path, f.parent_dir, f.name, f.stem, f.extension,
            f.category, f.mime_type, f.size_bytes, f.created_at, f.modified_at,
            f.last_indexed_at, f.content_hash, f.status,
            EXISTS(
                SELECT 1 FROM favorites fav
                WHERE fav.entity_type = 'file' AND fav.entity_id = f.id
            ) AS is_favorite,
            (
                SELECT MAX(ra.occurred_at)
                FROM recent_activity ra
                WHERE ra.entity_type = 'file' AND ra.entity_id = f.id AND ra.action = 'opened'
            ) AS last_opened_at,
            wf.is_pinned,
            wf.sort_order,
            wf.added_at
         FROM files f
         JOIN workspace_files wf ON wf.file_id = f.id
         WHERE wf.workspace_id = ?1
         ORDER BY wf.is_pinned DESC, wf.sort_order ASC, f.name COLLATE NOCASE ASC";
    let _ = FILE_SELECT_FROM;

    let mut file_stmt = conn.prepare(files_sql)?;
    let files = file_stmt
        .query_map(params![workspace_id], |row| {
            let file = map_file_record(row)?;
            let is_pinned: i64 = row.get(17)?;
            let sort_order: i64 = row.get(18)?;
            let added_at: String = row.get(19)?;
            Ok(WorkspaceFileItem {
                file,
                is_pinned: is_pinned != 0,
                sort_order,
                added_at,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;

    let mut col_stmt = conn.prepare(
        "SELECT collection_id FROM workspace_collections WHERE workspace_id = ?1 ORDER BY added_at ASC",
    )?;
    let col_ids = col_stmt
        .query_map(params![workspace_id], |row| row.get::<_, String>(0))?
        .collect::<Result<Vec<_>, _>>()?;
    let mut collections = Vec::with_capacity(col_ids.len());
    for cid in col_ids {
        if let Ok(col) = get_collection_summary(conn, &cid) {
            collections.push(col);
        }
    }

    let mut act_stmt = conn.prepare(
        "SELECT
            ra.id, ra.entity_type, ra.entity_id,
            CASE ra.entity_type
                WHEN 'file' THEN (SELECT f.name FROM files f WHERE f.id = ra.entity_id)
                WHEN 'workspace' THEN (SELECT w.name FROM workspaces w WHERE w.id = ra.entity_id)
                WHEN 'note' THEN (SELECT n.title FROM notes n WHERE n.id = ra.entity_id)
                ELSE NULL
            END,
            ra.action, ra.metadata_json, ra.occurred_at
         FROM recent_activity ra
         WHERE (ra.entity_type = 'workspace' AND ra.entity_id = ?1)
            OR (
                ra.entity_type = 'file'
                AND ra.entity_id IN (SELECT file_id FROM workspace_files WHERE workspace_id = ?1)
            )
         ORDER BY ra.occurred_at DESC, ra.id DESC
         LIMIT 15",
    )?;
    let recent_activity = act_stmt
        .query_map(params![workspace_id], |row| {
            Ok(ActivityRecord {
                id: row.get(0)?,
                entity_type: row.get(1)?,
                entity_id: row.get(2)?,
                entity_name: row.get(3)?,
                action: row.get(4)?,
                metadata_json: row.get(5)?,
                occurred_at: row.get(6)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;

    Ok(WorkspaceDetail {
        workspace,
        files,
        collections,
        recent_activity,
    })
}

pub fn create_workspace(
    conn: &mut Connection,
    name: &str,
    description: &str,
    icon: Option<&str>,
) -> Result<WorkspaceSummary, AppError> {
    let trimmed_name = name.trim();
    if trimmed_name.is_empty() {
        return Err(AppError::InvalidInput(
            "Workspace name cannot be empty".to_string(),
        ));
    }

    let id = Uuid::new_v4().to_string();
    let now = Utc::now().to_rfc3339();
    let clean_icon = icon
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("briefcase");

    let tx = conn.transaction()?;
    let next_order: i64 = tx.query_row(
        "SELECT COALESCE(MAX(sort_order) + 1, 0) FROM workspaces",
        [],
        |r| r.get(0),
    )?;
    tx.execute(
        "INSERT INTO workspaces (
            id, name, description, icon, sort_order, last_opened_at, created_at, updated_at
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?6, ?6)",
        params![
            id,
            trimmed_name,
            description.trim(),
            clean_icon,
            next_order,
            now
        ],
    )?;
    record_activity(&tx, "workspace", &id, "created", None)?;
    tx.commit()?;

    get_workspace_summary(conn, &id)
}

pub fn update_workspace(
    conn: &Connection,
    workspace_id: &str,
    name: &str,
    description: &str,
    icon: &str,
) -> Result<WorkspaceSummary, AppError> {
    let trimmed_name = name.trim();
    if trimmed_name.is_empty() {
        return Err(AppError::InvalidInput(
            "Workspace name cannot be empty".to_string(),
        ));
    }
    let clean_icon = if icon.trim().is_empty() {
        "briefcase"
    } else {
        icon.trim()
    };
    let updated = conn.execute(
        "UPDATE workspaces
         SET name = ?2, description = ?3, icon = ?4, updated_at = ?5
         WHERE id = ?1",
        params![
            workspace_id,
            trimmed_name,
            description.trim(),
            clean_icon,
            Utc::now().to_rfc3339()
        ],
    )?;
    if updated == 0 {
        return Err(AppError::NotFound(format!(
            "Workspace not found: {workspace_id}"
        )));
    }
    get_workspace_summary(conn, workspace_id)
}

pub fn delete_workspace(conn: &Connection, workspace_id: &str) -> Result<(), AppError> {
    let deleted = conn.execute(
        "DELETE FROM workspaces WHERE id = ?1",
        params![workspace_id],
    )?;
    if deleted == 0 {
        return Err(AppError::NotFound(format!(
            "Workspace not found: {workspace_id}"
        )));
    }
    Ok(())
}

pub fn record_workspace_opened(conn: &Connection, workspace_id: &str) -> Result<(), AppError> {
    let now = Utc::now().to_rfc3339();
    let updated = conn.execute(
        "UPDATE workspaces SET last_opened_at = ?2 WHERE id = ?1",
        params![workspace_id, now],
    )?;
    if updated == 0 {
        return Err(AppError::NotFound(format!(
            "Workspace not found: {workspace_id}"
        )));
    }
    record_activity(conn, "workspace", workspace_id, "opened", None)?;
    Ok(())
}

pub fn add_files_to_workspace(
    conn: &mut Connection,
    workspace_id: &str,
    file_ids: &[String],
) -> Result<usize, AppError> {
    let exists: bool = conn.query_row(
        "SELECT EXISTS(SELECT 1 FROM workspaces WHERE id = ?1)",
        params![workspace_id],
        |r| r.get(0),
    )?;
    if !exists {
        return Err(AppError::NotFound(format!(
            "Workspace not found: {workspace_id}"
        )));
    }

    let tx = conn.transaction()?;
    let mut next_order: i64 = tx.query_row(
        "SELECT COALESCE(MAX(sort_order) + 1, 0) FROM workspace_files WHERE workspace_id = ?1",
        params![workspace_id],
        |r| r.get(0),
    )?;
    let now = Utc::now().to_rfc3339();
    let mut added = 0usize;

    for file_id in file_ids {
        let changed = tx.execute(
            "INSERT OR IGNORE INTO workspace_files (workspace_id, file_id, is_pinned, sort_order, added_at)
             VALUES (?1, ?2, 0, ?3, ?4)",
            params![workspace_id, file_id, next_order, now],
        )?;
        if changed > 0 {
            next_order += 1;
            added += changed;
        }
    }

    tx.execute(
        "UPDATE workspaces SET updated_at = ?2 WHERE id = ?1",
        params![workspace_id, now],
    )?;
    tx.commit()?;
    Ok(added)
}

pub fn remove_file_from_workspace(
    conn: &Connection,
    workspace_id: &str,
    file_id: &str,
) -> Result<(), AppError> {
    conn.execute(
        "DELETE FROM workspace_files WHERE workspace_id = ?1 AND file_id = ?2",
        params![workspace_id, file_id],
    )?;
    Ok(())
}

pub fn toggle_workspace_file_pin(
    conn: &Connection,
    workspace_id: &str,
    file_id: &str,
    pinned: bool,
) -> Result<(), AppError> {
    let updated = conn.execute(
        "UPDATE workspace_files SET is_pinned = ?3 WHERE workspace_id = ?1 AND file_id = ?2",
        params![workspace_id, file_id, i64::from(pinned)],
    )?;
    if updated == 0 {
        return Err(AppError::NotFound(
            "File is not part of this workspace".to_string(),
        ));
    }
    Ok(())
}

pub fn link_collection_to_workspace(
    conn: &Connection,
    workspace_id: &str,
    collection_id: &str,
) -> Result<(), AppError> {
    conn.execute(
        "INSERT OR IGNORE INTO workspace_collections (workspace_id, collection_id, added_at)
         VALUES (?1, ?2, ?3)",
        params![workspace_id, collection_id, Utc::now().to_rfc3339()],
    )?;
    Ok(())
}

pub fn unlink_collection_from_workspace(
    conn: &Connection,
    workspace_id: &str,
    collection_id: &str,
) -> Result<(), AppError> {
    conn.execute(
        "DELETE FROM workspace_collections WHERE workspace_id = ?1 AND collection_id = ?2",
        params![workspace_id, collection_id],
    )?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use std::fs;
    use std::sync::atomic::AtomicBool;

    use tempfile::tempdir;

    use super::{
        add_files_to_workspace, create_workspace, delete_workspace, get_workspace_detail,
        link_collection_to_workspace, remove_file_from_workspace, toggle_workspace_file_pin,
        unlink_collection_from_workspace,
    };
    use crate::db::collections::create_collection;
    use crate::db::directories::{insert_directory, validate_directory_path};
    use crate::db::files::{get_file_detail, list_files_paged, FileListQuery};
    use crate::db::Database;
    use crate::indexer::scanner::scan_directory;

    #[test]
    fn workspaces_pin_files_link_collections_and_leave_filesystem_untouched() {
        let workspace = tempdir().unwrap();
        let root = workspace.path().join("ml_project");
        fs::create_dir_all(&root).unwrap();
        fs::write(root.join("train.py"), b"print('train')").unwrap();
        fs::write(root.join("dataset.yaml"), b"classes: 3").unwrap();

        let db = Database::open_in_memory().unwrap();
        let canonical = validate_directory_path(root.to_str().unwrap()).unwrap();
        let dir = db
            .with_conn(|conn| insert_directory(conn, &canonical, None))
            .unwrap();
        scan_directory(&db, &dir, "w1", &AtomicBool::new(false), |_| {}).unwrap();

        let files = db
            .with_conn(|conn| {
                list_files_paged(
                    conn,
                    &FileListQuery {
                        sort_by: Some("name".to_string()),
                        sort_dir: Some("asc".to_string()),
                        ..Default::default()
                    },
                )
            })
            .unwrap();
        let yaml_id = files.items[0].id.clone();
        let py_id = files.items[1].id.clone();

        let ws1 = db
            .with_conn_mut(|conn| {
                create_workspace(
                    conn,
                    "Brain Tumor Detection",
                    "UNet experiments",
                    Some("cpu"),
                )
            })
            .unwrap();
        let ws2 = db
            .with_conn_mut(|conn| create_workspace(conn, "Paper Draft", "IEEE draft", None))
            .unwrap();

        let col = db
            .with_conn_mut(|conn| create_collection(conn, "Datasets", "", None, vec![]))
            .unwrap();

        db.with_conn_mut(|conn| {
            add_files_to_workspace(conn, &ws1.id, &[yaml_id.clone(), py_id.clone()])
        })
        .unwrap();
        db.with_conn_mut(|conn| {
            add_files_to_workspace(conn, &ws2.id, std::slice::from_ref(&py_id))
        })
        .unwrap();
        db.with_conn(|conn| toggle_workspace_file_pin(conn, &ws1.id, &py_id, true))
            .unwrap();
        db.with_conn(|conn| link_collection_to_workspace(conn, &ws1.id, &col.id))
            .unwrap();

        let detail = db
            .with_conn(|conn| get_workspace_detail(conn, &ws1.id))
            .unwrap();
        assert_eq!(detail.workspace.pinned_count, 1);
        assert_eq!(detail.files[0].file.id, py_id);
        assert!(detail.files[0].is_pinned);
        assert_eq!(detail.collections.len(), 1);

        let file_detail = db.with_conn(|conn| get_file_detail(conn, &py_id)).unwrap();
        assert_eq!(file_detail.workspaces.len(), 2);

        db.with_conn(|conn| unlink_collection_from_workspace(conn, &ws1.id, &col.id))
            .unwrap();
        db.with_conn(|conn| remove_file_from_workspace(conn, &ws1.id, &yaml_id))
            .unwrap();
        db.with_conn(|conn| delete_workspace(conn, &ws1.id))
            .unwrap();

        // Physical files remain untouched.
        assert_eq!(fs::read(root.join("train.py")).unwrap(), b"print('train')");
        assert_eq!(fs::read(root.join("dataset.yaml")).unwrap(), b"classes: 3");
    }
}
