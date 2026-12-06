use chrono::Utc;
use rusqlite::{params, Connection, OptionalExtension};
use serde::Serialize;

use crate::error::AppError;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ActivityRecord {
    pub id: i64,
    pub entity_type: String,
    pub entity_id: String,
    pub entity_name: Option<String>,
    pub action: String,
    pub metadata_json: String,
    pub occurred_at: String,
}

fn validate_entity_type(entity_type: &str) -> Result<&str, AppError> {
    match entity_type {
        "file" | "note" | "workspace" | "collection" => Ok(entity_type),
        _ => Err(AppError::InvalidInput(format!(
            "Unsupported entity type: {entity_type}"
        ))),
    }
}

fn validate_action(action: &str) -> Result<&str, AppError> {
    match action {
        "opened" | "modified" | "created" | "annotated" | "renamed" | "moved" => Ok(action),
        _ => Err(AppError::InvalidInput(format!(
            "Unsupported activity action: {action}"
        ))),
    }
}

pub fn toggle_favorite(
    conn: &Connection,
    entity_type: &str,
    entity_id: &str,
) -> Result<bool, AppError> {
    let etype = validate_entity_type(entity_type)?;
    let exists: Option<i64> = conn
        .query_row(
            "SELECT 1 FROM favorites WHERE entity_type = ?1 AND entity_id = ?2",
            params![etype, entity_id],
            |row| row.get(0),
        )
        .optional()?;

    if exists.is_some() {
        conn.execute(
            "DELETE FROM favorites WHERE entity_type = ?1 AND entity_id = ?2",
            params![etype, entity_id],
        )?;
        Ok(false)
    } else {
        let now = Utc::now().to_rfc3339();
        conn.execute(
            "INSERT INTO favorites (entity_type, entity_id, sort_order, created_at)
             VALUES (?1, ?2, 0, ?3)",
            params![etype, entity_id, now],
        )?;
        Ok(true)
    }
}

pub fn record_activity(
    conn: &Connection,
    entity_type: &str,
    entity_id: &str,
    action: &str,
    metadata_json: Option<&str>,
) -> Result<(), AppError> {
    let etype = validate_entity_type(entity_type)?;
    let act = validate_action(action)?;
    let meta = metadata_json.unwrap_or("{}");
    let now = Utc::now().to_rfc3339();

    conn.execute(
        "INSERT INTO recent_activity (entity_type, entity_id, action, metadata_json, occurred_at)
         VALUES (?1, ?2, ?3, ?4, ?5)",
        params![etype, entity_id, act, meta, now],
    )?;
    Ok(())
}

pub fn list_recent_activity(
    conn: &Connection,
    entity_type_filter: Option<&str>,
    limit: u64,
) -> Result<Vec<ActivityRecord>, AppError> {
    let capped = limit.clamp(1, 100) as i64;
    let sql = "
        SELECT
            ra.id,
            ra.entity_type,
            ra.entity_id,
            CASE ra.entity_type
                WHEN 'file' THEN (SELECT f.name FROM files f WHERE f.id = ra.entity_id)
                WHEN 'note' THEN (SELECT n.title FROM notes n WHERE n.id = ra.entity_id)
                WHEN 'workspace' THEN (SELECT w.name FROM workspaces w WHERE w.id = ra.entity_id)
                WHEN 'collection' THEN (SELECT c.name FROM collections c WHERE c.id = ra.entity_id)
                ELSE NULL
            END AS entity_name,
            ra.action,
            ra.metadata_json,
            ra.occurred_at
        FROM recent_activity ra
        WHERE (?1 IS NULL OR ra.entity_type = ?1)
        ORDER BY ra.occurred_at DESC, ra.id DESC
        LIMIT ?2
    ";

    let mut stmt = conn.prepare(sql)?;
    let rows = stmt.query_map(params![entity_type_filter, capped], |row| {
        Ok(ActivityRecord {
            id: row.get(0)?,
            entity_type: row.get(1)?,
            entity_id: row.get(2)?,
            entity_name: row.get(3)?,
            action: row.get(4)?,
            metadata_json: row.get(5)?,
            occurred_at: row.get(6)?,
        })
    })?;

    let mut out = Vec::new();
    for row in rows {
        out.push(row?);
    }
    Ok(out)
}
