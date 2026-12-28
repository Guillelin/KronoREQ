use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use async_trait::async_trait;
use tokio::task::JoinHandle;

use super::metrics::MetricsCollector;
use crate::domain::entities::stress::{target_vus_at, total_duration, Stage};
use crate::domain::ports::load_runner::{AbortCheck, LoadJob, LoadOutcome, LoadRunner, MetricsSink};

const TICK: Duration = Duration::from_secs(1);

/// Cada VU es una tarea tokio que itera mientras su índice esté bajo el objetivo actual.
/// Los VUs sobrantes en un ramp-down quedan "estacionados" y vuelven si el objetivo sube (spike).
pub struct TokioLoadRunner;

#[async_trait]
impl LoadRunner for TokioLoadRunner {
    async fn run(&self, stages: &[Stage], job: LoadJob, sink: MetricsSink, cancel: Arc<AtomicBool>, check: AbortCheck) -> LoadOutcome {
        let metrics = Arc::new(Mutex::new(MetricsCollector::default()));
        let target = Arc::new(AtomicU32::new(0));
        let total = total_duration(stages) as f64;
        let start = Instant::now();
        let mut vus: Vec<JoinHandle<()>> = Vec::new();
        let mut ticker = tokio::time::interval(TICK);
        let mut aborted_by = None;

        loop {
            ticker.tick().await;
            let elapsed = start.elapsed().as_secs_f64();
            if cancel.load(Ordering::Relaxed) || elapsed >= total {
                break;
            }
            let wanted = target_vus_at(stages, elapsed);
            target.store(wanted, Ordering::Relaxed);
            while (vus.len() as u32) < wanted {
                let id = vus.len() as u32;
                vus.push(spawn_vu(id, target.clone(), job.clone(), metrics.clone(), cancel.clone()));
            }
            let (snapshot, verdict) = {
                let mut collected = metrics.lock().expect("métricas");
                let snapshot = collected.take_window(elapsed, wanted, TICK.as_secs_f64());
                let totals = collected.summary(elapsed);
                (snapshot, check(&totals, collected.sorted()))
            };
            sink(snapshot);
            if verdict.is_some() {
                aborted_by = verdict;
                break;
            }
        }

        // Las requests en vuelo se descartan: el tiempo de la prueba ya terminó.
        vus.iter().for_each(JoinHandle::abort);
        let mut collected = std::mem::take(&mut *metrics.lock().expect("métricas"));
        let summary = collected.summary(start.elapsed().as_secs_f64());
        LoadOutcome { summary, latencies: collected.into_sorted(), aborted_by }
    }
}

fn spawn_vu(
    id: u32,
    target: Arc<AtomicU32>,
    job: LoadJob,
    metrics: Arc<Mutex<MetricsCollector>>,
    cancel: Arc<AtomicBool>,
) -> JoinHandle<()> {
    tokio::spawn(async move {
        while !cancel.load(Ordering::Relaxed) {
            if id >= target.load(Ordering::Relaxed) {
                tokio::time::sleep(Duration::from_millis(200)).await;
                continue;
            }
            let started = Instant::now();
            let ok = job().await;
            let latency = started.elapsed().as_secs_f64() * 1000.0;
            metrics.lock().expect("métricas").record(latency, ok);
            // Si la iteración terminó sin esperar nada (p. ej. error inmediato), cede el hilo al resto.
            tokio::task::yield_now().await;
        }
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn runs_jobs_and_counts_errors() {
        let calls = Arc::new(AtomicU32::new(0));
        let counter = calls.clone();
        let job: LoadJob = Arc::new(move || {
            let n = counter.fetch_add(1, Ordering::Relaxed);
            Box::pin(async move {
                tokio::time::sleep(Duration::from_millis(5)).await;
                n % 2 == 0
            })
        });
        let ticks = Arc::new(AtomicU32::new(0));
        let tick_counter = ticks.clone();
        let sink: MetricsSink = Arc::new(move |_| {
            tick_counter.fetch_add(1, Ordering::Relaxed);
        });
        let stages = [Stage { duration_secs: 2, target_vus: 2 }];
        let never: AbortCheck = Arc::new(|_, _| None);
        let outcome = TokioLoadRunner.run(&stages, job, sink, Arc::new(AtomicBool::new(false)), never).await;
        let summary = outcome.summary;
        assert_eq!(outcome.latencies.len() as u64, summary.total_requests);

        assert!(summary.total_requests > 10, "{summary:?}");
        assert!((summary.error_rate - 0.5).abs() < 0.1, "{summary:?}");
        assert!(ticks.load(Ordering::Relaxed) >= 1);
    }

    #[tokio::test]
    async fn stops_by_itself_when_the_check_fails() {
        use crate::domain::entities::stress::{Threshold, ThresholdMetric, ThresholdResult};
        let job: LoadJob = Arc::new(|| {
            Box::pin(async {
                tokio::time::sleep(Duration::from_millis(2)).await;
                false
            })
        });
        let check: AbortCheck = Arc::new(|summary, _| {
            let threshold = Threshold { metric: ThresholdMetric::ErrorRate, max: 0.5, percent: 95.0 };
            (summary.error_rate >= 0.5).then(|| ThresholdResult { threshold, actual: summary.error_rate, passed: false })
        });
        // 1 s para llegar a 1 VU y luego 30 s sostenidos: sin la detención duraría 31 s.
        let stages = [Stage { duration_secs: 1, target_vus: 1 }, Stage { duration_secs: 30, target_vus: 1 }];
        let started = Instant::now();
        let outcome = TokioLoadRunner.run(&stages, job, Arc::new(|_| {}), Arc::new(AtomicBool::new(false)), check).await;
        assert!(outcome.aborted_by.is_some());
        assert!(started.elapsed() < Duration::from_secs(5), "debió detenerse mucho antes de los 30 s");
    }
}
