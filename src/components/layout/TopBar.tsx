import { useState } from 'react';
import { useMascotMood } from '../../hooks/useMascotMood';
import { useWorkspace } from '../../hooks/useWorkspace';
import { LOCALE_NAMES, t, useLocaleStore, type Locale } from '../../i18n';
import { useAuthStore } from '../../store/useAuthStore';
import { useEnvStore } from '../../store/useEnvStore';
import { HUB_VIEWS, useUiStore, type View } from '../../store/useUiStore';
import { Mascot } from '../common/Mascot';
import { CloudDialog } from './CloudDialog';
import { EnvironmentDialog } from './EnvironmentDialog';
import { UpdateNotice } from './UpdateNotice';

const VIEWS = ['home', 'requests', 'flows', 'stress'] as const satisfies View[];

export function TopBar() {
  const { view, setView, theme, toggleTheme, highContrast, toggleContrast, setPaletteOpen, setHelpOpen } = useUiStore();
  const { environments, activeId, setActive } = useEnvStore();
  const account = useAuthStore((s) => s.account);
  const { exportWorkspace, importWorkspace } = useWorkspace();
  const mood = useMascotMood();
  const { preference, system, setPreference } = useLocaleStore();
  const [dialog, setDialog] = useState<'env' | 'cloud' | null>(null);

  return (
    <header className="flex items-center gap-3 border-b border-border bg-panel px-3 py-2">
      <Mascot mood={mood} size={30} />
      <span className="font-semibold tracking-tight">
        Krono<span className="text-accent">REQ</span>
      </span>
      <nav role="tablist" aria-label={t('topbar.view')} className="flex gap-1">
        {VIEWS.map((v) => (
          <button key={v} type="button" role="tab" aria-selected={view === v || (v === 'home' && HUB_VIEWS.includes(view))} onClick={() => setView(v)} className={`rounded-md px-3 py-1 text-xs ${view === v || (v === 'home' && HUB_VIEWS.includes(view)) ? 'bg-raised text-fg' : 'text-muted hover:text-fg'}`}>
            {t(`topbar.${v}`)}
          </button>
        ))}
      </nav>
      <button type="button" className="ml-4 flex-1 rounded-md border border-border px-3 py-1 text-left text-xs text-muted hover:border-accent" onClick={() => setPaletteOpen(true)}>
        {t('topbar.search')} <kbd className="float-right">Ctrl K</kbd>
      </button>
      <label className="flex items-center gap-1 text-xs">
        <span className="sr-only">{t('topbar.env')}</span>
        <select className="input" value={activeId ?? ''} onChange={(e) => setActive(e.target.value || null)}>
          <option value="">{t('topbar.noEnv')}</option>
          {environments.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
        </select>
      </label>
      <button type="button" className="btn text-xs" onClick={() => setDialog('env')}>{t('topbar.variables')}</button>
      <button type="button" className="btn text-xs" onClick={importWorkspace}>{t('topbar.import')}</button>
      <button type="button" className="btn text-xs" title={t('topbar.exportTitle')} onClick={exportWorkspace}>{t('topbar.export')}</button>
      <UpdateNotice />
      <button type="button" className="btn text-xs" aria-label={t('topbar.help')} title={t('topbar.helpTitle')} onClick={() => setHelpOpen(true)}>?</button>
      <label className="flex items-center text-xs">
        <span className="sr-only">{t('topbar.language')}</span>
        <select className="input" title={t('topbar.language')} value={preference} onChange={(e) => setPreference(e.target.value as Locale | 'system')}>
          <option value="system">{t('topbar.system', { name: LOCALE_NAMES[system] })}</option>
          {(Object.keys(LOCALE_NAMES) as Locale[]).map((l) => <option key={l} value={l}>{LOCALE_NAMES[l]}</option>)}
        </select>
      </label>
      <button type="button" className="btn text-xs" aria-label={theme === 'light' ? t('topbar.toDark') : t('topbar.toLight')} title={theme === 'light' ? t('topbar.toDark') : t('topbar.toLight')} onClick={toggleTheme}>
        {theme === 'light' ? '☾' : '☀'}
      </button>
      <button type="button" className="btn text-xs" aria-pressed={highContrast} onClick={toggleContrast} title={t('topbar.contrast')} aria-label={t('topbar.contrast')}>◐</button>
      <button type="button" className="btn text-xs" title={account?.email} onClick={() => setDialog('cloud')}>{account ? t('topbar.cloudOn') : t('topbar.account')}</button>
      {dialog === 'env' && <EnvironmentDialog onClose={() => setDialog(null)} />}
      {dialog === 'cloud' && <CloudDialog onClose={() => setDialog(null)} />}
    </header>
  );
}
