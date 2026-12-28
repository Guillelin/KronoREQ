import { useState } from 'react';

/** Estado que sobrevive entre sesiones (tamaños y distribución de paneles). */
export function useStored<T>(key: string, initial: T) {
  const [value, setValue] = useState<T>(() => {
    const raw = localStorage.getItem(`kronoreq.${key}`);
    return raw ? (JSON.parse(raw) as T) : initial;
  });
  const set = (next: T) => {
    setValue(next);
    localStorage.setItem(`kronoreq.${key}`, JSON.stringify(next));
  };
  return [value, set] as const;
}
