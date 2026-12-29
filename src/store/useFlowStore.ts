import { create } from 'zustand';
import { newId } from '../core/factories';
import { inheritedAuth } from '../core/tree';
import { iterationPassed, type Iteration } from '../core/dataset';
import type { ApiRequest, Flow, FlowStepResult, KronoError } from '../core/types';
import { api } from '../services/tauriApi';
import { useCollectionStore } from './useCollectionStore';
import { useEnvStore } from './useEnvStore';

interface FlowState {
  flows: Flow[];
  activeId: string | null;
  /** Resultados por paso de la iteración en curso (o la última). */
  results: Record<string, FlowStepResult>;
  /** Una por fila de datos (o una sola si el flujo no tiene datos). */
  iterations: Iteration[];
  running: boolean;
  error: KronoError | null;
  load: () => Promise<void>;
  add: (name: string) => void;
  select: (id: string) => void;
  save: (flow: Flow) => void;
  remove: (id: string) => void;
  addStep: (flow: Flow, request: ApiRequest) => void;
  run: (flow: Flow) => Promise<void>;
  /** Vuelve a ejecutar solo los pasos fallidos de cada iteración, con las variables que tenían. */
  rerunFailed: (flow: Flow) => Promise<void>;
}

export const useFlowStore = create<FlowState>((set, get) => ({
  flows: [],
  activeId: null,
  results: {},
  iterations: [],
  running: false,
  error: null,

  load: async () => set({ flows: await api.listDocuments<Flow>('flow') }),

  add: (name) => {
    const flow: Flow = { id: newId(), name, steps: [], stopOnFailure: true };
    get().save(flow);
    set({ activeId: flow.id });
  },

  select: (activeId) => set({ activeId, results: {}, iterations: [] }),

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
    const rows = flow.data?.rows.length ? flow.data.rows : [{}];
    await execute(rows.map((row) => ({ row, steps: flow.steps, vars: row, previous: [] })), flow);
  },

  rerunFailed: async (flow) => {
    const plans = get().iterations.map((it) => {
      if (iterationPassed(it, flow.steps.length)) return { row: it.row, steps: [], vars: {}, previous: it.results };
      // Desde el primer paso fallido (o no ejecutado), con las variables que había justo antes de él.
      const firstBad = flow.steps.findIndex((s) => !it.results.find((r) => r.stepId === s.id)?.passed);
      const before = firstBad > 0 ? it.results.find((r) => r.stepId === flow.steps[firstBad - 1].id)?.variables : undefined;
      return { row: it.row, steps: flow.steps.slice(firstBad), vars: { ...it.row, ...before }, previous: it.results.filter((r) => r.index < firstBad) };
    });
    await execute(plans, flow);
  },
}));

interface Plan {
  row: Record<string, string>;
  steps: Flow['steps'];
  vars: Record<string, string>;
  previous: FlowStepResult[];
}

/** Ejecuta cada plan en orden (una iteración por fila) y va publicando el progreso. */
async function execute(plans: Plan[], flow: Flow) {
  const set = useFlowStore.setState;
  set({ running: true, results: {}, error: null, iterations: [] });
  const unlisten = await api.onFlowStep((step) => set((s) => ({ results: { ...s.results, [step.stepId]: step } })));
  try {
    const env = useEnvStore.getState().variables();
    for (const plan of plans) {
      // Los índices del motor cuentan desde el primer paso enviado: se corrigen al original.
      const offset = flow.steps.length - plan.steps.length;
      const fresh = plan.steps.length ? (await api.runFlow({ ...flow, steps: plan.steps }, { ...env, ...plan.vars })).map((r) => ({ ...r, index: r.index + offset })) : [];
      const results = [...plan.previous, ...fresh];
      set((s) => ({ iterations: [...s.iterations, { row: plan.row, results }], results: Object.fromEntries(results.map((r) => [r.stepId, r])) }));
    }
    const last = useFlowStore.getState().iterations.at(-1)?.results.at(-1);
    if (last) useEnvStore.getState().mergeRuntime(last.variables);
  } catch (error) {
    set({ error: error as KronoError });
  } finally {
    unlisten();
    set({ running: false });
  }
}
