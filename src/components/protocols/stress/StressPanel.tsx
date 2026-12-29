import { useEffect, useState, type ReactNode } from 'react';
import { isRequestResponse, PROTOCOL_LABEL } from '../../../core/factories';
import { allRequests } from '../../../core/tree';
import type { Stage, Threshold } from '../../../core/types';
import { useStored } from '../../../hooks/useStored';
import { useStressRunner, type ExportTarget } from '../../../hooks/useStressRunner';
import { t } from '../../../i18n';
import { explainError, profile, PROFILE_IDS, topic, type Lesson } from '../../../services/education';
import { api } from '../../../services/tauriApi';
import { useCollectionStore } from '../../../store/useCollectionStore';
import { STRESS_DOC_ID, useStressStore } from '../../../store/useStressStore';
import { useWorkspace } from '../../../hooks/useWorkspace';
import { useUiStore } from '../../../store/useUiStore';
import { DidacticTooltip } from '../../common/DidacticTooltip';
import { ErrorCard } from '../../common/ErrorCard';
import { LiveCharts, StagePreview } from './StressCharts';

// La tasa de error viaja como fracción (0..1) y se edita en %.
const toUi = (th: Threshold) => (th.metric === 'errorRate' ? +(th.max * 100).toFixed(4) : th.max);
const fromUi = (th: Threshold, v: number) => (th.metric === 'errorRate' ? v / 100 : v);
const GOAL_TEXT = { latency: 'stress.goalLatency', avgMs: 'stress.goalAvg', errorRate: 'stress.goalErrors' } as const;
const goalText = (th: Threshold) => t(GOAL_TEXT[th.metric], { percent: th.percent, max: toUi(th) });
const actualText = (th: Threshold, actual: number) => (th.metric === 'errorRate' ? `${(actual * 100).toFixed(2)} %` : `${actual.toFixed(0)} ms`);

/** Arma una frase traducida con campos editables en el lugar de {percent} y {max}. */
function Sentence({ template, slots }: { template: string; slots: Record<string, ReactNode> }) {
  return (
    <span className="flex flex-wrap items-center gap-1">
      {template.split(/\{(\w+)\}/).map((part, i) => (i % 2 ? <span key={i}>{slots[part]}</span> : part && <span key={i}>{part}</span>))}
    </span>
  );
}

export function StressPanel() {
  const { form, update, series, report, running, error } = useStressStore();
  const collections = useCollectionStore((s) => s.collections);
  const { start, stop, exportTo } = useStressRunner();
  const [stages, setStages] = useState<Stage[]>([]);
  const [configOpen, setConfigOpen] = useStored('layout.stressConfigOpen', true);

  useEffect(() => {
    api.previewStages(form.profile, form.vus, form.durationSecs, form.rampUpSecs).then(setStages).catch(() => setStages([]));
  }, [form.profile, form.vus, form.durationSecs, form.rampUpSecs]);

  const last = series[series.length - 1];
  const options = collections.map((c) => (
    <optgroup key={c.id} label={c.name}>
      {allRequests(c).filter(isRequestResponse).map((r) => (
        <option key={r.id} value={r.id}>{PROTOCOL_LABEL[r.protocol]} · {r.name}</option>
      ))}
    </optgroup>
  ));
  const number = (key: 'vus' | 'durationSecs' | 'rampUpSecs', label: string, lesson?: Lesson) => (
    <label className="flex flex-col gap-1">
      <span className="label flex items-center gap-1">{label} {lesson && <DidacticTooltip lesson={lesson} />}</span>
      <input className="input w-28" type="number" min={1} value={form[key]} onChange={(e) => update({ [key]: Math.max(1, Number(e.target.value)) })} />
    </label>
  );

  const { exportItems } = useWorkspace();
  // Lleva las colecciones de sus requests para que funcione sola en otro equipo.
  const exportJson = () =>
    exportItems(t('stress.title'), {
      stress: [{ id: STRESS_DOC_ID, ...form }],
      collection: collections.filter((c) => allRequests(c).some((r) => r.id === form.requestId || r.id === form.setupId)),
    });
  const target = form.requestId ? collections.flatMap(allRequests).find((r) => r.id === form.requestId) : undefined;

  return (
    <div className="flex h-full min-h-0 flex-col overflow-auto">
      <header className="sticky top-0 z-10 flex flex-wrap items-center gap-3 border-b border-border bg-panel px-4 py-3">
        <div className="min-w-0">
          <h1 className="font-semibold">{t('stress.title')}</h1>
          <p className="truncate text-xs text-muted">
            {target ? `${target.name} · ${profile(form.profile).title} · ${form.vus} VUs · ${form.durationSecs} s` : t('stress.choose')}
          </p>
        </div>
        <div className="ml-auto flex items-center gap-2">
          <button type="button" className="btn text-xs" onClick={() => useUiStore.getState().setHelpOpen(true, 'stress')}>📘 {t('tutorial.open')}</button>
          <select className="input text-xs" aria-label={t('stress.export')} disabled={!form.requestId} value="" onChange={(e) => void (e.target.value === 'json' ? exportJson() : exportTo(e.target.value as ExportTarget))}>
            <option value="" disabled>{t('stress.export')}</option>
            <option value="json">{t('stress.exportJson')}</option>
            <option value="k6">{t('stress.exportK6')}</option>
            <option value="github">GitHub Actions (.yml)</option>
            <option value="azure">Azure DevOps (.yml)</option>
          </select>
          {running ? (
            <button type="button" className="btn border-err text-err" onClick={() => void stop()}>{t('stress.stop')}</button>
          ) : (
            <button type="button" className="btn btn-primary" disabled={!form.requestId} onClick={() => void start()}>{t('stress.start')}</button>
          )}
        </div>
      </header>

      <div className="flex flex-col gap-4 p-4">
        {error && <ErrorCard error={error} />}

        {(running || series.length > 0) && (
          <section aria-label={t('stress.live')} aria-live="polite" className="flex flex-col gap-3">
            <dl className="grid grid-cols-5 gap-2">
              {[
                [t('stress.activeVus'), last?.activeVus ?? 0],
                [t('stress.rps'), last?.rps.toFixed(1) ?? '0'],
                ['p95', `${last?.p95.toFixed(0) ?? 0} ms`],
                [t('stress.requests'), last?.totalRequests ?? 0],
                [t('stress.errors'), `${((last?.errorRate ?? 0) * 100).toFixed(2)} %`],
              ].map(([label, value]) => (
                <div key={label} className="rounded-md border border-border bg-panel p-3">
                  <dt className="label">{label}</dt>
                  <dd className="mt-1 text-xl font-semibold tabular-nums">{value}</dd>
                </div>
              ))}
            </dl>
            <LiveCharts series={series} />
          </section>
        )}

        {report && (
          <section aria-label={t('stress.result')} className={`rounded-md border p-4 ${report.passed ? 'border-ok/50' : 'border-err/50'}`}>
            <h3 className={`mb-2 font-semibold ${report.passed ? 'text-ok' : 'text-err'}`}>{report.passed ? t('stress.passed') : t('stress.failed')}</h3>
            <p className="mb-2 text-xs text-muted">
              {t('stress.summary', {
                n: report.summary.totalRequests,
                s: report.summary.elapsedSecs.toFixed(0),
                rps: report.summary.rps.toFixed(1),
                p50: report.summary.p50.toFixed(0),
                p95: report.summary.p95.toFixed(0),
                p99: report.summary.p99.toFixed(0),
              })}
              {report.setupVariables.length > 0 && t('stress.setupGave', { vars: report.setupVariables.map((v) => `{{${v}}}`).join(', ') })}
            </p>
            {report.abortedBy && (
              <p role="alert" className="mb-2 rounded border border-err/40 bg-err/10 p-2 text-xs text-err">
                {t('stress.aborted', { s: report.summary.elapsedSecs.toFixed(0), goal: goalText(report.abortedBy.threshold), actual: actualText(report.abortedBy.threshold, report.abortedBy.actual) })}
              </p>
            )}
            {report.stoppedByError && (
              <p role="alert" className="mb-2 rounded border border-err/40 bg-err/10 p-2 text-xs text-err">
                {t('stress.crashed', { s: report.summary.elapsedSecs.toFixed(0), reason: explainError(report.stoppedByError).message })}
              </p>
            )}
            <ul className="text-xs">
              {report.thresholds.map((th, i) => (
                <li key={i} className={th.passed ? 'text-ok' : 'text-err'}>
                  {th.passed ? '✓' : '✗'} {goalText(th.threshold)} ({t('stress.real')}: {actualText(th.threshold, th.actual)})
                </li>
              ))}
            </ul>
          </section>
        )}

        <section aria-label={t('stress.config')} className="flex flex-col gap-3">
          <button type="button" className="label flex items-center gap-1 self-start hover:text-fg" aria-expanded={configOpen} aria-controls="stress-config" onClick={() => setConfigOpen(!configOpen)}>
            {configOpen ? '▾' : '▸'} {t('stress.config')}
          </button>
          {configOpen && (
            <div id="stress-config" className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[1fr_380px]">
              <div className="flex flex-col gap-4">
                <Step n={1} title={t('stress.step1')}>
                  <div className="grid grid-cols-2 gap-3">
                    <label className="flex flex-col gap-1">
                      <span className="label">{t('stress.target')}</span>
                      <select className="input" value={form.requestId} onChange={(e) => update({ requestId: e.target.value })}>
                        <option value="">{t('stress.choose')}</option>
                        {options}
                      </select>
                    </label>
                    <label className="flex flex-col gap-1">
                      <span className="label flex items-center gap-1">{t('stress.setup')} <DidacticTooltip lesson={topic('setup')} /></span>
                      <select className="input" value={form.setupId} onChange={(e) => update({ setupId: e.target.value })}>
                        <option value="">{t('stress.noSetup')}</option>
                        {options}
                      </select>
                    </label>
                  </div>
                </Step>
                <Step n={2} title={t('stress.step2')}>
                  <div role="radiogroup" aria-label={t('stress.profile')} className="grid grid-cols-2 gap-2 lg:grid-cols-4">
                    {PROFILE_IDS.map((p) => (
                      <button
                        key={p}
                        type="button"
                        role="radio"
                        aria-checked={form.profile === p}
                        onClick={() => update({ profile: p })}
                        className={`rounded-md border p-2 text-left text-xs ${form.profile === p ? 'border-accent bg-accent/10' : 'border-border hover:border-muted'}`}
                      >
                        <strong className="block">{profile(p).title}</strong>
                        <span className="text-muted">{profile(p).text}</span>
                      </button>
                    ))}
                  </div>

                  <div className="flex flex-wrap items-end gap-4">
                    {number('vus', t('stress.vusMax'), topic('vus'))}
                    {number('durationSecs', t('stress.duration'))}
                    {number('rampUpSecs', t('stress.rampUp'), topic('rampUp'))}
                  </div>
                </Step>
                <Step n={3} title={t('stress.step3')}>
                  {(['goals', 'failures'] as const).map((group) => {
                    const metrics: Threshold['metric'][] = group === 'goals' ? ['latency', 'avgMs'] : ['errorRate'];
                    return (
                      <div key={group} className={`flex flex-col gap-2 ${group === 'failures' ? 'border-t border-border pt-3' : ''}`}>
                        <span className="label flex items-center gap-1">
                          {t(`stress.${group}`)} <DidacticTooltip lesson={topic(group === 'goals' ? 'percentiles' : 'thresholds')} />
                        </span>
                        <p className="text-xs text-muted">{t(group === 'goals' ? 'stress.goalsHelp' : 'stress.failuresHelp')}</p>
                        {form.thresholds.map((th, i) => {
                          if (!metrics.includes(th.metric)) return null;
                          const replace = (patch: Partial<Threshold>) => update({ thresholds: form.thresholds.map((x, j) => (j === i ? { ...x, ...patch } : x)) });
                          const field = (key: 'percent' | 'max', label: string, max?: number) => (
                            <input
                              className="input w-20"
                              type="number"
                              min={0}
                              max={max}
                              step="any"
                              aria-label={label}
                              value={key === 'percent' ? th.percent : toUi(th)}
                              onChange={(e) => replace(key === 'percent' ? { percent: Math.min(100, Math.max(1, Number(e.target.value))) } : { max: fromUi(th, Number(e.target.value)) })}
                            />
                          );
                          return (
                            <div key={i} className="flex items-center gap-2 text-xs">
                              <Sentence
                                template={t(GOAL_TEXT[th.metric])}
                                slots={{ percent: field('percent', t('stress.percentLabel'), 100), max: field('max', th.metric === 'errorRate' ? t('stress.maxPercentLabel') : t('stress.maxMsLabel'), th.metric === 'errorRate' ? 100 : undefined) }}
                              />
                              <button type="button" className="text-muted hover:text-err" aria-label={t('stress.removeThreshold')} onClick={() => update({ thresholds: form.thresholds.filter((_, j) => j !== i) })}>×</button>
                            </div>
                          );
                        })}
                        <div className="flex gap-2">
                          {group === 'goals' ? (
                            <>
                              <button type="button" className="btn text-xs" onClick={() => update({ thresholds: [...form.thresholds, { metric: 'latency', percent: 99, max: 1000 }] })}>{t('stress.addLatency')}</button>
                              <button type="button" className="btn text-xs" onClick={() => update({ thresholds: [...form.thresholds, { metric: 'avgMs', percent: 95, max: 300 }] })}>{t('stress.addAvg')}</button>
                            </>
                          ) : (
                            !form.thresholds.some((th) => th.metric === 'errorRate') && (
                              <button type="button" className="btn text-xs" onClick={() => update({ thresholds: [...form.thresholds, { metric: 'errorRate', percent: 95, max: 0.01 }] })}>{t('stress.addErrors')}</button>
                            )
                          )}
                        </div>
                      </div>
                    );
                  })}

                  <label className="flex items-start gap-2 rounded-md border border-border bg-raised p-3 text-xs">
                    <input type="checkbox" className="mt-0.5" checked={form.abortOnFail} onChange={(e) => update({ abortOnFail: e.target.checked })} />
                    <span>
                      <strong className="text-fg">{t('stress.autoAbort')}</strong>
                      <span className="block text-muted">{t('stress.autoAbortHelp', { s: 5, n: 20 })}</span>
                    </span>
                  </label>
                  <label className="flex items-start gap-2 rounded-md border border-border bg-raised p-3 text-xs">
                    <input type="checkbox" className="mt-0.5" checked={form.continueOnError} onChange={(e) => update({ continueOnError: e.target.checked })} />
                    <span>
                      <strong className="text-fg">{t('stress.continueOnError')}</strong>
                      <span className="block text-muted">{form.continueOnError ? t('stress.continueOnHelp') : t('stress.continueOffHelp')}</span>
                    </span>
                  </label>
                  <label className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="text-muted">{t('stress.timeout')}</span>
                    <input type="number" min={0} step={500} className="input w-28" value={form.requestTimeoutMs} onChange={(e) => update({ requestTimeoutMs: Math.max(0, Number(e.target.value) || 0) })} />
                    <span className="text-muted">{t('stress.timeoutHelp')}</span>
                  </label>
                </Step>
              </div>
              <div className="xl:sticky xl:top-20">
                <StagePreview stages={stages} />
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

/** Bloque numerado de la configuración. */
function Step({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="flex flex-col gap-3 rounded-lg border border-border bg-panel p-4">
      <h2 className="flex items-center gap-2 font-semibold">
        <span aria-hidden className="flex h-5 w-5 items-center justify-center rounded-full bg-accent text-[11px] text-accent-fg">{n}</span>
        {title}
      </h2>
      {children}
    </section>
  );
}
