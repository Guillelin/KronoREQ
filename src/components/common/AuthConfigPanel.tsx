import { emptyAuth } from '../../core/factories';
import type { Auth, AuthType } from '../../core/types';
import { t } from '../../i18n';
import { topic } from '../../services/education';
import { JwtInspector } from '../response/JwtInspector';
import { DidacticTooltip } from './DidacticTooltip';

const TYPES: AuthType[] = ['inherit', 'none', 'bearer', 'apiKey', 'basic', 'digest', 'oauth2', 'jwt', 'awsSigV4', 'wsSecurity'];

function Field({ label, value, onChange, secret = false }: { label: string; value: string; onChange: (v: string) => void; secret?: boolean }) {
  return (
    <label className="flex flex-col gap-1">
      <span className="label">{label}</span>
      <input className="input font-mono" type={secret ? 'password' : 'text'} value={value} onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}

/** Configura la auth de una request, carpeta o colección. Acepta {{variables}} en todos los campos. */
export function AuthConfigPanel({ auth, onChange, allowInherit = true }: { auth: Auth; onChange: (auth: Auth) => void; allowInherit?: boolean }) {
  const types = TYPES.filter((type) => allowInherit || type !== 'inherit');
  const set = <K extends string>(key: K, value: string) => onChange({ ...auth, [key]: value } as Auth);

  return (
    <div className="flex max-w-xl flex-col gap-3">
      <label className="flex items-center gap-2">
        <span className="label">{t('auth.type')}</span>
        <select className="input" value={auth.type} onChange={(e) => onChange(emptyAuth(e.target.value as AuthType))}>
          {types.map((type) => (
            <option key={type} value={type}>
              {t(`auth.${type}`)}
            </option>
          ))}
        </select>
        <DidacticTooltip lesson={topic('inheritance')} />
      </label>

      {auth.type === 'inherit' && <p className="text-xs text-muted">{t('auth.inheritHelp')}</p>}
      {auth.type === 'bearer' && (
        <>
          <Field label={t('auth.token')} value={auth.token} onChange={(v) => set('token', v)} />
          {auth.token && !auth.token.includes('{{') && <JwtInspector token={auth.token} />}
        </>
      )}
      {auth.type === 'apiKey' && (
        <>
          <Field label={t('auth.name')} value={auth.key} onChange={(v) => set('key', v)} />
          <Field label={t('auth.value')} value={auth.value} onChange={(v) => set('value', v)} secret />
          <label className="flex items-center gap-2">
            <span className="label">{t('auth.sendIn')}</span>
            <select className="input" value={auth.location} onChange={(e) => set('location', e.target.value)}>
              <option value="header">{t('auth.header')}</option>
              <option value="query">{t('auth.query')}</option>
            </select>
          </label>
        </>
      )}
      {(auth.type === 'basic' || auth.type === 'wsSecurity' || auth.type === 'digest') && (
        <>
          <Field label={t('auth.username')} value={auth.username} onChange={(v) => set('username', v)} />
          <Field label={t('auth.password')} value={auth.password} onChange={(v) => set('password', v)} secret />
          {auth.type === 'digest' && <p className="text-xs text-muted">{t('auth.digestHelp')}</p>}
          {auth.type === 'wsSecurity' && (
            <p className="flex items-center gap-2 text-xs text-muted">
              {t('auth.wsHelp')} <DidacticTooltip lesson={topic('wsSecurity')} />
            </p>
          )}
        </>
      )}
      {auth.type === 'awsSigV4' && (
        <>
          <Field label={t('auth.accessKey')} value={auth.accessKey} onChange={(v) => set('accessKey', v)} />
          <Field label={t('auth.secretKey')} value={auth.secretKey} onChange={(v) => set('secretKey', v)} secret />
          <Field label={t('auth.sessionToken')} value={auth.sessionToken} onChange={(v) => set('sessionToken', v)} secret />
          <Field label={t('auth.region')} value={auth.region} onChange={(v) => set('region', v)} />
          <Field label={t('auth.service')} value={auth.service} onChange={(v) => set('service', v)} />
          <p className="text-xs text-muted">{t('auth.awsHelp')}</p>
        </>
      )}
      {auth.type === 'jwt' && (
        <>
          <label className="flex items-center gap-2">
            <span className="label">{t('auth.algorithm')}</span>
            <select className="input" value={auth.algorithm} onChange={(e) => set('algorithm', e.target.value)}>
              {['HS256', 'HS384', 'HS512'].map((a) => <option key={a}>{a}</option>)}
            </select>
          </label>
          <Field label={t('auth.secret')} value={auth.secret} onChange={(v) => set('secret', v)} secret />
          <label className="flex flex-col gap-1">
            <span className="label">{t('auth.payload')}</span>
            <textarea className="input min-h-28 font-mono" spellCheck={false} value={auth.payload} onChange={(e) => set('payload', e.target.value)} />
          </label>
          <p className="text-xs text-muted">{t('auth.jwtHelp')}</p>
        </>
      )}
      {auth.type === 'oauth2' && (
        <>
          <Field label={t('auth.tokenUrl')} value={auth.tokenUrl} onChange={(v) => set('tokenUrl', v)} />
          <Field label={t('auth.clientId')} value={auth.clientId} onChange={(v) => set('clientId', v)} />
          <Field label={t('auth.clientSecret')} value={auth.clientSecret} onChange={(v) => set('clientSecret', v)} secret />
          <Field label={t('auth.scope')} value={auth.scope} onChange={(v) => set('scope', v)} />
          <p className="flex items-center gap-2 text-xs text-muted">
            {t('auth.oauthHelp')} <DidacticTooltip lesson={topic('oauth2')} />
          </p>
        </>
      )}
    </div>
  );
}
