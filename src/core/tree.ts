import type { ApiRequest, Auth, Collection, Folder } from './types';

/** Ruta desde la colección hasta el nodo que contiene `requestId` (colección primero). */
export function pathToRequest(root: Folder, requestId: string): Folder[] | null {
  if (root.requests.some((r) => r.id === requestId)) return [root];
  for (const child of root.folders) {
    const path = pathToRequest(child, requestId);
    if (path) return [root, ...path];
  }
  return null;
}

export function findRequest(collections: Collection[], requestId: string): { request: ApiRequest; collection: Collection; path: Folder[] } | null {
  for (const collection of collections) {
    const path = pathToRequest(collection, requestId);
    if (path) {
      const request = path[path.length - 1].requests.find((r) => r.id === requestId)!;
      return { request, collection, path };
    }
  }
  return null;
}

/** Cadena de auth heredable: carpeta más cercana → colección (lo que espera Rust). */
export function inheritedAuth(collections: Collection[], requestId: string): Auth[] {
  const found = findRequest(collections, requestId);
  return found ? found.path.map((f) => f.auth).reverse() : [];
}

/** Aplica `fn` al nodo `id` (carpeta o colección) devolviendo un árbol nuevo. */
export function updateFolder(root: Folder, id: string, fn: (f: Folder) => Folder): Folder {
  if (root.id === id) return fn(root);
  return { ...root, folders: root.folders.map((f) => updateFolder(f, id, fn)) };
}

export function updateRequestInTree(root: Folder, request: ApiRequest): Folder {
  return {
    ...root,
    requests: root.requests.map((r) => (r.id === request.id ? request : r)),
    folders: root.folders.map((f) => updateRequestInTree(f, request)),
  };
}

export function removeFromTree(root: Folder, id: string): Folder {
  return {
    ...root,
    requests: root.requests.filter((r) => r.id !== id),
    folders: root.folders.filter((f) => f.id !== id).map((f) => removeFromTree(f, id)),
  };
}

export function allRequests(root: Folder): ApiRequest[] {
  return [...root.requests, ...root.folders.flatMap(allRequests)];
}

export function containsNode(root: Folder, id: string): boolean {
  return root.id === id || root.requests.some((r) => r.id === id) || root.folders.some((f) => containsNode(f, id));
}
