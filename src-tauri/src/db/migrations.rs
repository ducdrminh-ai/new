use chrono::Utc;
use rusqlite::{params, Connection};

use crate::error::AppError;

struct Migration {
    version: i64,
    name: &'static str,
    sql: &'static str,
}

const MIGRATIONS: &[Migration] = &[Migration {
    version: 1,
    name: "0001_initial",
    sql: include_str!("migrations/0001_initial.sql"),
}];

pub fn run_migrations(conn: &mut Connection) -> Result<(), AppError> {
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS schema_migrations (
            version    INTEGER PRIMARY KEY,
            name       TEXT NOT NULL,
            applied_at TEXT NOT NULL
        );",
    )?;

    for migration in MIGRATIONS {
        let already_applied: bool = conn.query_row(
            "SELECT EXISTS(SELECT 1 FROM schema_migrations WHERE version = ?1)",
            params![migration.version],
            |row| row.get(0),
        )?;

        if already_applied {
            continue;
        }

        let tx = conn.transaction()?;
        tx.execute_batch(migration.sql)?;
        tx.execute(
            "INSERT INTO schema_migrations (version, name, applied_at) VALUES (?1, ?2, ?3)",
            params![migration.version, migration.name, Utc::now().to_rfc3339()],
        )?;
        tx.commit()?;
    }

    Ok(())
}

#[cfg(test)]
mod tests {
    use rusqlite::params;

    use crate::db::Database;

    #[test]
    fn migrations_are_idempotent_and_pragmas_enabled() {
        let db = Database::open_in_memory().expect("open in-memory db");

        db.with_conn_mut(super::run_migrations)
            .expect("second migration run should be idempotent");

        db.with_conn(|conn| {
            let fk: i64 = conn.query_row("PRAGMA foreign_keys", [], |r| r.get(0))?;
            assert_eq!(fk, 1);

            let count: i64 =
                conn.query_row("SELECT COUNT(*) FROM schema_migrations", [], |r| r.get(0))?;
            assert_eq!(count, 1);

            // Verify FTS5 virtual tables accept inserts and MATCH queries.
            conn.execute(
                "INSERT INTO files_fts (file_id, name, extension, parent_dir, path, extracted_text)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
                params![
                    "f1",
                    "architecture.md",
                    "md",
                    "/tmp/docs",
                    "/tmp/docs/architecture.md",
                    "sqlite full text search"
                ],
            )?;
            let matched: String = conn.query_row(
                "SELECT file_id FROM files_fts WHERE files_fts MATCH 'sqlite'",
                [],
                |r| r.get(0),
            )?;
            assert_eq!(matched, "f1");

            conn.execute(
                "INSERT INTO notes_fts (note_id, title, content_md, tags_text)
                 VALUES (?1, ?2, ?3, ?4)",
                params![
                    "n1",
                    "Research Notes",
                    "Transformer attention mechanism",
                    "ml research"
                ],
            )?;
            let note_match: String = conn.query_row(
                "SELECT note_id FROM notes_fts WHERE notes_fts MATCH 'attention'",
                [],
                |r| r.get(0),
            )?;
            assert_eq!(note_match, "n1");

            Ok(())
        })
        .expect("pragma and fts checks");
    }
}
