// Datos para ejecutar un flujo una vez por fila (CSV o JSON), y el informe de resultados.
import type { FlowStepResult } from './types';

/** CSV con encabezado; respeta comillas dobles (con "" escapado), saltos de línea dentro de comillas y ; como separador. */
export function parseCsv(text: string): Record<string, string>[] {
  const clean = text.replace(/^\uFEFF/, '');
  const firstLine = clean.split(/\r?\n/, 1)[0] ?? '';
  const sep = (firstLine.match(/;/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0) ? ';' : ',';
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < clean.length; i++) {
    const c = clean[i];
    if (quoted) {
      if (c === '"' && clean[i + 1] === '"') (cell += '"', i++);
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === sep) (row.push(cell), (cell = ''));
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && clean[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += c;
  }
  if (cell || row.length) (row.push(cell), rows.push(row));
  const [header, ...body] = rows.filter((r) => r.some((c) => c.trim()));
  if (!header) return [];
  return body.map((r) => Object.fromEntries(header.map((h, i) => [h.trim(), r[i] ?? ''])));
}

/** Un arreglo de objetos JSON; los valores que no son texto se guardan como JSON. */
export function rowsFromJson(data: unknown): Record<string, string>[] {
  if (!Array.isArray(data)) throw new Error('El JSON de datos debe ser un arreglo de objetos');
  return data.map((row) => Object.fromEntries(Object.entries((row ?? {}) as object).map(([k, v]) => [k, typeof v === 'string' ? v : JSON.stringify(v)])));
}

export interface Iteration {
  row: Record<string, string>;
  results: FlowStepResult[];
}

export const iterationPassed = (it: Iteration, steps: number) => it.results.length === steps && it.results.every((r) => r.passed);

/** Una fila por paso de cada iteración: sirve para CSV y para JSON. */
export function resultRows(iterations: Iteration[], stepNames: Record<string, string>) {
  return iterations.flatMap((it, i) =>
    it.results.map((r) => ({
      iteration: i + 1,
      step: r.index + 1,
      request: stepNames[r.stepId] ?? r.stepId,
      passed: r.passed,
      status: r.response?.status ?? '',
      ms: r.response ? Math.round(r.response.timings.totalMs) : '',
      error: r.error?.message ?? r.response?.assertions.filter((a) => !a.passed).map((a) => `${a.assertion.type}: ${a.actual}`).join('; ') ?? '',
      data: JSON.stringify(it.row),
    })),
  );
}

export function toCsv(rows: Record<string, unknown>[]): string {
  if (!rows.length) return '';
  const cols = Object.keys(rows[0]);
  const cell = (v: unknown) => {
    const s = String(v ?? '');
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [cols.join(','), ...rows.map((r) => cols.map((c) => cell(r[c])).join(','))].join('\n');
}
