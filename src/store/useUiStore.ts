import { create } from 'zustand';
import type { UpdateInfo } from '../services/tauriApi';

export type View = 'home' | 'integrations' | 'reports' | 'agent' | 'requests' | 'flows' | 'stress';
/** Vistas del panel de inicio (con su navegación lateral). */
export const HUB_VIEWS: View[] = ['home', 'integrations', 'reports', 'agent'];
export type Theme = 'dark' | 'light';
export type Tutorial = 'flow' | 'stress';

interface UiState {
  view: View;
  theme: Theme;
  highContrast: boolean;
  helpOpen: boolean;
  /** Si la ayuda debe abrirse directamente en un tutorial. */
  helpTutorial: Tutorial | null;
  sidebarCollapsed: boolean;
  paletteOpen: boolean;
  update: UpdateInfo | null;
  toast: { text: string; tone: 'ok' | 'err' } | null;
  setView: (view: View) => void;
  toggleTheme: () => void;
  toggleContrast: () => void;
  toggleSidebar: () => void;
  setHelpOpen: (open: boolean, tutorial?: Tutorial) => void;
  setPaletteOpen: (open: boolean) => void;
  setUpdate: (update: UpdateInfo | null) => void;
  notify: (text: string, tone?: 'ok' | 'err') => void;
}

export const useUiStore = create<UiState>((set) => ({
  view: 'home',
  // Sin preferencia guardada, sigue al sistema operativo.
  theme: (localStorage.getItem('kronoreq.theme') as Theme | null) ?? (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark'),
  highContrast: localStorage.getItem('kronoreq.hc') === '1',
  // La ayuda se abre sola la primera vez que se usa la app.
  helpOpen: localStorage.getItem('kronoreq.helpSeen') !== '1',
  helpTutorial: null,
  sidebarCollapsed: localStorage.getItem('kronoreq.sidebarCollapsed') === '1',
  paletteOpen: false,
  update: null,
  toast: null,
  setView: (view) => set({ view }),
  toggleTheme: () =>
    set((s) => {
      const theme: Theme = s.theme === 'dark' ? 'light' : 'dark';
      localStorage.setItem('kronoreq.theme', theme);
      return { theme };
    }),
  toggleContrast: () =>
    set((s) => {
      localStorage.setItem('kronoreq.hc', s.highContrast ? '0' : '1');
      return { highContrast: !s.highContrast };
    }),
  toggleSidebar: () =>
    set((s) => {
      localStorage.setItem('kronoreq.sidebarCollapsed', s.sidebarCollapsed ? '0' : '1');
      return { sidebarCollapsed: !s.sidebarCollapsed };
    }),
  setHelpOpen: (helpOpen, tutorial) => {
    if (!helpOpen) localStorage.setItem('kronoreq.helpSeen', '1');
    set({ helpOpen, helpTutorial: tutorial ?? null });
  },
  setPaletteOpen: (paletteOpen) => set({ paletteOpen }),
  setUpdate: (update) => set({ update }),
  notify: (text, tone = 'ok') => {
    set({ toast: { text, tone } });
    setTimeout(() => set((s) => (s.toast?.text === text ? { toast: null } : s)), 3500);
  },
}));
