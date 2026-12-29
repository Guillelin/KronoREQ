import { open, save as saveDialog } from '@tauri-apps/plugin-dialog';
import { useState } from 'react';
import { iterationPassed, parseCsv, resultRows, rowsFromJson, toCsv } from '../../../core/dataset';
import { isRequestResponse, PROTOCOL_LABEL } from '../../../core/factories';
import { allRequests, inheritedAuth } from '../../../core/tree';
import type { Flow, FlowStep, KronoError } from '../../../core/types';
import { api } from '../../../services/tauriApi';
import { useStored } from '../../../hooks/useStored';
import { useWorkspace } from '../../../hooks/useWorkspace';
import { t } from '../../../i18n';
import { explainError, topic } from '../../../services/education';
import { useCollectionStore } from '../../../store/useCollectionStore';
import { useFlowStore } from '../../../store/useFlowStore';
import { useUiStore } from '../../../store/useUiStore';
import { ExtractorEditor } from '../../assertions/ExtractorEditor';
import { DidacticTooltip } from '../../common/DidacticTooltip';
import { ErrorCard } from '../../common/ErrorCard';
import { InlineEdit } from '../../common/InlineEdit';
import { Mascot } from '../../common/Mascot';
import { Splitter } from '../../common/Splitter';
import { VariablesTable } from '../../response/ResponseViewer';

const LIST_WIDTH = 224;

/** Encadena requests de cualquier protocolo; las variables extraídas fluyen al paso siguiente. */
export function FlowRunner() {
  const { flows, activeId, add, select, remove } = useFlowStore();
  const flow = flows.find((f) => f.id === activeId);
  const [collapsed, setCollapsed] = useStored('layout.flowListCollapsed', false);
  const [width, setWidth] = useStored('layout.flowListWidth', LIST_WIDTH);

  return (
    <div className="flex h-full min-h-0">
      {collapsed ? (
        <div className="flex w-9 shrink-0 flex-col items-center border-r border-border bg-panel py-2">
          <button type="button" className="icon-btn" aria-label={t('flow.showList')} title={t('flow.showList')} onClick={() => setCollapsed(false)}>»</button>
        </div>
      ) : (
        <>
          <nav aria-label={t('flow.list')} className="flex shrink-0 flex-col gap-1 bg-panel p-2" style={{ width }}>
            <div className="flex gap-1">
              <button type="button" className="btn flex-1 text-xs" onClick={() => add(t('flow.newName'))}>{t('flow.add')}</button>
              <button type="button" className="icon-btn" aria-label={t('flow.hideList')} title={t('flow.hideList')} onClick={() => setCollapsed(true)}>«</button>
            </div>
            {flows.map((f) => (
              <div key={f.id} className={`group flex items-center rounded px-2 py-1 text-xs ${f.id === activeId ? 'bg-raised text-fg' : 'text-muted hover:bg-raised'}`}>
                <button type="button" className="flex-1 truncate text-left" onClick={() => select(f.id)}>{f.name}</button>
                <button type="button" aria-label={t('common.remove', { name: f.name })} className="opacity-0 hover:text-err focus:opacity-100 group-hover:opacity-100" onClick={() => remove(f.id)}>×</button>
              </div>
            ))}
          </nav>
          <Splitter label={t('flow.resize')} axis="x" target="previous" initial={LIST_WIDTH} min={160} onSize={setWidth} />
        </>
      )}
      <div className="min-w-0 flex-1 overflow-auto p-4">
        {flow ? (
          <FlowEditor flow={flow} />
        ) : (
          <div className="flex items-center gap-3">
            <Mascot size={52} />
            <p className="text-muted">{t('flow.empty')}</p>
            <button type="button" className="btn shrink-0 text-xs" onClick={() => useUiStore.getState().setHelpOpen(true, 'flow')}>📘 {t('tutorial.open')}</button>
          </div>
        )}
      </div>
    </div>
  );
}

function FlowEditor({ flow }: { flow: Flow }) {
  const { save, addStep, run, rerunFailed, running, results, iterations, error } = useFlowStore();
  const notify = useUiStore((s) => s.notify);
  const { exportItems } = useWorkspace();
  const collections = useCollectionStore((s) => s.collections);
  const [expanded, setExpanded] = useState<string | null>(null);

  const setSteps = (steps: FlowStep[]) => save({ ...flow, steps });
  const move = (i: number, delta: number) => {
    const steps = [...flow.steps];
    [steps[i], steps[i + delta]] = [steps[i + delta], steps[i]];
    setSteps(steps);
  };
  const resync = (step: FlowStep) => {
    const fresh = collections.flatMap(allRequests).find((r) => r.id === step.request.id);
    if (fresh) setSteps(flow.steps.map((s) => (s.id === step.id ? { ...s, request: structuredClone(fresh), inheritedAuth: inheritedAuth(collections, fresh.id) } : s)));
  };
  const lastResult = [...flow.steps].reverse().map((s) => results[s.id]).find(Boolean);
  const rows = flow.data?.rows.length ?? 0;
  const failed = iterations.filter((it) => !iterationPassed(it, flow.steps.length)).length;

  const loadData = async () => {
    const path = await open({ multiple: false, filters: [{ name: 'CSV / JSON', extensions: ['csv', 'json'] }] });
    if (!path) return;
    try {
      const data = path.toLowerCase().endsWith('.json') ? rowsFromJson(await api.readDataFile(path)) : parseCsv(await api.readTextFile(path));
      save({ ...flow, data: { name: path.split(/[\\/]/).pop() ?? path, rows: data } });
      notify(t('flow.dataLoaded', { n: data.length }));
    } catch (e) {
      notify(e instanceof Error ? e.message : explainError(e as KronoError).message, 'err');
    }
  };

  const exportResults = async () => {
    const path = await saveDialog({ defaultPath: `${flow.name}-resultados.csv`, filters: [{ name: 'CSV', extensions: ['csv'] }, { name: 'JSON', extensions: ['json'] }] });
    if (!path) return;
    const table = resultRows(iterations, Object.fromEntries(flow.steps.map((s) => [s.id, s.request.name])));
    try {
      await api.writeTextFile(path, path.toLowerCase().endsWith('.json') ? JSON.stringify({ flow: flow.name, at: new Date().toISOString(), results: table }, null, 2) : toCsv(table));
      notify(t('stress.k6Saved', { path }));
    } catch (e) {
      notify(explainError(e as KronoError).message, 'err');
    }
  };

  return (
    <div className="flex w-full flex-col gap-4">
      <header className="flex items-center gap-3">
        <h2 className="text-base font-semibold"><InlineEdit value={flow.name} onSave={(name) => save({ ...flow, name })} /></h2>
        <label className="flex items-center gap-1 text-xs text-muted">
          <input type="checkbox" checked={flow.stopOnFailure} onChange={(e) => save({ ...flow, stopOnFailure: e.target.checked })} />
          {t('flow.stopOnFailure')}
        </label>
        <button type="button" className="btn ml-auto text-xs" onClick={() => useUiStore.getState().setHelpOpen(true, 'flow')}>📘 {t('tutorial.open')}</button>
        <button type="button" className="btn text-xs" onClick={() => void exportItems(flow.name, { flow: [flow] })}>{t('flow.export')}</button>
        <button type="button" className="btn btn-primary" disabled={running || !flow.steps.length} onClick={() => run(flow)}>
          {running ? t('flow.running') : rows > 1 ? t('flow.runRows', { n: rows }) : t('flow.run')}
        </button>
      </header>
      <div className="flex flex-wrap items-center gap-4 text-xs">
        <label className="flex items-center gap-2" title={t('flow.delayHelp')}>
          <span className="text-muted">{t('flow.delay')}</span>
          <input type="number" min={0} step={100} className="input w-24" value={flow.delayMs ?? 0} onChange={(e) => save({ ...flow, delayMs: Math.max(0, Number(e.target.value) || 0) })} />
        </label>
        <span className="flex items-center gap-2" title={t('flow.dataHelp')}>
          <span className="text-muted">{t('flow.data')}</span>
          {flow.data ? (
            <>
              <span className="font-mono">{flow.data.name}</span>
              <span className="text-muted">({t('flow.rows', { n: flow.data.rows.length })}: {Object.keys(flow.data.rows[0] ?? {}).map((k) => `{{${k}}}`).join(' ')})</span>
              <button type="button" className="text-muted hover:text-err" aria-label={t('flow.removeData')} onClick={() => save({ ...flow, data: null })}>×</button>
            </>
          ) : (
            <button type="button" className="btn text-xs" onClick={loadData}>{t('flow.loadData')}</button>
          )}
        </span>
      </div>
      {error && <ErrorCard error={error} />}

      <ol className="flex flex-col gap-2" aria-label={t('flow.steps')}>
        {flow.steps.map((step, i) => {
          const result = results[step.id];
          const r = step.request;
          return (
            <li key={step.id} className="rounded-md border border-border bg-panel">
              <div className="flex items-center gap-2 p-2 text-xs">
                <span className="w-5 text-center text-muted">{i + 1}</span>
                <span className="rounded bg-raised px-1.5 py-0.5 text-[10px] font-semibold text-muted">{PROTOCOL_LABEL[r.protocol]}</span>
                <span className="font-medium">{r.name}</span>
                <span className="truncate font-mono text-muted">{r.url}</span>
                {r.extractors.length > 0 && <span className="font-mono text-accent">→ {r.extractors.map((e) => `{{${e.variable}}}`).join(' ')}</span>}
                <span className="ml-auto flex items-center gap-1">
                  {result && (
                    <span role="status" className={result.passed ? 'text-ok' : 'text-err'}>
                      {result.passed ? '✓' : '✗'} {result.response ? `${result.response.status} · ${result.response.timings.totalMs.toFixed(0)} ms` : t('flow.error')}
                    </span>
                  )}
                  <button type="button" className="px-1 text-muted hover:text-fg disabled:opacity-30" aria-label={t('flow.up')} disabled={i === 0} onClick={() => move(i, -1)}>↑</button>
                  <button type="button" className="px-1 text-muted hover:text-fg disabled:opacity-30" aria-label={t('flow.down')} disabled={i === flow.steps.length - 1} onClick={() => move(i, 1)}>↓</button>
                  <button type="button" className="px-1 text-muted hover:text-fg" aria-expanded={expanded === step.id} onClick={() => setExpanded(expanded === step.id ? null : step.id)}>{t('flow.details')}</button>
                  <button type="button" className="px-1 text-muted hover:text-err" aria-label={t('flow.removeStep')} onClick={() => setSteps(flow.steps.filter((s) => s.id !== step.id))}>×</button>
                </span>
              </div>
              {result?.error && expanded !== step.id && <p className="px-9 pb-2 text-xs text-err">{explainError(result.error).message}</p>}
              {expanded === step.id && (
                <div className="flex flex-col gap-3 border-t border-border p-3">
                  <ExtractorEditor extractors={r.extractors} onChange={(extractors) => setSteps(flow.steps.map((s) => (s.id === step.id ? { ...s, request: { ...r, extractors } } : s)))} />
                  <button type="button" className="btn self-start text-xs" onClick={() => resync(step)}>{t('flow.resync')}</button>
                  {result?.error && <ErrorCard error={result.error} />}
                  {result?.response && <pre className="max-h-48 overflow-auto rounded bg-bg p-2 font-mono text-xs">{result.response.body.slice(0, 4000)}</pre>}
                </div>
              )}
            </li>
          );
        })}
      </ol>

      <label className="flex items-center gap-2 text-xs">
        <span className="label">{t('flow.addStep')}</span>
        <select
          className="input flex-1"
          value=""
          onChange={(e) => {
            const request = collections.flatMap(allRequests).find((r) => r.id === e.target.value);
            if (request) addStep(flow, request);
          }}
        >
          <option value="" disabled>{t('flow.choose')}</option>
          {collections.map((c) => (
            <optgroup key={c.id} label={c.name}>
              {allRequests(c).filter(isRequestResponse).map((r) => (
                <option key={r.id} value={r.id}>{PROTOCOL_LABEL[r.protocol]} · {r.name}</option>
              ))}
            </optgroup>
          ))}
        </select>
        <DidacticTooltip lesson={topic('variables')} />
      </label>

      {iterations.length > 0 && (
        <section aria-label={t('flow.iterations')} className="flex flex-col gap-2">
          <div className="flex items-center gap-2">
            <h3 className="label">{t('flow.iterations')}</h3>
            <span className={`text-xs ${failed ? 'text-err' : 'text-ok'}`}>{t('flow.iterationsSummary', { ok: iterations.length - failed, n: iterations.length })}</span>
            {failed > 0 && <button type="button" className="btn ml-auto text-xs" disabled={running} onClick={() => rerunFailed(flow)}>{t('flow.rerunFailed')}</button>}
            <button type="button" className={`btn text-xs ${failed ? '' : 'ml-auto'}`} disabled={running} onClick={exportResults}>{t('flow.exportResults')}</button>
          </div>
          {iterations.length > 1 && (
            <ul className="flex max-h-48 flex-col gap-0.5 overflow-auto rounded-md border border-border bg-panel p-2 font-mono text-xs">
              {iterations.map((it, i) => {
                const ok = iterationPassed(it, flow.steps.length);
                const bad = it.results.find((r) => !r.passed);
                return (
                  <li key={i} className={ok ? 'text-ok' : 'text-err'}>
                    {ok ? '✓' : '✗'} #{i + 1} {Object.values(it.row).slice(0, 3).join(' · ')}
                    {bad && <span className="text-muted"> — {flow.steps[bad.index]?.request.name}: {bad.response ? bad.response.status : t('flow.error')}</span>}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}

      {lastResult && (
        <section aria-label={t('flow.finalVars')}>
          <h3 className="label mb-1">{t('flow.finalVars')}</h3>
          <VariablesTable vars={lastResult.variables} />
        </section>
      )}
    </div>
  );
}
