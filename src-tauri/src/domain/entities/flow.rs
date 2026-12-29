use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

use super::auth::Auth;
use super::request::ApiRequest;
use super::response::ApiResponse;
use crate::domain::errors::ErrorView;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct FlowStep {
    pub id: String,
    pub request: ApiRequest,
    /// Cadena de auth heredada (carpeta más cercana → colección).
    pub inherited_auth: Vec<Auth>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Flow {
    pub id: String,
    pub name: String,
    pub steps: Vec<FlowStep>,
    pub stop_on_failure: bool,
    /// Pausa entre un paso y el siguiente (p. ej. para no chocar con un rate limit).
    pub delay_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct FlowStepResult {
    pub step_id: String,
    pub index: usize,
    pub passed: bool,
    pub response: Option<ApiResponse>,
    pub error: Option<ErrorView>,
    /// Variables disponibles tras este paso (incluye las recién extraídas).
    pub variables: BTreeMap<String, String>,
}
