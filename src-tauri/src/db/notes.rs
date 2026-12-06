use chrono::Utc;
use rusqlite::{params, params_from_iter, types::Value, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::db::activity::record_activity;
use crate::db::files::get_file_record;
use crate::error::AppError;
use crate::search::sanitize_fts_query;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NoteFileLink {
    pub id: String,
    pub note_id: String,
    pub file_id: Option<String>,
    pub file_path_snapshot: String,
    pub file_name_snapshot: String,
    pub pdf_page: Option<i64>,
    pub file_status: Option<String>,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NoteSummary {
    pub id: String,
    pub title: String,
    pub excerpt: String,
    pub workspace_id: Option<String>,
    pub workspace_name: Option<String>,
    pub is_pinned: bool,
    pub is_favorite: bool,
    pub tags: Vec<String>,
    pub file_link_count: u64,
    pub linked_files: Vec<NoteFileLink>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NoteRecord {
    pub id: String,
    pub title: String,
    pub content_md: String,
    pub workspace_id: Option<String>,
    pub workspace_name: Option<String>,
    pub is_pinned: bool,
    pub is_favorite: bool,
    pub tags: Vec<String>,
    pub linked_files: Vec<NoteFileLink>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct NoteListQuery {
    pub filter: Option<String>,
    pub search: Option<String>,
    pub tag: Option<String>,
    pub workspace_id: Option<String>,
    pub file_id: Option<String>,
    pub pdf_page: Option<i64>,
    pub limit: Option<u64>,
}

#[derive(Debug, Clone, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct CreateNoteInput {
    pub title: Option<String>,
    pub content_md: Option<String>,
    pub workspace_id: Option<String>,
    pub is_pinned: bool,
    pub tags: Vec<String>,
    pub file_id: Option<String>,
    pub pdf_page: Option<i64>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateNoteInput {
    pub id: String,
    pub title: Option<String>,
    pub content_md: Option<String>,
    pub workspace_id: Option<String>,
    #[serde(default)]
    pub clear_workspace: bool,
    pub is_pinned: Option<bool>,
    pub tags: Option<Vec<String>>,
}

fn normalize_tags(tags: Vec<String>) -> Vec<String> {
    let mut seen = std::collections::HashSet::new();
    let mut out = Vec::new();
    for raw in tags {
        let cleaned = raw.trim().trim_start_matches('#');
        if cleaned.is_empty() {
            continue;
        }
        let lower = cleaned.to_ascii_lowercase();
        if seen.insert(lower) {
            out.push(cleaned.to_string());
        }
    }
    out
}

fn validate_pdf_page(pdf_page: Option<i64>) -> Result<Option<i64>, AppError> {
    if let Some(page) = pdf_page {
        if page < 1 {
            return Err(AppError::InvalidInput(
                "PDF page number must be >= 1".to_string(),
            ));
        }
    }
    Ok(pdf_page)
}

fn build_excerpt(content_md: &str) -> String {
    let flattened = content_md
        .lines()
        .map(|l| l.trim().trim_start_matches('#').trim())
        .filter(|l| !l.is_empty())
        .collect::<Vec<_>>()
        .join(" ");
    let mut chars = flattened.chars();
    let preview: String = chars.by_ref().take(160).collect();
    if chars.next().is_some() {
        format!("{preview}…")
    } else {
        preview
    }
}

fn fetch_note_tags(conn: &Connection, note_id: &str) -> Result<Vec<String>, AppError> {
    let mut stmt = conn.prepare(
        "SELECT t.name
         FROM tags t
         JOIN note_tags nt ON nt.tag_id = t.id
         WHERE nt.note_id = ?1
         ORDER BY t.name COLLATE NOCASE ASC",
    )?;
    let rows = stmt
        .query_map(params![note_id], |row| row.get::<_, String>(0))?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(rows)
}

fn fetch_note_links(conn: &Connection, note_id: &str) -> Result<Vec<NoteFileLink>, AppError> {
    let mut stmt = conn.prepare(
        "SELECT
            nfr.id,
            nfr.note_id,
            nfr.file_id,
            COALESCE(f.path, nfr.file_path_snapshot),
            COALESCE(f.name, nfr.file_name_snapshot),
            nfr.pdf_page,
            f.status,
            nfr.created_at
         FROM note_file_relations nfr
         LEFT JOIN files f ON f.id = nfr.file_id
         WHERE nfr.note_id = ?1
         ORDER BY nfr.created_at ASC",
    )?;
    let rows = stmt
        .query_map(params![note_id], |row| {
            Ok(NoteFileLink {
                id: row.get(0)?,
                note_id: row.get(1)?,
                file_id: row.get(2)?,
                file_path_snapshot: row.get(3)?,
                file_name_snapshot: row.get(4)?,
                pdf_page: row.get(5)?,
                file_status: row.get(6)?,
                created_at: row.get(7)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(rows)
}

fn sync_note_tags_tx(
    tx: &rusqlite::Transaction<'_>,
    note_id: &str,
    tags: Vec<String>,
) -> Result<Vec<String>, AppError> {
    tx.execute("DELETE FROM note_tags WHERE note_id = ?1", params![note_id])?;
    let clean = normalize_tags(tags);
    let now = Utc::now().to_rfc3339();

    for tag in &clean {
        let existing_id: Option<String> = tx
            .query_row(
                "SELECT id FROM tags WHERE name = ?1 COLLATE NOCASE",
                params![tag],
                |row| row.get(0),
            )
            .optional()?;
        let tag_id = match existing_id {
            Some(id) => id,
            None => {
                let id = Uuid::new_v4().to_string();
                tx.execute(
                    "INSERT INTO tags (id, name, color, created_at) VALUES (?1, ?2, NULL, ?3)",
                    params![id, tag, now],
                )?;
                id
            }
        };
        tx.execute(
            "INSERT OR IGNORE INTO note_tags (note_id, tag_id) VALUES (?1, ?2)",
            params![note_id, tag_id],
        )?;
    }

    Ok(clean)
}

fn sync_note_fts_tx(
    tx: &rusqlite::Transaction<'_>,
    note_id: &str,
    title: &str,
    content_md: &str,
    tags: &[String],
) -> Result<(), AppError> {
    let tags_text = tags.join(" ");
    tx.execute("DELETE FROM notes_fts WHERE note_id = ?1", params![note_id])?;
    tx.execute(
        "INSERT INTO notes_fts (note_id, title, content_md, tags_text)
         VALUES (?1, ?2, ?3, ?4)",
        params![note_id, title, content_md, tags_text],
    )?;
    Ok(())
}

fn escape_like(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for ch in input.chars() {
        match ch {
            '\\' | '%' | '_' => {
                out.push('\\');
                out.push(ch);
            }
            _ => out.push(ch),
        }
    }
    out
}

pub fn get_note(conn: &Connection, id: &str) -> Result<NoteRecord, AppError> {
    let row_opt = conn
        .query_row(
            "SELECT
                n.id,
                n.title,
                n.content_md,
                n.workspace_id,
                w.name,
                n.is_pinned,
                EXISTS(
                    SELECT 1 FROM favorites fav
                    WHERE fav.entity_type = 'note' AND fav.entity_id = n.id
                ) AS is_favorite,
                n.created_at,
                n.updated_at
             FROM notes n
             LEFT JOIN workspaces w ON w.id = n.workspace_id
             WHERE n.id = ?1",
            params![id],
            |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, String>(1)?,
                    row.get::<_, String>(2)?,
                    row.get::<_, Option<String>>(3)?,
                    row.get::<_, Option<String>>(4)?,
                    row.get::<_, i64>(5)? != 0,
                    row.get::<_, i64>(6)? != 0,
                    row.get::<_, String>(7)?,
                    row.get::<_, String>(8)?,
                ))
            },
        )
        .optional()?;

    let (
        id,
        title,
        content_md,
        workspace_id,
        workspace_name,
        is_pinned,
        is_favorite,
        created_at,
        updated_at,
    ) = row_opt.ok_or_else(|| AppError::NotFound(format!("Note not found: {id}")))?;

    let tags = fetch_note_tags(conn, &id)?;
    let linked_files = fetch_note_links(conn, &id)?;

    Ok(NoteRecord {
        id,
        title,
        content_md,
        workspace_id,
        workspace_name,
        is_pinned,
        is_favorite,
        tags,
        linked_files,
        created_at,
        updated_at,
    })
}

pub fn list_notes(conn: &Connection, query: &NoteListQuery) -> Result<Vec<NoteSummary>, AppError> {
    let mut joins = String::new();
    let mut clauses: Vec<String> = Vec::new();
    let mut bind_values: Vec<Value> = Vec::new();
    let mut order_by = "n.is_pinned DESC, n.updated_at DESC, n.title COLLATE NOCASE ASC";

    let trimmed_search = query.search.as_deref().unwrap_or("").trim();
    if !trimmed_search.is_empty() {
        if let Some(fts_expr) = sanitize_fts_query(trimmed_search) {
            joins.push_str(" JOIN notes_fts nf ON nf.note_id = n.id");
            clauses.push("notes_fts MATCH ?".to_string());
            bind_values.push(Value::Text(fts_expr));
            order_by =
                "bm25(notes_fts, 0.0, 6.0, 2.0, 1.5) ASC, n.is_pinned DESC, n.updated_at DESC";
        } else {
            let pattern = format!("%{}%", escape_like(trimmed_search));
            clauses.push("(n.title LIKE ? ESCAPE '\\' OR n.content_md LIKE ? ESCAPE '\\')".into());
            bind_values.push(Value::Text(pattern.clone()));
            bind_values.push(Value::Text(pattern));
        }
    }

    match query.filter.as_deref() {
        Some("personal") => {
            clauses.push(
                "NOT EXISTS (SELECT 1 FROM note_file_relations nfr WHERE nfr.note_id = n.id)"
                    .to_string(),
            );
        }
        Some("file-linked") => {
            clauses.push(
                "EXISTS (SELECT 1 FROM note_file_relations nfr WHERE nfr.note_id = n.id)"
                    .to_string(),
            );
        }
        Some("favorites") => {
            clauses.push(
                "EXISTS (SELECT 1 FROM favorites fav WHERE fav.entity_type = 'note' AND fav.entity_id = n.id)"
                    .to_string(),
            );
        }
        _ => {}
    }

    if let Some(ref tag) = query.tag {
        let cleaned = tag.trim().trim_start_matches('#');
        if !cleaned.is_empty() {
            clauses.push(
                "EXISTS (
                    SELECT 1 FROM note_tags nt
                    JOIN tags t ON t.id = nt.tag_id
                    WHERE nt.note_id = n.id AND t.name = ? COLLATE NOCASE
                )"
                .to_string(),
            );
            bind_values.push(Value::Text(cleaned.to_string()));
        }
    }

    if let Some(ref workspace_id) = query.workspace_id {
        let ws = workspace_id.trim();
        if !ws.is_empty() {
            clauses.push("n.workspace_id = ?".to_string());
            bind_values.push(Value::Text(ws.to_string()));
        }
    }

    if let Some(ref file_id) = query.file_id {
        let fid = file_id.trim();
        if !fid.is_empty() {
            if let Some(page) = query.pdf_page {
                clauses.push(
                    "EXISTS (
                        SELECT 1 FROM note_file_relations nfr
                        WHERE nfr.note_id = n.id AND nfr.file_id = ? AND nfr.pdf_page = ?
                    )"
                    .to_string(),
                );
                bind_values.push(Value::Text(fid.to_string()));
                bind_values.push(Value::Integer(page));
            } else {
                clauses.push(
                    "EXISTS (
                        SELECT 1 FROM note_file_relations nfr
                        WHERE nfr.note_id = n.id AND nfr.file_id = ?
                    )"
                    .to_string(),
                );
                bind_values.push(Value::Text(fid.to_string()));
            }
        }
    }

    let where_sql = if clauses.is_empty() {
        String::new()
    } else {
        format!("WHERE {}", clauses.join(" AND "))
    };

    let limit = query.limit.unwrap_or(200).clamp(1, 500) as i64;
    let sql = format!(
        "SELECT
            n.id,
            n.title,
            n.content_md,
            n.workspace_id,
            w.name,
            n.is_pinned,
            EXISTS(
                SELECT 1 FROM favorites fav
                WHERE fav.entity_type = 'note' AND fav.entity_id = n.id
            ) AS is_favorite,
            (SELECT COUNT(*) FROM note_file_relations nfr WHERE nfr.note_id = n.id) AS file_link_count,
            n.created_at,
            n.updated_at
         FROM notes n
         LEFT JOIN workspaces w ON w.id = n.workspace_id
         {joins}
         {where_sql}
         ORDER BY {order_by}
         LIMIT ?"
    );

    bind_values.push(Value::Integer(limit));

    let mut stmt = conn.prepare(&sql)?;
    let raw_rows = stmt
        .query_map(params_from_iter(bind_values.iter()), |row| {
            let link_count_raw: i64 = row.get(7)?;
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, String>(2)?,
                row.get::<_, Option<String>>(3)?,
                row.get::<_, Option<String>>(4)?,
                row.get::<_, i64>(5)? != 0,
                row.get::<_, i64>(6)? != 0,
                u64::try_from(link_count_raw.max(0)).unwrap_or(0),
                row.get::<_, String>(8)?,
                row.get::<_, String>(9)?,
            ))
        })?
        .collect::<Result<Vec<_>, _>>()?;

    let mut out = Vec::with_capacity(raw_rows.len());
    for (
        id,
        title,
        content_md,
        workspace_id,
        workspace_name,
        is_pinned,
        is_favorite,
        file_link_count,
        created_at,
        updated_at,
    ) in raw_rows
    {
        let tags = fetch_note_tags(conn, &id)?;
        let linked_files = fetch_note_links(conn, &id)?;
        out.push(NoteSummary {
            id,
            title,
            excerpt: build_excerpt(&content_md),
            workspace_id,
            workspace_name,
            is_pinned,
            is_favorite,
            tags,
            file_link_count,
            linked_files,
            created_at,
            updated_at,
        });
    }

    Ok(out)
}

pub fn create_note(conn: &mut Connection, input: CreateNoteInput) -> Result<NoteRecord, AppError> {
    let pdf_page = validate_pdf_page(input.pdf_page)?;
    let title = match input.title {
        Some(t) if !t.trim().is_empty() => t.trim().to_string(),
        _ => "Untitled Note".to_string(),
    };
    let content_md = input.content_md.unwrap_or_default();
    let workspace_id = input
        .workspace_id
        .map(|w| w.trim().to_string())
        .filter(|w| !w.is_empty());

    let file_snapshot = if let Some(ref fid) = input.file_id {
        let trimmed = fid.trim();
        if trimmed.is_empty() {
            None
        } else {
            let file = get_file_record(conn, trimmed)?;
            Some(file)
        }
    } else {
        None
    };

    if let Some(ref ws_id) = workspace_id {
        let exists: bool = conn.query_row(
            "SELECT EXISTS(SELECT 1 FROM workspaces WHERE id = ?1)",
            params![ws_id],
            |row| row.get(0),
        )?;
        if !exists {
            return Err(AppError::NotFound(format!("Workspace not found: {ws_id}")));
        }
    }

    let id = Uuid::new_v4().to_string();
    let now = Utc::now().to_rfc3339();
    let tx = conn.transaction()?;

    tx.execute(
        "INSERT INTO notes (id, title, content_md, workspace_id, is_pinned, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?6)",
        params![
            id,
            title,
            content_md,
            workspace_id,
            if input.is_pinned { 1_i64 } else { 0_i64 },
            now,
        ],
    )?;

    let synced_tags = sync_note_tags_tx(&tx, &id, input.tags)?;
    sync_note_fts_tx(&tx, &id, &title, &content_md, &synced_tags)?;

    if let Some(file) = file_snapshot {
        let rel_id = Uuid::new_v4().to_string();
        tx.execute(
            "INSERT INTO note_file_relations (id, note_id, file_id, file_path_snapshot, file_name_snapshot, pdf_page, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            params![rel_id, id, file.id, file.path, file.name, pdf_page, now],
        )?;
    }

    tx.commit()?;
    record_activity(conn, "note", &id, "created", None)?;
    get_note(conn, &id)
}

pub fn update_note(conn: &mut Connection, input: UpdateNoteInput) -> Result<NoteRecord, AppError> {
    let existing = get_note(conn, &input.id)?;

    let next_title = match input.title {
        Some(t) => {
            let trimmed = t.trim();
            if trimmed.is_empty() {
                "Untitled Note".to_string()
            } else {
                trimmed.to_string()
            }
        }
        None => existing.title,
    };
    let next_content = input.content_md.unwrap_or(existing.content_md);
    let next_pinned = input.is_pinned.unwrap_or(existing.is_pinned);
    let next_workspace_id = if input.clear_workspace {
        None
    } else if let Some(ws) = input.workspace_id {
        let trimmed = ws.trim().to_string();
        if trimmed.is_empty() {
            None
        } else {
            let exists: bool = conn.query_row(
                "SELECT EXISTS(SELECT 1 FROM workspaces WHERE id = ?1)",
                params![trimmed],
                |row| row.get(0),
            )?;
            if !exists {
                return Err(AppError::NotFound(format!(
                    "Workspace not found: {trimmed}"
                )));
            }
            Some(trimmed)
        }
    } else {
        existing.workspace_id
    };

    let now = Utc::now().to_rfc3339();
    let tx = conn.transaction()?;

    tx.execute(
        "UPDATE notes
         SET title = ?2,
             content_md = ?3,
             workspace_id = ?4,
             is_pinned = ?5,
             updated_at = ?6
         WHERE id = ?1",
        params![
            input.id,
            next_title,
            next_content,
            next_workspace_id,
            if next_pinned { 1_i64 } else { 0_i64 },
            now,
        ],
    )?;

    let synced_tags = if let Some(tags) = input.tags {
        sync_note_tags_tx(&tx, &input.id, tags)?
    } else {
        existing.tags
    };

    sync_note_fts_tx(&tx, &input.id, &next_title, &next_content, &synced_tags)?;
    tx.commit()?;

    record_activity(conn, "note", &input.id, "modified", None)?;
    get_note(conn, &input.id)
}

pub fn delete_note(conn: &mut Connection, id: &str) -> Result<(), AppError> {
    let tx = conn.transaction()?;
    tx.execute("DELETE FROM notes_fts WHERE note_id = ?1", params![id])?;
    tx.execute(
        "DELETE FROM favorites WHERE entity_type = 'note' AND entity_id = ?1",
        params![id],
    )?;
    let affected = tx.execute("DELETE FROM notes WHERE id = ?1", params![id])?;
    if affected == 0 {
        return Err(AppError::NotFound(format!("Note not found: {id}")));
    }
    tx.commit()?;
    Ok(())
}

pub fn toggle_note_favorite(conn: &Connection, id: &str) -> Result<bool, AppError> {
    let exists: bool = conn.query_row(
        "SELECT EXISTS(SELECT 1 FROM notes WHERE id = ?1)",
        params![id],
        |row| row.get(0),
    )?;
    if !exists {
        return Err(AppError::NotFound(format!("Note not found: {id}")));
    }
    crate::db::activity::toggle_favorite(conn, "note", id)
}

pub fn link_note_to_file(
    conn: &Connection,
    note_id: &str,
    file_id: &str,
    pdf_page: Option<i64>,
) -> Result<NoteFileLink, AppError> {
    let note_exists: bool = conn.query_row(
        "SELECT EXISTS(SELECT 1 FROM notes WHERE id = ?1)",
        params![note_id],
        |row| row.get(0),
    )?;
    if !note_exists {
        return Err(AppError::NotFound(format!("Note not found: {note_id}")));
    }

    let valid_page = validate_pdf_page(pdf_page)?;
    let file = get_file_record(conn, file_id)?;

    let existing_id: Option<String> = conn
        .query_row(
            "SELECT id FROM note_file_relations
             WHERE note_id = ?1 AND file_id = ?2 AND pdf_page IS ?3",
            params![note_id, file.id, valid_page],
            |row| row.get(0),
        )
        .optional()?;

    if let Some(rel_id) = existing_id {
        let links = fetch_note_links(conn, note_id)?;
        if let Some(link) = links.into_iter().find(|l| l.id == rel_id) {
            return Ok(link);
        }
    }

    let rel_id = Uuid::new_v4().to_string();
    let now = Utc::now().to_rfc3339();
    conn.execute(
        "INSERT INTO note_file_relations (id, note_id, file_id, file_path_snapshot, file_name_snapshot, pdf_page, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
        params![
            rel_id,
            note_id,
            file.id,
            file.path,
            file.name,
            valid_page,
            now,
        ],
    )?;

    let meta = serde_json::json!({
        "fileId": file.id,
        "pdfPage": valid_page,
    })
    .to_string();
    record_activity(conn, "note", note_id, "annotated", Some(&meta))?;

    Ok(NoteFileLink {
        id: rel_id,
        note_id: note_id.to_string(),
        file_id: Some(file.id),
        file_path_snapshot: file.path,
        file_name_snapshot: file.name,
        pdf_page: valid_page,
        file_status: Some(file.status.as_str().to_string()),
        created_at: now,
    })
}

pub fn unlink_note_from_file(conn: &Connection, relation_id: &str) -> Result<(), AppError> {
    let affected = conn.execute(
        "DELETE FROM note_file_relations WHERE id = ?1",
        params![relation_id],
    )?;
    if affected == 0 {
        return Err(AppError::NotFound(format!(
            "Note file link not found: {relation_id}"
        )));
    }
    Ok(())
}

pub fn list_note_tags(conn: &Connection) -> Result<Vec<String>, AppError> {
    let mut stmt = conn.prepare(
        "SELECT DISTINCT t.name
         FROM tags t
         JOIN note_tags nt ON nt.tag_id = t.id
         ORDER BY t.name COLLATE NOCASE ASC",
    )?;
    let rows = stmt
        .query_map([], |row| row.get::<_, String>(0))?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(rows)
}

#[cfg(test)]
mod tests {
    use std::fs;
    use std::sync::atomic::AtomicBool;

    use tempfile::TempDir;

    use super::*;
    use crate::db::directories::{insert_directory, validate_directory_path};
    use crate::db::viewer::{
        create_pdf_annotation, list_pdf_annotations, CreatePdfAnnotationInput,
    };
    use crate::db::Database;
    use crate::fs_ops::{delete_file, rename_file};
    use crate::indexer::scanner::scan_directory;

    #[test]
    fn personal_and_file_notes_crud_fts_tags_and_favorites() {
        let temp = TempDir::new().expect("temp dir");
        let code_file = temp.path().join("train.py");
        fs::write(&code_file, "def train():\n    pass\n").expect("write py");

        let mut db = Database::open_in_memory().expect("in-memory db");
        let canonical = validate_directory_path(temp.path().to_str().unwrap()).expect("valid dir");
        let dir = db
            .with_conn(|conn| insert_directory(conn, &canonical, None))
            .expect("insert dir");
        scan_directory(&db, &dir, "notes-crud", &AtomicBool::new(false), |_| {}).expect("scan");

        let file_id: String = db
            .with_conn(|conn| {
                conn.query_row("SELECT id FROM files WHERE name = 'train.py'", [], |r| {
                    r.get(0)
                })
                .map_err(Into::into)
            })
            .expect("file id");

        let personal = db
            .with_conn_mut(|conn| {
                create_note(
                    conn,
                    CreateNoteInput {
                        title: Some("Research Ideas".to_string()),
                        content_md: Some(
                            "Explore Sparse Attention variants for segmentation.".into(),
                        ),
                        tags: vec!["#research".to_string(), "vision".to_string()],
                        is_pinned: true,
                        ..Default::default()
                    },
                )
            })
            .expect("create personal note");
        assert_eq!(personal.tags, vec!["research", "vision"]);
        assert!(personal.is_pinned);

        let linked = db
            .with_conn_mut(|conn| {
                create_note(
                    conn,
                    CreateNoteInput {
                        title: Some("Training Hyperparameters".to_string()),
                        content_md: Some("Cosine LR with warmup over 50 epochs.".into()),
                        file_id: Some(file_id.clone()),
                        tags: vec!["ml".to_string()],
                        ..Default::default()
                    },
                )
            })
            .expect("create linked note");
        assert_eq!(linked.linked_files.len(), 1);
        assert_eq!(linked.linked_files[0].file_name_snapshot, "train.py");

        let fav_state = db
            .with_conn(|conn| toggle_note_favorite(conn, &linked.id))
            .expect("favorite note");
        assert!(fav_state);

        // Filter queries
        let personal_only = db
            .with_conn(|conn| {
                list_notes(
                    conn,
                    &NoteListQuery {
                        filter: Some("personal".to_string()),
                        ..Default::default()
                    },
                )
            })
            .expect("personal filter");
        assert_eq!(personal_only.len(), 1);
        assert_eq!(personal_only[0].id, personal.id);

        let file_linked_only = db
            .with_conn(|conn| {
                list_notes(
                    conn,
                    &NoteListQuery {
                        filter: Some("file-linked".to_string()),
                        ..Default::default()
                    },
                )
            })
            .expect("file-linked filter");
        assert_eq!(file_linked_only.len(), 1);
        assert_eq!(file_linked_only[0].id, linked.id);

        let favorites_only = db
            .with_conn(|conn| {
                list_notes(
                    conn,
                    &NoteListQuery {
                        filter: Some("favorites".to_string()),
                        ..Default::default()
                    },
                )
            })
            .expect("favorites filter");
        assert_eq!(favorites_only.len(), 1);
        assert_eq!(favorites_only[0].id, linked.id);

        // FTS5 search query matches content and tags
        let search_hits = db
            .with_conn(|conn| {
                list_notes(
                    conn,
                    &NoteListQuery {
                        search: Some("Cosine".to_string()),
                        ..Default::default()
                    },
                )
            })
            .expect("fts search");
        assert_eq!(search_hits.len(), 1);
        assert_eq!(search_hits[0].id, linked.id);

        // Update + list tags
        let updated = db
            .with_conn_mut(|conn| {
                update_note(
                    conn,
                    UpdateNoteInput {
                        id: personal.id.clone(),
                        title: Some("Updated Research Plan".to_string()),
                        content_md: Some("Switched focus to UNet++ baseline.".to_string()),
                        workspace_id: None,
                        clear_workspace: false,
                        is_pinned: Some(false),
                        tags: Some(vec!["architecture".to_string()]),
                    },
                )
            })
            .expect("update note");
        assert_eq!(updated.title, "Updated Research Plan");
        assert_eq!(updated.tags, vec!["architecture"]);

        let distinct_tags = db.with_conn(list_note_tags).expect("list tags");
        assert_eq!(distinct_tags, vec!["architecture", "ml"]);

        // Delete removes note without affecting disk file
        db.with_conn_mut(|conn| delete_note(conn, &personal.id))
            .expect("delete note");
        assert!(code_file.exists());
        let _ = &mut db;
    }

    #[test]
    fn pdf_page_notes_and_annotations_survive_restart_rename_move_and_delete() {
        let temp = TempDir::new().expect("temp dir");
        let data_dir = temp.path().join("appdata");
        let db_path = data_dir.join("filepilot.db");
        let corpus_dir = temp.path().join("papers");
        let sub_dir = corpus_dir.join("2026");
        fs::create_dir_all(&sub_dir).expect("create corpus dirs");

        let original_pdf = corpus_dir.join("paper.pdf");
        fs::write(&original_pdf, b"%PDF-1.4\n%unique-inode-payload-keep-me\n").expect("write pdf");

        let (file_id, note_id, ann_id) = {
            let db = Database::open(&db_path).expect("open disk db");
            let canonical =
                validate_directory_path(corpus_dir.to_str().unwrap()).expect("valid corpus");
            let dir = db
                .with_conn(|conn| insert_directory(conn, &canonical, None))
                .expect("insert dir");
            scan_directory(&db, &dir, "surv-1", &AtomicBool::new(false), |_| {})
                .expect("initial scan");

            let fid: String = db
                .with_conn(|conn| {
                    conn.query_row("SELECT id FROM files WHERE name = 'paper.pdf'", [], |r| {
                        r.get(0)
                    })
                    .map_err(Into::into)
                })
                .expect("file id");

            let note = db
                .with_conn_mut(|conn| {
                    create_note(
                        conn,
                        CreateNoteInput {
                            title: Some("YOLO Backbone Observation".to_string()),
                            content_md: Some("Page 4 explains CSPDarknet bottlenecks.".to_string()),
                            file_id: Some(fid.clone()),
                            pdf_page: Some(4),
                            tags: vec!["yolo".to_string()],
                            ..Default::default()
                        },
                    )
                })
                .expect("create pdf page note");

            let ann = db
                .with_conn(|conn| {
                    create_pdf_annotation(
                        conn,
                        CreatePdfAnnotationInput {
                            file_id: fid.clone(),
                            page_number: 4,
                            annotation_type: "note_anchor".to_string(),
                            label: "YOLO Backbone Observation".to_string(),
                            color: "#5B8DEF".to_string(),
                            rects_json: "[]".to_string(),
                            note_id: Some(note.id.clone()),
                        },
                    )
                })
                .expect("create pdf annotation");

            (fid, note.id, ann.id)
        };

        // 1) Simulate full application restart
        {
            let db = Database::open(&db_path).expect("reopen disk db after restart");
            let loaded = db
                .with_conn(|conn| get_note(conn, &note_id))
                .expect("note after restart");
            assert_eq!(loaded.linked_files.len(), 1);
            assert_eq!(loaded.linked_files[0].pdf_page, Some(4));
            assert_eq!(loaded.linked_files[0].file_name_snapshot, "paper.pdf");

            let anns = db
                .with_conn(|conn| list_pdf_annotations(conn, &file_id))
                .expect("annotations after restart");
            assert_eq!(anns.len(), 1);
            assert_eq!(anns[0].id, ann_id);
            assert_eq!(anns[0].note_id.as_deref(), Some(note_id.as_str()));

            // 2) Rename through safe FilePilot operation
            let renamed = rename_file(&db, &file_id, "yolo_v8.pdf").expect("rename file");
            assert_eq!(renamed.id, file_id);

            let after_rename = db
                .with_conn(|conn| get_note(conn, &note_id))
                .expect("note after rename");
            assert_eq!(
                after_rename.linked_files[0].file_name_snapshot,
                "yolo_v8.pdf"
            );
            assert_eq!(after_rename.linked_files[0].pdf_page, Some(4));

            // 3) Simulate external OS move into subdirectory + incremental directory rescan
            let renamed_path = corpus_dir.join("yolo_v8.pdf");
            let moved_path = sub_dir.join("yolo_v8.pdf");
            fs::rename(&renamed_path, &moved_path).expect("external fs move");

            let dir = db
                .with_conn(|conn| {
                    let dirs = crate::db::directories::list_directories(conn)?;
                    Ok(dirs.into_iter().next().expect("indexed dir"))
                })
                .expect("get dir");
            let summary = scan_directory(&db, &dir, "surv-move", &AtomicBool::new(false), |_| {})
                .expect("rescan after external move");
            assert_eq!(summary.moved, 1);

            let after_move = db
                .with_conn(|conn| get_note(conn, &note_id))
                .expect("note after external move");
            assert_eq!(
                after_move.linked_files[0].file_id.as_deref(),
                Some(file_id.as_str())
            );
            assert_eq!(after_move.linked_files[0].pdf_page, Some(4));
            assert!(after_move.linked_files[0]
                .file_path_snapshot
                .ends_with("2026/yolo_v8.pdf"));

            let anns_after_move = db
                .with_conn(|conn| list_pdf_annotations(conn, &file_id))
                .expect("annotations after move");
            assert_eq!(anns_after_move.len(), 1);
            assert_eq!(anns_after_move[0].page_number, 4);

            // 4) Delete original file on disk -> DB preserves missing record + notes + annotations
            delete_file(&db, &file_id, true, true).expect("delete file");
        }

        // 5) Reopen DB after file deletion -> confirm note, PDF page link, & FTS remain intact
        let db = Database::open(&db_path).expect("reopen after file delete");
        let after_delete = db
            .with_conn(|conn| get_note(conn, &note_id))
            .expect("note survives file deletion");
        assert_eq!(after_delete.linked_files.len(), 1);
        assert_eq!(after_delete.linked_files[0].pdf_page, Some(4));
        assert_eq!(
            after_delete.linked_files[0].file_status.as_deref(),
            Some("missing")
        );

        let fts_hits = db
            .with_conn(|conn| {
                list_notes(
                    conn,
                    &NoteListQuery {
                        search: Some("CSPDarknet".to_string()),
                        ..Default::default()
                    },
                )
            })
            .expect("fts search after file delete");
        assert_eq!(fts_hits.len(), 1);
        assert_eq!(fts_hits[0].id, note_id);
    }
}
