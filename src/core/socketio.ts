// Socket.IO (Engine.IO v4) sobre un WebSocket simple: suficiente para conectar, emitir y escuchar eventos.

/** http(s)://host/ns → ws(s)://host/socket.io/?EIO=4&transport=websocket (respeta un path /socket.io propio). */
export function socketIoUrl(url: string): string {
  const u = new URL(/^[a-z]+:\/\//i.test(url) ? url : `http://${url}`);
  u.protocol = u.protocol === 'https:' || u.protocol === 'wss:' ? 'wss:' : 'ws:';
  if (!/socket\.io\/?$/.test(u.pathname)) u.pathname = '/socket.io/';
  if (!u.pathname.endsWith('/')) u.pathname += '/';
  u.searchParams.set('EIO', '4');
  u.searchParams.set('transport', 'websocket');
  return u.toString();
}

export type SocketIoPacket =
  | { type: 'open' }
  | { type: 'ping' }
  | { type: 'connect'; data: unknown }
  | { type: 'disconnect' }
  | { type: 'event'; event: string; args: unknown[] }
  | { type: 'error'; data: unknown }
  | { type: 'other'; raw: string };

/** Decodifica un frame de texto: 0 open, 2 ping, 40 connect, 41 disconnect, 42 event, 44 error. */
export function decodeSocketIo(raw: string): SocketIoPacket {
  if (raw.startsWith('0')) return { type: 'open' };
  if (raw === '2') return { type: 'ping' };
  const m = raw.match(/^4([0-6])(?:\/[^,]*,)?(\d*)(.*)$/s);
  if (!m) return { type: 'other', raw };
  const payload = (() => {
    try {
      return m[3] ? JSON.parse(m[3]) : undefined;
    } catch {
      return m[3];
    }
  })();
  switch (m[1]) {
    case '0': return { type: 'connect', data: payload };
    case '1': return { type: 'disconnect' };
    case '2': return Array.isArray(payload) ? { type: 'event', event: String(payload[0]), args: payload.slice(1) } : { type: 'other', raw };
    case '4': return { type: 'error', data: payload };
    default: return { type: 'other', raw };
  }
}

/** `data` es el texto del editor: si es JSON válido va como valor; si no, como texto. */
export function encodeSocketIoEvent(event: string, data: string): string {
  let arg: unknown = data;
  try {
    arg = data.trim() ? JSON.parse(data) : undefined;
  } catch {
    arg = data;
  }
  return `42${JSON.stringify(arg === undefined ? [event] : [event, arg])}`;
}
