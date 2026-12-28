use std::time::Duration;

use tauri::{AppHandle, Emitter, Manager};

use crate::application::check_update::{newest_release, Release, UpdateInfo};
use crate::domain::errors::{KronoError, KronoResult};
use crate::infrastructure::http_client::HttpClient;
use crate::AppState;

/// Los instaladores se publican como releases de este repositorio (ver .github/workflows/release.yml).
pub const RELEASES_API: &str = "https://api.github.com/repos/Guillelin/KronoREQ/releases?per_page=20";
const EVERY: Duration = Duration::from_secs(6 * 60 * 60);

/// Consulta GitHub y devuelve la versión publicada más nueva que la instalada, si existe.
pub async fn check(http: &HttpClient) -> KronoResult<Option<UpdateInfo>> {
    let body = http.get_text(RELEASES_API).await?;
    let releases: Vec<Release> = serde_json::from_str(&body)
        .map_err(|_| KronoError::Network(format!("GitHub no devolvió la lista de releases: {}", body.chars().take(120).collect::<String>())))?;
    Ok(newest_release(&releases, env!("CARGO_PKG_VERSION")))
}

/// Proceso en segundo plano: revisa al iniciar y cada 6 h; guarda el resultado y avisa a la UI.
pub async fn watch(app: AppHandle) {
    loop {
        let state = app.state::<AppState>();
        // Sin conexión o sin cupo en la API: se reintenta en la siguiente vuelta.
        if let Ok(update) = check(&state.http).await {
            *state.update.lock().expect("estado de actualización") = update.clone();
            if let Some(update) = update {
                let _ = app.emit("update://available", update);
            }
        }
        tokio::time::sleep(EVERY).await;
    }
}
