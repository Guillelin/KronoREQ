import { useEffect, useMemo, useState } from 'react';
import { filterJson, parseJsonPrecise, prettyJson } from '../../core/jsonView';
import type { ScriptRun } from '../../store/useRequestStore';
import type { ApiResponse, Assertion, AssertionResult, KronoError } from '../../core/types';
import { t } from '../../i18n';
import { explainStatus, topic } from '../../services/education';
import { DidacticTooltip } from '../common/DidacticTooltip';
import { ErrorCard } from '../common/ErrorCard';
import { Tabs } from '../common/Tabs';
import { CodeEditor, type EditorLanguage } from '../editor/CodeEditor';
import { JsonTree } from './JsonTree';
import { JwtInspector } from './JwtInspector';
import { Timeline } from './Timeline';

type Tab = 'body' | 'preview' | 'tests' | 'tree' | 'headers' | 'timeline' | 'assertions' | 'vars' | 'jwt';

const JWT_PATTERN = /eyJ[\w-]+\.eyJ[\w-]+\.[\w-]*/;

function statusTone(status: number) {
  if (status < 300) return 'bg-ok/15 text-ok';
  if (status < 400) return 'bg-accent/15 text-accent';
  if (status < 500) return 'bg-warn/15 text-warn';
  return 'bg-err/15 text-err';
}

const contentTypeOf = (response: ApiResponse) => response.headers.find((h) => h.key.toLowerCase() === 'content-type')?.value.toLowerCase() ?? '';

function detectBody(response: ApiResponse): { language: EditorLanguage; pretty: string; json: unknown } {
  const contentType = contentTypeOf(response);
  // Se formatea el texto original: así los enteros de 64 bits no pierden dígitos.
  const pretty = prettyJson(response.body);
  if (pretty !== null) return { language: 'json', pretty, json: parseJsonPrecise(response.body) };
  const isHtml = contentType.includes('html');
  const isXml = !isHtml && (contentType.includes('xml') || response.body.trimStart().startsWith('<'));
  return { language: isHtml ? 'html' : isXml ? 'xml' : 'plaintext', pretty: response.body, json: undefined };
}

/** Qué se puede previsualizar: HTML renderizado (sin scripts), imágenes, PDF, audio o video. */
function previewKind(response: ApiResponse): 'html' | 'image' | 'pdf' | 'audio' | 'video' | null {
  const type = contentTypeOf(response);
  if (type.includes('html')) return 'html';
  if (!response.bodyBase64) return null;
  if (type.startsWith('image/')) return 'image';
  if (type.startsWith('application/pdf')) return 'pdf';
  if (type.startsWith('audio/')) return 'audio';
  if (type.startsWith('video/')) return 'video';
  return null;
}

function Preview({ response, kind }: { response: ApiResponse; kind: NonNullable<ReturnType<typeof previewKind>> }) {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    if (kind === 'html' || !response.bodyBase64) return;
    const bytes = Uint8Array.from(atob(response.bodyBase64), (c) => c.charCodeAt(0));
    const blob = URL.createObjectURL(new Blob([bytes], { type: contentTypeOf(response).split(';')[0] }));
    setUrl(blob);
    return () => URL.revokeObjectURL(blob);
  }, [response, kind]);
  // sandbox vacío: el HTML se ve, pero no ejecuta scripts ni navega.
  if (kind === 'html') return <iframe title={t('response.preview')} sandbox="" srcDoc={response.body} className="h-full min-h-[300px] w-full rounded-md border border-border bg-white" />;
  if (!url) return null;
  if (kind === 'image') return <img src={url} alt={t('response.preview')} className="max-h-full max-w-full object-contain" />;
  if (kind === 'pdf') return <iframe title={t('response.preview')} src={url} className="h-full min-h-[400px] w-full rounded-md border border-border" />;
  if (kind === 'audio') return <audio src={url} controls className="w-full" />;
  return <video src={url} controls className="max-h-full max-w-full" />;
}

/** Cuerpo JSON con un filtro por ruta ($.items[*].id, $..id…). */
function JsonBody({ pretty, json }: { pretty: string; json: unknown }) {
  const [path, setPath] = useState('');
  const shown = useMemo(() => {
    if (!path.trim() || path.trim() === '$') return pretty;
    const found = filterJson(json, path);
    return found.length ? JSON.stringify(found.length === 1 ? found[0] : found, null, 2) : '';
  }, [path, pretty, json]);
  return (
    <div className="flex h-full min-h-0 flex-col gap-2">
      <input className="input font-mono text-xs" type="search" aria-label={t('response.filter')} placeholder={t('response.filterPlaceholder')} value={path} onChange={(e) => setPath(e.target.value)} />
      {shown ? <div className="min-h-0 flex-1"><CodeEditor value={shown} language="json" readOnly ariaLabel={t('response.bodyAria')} /></div> : <p className="text-xs text-muted">{t('response.filterEmpty')}</p>}
    </div>
  );
}

interface Props {
  response?: ApiResponse;
  error?: KronoError;
  loading?: boolean;
  /** Crea un extractor JSONPath desde el árbol de la respuesta. */
  onExtract?: (path: string, suggestedName: string) => void;
  /** Tests y consola de los scripts pm.* del último envío. */
  script?: ScriptRun;
}

export function ResponseViewer({ response, error, loading, onExtract, script }: Props) {
  const [tab, setTab] = useState<Tab>('body');
  const body = useMemo(() => (response ? detectBody(response) : null), [response]);
  const jwt = response?.body.match(JWT_PATTERN)?.[0];
  const preview = response ? previewKind(response) : null;

  if (loading) return <p className="p-4 text-muted" role="status">{t('response.sending')}</p>;
  if (error) return <div className="p-3"><ErrorCard error={error} /></div>;
  if (!response || !body) return <p className="p-4 text-muted">{t('response.hint')}</p>;

  const lesson = explainStatus(response.status);
  const passed = response.assertions.filter((a) => a.passed).length;
  const tabs: { id: Tab; label: string }[] = [
    { id: 'body', label: t('response.body') },
    ...(preview ? [{ id: 'preview' as Tab, label: t('response.preview') }] : []),
    ...(script ? [{ id: 'tests' as Tab, label: `${t('scripts.tests')} ${script.tests.filter((x) => x.passed).length}/${script.tests.length}${script.errors.length ? ' ⚠' : ''}` }] : []),
    ...(body.json !== undefined ? [{ id: 'tree' as Tab, label: t('response.tree') }] : []),
    { id: 'headers', label: t('response.headers', { n: response.headers.length }) },
    { id: 'timeline', label: t('response.timeline') },
    { id: 'assertions', label: `${t('response.assertions')} ${response.assertions.length ? `${passed}/${response.assertions.length}` : ''}` },
    { id: 'vars', label: t('response.vars', { n: Object.keys(response.extracted).length }) },
    ...(jwt ? [{ id: 'jwt' as Tab, label: 'JWT' }] : []),
  ];
  const fault = response.soapFault;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center gap-3 px-3 py-2 text-xs" aria-live="polite">
        <DidacticTooltip lesson={lesson}>
          <span tabIndex={0} className={`rounded px-2 py-0.5 font-semibold ${statusTone(response.status)}`}>
            {response.status} {response.statusText || lesson.title}
          </span>
        </DidacticTooltip>
        <span className="text-muted">{response.timings.totalMs.toFixed(0)} ms</span>
        <span className="text-muted">{(response.sizeBytes / 1024).toFixed(1)} KB</span>
      </div>

      {fault && (
        <div role="alert" className="mx-3 mb-2 rounded-md border border-err/50 bg-err/10 p-3 text-xs">
          <div className="flex items-center gap-2">
            <strong className="text-err">{t('response.soapFault')}</strong>
            <DidacticTooltip lesson={topic('soapFault')} />
          </div>
          <p className="mt-1"><span className="text-muted">{t('response.reason')}</span> {fault.reason}</p>
          <p>
            <span className="text-muted">{t('response.code')}</span> <span className="font-mono">{fault.code}</span> — {/client|sender/i.test(fault.code) ? t('response.clientFault') : t('response.serverFault')}
          </p>
          {fault.detail && <p className="mt-1 font-mono text-muted">{fault.detail}</p>}
        </div>
      )}

      <Tabs tabs={tabs} active={tabs.some((x) => x.id === tab) ? tab : 'body'} onChange={setTab} label={t('response.sections')} />
      <div className="min-h-0 flex-1 overflow-auto p-2">
        {tab === 'body' && (body.json !== undefined ? <JsonBody pretty={body.pretty} json={body.json} /> : <CodeEditor value={response.bodyBase64 ? t('response.binary', { kb: (response.sizeBytes / 1024).toFixed(1) }) : body.pretty} language={body.language} readOnly ariaLabel={t('response.bodyAria')} />)}
        {tab === 'preview' && preview && <Preview response={response} kind={preview} />}
        {tab === 'tests' && script && (
          <div className="flex flex-col gap-3 text-xs">
            {script.errors.map((e, i) => <p key={i} role="alert" className="rounded border border-err/40 bg-err/10 p-2 text-err">{t('scripts.error', { message: e })}</p>)}
            {script.tests.length === 0 ? (
              <p className="text-muted">{t('scripts.noTests')}</p>
            ) : (
              <ul className="flex flex-col gap-1">
                {script.tests.map((x, i) => (
                  <li key={i}>
                    <span className={x.passed ? 'text-ok' : 'text-err'}>{x.passed ? t('response.pass') : t('response.fail')}</span> {x.name}
                    {x.error && <span className="text-muted"> — {x.error}</span>}
                  </li>
                ))}
              </ul>
            )}
            {script.logs.length > 0 && (
              <section>
                <h3 className="label mb-1">{t('scripts.console')}</h3>
                <pre className="max-h-48 overflow-auto rounded bg-bg p-2 font-mono">{script.logs.join('\n')}</pre>
              </section>
            )}
          </div>
        )}
        {tab === 'tree' && <JsonTree data={body.json} onPick={onExtract} />}
        {tab === 'headers' && (
          <table className="w-full text-xs">
            <tbody>
              {response.headers.map((h, i) => (
                <tr key={i} className="border-b border-border">
                  <td className="py-1 pr-4 font-mono text-muted">{h.key}</td>
                  <td className="break-all py-1 font-mono">{h.value}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {tab === 'timeline' && <Timeline timings={response.timings} />}
        {tab === 'assertions' &&
          (response.assertions.length === 0 ? (
            <p className="text-xs text-muted">{t('response.noAssertions')}</p>
          ) : (
            <ul className="flex flex-col gap-1 text-xs">
              {response.assertions.map((a, i) => (
                <li key={i} className="flex items-center gap-2">
                  <span className={a.passed ? 'text-ok' : 'text-err'}>{a.passed ? t('response.pass') : t('response.fail')}</span>
                  <span>{describeAssertion(a.assertion)}</span>
                  <span className="text-muted">{t('response.actual', { value: actualValue(a) })}</span>
                </li>
              ))}
            </ul>
          ))}
        {tab === 'vars' && <VariablesTable vars={response.extracted} />}
        {tab === 'jwt' && jwt && <JwtInspector token={jwt} />}
      </div>
    </div>
  );
}

/** Rust devuelve valores neutros ("null", "true"/"false"); aquí se traducen. */
function actualValue(result: AssertionResult): string {
  if (result.assertion.type === 'bodyContains') return result.passed ? t('response.found') : t('response.notFound');
  if (result.assertion.type === 'fieldNotNull' && !result.passed) return t('response.notFound');
  return result.actual;
}

export function VariablesTable({ vars }: { vars: Record<string, string> }) {
  const entries = Object.entries(vars);
  if (!entries.length) return <p className="text-xs text-muted">{t('response.noVars')}</p>;
  return (
    <table className="w-full text-xs">
      <tbody>
        {entries.map(([k, v]) => (
          <tr key={k} className="border-b border-border">
            <td className="py-1 pr-4 font-mono text-accent">{`{{${k}}}`}</td>
            <td className="break-all py-1 font-mono">{v}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function describeAssertion(a: Assertion): string {
  switch (a.type) {
    case 'statusEquals':
      return t('response.statusEquals', { v: a.expected });
    case 'timeBelow':
      return t('response.timeBelow', { v: a.ms });
    case 'fieldNotNull':
      return t('response.fieldNotNull', { v: a.path });
    case 'bodyContains':
      return t('response.bodyContains', { v: a.text });
  }
}
