use std::collections::HashSet;
use std::fs;
use std::path::PathBuf;

use chrono::Utc;
use rusqlite::{params, Connection, OptionalExtension};
use serde::Serialize;
use uuid::Uuid;

use crate::db::activity::record_activity;
use crate::db::files::{
    find_directory_containing_path, get_file_record, map_file_record, upsert_file_in_tx,
    FileRecord, FileStatus, FileUpsert, FILE_SELECT_FROM,
};
use crate::error::AppError;
use crate::indexer::metadata::{
    compute_sampled_hash, extract_file_metadata, extract_indexable_text,
};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CollectionSummary {
    pub id: String,
    pub name: String,
    pub description: String,
    pub icon: String,
    pub sort_order: i64,
    pub file_count: u64,
    pub tags: Vec<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CollectionDetail {
    pub collection: CollectionSummary,
    pub files: Vec<FileRecord>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AddExternalFilesResult {
    pub added_count: usize,
    pub duplicate_count: usize,
    pub skipped_count: usize,
    pub added_files: Vec<FileRecord>,
}

fn normalize_tags(tags: Vec<String>) -> Vec<String> {
    let mut seen = std::collections::HashSet::new();
    let mut out = Vec::new();
    for raw in tags {
        let trimmed = raw.trim().trim_start_matches('#');
        if trimmed.is_empty() {
            continue;
        }
        let lower = trimmed.to_ascii_lowercase();
        if seen.insert(lower) {
            out.push(trimmed.to_string());
        }
    }
    out
}

fn sync_collection_tags(
    tx: &rusqlite::Transaction<'_>,
    collection_id: &str,
    tags: Vec<String>,
) -> Result<(), AppError> {
    tx.execute(
        "DELETE FROM collection_tags WHERE collection_id = ?1",
        params![collection_id],
    )?;

    let now = Utc::now().to_rfc3339();
    for tag_name in normalize_tags(tags) {
        let existing_tag_id: Option<String> = tx
            .query_row(
                "SELECT id FROM tags WHERE name = ?1 COLLATE NOCASE",
                params![tag_name],
                |row| row.get(0),
            )
            .optional()?;

        let tag_id = match existing_tag_id {
            Some(id) => id,
            None => {
                let id = Uuid::new_v4().to_string();
                tx.execute(
                    "INSERT INTO tags (id, name, color, created_at) VALUES (?1, ?2, NULL, ?3)",
                    params![id, tag_name, now],
                )?;
                id
            }
        };

        tx.execute(
            "INSERT OR IGNORE INTO collection_tags (collection_id, tag_id) VALUES (?1, ?2)",
            params![collection_id, tag_id],
        )?;
    }

    Ok(())
}

fn load_collection_tags(conn: &Connection, collection_id: &str) -> Result<Vec<String>, AppError> {
    let mut stmt = conn.prepare(
        "SELECT t.name
         FROM tags t
         JOIN collection_tags ct ON ct.tag_id = t.id
         WHERE ct.collection_id = ?1
         ORDER BY t.name COLLATE NOCASE ASC",
    )?;
    let tags = stmt
        .query_map(params![collection_id], |row| row.get::<_, String>(0))?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(tags)
}

pub fn list_collections(conn: &Connection) -> Result<Vec<CollectionSummary>, AppError> {
    let mut stmt = conn.prepare(
        "SELECT
            c.id, c.name, c.description, c.icon, c.sort_order,
            COUNT(cf.file_id) AS file_count,
            c.created_at, c.updated_at
         FROM collections c
         LEFT JOIN collection_files cf ON cf.collection_id = c.id
         GROUP BY c.id
         ORDER BY c.sort_order ASC, c.name COLLATE NOCASE ASC",
    )?;

    let rows = stmt
        .query_map([], |row| {
            let count_raw: i64 = row.get(5)?;
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, String>(2)?,
                row.get::<_, String>(3)?,
                row.get::<_, i64>(4)?,
                u64::try_from(count_raw.max(0)).unwrap_or(0),
                row.get::<_, String>(6)?,
                row.get::<_, String>(7)?,
            ))
        })?
        .collect::<Result<Vec<_>, _>>()?;

    let mut out = Vec::with_capacity(rows.len());
    for (id, name, description, icon, sort_order, file_count, created_at, updated_at) in rows {
        let tags = load_collection_tags(conn, &id)?;
        out.push(CollectionSummary {
            id,
            name,
            description,
            icon,
            sort_order,
            file_count,
            tags,
            created_at,
            updated_at,
        });
    }
    Ok(out)
}

pub fn get_collection_summary(
    conn: &Connection,
    collection_id: &str,
) -> Result<CollectionSummary, AppError> {
    let row = conn
        .query_row(
            "SELECT
                c.id, c.name, c.description, c.icon, c.sort_order,
                COUNT(cf.file_id) AS file_count,
                c.created_at, c.updated_at
             FROM collections c
             LEFT JOIN collection_files cf ON cf.collection_id = c.id
             WHERE c.id = ?1
             GROUP BY c.id",
            params![collection_id],
            |row| {
                let count_raw: i64 = row.get(5)?;
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, String>(1)?,
                    row.get::<_, String>(2)?,
                    row.get::<_, String>(3)?,
                    row.get::<_, i64>(4)?,
                    u64::try_from(count_raw.max(0)).unwrap_or(0),
                    row.get::<_, String>(6)?,
                    row.get::<_, String>(7)?,
                ))
            },
        )
        .optional()?
        .ok_or_else(|| AppError::NotFound(format!("Collection not found: {collection_id}")))?;

    let tags = load_collection_tags(conn, &row.0)?;
    Ok(CollectionSummary {
        id: row.0,
        name: row.1,
        description: row.2,
        icon: row.3,
        sort_order: row.4,
        file_count: row.5,
        tags,
        created_at: row.6,
        updated_at: row.7,
    })
}

pub fn get_collection_detail(
    conn: &Connection,
    collection_id: &str,
) -> Result<CollectionDetail, AppError> {
    let collection = get_collection_summary(conn, collection_id)?;
    let sql = format!(
        "{FILE_SELECT_FROM}
         JOIN collection_files cf ON cf.file_id = f.id
         WHERE cf.collection_id = ?1
         ORDER BY cf.sort_order ASC, cf.added_at DESC, f.name COLLATE NOCASE ASC"
    );
    let mut stmt = conn.prepare(&sql)?;
    let files = stmt
        .query_map(params![collection_id], map_file_record)?
        .collect::<Result<Vec<_>, _>>()?;

    Ok(CollectionDetail { collection, files })
}

pub fn create_collection(
    conn: &mut Connection,
    name: &str,
    description: &str,
    icon: Option<&str>,
    tags: Vec<String>,
) -> Result<CollectionSummary, AppError> {
    let trimmed_name = name.trim();
    if trimmed_name.is_empty() {
        return Err(AppError::InvalidInput(
            "Collection name cannot be empty".to_string(),
        ));
    }

    let id = Uuid::new_v4().to_string();
    let now = Utc::now().to_rfc3339();
    let clean_icon = icon
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("folder");

    let tx = conn.transaction()?;
    let next_order: i64 = tx.query_row(
        "SELECT COALESCE(MAX(sort_order) + 1, 0) FROM collections",
        [],
        |row| row.get(0),
    )?;

    tx.execute(
        "INSERT INTO collections (id, name, description, icon, sort_order, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
        params![
            id,
            trimmed_name,
            description.trim(),
            clean_icon,
            next_order,
            now,
            now
        ],
    )?;
    sync_collection_tags(&tx, &id, tags)?;
    record_activity(&tx, "collection", &id, "created", None)?;
    tx.commit()?;

    get_collection_summary(conn, &id)
}

pub fn update_collection(
    conn: &mut Connection,
    collection_id: &str,
    name: &str,
    description: &str,
    icon: &str,
    tags: Vec<String>,
) -> Result<CollectionSummary, AppError> {
    let trimmed_name = name.trim();
    if trimmed_name.is_empty() {
        return Err(AppError::InvalidInput(
            "Collection name cannot be empty".to_string(),
        ));
    }
    let clean_icon = if icon.trim().is_empty() {
        "folder"
    } else {
        icon.trim()
    };
    let now = Utc::now().to_rfc3339();

    let tx = conn.transaction()?;
    let updated = tx.execute(
        "UPDATE collections
         SET name = ?2, description = ?3, icon = ?4, updated_at = ?5
         WHERE id = ?1",
        params![
            collection_id,
            trimmed_name,
            description.trim(),
            clean_icon,
            now
        ],
    )?;
    if updated == 0 {
        return Err(AppError::NotFound(format!(
            "Collection not found: {collection_id}"
        )));
    }
    sync_collection_tags(&tx, collection_id, tags)?;
    tx.commit()?;

    get_collection_summary(conn, collection_id)
}

pub fn delete_collection(conn: &Connection, collection_id: &str) -> Result<(), AppError> {
    let deleted = conn.execute(
        "DELETE FROM collections WHERE id = ?1",
        params![collection_id],
    )?;
    if deleted == 0 {
        return Err(AppError::NotFound(format!(
            "Collection not found: {collection_id}"
        )));
    }
    Ok(())
}

pub fn add_files_to_collection(
    conn: &mut Connection,
    collection_id: &str,
    file_ids: &[String],
) -> Result<usize, AppError> {
    let exists: bool = conn.query_row(
        "SELECT EXISTS(SELECT 1 FROM collections WHERE id = ?1)",
        params![collection_id],
        |r| r.get(0),
    )?;
    if !exists {
        return Err(AppError::NotFound(format!(
            "Collection not found: {collection_id}"
        )));
    }

    let tx = conn.transaction()?;
    let mut next_order: i64 = tx.query_row(
        "SELECT COALESCE(MAX(sort_order) + 1, 0) FROM collection_files WHERE collection_id = ?1",
        params![collection_id],
        |r| r.get(0),
    )?;
    let now = Utc::now().to_rfc3339();
    let mut added = 0usize;

    for file_id in file_ids {
        let changed = tx.execute(
            "INSERT OR IGNORE INTO collection_files (collection_id, file_id, sort_order, added_at)
             VALUES (?1, ?2, ?3, ?4)",
            params![collection_id, file_id, next_order, now],
        )?;
        if changed > 0 {
            next_order += 1;
            added += changed;
        }
    }

    tx.execute(
        "UPDATE collections SET updated_at = ?2 WHERE id = ?1",
        params![collection_id, now],
    )?;
    tx.commit()?;
    Ok(added)
}

pub fn add_external_files_to_collection(
    conn: &mut Connection,
    collection_id: &str,
    paths: &[String],
) -> Result<AddExternalFilesResult, AppError> {
    let exists: bool = conn.query_row(
        "SELECT EXISTS(SELECT 1 FROM collections WHERE id = ?1)",
        params![collection_id],
        |r| r.get(0),
    )?;
    if !exists {
        return Err(AppError::NotFound(format!(
            "Collection not found: {collection_id}"
        )));
    }

    let tx = conn.transaction()?;
    let mut next_order: i64 = tx.query_row(
        "SELECT COALESCE(MAX(sort_order) + 1, 0) FROM collection_files WHERE collection_id = ?1",
        params![collection_id],
        |r| r.get(0),
    )?;
    let now = Utc::now().to_rfc3339();
    let mut seen_paths: HashSet<String> = HashSet::new();
    let mut added_ids: Vec<String> = Vec::new();
    let mut duplicate_count = 0usize;
    let mut skipped_count = 0usize;

    for raw_path in paths {
        let trimmed = raw_path.trim();
        if trimmed.is_empty() {
            continue;
        }

        let resolved_path = fs::canonicalize(trimmed).unwrap_or_else(|_| PathBuf::from(trimmed));
        let Ok(fs_meta) = fs::metadata(&resolved_path) else {
            skipped_count += 1;
            continue;
        };
        if !fs_meta.is_file() {
            skipped_count += 1;
            continue;
        }

        let normalized_path = resolved_path.to_string_lossy().into_owned();
        if !seen_paths.insert(normalized_path.clone()) {
            duplicate_count += 1;
            continue;
        }

        let existing: Option<(String, String)> = tx
            .query_row(
                "SELECT id, status FROM files WHERE path = ?1",
                params![normalized_path],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .optional()?;

        let file_id = match existing {
            Some((id, status)) if status == "active" => id,
            maybe_missing => {
                let meta = extract_file_metadata(&resolved_path, &fs_meta)?;
                let content_hash = compute_sampled_hash(&resolved_path, meta.size_bytes);
                let extracted_text =
                    extract_indexable_text(&resolved_path, meta.category, meta.size_bytes);
                let text_indexed_at = extracted_text.as_ref().map(|_| now.clone());
                let directory_id =
                    find_directory_containing_path(&tx, &resolved_path)?.unwrap_or_default();
                let candidate_id = maybe_missing
                    .map(|(id, _)| id)
                    .unwrap_or_else(|| Uuid::new_v4().to_string());

                let upsert = FileUpsert {
                    id: candidate_id,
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
                    last_indexed_at: now.clone(),
                    content_hash,
                    fs_dev: meta.fs_dev,
                    fs_ino: meta.fs_ino,
                    status: FileStatus::Active,
                    extracted_text,
                    text_indexed_at,
                };

                upsert_file_in_tx(&tx, &upsert)?
            }
        };

        let changed = tx.execute(
            "INSERT OR IGNORE INTO collection_files (collection_id, file_id, sort_order, added_at)
             VALUES (?1, ?2, ?3, ?4)",
            params![collection_id, file_id, next_order, now],
        )?;
        if changed > 0 {
            next_order += 1;
            added_ids.push(file_id);
        } else {
            duplicate_count += 1;
        }
    }

    if !added_ids.is_empty() {
        tx.execute(
            "UPDATE collections SET updated_at = ?2 WHERE id = ?1",
            params![collection_id, now],
        )?;
        let meta_json = format!(r#"{{"addedCount":{}}}"#, added_ids.len());
        record_activity(
            &tx,
            "collection",
            collection_id,
            "modified",
            Some(&meta_json),
        )?;
    }

    tx.commit()?;

    let mut added_files = Vec::with_capacity(added_ids.len());
    for file_id in &added_ids {
        added_files.push(get_file_record(conn, file_id)?);
    }

    Ok(AddExternalFilesResult {
        added_count: added_files.len(),
        duplicate_count,
        skipped_count,
        added_files,
    })
}

pub fn remove_file_from_collection(
    conn: &Connection,
    collection_id: &str,
    file_id: &str,
) -> Result<(), AppError> {
    conn.execute(
        "DELETE FROM collection_files WHERE collection_id = ?1 AND file_id = ?2",
        params![collection_id, file_id],
    )?;
    Ok(())
}

pub fn reorder_collection_files(
    conn: &mut Connection,
    collection_id: &str,
    ordered_file_ids: &[String],
) -> Result<(), AppError> {
    let tx = conn.transaction()?;
    for (idx, file_id) in ordered_file_ids.iter().enumerate() {
        tx.execute(
            "UPDATE collection_files
             SET sort_order = ?3
             WHERE collection_id = ?1 AND file_id = ?2",
            params![collection_id, file_id, idx as i64],
        )?;
    }
    tx.execute(
        "UPDATE collections SET updated_at = ?2 WHERE id = ?1",
        params![collection_id, Utc::now().to_rfc3339()],
    )?;
    tx.commit()?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use std::fs;
    use std::sync::atomic::AtomicBool;

    use tempfile::tempdir;

    use super::{
        add_external_files_to_collection, add_files_to_collection, create_collection,
        delete_collection, get_collection_detail, list_collections, remove_file_from_collection,
        reorder_collection_files, update_collection,
    };
    use crate::db::directories::{insert_directory, validate_directory_path};
    use crate::db::files::{list_files_paged, FileListQuery};
    use crate::db::Database;
    use crate::indexer::scanner::scan_directory;
    use crate::search::{search_global, SearchQuery};

    #[test]
    fn organizes_files_virtually_across_multiple_collections_without_touching_disk() {
        let workspace = tempdir().unwrap();
        let root = workspace.path().join("docs");
        fs::create_dir_all(&root).unwrap();
        let file_a = root.join("paper.pdf");
        let file_b = root.join("notes.md");
        fs::write(&file_a, b"pdf bytes").unwrap();
        fs::write(&file_b, b"markdown bytes").unwrap();

        let db = Database::open_in_memory().unwrap();
        let canonical = validate_directory_path(root.to_str().unwrap()).unwrap();
        let dir = db
            .with_conn(|conn| insert_directory(conn, &canonical, None))
            .unwrap();
        scan_directory(&db, &dir, "c1", &AtomicBool::new(false), |_| {}).unwrap();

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
        let id_b = files.items[0].id.clone(); // notes.md
        let id_a = files.items[1].id.clone(); // paper.pdf

        let col1 = db
            .with_conn_mut(|conn| {
                create_collection(
                    conn,
                    "AI Research",
                    "Reading list",
                    Some("sparkles"),
                    vec!["ai".to_string(), "#ml".to_string()],
                )
            })
            .unwrap();
        let col2 = db
            .with_conn_mut(|conn| create_collection(conn, "University", "Coursework", None, vec![]))
            .unwrap();

        assert_eq!(col1.tags, vec!["ai", "ml"]);

        // Same file belongs to both collections simultaneously.
        db.with_conn_mut(|conn| {
            add_files_to_collection(conn, &col1.id, &[id_a.clone(), id_b.clone()])
        })
        .unwrap();
        db.with_conn_mut(|conn| {
            add_files_to_collection(conn, &col2.id, std::slice::from_ref(&id_a))
        })
        .unwrap();

        // Reorder col1 files so notes.md comes first.
        db.with_conn_mut(|conn| {
            reorder_collection_files(conn, &col1.id, &[id_b.clone(), id_a.clone()])
        })
        .unwrap();
        let detail = db
            .with_conn(|conn| get_collection_detail(conn, &col1.id))
            .unwrap();
        assert_eq!(detail.files[0].id, id_b);
        assert_eq!(detail.files[1].id, id_a);

        // Update collection metadata & tags.
        let updated = db
            .with_conn_mut(|conn| {
                update_collection(
                    conn,
                    &col1.id,
                    "AI Papers",
                    "Updated desc",
                    "book",
                    vec!["research".to_string()],
                )
            })
            .unwrap();
        assert_eq!(updated.name, "AI Papers");
        assert_eq!(updated.tags, vec!["research"]);

        // Remove membership & delete collection -> original files on disk remain completely intact.
        db.with_conn(|conn| remove_file_from_collection(conn, &col1.id, &id_b))
            .unwrap();
        db.with_conn(|conn| delete_collection(conn, &col1.id))
            .unwrap();

        let remaining = db.with_conn(list_collections).unwrap();
        assert_eq!(remaining.len(), 1);
        assert_eq!(fs::read(&file_a).unwrap(), b"pdf bytes");
        assert_eq!(fs::read(&file_b).unwrap(), b"markdown bytes");
    }

    #[test]
    fn links_external_files_with_auto_indexing_deduplication_and_skip_counts() {
        let workspace = tempdir().unwrap();
        let indexed_dir = workspace.path().join("indexed");
        let external_dir = workspace.path().join("physics");
        let empty_subdir = external_dir.join("subfolder");
        fs::create_dir_all(&indexed_dir).unwrap();
        fs::create_dir_all(&empty_subdir).unwrap();

        let indexed_file = indexed_dir.join("algorithm.c");
        let ext_file_1 = external_dir.join("mechanics_notes.md");
        let ext_file_2 = external_dir.join("lab_data.csv");
        fs::write(&indexed_file, b"int main(void) { return 0; }").unwrap();
        fs::write(
            &ext_file_1,
            b"# Electromagnetic wave equation\nGauss law notes",
        )
        .unwrap();
        fs::write(&ext_file_2, b"trial,velocity\n1,9.81\n").unwrap();

        let db = Database::open_in_memory().unwrap();
        let canonical = validate_directory_path(indexed_dir.to_str().unwrap()).unwrap();
        let dir = db
            .with_conn(|conn| insert_directory(conn, &canonical, None))
            .unwrap();
        scan_directory(&db, &dir, "c1", &AtomicBool::new(false), |_| {}).unwrap();

        let col = db
            .with_conn_mut(|conn| create_collection(conn, "Physics 2", "Course refs", None, vec![]))
            .unwrap();

        // 1. Link two standalone files NOT inside any indexed directory.
        let res1 = db
            .with_conn_mut(|conn| {
                add_external_files_to_collection(
                    conn,
                    &col.id,
                    &[
                        ext_file_1.to_string_lossy().into_owned(),
                        ext_file_2.to_string_lossy().into_owned(),
                    ],
                )
            })
            .unwrap();
        assert_eq!(res1.added_count, 2);
        assert_eq!(res1.duplicate_count, 0);
        assert_eq!(res1.skipped_count, 0);
        assert_eq!(res1.added_files.len(), 2);
        assert!(res1.added_files[0].directory_id.is_none());
        assert_eq!(res1.added_files[0].extension, "md");
        assert_eq!(res1.added_files[1].extension, "csv");

        // Auto-indexed external files should be searchable via SQLite FTS5.
        let search_hits = db
            .with_conn(|conn| {
                search_global(
                    conn,
                    &SearchQuery {
                        query: "Electromagnetic".to_string(),
                        ..Default::default()
                    },
                )
            })
            .unwrap();
        assert_eq!(search_hits.files.len(), 1);
        assert_eq!(search_hits.files[0].file.name, "mechanics_notes.md");

        // 2. Link indexed file + duplicates + folder + missing path in a single batch.
        let missing_path = external_dir.join("does_not_exist.pdf");
        let res2 = db
            .with_conn_mut(|conn| {
                add_external_files_to_collection(
                    conn,
                    &col.id,
                    &[
                        ext_file_1.to_string_lossy().into_owned(),
                        ext_file_1.to_string_lossy().into_owned(),
                        indexed_file.to_string_lossy().into_owned(),
                        empty_subdir.to_string_lossy().into_owned(),
                        missing_path.to_string_lossy().into_owned(),
                    ],
                )
            })
            .unwrap();
        assert_eq!(res2.added_count, 1);
        assert_eq!(res2.duplicate_count, 2);
        assert_eq!(res2.skipped_count, 2);
        assert_eq!(res2.added_files[0].name, "algorithm.c");
        assert_eq!(
            res2.added_files[0].directory_id.as_deref(),
            Some(dir.id.as_str())
        );

        let detail = db
            .with_conn(|conn| get_collection_detail(conn, &col.id))
            .unwrap();
        assert_eq!(detail.files.len(), 3);
        assert_eq!(
            fs::read(&ext_file_1).unwrap(),
            b"# Electromagnetic wave equation\nGauss law notes"
        );
    }
}
