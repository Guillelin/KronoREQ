//! La sesión vive en el llavero del sistema (Llavero de macOS, Administrador de credenciales de Windows), nunca en SQLite.

use serde::{Deserialize, Serialize};

use crate::domain::entities::account::CloudProvider;
use crate::domain::errors::{KronoError, KronoResult};

const SERVICE: &str = "com.kronoreq.desktop";
const USER: &str = "cloud-session";

#[derive(Clone, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Credentials {
    #[serde(rename_all = "camelCase")]
    OAuth { provider: CloudProvider, email: String, refresh_token: String },
    #[serde(rename_all = "camelCase")]
    Server { endpoint: String, token: String },
}

fn entry() -> Option<keyring::Entry> {
    keyring::Entry::new(SERVICE, USER).ok()
}

pub fn load() -> Option<Credentials> {
    entry()?.get_password().ok().and_then(|json| serde_json::from_str(&json).ok())
}

pub fn save(credentials: &Credentials) -> KronoResult<()> {
    let json = serde_json::to_string(credentials).expect("credenciales serializables");
    entry()
        .ok_or_else(|| KronoError::Storage("llavero del sistema no disponible".into()))?
        .set_password(&json)
        .map_err(|e| KronoError::Storage(format!("llavero del sistema: {e}")))
}

pub fn delete() {
    if let Some(entry) = entry() {
        let _ = entry.delete_credential();
    }
}
