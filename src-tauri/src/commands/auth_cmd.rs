use tauri::State;

use crate::application::jwt_decoder::{decode_jwt as decode, JwtInfo};
use crate::domain::entities::account::{Account, CloudProvider, ProviderStatus};
use crate::domain::errors::KronoResult;
use crate::infrastructure::storage::file_sync;
use crate::AppState;

#[tauri::command]
pub fn decode_jwt(token: String) -> KronoResult<JwtInfo> {
    decode(&token, chrono::Utc::now().timestamp())
}

#[tauri::command]
pub fn cloud_providers(state: State<'_, AppState>) -> Vec<ProviderStatus> {
    state.sync.providers()
}

/// Google y Microsoft abren el navegador (OAuth); `custom` usa `endpoint` y `token`.
#[tauri::command]
pub async fn cloud_sign_in(state: State<'_, AppState>, provider: CloudProvider, endpoint: Option<String>, token: Option<String>) -> KronoResult<Account> {
    state.sync.sign_in(provider, endpoint.zip(token)).await
}

#[tauri::command]
pub fn cloud_cancel_sign_in(state: State<'_, AppState>) {
    state.sync.cancel_sign_in();
}

#[tauri::command]
pub async fn cloud_sign_out(state: State<'_, AppState>) -> KronoResult<()> {
    state.sync.sign_out().await;
    Ok(())
}

#[tauri::command]
pub async fn cloud_status(state: State<'_, AppState>) -> KronoResult<Option<Account>> {
    Ok(state.sync.account().await)
}

#[tauri::command]
pub async fn cloud_push(state: State<'_, AppState>) -> KronoResult<()> {
    let workspace = file_sync::workspace_value(state.storage.as_ref())?;
    state.sync.push(&workspace).await
}

/// Trae el workspace remoto y lo fusiona por `id` en el SQLite local.
#[tauri::command]
pub async fn cloud_pull(state: State<'_, AppState>) -> KronoResult<usize> {
    let workspace = state.sync.pull().await?;
    file_sync::import_value(state.storage.as_ref(), &workspace)
}
