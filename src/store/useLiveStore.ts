import { create } from 'zustand';
import { decodeSocketIo, socketIoUrl } from '../core/socketio';
import type { KeyValue, LiveEvent } from '../core/types';
import { api } from '../services/tauriApi';

export type LiveStatus = 'idle' | 'connecting' | 'open' | 'closed';
/** Tope por conexión: un stream ruidoso no debe llenar la memoria. */
const MAX_EVENTS = 2000;

interface LiveState {
  logs: Record<string, LiveEvent[]>;
  status: Record<string, LiveStatus>;
  connect: (id: string, url: string, headers: KeyValue[], socketIo: boolean) => Promise<void>;
  send: (id: string, text: string) => Promise<void>;
  close: (id: string) => void;
  clear: (id: string) => void;
}

const socketIoIds = new Set<string>();
let listening: Promise<unknown> | null = null;

export const useLiveStore = create<LiveState>((set) => {
  const push = (e: LiveEvent) => set((s) => ({ logs: { ...s.logs, [e.id]: [...(s.logs[e.id] ?? []), e].slice(-MAX_EVENTS) } }));
  const onEvent = (e: LiveEvent) => {
    if (e.kind === 'open') set((s) => ({ status: { ...s.status, [e.id]: 'open' } }));
    if (e.kind === 'close') set((s) => ({ status: { ...s.status, [e.id]: 'closed' } }));
    if (socketIoIds.has(e.id) && e.kind === 'in') {
      const packet = decodeSocketIo(e.data);
      // Engine.IO: al abrir hay que unirse al namespace por defecto, y responder cada ping con un pong.
      if (packet.type === 'open') void api.wsSend(e.id, '40');
      if (packet.type === 'ping') return void api.wsSend(e.id, '3');
    }
    push(e);
  };

  return {
    logs: {},
    status: {},
    connect: async (id, url, headers, socketIo) => {
      listening ??= api.onLiveEvent(onEvent);
      await listening;
      if (socketIo) socketIoIds.add(id);
      else socketIoIds.delete(id);
      set((s) => ({ status: { ...s.status, [id]: 'connecting' } }));
      try {
        await api.wsConnect(id, socketIo ? socketIoUrl(url) : url, headers);
      } catch (error) {
        set((s) => ({ status: { ...s.status, [id]: 'closed' } }));
        throw error;
      }
    },
    send: async (id, text) => {
      await api.wsSend(id, text);
      push({ id, kind: 'out', data: text, binary: false, at: Date.now() });
    },
    close: (id) => void api.wsClose(id),
    clear: (id) => set((s) => ({ logs: { ...s.logs, [id]: [] } })),
  };
});
