import { create } from 'zustand';
import { newId } from '../core/factories';
import { findRequest, inheritedAuth } from '../core/tree';
import { runScript, type ScriptOutput, type ScriptTest } from '../core/scripting';
import type { ApiRequest, ApiResponse, HistoryEntry, KronoError } from '../core/types';
import { api } from '../services/tauriApi';
import { useCollectionStore } from './useCollectionStore';
import { useEnvStore } from './useEnvStore';

/** Lo que dejaron los scripts del último envío: tests, consola y errores de cada fase. */
export interface ScriptRun {
  tests: ScriptTest[];
  logs: string[];
  errors: string[];
}

const bodyText = (r: ApiRequest) => (r.body.type === 'json' || r.body.type === 'xml' || r.body.type === 'raw' ? r.body.content : '');

interface RequestState {
  scripts: Record<string, ScriptRun | undefined>;
  openIds: string[];
  activeId: string | null;
  responses: Record<string, ApiResponse | undefined>;
  errors: Record<string, KronoError | undefined>;
  loading: Record<string, boolean>;
  history: HistoryEntry[];
  open: (id: string) => void;
  close: (id: string) => void;
  send: (id?: string) => Promise<void>;
  loadHistory: () => Promise<void>;
}

export const useRequestStore = create<RequestState>((set, get) => ({
  openIds: [],
  activeId: null,
  responses: {},
  scripts: {},
  errors: {},
  loading: {},
  history: [],

  open: (id) => set((s) => ({ activeId: id, openIds: s.openIds.includes(id) ? s.openIds : [...s.openIds, id] })),

  close: (id) =>
    set((s) => {
      const openIds = s.openIds.filter((o) => o !== id);
      return { openIds, activeId: s.activeId === id ? (openIds[openIds.length - 1] ?? null) : s.activeId };
    }),

  /** Envía la request (por defecto la activa) con su auth heredada y las variables vigentes. */
  send: async (id = get().activeId ?? undefined) => {
    if (!id || get().loading[id]) return;
    const { collections } = useCollectionStore.getState();
    const found = findRequest(collections, id);
    if (!found) return;
    const env = useEnvStore.getState();

    set((s) => ({ loading: { ...s.loading, [id]: true }, errors: { ...s.errors, [id]: undefined } }));
    let response: ApiResponse | undefined;
    let request = found.request;
    let vars = env.variables();
    const run: ScriptRun = { tests: [], logs: [], errors: [] };
    const collect = (out: ScriptOutput) => {
      run.tests.push(...out.tests);
      run.logs.push(...out.logs);
      if (out.error) run.errors.push(out.error);
      // Lo que el script guarda queda disponible para las próximas requests de la sesión.
      vars = { ...vars, ...out.setVariables };
      out.unsetVariables.forEach((k) => delete vars[k]);
      env.mergeRuntime(out.setVariables);
    };
    const scriptRequest = () => ({ url: request.url, method: request.method, headers: request.headers, body: bodyText(request) });
    try {
      if (request.scripts?.pre.trim()) {
        const out = await runScript(request.scripts.pre, { phase: 'pre', requestName: request.name, request: scriptRequest(), variables: vars });
        collect(out);
        const text = bodyText(request) !== out.request.body && request.body.type !== 'none' && request.body.type !== 'form' && request.body.type !== 'file';
        request = { ...request, url: out.request.url, method: out.request.method, headers: out.request.headers, ...(text && { body: { ...request.body, content: out.request.body } as ApiRequest['body'] }) };
      }
      response = await api.executeRequest(request, inheritedAuth(collections, id), vars);
      env.mergeRuntime(response.extracted);
      if (request.scripts?.post.trim()) {
        const r = response;
        collect(await runScript(request.scripts.post, { phase: 'post', requestName: request.name, request: scriptRequest(), variables: { ...vars, ...r.extracted }, response: { status: r.status, statusText: r.statusText, headers: r.headers, body: r.body, timeMs: r.timings.totalMs } }));
      }
      set((s) => ({ responses: { ...s.responses, [id]: response }, scripts: { ...s.scripts, [id]: request.scripts?.pre.trim() || request.scripts?.post.trim() ? run : undefined } }));
    } catch (error) {
      set((s) => ({ errors: { ...s.errors, [id]: error as KronoError }, responses: { ...s.responses, [id]: undefined } }));
    } finally {
      set((s) => ({ loading: { ...s.loading, [id]: false } }));
    }

    const entry: HistoryEntry = {
      id: newId(),
      at: new Date().toISOString(),
      request: found.request,
      status: response?.status ?? null,
      totalMs: response?.timings.totalMs ?? null,
    };
    set((s) => ({ history: [entry, ...s.history].slice(0, 200) }));
    void api.saveDocument('history', entry);
  },

  loadHistory: async () => set({ history: await api.listDocuments<HistoryEntry>('history') }),
}));
