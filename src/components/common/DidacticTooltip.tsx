import { useId, useState, type ReactNode } from 'react';
import { t } from '../../i18n';
import type { Lesson } from '../../services/education';

/** Explicación didáctica al pasar el mouse o enfocar con teclado. */
export function DidacticTooltip({ lesson, children }: { lesson: Lesson; children?: ReactNode }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  return (
    <span
      className="relative inline-flex items-center"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
      onFocus={() => setOpen(true)}
      onBlur={() => setOpen(false)}
    >
      {children ?? (
        <button
          type="button"
          aria-label={t('common.whatIs', { name: lesson.title })}
          aria-describedby={open ? id : undefined}
          className="flex h-4 w-4 items-center justify-center rounded-full border border-border text-[10px] text-muted hover:border-accent hover:text-accent"
        >
          ?
        </button>
      )}
      {open && (
        <span role="tooltip" id={id} className="absolute left-0 top-full z-50 mt-1 w-72 rounded-md border border-border bg-raised p-3 text-xs font-normal normal-case tracking-normal shadow-xl">
          <strong className="mb-1 block text-fg">{lesson.title}</strong>
          <span className="text-muted">{lesson.text}</span>
          {lesson.tip && <span className="mt-2 block text-accent">{t('common.tip')}: {lesson.tip}</span>}
        </span>
      )}
    </span>
  );
}
