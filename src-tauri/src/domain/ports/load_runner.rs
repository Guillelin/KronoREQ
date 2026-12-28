use std::future::Future;
use std::pin::Pin;
use std::sync::atomic::AtomicBool;
use std::sync::Arc;

use async_trait::async_trait;

use crate::domain::entities::stress::{MetricsSnapshot, Stage, ThresholdResult};

/// Una iteración de un VU. Devuelve `true` si fue exitosa.
pub type LoadJob = Arc<dyn Fn() -> Pin<Box<dyn Future<Output = bool> + Send>> + Send + Sync>;
pub type MetricsSink = Arc<dyn Fn(MetricsSnapshot) + Send + Sync>;

/// Se consulta cada segundo con el acumulado y las latencias ordenadas; si devuelve algo, la prueba se detiene.
pub type AbortCheck = Arc<dyn Fn(&MetricsSnapshot, &[f64]) -> Option<ThresholdResult> + Send + Sync>;

pub struct LoadOutcome {
    pub summary: MetricsSnapshot,
    /// Todas las latencias, ordenadas: permiten evaluar cualquier percentil al final.
    pub latencies: Vec<f64>,
    pub aborted_by: Option<ThresholdResult>,
}

/// Ejecuta `job` concurrentemente según las etapas y devuelve el resumen acumulado.
#[async_trait]
pub trait LoadRunner: Send + Sync {
    async fn run(&self, stages: &[Stage], job: LoadJob, sink: MetricsSink, cancel: Arc<AtomicBool>, check: AbortCheck) -> LoadOutcome;
}
