import { useEffect, useState } from 'react';
import type { CloudProvider } from '../../core/types';
import { loadWorkspace } from '../../hooks/useWorkspace';
import { t } from '../../i18n';
import { useAuthStore } from '../../store/useAuthStore';
import { useUiStore } from '../../store/useUiStore';
import { Dialog } from '../common/Dialog';
import { ErrorCard } from '../common/ErrorCard';
import { Mascot } from '../common/Mascot';

const OAUTH = [
  { id: 'google', name: 'Google', label: 'cloud.google', hint: 'cloud.googleHint', place: 'cloud.placeGoogle' },
  { id: 'microsoft', name: 'Microsoft', label: 'cloud.microsoft', hint: 'cloud.microsoftHint', place: 'cloud.placeMicrosoft' },
] as const;

/** Cuenta opcional: KronoREQ funciona 100 % en local; conectarla solo agrega un respaldo en el almacenamiento del usuario. */
export function CloudDialog({ onClose }: { onClose: () => void }) {
  const { account, providers, connecting, syncing, error, refresh, signIn, cancel, signOut, push, pull } = useAuthStore();
  const notify = useUiStore((s) => s.notify);
  const [url, setUrl] = useState('');
  const [token, setToken] = useState('');
  const configured = (p: CloudProvider) => providers.find((s) => s.provider === p)?.configured ?? false;
  const place = (p: CloudProvider) => (p === 'custom' ? account?.email ?? '' : t(OAUTH.find((o) => o.id === p)!.place));

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return (
    <Dialog title={t('cloud.title')} onClose={onClose}>
      <p className="mb-3 text-xs text-muted">{t('cloud.intro')}</p>
      {error && <div className="mb-3"><ErrorCard error={error} /></div>}

      {account ? (
        <section className="flex flex-col gap-3 rounded-md border border-ok/40 p-3">
          <div className="flex items-center gap-3">
            <Mascot mood={syncing ? 'working' : 'happy'} size={44} />
            <div className="text-xs">
              <p className="font-semibold text-fg">{t('cloud.connected', { email: account.email || '—' })}</p>
              <p className="text-muted">{t('cloud.where', { place: place(account.provider) })}</p>
            </div>
          </div>
          <div className="flex gap-2">
            <button type="button" className="btn btn-primary" disabled={syncing} onClick={async () => (await push()) && notify(t('cloud.pushed'))}>
              ↑ {t('cloud.push')}
            </button>
            <button
              type="button"
              className="btn"
              disabled={syncing}
              onClick={async () => {
                const n = await pull();
                if (n == null) return;
                await loadWorkspace();
                notify(t('cloud.pulled', { n }));
              }}
            >
              ↓ {t('cloud.pull')}
            </button>
            <button type="button" className="btn ml-auto" onClick={() => void signOut()}>{t('cloud.signOut')}</button>
          </div>
        </section>
      ) : connecting ? (
        <section role="status" className="flex items-center gap-3 rounded-md border border-accent/40 p-3">
          <Mascot mood="working" size={44} />
          <p className="flex-1 text-xs">{t('cloud.waiting')}</p>
          <button type="button" className="btn text-xs" onClick={() => void cancel()}>{t('cloud.cancel')}</button>
        </section>
      ) : (
        <div className="flex flex-col gap-2">
          {OAUTH.map((o) => (
            <button
              key={o.id}
              type="button"
              className="btn flex flex-col items-start gap-0.5 py-2 text-left"
              disabled={!configured(o.id)}
              onClick={() => void signIn(o.id)}
            >
              <span className="font-semibold">{t(o.label)}</span>
              <span className="text-xs text-muted">{configured(o.id) ? t(o.hint) : t('cloud.notConfigured', { name: o.name })}</span>
            </button>
          ))}
          <details className="mt-1 text-xs">
            <summary className="cursor-pointer text-muted">{t('cloud.advanced')}</summary>
            <p className="my-2 text-muted">{t('cloud.future')}</p>
            <form className="flex flex-col gap-2" onSubmit={(e) => { e.preventDefault(); void signIn('custom', url, token); }}>
              <label className="flex flex-col gap-1"><span className="label">{t('cloud.server')}</span><input className="input font-mono" required placeholder="https://sync.example.com" value={url} onChange={(e) => setUrl(e.target.value)} /></label>
              <label className="flex flex-col gap-1"><span className="label">{t('cloud.token')}</span><input className="input font-mono" type="password" required value={token} onChange={(e) => setToken(e.target.value)} /></label>
              <button type="submit" className="btn self-start">{t('cloud.signIn')}</button>
            </form>
          </details>
        </div>
      )}
      <p className="mt-3 text-[11px] text-muted">🔒 {t('cloud.privacy')}</p>
    </Dialog>
  );
}
