use std::sync::Arc;

use tauri::{AppHandle, Emitter, State};

use crate::domain::entities::request::KeyValue;
use crate::domain::errors::KronoResult;
use crate::infrastructure::protocols::websocket::LiveSink;
use crate::AppState;

/// Abre un WebSocket; cada evento (abierto, mensaje, cierre, error) llega a la UI como `live://event`.
#[tauri::command]
pub async fn ws_connect(app: AppHandle, state: State<'_, AppState>, id: String, url: String, headers: Vec<KeyValue>) -> KronoResult<()> {
    let sink: LiveSink = Arc::new(move |event| {
        let _ = app.emit("live://event", event);
    });
    state.websockets.connect(&id, &url, &headers, sink).await
}

#[tauri::command]
pub fn ws_send(state: State<'_, AppState>, id: String, text: String) -> KronoResult<()> {
    state.websockets.send(&id, text)
}

#[tauri::command]
pub fn ws_close(state: State<'_, AppState>, id: String) {
    state.websockets.close(&id);
}
