import { create } from 'zustand';
import { newCollection, newFolder, newRequest } from '../core/factories';
import { containsNode, removeFromTree, updateFolder, updateRequestInTree } from '../core/tree';
import type { ApiRequest, Auth, Collection, Protocol } from '../core/types';
import { api } from '../services/tauriApi';

interface CollectionState {
  collections: Collection[];
  load: () => Promise<void>;
  addCollection: (name: string) => Collection;
  upsertCollection: (collection: Collection) => void;
  addFolder: (collectionId: string, parentId: string, name: string) => void;
  addRequest: (collectionId: string, parentId: string, protocol: Protocol) => ApiRequest;
  updateRequest: (request: ApiRequest) => void;
  rename: (collectionId: string, nodeId: string, name: string) => void;
  setFolderAuth: (collectionId: string, folderId: string, auth: Auth) => void;
  remove: (collectionId: string, nodeId: string) => void;
}

// Autoguardado con debounce: escribir en la URL no debe disparar un INSERT por tecla.
const pending = new Map<string, ReturnType<typeof setTimeout>>();
function persist(collection: Collection) {
  clearTimeout(pending.get(collection.id));
  pending.set(collection.id, setTimeout(() => void api.saveDocument('collection', collection), 400));
}

export const useCollectionStore = create<CollectionState>((set, get) => {
  /** Reemplaza una colección y la persiste. */
  const commit = (collectionId: string, fn: (c: Collection) => Collection) => {
    const collections = get().collections.map((c) => (c.id === collectionId ? fn(c) : c));
    set({ collections });
    const updated = collections.find((c) => c.id === collectionId);
    if (updated) persist(updated);
  };

  return {
    collections: [],
    load: async () => set({ collections: await api.listDocuments<Collection>('collection') }),

    addCollection: (name) => {
      const collection = newCollection(name);
      set({ collections: [...get().collections, collection] });
      persist(collection);
      return collection;
    },

    upsertCollection: (collection) => {
      const exists = get().collections.some((c) => c.id === collection.id);
      set({ collections: exists ? get().collections.map((c) => (c.id === collection.id ? collection : c)) : [...get().collections, collection] });
      persist(collection);
    },

    addFolder: (collectionId, parentId, name) =>
      commit(collectionId, (c) => updateFolder(c, parentId, (f) => ({ ...f, folders: [...f.folders, newFolder(name)] }))),

    addRequest: (collectionId, parentId, protocol) => {
      const request = newRequest(protocol);
      commit(collectionId, (c) => updateFolder(c, parentId, (f) => ({ ...f, requests: [...f.requests, request] })));
      return request;
    },

    updateRequest: (request) => {
      const owner = get().collections.find((c) => containsNode(c, request.id));
      if (owner) commit(owner.id, (c) => updateRequestInTree(c, request));
    },

    rename: (collectionId, nodeId, name) =>
      commit(collectionId, (c) => {
        const renamedFolder = updateFolder(c, nodeId, (f) => ({ ...f, name }));
        const walk = (f: Collection): Collection => ({
          ...f,
          requests: f.requests.map((r) => (r.id === nodeId ? { ...r, name } : r)),
          folders: f.folders.map(walk),
        });
        return walk(renamedFolder);
      }),

    setFolderAuth: (collectionId, folderId, auth) => commit(collectionId, (c) => updateFolder(c, folderId, (f) => ({ ...f, auth }))),

    remove: (collectionId, nodeId) => {
      if (collectionId === nodeId) {
        set({ collections: get().collections.filter((c) => c.id !== nodeId) });
        void api.deleteDocument('collection', nodeId);
        return;
      }
      commit(collectionId, (c) => removeFromTree(c, nodeId));
    },
  };
});
