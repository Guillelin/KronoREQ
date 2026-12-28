import { useState } from 'react';
import type { CloudProvider } from '../../core/types';
import { useWorkspace } from '../../hooks/useWorkspace';
import { t } from '../../i18n';
import { useAuthStore } from '../../store/useAuthStore';
import { useUiStore } from '../../store/useUiStore';
import { CloudDialog } from '../layout/CloudDialog';
import { Card } from './Hub';

interface Integration {
  name: string;
  text: string;
  action: string;
  run: () => void;
  /** Texto de estado cuando ya está en uso. */
  status?: string;
}

export function Integrations() {
  const setView = useUiStore((s) => s.setView);
  const account = useAuthStore((s) => s.account);
  const { exportWorkspace, importWorkspace } = useWorkspace();
  const [cloudOpen, setCloudOpen] = useState(false);
  const cloud = (provider: CloudProvider, name: string): Integration => ({
    name,
    text: t('integrations.cloudText'),
    action: account?.provider === provider ? t('integrations.manage') : t('integrations.connect'),
    run: () => setCloudOpen(true),
    status: account?.provider === provider ? t('integrations.connected', { who: account.email }) : undefined,
  });

  const groups: { title: string; items: Integration[] }[] = [
    {
      title: t('integrations.ci'),
      items: [
        { name: 'GitHub Actions', text: t('integrations.githubText'), action: t('integrations.configure'), run: () => setView('stress') },
        { name: 'Azure DevOps', text: t('integrations.azureText'), action: t('integrations.configure'), run: () => setView('stress') },
        { name: 'k6', text: t('integrations.k6Text'), action: t('integrations.configure'), run: () => setView('stress') },
      ],
    },
    { title: t('integrations.cloud'), items: [cloud('google', 'Google Drive'), cloud('microsoft', 'OneDrive'), cloud('custom', t('integrations.customServer'))] },
    {
      title: t('integrations.files'),
      items: [
        { name: t('integrations.importName'), text: t('integrations.importText'), action: t('topbar.import'), run: importWorkspace },
        { name: t('integrations.exportName'), text: t('integrations.exportText'), action: t('topbar.export'), run: exportWorkspace },
      ],
    },
    { title: t('integrations.ai'), items: [{ name: t('hub.agent'), text: t('integrations.agentText'), action: t('integrations.open'), run: () => setView('agent') }] },
  ];

  return (
    <div className="flex flex-col gap-6">
      <header>
        <h1 className="text-lg font-semibold">{t('hub.integrations')}</h1>
        <p className="text-xs text-muted">{t('integrations.subtitle')}</p>
      </header>
      {groups.map((g) => (
        <section key={g.title} aria-label={g.title}>
          <h2 className="label mb-2">{g.title}</h2>
          <ul className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
            {g.items.map((i) => (
              <li key={i.name}>
                <Card className="flex h-full flex-col">
                  <h3 className="font-semibold">{i.name}</h3>
                  <p className="mt-1 flex-1 text-xs text-muted">{i.text}</p>
                  {i.status && <p className="mt-2 text-xs text-ok">● {i.status}</p>}
                  <button type="button" className="btn mt-3 self-start text-xs" aria-label={`${i.action}: ${i.name}`} onClick={i.run}>{i.action}</button>
                </Card>
              </li>
            ))}
          </ul>
        </section>
      ))}
      {cloudOpen && <CloudDialog onClose={() => setCloudOpen(false)} />}
    </div>
  );
}
