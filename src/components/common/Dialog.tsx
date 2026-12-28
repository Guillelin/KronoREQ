import { useEffect, useRef, type ReactNode } from 'react';
import { t } from '../../i18n';

/** Modal nativo (<dialog>): foco atrapado y Escape gratis. */
export function Dialog({ title, onClose, children, wide = false }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => ref.current?.showModal(), []);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onClose={onClose}
      className={`m-auto rounded-lg border border-border bg-panel p-0 text-fg backdrop:bg-black/60 ${wide ? 'w-[860px]' : 'w-[520px]'} max-w-[95vw]`}
    >
      <header className="flex items-center justify-between border-b border-border px-4 py-3">
        <h2 className="text-sm font-semibold">{title}</h2>
        <button type="button" aria-label={t('common.close')} className="text-muted hover:text-fg" onClick={() => ref.current?.close()}>
          ×
        </button>
      </header>
      <div className="max-h-[75vh] overflow-auto p-4">{children}</div>
    </dialog>
  );
}
