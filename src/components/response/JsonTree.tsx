import { useState } from 'react';
import { t } from '../../i18n';

type Pick = (path: string, name: string) => void;

/** Árbol JSON navegable; cada hoja ofrece "→ variable" para crear un extractor con su JSONPath. */
export function JsonTree({ data, onPick }: { data: unknown; onPick?: Pick }) {
  return (
    <ul className="font-mono text-xs" role="tree" aria-label={t('jsonTree.label')}>
      <JsonNode name="$" value={data} path="$" depth={0} onPick={onPick} />
    </ul>
  );
}

function JsonNode({ name, value, path, depth, onPick }: { name: string; value: unknown; path: string; depth: number; onPick?: Pick }) {
  const [open, setOpen] = useState(depth < 2);

  if (value !== null && typeof value === 'object') {
    const isArray = Array.isArray(value);
    const entries = isArray ? value.map((v, i) => [String(i), v] as const) : Object.entries(value as Record<string, unknown>);
    return (
      <li role="treeitem" aria-expanded={open}>
        <button type="button" className="text-left hover:text-accent" onClick={() => setOpen(!open)}>
          {open ? '▾' : '▸'} <span className="text-fg">{name}</span>{' '}
          <span className="text-muted">{isArray ? `[${entries.length}]` : `{${entries.length}}`}</span>
        </button>
        {open && (
          <ul role="group" className="border-l border-border pl-4">
            {entries.map(([key, child]) => (
              <JsonNode key={key} name={key} value={child} path={isArray ? `${path}[${key}]` : `${path}.${key}`} depth={depth + 1} onPick={onPick} />
            ))}
          </ul>
        )}
      </li>
    );
  }

  const color = typeof value === 'string' ? 'text-ok' : typeof value === 'number' ? 'text-warn' : 'text-accent';
  return (
    <li role="treeitem" className="group flex items-center gap-2 py-px">
      <span className="text-muted">{name}:</span>
      <span className={`${color} break-all`}>{JSON.stringify(value)}</span>
      {onPick && (
        <button
          type="button"
          className="rounded border border-border px-1 text-[10px] text-muted opacity-0 group-hover:opacity-100 focus:opacity-100 hover:text-accent"
          aria-label={t('jsonTree.extract', { path })}
          onClick={() => onPick(path, name)}
        >
          {t('jsonTree.toVariable')}
        </button>
      )}
    </li>
  );
}
