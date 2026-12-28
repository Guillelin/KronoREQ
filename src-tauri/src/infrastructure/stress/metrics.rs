use crate::domain::entities::stress::{percentile, MetricsSnapshot};

/// Acumula latencias: la ventana alimenta el gráfico en vivo, el total el informe final.
// shortcut: guarda todas las latencias (8 bytes c/u, ~80 MB por 10M requests); pasar a un
// histograma (hdrhistogram) si se apuntan pruebas de horas con miles de RPS.
#[derive(Default)]
pub struct MetricsCollector {
    all: Vec<f64>,
    window: Vec<f64>,
    errors: u64,
}

impl MetricsCollector {
    pub fn record(&mut self, latency_ms: f64, ok: bool) {
        self.all.push(latency_ms);
        self.window.push(latency_ms);
        if !ok {
            self.errors += 1;
        }
    }

    /// Percentiles y RPS de la última ventana; totales y tasa de error acumulados.
    pub fn take_window(&mut self, elapsed_secs: f64, active_vus: u32, window_secs: f64) -> MetricsSnapshot {
        let mut window = std::mem::take(&mut self.window);
        window.sort_by(f64::total_cmp);
        let mut snapshot = self.build(&window, elapsed_secs, active_vus);
        snapshot.rps = window.len() as f64 / window_secs;
        snapshot
    }

    /// Ordena en sitio: los datos llegan casi ordenados entre segundos, así que es barato.
    pub fn sorted(&mut self) -> &[f64] {
        self.all.sort_by(f64::total_cmp);
        &self.all
    }

    pub fn into_sorted(mut self) -> Vec<f64> {
        self.all.sort_by(f64::total_cmp);
        self.all
    }

    pub fn summary(&mut self, elapsed_secs: f64) -> MetricsSnapshot {
        self.all.sort_by(f64::total_cmp);
        let mut snapshot = self.build(&self.all, elapsed_secs, 0);
        snapshot.rps = if elapsed_secs > 0.0 { self.all.len() as f64 / elapsed_secs } else { 0.0 };
        snapshot
    }

    /// `sorted` debe venir ordenado.
    fn build(&self, sorted: &[f64], elapsed_secs: f64, active_vus: u32) -> MetricsSnapshot {
        let total = self.all.len() as u64;
        MetricsSnapshot {
            elapsed_secs,
            active_vus,
            total_requests: total,
            total_errors: self.errors,
            rps: 0.0,
            avg_ms: if sorted.is_empty() { 0.0 } else { sorted.iter().sum::<f64>() / sorted.len() as f64 },
            p50: percentile(&sorted, 50.0),
            p95: percentile(&sorted, 95.0),
            p99: percentile(&sorted, 99.0),
            error_rate: if total == 0 { 0.0 } else { self.errors as f64 / total as f64 },
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn window_resets_but_totals_accumulate() {
        let mut m = MetricsCollector::default();
        m.record(10.0, true);
        m.record(30.0, false);
        let w = m.take_window(1.0, 2, 1.0);
        assert_eq!((w.rps, w.total_requests, w.error_rate), (2.0, 2, 0.5));
        m.record(20.0, true);
        let w = m.take_window(2.0, 2, 1.0);
        assert_eq!((w.rps, w.total_requests, w.p50), (1.0, 3, 20.0));
        assert_eq!(m.summary(2.0).p99, 30.0);
    }
}
