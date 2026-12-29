import { openUrl } from '@tauri-apps/plugin-opener';
import { useState } from 'react';
import { FIRST_EXAMPLE_ID } from '../../core/examples';
import { PROTOCOL_LABEL } from '../../core/factories';
import { latestPerRequest, ok, stats } from '../../core/reports';
import { allRequests, findRequest } from '../../core/tree';
import type { Protocol } from '../../core/types';
import { installExamples } from '../../hooks/installExamples';
import { quickRequest } from '../../hooks/quickRequest';
import { useWorkspace } from '../../hooks/useWorkspace';
import { getLocale, t } from '../../i18n';
import { useCollectionStore } from '../../store/useCollectionStore';
import { useFlowStore } from '../../store/useFlowStore';
import { useRequestStore } from '../../store/useRequestStore';
import { useStressStore } from '../../store/useStressStore';
import { useUiStore } from '../../store/useUiStore';
import { Mascot } from '../common/Mascot';
import { Card } from './Hub';

function greeting() {
  const h = new Date().getHours();
  return t(h < 12 ? 'home.morning' : h < 20 ? 'home.afternoon' : 'home.evening');
}

export function Home() {
  const setView = useUiStore((s) => s.setView);
  const update = useUiStore((s) => s.update);
  const collections = useCollectionStore((s) => s.collections);
  const history = useRequestStore((s) => s.history);
  const open = useRequestStore((s) => s.open);
  const stressReport = useStressStore((s) => s.report);
  const { importWorkspace, exportWorkspace } = useWorkspace();
  const [url, setUrl] = useState('');
  const [tab, setTab] = useState<'recent' | 'collections'>('recent');

  const recent = latestPerRequest(history).filter((h) => findRequest(collections, h.request.id)).slice(0, 6);
  const failing = latestPerRequest(history).filter((h) => !ok(h) && findRequest(collections, h.request.id)).slice(0, 4);
  const today = stats(history.filter((h) => new Date(h.at).toDateString() === new Date().toDateString()));
  const openRequest = (id: string) => {
    open(id);
    setView('requests');
  };

  const start = (e: React.FormEvent) => {
    e.preventDefault();
    const value = url.trim();
    if (!value) return;
    quickRequest('rest', /^(https?:\/\/|curl\s)/i.test(value) ? value : `https://${value}`);
  };

  const QUICK: { label: string; run: () => void }[] = [
    ...(Object.keys(PROTOCOL_LABEL) as Protocol[]).map((p) => ({ label: PROTOCOL_LABEL[p], run: () => quickRequest(p) })),
    { label: t('home.newFlow'), run: () => (useFlowStore.getState().add(t('home.flowName')), setView('flows')) },
    { label: t('home.stress'), run: () => setView('stress') },
    { label: t('home.import'), run: importWorkspace },
    { label: t('topbar.export'), run: exportWorkspace },
    { label: t('home.examples'), run: () => (installExamples(), openRequest(FIRST_EXAMPLE_ID)) },
  ];

  const attention = [
    ...(update ? [{ key: 'update', tone: 'text-accent', text: t('home.updateReady', { v: update.version }), run: () => void openUrl(update.url) }] : []),
    ...(stressReport && !stressReport.passed ? [{ key: 'stress', tone: 'text-err', text: t('home.stressFailed'), run: () => setView('stress') }] : []),
    ...failing.map((h) => ({ key: h.id, tone: 'text-err', text: t('home.requestFailed', { name: h.request.name, status: h.status ?? 'ERR' }), run: () => openRequest(h.request.id) })),
  ];

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(300px,28%)]">
      <div className="flex flex-col gap-6">
        <Card>
          <div className="flex items-start gap-4">
            <Mascot size={64} />
            <div className="min-w-0 flex-1">
              <h1 className="text-lg font-semibold">{greeting()}, {t('home.question')}</h1>
              <p className="mt-1 text-xs text-muted">{t('home.subtitle')}</p>
              <form onSubmit={start} className="mt-4 flex gap-2">
                <label className="sr-only" htmlFor="home-url">{t('home.urlLabel')}</label>
                <input id="home-url" className="input flex-1 py-2" placeholder={t('home.urlPlaceholder')} value={url} onChange={(e) => setUrl(e.target.value)} />
                <button type="submit" className="btn btn-primary" disabled={!url.trim()}>{t('home.go')}</button>
              </form>
              <div className="mt-3 flex flex-wrap gap-2">
                {QUICK.map((q) => (
                  <button key={q.label} type="button" className="btn text-xs" onClick={q.run}>{q.label}</button>
                ))}
              </div>
            </div>
          </div>
        </Card>

        <Card
          title={t('home.pickUp')}
          action={
            <div role="tablist" className="flex rounded-md border border-border text-xs">
              {(['recent', 'collections'] as const).map((id) => (
                <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)} className={`px-3 py-1 ${tab === id ? 'bg-raised text-fg' : 'text-muted'}`}>
                  {t(`home.${id}`)}
                </button>
              ))}
            </div>
          }
        >
          {tab === 'recent' ? (
            recent.length ? (
              <ul className="divide-y divide-border">
                {recent.map((h) => (
                  <li key={h.id}>
                    <button type="button" className="flex w-full items-center gap-3 py-2 text-left hover:text-accent" onClick={() => openRequest(h.request.id)}>
                      <span className="w-14 shrink-0 text-[10px] font-bold text-muted">{h.request.protocol === 'rest' ? h.request.method.toUpperCase() : PROTOCOL_LABEL[h.request.protocol]}</span>
                      <span className="min-w-0 flex-1 truncate font-medium">{h.request.name}</span>
                      <span className="text-xs text-muted">{findRequest(collections, h.request.id)?.collection.name}</span>
                      <span className="w-20 text-right text-xs text-muted">{new Date(h.at).toLocaleString(getLocale(), { dateStyle: 'short', timeStyle: 'short' })}</span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-muted">{t('home.noRecent')}</p>
            )
          ) : collections.length ? (
            <ul className="divide-y divide-border">
              {collections.map((c) => {
                const first = allRequests(c)[0];
                return (
                  <li key={c.id}>
                    <button type="button" className="flex w-full items-center gap-3 py-2 text-left hover:text-accent" onClick={() => (first ? openRequest(first.id) : setView('requests'))}>
                      <span aria-hidden className="w-14 shrink-0 text-muted">▣</span>
                      <span className="min-w-0 flex-1 truncate font-medium">{c.name}</span>
                      <span className="text-xs text-muted">{t('home.requestCount', { n: allRequests(c).length })}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="text-xs text-muted">{t('sidebar.empty')}</p>
          )}
        </Card>
      </div>

      <div className="flex flex-col gap-6">
        <Card title={t('home.attention')}>
          {attention.length ? (
            <ul className="flex flex-col gap-2 text-xs">
              {attention.map((a) => (
                <li key={a.key}>
                  <button type="button" className={`w-full rounded-md border border-border p-2 text-left hover:border-accent ${a.tone}`} onClick={a.run}>{a.text}</button>
                </li>
              ))}
            </ul>
          ) : (
            <div className="py-4 text-center">
              <p className="font-semibold">🎉 {t('home.allClear')}</p>
              <p className="mt-1 text-xs text-muted">{t('home.allClearText')}</p>
            </div>
          )}
        </Card>
        <Card title={t('home.today')} action={<button type="button" className="text-xs text-accent hover:underline" onClick={() => setView('reports')}>{t('home.seeReports')}</button>}>
          <dl className="grid grid-cols-2 gap-3 text-xs">
            {[
              [t('reports.sent'), today.total],
              [t('reports.okRate'), today.total ? `${Math.round(today.okRate * 100)} %` : '—'],
              [t('reports.avg'), today.total ? `${today.avgMs.toFixed(0)} ms` : '—'],
              [t('reports.failed'), today.failed],
            ].map(([label, value]) => (
              <div key={label}>
                <dt className="text-muted">{label}</dt>
                <dd className="text-lg font-semibold tabular-nums">{value}</dd>
              </div>
            ))}
          </dl>
        </Card>
      </div>
    </div>
  );
}
