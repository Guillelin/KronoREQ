use serde::{Deserialize, Serialize};

/// Dónde se guarda el respaldo del workspace. `Custom` es el punto de extensión para KronoREQ Cloud.
#[derive(Clone, Copy, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum CloudProvider {
    Google,
    Microsoft,
    Custom,
}

/// Cuenta conectada, tal como la ve la UI (sin tokens).
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Account {
    pub provider: CloudProvider,
    /// Correo de la cuenta, o la URL en un servidor propio.
    pub email: String,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProviderStatus {
    pub provider: CloudProvider,
    /// `false` si esta compilación no trae el client ID de OAuth del proveedor.
    pub configured: bool,
}
