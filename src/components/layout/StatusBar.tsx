import { version } from '../../../package.json';
import { t } from '../../i18n';
import { useAuthStore } from '../../store/useAuthStore';
import { useEnvStore } from '../../store/useEnvStore';
import { useRequestStore } from '../../store/useRequestStore';
import { useUiStore } from '../../store/useUiStore';

export function StatusBar() {
  const env = useEnvStore((s) => s.environments.find((e) => e.id === s.activeId));
  const runtimeCount = useEnvStore((s) => Object.keys(s.runtime).length);
  const last = useRequestStore((s) => s.history[0]);
  const account = useAuthStore((s) => s.account);
  const toast = useUiStore((s) => s.toast);

  return (
    <footer className="flex items-center gap-4 border-t border-border bg-panel px-3 py-1 text-[11px] text-muted">
      <span>{t('status.env', { name: env?.name ?? t('status.none') })}</span>
      {runtimeCount > 0 && <span>{t('status.extracted', { n: runtimeCount })}</span>}
      {last && <span>{t('status.last', { status: last.status ?? t('status.error') })}{last.totalMs != null && ` · ${last.totalMs.toFixed(0)} ms`}</span>}
      <span role="status" aria-live="polite" className={`ml-auto ${toast?.tone === 'err' ? 'text-err' : 'text-ok'}`}>{toast?.text}</span>
      <span>{account ? t('status.synced') : t('status.local')}</span>
      <span>KronoREQ {version} · Guillermo Díaz Lucero</span>
    </footer>
  );
}
