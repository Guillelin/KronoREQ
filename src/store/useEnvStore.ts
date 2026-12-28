import { create } from 'zustand';
import { newId } from '../core/factories';
import type { Environment } from '../core/types';
import { api } from '../services/tauriApi';

interface EnvState {
  environments: Environment[];
  activeId: string | null;
  /** Variables extraídas en esta sesión (p. ej. {{jwt_token}}); pisan a las del entorno. */
  runtime: Record<string, string>;
  load: () => Promise<void>;
  setActive: (id: string | null) => void;
  add: (name: string) => Environment;
  save: (env: Environment) => void;
  remove: (id: string) => void;
  mergeRuntime: (vars: Record<string, string>) => void;
  clearRuntime: () => void;
  variables: () => Record<string, string>;
}

export const useEnvStore = create<EnvState>((set, get) => ({
  environments: [],
  activeId: localStorage.getItem('kronoreq.env'),
  runtime: {},

  load: async () => set({ environments: await api.listDocuments<Environment>('environment') }),

  setActive: (activeId) => {
    localStorage.setItem('kronoreq.env', activeId ?? '');
    set({ activeId });
  },

  add: (name) => {
    const env: Environment = { id: newId(), name, variables: [] };
    get().save(env);
    get().setActive(env.id);
    return env;
  },

  save: (env) => {
    const exists = get().environments.some((e) => e.id === env.id);
    set({ environments: exists ? get().environments.map((e) => (e.id === env.id ? env : e)) : [...get().environments, env] });
    void api.saveDocument('environment', env);
  },

  remove: (id) => {
    set({ environments: get().environments.filter((e) => e.id !== id), activeId: get().activeId === id ? null : get().activeId });
    void api.deleteDocument('environment', id);
  },

  mergeRuntime: (vars) => set({ runtime: { ...get().runtime, ...vars } }),
  clearRuntime: () => set({ runtime: {} }),

  variables: () => {
    const env = get().environments.find((e) => e.id === get().activeId);
    const fromEnv = Object.fromEntries((env?.variables ?? []).filter((v) => v.enabled && v.key).map((v) => [v.key, v.value]));
    return { ...fromEnv, ...get().runtime };
  },
}));
