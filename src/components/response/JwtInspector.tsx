import { formatDuration, useJwtInspector } from '../../hooks/useJwtInspector';
import { getLocale, t } from '../../i18n';
import { explainError, topic } from '../../services/education';
import { DidacticTooltip } from '../common/DidacticTooltip';

/** Decodifica un JWT localmente y avisa si expiró o cuánto le queda. */
export function JwtInspector({ token }: { token: string }) {
  const { info, error, remaining, expired } = useJwtInspector(token);
  if (error) return <p className="text-xs text-warn">{t('jwt.invalid', { message: explainError(error).message })}</p>;
  if (!info) return null;

  return (
    <section aria-label={t('jwt.inspector')} className="rounded-md border border-border bg-bg p-3 text-xs">
      <div className="mb-2 flex items-center gap-2">
        <strong>JWT</strong>
        <DidacticTooltip lesson={topic('jwt')} />
        {remaining == null ? (
          <span className="text-muted">{t('jwt.noExp')}</span>
        ) : expired ? (
          <span role="status" className="rounded bg-err/15 px-2 py-0.5 font-semibold text-err">
            {t('jwt.expiredAgo', { time: formatDuration(remaining) })}
          </span>
        ) : (
          <span role="status" className={`rounded px-2 py-0.5 font-semibold ${remaining < 300 ? 'bg-warn/15 text-warn' : 'bg-ok/15 text-ok'}`}>
            {t('jwt.validFor', { time: formatDuration(remaining) })}
          </span>
        )}
      </div>
      {info.expiresAt && <p className="mb-2 text-muted">exp: {new Date(info.expiresAt).toLocaleString(getLocale())}</p>}
      <div className="grid grid-cols-2 gap-2">
        {(['header', 'payload'] as const).map((part) => (
          <div key={part}>
            <span className="label">{part}</span>
            <pre className="mt-1 overflow-auto rounded bg-raised p-2 font-mono">{JSON.stringify(info[part], null, 2)}</pre>
          </div>
        ))}
      </div>
    </section>
  );
}
