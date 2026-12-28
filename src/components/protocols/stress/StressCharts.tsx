import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { MetricsSnapshot, Stage } from '../../../core/types';
import { t } from '../../../i18n';

import { useUiStore } from '../../../store/useUiStore';

// Paleta categórica validada (CVD + contraste) para cada superficie: oscura #161b24 y clara #ffffff.
// En claro, naranja y aqua quedan bajo 3:1: por eso cada gráfico muestra sus valores en texto.
const PALETTE = {
  dark: { p50: '#338ced', p95: '#e76624', p99: '#00a888' },
  light: { p50: '#257de0', p95: '#f47230', p99: '#00b894' },
};
const usePalette = () => PALETTE[useUiStore((s) => s.theme)];

const axis = { stroke: 'var(--color-muted)', fontSize: 11, tickLine: false };
const tooltipStyle = {
  contentStyle: { background: 'var(--color-raised)', border: '1px solid var(--color-border)', borderRadius: 6, fontSize: 12 },
  labelStyle: { color: 'var(--color-muted)' },
};

function Chart({ title, children, table }: { title: string; children: React.ReactElement; table: string }) {
  return (
    <figure className="rounded-md border border-border bg-panel p-3">
      <figcaption className="label mb-2">{title}</figcaption>
      <div className="h-44" role="img" aria-label={`${title}. ${table}`}>
        <ResponsiveContainer>{children}</ResponsiveContainer>
      </div>
      <p className="mt-1 text-[11px] text-muted tabular-nums">{table}</p>
    </figure>
  );
}

const secs = (v: number) => `${Math.round(v)}s`;

function lastText(series: MetricsSnapshot[], pick: (m: MetricsSnapshot) => string) {
  const last = series[series.length - 1];
  return last ? t('stress.lastValue', { v: pick(last) }) : t('stress.noData');
}

export function LiveCharts({ series }: { series: MetricsSnapshot[] }) {
  const SERIES = usePalette();
  const ONE = SERIES.p50;
  const data = series.map((m) => ({ ...m, errorPct: m.errorRate * 100 }));
  return (
    <div className="grid grid-cols-1 gap-3 xl:grid-cols-3">
      <Chart title={t('stress.chartRps')} table={lastText(series, (m) => `${m.rps.toFixed(1)} RPS`)}>
        <LineChart data={data} margin={{ top: 4, right: 8, left: -16, bottom: 0 }}>
          <CartesianGrid stroke="var(--color-border)" vertical={false} />
          <XAxis dataKey="elapsedSecs" tickFormatter={secs} {...axis} />
          <YAxis {...axis} />
          <Tooltip {...tooltipStyle} labelFormatter={(v) => `t = ${secs(Number(v))}`} formatter={(v) => [`${Number(v).toFixed(1)}`, t('stress.rps')]} />
          <Line dataKey="rps" stroke={ONE} strokeWidth={2} dot={false} isAnimationActive={false} />
        </LineChart>
      </Chart>
      <Chart title={t('stress.chartLatency')} table={lastText(series, (m) => `p50 ${m.p50.toFixed(0)}, p95 ${m.p95.toFixed(0)}, p99 ${m.p99.toFixed(0)} ms`)}>
        <LineChart data={data} margin={{ top: 4, right: 8, left: -16, bottom: 0 }}>
          <CartesianGrid stroke="var(--color-border)" vertical={false} />
          <XAxis dataKey="elapsedSecs" tickFormatter={secs} {...axis} />
          <YAxis {...axis} />
          <Tooltip {...tooltipStyle} labelFormatter={(v) => `t = ${secs(Number(v))}`} formatter={(v, name) => [`${Number(v).toFixed(1)} ms`, name]} />
          <Legend wrapperStyle={{ fontSize: 11, color: 'var(--color-muted)' }} />
          {(Object.keys(SERIES) as (keyof typeof SERIES)[]).map((k) => (
            <Line key={k} dataKey={k} name={k} stroke={SERIES[k]} strokeWidth={2} dot={false} isAnimationActive={false} />
          ))}
        </LineChart>
      </Chart>
      <Chart title={t('stress.chartErrors')} table={lastText(series, (m) => `${(m.errorRate * 100).toFixed(2)} %`)}>
        <LineChart data={data} margin={{ top: 4, right: 8, left: -16, bottom: 0 }}>
          <CartesianGrid stroke="var(--color-border)" vertical={false} />
          <XAxis dataKey="elapsedSecs" tickFormatter={secs} {...axis} />
          <YAxis {...axis} domain={[0, 'auto']} />
          <Tooltip {...tooltipStyle} labelFormatter={(v) => `t = ${secs(Number(v))}`} formatter={(v) => [`${Number(v).toFixed(2)} %`, t('stress.errors')]} />
          <Line dataKey="errorPct" stroke={ONE} strokeWidth={2} dot={false} isAnimationActive={false} />
        </LineChart>
      </Chart>
    </div>
  );
}

/** Forma de la carga planificada (VUs en el tiempo) según perfil, VUs, duración y ramp-up. */
export function StagePreview({ stages }: { stages: Stage[] }) {
  const ONE = usePalette().p50;
  let total = 0;
  const points = [{ t: 0, vus: 0 }, ...stages.map((s) => ({ t: (total += s.durationSecs), vus: s.targetVus }))];
  const summary = stages.map((s) => `${s.durationSecs}s → ${s.targetVus} VUs`).join(', ');
  return (
    <Chart title={t('stress.chartPlan', { s: total })} table={summary}>
      <LineChart data={points} margin={{ top: 4, right: 8, left: -16, bottom: 0 }}>
        <CartesianGrid stroke="var(--color-border)" vertical={false} />
        <XAxis dataKey="t" type="number" domain={[0, 'dataMax']} tickFormatter={secs} {...axis} />
        <YAxis {...axis} allowDecimals={false} />
        <Tooltip {...tooltipStyle} labelFormatter={(v) => `t = ${secs(Number(v))}`} formatter={(v) => [`${v}`, t('stress.vus')]} />
        <Line dataKey="vus" stroke={ONE} strokeWidth={2} dot={{ r: 4 }} isAnimationActive={false} />
      </LineChart>
    </Chart>
  );
}
