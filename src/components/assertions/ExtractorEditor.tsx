import type { Extractor } from '../../core/types';
import { t } from '../../i18n';
import { topic } from '../../services/education';
import { DidacticTooltip } from '../common/DidacticTooltip';

const PLACEHOLDER: Record<Extractor['source'], string> = {
  jsonPath: '$.data.token',
  xPath: '//Token',
  header: 'X-Api-Key',
};

/** Define qué valores de la respuesta pasan a {{variables}} para los pasos siguientes. */
export function ExtractorEditor({ extractors, onChange }: { extractors: Extractor[]; onChange: (e: Extractor[]) => void }) {
  const replace = (i: number, patch: Partial<Extractor>) => onChange(extractors.map((e, j) => (j === i ? { ...e, ...patch } : e)));

  return (
    <div className="flex flex-col gap-2">
      <p className="flex items-center gap-2 text-xs text-muted">
        {t('extractors.help')}
        <DidacticTooltip lesson={topic('jsonPath')} />
        <DidacticTooltip lesson={topic('xPath')} />
      </p>
      {extractors.map((e, i) => (
        <div key={i} className="flex items-center gap-2 text-xs">
          <span className="font-mono text-accent">{'{{'}</span>
          <input className="input w-40 font-mono" aria-label={t('extractors.varName')} placeholder="jwt_token" value={e.variable} onChange={(ev) => replace(i, { variable: ev.target.value })} />
          <span className="font-mono text-accent">{'}}'}</span>
          <span>←</span>
          <select className="input" aria-label={t('extractors.source')} value={e.source} onChange={(ev) => replace(i, { source: ev.target.value as Extractor['source'] })}>
            <option value="jsonPath">JSONPath</option>
            <option value="xPath">XPath</option>
            <option value="header">Header</option>
          </select>
          <input className="input flex-1 font-mono" aria-label={t('extractors.path')} placeholder={PLACEHOLDER[e.source]} value={e.path} onChange={(ev) => replace(i, { path: ev.target.value })} />
          <button type="button" className="text-muted hover:text-err" aria-label={t('extractors.remove')} onClick={() => onChange(extractors.filter((_, j) => j !== i))}>
            ×
          </button>
        </div>
      ))}
      <button type="button" className="btn self-start text-xs" onClick={() => onChange([...extractors, { variable: '', source: 'jsonPath', path: '' }])}>
        {t('extractors.add')}
      </button>
    </div>
  );
}
