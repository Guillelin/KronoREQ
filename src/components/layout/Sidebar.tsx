import { ask } from '@tauri-apps/plugin-dialog';
import { useState } from 'react';
import { PROTOCOL_LABEL } from '../../core/factories';
import { findRequest } from '../../core/tree';
import type { Folder, Protocol } from '../../core/types';
import { useStored } from '../../hooks/useStored';
import { useWorkspace } from '../../hooks/useWorkspace';
import { getLocale, t } from '../../i18n';
import { useCollectionStore } from '../../store/useCollectionStore';
import { useRequestStore } from '../../store/useRequestStore';
import { useUiStore } from '../../store/useUiStore';
import { AuthConfigPanel } from '../common/AuthConfigPanel';
import { Dialog } from '../common/Dialog';
import { InlineEdit } from '../common/InlineEdit';
import { Splitter } from '../common/Splitter';

const WIDTH = 288;
const METHOD_COLOR: Record<string, string> = { GET: 'text-ok', POST: 'text-warn', PUT: 'text-accent', PATCH: 'text-accent', DELETE: 'text-err' };

export function Sidebar() {
  const collections = useCollectionStore((s) => s.collections);
  const addCollection = useCollectionStore((s) => s.addCollection);
  const [tab, setTab] = useState<'collections' | 'history'>('collections');
  const collapsed = useUiStore((s) => s.sidebarCollapsed);
  const toggle = useUiStore((s) => s.toggleSidebar);
  const [width, setWidth] = useStored('layout.sidebarWidth', WIDTH);

  if (collapsed)
    return (
      <aside aria-label={t('sidebar.nav')} className="flex w-9 shrink-0 flex-col items-center border-r border-border bg-panel py-2">
        <button type="button" className="icon-btn" aria-label={t('sidebar.show')} title={t('sidebar.show')} onClick={toggle}>»</button>
      </aside>
    );
  return (
    <>
    <aside aria-label={t('sidebar.nav')} className="flex shrink-0 flex-col bg-panel" style={{ width }}>
      <div role="tablist" className="flex items-center border-b border-border text-xs">
        {(['collections', 'history'] as const).map((id) => (
          <button key={id} role="tab" type="button" aria-selected={tab === id} onClick={() => setTab(id)} className={`flex-1 py-2 ${tab === id ? 'text-fg' : 'text-muted'}`}>
            {t(`sidebar.${id}`)}
          </button>
        ))}
        <button type="button" className="icon-btn mr-1" aria-label={t('sidebar.hide')} title={t('sidebar.hide')} onClick={toggle}>«</button>
      </div>
      {tab === 'collections' ? (
        <div className="min-h-0 flex-1 overflow-auto p-2">
          <button type="button" className="btn mb-2 w-full text-xs" onClick={() => addCollection(t('sidebar.newCollection'))}>{t('sidebar.addCollection')}</button>
          {collections.length === 0 && <p className="p-2 text-xs text-muted">{t('sidebar.empty')}</p>}
          <ul role="tree" aria-label={t('sidebar.collections')}>
            {collections.map((c) => (
              <FolderNode key={c.id} collectionId={c.id} folder={c} depth={0} />
            ))}
          </ul>
        </div>
      ) : (
        <HistoryList />
      )}
    </aside>
    <Splitter label={t('sidebar.resize')} axis="x" target="previous" initial={WIDTH} min={200} onSize={setWidth} />
    </>
  );
}

function FolderNode({ collectionId, folder, depth }: { collectionId: string; folder: Folder; depth: number }) {
  const { addFolder, addRequest, rename, remove, setFolderAuth } = useCollectionStore();
  const { open: openRequest, activeId } = useRequestStore();
  const [expanded, setExpanded] = useState(true);
  const [editingAuth, setEditingAuth] = useState(false);
  const { exportItems } = useWorkspace();
  const isRoot = depth === 0;
  const pad = { paddingLeft: depth * 12 + 4 };

  return (
    <li role="treeitem" aria-expanded={expanded}>
      <div className="group flex items-center gap-1 rounded py-0.5 pr-1 text-xs hover:bg-raised" style={pad}>
        <button type="button" aria-label={expanded ? t('sidebar.collapse') : t('sidebar.expand')} className="w-4 text-muted" onClick={() => setExpanded(!expanded)}>{expanded ? '▾' : '▸'}</button>
        <InlineEdit value={folder.name} onSave={(name) => rename(collectionId, folder.id, name)} className={`flex-1 ${isRoot ? 'font-semibold' : ''}`} />
        {folder.auth.type !== 'inherit' && folder.auth.type !== 'none' && <span className="text-[10px] text-accent" title={t('sidebar.authBadge')}>🔒</span>}
        <span className="flex items-center gap-1 opacity-0 group-hover:opacity-100 focus-within:opacity-100">
          <select
            aria-label={t('sidebar.addRequest')}
            className="w-6 cursor-pointer appearance-none bg-transparent text-center text-muted hover:text-accent"
            value=""
            onChange={(e) => {
              const request = addRequest(collectionId, folder.id, e.target.value as Protocol);
              setExpanded(true);
              openRequest(request.id);
            }}
          >
            <option value="" disabled>+</option>
            {(Object.keys(PROTOCOL_LABEL) as Protocol[]).map((p) => <option key={p} value={p}>{t('sidebar.requestOf', { protocol: PROTOCOL_LABEL[p] })}</option>)}
          </select>
          <button type="button" title={t('sidebar.newFolder')} aria-label={t('sidebar.newFolder')} className="text-muted hover:text-accent" onClick={() => addFolder(collectionId, folder.id, t('sidebar.folderName'))}>▣</button>
          {isRoot && (
            <button type="button" title={t('sidebar.exportCollection')} aria-label={t('sidebar.exportCollection')} className="text-muted hover:text-accent" onClick={() => void exportItems(folder.name, { collection: [folder] })}>⇩</button>
          )}
          <button type="button" title={t('sidebar.configureAuth')} aria-label={t('sidebar.configureAuth')} className="text-muted hover:text-accent" onClick={() => setEditingAuth(true)}>⚿</button>
          <button type="button" title={t('common.remove', { name: folder.name })} aria-label={t('common.remove', { name: folder.name })} className="text-muted hover:text-err" onClick={async () => (await ask(t('sidebar.confirmRemove', { name: folder.name }), { kind: 'warning' })) && remove(collectionId, folder.id)}>×</button>
        </span>
      </div>
      {editingAuth && (
        <Dialog title={t('sidebar.authOf', { name: folder.name })} onClose={() => setEditingAuth(false)}>
          <p className="mb-3 text-xs text-muted">{t('sidebar.authHelp')}</p>
          <AuthConfigPanel auth={folder.auth} allowInherit={!isRoot} onChange={(auth) => setFolderAuth(collectionId, folder.id, auth)} />
        </Dialog>
      )}
      {expanded && (
        <ul role="group">
          {folder.folders.map((f) => <FolderNode key={f.id} collectionId={collectionId} folder={f} depth={depth + 1} />)}
          {folder.requests.map((r) => (
            <li key={r.id} role="treeitem" aria-selected={r.id === activeId}>
              <div className={`group flex items-center gap-2 rounded py-0.5 pr-1 text-xs ${r.id === activeId ? 'bg-raised' : 'hover:bg-raised'}`} style={{ paddingLeft: (depth + 1) * 12 + 8 }}>
                <button type="button" className="flex min-w-0 flex-1 items-center gap-2 text-left" onClick={() => openRequest(r.id)}>
                  <span className={`w-10 shrink-0 text-[10px] font-bold ${r.protocol === 'rest' ? (METHOD_COLOR[r.method] ?? 'text-muted') : 'text-muted'}`}>
                    {r.protocol === 'rest' ? r.method : r.protocol === 'websocket' ? 'WS' : PROTOCOL_LABEL[r.protocol]}
                  </span>
                  <InlineEdit value={r.name} onSave={(name) => rename(collectionId, r.id, name)} />
                </button>
                <button type="button" aria-label={t('common.remove', { name: r.name })} className="text-muted opacity-0 group-hover:opacity-100 focus:opacity-100 hover:text-err" onClick={() => remove(collectionId, r.id)}>×</button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

function HistoryList() {
  const history = useRequestStore((s) => s.history);
  const open = useRequestStore((s) => s.open);
  const notify = useUiStore((s) => s.notify);
  const collections = useCollectionStore((s) => s.collections);

  if (!history.length) return <p className="p-3 text-xs text-muted">{t('sidebar.noHistory')}</p>;
  return (
    <ul className="min-h-0 flex-1 overflow-auto p-2 text-xs">
      {history.map((h) => (
        <li key={h.id}>
          <button
            type="button"
            className="flex w-full items-center gap-2 rounded px-1 py-1 text-left hover:bg-raised"
            onClick={() => (findRequest(collections, h.request.id) ? open(h.request.id) : notify(t('sidebar.missingRequest'), 'err'))}
          >
            <span className={`w-8 font-semibold ${h.status == null ? 'text-err' : h.status < 400 ? 'text-ok' : 'text-warn'}`}>{h.status ?? 'ERR'}</span>
            <span className="min-w-0 flex-1 truncate">{h.request.name}</span>
            <span className="text-muted">{new Date(h.at).toLocaleTimeString(getLocale())}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}
