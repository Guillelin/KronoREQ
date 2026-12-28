import type { Assertion } from '../../core/types';
import { t } from '../../i18n';

const PRESETS: { label: () => string; make: () => Assertion }[] = [
  { label: () => t('assertions.presetStatus'), make: () => ({ type: 'statusEquals', expected: 200 }) },
  { label: () => t('assertions.presetTime'), make: () => ({ type: 'timeBelow', ms: 500 }) },
  { label: () => t('assertions.presetField'), make: () => ({ type: 'fieldNotNull', path: '$.id' }) },
  { label: () => t('assertions.presetContains'), make: () => ({ type: 'bodyContains', text: '' }) },
];

/** Constructor de aserciones sin código: frases editables en vez de scripts. */
export function VisualAssertionBuilder({ assertions, onChange }: { assertions: Assertion[]; onChange: (a: Assertion[]) => void }) {
  const replace = (index: number, next: Assertion) => onChange(assertions.map((a, i) => (i === index ? next : a)));

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-2" role="group" aria-label={t('assertions.add')}>
        {PRESETS.map((p) => (
          <button key={p.label()} type="button" className="btn text-xs" onClick={() => onChange([...assertions, p.make()])}>
            + {p.label()}
          </button>
        ))}
      </div>
      {assertions.length === 0 && <p className="text-xs text-muted">{t('assertions.empty')}</p>}
      <ul className="flex flex-col gap-2">
        {assertions.map((a, i) => (
          <li key={i} className="flex items-center gap-2 text-xs">
            {a.type === 'statusEquals' && (
              <>
                <span>{t('assertions.status')}</span>
                <input className="input w-20" type="number" aria-label={t('assertions.expectedCode')} value={a.expected} onChange={(e) => replace(i, { ...a, expected: Number(e.target.value) })} />
              </>
            )}
            {a.type === 'timeBelow' && (
              <>
                <span>{t('assertions.time')}</span>
                <input className="input w-24" type="number" aria-label={t('assertions.maxMs')} value={a.ms} onChange={(e) => replace(i, { ...a, ms: Number(e.target.value) })} />
                <span>ms</span>
              </>
            )}
            {a.type === 'fieldNotNull' && (
              <>
                <span>{t('assertions.field')}</span>
                <input className="input w-64 font-mono" aria-label={t('assertions.fieldPath')} placeholder="$.data.id · //Token" value={a.path} onChange={(e) => replace(i, { ...a, path: e.target.value })} />
                <span>{t('assertions.notNull')}</span>
              </>
            )}
            {a.type === 'bodyContains' && (
              <>
                <span>{t('assertions.contains')}</span>
                <input className="input w-64" aria-label={t('assertions.expectedText')} value={a.text} onChange={(e) => replace(i, { ...a, text: e.target.value })} />
              </>
            )}
            <button type="button" className="text-muted hover:text-err" aria-label={t('assertions.remove')} onClick={() => onChange(assertions.filter((_, j) => j !== i))}>
              ×
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
