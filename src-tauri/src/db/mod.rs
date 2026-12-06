pub mod activity;
pub mod collections;
pub mod directories;
pub mod files;
pub mod migrations;
pub mod notes;
pub mod viewer;
pub mod workspaces;

use std::fs;
use std::path::Path;
use std::sync::{Arc, Mutex};

use rusqlite::Connection;
use serde::Serialize;

use crate::error::AppError;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RuntimeDiagnostics {
    pub db_page_count: u64,
    pub db_page_size_bytes: u64,
    pub db_size_bytes: u64,
    pub db_freelist_pages: u64,
    pub sqlite_cache_kib: i64,
    pub journal_mode: String,
}

#[derive(Clone)]
pub struct Database {
    conn: Arc<Mutex<Connection>>,
}

impl Database {
    pub fn open(path: &Path) -> Result<Self, AppError> {
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent)?;
        }

        let mut conn = Connection::open(path)?;
        apply_pragmas(&conn, true)?;
        migrations::run_migrations(&mut conn)?;
        recover_interrupted_scans(&conn)?;
        let _ = conn.execute_batch("PRAGMA optimize;");

        Ok(Self {
            conn: Arc::new(Mutex::new(conn)),
        })
    }

    pub fn open_in_memory() -> Result<Self, AppError> {
        let mut conn = Connection::open_in_memory()?;
        apply_pragmas(&conn, false)?;
        migrations::run_migrations(&mut conn)?;
        recover_interrupted_scans(&conn)?;

        Ok(Self {
            conn: Arc::new(Mutex::new(conn)),
        })
    }

    pub fn with_conn<T>(
        &self,
        f: impl FnOnce(&Connection) -> Result<T, AppError>,
    ) -> Result<T, AppError> {
        let guard = self
            .conn
            .lock()
            .map_err(|err| AppError::LockPoisoned(err.to_string()))?;
        f(&guard)
    }

    pub fn with_conn_mut<T>(
        &self,
        f: impl FnOnce(&mut Connection) -> Result<T, AppError>,
    ) -> Result<T, AppError> {
        let mut guard = self
            .conn
            .lock()
            .map_err(|err| AppError::LockPoisoned(err.to_string()))?;
        f(&mut guard)
    }

    pub fn get_runtime_diagnostics(&self) -> Result<RuntimeDiagnostics, AppError> {
        self.with_conn(query_runtime_diagnostics)
    }

    pub fn optimize_database(&self) -> Result<RuntimeDiagnostics, AppError> {
        self.with_conn(|conn| {
            conn.execute_batch("PRAGMA optimize;")?;
            let _ = conn.execute_batch("PRAGMA wal_checkpoint(TRUNCATE);");
            query_runtime_diagnostics(conn)
        })
    }
}

fn query_runtime_diagnostics(conn: &Connection) -> Result<RuntimeDiagnostics, AppError> {
    let page_count: i64 = conn.query_row("PRAGMA page_count;", [], |r| r.get(0))?;
    let page_size: i64 = conn.query_row("PRAGMA page_size;", [], |r| r.get(0))?;
    let freelist_pages: i64 = conn.query_row("PRAGMA freelist_count;", [], |r| r.get(0))?;
    let cache_size: i64 = conn.query_row("PRAGMA cache_size;", [], |r| r.get(0))?;
    let journal_mode: String = conn.query_row("PRAGMA journal_mode;", [], |r| r.get(0))?;

    let page_count_u = page_count.max(0) as u64;
    let page_size_u = page_size.max(0) as u64;
    let freelist_u = freelist_pages.max(0) as u64;

    Ok(RuntimeDiagnostics {
        db_page_count: page_count_u,
        db_page_size_bytes: page_size_u,
        db_size_bytes: page_count_u.saturating_mul(page_size_u),
        db_freelist_pages: freelist_u,
        sqlite_cache_kib: cache_size,
        journal_mode,
    })
}

fn apply_pragmas(conn: &Connection, enable_wal: bool) -> Result<(), AppError> {
    let journal = if enable_wal { "WAL" } else { "MEMORY" };
    let wal_tuning = if enable_wal {
        "PRAGMA mmap_size = 67108864; PRAGMA wal_autocheckpoint = 1000;"
    } else {
        "PRAGMA mmap_size = 0;"
    };
    conn.execute_batch(&format!(
        "PRAGMA foreign_keys = ON;
         PRAGMA journal_mode = {journal};
         PRAGMA synchronous = NORMAL;
         PRAGMA busy_timeout = 5000;
         PRAGMA temp_store = MEMORY;
         PRAGMA cache_size = -16384;
         {wal_tuning}"
    ))?;
    Ok(())
}

fn recover_interrupted_scans(conn: &Connection) -> Result<(), AppError> {
    conn.execute(
        "UPDATE indexed_directories
         SET last_scan_status = CASE WHEN is_paused = 1 THEN 'paused' ELSE 'idle' END,
             last_error = COALESCE(last_error, 'Recovered from interrupted scan')
         WHERE last_scan_status = 'scanning'",
        [],
    )?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use std::time::Instant;

    use rusqlite::params;
    use tempfile::tempdir;

    use crate::db::files::{list_files_paged, FileListQuery};
    use crate::db::notes::{list_notes, NoteListQuery};
    use crate::search::{search_global, SearchQuery};

    use super::Database;

    #[test]
    fn scales_to_5000_files_and_500_notes_within_desktop_latency_and_memory_bounds() {
        let dir = tempdir().expect("tempdir");
        let db = Database::open(&dir.path().join("bench.db")).expect("open disk db");

        db.with_conn_mut(|conn| {
            let tx = conn.transaction()?;
            let now = "2026-12-06T03:00:00Z";
            tx.execute(
                "INSERT INTO indexed_directories (
                    id, path, label, is_paused, exclusions_json, last_scan_status, created_at, updated_at
                ) VALUES ('dir-bench', '/tmp/bench', 'Bench', 0, '[]', 'idle', ?1, ?1)",
                params![now],
            )?;

            {
                let mut file_stmt = tx.prepare(
                    "INSERT INTO files (
                        id, directory_id, path, parent_dir, name, stem, extension, category,
                        mime_type, size_bytes, created_at, modified_at, last_indexed_at, status
                    ) VALUES (?1, 'dir-bench', ?2, '/tmp/bench', ?3, ?4, 'pdf', 'document',
                              'application/pdf', 2048, ?5, ?5, ?5, 'active')",
                )?;
                let mut fts_stmt = tx.prepare(
                    "INSERT INTO files_fts (file_id, name, extension, parent_dir, path, extracted_text)
                     VALUES (?1, ?2, 'pdf', '/tmp/bench', ?3, ?4)",
                )?;

                for i in 0..5000 {
                    let id = format!("f-{i}");
                    let name = if i == 2500 {
                        "benchmark_quantum_target.pdf".to_string()
                    } else {
                        format!("document_{i:04}.pdf")
                    };
                    let stem = name.trim_end_matches(".pdf");
                    let path = format!("/tmp/bench/{name}");
                    let body = if i == 2500 {
                        "quantum benchmark target latency evaluation".to_string()
                    } else {
                        format!("standard archive payload entry {i}")
                    };
                    file_stmt.execute(params![id, path, name, stem, now])?;
                    fts_stmt.execute(params![id, name, path, body])?;
                }
            }

            {
                let mut note_stmt = tx.prepare(
                    "INSERT INTO notes (id, title, content_md, is_pinned, created_at, updated_at)
                     VALUES (?1, ?2, ?3, 0, ?4, ?4)",
                )?;
                let mut note_fts_stmt = tx.prepare(
                    "INSERT INTO notes_fts (note_id, title, content_md, tags_text)
                     VALUES (?1, ?2, ?3, 'bench')",
                )?;

                for j in 0..500 {
                    let id = format!("n-{j}");
                    let title = if j == 250 {
                        "Quantum Benchmark Notes".to_string()
                    } else {
                        format!("Research Note {j:03}")
                    };
                    let content = if j == 250 {
                        "Analyzing quantum benchmark latency across 5000 files".to_string()
                    } else {
                        format!("Observation entry number {j} for indexed files")
                    };
                    note_stmt.execute(params![id, title, content, now])?;
                    note_fts_stmt.execute(params![id, title, content])?;
                }
            }

            tx.commit()?;
            Ok(())
        })
        .expect("seed 5000 files and 500 notes");

        let diag = db.optimize_database().expect("optimize database");
        assert_eq!(diag.sqlite_cache_kib, -16384);
        assert!(diag.journal_mode.eq_ignore_ascii_case("wal"));
        assert!(diag.db_size_bytes > 0);

        db.with_conn(|conn| {
            let t0 = Instant::now();
            let page0 = list_files_paged(
                conn,
                &FileListQuery {
                    limit: Some(100),
                    offset: Some(0),
                    ..Default::default()
                },
            )?;
            let elapsed_p0 = t0.elapsed();
            assert_eq!(page0.items.len(), 100);
            assert_eq!(page0.total, 5000);
            assert!(page0.has_more);
            assert!(elapsed_p0.as_millis() < 250, "page 0 took {elapsed_p0:?}");

            let t1 = Instant::now();
            let page20 = list_files_paged(
                conn,
                &FileListQuery {
                    limit: Some(100),
                    offset: Some(2000),
                    ..Default::default()
                },
            )?;
            let elapsed_p20 = t1.elapsed();
            assert_eq!(page20.items.len(), 100);
            assert_eq!(page20.total, 5000);
            assert!(page20.has_more);
            assert!(
                elapsed_p20.as_millis() < 250,
                "page 20 took {elapsed_p20:?}"
            );

            let t2 = Instant::now();
            let hits = search_global(
                conn,
                &SearchQuery {
                    query: "quantum".to_string(),
                    ..Default::default()
                },
            )?;
            let elapsed_search = t2.elapsed();
            assert_eq!(hits.files.len(), 1);
            assert_eq!(hits.notes.len(), 1);
            assert!(
                elapsed_search.as_millis() < 250,
                "search_global took {elapsed_search:?}"
            );

            let t3 = Instant::now();
            let notes = list_notes(
                conn,
                &NoteListQuery {
                    search: Some("quantum".to_string()),
                    ..Default::default()
                },
            )?;
            let elapsed_notes = t3.elapsed();
            assert_eq!(notes.len(), 1);
            assert!(
                elapsed_notes.as_millis() < 250,
                "list_notes search took {elapsed_notes:?}"
            );

            Ok(())
        })
        .expect("benchmark assertions");
    }
}
