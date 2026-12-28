//! Respaldo en OneDrive, en la carpeta de la app (Aplicaciones/KronoREQ), vía Microsoft Graph.

use reqwest::StatusCode;
use serde_json::Value;

use super::{checked, FILE_NAME};
use crate::domain::errors::{KronoError, KronoResult};

fn url() -> String {
    format!("https://graph.microsoft.com/v1.0/me/drive/special/approot:/{FILE_NAME}:/content")
}

// shortcut: subida simple de Graph (hasta 250 MB); un workspace no se acerca, pasar a upload session si algún día lo hace.
pub async fn upload(http: &reqwest::Client, token: &str, body: Vec<u8>) -> KronoResult<()> {
    checked(http.put(url()).bearer_auth(token).header("Content-Type", "application/json").body(body).send().await).await?;
    Ok(())
}

pub async fn download(http: &reqwest::Client, token: &str) -> KronoResult<Value> {
    let response = http.get(url()).bearer_auth(token).send().await.map_err(|e| KronoError::Network(e.to_string()))?;
    if response.status() == StatusCode::NOT_FOUND {
        return Err(KronoError::Storage("todavía no hay un workspace guardado en OneDrive".into()));
    }
    checked(Ok(response)).await?.json().await.map_err(|e| KronoError::Parse(e.to_string()))
}
