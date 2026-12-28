import type { ApiRequest } from '../../../core/types';
import { t } from '../../../i18n';
import { CodeEditor } from '../../editor/CodeEditor';

export function GrpcPanel({ request, patch }: { request: ApiRequest; patch: (p: Partial<ApiRequest>) => void }) {
  const grpc = request.grpc ?? { service: '', method: '', message: '{}', proto: '', useReflection: true };
  const set = (p: Partial<typeof grpc>) => patch({ grpc: { ...grpc, ...p } });

  return (
    <div className="flex h-full min-h-0 flex-col gap-2">
      <p role="note" className="rounded-md border border-warn/40 bg-warn/10 p-2 text-xs text-warn">
        {t('grpc.notice')}
      </p>
      <div className="flex gap-2">
        <input className="input flex-1 font-mono" aria-label={t('grpc.service')} placeholder="package.Service" value={grpc.service} onChange={(e) => set({ service: e.target.value })} />
        <input className="input flex-1 font-mono" aria-label={t('grpc.method')} placeholder="Method" value={grpc.method} onChange={(e) => set({ method: e.target.value })} />
        <label className="flex items-center gap-1 text-xs">
          <input type="checkbox" checked={grpc.useReflection} onChange={(e) => set({ useReflection: e.target.checked })} />
          {t('grpc.reflection')}
        </label>
      </div>
      <div className="flex min-h-0 flex-1 gap-2">
        {!grpc.useReflection && (
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <span className="label">{t('grpc.proto')}</span>
            <CodeEditor ariaLabel={t('grpc.protoAria')} language="protobuf" value={grpc.proto} onChange={(proto) => set({ proto })} />
          </div>
        )}
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="label">{t('grpc.message')}</span>
          <CodeEditor ariaLabel={t('grpc.message')} language="json" value={grpc.message} onChange={(message) => set({ message })} />
        </div>
      </div>
    </div>
  );
}
