import { save } from '@tauri-apps/plugin-dialog';
import { findRequest, inheritedAuth } from '../core/tree';
import type { KronoError, StressConfig } from '../core/types';
import { t } from '../i18n';
import { explainError } from '../services/education';
import { api } from '../services/tauriApi';
import { useCollectionStore } from '../store/useCollectionStore';
import { useEnvStore } from '../store/useEnvStore';
import { useStressStore } from '../store/useStressStore';
import { useUiStore } from '../store/useUiStore';

export type ExportTarget = 'k6' | 'github' | 'azure';
const EXPORTS: Record<ExportTarget, [string, string, string]> = {
  k6: ['kronoreq-load-test.js', 'k6', 'js'],
  github: ['kronoreq-load-test.yml', 'GitHub Actions', 'yml'],
  azure: ['azure-pipelines.yml', 'Azure DevOps', 'yml'],
};

/** Traduce el formulario de estrés a StressConfig y orquesta inicio, métricas en vivo y exportación k6. */
export function useStressRunner() {
  const buildConfig = (): StressConfig | null => {
    const { form } = useStressStore.getState();
    const { collections } = useCollectionStore.getState();
    const target = findRequest(collections, form.requestId);
    if (!target) return null;
    return {
      request: target.request,
      inheritedAuth: inheritedAuth(collections, form.requestId),
      setup: form.setupId ? (findRequest(collections, form.setupId)?.request ?? null) : null,
      profile: form.profile,
      vus: form.vus,
      durationSecs: form.durationSecs,
      rampUpSecs: form.rampUpSecs,
      thresholds: form.thresholds,
      abortOnFail: form.abortOnFail,
      continueOnError: form.continueOnError,
      requestTimeoutMs: form.requestTimeoutMs,
      variables: useEnvStore.getState().variables(),
    };
  };

  const start = async () => {
    const config = buildConfig();
    if (!config) return;
    const store = useStressStore.getState();
    store.start();
    const unlisten = await api.onStressMetrics(store.push);
    try {
      store.finish(await api.startStress(config));
    } catch (e) {
      store.finish(null, e as KronoError);
    } finally {
      unlisten();
    }
  };

  const exportTo = async (target: ExportTarget) => {
    const config = buildConfig();
    if (!config) return;
    const [defaultPath, name, ext] = EXPORTS[target];
    const path = await save({ defaultPath, filters: [{ name, extensions: [ext] }] });
    if (!path) return;
    try {
      await api.writeTextFile(path, await (target === 'k6' ? api.exportK6(config) : api.exportCi(config, target)));
      useUiStore.getState().notify(t('stress.k6Saved', { path }));
    } catch (e) {
      useUiStore.getState().notify(explainError(e as KronoError).message, 'err');
    }
  };

  return { start, stop: api.stopStress, exportTo };
}
