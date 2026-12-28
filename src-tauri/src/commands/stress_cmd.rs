use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;

use tauri::{AppHandle, Emitter, State};

use crate::application::run_stress_test::run_stress_test;
use crate::domain::entities::stress::{Stage, StressConfig, StressProfile, StressReport};
use crate::domain::errors::{KronoError, KronoResult};
use crate::domain::ports::load_runner::MetricsSink;
use crate::infrastructure::stress::k6_exporter::{export_ci, export_k6, CiPlatform};
use crate::AppState;

/// Emite `stress://metrics` cada segundo; devuelve el informe final al terminar.
#[tauri::command]
pub async fn start_stress_test(app: AppHandle, state: State<'_, AppState>, config: StressConfig) -> KronoResult<StressReport> {
    let cancel = Arc::new(AtomicBool::new(false));
    {
        let mut running = state.stress_cancel.lock().expect("estado de estrés");
        if running.is_some() {
            return Err(KronoError::NotSupported("ya hay una prueba de estrés en curso".into()));
        }
        *running = Some(cancel.clone());
    }
    let sink: MetricsSink = Arc::new(move |snapshot| {
        let _ = app.emit("stress://metrics", snapshot);
    });
    let result = run_stress_test(state.pipeline.clone(), state.runner.as_ref(), config, sink, cancel).await;
    state.stress_cancel.lock().expect("estado de estrés").take();
    result
}

#[tauri::command]
pub fn stop_stress_test(state: State<'_, AppState>) {
    if let Some(cancel) = state.stress_cancel.lock().expect("estado de estrés").as_ref() {
        cancel.store(true, Ordering::Relaxed);
    }
}

#[tauri::command]
pub fn preview_stages(profile: StressProfile, vus: u32, duration_secs: u64, ramp_up_secs: u64) -> Vec<Stage> {
    profile.stages(vus, duration_secs, ramp_up_secs)
}

#[tauri::command]
pub fn export_k6_script(config: StressConfig) -> String {
    export_k6(&config)
}

#[tauri::command]
pub fn export_ci_pipeline(config: StressConfig, platform: CiPlatform) -> String {
    export_ci(&config, platform)
}
