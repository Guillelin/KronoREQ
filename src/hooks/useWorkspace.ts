import { open, save } from '@tauri-apps/plugin-dialog';
import type { KronoError } from '../core/types';
import { t } from '../i18n';
import { explainError } from '../services/education';
import { api } from '../services/tauriApi';
import { useCollectionStore } from '../store/useCollectionStore';
import { useEnvStore } from '../store/useEnvStore';
import { useFlowStore } from '../store/useFlowStore';
import { useRequestStore } from '../store/useRequestStore';
import { useStressStore } from '../store/useStressStore';
import { useUiStore } from '../store/useUiStore';

const filters = () => [{ name: t('workspace.filter'), extensions: ['json', 'yaml', 'yml'] }];

export async function loadWorkspace() {
  await Promise.all([
    useCollectionStore.getState().load(),
    useEnvStore.getState().load(),
    useFlowStore.getState().load(),
    useRequestStore.getState().loadHistory(),
    useStressStore.getState().load(),
  ]);
}

/** Exportar/importar colecciones, flujos y entornos a JSON o YAML. */
export function useWorkspace() {
  const notify = useUiStore((s) => s.notify);

  const exportWorkspace = async () => {
    const path = await save({ defaultPath: 'kronoreq-workspace.json', filters: filters() });
    if (!path) return;
    try {
      await api.exportWorkspace(path);
      notify(t('workspace.exported', { path }));
    } catch (e) {
      notify(explainError(e as KronoError).message, 'err');
    }
  };

  const importWorkspace = async () => {
    const path = await open({ multiple: false, filters: filters() });
    if (!path) return;
    try {
      const count = await api.importWorkspace(path);
      await loadWorkspace();
      notify(t('workspace.imported', { n: count }));
    } catch (e) {
      notify(explainError(e as KronoError).message, 'err');
    }
  };

  /** Exporta solo algunos documentos (una colección, un flujo, la prueba de estrés) en el mismo formato que el workspace. */
  const exportItems = async (defaultName: string, docs: Partial<Record<'collection' | 'flow' | 'environment' | 'stress', unknown[]>>) => {
    const path = await save({ defaultPath: `${defaultName.replace(/[\\/:*?"<>|]+/g, '-')}.json`, filters: [{ name: t('workspace.filter'), extensions: ['json'] }] });
    if (!path) return;
    try {
      await api.writeTextFile(path, JSON.stringify({ app: 'KronoREQ', ...docs }, null, 2));
      notify(t('workspace.itemExported', { path }));
    } catch (e) {
      notify(explainError(e as KronoError).message, 'err');
    }
  };

  return { exportWorkspace, importWorkspace, exportItems };
}
