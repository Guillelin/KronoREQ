import { create } from 'zustand';
import { newId } from '../core/factories';
import { findRequest, inheritedAuth } from '../core/tree';
import type { ApiResponse, HistoryEntry, KronoError } from '../core/types';
import { api } from '../services/tauriApi';
import { useCollectionStore } from './useCollectionStore';
import { useEnvStore } from './useEnvStore';

interface RequestState {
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
    try {
      response = await api.executeRequest(found.request, inheritedAuth(collections, id), env.variables());
      env.mergeRuntime(response.extracted);
      set((s) => ({ responses: { ...s.responses, [id]: response } }));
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
