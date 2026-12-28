use tauri::{AppHandle, Emitter, State};

use crate::application::interpolate_vars::Variables;
use crate::application::run_flow::run_flow as run_flow_use_case;
use crate::domain::entities::flow::{Flow, FlowStepResult};
use crate::domain::errors::KronoResult;
use crate::AppState;

/// Emite `flow://step` por cada paso para que la UI pinte el progreso en vivo.
#[tauri::command]
pub async fn run_flow(app: AppHandle, state: State<'_, AppState>, flow: Flow, variables: Variables) -> KronoResult<Vec<FlowStepResult>> {
    let results = run_flow_use_case(&state.pipeline, &flow, variables, |step| {
        let _ = app.emit("flow://step", step);
    })
    .await;
    Ok(results)
}
