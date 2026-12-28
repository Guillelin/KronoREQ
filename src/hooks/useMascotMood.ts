import { useEffect, useState } from 'react';
import type { Mood } from '../components/common/Mascot';
import { useFlowStore } from '../store/useFlowStore';
import { useRequestStore } from '../store/useRequestStore';
import { useStressStore } from '../store/useStressStore';

/** Krono trabaja mientras algo corre y celebra o se lamenta unos segundos con el último resultado. */
export function useMascotMood(): Mood {
  const requestBusy = useRequestStore((s) => Object.values(s.loading).some(Boolean));
  const flowBusy = useFlowStore((s) => s.running);
  const stressBusy = useStressStore((s) => s.running);
  const busy = requestBusy || flowBusy || stressBusy;
  const last = useRequestStore((s) => s.history[0]);
  const [reaction, setReaction] = useState<Mood | null>(null);

  useEffect(() => {
    // El historial cargado al abrir la app no cuenta: solo reacciona a envíos recientes.
    if (!last || Date.now() - Date.parse(last.at) > 10_000) return;
    setReaction(last.status != null && last.status < 400 ? 'happy' : 'sad');
    const timer = setTimeout(() => setReaction(null), 4000);
    return () => clearTimeout(timer);
  }, [last?.id]);

  return busy ? 'working' : (reaction ?? 'idle');
}
