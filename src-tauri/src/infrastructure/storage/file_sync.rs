use std::path::Path;

use serde_json::{json, Map, Value};

use crate::domain::errors::{KronoError, KronoResult};
use crate::domain::ports::storage_repo::{DocKind, StorageRepository};

/// Workspace portable: `{ app, version, collection: [...], flow: [...], environment: [...], stress: [...] }`.
/// Al importar, cualquier subconjunto sirve (p. ej. un archivo con una sola colección).
pub fn workspace_value(repo: &dyn StorageRepository) -> KronoResult<Value> {
    let mut workspace = Map::new();
    workspace.insert("app".into(), json!("KronoREQ"));
    workspace.insert("version".into(), json!(env!("CARGO_PKG_VERSION")));
    for kind in DocKind::WORKSPACE {
        workspace.insert(kind.as_str().into(), Value::Array(repo.list(kind)?));
    }
    Ok(Value::Object(workspace))
}

/// Inserta o reemplaza por `id`; devuelve cuántos documentos se importaron.
pub fn import_value(repo: &dyn StorageRepository, workspace: &Value) -> KronoResult<usize> {
    let mut count = 0;
    for kind in DocKind::WORKSPACE {
        for doc in workspace.get(kind.as_str()).and_then(Value::as_array).into_iter().flatten() {
            let id = doc
                .get("id")
                .and_then(Value::as_str)
                .ok_or_else(|| KronoError::Parse(format!("un documento de tipo {} no tiene id", kind.as_str())))?;
            repo.save(kind, id, doc)?;
            count += 1;
        }
    }
    Ok(count)
}

pub fn export_to_file(repo: &dyn StorageRepository, path: &Path) -> KronoResult<()> {
    let workspace = workspace_value(repo)?;
    let content = if is_yaml(path) {
        serde_yaml::to_string(&workspace).map_err(|e| KronoError::Parse(e.to_string()))?
    } else {
        serde_json::to_string_pretty(&workspace)?
    };
    std::fs::write(path, content).map_err(|e| KronoError::Storage(format!("no se pudo escribir {}: {e}", path.display())))
}

pub fn import_from_file(repo: &dyn StorageRepository, path: &Path) -> KronoResult<usize> {
    let content = std::fs::read_to_string(path).map_err(|e| KronoError::Storage(format!("no se pudo leer {}: {e}", path.display())))?;
    let workspace: Value = if is_yaml(path) {
        serde_yaml::from_str(&content).map_err(|e| KronoError::Parse(format!("YAML inválido: {e}")))?
    } else {
        serde_json::from_str(&content)?
    };
    import_value(repo, &workspace)
}

fn is_yaml(path: &Path) -> bool {
    matches!(path.extension().and_then(|e| e.to_str()), Some("yaml" | "yml"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::infrastructure::storage::sqlite_repo::SqliteRepository;

    #[test]
    fn roundtrips_json_and_yaml_files() {
        let source = SqliteRepository::in_memory().unwrap();
        source.save(DocKind::Collection, "c1", &json!({"id":"c1","name":"API"})).unwrap();
        source.save(DocKind::Environment, "e1", &json!({"id":"e1","variables":[]})).unwrap();
        source.save(DocKind::Stress, "stress", &json!({"id":"stress","vus":50})).unwrap();
        source.save(DocKind::History, "h1", &json!({"id":"h1"})).unwrap();

        let dir = std::env::temp_dir();
        for name in ["kronoreq-test.json", "kronoreq-test.yaml"] {
            let path = dir.join(name);
            export_to_file(&source, &path).unwrap();
            let target = SqliteRepository::in_memory().unwrap();
            assert_eq!(import_from_file(&target, &path).unwrap(), 3, "el historial no se exporta");
            assert_eq!(target.list(DocKind::Stress).unwrap()[0]["vus"], 50);
            assert_eq!(target.list(DocKind::Collection).unwrap()[0]["name"], "API");
            std::fs::remove_file(path).ok();
        }
    }

    #[test]
    fn imports_a_single_item_file() {
        let target = SqliteRepository::in_memory().unwrap();
        let file = json!({"app":"KronoREQ","flow":[{"id":"f1","name":"Login"}]});
        assert_eq!(import_value(&target, &file).unwrap(), 1);
        assert_eq!(target.list(DocKind::Flow).unwrap()[0]["name"], "Login");
    }
}
