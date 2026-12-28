import type { KeyValue } from '../../core/types';
import { t } from '../../i18n';

interface Props {
  items: KeyValue[];
  onChange: (items: KeyValue[]) => void;
  label: string;
  keyPlaceholder?: string;
  valuePlaceholder?: string;
}

/** Tabla clave/valor con una fila vacía al final para agregar sin botones. */
export function KeyValueEditor({ items, onChange, label, keyPlaceholder = t('common.key'), valuePlaceholder = t('common.value') }: Props) {
  const rows = [...items, { key: '', value: '', enabled: true }];

  const update = (index: number, patch: Partial<KeyValue>) =>
    onChange(rows.map((r, i) => (i === index ? { ...r, ...patch } : r)).filter((r, i) => i < items.length || r.key || r.value));

  return (
    <div role="table" aria-label={label} className="flex flex-col gap-1">
      {rows.map((row, i) => {
        const isDraft = i === items.length;
        const name = row.key || t('common.row');
        return (
          <div role="row" key={i} className="flex items-center gap-2">
            <input type="checkbox" aria-label={t('common.enable', { name })} checked={row.enabled} disabled={isDraft} onChange={(e) => update(i, { enabled: e.target.checked })} />
            <input className="input flex-1 font-mono" placeholder={keyPlaceholder} aria-label={t('common.keyOf', { label })} value={row.key} onChange={(e) => update(i, { key: e.target.value })} />
            <input className="input flex-[2] font-mono" placeholder={valuePlaceholder} aria-label={t('common.valueOf', { label })} value={row.value} onChange={(e) => update(i, { value: e.target.value })} />
            <button type="button" className="w-6 text-muted hover:text-err disabled:invisible" aria-label={t('common.remove', { name })} disabled={isDraft} onClick={() => onChange(items.filter((_, j) => j !== i))}>
              ×
            </button>
          </div>
        );
      })}
    </div>
  );
}
