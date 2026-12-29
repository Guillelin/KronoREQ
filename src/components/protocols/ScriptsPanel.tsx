import { SNIPPETS } from '../../core/scripting';
import { t } from '../../i18n';
import { CodeEditor } from '../editor/CodeEditor';

type Scripts = { pre: string; post: string };

/** Dos editores JavaScript (antes de enviar / después de recibir) con fragmentos listos para insertar. */
export function ScriptsPanel({ scripts, onChange }: { scripts: Scripts; onChange: (s: Scripts) => void }) {
  const phase = (key: keyof Scripts) => (
    <section className="flex min-h-0 flex-1 flex-col gap-1" aria-label={t(`scripts.${key}`)}>
      <div className="flex items-center gap-2">
        <h3 className="label">{t(`scripts.${key}`)}</h3>
        <span className="text-xs text-muted">{t(`scripts.${key}Help`)}</span>
        <select
          className="input ml-auto text-xs"
          value=""
          aria-label={t('scripts.snippets')}
          onChange={(e) => {
            const snippet = SNIPPETS.find((s) => s.id === e.target.value);
            if (snippet) onChange({ ...scripts, [key]: `${scripts[key].trimEnd()}${scripts[key].trim() ? '\n\n' : ''}${snippet.code}\n` });
          }}
        >
          <option value="" disabled>{t('scripts.snippets')}</option>
          {SNIPPETS.filter((s) => s.phase === key).map((s) => <option key={s.id} value={s.id}>{t(`scripts.snippet.${s.id}`)}</option>)}
        </select>
      </div>
      <div className="min-h-[140px] flex-1">
        <CodeEditor value={scripts[key]} onChange={(v) => onChange({ ...scripts, [key]: v })} language="javascript" ariaLabel={t(`scripts.${key}`)} />
      </div>
    </section>
  );
  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      {phase('pre')}
      {phase('post')}
      <p className="text-xs text-muted">{t('scripts.help')}</p>
    </div>
  );
}
