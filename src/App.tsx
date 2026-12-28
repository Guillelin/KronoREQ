import { getCurrentWindow } from '@tauri-apps/api/window';
import { useEffect } from 'react';
import { Hub } from './components/hub/Hub';
import { Mascot } from './components/common/Mascot';
import { CommandPalette } from './components/layout/CommandPalette';
import { HelpDialog } from './components/layout/HelpDialog';
import { Sidebar } from './components/layout/Sidebar';
import { StatusBar } from './components/layout/StatusBar';
import { TabBar } from './components/layout/TabBar';
import { TopBar } from './components/layout/TopBar';
import { FlowRunner } from './components/protocols/flow/FlowRunner';
import { RequestEditor } from './components/protocols/RequestEditor';
import { StressPanel } from './components/protocols/stress/StressPanel';
import { findRequest } from './core/tree';
import { useShortcuts } from './hooks/useShortcuts';
import { useUpdates } from './hooks/useUpdates';
import { loadWorkspace } from './hooks/useWorkspace';
import { t } from './i18n';
import { useAuthStore } from './store/useAuthStore';
import { useCollectionStore } from './store/useCollectionStore';
import { useRequestStore } from './store/useRequestStore';
import { HUB_VIEWS, useUiStore } from './store/useUiStore';

function RequestsView() {
  const activeId = useRequestStore((s) => s.activeId);
  const request = useCollectionStore((s) => (activeId ? findRequest(s.collections, activeId)?.request : undefined));
  return (
    <div className="flex h-full min-h-0 flex-col">
      <TabBar />
      {request ? (
        <RequestEditor key={request.id} request={request} />
      ) : (
        <div className="m-auto max-w-md text-center text-muted">
          <div className="mascot-float mb-3 flex justify-center">
            <Mascot size={90} />
          </div>
          <p className="mb-2 text-base text-fg">{t('welcome.hello')}</p>
          <p>{t('welcome.text')}</p>
        </div>
      )}
    </div>
  );
}

export default function App() {
  const view = useUiStore((s) => s.view);
  const highContrast = useUiStore((s) => s.highContrast);
  const theme = useUiStore((s) => s.theme);
  const helpOpen = useUiStore((s) => s.helpOpen);
  useShortcuts();
  useUpdates();

  useEffect(() => {
    void loadWorkspace();
    void useAuthStore.getState().refresh();
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle('hc', highContrast);
  }, [highContrast]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    // Barra de título nativa acorde al tema.
    void getCurrentWindow().setTheme(theme).catch(() => {});
  }, [theme]);

  return (
    <div className="flex h-full flex-col">
      <TopBar />
      <div className="flex min-h-0 flex-1">
        {view === 'requests' && <Sidebar />}
        <main className="min-w-0 flex-1">
          {HUB_VIEWS.includes(view) && <Hub view={view} />}
          {view === 'requests' && <RequestsView />}
          {view === 'flows' && <FlowRunner />}
          {view === 'stress' && <StressPanel />}
        </main>
      </div>
      <StatusBar />
      <CommandPalette />
      {helpOpen && <HelpDialog />}
    </div>
  );
}
