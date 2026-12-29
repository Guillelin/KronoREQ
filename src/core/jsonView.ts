// Ver JSON sin perder precisión (números enormes, IDs de 64 bits) y filtrarlo por ruta.

/**
 * Indenta el texto JSON tal cual, sin pasar por JSON.parse: 12345678901234567890 queda idéntico.
 * Devuelve null si el texto no es JSON (lo valida JSON.parse antes).
 */
export function prettyJson(text: string, indent = '  '): string | null {
  try {
    JSON.parse(text);
  } catch {
    return null;
  }
  let out = '';
  let depth = 0;
  let inString = false;
  const newline = () => '\n' + indent.repeat(depth);
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inString) {
      out += c;
      if (c === '\\') out += text[++i];
      else if (c === '"') inString = false;
      continue;
    }
    if (/\s/.test(c)) continue;
    if (c === '"') (inString = true), (out += c);
    else if (c === '{' || c === '[') {
      // Vacíos ({} y []) en una sola línea.
      const close = c === '{' ? '}' : ']';
      let j = i + 1;
      while (/\s/.test(text[j] ?? '')) j++;
      if (text[j] === close) (out += c + close), (i = j);
      else (depth++, (out += c + newline()));
    } else if (c === '}' || c === ']') (depth--, (out += newline() + c));
    else if (c === ',') out += ',' + newline();
    else if (c === ':') out += ': ';
    else out += c;
  }
  return out;
}

/** Como JSON.parse, pero los enteros que no caben en un double quedan como texto con sus dígitos exactos. */
export function parseJsonPrecise(text: string): unknown {
  return JSON.parse(text, function (_key, value, context?: { source?: string }) {
    if (typeof value === 'number' && !Number.isSafeInteger(value) && Number.isInteger(value) && context?.source && /^-?\d+$/.test(context.source)) return context.source;
    return value;
  });
}

/**
 * Filtra con una ruta estilo JSONPath: $.a.b, $.items[0], $.items[*].id, $['clave rara'], $..id (en cualquier nivel).
 * Devuelve la lista de coincidencias.
 */
export function filterJson(root: unknown, path: string): unknown[] {
  const tokens = path.trim().replace(/^\$/, '').match(/\.\.[^.[\]]+|\.\.\*|\.[^.[\]]+|\[\*\]|\[-?\d+\]|\['[^']*'\]|\["[^"]*"\]/g) ?? [];
  let current: unknown[] = [root];
  for (const token of tokens) {
    const next: unknown[] = [];
    if (token.startsWith('..')) {
      const key = token.slice(2);
      const walk = (v: unknown) => {
        if (v && typeof v === 'object') {
          for (const [k, child] of Object.entries(v)) {
            if (key === '*' || k === key) next.push(child);
            walk(child);
          }
        }
      };
      current.forEach(walk);
    } else if (token === '[*]' || token === '.*') {
      for (const v of current) if (v && typeof v === 'object') next.push(...Object.values(v));
    } else if (/^\[-?\d+\]$/.test(token)) {
      const n = Number(token.slice(1, -1));
      for (const v of current) if (Array.isArray(v)) next.push(v[n < 0 ? v.length + n : n]);
    } else {
      const key = token.startsWith('[') ? token.slice(2, -2) : token.slice(1);
      for (const v of current) if (v && typeof v === 'object' && key in v) next.push((v as Record<string, unknown>)[key]);
    }
    current = next.filter((v) => v !== undefined);
  }
  return current;
}
