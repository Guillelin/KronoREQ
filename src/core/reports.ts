import type { HistoryEntry } from './types';

export const ok = (h: HistoryEntry) => h.status != null && h.status < 400;

function p95(values: number[]): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.ceil(0.95 * sorted.length) - 1];
}

const avg = (values: number[]) => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0);

export interface Stats {
  total: number;
  okRate: number;
  avgMs: number;
  p95Ms: number;
  failed: number;
}

export function stats(entries: HistoryEntry[]): Stats {
  const times = entries.flatMap((h) => (h.totalMs == null ? [] : [h.totalMs]));
  const passed = entries.filter(ok).length;
  return { total: entries.length, okRate: entries.length ? passed / entries.length : 0, avgMs: avg(times), p95Ms: p95(times), failed: entries.length - passed };
}

/** Envíos por día (fecha local AAAA-MM-DD), del más antiguo al más reciente, incluidos los días sin envíos. */
export function perDay(entries: HistoryEntry[], days: number, now = new Date()): { day: string; ok: number; failed: number }[] {
  const key = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const rows = Array.from({ length: days }, (_, i) => {
    const d = new Date(now);
    d.setDate(d.getDate() - (days - 1 - i));
    return { day: key(d), ok: 0, failed: 0 };
  });
  const byDay = new Map(rows.map((r) => [r.day, r]));
  for (const h of entries) {
    const row = byDay.get(key(new Date(h.at)));
    if (row) ok(h) ? row.ok++ : row.failed++;
  }
  return rows;
}

/** Una fila por request, las más usadas primero. */
export function perRequest(entries: HistoryEntry[]) {
  const groups = new Map<string, HistoryEntry[]>();
  for (const h of entries) groups.set(h.request.id, [...(groups.get(h.request.id) ?? []), h]);
  return [...groups.values()].map((list) => ({ request: list[0].request, ...stats(list) })).sort((a, b) => b.total - a.total);
}

/** Última entrada de cada request, en orden de uso reciente (el historial llega del más nuevo al más viejo). */
export function latestPerRequest(entries: HistoryEntry[]): HistoryEntry[] {
  const seen = new Set<string>();
  return entries.filter((h) => !seen.has(h.request.id) && (seen.add(h.request.id), true));
}
