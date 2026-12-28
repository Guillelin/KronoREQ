import { create } from 'zustand';
import { newId } from '../core/factories';
import { inheritedAuth } from '../core/tree';
import type { ApiRequest, Flow, FlowStepResult, KronoError } from '../core/types';
import { api } from '../services/tauriApi';
import { useCollectionStore } from './useCollectionStore';
import { useEnvStore } from './useEnvStore';

interface FlowState {
  flows: Flow[];
  activeId: string | null;
  results: Record<string, FlowStepResult>;
  running: boolean;
  error: KronoError | null;
  load: () => Promise<void>;
  add: (name: string) => void;
  select: (id: string) => void;
  save: (flow: Flow) => void;
  remove: (id: string) => void;
  addStep: (flow: Flow, request: ApiRequest) => void;
  run: (flow: Flow) => Promise<void>;
}

export const useFlowStore = create<FlowState>((set, get) => ({
  flows: [],
  activeId: null,
  results: {},
  running: false,
  error: null,

  load: async () => set({ flows: await api.listDocuments<Flow>('flow') }),

  add: (name) => {
    const flow: Flow = { id: newId(), name, steps: [], stopOnFailure: true };
    get().save(flow);
    set({ activeId: flow.id });
  },

  select: (activeId) => set({ activeId, results: {} }),

  save: (flow) => {
    const exists = get().flows.some((f) => f.id === flow.id);
    set({ flows: exists ? get().flows.map((f) => (f.id === flow.id ? flow : f)) : [...get().flows, flow] });
    void api.saveDocument('flow', flow);
  },

  remove: (id) => {
    set({ flows: get().flows.filter((f) => f.id !== id), activeId: get().activeId === id ? null : get().activeId });
    void api.deleteDocument('flow', id);
  },

  // El paso guarda una copia de la request y su auth heredada: el flujo queda reproducible
  // aunque luego cambie la colección.
  addStep: (flow, request) => {
    const chain = inheritedAuth(useCollectionStore.getState().collections, request.id);
    const step = { id: newId(), request: structuredClone(request), inheritedAuth: chain };
    get().save({ ...flow, steps: [...flow.steps, step] });
  },

  run: async (flow) => {
    set({ running: true, results: {}, error: null });
    const unlisten = await api.onFlowStep((step) => set((s) => ({ results: { ...s.results, [step.stepId]: step } })));
    try {
      const results = await api.runFlow(flow, useEnvStore.getState().variables());
      set({ results: Object.fromEntries(results.map((r) => [r.stepId, r])) });
      const last = results[results.length - 1];
      if (last) useEnvStore.getState().mergeRuntime(last.variables);
    } catch (error) {
      set({ error: error as KronoError });
    } finally {
      unlisten();
      set({ running: false });
    }
  },
}));
