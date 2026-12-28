import { PROTOCOL_LABEL } from '../../core/factories';
import { findRequest } from '../../core/tree';
import { t } from '../../i18n';
import { useCollectionStore } from '../../store/useCollectionStore';
import { useRequestStore } from '../../store/useRequestStore';

export function TabBar() {
  const { openIds, activeId, open, close } = useRequestStore();
  const collections = useCollectionStore((s) => s.collections);
  const tabs = openIds.map((id) => findRequest(collections, id)?.request).filter((r) => r !== undefined);

  if (!tabs.length) return null;
  return (
    <div role="tablist" aria-label={t('tabbar.open')} className="flex overflow-x-auto border-b border-border bg-panel">
      {tabs.map((r) => (
        <div key={r.id} className={`group flex shrink-0 items-center gap-2 border-r border-border px-3 py-1.5 text-xs ${r.id === activeId ? 'bg-bg text-fg' : 'text-muted'}`}>
          <button type="button" role="tab" aria-selected={r.id === activeId} onClick={() => open(r.id)} className="flex items-center gap-2">
            <span className="text-[10px] font-semibold">{r.protocol === 'rest' ? r.method : PROTOCOL_LABEL[r.protocol]}</span>
            {r.name}
          </button>
          <button type="button" aria-label={t('tabbar.close', { name: r.name })} className="opacity-50 hover:opacity-100" onClick={() => close(r.id)}>×</button>
        </div>
      ))}
    </div>
  );
}
