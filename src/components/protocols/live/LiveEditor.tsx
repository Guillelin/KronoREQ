import { useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { toHttp } from '../../../core/codegen';
import { encodeSocketIoEvent, decodeSocketIo } from '../../../core/socketio';
import { inheritedAuth } from '../../../core/tree';
import type { ApiRequest, Auth, KronoError, LiveEvent } from '../../../core/types';
import { t } from '../../../i18n';
import { explainError } from '../../../services/education';
import { useCollectionStore } from '../../../store/useCollectionStore';
import { useEnvStore } from '../../../store/useEnvStore';
import { useLiveStore } from '../../../store/useLiveStore';
import { useUiStore } from '../../../store/useUiStore';
import { AuthConfigPanel } from '../../common/AuthConfigPanel';
import { KeyValueEditor } from '../../common/KeyValueEditor';
import { Tabs } from '../../common/Tabs';
import { CodeEditor } from '../../editor/CodeEditor';

type Tab = 'message' | 'headers' | 'auth';
/** Referencia fija: un [] nuevo en cada lectura haría que el store notifique sin fin. */
const NO_EVENTS: LiveEvent[] = [];
const ARROW: Record<LiveEvent['kind'], string> = { open: '●', in: '↓', out: '↑', close: '○', error: '!' };
const TONE: Record<LiveEvent['kind'], string> = { open: 'text-ok', in: 'text-accent', out: 'text-fg', close: 'text-muted', error: 'text-err' };

/** WebSocket y Socket.IO: conectar, enviar mensajes o eventos, y ver el tráfico en vivo con búsqueda. */
export function LiveEditor({ request }: { request: ApiRequest }) {
  const updateRequest = useCollectionStore((s) => s.updateRequest);
  const collections = useCollectionStore((s) => s.collections);
  const notify = useUiStore((s) => s.notify);
  const { log, status, connect, send, close, clear } = useLiveStore(
    useShallow((s) => ({ log: s.logs[request.id] ?? NO_EVENTS, status: s.status[request.id] ?? 'idle', connect: s.connect, send: s.send, close: s.close, clear: s.clear })),
  );
  const [tab, setTab] = useState<Tab>('message');
  const [search, setSearch] = useState('');
  const live = request.live ?? { mode: 'ws' as const, message: '', event: 'message' };
  const socketIo = live.mode === 'socketio';
  const patch = (p: Partial<ApiRequest>) => updateRequest({ ...request, ...p });
  const patchLive = (p: Partial<typeof live>) => patch({ live: { ...live, ...p } });
  const fail = (e: unknown) => notify(explainError(e as KronoError).message, 'err');

  const onConnect = async () => {
    if (status === 'open' || status === 'connecting') return close(request.id);
    // Misma resolución que una request: variables del entorno y auth (propia o heredada) en headers o query.
    const auth: Auth = request.auth.type === 'inherit' ? (inheritedAuth(collections, request.id).find((a) => a.type !== 'inherit') ?? { type: 'none' }) : request.auth;
    const http = toHttp({ ...request, body: { type: 'none' } }, auth, useEnvStore.getState().variables());
    try {
      await connect(request.id, http.url, http.headers.map(([key, value]) => ({ key, value, enabled: true })), socketIo);
    } catch (e) {
      fail(e);
    }
  };
  const onSend = async () => {
    const vars = useEnvStore.getState().variables();
    const fill = (s: string) => s.replace(/\{\{\s*([\w.-]+)\s*\}\}/g, (all, name: string) => vars[name] ?? all);
    try {
      await send(request.id, socketIo ? encodeSocketIoEvent(fill(live.event), fill(live.message)) : fill(live.message));
    } catch (e) {
      fail(e);
    }
  };

  const shown = search ? log.filter((e) => e.data.toLowerCase().includes(search.toLowerCase())) : log;
  const connected = status === 'open';

  return (
    <div className="flex h-full min-h-0 flex-col">
      <form
        className="flex items-center gap-2 border-b border-border p-2"
        onSubmit={(e) => {
          e.preventDefault();
          void onConnect();
        }}
      >
        <select className="input text-[11px] font-semibold" aria-label={t('live.mode')} value={live.mode} disabled={connected} onChange={(e) => patchLive({ mode: e.target.value as 'ws' | 'socketio' })}>
          <option value="ws">WebSocket</option>
          <option value="socketio">Socket.IO</option>
        </select>
        <input
          className="input flex-1 font-mono"
          aria-label={t('request.url')}
          placeholder={socketIo ? 'https://{{base_url}}' : 'wss://{{base_url}}/ws'}
          value={request.url}
          disabled={connected}
          onChange={(e) => patch({ url: e.target.value })}
        />
        <span role="status" className={`text-xs ${connected ? 'text-ok' : status === 'connecting' ? 'text-warn' : 'text-muted'}`}>● {t(`live.${status}`)}</span>
        <button type="submit" className={`btn ${connected ? '' : 'btn-primary'}`}>{connected || status === 'connecting' ? t('live.disconnect') : t('live.connect')}</button>
      </form>

      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        <section aria-label={t('request.config')} className="flex min-h-0 flex-col border-border lg:w-[45%] lg:border-r">
          <Tabs
            tabs={[
              { id: 'message', label: socketIo ? t('live.event') : t('live.message') },
              { id: 'headers', label: `${t('request.headers')}${request.headers.length ? ` (${request.headers.length})` : ''}` },
              { id: 'auth', label: t('request.auth') },
            ]}
            active={tab}
            onChange={setTab}
            label={t('request.sections')}
          />
          <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-auto p-3">
            {tab === 'message' && (
              <>
                {socketIo && (
                  <label className="flex items-center gap-2 text-xs">
                    <span className="label">{t('live.eventName')}</span>
                    <input className="input flex-1 font-mono" value={live.event} onChange={(e) => patchLive({ event: e.target.value })} />
                  </label>
                )}
                <div className="min-h-[200px] flex-1">
                  <CodeEditor value={live.message} onChange={(message) => patchLive({ message })} language="json" ariaLabel={t('live.message')} />
                </div>
                <div className="flex items-center gap-2">
                  <p className="flex-1 text-xs text-muted">{socketIo ? t('live.socketIoHelp') : t('live.wsHelp')}</p>
                  <button type="button" className="btn btn-primary" disabled={!connected} onClick={onSend}>{t('live.send')}</button>
                </div>
              </>
            )}
            {tab === 'headers' && <KeyValueEditor label={t('request.headers')} keyPlaceholder={t('request.header')} items={request.headers} onChange={(headers) => patch({ headers })} />}
            {tab === 'auth' && <AuthConfigPanel auth={request.auth} onChange={(auth) => patch({ auth })} />}
          </div>
        </section>

        <section aria-label={t('live.log')} className="flex min-h-0 flex-1 flex-col">
          <div className="flex items-center gap-2 border-b border-border p-2">
            <h3 className="label">{t('live.log')}</h3>
            <span className="text-xs text-muted">{log.length}</span>
            <input className="input ml-auto w-48 text-xs" type="search" placeholder={t('live.search')} aria-label={t('live.search')} value={search} onChange={(e) => setSearch(e.target.value)} />
            <button type="button" className="btn text-xs" onClick={() => clear(request.id)}>{t('live.clear')}</button>
          </div>
          <ol className="min-h-0 flex-1 overflow-auto p-2 font-mono text-xs" aria-live="polite">
            {shown.length === 0 && <li className="p-2 font-sans text-muted">{t('live.empty')}</li>}
            {shown.map((e, i) => (
              <li key={i} className="flex gap-2 border-b border-border/40 py-1">
                <span className="shrink-0 text-muted">{new Date(e.at).toLocaleTimeString()}</span>
                <span className={`w-3 shrink-0 text-center ${TONE[e.kind]}`} title={t(`live.kind.${e.kind}`)}>{ARROW[e.kind]}</span>
                <span className="min-w-0 flex-1 whitespace-pre-wrap break-all">{describe(e, socketIo)}</span>
              </li>
            ))}
          </ol>
        </section>
      </div>
    </div>
  );
}

/** En Socket.IO muestra «evento: datos» en vez del frame crudo (42[...]). */
function describe(e: LiveEvent, socketIo: boolean): string {
  if (e.kind === 'open') return `${t('live.kind.open')} (${e.data})`;
  if (e.kind === 'close') return `${t('live.kind.close')}${e.data ? ` (${e.data})` : ''}`;
  if (!socketIo || e.kind === 'error') return e.data;
  const p = decodeSocketIo(e.data);
  if (p.type === 'event') return `${p.event}: ${p.args.map((a) => JSON.stringify(a)).join(', ')}`;
  if (p.type === 'connect') return t('live.sioConnected');
  if (p.type === 'open' || p.type === 'other' || p.type === 'ping') return e.data;
  return `${p.type}${'data' in p && p.data !== undefined ? `: ${JSON.stringify(p.data)}` : ''}`;
}
