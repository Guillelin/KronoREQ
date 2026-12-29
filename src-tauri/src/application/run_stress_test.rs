use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use super::execute_request::{evaluate_assertions, RequestPipeline};
use crate::domain::entities::stress::{StressConfig, StressReport};
use crate::domain::errors::{ErrorView, KronoError, KronoResult};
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
    let timeout = (config.request_timeout_ms > 0).then(|| Duration::from_millis(config.request_timeout_ms));
    // Con «seguir ante caídas» desactivado, la primera caída o timeout guarda el motivo y detiene la prueba.
    let stop_on_error = !config.continue_on_error;
    let fatal: Arc<Mutex<Option<ErrorView>>> = Arc::default();
    let (job_fatal, job_cancel) = (fatal.clone(), cancel.clone());
    let job: LoadJob = Arc::new(move || {
        let (pipeline, request) = (job_pipeline.clone(), prepared.clone());
        let (fatal, cancel) = (job_fatal.clone(), job_cancel.clone());
        Box::pin(async move {
            let result = match timeout {
                Some(limit) => tokio::time::timeout(limit, pipeline.send(&request)).await.unwrap_or(Err(KronoError::Timeout)),
                None => pipeline.send(&request).await,
            };
            let crash = match result {
                Ok(mut response) if response.status < 500 => {
                    response.assertions = evaluate_assertions(&request.assertions, &response);
                    return response.passed();
                }
                Ok(response) => KronoError::Network(format!("HTTP {} {}", response.status, response.status_text)),
                Err(error) => error,
            };
            if stop_on_error {
                fatal.lock().expect("motivo de detención").get_or_insert_with(|| ErrorView::from(&crash));
                cancel.store(true, Ordering::Relaxed);
            }
            false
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
    let stopped_by_error = fatal.lock().expect("motivo de detención").take();
    Ok(StressReport {
        passed: outcome.aborted_by.is_none() && stopped_by_error.is_none() && thresholds.iter().all(|t| t.passed),
        stopped_by_error,
        summary: outcome.summary,
        thresholds,
        aborted_by: outcome.aborted_by,
        setup_variables,
    })
}

#[cfg(test)]
mod tests {
    use std::collections::HashMap;
    use std::time::Instant;

    use async_trait::async_trait;

    use super::*;
    use crate::domain::entities::request::{ApiRequest, Protocol};
    use crate::domain::entities::response::ApiResponse;
    use crate::domain::entities::stress::{StressProfile, Threshold};
    use crate::domain::ports::protocol_executor::{ProtocolExecutor, TokenFetcher};
    use crate::infrastructure::stress::tokio_runner::TokioLoadRunner;

    /// Servidor caído: responde 503 siempre.
    struct Down;
    #[async_trait]
    impl ProtocolExecutor for Down {
        async fn execute(&self, _: &ApiRequest) -> KronoResult<ApiResponse> {
            tokio::time::sleep(Duration::from_millis(2)).await;
            Ok(ApiResponse { status: 503, status_text: "Service Unavailable".into(), ..Default::default() })
        }
    }
    struct NoTokens;
    #[async_trait]
    impl TokenFetcher for NoTokens {
        async fn client_credentials(&self, _: &str, _: &str, _: &str, _: &str) -> KronoResult<String> {
            Ok(String::new())
        }
    }

    async fn run(continue_on_error: bool) -> (StressReport, Duration) {
        let pipeline = Arc::new(RequestPipeline::new(HashMap::from([(Protocol::Rest, Arc::new(Down) as Arc<dyn ProtocolExecutor>)]), Arc::new(NoTokens)));
        let config = StressConfig {
            request: ApiRequest { url: "http://x".into(), ..Default::default() },
            profile: StressProfile::Smoke,
            vus: 1,
            duration_secs: 2,
            ramp_up_secs: 1,
            thresholds: Vec::<Threshold>::new(),
            continue_on_error,
            ..Default::default()
        };
        let started = Instant::now();
        let report = run_stress_test(pipeline, &TokioLoadRunner, config, Arc::new(|_| {}), Arc::new(AtomicBool::new(false))).await.unwrap();
        (report, started.elapsed())
    }

    #[tokio::test]
    async fn a_crash_kills_the_test_only_when_continue_is_off() {
        let (report, _) = run(true).await;
        assert!(report.stopped_by_error.is_none());
        assert!(report.summary.total_requests > 10, "debió seguir enviando: {:?}", report.summary);

        let (report, elapsed) = run(false).await;
        let error = report.stopped_by_error.expect("debió detenerse");
        assert_eq!(error.detail, "HTTP 503 Service Unavailable");
        assert!(!report.passed);
        assert!(elapsed < Duration::from_millis(2500), "{elapsed:?}");
    }
}
