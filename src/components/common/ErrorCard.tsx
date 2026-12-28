import type { KronoError } from '../../core/types';
import { t } from '../../i18n';
import { explainError } from '../../services/education';

/** Error tipado de Rust traducido a una explicación clara en el idioma activo. */
export function ErrorCard({ error }: { error: KronoError }) {
  const lesson = explainError(error);
  return (
    <div role="alert" className="rounded-md border border-err/50 bg-err/10 p-3">
      <strong className="text-err">{lesson.title}</strong>
      <p className="mt-1 break-words font-mono text-xs">{lesson.message}</p>
      {lesson.text && <p className="mt-2 text-xs text-muted">{lesson.text}</p>}
      {lesson.tip && <p className="mt-1 text-xs text-accent">{t('common.tip')}: {lesson.tip}</p>}
    </div>
  );
}
