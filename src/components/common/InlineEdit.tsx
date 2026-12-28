import { useState } from 'react';
import { t } from '../../i18n';

/** Texto que se vuelve input con doble clic o F2. */
export function InlineEdit({ value, onSave, className = '' }: { value: string; onSave: (value: string) => void; className?: string }) {
  const [editing, setEditing] = useState(false);
  if (!editing) {
    return (
      <span className={`truncate ${className}`} title={t('common.renameHint')} onDoubleClick={() => setEditing(true)} onKeyDown={(e) => e.key === 'F2' && setEditing(true)}>
        {value}
      </span>
    );
  }
  const finish = (next: string) => {
    setEditing(false);
    if (next.trim() && next !== value) onSave(next.trim());
  };
  return (
    <input
      autoFocus
      aria-label={t('common.newName')}
      className="input w-full py-0"
      defaultValue={value}
      onClick={(e) => e.stopPropagation()}
      onBlur={(e) => finish(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') finish(e.currentTarget.value);
        if (e.key === 'Escape') setEditing(false);
      }}
    />
  );
}
