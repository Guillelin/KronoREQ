use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::domain::errors::KronoResult;

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum DocKind {
    Collection,
    Flow,
    Environment,
    /// Configuración de la prueba de estrés.
    Stress,
    History,
}

impl DocKind {
    /// Lo que viaja en un export/import de workspace (el historial no).
    pub const WORKSPACE: [DocKind; 4] = [DocKind::Collection, DocKind::Flow, DocKind::Environment, DocKind::Stress];

    pub fn as_str(self) -> &'static str {
        match self {
            Self::Collection => "collection",
            Self::Flow => "flow",
            Self::Environment => "environment",
            Self::Stress => "stress",
            Self::History => "history",
        }
    }
}

/// Almacén de documentos JSON por tipo. Cada documento lleva su propio `id`.
pub trait StorageRepository: Send + Sync {
    fn list(&self, kind: DocKind) -> KronoResult<Vec<Value>>;
    fn save(&self, kind: DocKind, id: &str, document: &Value) -> KronoResult<()>;
    fn delete(&self, kind: DocKind, id: &str) -> KronoResult<()>;
}
