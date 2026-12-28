import { useEffect } from 'react';
import { useRequestStore } from '../store/useRequestStore';
import { useUiStore } from '../store/useUiStore';

/** Atajos globales: Ctrl/Cmd+Enter envía la request activa, Ctrl/Cmd+K abre la paleta. */
export function useShortcuts() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      if (e.key === 'Enter' && useUiStore.getState().view === 'requests') {
        e.preventDefault();
        void useRequestStore.getState().send();
      } else if (e.key.toLowerCase() === 'k') {
        e.preventDefault();
        useUiStore.getState().setPaletteOpen(true);
      }
    };
    // capture: Monaco consume Ctrl+Enter si dejamos que el evento llegue primero.
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);
}
