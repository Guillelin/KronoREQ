import { getVersion } from '@tauri-apps/api/app';
import { openUrl } from '@tauri-apps/plugin-opener';
import { useEffect, useState } from 'react';
import { EXAMPLE_APIS, FIRST_EXAMPLE_ID } from '../../core/examples';
import { installExamples } from '../../hooks/installExamples';
import type { KronoError } from '../../core/types';
import { t } from '../../i18n';
import { allLessons, explainError } from '../../services/education';
import { api } from '../../services/tauriApi';
import { useRequestStore } from '../../store/useRequestStore';
import { useUiStore } from '../../store/useUiStore';
import { Dialog } from '../common/Dialog';
import { Mascot } from '../common/Mascot';
import { Tabs } from '../common/Tabs';
import { Tour } from './Tour';
import { Tutorial } from './Tutorial';

type Tab = 'app' | 'tutorials' | 'examples' | 'concepts' | 'about';

/** Ayuda inicial: se abre sola la primera vez y luego con el botón «?» o la paleta. */
export function HelpDialog() {
  const setHelpOpen = useUiStore((s) => s.setHelpOpen);
  const tutorial = useUiStore((s) => s.helpTutorial);
  const [tab, setTab] = useState<Tab>(tutorial ? 'tutorials' : 'app');
  const firstTime = localStorage.getItem('kronoreq.helpSeen') !== '1';

  return (
    <Dialog title={firstTime ? t('help.welcome') : t('help.title')} onClose={() => setHelpOpen(false)} wide>
      {firstTime && (
        <div className="mb-3 flex items-center gap-3">
          <div className="mascot-float"><Mascot mood="happy" size={56} /></div>
          <p>{t('help.intro')}</p>
        </div>
      )}
      <Tabs
        label={t('help.sections')}
        active={tab}
        onChange={setTab}
        tabs={[
          { id: 'app', label: t('help.tabApp') },
          { id: 'tutorials', label: t('tutorial.tab') },
          { id: 'examples', label: t('help.tabExamples') },
          { id: 'concepts', label: t('help.tabConcepts') },
          { id: 'about', label: t('help.tabAbout') },
        ]}
      />
      <div className="pt-3">
        {tab === 'app' && <Tour />}
        {tab === 'tutorials' && <Tutorial initial={tutorial ?? 'flow'} />}
        {tab === 'examples' && <Examples />}
        {tab === 'concepts' && (
          <dl className="grid grid-cols-2 gap-3 text-xs">
            {allLessons().map((lesson) => (
              <div key={lesson.title} className="rounded-md border border-border p-3">
                <dt className="mb-1 font-semibold">{lesson.title}</dt>
                <dd className="text-muted">{lesson.text}</dd>
              </div>
            ))}
          </dl>
        )}
        {tab === 'about' && <About />}
      </div>
    </Dialog>
  );
}

/** Instala los ejemplos y abre la primera request. */
function Examples() {
  const setHelpOpen = useUiStore((s) => s.setHelpOpen);
  const setView = useUiStore((s) => s.setView);

  const install = () => {
    installExamples();
    useRequestStore.getState().open(FIRST_EXAMPLE_ID);
    setView('requests');
    setHelpOpen(false);
  };

  return (
    <div className="flex flex-col gap-3">
      <p className="text-muted">
        {t('help.examplesIntro')}
      </p>
      <button type="button" className="btn btn-primary self-start" onClick={install}>{t('help.createExamples')}</button>
      <div className="grid grid-cols-2 gap-3 text-xs">
        {EXAMPLE_APIS.map((a) => (
          <article key={a.name} className="flex flex-col gap-1 rounded-md border border-border p-3">
            <header className="flex items-center gap-2">
              <strong>{a.name}</strong>
              <span className={`rounded px-1.5 text-[10px] ${a.key === 'no' ? 'bg-ok/15 text-ok' : 'bg-warn/15 text-warn'}`}>{a.key === 'no' ? t('help.noKey') : a.key === 'key' ? t('help.needsKey') : t('help.needsHash')}</span>
              {!a.included && <span className="text-[10px] text-muted">{t('help.notIncluded')}</span>}
            </header>
            <p className="text-muted">{t(`examples.apis.${a.id}`)}</p>
            <button type="button" className="self-start text-accent hover:underline" onClick={() => void openUrl(a.docs)}>{t('help.docs')}</button>
          </article>
        ))}
      </div>
      <p className="text-xs text-muted">{t('help.weatherNote')}</p>
    </div>
  );
}

function About() {
  const { update, setUpdate } = useUiStore();
  const [version, setVersion] = useState('');
  const [checking, setChecking] = useState(false);
  const [result, setResult] = useState<string | null>(null);

  useEffect(() => {
    void getVersion().then(setVersion);
  }, []);

  const check = async () => {
    setChecking(true);
    setResult(null);
    try {
      const found = await api.checkForUpdates();
      setUpdate(found);
      if (!found) setResult(t('help.latest'));
    } catch (e) {
      setResult(t('help.checkFailed', { message: explainError(e as KronoError).message }));
    } finally {
      setChecking(false);
    }
  };

  return (
    <div className="flex flex-col items-center gap-3 text-center">
      <Mascot mood={checking ? 'working' : 'idle'} size={80} />
      <p className="text-base font-semibold">KronoREQ {version}</p>
      <p className="text-muted">{t('help.tagline')}</p>
      <p className="text-xs text-muted">{t('help.copyright')}</p>
      <p className="text-xs text-muted">{t('help.autoCheck')}</p>
      {update ? (
        <button type="button" className="btn btn-primary" onClick={() => void openUrl(update.url)}>
          {t('help.download', { v: update.version })}
        </button>
      ) : (
        <button type="button" className="btn" disabled={checking} onClick={() => void check()}>
          {checking ? t('help.checking') : t('help.check')}
        </button>
      )}
      {result && <p role="status" className="text-xs text-muted">{result}</p>}
      {update?.notes && <pre className="max-h-40 w-full overflow-auto whitespace-pre-wrap rounded bg-raised p-2 text-left text-xs">{update.notes}</pre>}
    </div>
  );
}
