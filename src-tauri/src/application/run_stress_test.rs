use std::sync::atomic::AtomicBool;
use std::sync::Arc;

use super::execute_request::{evaluate_assertions, RequestPipeline};
use crate::domain::entities::stress::{StressConfig, StressReport};
use crate::domain::errors::{KronoError, KronoResult};
use crate::domain::ports::load_runner::{AbortCheck, LoadJob, LoadRunner, MetricsSink};

/// La detención automática no vigila los primeros segundos: con pocas muestras un solo error o una
/// request lenta (conexión TLS inicial) harían fallar la prueba sin motivo.
pub const ABORT_WARMUP_SECS: f64 = 5.0;
pub const ABORT_MIN_REQUESTS: u64 = 20;

/// 1) Setup/Auth una sola vez, 2) request preparada una vez (incluye el token OAuth),
/// 3) VUs concurrentes, 4) evaluación de thresholds.
pub async fn run_stress_test(
    pipeline: Arc<RequestPipeline>,
    runner: &dyn LoadRunner,
    config: StressConfig,
    sink: MetricsSink,
    cancel: Arc<AtomicBool>,
) -> KronoResult<StressReport> {
    let mut vars = config.variables.clone();
    let mut setup_variables = Vec::new();
    if let Some(setup) = &config.setup {
        let response = pipeline.run(setup, &config.inherited_auth, &vars).await?;
        if response.status >= 400 {
            return Err(KronoError::Auth(format!(
                "El paso de Setup respondió {} {}: revisa las credenciales antes de lanzar los VUs",
                response.status, response.status_text
            )));
        }
        setup_variables = response.extracted.keys().cloned().collect();
        vars.extend(response.extracted);
    }

    let prepared = Arc::new(pipeline.prepare(&config.request, &config.inherited_auth, &vars).await?);
    let job_pipeline = pipeline.clone();
    let job: LoadJob = Arc::new(move || {
        let (pipeline, request) = (job_pipeline.clone(), prepared.clone());
        Box::pin(async move {
            match pipeline.send(&request).await {
                Ok(mut response) => {
                    response.assertions = evaluate_assertions(&request.assertions, &response);
                    response.passed()
                }
                Err(_) => false,
            }
        })
    });

    let goals = config.thresholds.clone();
    let enabled = config.abort_on_fail;
    let check: AbortCheck = Arc::new(move |summary, sorted| {
        if !enabled || summary.elapsed_secs < ABORT_WARMUP_SECS || summary.total_requests < ABORT_MIN_REQUESTS {
            return None;
        }
        goals.iter().map(|t| t.evaluate(summary, sorted)).find(|r| !r.passed)
    });

    let outcome = runner.run(&config.stages(), job, sink, cancel, check).await;
    let thresholds: Vec<_> = config.thresholds.iter().map(|t| t.evaluate(&outcome.summary, &outcome.latencies)).collect();
    Ok(StressReport {
        passed: outcome.aborted_by.is_none() && thresholds.iter().all(|t| t.passed),
        summary: outcome.summary,
        thresholds,
        aborted_by: outcome.aborted_by,
        setup_variables,
    })
}
