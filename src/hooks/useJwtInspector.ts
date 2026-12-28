import { useEffect, useState } from 'react';
import type { JwtInfo, KronoError } from '../core/types';
import { api } from '../services/tauriApi';

/** Decodifica el JWT en Rust (local) y mantiene la cuenta regresiva de `exp` en vivo. */
export function useJwtInspector(token: string) {
  const [info, setInfo] = useState<JwtInfo | null>(null);
  const [error, setError] = useState<KronoError | null>(null);
  const [now, setNow] = useState(() => Date.now() / 1000);

  useEffect(() => {
    let cancelled = false;
    api
      .decodeJwt(token)
      .then((i) => !cancelled && (setInfo(i), setError(null)))
      .catch((e) => !cancelled && (setInfo(null), setError(e as KronoError)));
    return () => {
      cancelled = true;
    };
  }, [token]);

  useEffect(() => {
    if (!info?.exp) return;
    const timer = setInterval(() => setNow(Date.now() / 1000), 1000);
    return () => clearInterval(timer);
  }, [info?.exp]);

  const remaining = info?.exp != null ? Math.floor(info.exp - now) : null;
  return { info, error, remaining, expired: remaining != null && remaining <= 0 };
}

export function formatDuration(totalSeconds: number): string {
  const s = Math.abs(totalSeconds);
  const parts = [
    [Math.floor(s / 86400), 'd'],
    [Math.floor((s % 86400) / 3600), 'h'],
    [Math.floor((s % 3600) / 60), 'm'],
    [s % 60, 's'],
  ] as const;
  return parts.filter(([n], i) => n > 0 || i === 3).map(([n, u]) => `${n}${u}`).join(' ');
}
