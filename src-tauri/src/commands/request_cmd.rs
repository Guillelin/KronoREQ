use tauri::State;

use crate::application::interpolate_vars::Variables;
use crate::domain::entities::auth::Auth;
use crate::domain::entities::request::ApiRequest;
use crate::domain::entities::response::ApiResponse;
use crate::domain::errors::KronoResult;
use crate::AppState;

#[tauri::command]
pub async fn execute_request(
    state: State<'_, AppState>,
    request: ApiRequest,
    inherited_auth: Vec<Auth>,
    variables: Variables,
) -> KronoResult<ApiResponse> {
    state.pipeline.run(&request, &inherited_auth, &variables).await
}
