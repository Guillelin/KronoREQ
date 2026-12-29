import { create } from 'zustand';
import { api } from '../services/tauriApi';
import type { KronoError, MetricsSnapshot, StressProfile, StressReport, Threshold } from '../core/types';

export interface StressForm {
  requestId: string;
  setupId: string;
  profile: StressProfile;
  vus: number;
  durationSecs: number;
  rampUpSecs: number;
  thresholds: Threshold[];
  abortOnFail: boolean;
  continueOnError: boolean;
  requestTimeoutMs: number;
}

interface StressState {
  form: StressForm;
  series: MetricsSnapshot[];
  report: StressReport | null;
  running: boolean;
  error: KronoError | null;
  load: () => Promise<void>;
  update: (patch: Partial<StressForm>) => void;
  start: () => void;
  push: (snapshot: MetricsSnapshot) => void;
  finish: (report: StressReport | null, error?: KronoError) => void;
}

/** La configuración se guarda como un único documento, así viaja en el export del workspace. */
export const STRESS_DOC_ID = 'stress';
let pending: ReturnType<typeof setTimeout> | undefined;

export const useStressStore = create<StressState>((set, get) => ({
  form: {
    requestId: '',
    setupId: '',
    profile: 'load',
    vus: 10,
    durationSecs: 30,
    rampUpSecs: 10,
    thresholds: [
      { metric: 'latency', percent: 95, max: 500 },
      { metric: 'errorRate', percent: 95, max: 0.01 },
    ],
    abortOnFail: true,
    continueOnError: true,
    requestTimeoutMs: 0,
  },
  series: [],
  report: null,
  running: false,
  error: null,
  load: async () => {
    const [saved] = await api.listDocuments<StressForm & { id: string }>('stress');
    if (saved) {
      const { id: _, ...form } = saved;
      set((s) => ({ form: { ...s.form, ...form } }));
    }
  },
  update: (patch) => {
    set((s) => ({ form: { ...s.form, ...patch } }));
    clearTimeout(pending);
    pending = setTimeout(() => void api.saveDocument('stress', { id: STRESS_DOC_ID, ...get().form }), 400);
  },
  start: () => set({ running: true, series: [], report: null, error: null }),
  push: (snapshot) => set((s) => ({ series: [...s.series, snapshot] })),
  finish: (report, error) => set({ running: false, report, error: error ?? null }),
}));
