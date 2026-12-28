import { save } from '@tauri-apps/plugin-dialog';
import { useMemo } from 'react';
import { buildAgentContext } from '../../core/agentContext';
import { allRequests } from '../../core/tree';
import type { KronoError } from '../../core/types';
import { t } from '../../i18n';
import { explainError } from '../../services/education';
import { api } from '../../services/tauriApi';
import { useCollectionStore } from '../../store/useCollectionStore';
import { useEnvStore } from '../../store/useEnvStore';
import { useFlowStore } from '../../store/useFlowStore';
import { useUiStore } from '../../store/useUiStore';
import { CodeEditor } from '../editor/CodeEditor';
import { Card } from './Hub';

/** Describe las APIs del workspace en Markdown para pasárselas a un agente de IA, sin secretos. */
export function AgentContext() {
  const collections = useCollectionStore((s) => s.collections);
  const environments = useEnvStore((s) => s.environments);
  const flows = useFlowStore((s) => s.flows);
  const notify = useUiStore((s) => s.notify);
  const text = useMemo(() => buildAgentContext(collections, environments, flows), [collections, environments, flows]);
  const requests = collections.reduce((n, c) => n + allRequests(c).length, 0);

  const copy = async () => {
    await navigator.clipboard.writeText(text);
    notify(t('agent.copied'));
  };
  const saveFile = async () => {
    const path = await save({ defaultPath: 'kronoreq-context.md', filters: [{ name: 'Markdown', extensions: ['md'] }] });
    if (!path) return;
    try {
      await api.writeTextFile(path, text);
      notify(t('stress.k6Saved', { path }));
    } catch (e) {
      notify(explainError(e as KronoError).message, 'err');
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-end gap-3">
        <div className="max-w-2xl">
          <h1 className="text-lg font-semibold">{t('hub.agent')}</h1>
          <p className="text-xs text-muted">{t('agent.subtitle')}</p>
        </div>
        <div className="ml-auto flex gap-2">
          <button type="button" className="btn text-xs" disabled={!requests} onClick={() => void copy()}>{t('agent.copy')}</button>
          <button type="button" className="btn btn-primary text-xs" disabled={!requests} onClick={() => void saveFile()}>{t('agent.save')}</button>
        </div>
      </header>

      <ol className="grid grid-cols-1 gap-3 text-xs md:grid-cols-3">
        {(['step1', 'step2', 'step3'] as const).map((s, i) => (
          <li key={s} className="rounded-lg border border-border bg-panel p-3">
            <span className="mr-2 font-bold text-accent">{i + 1}</span>
            {t(`agent.${s}`)}
          </li>
        ))}
      </ol>

      <Card title={t('agent.preview')} action={<span className="text-xs text-muted">{t('agent.counts', { r: requests, e: environments.length, f: flows.length })}</span>}>
        {requests ? <CodeEditor ariaLabel={t('agent.preview')} language="plaintext" value={text} readOnly height="420px" /> : <p className="text-xs text-muted">{t('agent.empty')}</p>}
        <p className="mt-2 text-xs text-muted">🔒 {t('agent.privacy')}</p>
      </Card>
    </div>
  );
}
