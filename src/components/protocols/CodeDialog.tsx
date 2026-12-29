import { CODE_TARGETS, generateCode, toHttp } from '../../core/codegen';
import { inheritedAuth } from '../../core/tree';
import type { ApiRequest, Auth } from '../../core/types';
import { useStored } from '../../hooks/useStored';
import { t } from '../../i18n';
import { useCollectionStore } from '../../store/useCollectionStore';
import { useEnvStore } from '../../store/useEnvStore';
import { useUiStore } from '../../store/useUiStore';
import { Dialog } from '../common/Dialog';
import { CodeEditor } from '../editor/CodeEditor';

/** La request como código listo para pegar en otro proyecto, en el lenguaje elegido. */
export function CodeDialog({ request, onClose }: { request: ApiRequest; onClose: () => void }) {
  const collections = useCollectionStore((s) => s.collections);
  // Suscripción completa: el código se regenera si cambia el entorno activo o sus valores.
  const env = useEnvStore();
  const notify = useUiStore((s) => s.notify);
  const [target, setTarget] = useStored('codegen.target', 'curl');
  const [fill, setFill] = useStored('codegen.fill', true);
  const selected = CODE_TARGETS.find((c) => c.id === target) ?? CODE_TARGETS[0];

  const auth: Auth = request.auth.type === 'inherit' ? (inheritedAuth(collections, request.id).find((a) => a.type !== 'inherit') ?? { type: 'none' }) : request.auth;
  const code = generateCode(selected.id, toHttp(request, auth, fill ? env.variables() : {}));

  const copy = async () => {
    await navigator.clipboard.writeText(code);
    notify(t('code.copied'));
  };

  return (
    <Dialog title={t('code.title')} onClose={onClose} wide>
      {request.protocol === 'grpc' ? (
        <p className="text-xs text-muted">{t('code.grpc')}</p>
      ) : (
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <label className="flex items-center gap-2">
              <span className="text-muted">{t('code.language')}</span>
              <select className="input" value={selected.id} onChange={(e) => setTarget(e.target.value)}>
                {CODE_TARGETS.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
              </select>
            </label>
            <label className="flex items-center gap-2" title={t('code.fillHelp')}>
              <input type="checkbox" checked={fill} onChange={(e) => setFill(e.target.checked)} />
              {t('code.fill')}
            </label>
            <button type="button" className="btn btn-primary ml-auto text-xs" onClick={copy}>{t('code.copy')}</button>
          </div>
          <CodeEditor value={code} language={selected.language} readOnly height={420} ariaLabel={t('code.title')} />
        </div>
      )}
    </Dialog>
  );
}
