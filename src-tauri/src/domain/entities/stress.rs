use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

use super::auth::Auth;
use super::request::ApiRequest;

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "lowercase")]
pub enum StressProfile {
    #[default]
    Smoke,
    Load,
    Stress,
    Spike,
}

/// Igual que en k6: durante `duration_secs` los VUs van linealmente hasta `target_vus`.
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Stage {
    pub duration_secs: u64,
    pub target_vus: u32,
}

impl StressProfile {
    /// `vus` es siempre el máximo de usuarios simultáneos que alcanza la prueba, en cualquier perfil.
    pub fn stages(self, vus: u32, hold_secs: u64, ramp_secs: u64) -> Vec<Stage> {
        let vus = vus.max(1);
        let ramp = ramp_secs.max(1);
        let stage = |d: u64, target_vus: u32| Stage { duration_secs: d.max(1), target_vus };
        match self {
            Self::Smoke => vec![stage(ramp, vus), stage(hold_secs, vus)],
            Self::Load => vec![stage(ramp, vus), stage(hold_secs, vus), stage(ramp, 0)],
            // Dos escalones (mitad y luego todos) para ver en cuál empieza a degradarse.
            Self::Stress => {
                let half = (vus / 2).max(1);
                vec![stage(ramp, half), stage(hold_secs / 2, half), stage(ramp, vus), stage(hold_secs / 2, vus), stage(ramp, 0)]
            }
            Self::Spike => {
                let base = (vus / 10).max(1);
                vec![
                    stage(ramp, base),
                    stage(hold_secs / 3, base),
                    stage(1, vus),
                    stage(hold_secs / 3, vus),
                    stage(1, base),
                    stage(hold_secs / 3, base),
                    stage(ramp, 0),
                ]
            }
        }
    }
}

pub fn total_duration(stages: &[Stage]) -> u64 {
    stages.iter().map(|s| s.duration_secs).sum()
}

/// VUs objetivo en el segundo `elapsed`, interpolando desde el objetivo anterior.
pub fn target_vus_at(stages: &[Stage], elapsed: f64) -> u32 {
    let (mut from, mut start) = (0.0, 0.0);
    for stage in stages {
        let length = stage.duration_secs as f64;
        if elapsed < start + length {
            let progress = (elapsed - start) / length;
            return (from + (stage.target_vus as f64 - from) * progress).round() as u32;
        }
        from = stage.target_vus as f64;
        start += length;
    }
    from as u32
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum ThresholdMetric {
    /// Meta: el `percent` % de las requests responde en menos de `max` ms.
    Latency,
    AvgMs,
    /// Límite de fallas: fracción 0..1 de requests fallidas.
    ErrorRate,
}

fn default_percent() -> f64 {
    95.0
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Threshold {
    pub metric: ThresholdMetric,
    /// Se cumple si el valor real es estrictamente menor (como `p(95)<500` en k6).
    pub max: f64,
    /// Solo para `Latency`: qué porcentaje de las requests debe cumplir la meta.
    #[serde(default = "default_percent")]
    pub percent: f64,
}

/// Percentil por rango más cercano sobre latencias ordenadas.
pub fn percentile(sorted: &[f64], p: f64) -> f64 {
    if sorted.is_empty() {
        return 0.0;
    }
    let rank = ((p / 100.0) * sorted.len() as f64).ceil() as usize;
    sorted[rank.clamp(1, sorted.len()) - 1]
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct MetricsSnapshot {
    pub elapsed_secs: f64,
    pub active_vus: u32,
    pub total_requests: u64,
    pub total_errors: u64,
    pub rps: f64,
    pub avg_ms: f64,
    pub p50: f64,
    pub p95: f64,
    pub p99: f64,
    pub error_rate: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ThresholdResult {
    pub threshold: Threshold,
    pub actual: f64,
    pub passed: bool,
}

impl Threshold {
    /// `sorted` son todas las latencias acumuladas, ordenadas (para cualquier percentil).
    pub fn evaluate(&self, summary: &MetricsSnapshot, sorted: &[f64]) -> ThresholdResult {
        let actual = match self.metric {
            ThresholdMetric::Latency => percentile(sorted, self.percent.clamp(1.0, 100.0)),
            ThresholdMetric::AvgMs => summary.avg_ms,
            ThresholdMetric::ErrorRate => summary.error_rate,
        };
        ThresholdResult { threshold: self.clone(), actual, passed: actual < self.max }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct StressConfig {
    pub request: ApiRequest,
    pub inherited_auth: Vec<Auth>,
    /// Paso previo (p. ej. login) cuyas variables extraídas usan todos los VUs.
    pub setup: Option<ApiRequest>,
    pub profile: StressProfile,
    pub vus: u32,
    pub duration_secs: u64,
    pub ramp_up_secs: u64,
    pub thresholds: Vec<Threshold>,
    /// Si se incumple una meta o el límite de fallas durante la prueba, se detiene sola y sale reprobada.
    pub abort_on_fail: bool,
    /// Activo: una caída (sin conexión, 5xx) o un timeout se cuenta como falla y la prueba sigue.
    /// Inactivo: la primera caída o timeout detiene la prueba y la reprueba.
    #[serde(default = "default_true")]
    pub continue_on_error: bool,
    /// Tiempo máximo de cada request en ms; 0 usa el del cliente HTTP (30 s).
    pub request_timeout_ms: u64,
    pub variables: BTreeMap<String, String>,
}

fn default_true() -> bool {
    true
}

impl StressConfig {
    pub fn stages(&self) -> Vec<Stage> {
        self.profile.stages(self.vus, self.duration_secs, self.ramp_up_secs)
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct StressReport {
    pub summary: MetricsSnapshot,
    pub thresholds: Vec<ThresholdResult>,
    pub passed: bool,
    /// Meta que detuvo la prueba antes de tiempo (con su valor en ese momento).
    pub aborted_by: Option<ThresholdResult>,
    /// Caída o timeout que detuvo la prueba (solo con `continue_on_error` inactivo).
    pub stopped_by_error: Option<crate::domain::errors::ErrorView>,
    /// Solo los nombres: los valores (tokens) no salen del motor.
    pub setup_variables: Vec<String>,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn load_profile_ramps_holds_and_ramps_down() {
        let stages = StressProfile::Load.stages(10, 10, 10);
        assert_eq!(total_duration(&stages), 30);
        assert_eq!(target_vus_at(&stages, 0.0), 0);
        assert_eq!(target_vus_at(&stages, 5.0), 5);
        assert_eq!(target_vus_at(&stages, 15.0), 10);
        assert_eq!(target_vus_at(&stages, 25.0), 5);
        assert_eq!(target_vus_at(&stages, 99.0), 0);
    }

    #[test]
    fn threshold_is_strict_and_uses_any_percent() {
        let sorted: Vec<f64> = (1..=100).map(f64::from).collect();
        let summary = MetricsSnapshot::default();
        let goal = |percent: f64, max: f64| Threshold { metric: ThresholdMetric::Latency, max, percent };
        assert!(!goal(95.0, 95.0).evaluate(&summary, &sorted).passed);
        assert!(goal(90.0, 95.0).evaluate(&summary, &sorted).passed);
        assert_eq!(goal(80.0, 1.0).evaluate(&summary, &sorted).actual, 80.0);
        let errors = Threshold { metric: ThresholdMetric::ErrorRate, max: 0.01, percent: 95.0 };
        assert!(!errors.evaluate(&MetricsSnapshot { error_rate: 0.02, ..Default::default() }, &[]).passed);
    }

    #[test]
    fn every_profile_peaks_at_the_configured_vus() {
        for profile in [StressProfile::Smoke, StressProfile::Load, StressProfile::Stress, StressProfile::Spike] {
            let peak = profile.stages(40, 30, 5).iter().map(|s| s.target_vus).max();
            assert_eq!(peak, Some(40), "{profile:?}");
        }
    }

    #[test]
    fn percentile_uses_nearest_rank() {
        let data: Vec<f64> = (1..=100).map(f64::from).collect();
        assert_eq!(percentile(&data, 50.0), 50.0);
        assert_eq!(percentile(&data, 99.0), 99.0);
        assert_eq!(percentile(&[], 99.0), 0.0);
    }
}
