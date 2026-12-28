import { open } from '@tauri-apps/plugin-dialog';
import { useMemo, useState } from 'react';
import type { ApiRequest, KronoError, SoapVersion, WsdlInfo } from '../../../core/types';
import { t } from '../../../i18n';
import { api } from '../../../services/tauriApi';
import { ErrorCard } from '../../common/ErrorCard';
import { CodeEditor } from '../../editor/CodeEditor';
import { readSoapFields, writeSoapField } from './soapForm';

/** SOAP con WSDL: importar, elegir operación, y editar el sobre en vista XML o formulario guiado. */
export function SoapPanel({ request, patch }: { request: ApiRequest; patch: (p: Partial<ApiRequest>) => void }) {
  const soap = request.soap ?? { action: '', version: '1.1' as SoapVersion };
  const xml = request.body.type === 'xml' || request.body.type === 'raw' ? request.body.content : '';
  const [source, setSource] = useState('');
  const [wsdl, setWsdl] = useState<WsdlInfo | null>(null);
  const [error, setError] = useState<KronoError | null>(null);
  const [view, setView] = useState<'xml' | 'form'>('xml');
  const form = useMemo(() => (view === 'form' ? readSoapFields(xml) : null), [view, xml]);

  const load = async (from: string) => {
    setError(null);
    try {
      setWsdl(await api.loadWsdl(from));
    } catch (e) {
      setError(e as KronoError);
    }
  };

  const pickFile = async () => {
    const path = await open({ multiple: false, filters: [{ name: 'WSDL', extensions: ['wsdl', 'xml'] }] });
    if (path) {
      setSource(path);
      void load(path);
    }
  };

  const chooseOperation = async (name: string) => {
    const operation = wsdl?.operations.find((o) => o.name === name);
    if (!wsdl || !operation) return;
    const envelope = await api.buildSoapEnvelope(operation, soap.version, {});
    patch({
      name: request.name === t('request.newName') ? operation.name : request.name,
      url: wsdl.endpoint,
      body: { type: 'xml', content: envelope },
      soap: { ...soap, action: operation.soapAction },
    });
  };

  return (
    <div className="flex h-full min-h-0 flex-col gap-2">
      <div className="flex gap-2">
        <input className="input flex-1 font-mono" aria-label={t('soap.wsdl')} placeholder="https://servicio/ws?wsdl" value={source} onChange={(e) => setSource(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && load(source)} />
        <button type="button" className="btn text-xs" onClick={() => load(source)} disabled={!source}>{t('soap.load')}</button>
        <button type="button" className="btn text-xs" onClick={pickFile}>{t('soap.file')}</button>
      </div>
      {error && <ErrorCard error={error} />}
      {wsdl && (
        <label className="flex items-center gap-2 text-xs">
          <span className="label">{t('soap.operation', { service: wsdl.serviceName })}</span>
          <select className="input flex-1" defaultValue="" onChange={(e) => chooseOperation(e.target.value)}>
            <option value="" disabled>{t('soap.choose', { n: wsdl.operations.length })}</option>
            {wsdl.operations.map((o) => (
              <option key={o.name} value={o.name}>{o.name}</option>
            ))}
          </select>
        </label>
      )}
      <div className="flex items-center gap-2 text-xs">
        <label className="flex items-center gap-1">
          <span className="label">{t('soap.version')}</span>
          <select className="input" value={soap.version} onChange={(e) => patch({ soap: { ...soap, version: e.target.value as SoapVersion } })}>
            <option value="1.1">SOAP 1.1</option>
            <option value="1.2">SOAP 1.2</option>
          </select>
        </label>
        <label className="flex flex-1 items-center gap-1">
          <span className="label">SOAPAction</span>
          <input className="input flex-1 font-mono" value={soap.action} onChange={(e) => patch({ soap: { ...soap, action: e.target.value } })} />
        </label>
        <div role="radiogroup" aria-label={t('soap.view')} className="flex overflow-hidden rounded-md border border-border">
          {(['xml', 'form'] as const).map((v) => (
            <button key={v} type="button" role="radio" aria-checked={view === v} onClick={() => setView(v)} className={`px-3 py-1 ${view === v ? 'bg-accent text-accent-fg' : 'text-muted'}`}>
              {v === 'xml' ? t('soap.xml') : t('soap.form')}
            </button>
          ))}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-auto">
        {view === 'xml' && <CodeEditor ariaLabel={t('soap.envelope')} language="xml" value={xml} onChange={(content) => patch({ body: { type: 'xml', content } })} />}
        {view === 'form' && !form && <p className="text-xs text-warn">{t('soap.invalidXml')}</p>}
        {view === 'form' && form && (
          <div className="flex flex-col gap-2">
            <p className="text-xs text-muted">{t('soap.formHelp', { op: form.operation || '—' })}</p>
            {form.fields.length === 0 && <p className="text-xs text-muted">{t('soap.noFields')}</p>}
            {form.fields.map((f) => (
              <label key={f.path} className="grid grid-cols-[220px_1fr] items-center gap-2 text-xs">
                <span className="truncate font-mono text-muted" title={f.path}>{f.path}</span>
                <input className="input font-mono" value={f.value} onChange={(e) => patch({ body: { type: 'xml', content: writeSoapField(xml, f.path, e.target.value) } })} />
              </label>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
