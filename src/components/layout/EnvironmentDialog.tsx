import { t } from '../../i18n';
import { useEnvStore } from '../../store/useEnvStore';
import { Dialog } from '../common/Dialog';
import { InlineEdit } from '../common/InlineEdit';
import { KeyValueEditor } from '../common/KeyValueEditor';
import { VariablesTable } from '../response/ResponseViewer';

export function EnvironmentDialog({ onClose }: { onClose: () => void }) {
  const { environments, activeId, add, save, remove, setActive, runtime, clearRuntime } = useEnvStore();
  const env = environments.find((e) => e.id === activeId);

  return (
    <Dialog title={t('env.title')} onClose={onClose} wide>
      <div className="grid grid-cols-[200px_1fr] gap-4">
        <nav aria-label={t('env.list')} className="flex flex-col gap-1">
          {environments.map((e) => (
            <button key={e.id} type="button" onClick={() => setActive(e.id)} className={`rounded px-2 py-1 text-left text-xs ${e.id === activeId ? 'bg-raised text-fg' : 'text-muted hover:bg-raised'}`}>
              {e.name}
            </button>
          ))}
          <button type="button" className="btn mt-2 text-xs" onClick={() => add(t('env.newName'))}>{t('env.add')}</button>
        </nav>
        <div className="flex flex-col gap-3">
          {env ? (
            <>
              <div className="flex items-center gap-2">
                <h3 className="flex-1 font-semibold"><InlineEdit value={env.name} onSave={(name) => save({ ...env, name })} /></h3>
                <button type="button" className="btn text-xs text-err" onClick={() => remove(env.id)}>{t('env.remove')}</button>
              </div>
              <KeyValueEditor label={t('env.vars')} keyPlaceholder="base_url" valuePlaceholder="https://api.example.com" items={env.variables} onChange={(variables) => save({ ...env, variables })} />
              <p className="text-xs text-muted">{t('env.usage')}</p>
            </>
          ) : (
            <p className="text-xs text-muted">{t('env.empty')}</p>
          )}
          <section className="border-t border-border pt-3">
            <div className="mb-1 flex items-center justify-between">
              <h3 className="label">{t('env.session')}</h3>
              <button type="button" className="text-xs text-muted hover:text-err" onClick={clearRuntime}>{t('env.clear')}</button>
            </div>
            <VariablesTable vars={runtime} />
          </section>
        </div>
      </div>
    </Dialog>
  );
}
