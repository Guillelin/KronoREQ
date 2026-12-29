// Cliente MCP (Model Context Protocol) sobre «Streamable HTTP»: JSON-RPC por POST; la respuesta llega como JSON o como SSE.
import { sample } from './importers';

export const MCP_PROTOCOL_VERSION = '2025-06-18';

export interface McpTool {
  name: string;
  description?: string;
  inputSchema?: unknown;
}

export const rpc = (id: number | null, method: string, params?: unknown) => JSON.stringify({ jsonrpc: '2.0', ...(id === null ? {} : { id }), method, ...(params === undefined ? {} : { params }) });

/** Saca el mensaje JSON-RPC con ese id del cuerpo: JSON directo o eventos SSE («data: {...}»). */
export function readRpc(body: string, id: number): { result?: unknown; error?: { code: number; message: string } } | null {
  const candidates: string[] = [];
  if (/^\s*[[{]/.test(body)) candidates.push(body);
  // SSE: un evento puede tener varias líneas data: que se unen con \n.
  for (const event of body.split(/\r?\n\r?\n/)) {
    const data = event.split(/\r?\n/).filter((l) => l.startsWith('data:')).map((l) => l.slice(5).replace(/^ /, '')).join('\n');
    if (data) candidates.push(data);
  }
  for (const text of candidates) {
    try {
      const parsed = JSON.parse(text);
      const match = (Array.isArray(parsed) ? parsed : [parsed]).find((m) => m && m.id === id);
      if (match) return match;
    } catch {
      // No era JSON: se prueba el siguiente.
    }
  }
  return null;
}

/** Argumentos de ejemplo según el inputSchema de la herramienta. */
export const sampleArgs = (tool: McpTool) => JSON.stringify(sample(tool.inputSchema, tool.inputSchema) ?? {}, null, 2);
