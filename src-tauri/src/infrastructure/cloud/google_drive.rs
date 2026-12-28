//! Respaldo en Google Drive, en una carpeta visible «KronoREQ». Con el scope drive.file la app solo ve lo que ella creó.

use serde_json::{json, Value};

use super::{checked, FILE_NAME, FOLDER_NAME};
use crate::domain::errors::{KronoError, KronoResult};

const FILES: &str = "https://www.googleapis.com/drive/v3/files";
const UPLOAD: &str = "https://www.googleapis.com/upload/drive/v3/files";
const FOLDER_MIME: &str = "application/vnd.google-apps.folder";

async fn find(http: &reqwest::Client, token: &str, name: &str, mime: Option<&str>) -> KronoResult<Option<String>> {
    let mut query = format!("name = '{name}' and trashed = false");
    if let Some(mime) = mime {
        query.push_str(&format!(" and mimeType = '{mime}'"));
    }
    let response = checked(http.get(FILES).bearer_auth(token).query(&[("q", query.as_str()), ("fields", "files(id)"), ("spaces", "drive")]).send().await).await?;
    let body: Value = response.json().await.map_err(|e| KronoError::Parse(e.to_string()))?;
    Ok(body["files"][0]["id"].as_str().map(str::to_owned))
}

async fn create(http: &reqwest::Client, token: &str, metadata: Value) -> KronoResult<String> {
    let response = checked(http.post(FILES).bearer_auth(token).json(&metadata).send().await).await?;
    let body: Value = response.json().await.map_err(|e| KronoError::Parse(e.to_string()))?;
    body["id"].as_str().map(str::to_owned).ok_or_else(|| KronoError::Parse("Google Drive no devolvió el id del archivo".into()))
}

pub async fn upload(http: &reqwest::Client, token: &str, body: Vec<u8>) -> KronoResult<()> {
    let id = match find(http, token, FILE_NAME, None).await? {
        Some(id) => id,
        None => {
            let folder = match find(http, token, FOLDER_NAME, Some(FOLDER_MIME)).await? {
                Some(id) => id,
                None => create(http, token, json!({ "name": FOLDER_NAME, "mimeType": FOLDER_MIME })).await?,
            };
            create(http, token, json!({ "name": FILE_NAME, "parents": [folder], "mimeType": "application/json" })).await?
        }
    };
    let url = format!("{UPLOAD}/{id}?uploadType=media");
    checked(http.patch(url).bearer_auth(token).header("Content-Type", "application/json").body(body).send().await).await?;
    Ok(())
}

pub async fn download(http: &reqwest::Client, token: &str) -> KronoResult<Value> {
    let id = find(http, token, FILE_NAME, None)
        .await?
        .ok_or_else(|| KronoError::Storage("todavía no hay un workspace guardado en Google Drive".into()))?;
    let response = checked(http.get(format!("{FILES}/{id}")).bearer_auth(token).query(&[("alt", "media")]).send().await).await?;
    response.json().await.map_err(|e| KronoError::Parse(e.to_string()))
}
