import { useState } from 'react';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { PROTOCOL_LABEL } from '../../core/factories';
import { perDay, perRequest, stats } from '../../core/reports';
import { getLocale, t } from '../../i18n';
import { useRequestStore } from '../../store/useRequestStore';
import { useStressStore } from '../../store/useStressStore';
import { useUiStore } from '../../store/useUiStore';
import { Card } from './Hub';

const RANGES = [1, 7, 30] as const;
// Mismos tonos validados que los gráficos de estrés; los valores también van en texto.
const COLORS = { dark: { ok: '#338ced', failed: '#e76624' }, light: { ok: '#257de0', failed: '#c2410c' } };
const pct = (v: number) => `${Math.round(v * 100)} %`;
const ms = (v: number) => `${v.toFixed(0)} ms`;

export function Reports() {
  const history = useRequestStore((s) => s.history);
  const stress = useStressStore((s) => s.report);
  const theme = useUiStore((s) => s.theme);
  const setView = useUiStore((s) => s.setView);
  const [days, setDays] = useState<(typeof RANGES)[number]>(7);

  const since = Date.now() - days * 86_400_000;
  const entries = history.filter((h) => new Date(h.at).getTime() >= since);
  const total = stats(entries);
  const daily = perDay(entries, days).map((d) => ({ ...d, label: new Date(`${d.day}T12:00`).toLocaleDateString(getLocale(), { day: 'numeric', month: 'short' }) }));
  const rows = perRequest(entries).slice(0, 10);
  const color = COLORS[theme];

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-end gap-3">
        <div>
          <h1 className="text-lg font-semibold">{t('hub.reports')}</h1>
          <p className="text-xs text-muted">{t('reports.subtitle')}</p>
        </div>
        <div role="radiogroup" aria-label={t('reports.range')} className="ml-auto flex rounded-md border border-border text-xs">
          {RANGES.map((d) => (
            <button key={d} type="button" role="radio" aria-checked={days === d} onClick={() => setDays(d)} className={`px-3 py-1 ${days === d ? 'bg-raised text-fg' : 'text-muted'}`}>
              {t(d === 1 ? 'reports.last24h' : 'reports.lastDays', { n: d })}
            </button>
          ))}
        </div>
      </header>

      <dl className="grid grid-cols-2 gap-3 md:grid-cols-5">
        {[
          [t('reports.sent'), total.total],
          [t('reports.okRate'), entries.length ? pct(total.okRate) : '—'],
          [t('reports.avg'), entries.length ? ms(total.avgMs) : '—'],
          ['p95', entries.length ? ms(total.p95Ms) : '—'],
          [t('reports.failed'), total.failed],
        ].map(([label, value]) => (
          <div key={label} className="rounded-lg border border-border bg-panel p-3">
            <dt className="label">{label}</dt>
            <dd className="mt-1 text-2xl font-semibold tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>

      {entries.length === 0 ? (
        <Card>
          <p className="text-center text-xs text-muted">{t('reports.empty')}</p>
        </Card>
      ) : (
        <>
          {days > 1 && (
            <Card title={t('reports.perDay')}>
              <div className="h-56" role="img" aria-label={`${t('reports.perDay')}: ${daily.map((d) => `${d.label} ${d.ok}/${d.failed}`).join(', ')}`}>
                <ResponsiveContainer>
                  <BarChart data={daily}>
                    <CartesianGrid stroke="var(--color-border)" vertical={false} />
                    <XAxis dataKey="label" stroke="var(--color-muted)" fontSize={11} tickLine={false} />
                    <YAxis allowDecimals={false} stroke="var(--color-muted)" fontSize={11} tickLine={false} width={30} />
                    <Tooltip cursor={{ fill: 'var(--color-raised)' }} contentStyle={{ background: 'var(--color-raised)', border: '1px solid var(--color-border)', borderRadius: 6, fontSize: 12 }} />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    <Bar dataKey="ok" name={t('reports.ok')} stackId="a" fill={color.ok} />
                    <Bar dataKey="failed" name={t('reports.failed')} stackId="a" fill={color.failed} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Card>
          )}

          <Card title={t('reports.byRequest')}>
            <div className="overflow-auto">
              <table className="w-full text-xs tabular-nums">
                <thead className="text-left text-muted">
                  <tr>
                    <th className="py-1 font-normal">{t('reports.request')}</th>
                    <th className="py-1 text-right font-normal">{t('reports.sent')}</th>
                    <th className="py-1 text-right font-normal">{t('reports.okRate')}</th>
                    <th className="py-1 text-right font-normal">{t('reports.avg')}</th>
                    <th className="py-1 text-right font-normal">p95</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {rows.map((r) => (
                    <tr key={r.request.id}>
                      <td className="py-1.5">
                        <span className="mr-2 text-[10px] font-bold text-muted">{r.request.protocol === 'rest' ? r.request.method.toUpperCase() : PROTOCOL_LABEL[r.request.protocol]}</span>
                        {r.request.name}
                      </td>
                      <td className="text-right">{r.total}</td>
                      <td className={`text-right ${r.okRate < 1 ? 'text-warn' : 'text-ok'}`}>{pct(r.okRate)}</td>
                      <td className="text-right">{ms(r.avgMs)}</td>
                      <td className="text-right">{ms(r.p95Ms)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      )}

      <Card title={t('reports.lastStress')} action={<button type="button" className="text-xs text-accent hover:underline" onClick={() => setView('stress')}>{t('home.stress')}</button>}>
        {stress ? (
          <p className="text-xs">
            <strong className={stress.passed ? 'text-ok' : 'text-err'}>{stress.passed ? t('stress.passed') : t('stress.failed')}</strong>
            <span className="ml-2 text-muted">
              {t('stress.summary', {
                n: stress.summary.totalRequests,
                s: stress.summary.elapsedSecs.toFixed(0),
                rps: stress.summary.rps.toFixed(1),
                p50: stress.summary.p50.toFixed(0),
                p95: stress.summary.p95.toFixed(0),
                p99: stress.summary.p99.toFixed(0),
              })}
            </span>
          </p>
        ) : (
          <p className="text-xs text-muted">{t('reports.noStress')}</p>
        )}
      </Card>
    </div>
  );
}
