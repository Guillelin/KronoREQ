use serde::{Deserialize, Serialize, Serializer};
use thiserror::Error;

#[derive(Debug, Error)]
pub enum KronoError {
    #[error("La variable {{{{{0}}}}} no está definida en el entorno activo")]
    MissingVariable(String),
    #[error("URL inválida: {0}")]
    InvalidUrl(String),
    #[error("No se pudo completar la conexión: {0}")]
    Network(String),
    #[error("El servidor no respondió dentro del tiempo límite")]
    Timeout,
    #[error("Error de autenticación: {0}")]
    Auth(String),
    #[error("No se pudo interpretar el contenido: {0}")]
    Parse(String),
    #[error("Error de almacenamiento local: {0}")]
    Storage(String),
    #[error("{0}")]
    NotSupported(String),
}

pub type KronoResult<T> = Result<T, KronoError>;

impl KronoError {
    /// Dato variable del error (nombre de variable, causa técnica…); la UI lo inserta en su frase traducida.
    pub fn detail(&self) -> &str {
        match self {
            Self::MissingVariable(d) | Self::InvalidUrl(d) | Self::Network(d) | Self::Auth(d) | Self::Parse(d) | Self::Storage(d) | Self::NotSupported(d) => d,
            Self::Timeout => "",
        }
    }

    /// Clave estable que la UI usa para buscar la explicación didáctica.
    pub fn kind(&self) -> &'static str {
        match self {
            Self::MissingVariable(_) => "missingVariable",
            Self::InvalidUrl(_) => "invalidUrl",
            Self::Network(_) => "network",
            Self::Timeout => "timeout",
            Self::Auth(_) => "auth",
            Self::Parse(_) => "parse",
            Self::Storage(_) => "storage",
            Self::NotSupported(_) => "notSupported",
        }
    }
}

/// Forma serializada de un error: `kind` + `detail` para que la UI arme el mensaje en el idioma
/// del usuario; `message` es la versión en español (logs y fallback).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct ErrorView {
    pub kind: String,
    pub detail: String,
    pub message: String,
}

impl From<&KronoError> for ErrorView {
    fn from(e: &KronoError) -> Self {
        Self { kind: e.kind().into(), detail: e.detail().into(), message: e.to_string() }
    }
}

// Tauri serializa los errores de los comandos.
impl Serialize for KronoError {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        ErrorView::from(self).serialize(serializer)
    }
}

impl From<serde_json::Error> for KronoError {
    fn from(e: serde_json::Error) -> Self {
        Self::Parse(e.to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn missing_variable_message_shows_braces() {
        let msg = KronoError::MissingVariable("token".into()).to_string();
        assert!(msg.contains("{{token}}"), "{msg}");
    }
}
