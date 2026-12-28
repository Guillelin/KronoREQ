use tauri::State;

use crate::application::check_update::UpdateInfo;
use crate::domain::errors::KronoResult;
use crate::infrastructure::updater;
use crate::AppState;

/// Último resultado del proceso de actualización (no sale a la red).
#[tauri::command]
pub fn get_update_status(state: State<'_, AppState>) -> Option<UpdateInfo> {
    state.update.lock().expect("estado de actualización").clone()
}

/// Revisión manual desde la ayuda; actualiza el resultado guardado.
#[tauri::command]
pub async fn check_for_updates(state: State<'_, AppState>) -> KronoResult<Option<UpdateInfo>> {
    let update = updater::check(&state.http).await?;
    *state.update.lock().expect("estado de actualización") = update.clone();
    Ok(update)
}

/// Idioma del sistema operativo (p. ej. `es-CL`), para elegir el idioma de la interfaz por defecto.
#[tauri::command]
pub fn system_locale() -> Option<String> {
    sys_locale::get_locale()
}
