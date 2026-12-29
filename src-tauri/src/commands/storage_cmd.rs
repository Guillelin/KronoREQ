use std::path::PathBuf;

use serde_json::Value;
use tauri::State;

use crate::domain::errors::{KronoError, KronoResult};
use crate::domain::ports::storage_repo::DocKind;
use crate::infrastructure::storage::file_sync;
use crate::AppState;

#[tauri::command]
pub fn list_documents(state: State<'_, AppState>, kind: DocKind) -> KronoResult<Vec<Value>> {
    state.storage.list(kind)
}

#[tauri::command]
pub fn save_document(state: State<'_, AppState>, kind: DocKind, document: Value) -> KronoResult<()> {
    let id = document
        .get("id")
        .and_then(Value::as_str)
        .filter(|id| !id.is_empty())
        .ok_or_else(|| KronoError::Parse("el documento necesita un id".into()))?;
    state.storage.save(kind, id, &document)
}

#[tauri::command]
pub fn delete_document(state: State<'_, AppState>, kind: DocKind, id: String) -> KronoResult<()> {
    state.storage.delete(kind, &id)
}

/// `.json`, `.yaml` o `.yml` según la extensión elegida en el diálogo.
#[tauri::command]
pub fn export_workspace(state: State<'_, AppState>, path: PathBuf) -> KronoResult<()> {
    file_sync::export_to_file(state.storage.as_ref(), &path)
}

#[tauri::command]
pub fn import_workspace(state: State<'_, AppState>, path: PathBuf) -> KronoResult<usize> {
    file_sync::import_from_file(state.storage.as_ref(), &path)
}

/// Para guardar artefactos generados (p. ej. el script k6) en la ruta elegida por el usuario.
#[tauri::command]
pub fn write_text_file(path: PathBuf, content: String) -> KronoResult<()> {
    std::fs::write(&path, content).map_err(|e| KronoError::Storage(format!("no se pudo escribir {}: {e}", path.display())))
}

/// Texto plano (p. ej. el CSV de datos de un flujo).
#[tauri::command]
pub fn read_text_file(path: PathBuf) -> KronoResult<String> {
    std::fs::read_to_string(&path).map_err(|e| KronoError::Storage(format!("no se pudo leer {}: {e}", path.display())))
}

/// Lee un archivo de otra herramienta (Postman, OpenAPI, HAR, Insomnia…) en JSON o YAML.
/// YAML es un superconjunto de JSON, así que un solo parser sirve para ambos.
#[tauri::command]
pub fn read_data_file(path: PathBuf) -> KronoResult<Value> {
    let text = std::fs::read_to_string(&path).map_err(|e| KronoError::Storage(format!("no se pudo leer {}: {e}", path.display())))?;
    serde_yaml::from_str(&text).map_err(|e| KronoError::Parse(e.to_string()))
}

#[cfg(test)]
mod tests {
    #[test]
    fn yaml_with_numeric_keys_reads_as_json() {
        let dir = std::env::temp_dir().join(format!("kronoreq-yaml-{}", std::process::id()));
        std::fs::write(&dir, "openapi: 3.0.0\npaths:\n  /a:\n    get:\n      responses:\n        200:\n          description: ok\n").unwrap();
        let value = super::read_data_file(dir.clone()).unwrap();
        std::fs::remove_file(dir).ok();
        assert!(value["paths"]["/a"]["get"]["responses"]["200"].is_object(), "{value}");
    }
}
