import { useState, type CSSProperties } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { HTTP_METHODS, PROTOCOL_LABEL } from '../../core/factories';
import { looksLikeCurl, parseCurl } from '../../core/importers';
import type { ApiRequest } from '../../core/types';
import { useStored } from '../../hooks/useStored';
import { t } from '../../i18n';
import { topic } from '../../services/education';
import { useCollectionStore } from '../../store/useCollectionStore';
import { useRequestStore } from '../../store/useRequestStore';
import { ExtractorEditor } from '../assertions/ExtractorEditor';
import { VisualAssertionBuilder } from '../assertions/VisualAssertionBuilder';
import { AuthConfigPanel } from '../common/AuthConfigPanel';
import { DidacticTooltip } from '../common/DidacticTooltip';
import { KeyValueEditor } from '../common/KeyValueEditor';
import { Splitter } from '../common/Splitter';
import { Tabs } from '../common/Tabs';
import { ResponseViewer } from '../response/ResponseViewer';
import { GraphqlPanel } from './graphql/GraphqlPanel';
import { GrpcPanel } from './grpc/GrpcPanel';
import { RestBodyPanel } from './rest/RestBodyPanel';
import { SoapPanel } from './soap/SoapPanel';
import { CodeDialog } from './CodeDialog';
import { ScriptsPanel } from './ScriptsPanel';
import { LiveEditor } from './live/LiveEditor';
import { McpEditor } from './mcp/McpEditor';

type Tab = 'main' | 'params' | 'headers' | 'auth' | 'assertions' | 'extract' | 'scripts';
type Dock = 'right' | 'bottom';
type Focus = 'request' | 'both' | 'response';

const MAIN_LABEL = { rest: 'request.mainRest', graphql: 'request.mainGraphql', soap: 'request.mainSoap', grpc: 'request.mainGrpc' } as const;
const PANELS = { rest: RestBodyPanel, graphql: GraphqlPanel, soap: SoapPanel, grpc: GrpcPanel } as const;
const MIN_PANEL = 220;

/** WebSocket y MCP tienen su propia pantalla (conexión y registro de mensajes); el resto comparte la de request/respuesta. */
export function RequestEditor({ request }: { request: ApiRequest }) {
  if (request.protocol === 'websocket') return <LiveEditor request={request} />;
  if (request.protocol === 'mcp') return <McpEditor request={request} />;
  return <HttpRequestEditor request={request} />;
}

/** Pantalla común a los protocolos de request/respuesta: barra de URL, configuración y respuesta acoplables. */
function HttpRequestEditor({ request }: { request: ApiRequest }) {
  const updateRequest = useCollectionStore((s) => s.updateRequest);
  const { send, loading, response, script, error } = useRequestStore(
    useShallow((s) => ({
      send: s.send,
      loading: !!s.loading[request.id],
      response: s.responses[request.id],
      script: s.scripts[request.id],
      error: s.errors[request.id],
    })),
  );
  const [tab, setTab] = useState<Tab>('main');
  const [codeOpen, setCodeOpen] = useState(false);
  // Distribución compartida por todas las requests y recordada entre sesiones.
  const [dock, setDock] = useStored<Dock>('layout.dock', 'right');
  const [focus, setFocus] = useStored<Focus>('layout.focus', 'both');
  const [width, setWidth] = useStored('layout.requestWidth', 0);
  const [height, setHeight] = useStored('layout.requestHeight', 0);
  const [size, setSize] = dock === 'right' ? [width, setWidth] : [height, setHeight];

  const patch = (p: Partial<ApiRequest>) => updateRequest({ ...request, ...p });
  const protocol = request.protocol as keyof typeof PANELS;
  const Panel = PANELS[protocol];
  const count = (n: number) => (n ? ` (${n})` : '');
  const tabs: { id: Tab; label: string }[] = [
    { id: 'main', label: t(MAIN_LABEL[protocol]) },
    { id: 'params', label: `${t('request.params')}${count(request.query.length)}` },
    { id: 'headers', label: `${t('request.headers')}${count(request.headers.length)}` },
    { id: 'auth', label: `${t('request.auth')}${request.auth.type === 'inherit' ? ` ${t('request.inherited')}` : ''}` },
    { id: 'assertions', label: `${t('request.assertions')}${count(request.assertions.length)}` },
    { id: 'extract', label: `${t('request.extract')}${count(request.extractors.length)}` },
    { id: 'scripts', label: `${t('scripts.tab')}${request.scripts?.pre.trim() || request.scripts?.post.trim() ? ' •' : ''}` },
  ];

  const addExtractor = (path: string, name: string) => {
    patch({ extractors: [...request.extractors, { variable: name.replace(/\W/g, '_'), source: 'jsonPath', path }] });
    setTab('extract');
    if (focus === 'response') setFocus('both');
  };

  // size 0 = mitad y mitad; con un tamaño guardado, el panel de request queda fijo y la respuesta ocupa el resto.
  const requestStyle: CSSProperties = focus === 'request' || !size ? { flex: '1 1 0' } : { flex: `0 0 ${size}px` };
  const layoutButtons: { id: Focus; icon: string; label: string }[] = [
    { id: 'request', icon: dock === 'right' ? '◧' : '⬒', label: t('request.focusRequest') },
    { id: 'both', icon: dock === 'right' ? '◫' : '⊟', label: t('request.focusBoth') },
    { id: 'response', icon: dock === 'right' ? '◨' : '⬓', label: t('request.focusResponse') },
  ];

  return (
    <div className="flex h-full min-h-0 flex-col">
      <form
        className="flex items-center gap-2 border-b border-border p-2"
        onSubmit={(e) => {
          e.preventDefault();
          void send(request.id);
        }}
      >
        <span className="rounded bg-raised px-2 py-1 text-[11px] font-semibold text-muted">{PROTOCOL_LABEL[request.protocol]}</span>
        {request.protocol === 'rest' && (
          <select className="input font-semibold" aria-label={t('request.method')} value={request.method} onChange={(e) => patch({ method: e.target.value })}>
            {HTTP_METHODS.map((m) => (
              <option key={m}>{m}</option>
            ))}
          </select>
        )}
        <input
          className="input flex-1 font-mono"
          aria-label={t('request.url')}
          placeholder={request.protocol === 'grpc' ? 'grpc://host:50051' : 'https://{{base_url}}/…'}
          value={request.url}
          onChange={(e) => patch({ url: e.target.value })}
          onPaste={(e) => {
            // Pegar un comando cURL completa método, URL, headers, cuerpo y auth.
            const text = e.clipboardData.getData('text');
            if (request.protocol !== 'rest' || !looksLikeCurl(text)) return;
            try {
              const parsed = parseCurl(text);
              e.preventDefault();
              updateRequest({ ...parsed, id: request.id, name: request.name, extractors: request.extractors, assertions: request.assertions });
            } catch {
              // Si no se entiende, queda pegado como texto.
            }
          }}
        />
        <DidacticTooltip lesson={topic('variables')} />
        <button type="submit" className="btn btn-primary" disabled={loading} title="Ctrl/Cmd + Enter">
          {loading ? t('request.sending') : t('request.send')}
        </button>
        <button type="button" className="btn text-xs" title={t('code.title')} onClick={() => setCodeOpen(true)}>{'</>'} {t('code.button')}</button>
        <div role="group" aria-label={t('request.layout')} className="ml-1 flex items-center gap-0.5 border-l border-border pl-2">
          {layoutButtons.map((b) => (
            <button key={b.id} type="button" className="icon-btn" aria-pressed={focus === b.id} aria-label={b.label} title={b.label} onClick={() => setFocus(b.id)}>
              {b.icon}
            </button>
          ))}
          <button
            type="button"
            className="icon-btn"
            aria-label={dock === 'right' ? t('request.dockBottom') : t('request.dockRight')}
            title={dock === 'right' ? t('request.dockBottom') : t('request.dockRight')}
            onClick={() => setDock(dock === 'right' ? 'bottom' : 'right')}
          >
            {dock === 'right' ? '⇅' : '⇆'}
          </button>
        </div>
      </form>

      <div className={`flex min-h-0 flex-1 ${dock === 'right' ? 'flex-row' : 'flex-col'}`}>
        {focus !== 'response' && (
          <section aria-label={t('request.config')} className="flex min-h-0 min-w-0 flex-col" style={requestStyle}>
            <Tabs tabs={tabs} active={tab} onChange={setTab} label={t('request.sections')} />
            <div className="min-h-0 flex-1 overflow-auto p-3">
              {tab === 'main' && <Panel request={request} patch={patch} />}
              {tab === 'params' && <KeyValueEditor label={t('request.queryParams')} items={request.query} onChange={(query) => patch({ query })} />}
              {tab === 'headers' && <KeyValueEditor label={t('request.headers')} keyPlaceholder={t('request.header')} items={request.headers} onChange={(headers) => patch({ headers })} />}
              {tab === 'auth' && <AuthConfigPanel auth={request.auth} onChange={(auth) => patch({ auth })} />}
              {tab === 'assertions' && <VisualAssertionBuilder assertions={request.assertions} onChange={(assertions) => patch({ assertions })} />}
              {tab === 'extract' && <ExtractorEditor extractors={request.extractors} onChange={(extractors) => patch({ extractors })} />}
              {tab === 'scripts' && <ScriptsPanel scripts={request.scripts ?? { pre: '', post: '' }} onChange={(scripts) => patch({ scripts })} />}
            </div>
          </section>
        )}
        {focus === 'both' && <Splitter label={t('request.resize')} axis={dock === 'right' ? 'x' : 'y'} target="previous" initial={0} min={MIN_PANEL} onSize={setSize} />}
        {focus !== 'request' && (
          <section aria-label={t('request.response')} className="min-h-0 min-w-0 flex-1">
            <ResponseViewer response={response} error={error} loading={loading} onExtract={addExtractor} script={script} />
          </section>
        )}
      </div>
      {codeOpen && <CodeDialog request={request} onClose={() => setCodeOpen(false)} />}
    </div>
  );
}
