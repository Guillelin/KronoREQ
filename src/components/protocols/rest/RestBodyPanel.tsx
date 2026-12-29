import { open } from '@tauri-apps/plugin-dialog';
import type { ApiRequest, Body } from '../../../core/types';
import { t } from '../../../i18n';
import { KeyValueEditor } from '../../common/KeyValueEditor';
import { CodeEditor } from '../../editor/CodeEditor';

const TYPES: Body['type'][] = ['none', 'json', 'xml', 'raw', 'form', 'file'];

/** Body REST: al cambiar de tipo se conserva el texto escrito. */
export function RestBodyPanel({ request, patch }: { request: ApiRequest; patch: (p: Partial<ApiRequest>) => void }) {
  const body = request.body;
  const text = body.type === 'json' || body.type === 'xml' || body.type === 'raw' ? body.content : '';

  const switchTo = (type: Body['type']) => {
    if (type === 'none') patch({ body: { type } });
    else if (type === 'form') patch({ body: { type, content: body.type === 'form' ? body.content : [] } });
    else if (type === 'file') patch({ body: { type, content: body.type === 'file' ? body.content : '' } });
    else patch({ body: { type, content: text } });
  };

  return (
    <div className="flex h-full min-h-0 flex-col gap-2">
      <div role="radiogroup" aria-label={t('body.type')} className="flex gap-3 text-xs">
        {TYPES.map((type) => (
          <label key={type} className="flex items-center gap-1">
            <input type="radio" name={`body-${request.id}`} checked={body.type === type} onChange={() => switchTo(type)} />
            {t(`body.${type}`)}
          </label>
        ))}
      </div>
      {body.type === 'form' && <KeyValueEditor allowFiles label={t('body.formFields')} items={body.content} onChange={(content) => patch({ body: { type: 'form', content } })} />}
      {body.type === 'file' && (
        <div className="flex flex-col gap-2 text-xs">
          <div className="flex items-center gap-2">
            <button
              type="button"
              className="btn text-xs"
              onClick={async () => {
                const path = await open({ multiple: false });
                if (path) patch({ body: { type: 'file', content: path } });
              }}
            >
              📎 {t('body.chooseFile')}
            </button>
            <span className="truncate font-mono" title={body.content}>{body.content || t('body.noFile')}</span>
          </div>
          <p className="text-muted">{t('body.fileHelp')}</p>
        </div>
      )}
      {(body.type === 'json' || body.type === 'xml' || body.type === 'raw') && (
        <div className="min-h-0 flex-1">
          <CodeEditor
            ariaLabel={t('body.aria')}
            language={body.type === 'raw' ? 'plaintext' : body.type}
            value={body.content}
            onChange={(content) => patch({ body: { type: body.type, content } })}
          />
        </div>
      )}
    </div>
  );
}
