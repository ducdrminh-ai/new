use std::time::Instant;

use rusqlite::types::Value;
use rusqlite::{params_from_iter, Connection};
use serde::{Deserialize, Serialize};

use crate::db::files::{
    list_files_paged, map_file_record, FileCategory, FileListQuery, FileRecord, FileStatus,
};
use crate::error::AppError;

#[derive(Debug, Clone, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct SearchQuery {
    pub query: String,
    pub category: Option<FileCategory>,
    pub directory_id: Option<String>,
    pub extension: Option<String>,
    pub favorites_only: bool,
    pub limit: Option<u64>,
    pub offset: Option<u64>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileSearchHit {
    pub file: FileRecord,
    pub score: f64,
    pub snippet: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NoteSearchHit {
    pub id: String,
    pub title: String,
    pub snippet: Option<String>,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchResponse {
    pub files: Vec<FileSearchHit>,
    pub notes: Vec<NoteSearchHit>,
    pub total_files: u64,
    pub total_notes: u64,
    pub took_ms: u64,
}

pub fn sanitize_fts_query(raw: &str) -> Option<String> {
    let tokens: Vec<String> = raw
        .split(|c: char| !c.is_alphanumeric() && c != '_')
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|tok| format!("\"{tok}\"*"))
        .collect();

    if tokens.is_empty() {
        None
    } else {
        Some(tokens.join(" "))
    }
}

fn escape_like(raw: &str) -> String {
    raw.replace('\\', "\\\\")
        .replace('%', "\\%")
        .replace('_', "\\_")
}

pub fn search_global(conn: &Connection, query: &SearchQuery) -> Result<SearchResponse, AppError> {
    let started = Instant::now();
    let trimmed = query.query.trim();
    let limit = query.limit.unwrap_or(40).clamp(1, 200);
    let offset = query.offset.unwrap_or(0);

    if trimmed.is_empty() {
        let paged = list_files_paged(
            conn,
            &FileListQuery {
                category: query.category,
                directory_id: query.directory_id.clone(),
                status: Some(FileStatus::Active),
                search: None,
                favorites_only: query.favorites_only,
                recent_only: false,
                sort_by: Some("modified".to_string()),
                sort_dir: Some("desc".to_string()),
                limit: Some(limit),
                offset: Some(offset),
            },
        )?;
        let files = paged
            .items
            .into_iter()
            .map(|file| FileSearchHit {
                file,
                score: 0.0,
                snippet: None,
            })
            .collect();
        return Ok(SearchResponse {
            files,
            notes: Vec::new(),
            total_files: paged.total,
            total_notes: 0,
            took_ms: started.elapsed().as_millis() as u64,
        });
    }

    if let Some(fts_expr) = sanitize_fts_query(trimmed) {
        let mut clauses = vec![
            "files_fts MATCH ?".to_string(),
            "f.status != 'missing'".to_string(),
        ];
        let mut bind_values: Vec<Value> = vec![Value::Text(fts_expr.clone())];

        if let Some(category) = query.category {
            clauses.push("f.category = ?".to_string());
            bind_values.push(Value::Text(category.as_str().to_string()));
        }
        if let Some(ref directory_id) = query.directory_id {
            let d = directory_id.trim();
            if !d.is_empty() {
                clauses.push("f.directory_id = ?".to_string());
                bind_values.push(Value::Text(d.to_string()));
            }
        }
        if let Some(ref ext) = query.extension {
            let cleaned = ext.trim().trim_start_matches('.').to_ascii_lowercase();
            if !cleaned.is_empty() {
                clauses.push("f.extension = ?".to_string());
                bind_values.push(Value::Text(cleaned));
            }
        }
        if query.favorites_only {
            clauses.push(
                "EXISTS(SELECT 1 FROM favorites fav WHERE fav.entity_type = 'file' AND fav.entity_id = f.id)"
                    .to_string(),
            );
        }

        let where_sql = format!("WHERE {}", clauses.join(" AND "));
        let count_sql = format!(
            "SELECT COUNT(*) FROM files_fts JOIN files f ON f.id = files_fts.file_id {where_sql}"
        );
        let total_files_raw: i64 =
            conn.query_row(&count_sql, params_from_iter(bind_values.iter()), |r| {
                r.get(0)
            })?;
        let total_files = u64::try_from(total_files_raw.max(0)).unwrap_or(0);

        let sql = format!(
            "SELECT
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
                bm25(files_fts, 0.0, 10.0, 4.0, 3.0, 2.0, 1.0) AS rank_score,
                NULLIF(snippet(files_fts, 5, '<mark>', '</mark>', '…', 18), '') AS text_snippet
             FROM files_fts
             JOIN files f ON f.id = files_fts.file_id
             {where_sql}
             ORDER BY rank_score ASC, f.name COLLATE NOCASE ASC
             LIMIT ? OFFSET ?"
        );

        let mut list_params = bind_values;
        list_params.push(Value::Integer(limit as i64));
        list_params.push(Value::Integer(offset as i64));

        let mut stmt = conn.prepare(&sql)?;
        let files = stmt
            .query_map(params_from_iter(list_params.iter()), |row| {
                let file = map_file_record(row)?;
                let score: f64 = row.get(17)?;
                let snippet: Option<String> = row.get(18)?;
                Ok(FileSearchHit {
                    file,
                    score,
                    snippet,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;

        // Also search notes_fts cleanly for global search.
        let note_count_raw: i64 = conn.query_row(
            "SELECT COUNT(*) FROM notes_fts WHERE notes_fts MATCH ?1",
            [&fts_expr],
            |r| r.get(0),
        )?;
        let total_notes = u64::try_from(note_count_raw.max(0)).unwrap_or(0);

        let mut note_stmt = conn.prepare(
            "SELECT
                n.id,
                n.title,
                NULLIF(snippet(notes_fts, 2, '<mark>', '</mark>', '…', 18), ''),
                n.updated_at
             FROM notes_fts
             JOIN notes n ON n.id = notes_fts.note_id
             WHERE notes_fts MATCH ?1
             ORDER BY bm25(notes_fts, 0.0, 6.0, 2.0, 1.5) ASC, n.updated_at DESC
             LIMIT 10",
        )?;
        let notes = note_stmt
            .query_map([&fts_expr], |row| {
                Ok(NoteSearchHit {
                    id: row.get(0)?,
                    title: row.get(1)?,
                    snippet: row.get(2)?,
                    updated_at: row.get(3)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;

        return Ok(SearchResponse {
            files,
            notes,
            total_files,
            total_notes,
            took_ms: started.elapsed().as_millis() as u64,
        });
    }

    // Fallback for punctuation-only queries (e.g. ".", ".rs", "---")
    let pattern = format!("%{}%", escape_like(trimmed));
    let mut clauses = vec![
        "f.status != 'missing'".to_string(),
        "(f.name LIKE ? ESCAPE '\\' OR f.path LIKE ? ESCAPE '\\')".to_string(),
    ];
    let mut bind_values: Vec<Value> =
        vec![Value::Text(pattern.clone()), Value::Text(pattern.clone())];

    if let Some(category) = query.category {
        clauses.push("f.category = ?".to_string());
        bind_values.push(Value::Text(category.as_str().to_string()));
    }
    if let Some(ref directory_id) = query.directory_id {
        let d = directory_id.trim();
        if !d.is_empty() {
            clauses.push("f.directory_id = ?".to_string());
            bind_values.push(Value::Text(d.to_string()));
        }
    }
    if query.favorites_only {
        clauses.push(
            "EXISTS(SELECT 1 FROM favorites fav WHERE fav.entity_type = 'file' AND fav.entity_id = f.id)"
                .to_string(),
        );
    }

    let where_sql = format!("WHERE {}", clauses.join(" AND "));
    let count_sql = format!("SELECT COUNT(*) FROM files f {where_sql}");
    let total_files_raw: i64 =
        conn.query_row(&count_sql, params_from_iter(bind_values.iter()), |r| {
            r.get(0)
        })?;
    let total_files = u64::try_from(total_files_raw.max(0)).unwrap_or(0);

    let sql = format!(
        "SELECT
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
            ) AS last_opened_at
         FROM files f
         {where_sql}
         ORDER BY f.name COLLATE NOCASE ASC
         LIMIT ? OFFSET ?"
    );
    let mut list_params = bind_values;
    list_params.push(Value::Integer(limit as i64));
    list_params.push(Value::Integer(offset as i64));

    let mut stmt = conn.prepare(&sql)?;
    let files = stmt
        .query_map(params_from_iter(list_params.iter()), |row| {
            let file = map_file_record(row)?;
            Ok(FileSearchHit {
                file,
                score: 0.0,
                snippet: None,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;

    let fallback_note_count_raw: i64 = conn.query_row(
        "SELECT COUNT(*) FROM notes WHERE title LIKE ?1 ESCAPE '\\' OR content_md LIKE ?1 ESCAPE '\\'",
        [&pattern],
        |r| r.get(0),
    )?;
    let total_notes = u64::try_from(fallback_note_count_raw.max(0)).unwrap_or(0);

    let mut fallback_note_stmt = conn.prepare(
        "SELECT id, title, NULL, updated_at
         FROM notes
         WHERE title LIKE ?1 ESCAPE '\\' OR content_md LIKE ?1 ESCAPE '\\'
         ORDER BY updated_at DESC
         LIMIT 10",
    )?;
    let notes = fallback_note_stmt
        .query_map([&pattern], |row| {
            Ok(NoteSearchHit {
                id: row.get(0)?,
                title: row.get(1)?,
                snippet: row.get(2)?,
                updated_at: row.get(3)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;

    Ok(SearchResponse {
        files,
        notes,
        total_files,
        total_notes,
        took_ms: started.elapsed().as_millis() as u64,
    })
}

#[cfg(test)]
mod tests {
    use std::fs;
    use std::sync::atomic::AtomicBool;
    use std::time::Instant;

    use tempfile::tempdir;

    use super::{sanitize_fts_query, search_global, SearchQuery};
    use crate::db::directories::{insert_directory, validate_directory_path};
    use crate::db::files::FileCategory;
    use crate::db::notes::{create_note, CreateNoteInput};
    use crate::db::Database;
    use crate::indexer::scanner::scan_directory;

    #[test]
    fn sanitizes_arbitrary_queries_safely() {
        assert_eq!(sanitize_fts_query("  "), None);
        assert_eq!(sanitize_fts_query("...---"), None);
        assert_eq!(
            sanitize_fts_query("main.rs AND NOT \"weird\""),
            Some("\"main\"* \"rs\"* \"AND\"* \"NOT\"* \"weird\"*".to_string())
        );
    }

    #[test]
    fn ranks_filename_matches_above_body_and_handles_filters_and_1000_files() {
        let workspace = tempdir().unwrap();
        let root = workspace.path().join("corpus");
        fs::create_dir_all(&root).unwrap();

        fs::write(root.join("pilot_guide.md"), b"Overview document").unwrap();
        fs::write(
            root.join("misc_notes.txt"),
            b"This mentions pilot inside body content",
        )
        .unwrap();
        fs::write(root.join("engine.rs"), b"pub fn pilot() -> i32 { 1 }").unwrap();

        for idx in 0..1000 {
            fs::write(
                root.join(format!("item_{idx:04}.txt")),
                format!("synthetic entry {idx}"),
            )
            .unwrap();
        }

        let db = Database::open_in_memory().unwrap();
        let canonical = validate_directory_path(root.to_str().unwrap()).unwrap();
        let dir = db
            .with_conn(|conn| insert_directory(conn, &canonical, None))
            .unwrap();
        scan_directory(&db, &dir, "bench", &AtomicBool::new(false), |_| {}).unwrap();

        let started = Instant::now();
        let res = db
            .with_conn(|conn| {
                search_global(
                    conn,
                    &SearchQuery {
                        query: "pilot".to_string(),
                        ..Default::default()
                    },
                )
            })
            .unwrap();
        assert!(started.elapsed().as_millis() < 150);
        assert_eq!(res.total_files, 3);
        assert_eq!(res.files[0].file.name, "pilot_guide.md");

        // Category filter restricts to Code files only.
        let code_only = db
            .with_conn(|conn| {
                search_global(
                    conn,
                    &SearchQuery {
                        query: "pilot".to_string(),
                        category: Some(FileCategory::Code),
                        ..Default::default()
                    },
                )
            })
            .unwrap();
        assert_eq!(code_only.total_files, 1);
        assert_eq!(code_only.files[0].file.name, "engine.rs");

        // Punctuation fallback still returns matches without throwing FTS syntax error.
        let punct = db
            .with_conn(|conn| {
                search_global(
                    conn,
                    &SearchQuery {
                        query: ".".to_string(),
                        ..Default::default()
                    },
                )
            })
            .unwrap();
        assert!(punct.total_files >= 1003);
    }

    #[test]
    fn searches_notes_with_bm25_title_priority_and_snippets() {
        let db = Database::open_in_memory().unwrap();
        db.with_conn_mut(|conn| {
            create_note(
                conn,
                CreateNoteInput {
                    title: Some("General Experiment Log".to_string()),
                    content_md: Some("Observed segmentation divergence in epoch 3.".into()),
                    ..Default::default()
                },
            )?;
            create_note(
                conn,
                CreateNoteInput {
                    title: Some("Segmentation Loss Architecture".to_string()),
                    content_md: Some("Dice + BCE hybrid summary.".into()),
                    ..Default::default()
                },
            )?;
            Ok(())
        })
        .unwrap();

        let res = db
            .with_conn(|conn| {
                search_global(
                    conn,
                    &SearchQuery {
                        query: "segmentation".to_string(),
                        ..Default::default()
                    },
                )
            })
            .unwrap();

        assert_eq!(res.total_notes, 2);
        assert_eq!(res.notes[0].title, "Segmentation Loss Architecture");
        assert!(res.notes[1]
            .snippet
            .as_deref()
            .unwrap_or("")
            .contains("<mark>segmentation</mark>"));
    }
}
