import type { ApiRequest, Auth, Collection, Environment, Flow, Folder } from './types';

const HIDDEN = '•••';
const SECRET_HEADER = /^(authorization|proxy-authorization|cookie|set-cookie|x-api-key|api-key|x-auth-token)$/i;
const SECRET_NAME = /(pass|secret|token|key|auth|cookie|session|credential|private)/i;

/** Un valor literal se oculta; una referencia `{{variable}}` se deja porque no expone nada. */
export const mask = (value: string) => (/^\s*\{\{[^}]+\}\}\s*$/.test(value) || value === '' ? value : HIDDEN);

function authText(auth: Auth): string {
  switch (auth.type) {
    case 'inherit':
      return 'heredada de la carpeta';
    case 'none':
      return 'sin auth';
    case 'bearer':
      return `Bearer ${mask(auth.token)}`;
    case 'apiKey':
      return `API key «${auth.key}» en ${auth.location === 'header' ? 'header' : 'query'} = ${mask(auth.value)}`;
    case 'basic':
      return `Basic (usuario ${mask(auth.username)}, clave ${HIDDEN})`;
    case 'oauth2':
      return `OAuth2 client credentials (token: ${auth.tokenUrl}, client_id ${mask(auth.clientId)}, scope «${auth.scope}»)`;
    case 'wsSecurity':
      return `WS-Security UsernameToken (usuario ${mask(auth.username)})`;
    case 'digest':
      return `Digest (usuario ${mask(auth.username)}, clave ${HIDDEN})`;
    case 'awsSigV4':
      return `AWS Signature v4 (región ${auth.region}, servicio ${auth.service}, access key ${mask(auth.accessKey)}, secreto ${HIDDEN})`;
    case 'jwt':
      return `JWT ${auth.algorithm} firmado al enviar (secreto ${HIDDEN}), como Bearer`;
  }
}

function requestText(r: ApiRequest, depth: number): string {
  const h = '#'.repeat(Math.min(depth, 6));
  const target = r.protocol === 'grpc' && r.grpc ? `${r.url} ${r.grpc.service}/${r.grpc.method}` : `${r.protocol === 'rest' ? r.method.toUpperCase() : r.protocol.toUpperCase()} ${r.url}`;
  const lines = [`${h} ${r.name}`, '', `- **Llamada:** \`${target}\``, `- **Auth:** ${authText(r.auth)}`];
  const headers = r.headers.filter((x) => x.enabled && x.key);
  if (headers.length) lines.push(`- **Headers:** ${headers.map((x) => `\`${x.key}: ${SECRET_HEADER.test(x.key) ? mask(x.value) : x.value}\``).join(', ')}`);
  const query = r.query.filter((x) => x.enabled && x.key);
  if (query.length) lines.push(`- **Query:** ${query.map((x) => `\`${x.key}=${SECRET_NAME.test(x.key) ? mask(x.value) : x.value}\``).join(', ')}`);
  if (r.soap?.action) lines.push(`- **SOAPAction:** \`${r.soap.action}\` (SOAP ${r.soap.version})`);
  if (r.assertions.length)
    lines.push(
      `- **Se espera:** ${r.assertions
        .map((a) => (a.type === 'statusEquals' ? `status ${a.expected}` : a.type === 'timeBelow' ? `< ${a.ms} ms` : a.type === 'fieldNotNull' ? `\`${a.path}\` no nulo` : `cuerpo contiene «${a.text}»`))
        .join('; ')}`,
    );
  if (r.extractors.length) lines.push(`- **Guarda en variables:** ${r.extractors.map((e) => `\`{{${e.variable}}}\` ← ${e.source} \`${e.path}\``).join(', ')}`);
  const body = r.protocol === 'graphql' ? r.graphql?.query : r.protocol === 'grpc' ? r.grpc?.message : r.body.type !== 'none' && r.body.type !== 'form' ? r.body.content : '';
  // El cuerpo puede traer credenciales literales: solo se incluye si no menciona campos sensibles.
  if (body?.trim() && !SECRET_NAME.test(body)) lines.push('', '```' + (r.protocol === 'graphql' ? 'graphql' : r.body.type === 'xml' ? 'xml' : 'json'), body.trim(), '```');
  return lines.join('\n');
}

function folderText(folder: Folder, depth: number): string {
  const parts = [`${'#'.repeat(Math.min(depth, 6))} ${folder.name}`];
  if (folder.auth.type !== 'inherit') parts.push(`Auth para todo su contenido: ${authText(folder.auth)}`);
  parts.push(...folder.requests.map((r) => requestText(r, depth + 1)), ...folder.folders.map((f) => folderText(f, depth + 1)));
  return parts.join('\n\n');
}

/** Documento Markdown con las APIs del workspace, pensado para dárselo a un agente de IA (sin secretos). */
export function buildAgentContext(collections: Collection[], environments: Environment[], flows: Flow[]): string {
  const out = [
    '# Contexto de APIs (generado por KronoREQ)',
    '',
    'Describe las APIs de este workspace para que un agente de IA pueda llamarlas, probarlas o escribir código contra ellas.',
    `Los valores secretos aparecen como \`${HIDDEN}\`; \`{{variable}}\` es una variable de entorno que se reemplaza al enviar.`,
  ];
  if (environments.length) {
    out.push('', '## Entornos y variables');
    for (const e of environments) out.push(`- **${e.name}:** ${e.variables.filter((v) => v.enabled && v.key).map((v) => `\`{{${v.key}}}\``).join(', ') || 'sin variables'}`);
  }
  for (const c of collections) out.push('', folderText(c, 2));
  if (flows.length) {
    out.push('', '## Flujos (secuencias de requests)');
    for (const f of flows) out.push(`- **${f.name}:** ${f.steps.map((s, i) => `${i + 1}. ${s.request.name}`).join(' → ') || 'sin pasos'}`);
  }
  return out.join('\n') + '\n';
}
