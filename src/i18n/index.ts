import { invoke } from '@tauri-apps/api/core';
import { create } from 'zustand';
import de from './locales/de';
import en from './locales/en';
import es, { type Dict } from './locales/es';
import fr from './locales/fr';
import it from './locales/it';
import pt from './locales/pt';

export const LOCALES = { es, en, pt, fr, de, it } satisfies Record<string, Dict>;
export type Locale = keyof typeof LOCALES;
export const LOCALE_NAMES: Record<Locale, string> = { es: 'Español', en: 'English', pt: 'Português', fr: 'Français', de: 'Deutsch', it: 'Italiano' };
// Idioma de respaldo si el del sistema no está soportado.
const FALLBACK: Locale = 'en';

type Paths<T> = { [K in keyof T & string]: T[K] extends string ? K : `${K}.${Paths<T[K]>}` }[keyof T & string];
export type Key = Paths<Dict>;

function match(tag: string | null | undefined): Locale | null {
  const base = tag?.toLowerCase().split(/[-_]/)[0];
  return base && base in LOCALES ? (base as Locale) : null;
}

interface LocaleState {
  /** `system` = seguir el idioma del sistema operativo. */
  preference: Locale | 'system';
  system: Locale;
  locale: Locale;
  init: () => Promise<void>;
  setPreference: (preference: Locale | 'system') => void;
}

const stored = localStorage.getItem('kronoreq.locale') as Locale | 'system' | null;
const browser = match(navigator.language) ?? FALLBACK;

export const useLocaleStore = create<LocaleState>((set, get) => ({
  preference: stored && (stored === 'system' || stored in LOCALES) ? stored : 'system',
  system: browser,
  locale: stored && stored in LOCALES ? (stored as Locale) : browser,
  // El webview no siempre refleja el idioma del SO: se lo preguntamos a Rust (sys-locale).
  init: async () => {
    const system = match(await invoke<string | null>('system_locale').catch(() => null)) ?? browser;
    set({ system, locale: get().preference === 'system' ? system : get().locale });
  },
  setPreference: (preference) => {
    localStorage.setItem('kronoreq.locale', preference);
    set({ preference, locale: preference === 'system' ? get().system : preference });
  },
}));

export const getLocale = () => useLocaleStore.getState().locale;
export const dict = (): Dict => LOCALES[getLocale()];

/** Traduce `key` e inserta `{param}`. La app se vuelve a montar al cambiar de idioma, así que no necesita hook. */
export function t(key: Key, params?: Record<string, string | number>): string {
  const lookup = (d: Dict) => key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], d);
  const text = lookup(dict()) ?? lookup(es) ?? key;
  return params ? String(text).replace(/\{(\w+)\}/g, (all, name) => (name in params ? String(params[name]) : all)) : String(text);
}
