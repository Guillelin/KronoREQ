import type { Protocol } from '../core/types';
import { t } from '../i18n';
import { useCollectionStore } from '../store/useCollectionStore';
import { useRequestStore } from '../store/useRequestStore';
import { useUiStore } from '../store/useUiStore';

/** Crea una request en la primera colección (o en una nueva) y la abre. */
export function quickRequest(protocol: Protocol, url?: string) {
  const store = useCollectionStore.getState();
  const target = store.collections[0] ?? store.addCollection(t('palette.defaultCollection'));
  const request = store.addRequest(target.id, target.id, protocol);
  if (url) store.updateRequest({ ...request, url, name: url.replace(/^https?:\/\//, '').slice(0, 60) });
  useRequestStore.getState().open(request.id);
  useUiStore.getState().setView('requests');
}
