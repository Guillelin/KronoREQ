import { useEffect } from 'react';
import { api } from '../services/tauriApi';
import { useUiStore } from '../store/useUiStore';

/** Escucha al proceso de actualización de Rust (revisa GitHub al iniciar y cada 6 h). */
export function useUpdates() {
  useEffect(() => {
    const setUpdate = useUiStore.getState().setUpdate;
    // El proceso puede haber terminado antes de que la UI escuche: leemos también lo guardado.
    void api.getUpdateStatus().then(setUpdate).catch(() => {});
    const unlisten = api.onUpdateAvailable(setUpdate);
    return () => void unlisten.then((fn) => fn());
  }, []);
}
