import { useRef, useState } from 'react';
import { version } from '../../../../package.json';
import { MCP_PROTOCOL_VERSION, readRpc, rpc, sampleArgs, type McpTool } from '../../../core/mcp';
import { inheritedAuth } from '../../../core/tree';
import type { ApiRequest, KronoError } from '../../../core/types';
import { t } from '../../../i18n';
import { explainError } from '../../../services/education';
import { api } from '../../../services/tauriApi';
import { useCollectionStore } from '../../../store/useCollectionStore';
import { useEnvStore } from '../../../store/useEnvStore';
import { AuthConfigPanel } from '../../common/AuthConfigPanel';
import { KeyValueEditor } from '../../common/KeyValueEditor';
import { Tabs } from '../../common/Tabs';
import { CodeEditor } from '../../editor/CodeEditor';

type Tab = 'tools' | 'headers' | 'auth';
interface Session {
  id?: string;
  server: string;
  tools: McpTool[];
}

/** Servidor MCP por HTTP: se conecta (initialize), lista sus herramientas y las llama con argumentos JSON. */
export function McpEditor({ request }: { request: ApiRequest }) {
  const updateRequest = useCollectionStore((s) => s.updateRequest);
  const collections = useCollectionStore((s) => s.collections);
  const [tab, setTab] = useState<Tab>('tools');
  const [session, setSession] = useState<Session | null>(null);
  const [tool, setTool] = useState<McpTool | null>(null);
  const [args, setArgs] = useState('{}');
  const [result, setResult] = useState<{ text: string; isError: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const nextId = useRef(1);
  const patch = (p: Partial<ApiRequest>) => updateRequest({ ...request, ...p });

  /** Un mensaje JSON-RPC por POST, con la auth y las variables de la request. */
  const call = async (method: string, params?: unknown, sessionId = session?.id, notification = false) => {
    const id = nextId.current++;
    const header = (key: string, value: string) => ({ key, value, enabled: true });
    const http: ApiRequest = {
      ...request,
      protocol: 'rest',
      method: 'POST',
      headers: [
        ...request.headers,
        header('Accept', 'application/json, text/event-stream'),
        header('MCP-Protocol-Version', MCP_PROTOCOL_VERSION),
        ...(sessionId ? [header('Mcp-Session-Id', sessionId)] : []),
      ],
      body: { type: 'json', content: rpc(notification ? null : id, method, params) },
      extractors: [],
      assertions: [],
      scripts: null,
    };
    const response = await api.executeRequest(http, inheritedAuth(collections, request.id), useEnvStore.getState().variables());
    if (response.status >= 400) throw new Error(`HTTP ${response.status} ${response.statusText}: ${response.body.slice(0, 300)}`);
    const newSession = response.headers.find((h) => h.key.toLowerCase() === 'mcp-session-id')?.value ?? sessionId;
    if (notification) return { result: undefined, sessionId: newSession };
    const message = readRpc(response.body, id);
    if (!message) throw new Error(t('mcp.notRpc'));
    if (message.error) throw new Error(`${message.error.code}: ${message.error.message}`);
    return { result: message.result as Record<string, unknown>, sessionId: newSession };
  };

  const guard = async (work: () => Promise<void>) => {
    setBusy(true);
    setError('');
    try {
      await work();
    } catch (e) {
      setError(e instanceof Error ? e.message : explainError(e as KronoError).message);
    } finally {
      setBusy(false);
    }
  };

  const connect = () =>
    guard(async () => {
      const init = await call('initialize', { protocolVersion: MCP_PROTOCOL_VERSION, capabilities: {}, clientInfo: { name: 'KronoREQ', version } }, undefined);
      const info = init.result?.serverInfo as { name?: string; version?: string } | undefined;
      await call('notifications/initialized', undefined, init.sessionId, true);
      const list = await call('tools/list', {}, init.sessionId);
      const tools = ((list.result?.tools as McpTool[]) ?? []).slice().sort((a, b) => a.name.localeCompare(b.name));
      setSession({ id: init.sessionId, server: [info?.name, info?.version].filter(Boolean).join(' '), tools });
      pick(tools[0] ?? null);
    });

  const pick = (next: McpTool | null) => {
    setTool(next);
    setArgs(next ? sampleArgs(next) : '{}');
    setResult(null);
  };

  const run = () =>
    guard(async () => {
      if (!tool) return;
      let parsed: unknown;
      try {
        parsed = JSON.parse(args || '{}');
      } catch {
        throw new Error(t('mcp.badArgs'));
      }
      const out = await call('tools/call', { name: tool.name, arguments: parsed });
      const content = (out.result?.content as { type: string; text?: string }[] | undefined) ?? [];
      const text = content.every((c) => c.type === 'text') && content.length ? content.map((c) => c.text).join('\n') : JSON.stringify(out.result, null, 2);
      setResult({ text, isError: !!out.result?.isError });
    });

  return (
    <div className="flex h-full min-h-0 flex-col">
      <form
        className="flex items-center gap-2 border-b border-border p-2"
        onSubmit={(e) => {
          e.preventDefault();
          void connect();
        }}
      >
        <span className="rounded bg-raised px-2 py-1 text-[11px] font-semibold text-muted">MCP</span>
        <input className="input flex-1 font-mono" aria-label={t('request.url')} placeholder="https://{{base_url}}/mcp" value={request.url} onChange={(e) => patch({ url: e.target.value })} />
        {session && <span role="status" className="text-xs text-ok">● {session.server || t('live.open')}</span>}
        <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? t('request.sending') : session ? t('mcp.reconnect') : t('live.connect')}</button>
      </form>

      <Tabs
        tabs={[
          { id: 'tools', label: `${t('mcp.tools')}${session ? ` (${session.tools.length})` : ''}` },
          { id: 'headers', label: `${t('request.headers')}${request.headers.length ? ` (${request.headers.length})` : ''}` },
          { id: 'auth', label: t('request.auth') },
        ]}
        active={tab}
        onChange={setTab}
        label={t('request.sections')}
      />
      <div className="min-h-0 flex-1 overflow-auto p-3">
        {error && <p role="alert" className="mb-3 rounded border border-err/40 bg-err/10 p-2 text-xs text-err">{error}</p>}
        {tab === 'headers' && <KeyValueEditor label={t('request.headers')} keyPlaceholder={t('request.header')} items={request.headers} onChange={(headers) => patch({ headers })} />}
        {tab === 'auth' && <AuthConfigPanel auth={request.auth} onChange={(auth) => patch({ auth })} />}
        {tab === 'tools' &&
          (!session ? (
            <p className="text-xs text-muted">{t('mcp.help')}</p>
          ) : (
            <div className="grid h-full min-h-0 grid-cols-1 gap-3 lg:grid-cols-[minmax(200px,30%)_1fr]">
              <ul className="flex flex-col gap-1 overflow-auto" aria-label={t('mcp.tools')}>
                {session.tools.length === 0 && <li className="text-xs text-muted">{t('mcp.noTools')}</li>}
                {session.tools.map((x) => (
                  <li key={x.name}>
                    <button type="button" onClick={() => pick(x)} className={`w-full rounded px-2 py-1 text-left text-xs ${tool?.name === x.name ? 'bg-raised text-fg' : 'text-muted hover:bg-raised'}`}>
                      <span className="font-mono font-semibold">{x.name}</span>
                      {x.description && <span className="block truncate">{x.description}</span>}
                    </button>
                  </li>
                ))}
              </ul>
              {tool && (
                <div className="flex min-h-0 flex-col gap-2">
                  <p className="text-xs text-muted">{tool.description}</p>
                  <div className="h-48">
                    <CodeEditor value={args} onChange={setArgs} language="json" ariaLabel={t('mcp.args')} />
                  </div>
                  <button type="button" className="btn btn-primary self-start" disabled={busy} onClick={run}>{t('mcp.call', { name: tool.name })}</button>
                  {result && (
                    <section aria-label={t('mcp.result')} className="flex min-h-0 flex-col gap-1">
                      <h3 className={`label ${result.isError ? 'text-err' : ''}`}>{result.isError ? t('mcp.toolError') : t('mcp.result')}</h3>
                      <pre className="max-h-80 overflow-auto whitespace-pre-wrap rounded bg-bg p-2 font-mono text-xs">{result.text}</pre>
                    </section>
                  )}
                </div>
              )}
            </div>
          ))}
      </div>
    </div>
  );
}
