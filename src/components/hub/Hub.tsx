import { t } from '../../i18n';
import { HUB_VIEWS, useUiStore, type View } from '../../store/useUiStore';
import { AgentContext } from './AgentContext';
import { Home } from './Home';
import { Integrations } from './Integrations';
import { Reports } from './Reports';

const ICON: Partial<Record<View, string>> = { home: '⌂', integrations: '⇄', reports: '▤', agent: '✦' };

/** Inicio de KronoREQ: navegación lateral fija y la página elegida a la derecha. */
export function Hub({ view }: { view: View }) {
  const { setView, setHelpOpen } = useUiStore();
  return (
    <div className="flex h-full min-h-0">
      <nav aria-label={t('hub.nav')} className="flex w-56 shrink-0 flex-col border-r border-border bg-panel p-2 text-sm">
        <ul className="flex flex-col gap-0.5">
          {HUB_VIEWS.map((v) => (
            <li key={v}>
              <button
                type="button"
                aria-current={view === v ? 'page' : undefined}
                onClick={() => setView(v)}
                className={`flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left ${view === v ? 'bg-raised text-fg' : 'text-muted hover:bg-raised hover:text-fg'}`}
              >
                <span aria-hidden className="w-4 text-center">{ICON[v]}</span>
                {t(`hub.${v as 'home' | 'integrations' | 'reports' | 'agent'}`)}
              </button>
            </li>
          ))}
        </ul>
        <ul className="mt-auto flex flex-col gap-1 border-t border-border pt-2 text-xs text-muted">
          <li><button type="button" className="hover:text-fg" onClick={() => setHelpOpen(true)}>{t('hub.help')}</button></li>
          <li><button type="button" className="hover:text-fg" onClick={() => setHelpOpen(true, 'flow')}>{t('palette.tutorialFlow')}</button></li>
          <li><button type="button" className="hover:text-fg" onClick={() => setHelpOpen(true, 'stress')}>{t('palette.tutorialStress')}</button></li>
        </ul>
      </nav>
      <div className="min-w-0 flex-1 overflow-auto">
        <div className="mx-auto max-w-6xl p-6">
          {view === 'home' && <Home />}
          {view === 'integrations' && <Integrations />}
          {view === 'reports' && <Reports />}
          {view === 'agent' && <AgentContext />}
        </div>
      </div>
    </div>
  );
}

/** Tarjeta con título, usada por todas las páginas del inicio. */
export function Card({ title, action, children, className = '' }: { title?: string; action?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section aria-label={title} className={`rounded-lg border border-border bg-panel p-4 ${className}`}>
      {(title || action) && (
        <div className="mb-3 flex items-center gap-2">
          {title && <h2 className="font-semibold">{title}</h2>}
          <div className="ml-auto">{action}</div>
        </div>
      )}
      {children}
    </section>
  );
}
