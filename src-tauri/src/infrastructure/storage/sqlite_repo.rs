use std::path::Path;
use std::sync::Mutex;

use rusqlite::{params, Connection};
use serde_json::Value;

use crate::domain::errors::{KronoError, KronoResult};
use crate::domain::ports::storage_repo::{DocKind, StorageRepository};

const HISTORY_LIMIT: u32 = 200;

/// Documentos JSON por tipo en una sola tabla: el esquema de las entidades evoluciona
/// en el frontend sin migraciones SQL.
pub struct SqliteRepository {
    conn: Mutex<Connection>,
}

impl From<rusqlite::Error> for KronoError {
    fn from(e: rusqlite::Error) -> Self {
        KronoError::Storage(e.to_string())
    }
}

impl SqliteRepository {
    pub fn open(path: &Path) -> KronoResult<Self> {
        Self::init(Connection::open(path)?)
    }

    #[cfg(test)]
    pub fn in_memory() -> KronoResult<Self> {
        Self::init(Connection::open_in_memory()?)
    }

    fn init(conn: Connection) -> KronoResult<Self> {
        conn.execute_batch(
            "PRAGMA journal_mode = WAL;
             CREATE TABLE IF NOT EXISTS documents (
                kind TEXT NOT NULL,
                id TEXT NOT NULL,
                data TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                PRIMARY KEY (kind, id)
             );",
        )?;
        Ok(Self { conn: Mutex::new(conn) })
    }

    fn conn(&self) -> std::sync::MutexGuard<'_, Connection> {
        self.conn.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
    }
}

impl StorageRepository for SqliteRepository {
    fn list(&self, kind: DocKind) -> KronoResult<Vec<Value>> {
        // El historial va del más reciente al más antiguo; el resto en orden de creación.
        let order = if kind == DocKind::History { "updated_at DESC" } else { "rowid ASC" };
        let conn = self.conn();
        let mut stmt = conn.prepare(&format!("SELECT data FROM documents WHERE kind = ?1 ORDER BY {order}"))?;
        let rows = stmt.query_map(params![kind.as_str()], |row| row.get::<_, String>(0))?;
        rows.map(|row| Ok(serde_json::from_str(&row?)?)).collect()
    }

    fn save(&self, kind: DocKind, id: &str, document: &Value) -> KronoResult<()> {
        let now = chrono::Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Micros, true);
        let conn = self.conn();
        conn.execute(
            "INSERT INTO documents (kind, id, data, updated_at) VALUES (?1, ?2, ?3, ?4)
             ON CONFLICT (kind, id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at",
            params![kind.as_str(), id, document.to_string(), now],
        )?;
        if kind == DocKind::History {
            conn.execute(
                "DELETE FROM documents WHERE kind = 'history' AND id NOT IN
                 (SELECT id FROM documents WHERE kind = 'history' ORDER BY updated_at DESC LIMIT ?1)",
                params![HISTORY_LIMIT],
            )?;
        }
        Ok(())
    }

    fn delete(&self, kind: DocKind, id: &str) -> KronoResult<()> {
        self.conn().execute("DELETE FROM documents WHERE kind = ?1 AND id = ?2", params![kind.as_str(), id])?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    #[test]
    fn upserts_lists_and_deletes() {
        let repo = SqliteRepository::in_memory().unwrap();
        repo.save(DocKind::Collection, "a", &json!({"id":"a","name":"A"})).unwrap();
        repo.save(DocKind::Collection, "b", &json!({"id":"b"})).unwrap();
        repo.save(DocKind::Collection, "a", &json!({"id":"a","name":"A2"})).unwrap();
        let docs = repo.list(DocKind::Collection).unwrap();
        assert_eq!(docs.len(), 2);
        assert_eq!(docs[0]["name"], "A2", "conserva el orden de creación");
        repo.delete(DocKind::Collection, "a").unwrap();
        assert_eq!(repo.list(DocKind::Collection).unwrap().len(), 1);
        assert!(repo.list(DocKind::Flow).unwrap().is_empty());
    }

    #[test]
    fn history_is_capped() {
        let repo = SqliteRepository::in_memory().unwrap();
        for i in 0..(HISTORY_LIMIT + 5) {
            repo.save(DocKind::History, &i.to_string(), &json!({ "id": i })).unwrap();
        }
        let history = repo.list(DocKind::History).unwrap();
        assert_eq!(history.len(), HISTORY_LIMIT as usize);
        assert_eq!(history[0]["id"], HISTORY_LIMIT + 4, "el más reciente primero");
    }
}
