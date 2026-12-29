// Convierte formatos de otras herramientas (cURL, Postman, OpenAPI/Swagger, HAR, Insomnia, Bruno)
// a colecciones y entornos de KronoREQ. Funciones puras: sin i18n ni stores, para poder probarlas en Node.
import type { ApiRequest, Auth, Body, Collection, Environment, Folder, KeyValue } from './types';

export type ImportFormat = 'curl' | 'postman' | 'postmanEnv' | 'openapi' | 'swagger' | 'har' | 'insomnia' | 'bruno';

export interface ImportResult {
  format: ImportFormat;
  collections: Collection[];
  environments: Environment[];
  /** Lo que no se pudo traer tal cual: la UI arma la frase en el idioma del usuario. */
  warnings: ImportWarning[];
}

export interface ImportWarning {
  kind: 'scripts' | 'files' | 'unsupported';
  item: string;
}

export const FORMAT_NAME: Record<ImportFormat, string> = {
  curl: 'cURL',
  postman: 'Postman',
  postmanEnv: 'Postman',
  openapi: 'OpenAPI',
  swagger: 'Swagger',
  har: 'HAR',
  insomnia: 'Insomnia',
  bruno: 'Bruno',
};

/* eslint-disable @typescript-eslint/no-explicit-any */
type Json = any;

const id = () => crypto.randomUUID();
const kv = (key: unknown, value: unknown, enabled = true): KeyValue => ({ key: String(key ?? ''), value: value == null ? '' : String(value), enabled });

function request(name: string, method: string, url: string, extra: Partial<ApiRequest> = {}): ApiRequest {
  return {
    id: id(),
    name: name || url || 'Request',
    protocol: 'rest',
    method: (method || 'GET').toUpperCase(),
    url,
    headers: [],
    query: [],
    body: { type: 'none' },
    auth: { type: 'inherit' },
    extractors: [],
    assertions: [],
    ...extra,
  };
}

const folder = (name: string, auth: Auth = { type: 'inherit' }): Folder => ({ id: id(), name, auth, folders: [], requests: [] });

/** El cuerpo según el Content-Type: JSON y XML tienen editor propio; el resto va como texto. */
function bodyFor(text: string | undefined, contentType = ''): Body {
  if (!text) return { type: 'none' };
  if (/json/i.test(contentType) || (!contentType && /^\s*[[{]/.test(text))) return { type: 'json', content: text };
  if (/xml/i.test(contentType)) return { type: 'xml', content: text };
  return { type: 'raw', content: text };
}

const headerValue = (headers: KeyValue[], name: string) => headers.find((h) => h.key.toLowerCase() === name.toLowerCase())?.value ?? '';

/** Separa la query de la URL en pares editables. */
function splitUrl(raw: string): { url: string; query: KeyValue[] } {
  const at = raw.indexOf('?');
  if (at < 0) return { url: raw, query: [] };
  const query = raw
    .slice(at + 1)
    .split('&')
    .filter(Boolean)
    .map((pair) => {
      const eq = pair.indexOf('=');
      const [k, v] = eq < 0 ? [pair, ''] : [pair.slice(0, eq), pair.slice(eq + 1)];
      return kv(safeDecode(k), safeDecode(v));
    });
  return { url: raw.slice(0, at), query };
}

function safeDecode(s: string) {
  try {
    return decodeURIComponent(s.replace(/\+/g, ' '));
  } catch {
    return s;
  }
}

// ───────────────────────────── cURL ─────────────────────────────

/** Divide una línea de shell respetando comillas simples, dobles, $'…' y las continuaciones con «\». */
function shellWords(input: string): string[] {
  const words: string[] = [];
  let current = '';
  let started = false;
  const text = input.replace(/\\\r?\n/g, ' ').replace(/\^\r?\n/g, ' ');
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === "'" || (c === '$' && text[i + 1] === "'")) {
      if (c === '$') i++;
      const end = text.indexOf("'", i + 1);
      current += text.slice(i + 1, end < 0 ? undefined : end);
      i = end < 0 ? text.length : end;
      started = true;
    } else if (c === '"') {
      i++;
      while (i < text.length && text[i] !== '"') {
        if (text[i] === '\\' && i + 1 < text.length && '"\\$`'.includes(text[i + 1])) i++;
        current += text[i++];
      }
      started = true;
    } else if (c === '\\' && i + 1 < text.length) {
      current += text[++i];
      started = true;
    } else if (/\s/.test(c)) {
      if (started) words.push(current);
      current = '';
      started = false;
    } else {
      current += c;
      started = true;
    }
  }
  if (started) words.push(current);
  return words;
}

export const looksLikeCurl = (text: string) => /^\s*curl(\.exe)?\s/i.test(text);

export function parseCurl(command: string): ApiRequest {
  const words = shellWords(command.trim());
  if (!/^curl(\.exe)?$/i.test(words[0] ?? '')) throw new Error('El texto no empieza con curl');
  let method = '';
  let url = '';
  let user = '';
  let asQuery = false;
  const headers: KeyValue[] = [];
  const data: string[] = [];
  const form: KeyValue[] = [];
  // Opciones que llevan un valor que no nos interesa.
  const skipValue = new Set(['-o', '--output', '-m', '--max-time', '--connect-timeout', '-w', '--write-out', '--retry', '-x', '--proxy', '--cacert', '--cert', '--key', '-c', '--cookie-jar', '-T', '--upload-file', '--resolve']);
  for (let i = 1; i < words.length; i++) {
    const w = words[i];
    const next = () => words[++i] ?? '';
    // -XPOST, -HAccept:x y --flag=valor también son válidos en curl.
    const short = /^-[XHdFubAe]./.test(w) && !w.startsWith('--') ? [w.slice(0, 2), w.slice(2)] as const : null;
    const long = w.startsWith('--') && w.includes('=') ? [w.slice(0, w.indexOf('=')), w.slice(w.indexOf('=') + 1)] as const : null;
    const [flag, inline]: [string, string | undefined] = short ? [short[0], short[1]] : long ? [long[0], long[1]] : [w, undefined];
    const value = () => inline ?? next();
    switch (flag) {
      case '-X': case '--request': method = value(); break;
      case '-H': case '--header': {
        const h = value();
        const colon = h.indexOf(':');
        if (colon > 0) headers.push(kv(h.slice(0, colon).trim(), h.slice(colon + 1).trim()));
        break;
      }
      case '-d': case '--data': case '--data-raw': case '--data-binary': case '--data-ascii': case '--data-urlencode': case '--json':
        data.push(value());
        if (flag === '--json' && !headerValue(headers, 'content-type')) headers.push(kv('Content-Type', 'application/json'));
        break;
      case '-F': case '--form': case '--form-string': {
        const f = value();
        const eq = f.indexOf('=');
        const v = eq < 0 ? '' : f.slice(eq + 1);
        // -F campo=@ruta adjunta un archivo (con --form-string el @ es literal).
        const isFile = flag !== '--form-string' && v.startsWith('@');
        form.push({ ...kv(eq < 0 ? f : f.slice(0, eq), isFile ? v.slice(1).split(';')[0] : v), ...(isFile && { file: true }) });
        break;
      }
      case '-u': case '--user': user = value(); break;
      case '-A': case '--user-agent': headers.push(kv('User-Agent', value())); break;
      case '-e': case '--referer': headers.push(kv('Referer', value())); break;
      case '-b': case '--cookie': headers.push(kv('Cookie', value())); break;
      case '-G': case '--get': asQuery = true; break;
      case '-I': case '--head': method = 'HEAD'; break;
      case '--url': url = value(); break;
      default:
        if (skipValue.has(flag)) {
          if (inline === undefined) i++;
        } else if (!flag.startsWith('-') && !url) url = flag;
    }
  }
  if (!url) throw new Error('No encontré la URL en el comando curl');
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(url) && !url.startsWith('{{')) url = `http://${url}`;
  const split = splitUrl(url);
  const req = request(split.url.replace(/^https?:\/\//, '').slice(0, 60), method || (data.length || form.length ? (asQuery ? 'GET' : 'POST') : 'GET'), split.url, { headers, query: split.query });
  if (asQuery) req.query.push(...data.flatMap((d) => splitUrl(`?${d}`).query));
  else if (form.length) req.body = { type: 'form', content: form };
  else if (data.length) req.body = bodyFor(data.join('&'), headerValue(headers, 'content-type'));
  if (user) {
    const colon = user.indexOf(':');
    req.auth = { type: 'basic', username: colon < 0 ? user : user.slice(0, colon), password: colon < 0 ? '' : user.slice(colon + 1) };
  }
  return req;
}

// ───────────────────────────── Postman ─────────────────────────────

function postmanAuth(auth: Json): Auth {
  if (!auth) return { type: 'inherit' };
  const get = (key: string) => {
    const list = auth[auth.type];
    if (Array.isArray(list)) return String(list.find((e: Json) => e.key === key)?.value ?? '');
    return String(list?.[key] ?? '');
  };
  switch (auth.type) {
    case 'noauth': return { type: 'none' };
    case 'bearer': return { type: 'bearer', token: get('token') };
    case 'basic': return { type: 'basic', username: get('username'), password: get('password') };
    case 'apikey': return { type: 'apiKey', key: get('key') || 'X-API-Key', value: get('value'), location: get('in') === 'query' ? 'query' : 'header' };
    case 'oauth2': return { type: 'oauth2', tokenUrl: get('accessTokenUrl'), clientId: get('clientId'), clientSecret: get('clientSecret'), scope: get('scope') };
    case 'digest': return { type: 'digest', username: get('username'), password: get('password') };
    case 'awsv4': return { type: 'awsSigV4', accessKey: get('accessKey'), secretKey: get('secretKey'), sessionToken: get('sessionToken'), region: get('region') || 'us-east-1', service: get('service') || 'execute-api' };
    case 'jwt': {
      const algorithm = get('algorithm');
      return /^HS(256|384|512)$/.test(algorithm) ? { type: 'jwt', algorithm: algorithm as 'HS256', secret: get('secret'), payload: get('payload') || '{}' } : { type: 'inherit' };
    }
    default: return { type: 'inherit' };
  }
}

function postmanRequest(item: Json, warnings: ImportWarning[]): ApiRequest {
  const r = typeof item.request === 'string' ? { url: item.request, method: 'GET' } : (item.request ?? {});
  const rawUrl = typeof r.url === 'string' ? r.url : (r.url?.raw ?? '');
  const split = splitUrl(rawUrl);
  const query = Array.isArray(r.url?.query) ? r.url.query.map((q: Json) => kv(q.key, q.value, !q.disabled)) : split.query;
  const headers: KeyValue[] = (Array.isArray(r.header) ? r.header : []).map((h: Json) => kv(h.key, h.value, !h.disabled));
  const req = request(item.name, r.method, split.url, { headers, query, auth: postmanAuth(r.auth) });
  const body = r.body ?? {};
  switch (body.mode) {
    case 'raw': {
      const lang = body.options?.raw?.language;
      req.body = bodyFor(body.raw, lang === 'json' ? 'json' : lang === 'xml' ? 'xml' : headerValue(headers, 'content-type'));
      break;
    }
    case 'formdata':
      req.body = { type: 'form', content: (body.formdata ?? []).map((f: Json) => (f.type === 'file' ? { ...kv(f.key, [].concat(f.src ?? [])[0] ?? '', !f.disabled), file: true } : kv(f.key, f.value, !f.disabled))) };
      if ((body.formdata ?? []).some((f: Json) => f.type === 'file' && !f.src)) warnings.push({ kind: 'files', item: req.name });
      break;
    case 'urlencoded': {
      const pairs = (body.urlencoded ?? []).filter((f: Json) => !f.disabled).map((f: Json) => `${encodeURIComponent(f.key)}=${encodeURIComponent(f.value ?? '')}`);
      req.body = { type: 'raw', content: pairs.join('&') };
      if (!headerValue(headers, 'content-type')) req.headers.push(kv('Content-Type', 'application/x-www-form-urlencoded'));
      break;
    }
    case 'graphql':
      req.protocol = 'graphql';
      req.method = 'POST';
      req.graphql = { query: body.graphql?.query ?? '', variables: body.graphql?.variables || '{}' };
      break;
  }
  return req;
}

function hasScripts(item: Json) {
  return (item.event ?? []).some((e: Json) => [].concat(e.script?.exec ?? []).join('').trim());
}

function postmanFolder(items: Json[], into: Folder, warnings: ImportWarning[]) {
  for (const item of items ?? []) {
    if (hasScripts(item)) warnings.push({ kind: 'scripts', item: item.name });
    if (Array.isArray(item.item)) {
      const sub = folder(item.name, postmanAuth(item.auth));
      postmanFolder(item.item, sub, warnings);
      into.folders.push(sub);
    } else {
      into.requests.push(postmanRequest(item, warnings));
    }
  }
}

function fromPostmanV2(json: Json): ImportResult {
  const warnings: ImportWarning[] = [];
  const root = folder(json.info?.name ?? 'Postman', json.auth ? postmanAuth(json.auth) : { type: 'none' });
  if (hasScripts(json)) warnings.push({ kind: 'scripts', item: root.name });
  postmanFolder(json.item, root, warnings);
  const variables = (json.variable ?? []).map((v: Json) => kv(v.key, v.value, !v.disabled));
  const environments = variables.length ? [{ id: id(), name: `${root.name} (variables)`, variables }] : [];
  return { format: 'postman', collections: [root], environments, warnings };
}

/** Formato antiguo v1: lista plana de requests y carpetas que las referencian por id. */
function fromPostmanV1(json: Json): ImportResult {
  const root = folder(json.name ?? 'Postman', { type: 'none' });
  const byId = new Map<string, ApiRequest>();
  for (const r of json.requests ?? []) {
    const headers = String(r.headers ?? '')
      .split('\n')
      .map((line: string) => line.split(/:(.*)/s))
      .filter(([k]: string[]) => k?.trim())
      .map(([k, v]: string[]) => kv(k.trim(), (v ?? '').trim()));
    const split = splitUrl(r.url ?? '');
    const req = request(r.name, r.method, split.url, { headers, query: split.query });
    if (r.dataMode === 'raw') req.body = bodyFor(r.rawModeData, headerValue(headers, 'content-type'));
    if (r.dataMode === 'params' && Array.isArray(r.data)) req.body = { type: 'form', content: r.data.map((d: Json) => kv(d.key, d.value, d.enabled !== false)) };
    byId.set(r.id, req);
  }
  const used = new Set<string>();
  for (const f of json.folders ?? []) {
    const sub = folder(f.name);
    for (const rid of f.order ?? []) {
      const r = byId.get(rid);
      if (r) (sub.requests.push(r), used.add(rid));
    }
    root.folders.push(sub);
  }
  for (const [rid, r] of byId) if (!used.has(rid)) root.requests.push(r);
  return { format: 'postman', collections: [root], environments: [], warnings: [] };
}

// ───────────────────────────── OpenAPI / Swagger ─────────────────────────────

function resolveRef(doc: Json, node: Json, depth = 0): Json {
  if (!node || typeof node !== 'object' || depth > 20) return node;
  if (typeof node.$ref === 'string' && node.$ref.startsWith('#/')) {
    const target = node.$ref
      .slice(2)
      .split('/')
      .reduce((o: Json, key: string) => o?.[key.replace(/~1/g, '/').replace(/~0/g, '~')], doc);
    return resolveRef(doc, target, depth + 1);
  }
  return node;
}

/** Un ejemplo plausible a partir del esquema (usa example/default/enum si los hay). */
export function sample(doc: Json, schema: Json, depth = 0): unknown {
  const s = resolveRef(doc, schema);
  if (!s || depth > 6) return null;
  if (s.example !== undefined) return s.example;
  if (s.default !== undefined) return s.default;
  if (Array.isArray(s.enum) && s.enum.length) return s.enum[0];
  const all = s.allOf ?? s.oneOf ?? s.anyOf;
  if (Array.isArray(all)) {
    const parts = (s.allOf ? all : all.slice(0, 1)).map((p: Json) => sample(doc, p, depth + 1));
    return parts.every((p: unknown) => p && typeof p === 'object' && !Array.isArray(p)) ? Object.assign({}, ...parts) : parts[0];
  }
  const type = Array.isArray(s.type) ? s.type[0] : s.type ?? (s.properties ? 'object' : undefined);
  switch (type) {
    case 'object':
      return Object.fromEntries(Object.entries(s.properties ?? {}).map(([k, v]) => [k, sample(doc, v, depth + 1)]));
    case 'array':
      return [sample(doc, s.items, depth + 1)];
    case 'integer':
    case 'number':
      return 0;
    case 'boolean':
      return false;
    case 'string':
      return s.format === 'date-time' ? new Date(0).toISOString() : s.format === 'uuid' ? '00000000-0000-0000-0000-000000000000' : '';
    default:
      return null;
  }
}

function openapiAuth(doc: Json, schemes: Json, security: Json): Auth {
  const name = Object.keys(security?.[0] ?? {})[0];
  const s = name ? resolveRef(doc, schemes?.[name]) : null;
  if (!s) return { type: 'none' };
  if ((s.type === 'http' && s.scheme?.toLowerCase() === 'bearer') || s.type === 'openIdConnect') return { type: 'bearer', token: '{{token}}' };
  if ((s.type === 'http' && s.scheme?.toLowerCase() === 'basic') || s.type === 'basic') return { type: 'basic', username: '{{username}}', password: '{{password}}' };
  if (s.type === 'apiKey' && s.in !== 'cookie') return { type: 'apiKey', key: s.name, value: '{{apiKey}}', location: s.in === 'query' ? 'query' : 'header' };
  if (s.type === 'oauth2') {
    const flow = s.flows?.clientCredentials ?? (s.flow === 'application' ? s : null);
    if (flow) return { type: 'oauth2', tokenUrl: flow.tokenUrl ?? '', clientId: '{{clientId}}', clientSecret: '{{clientSecret}}', scope: Object.keys(flow.scopes ?? {}).join(' ') };
    return { type: 'bearer', token: '{{token}}' };
  }
  return { type: 'none' };
}

const METHODS = ['get', 'post', 'put', 'patch', 'delete', 'head', 'options'];

function fromOpenApi(doc: Json): ImportResult {
  const swagger = typeof doc.swagger === 'string';
  const title = doc.info?.title ?? 'API';
  const baseUrl = swagger
    ? `${(doc.schemes ?? ['https'])[0]}://${doc.host ?? 'localhost'}${doc.basePath ?? ''}`.replace(/\/$/, '')
    : String(doc.servers?.[0]?.url ?? '').replace(/\{(\w+)\}/g, (_: string, v: string) => doc.servers[0].variables?.[v]?.default ?? v).replace(/\/$/, '');
  const schemes = swagger ? doc.securityDefinitions : doc.components?.securitySchemes;
  const root = folder(title, openapiAuth(doc, schemes, doc.security));
  const byTag = new Map<string, Folder>();
  const vars = new Map<string, string>([['baseUrl', baseUrl]]);
  const authVars = JSON.stringify(root.auth).match(/\{\{(\w+)\}\}/g) ?? [];
  authVars.forEach((v) => vars.set(v.slice(2, -2), ''));

  for (const [path, rawItem] of Object.entries<Json>(doc.paths ?? {})) {
    const item = resolveRef(doc, rawItem);
    for (const method of METHODS) {
      const op = item?.[method];
      if (!op) continue;
      const params = [...(item.parameters ?? []), ...(op.parameters ?? [])].map((p: Json) => resolveRef(doc, p));
      const url = `{{baseUrl}}${path.replace(/\{(\w+)\}/g, (_, p) => (vars.has(p) || vars.set(p, ''), `{{${p}}}`))}`;
      const value = (p: Json) => String(p.example ?? p.schema?.example ?? p.default ?? p.schema?.default ?? '');
      const req = request(op.summary || op.operationId || `${method.toUpperCase()} ${path}`, method, url, {
        query: params.filter((p) => p.in === 'query').map((p) => kv(p.name, value(p), !!p.required)),
        headers: params.filter((p) => p.in === 'header').map((p) => kv(p.name, value(p))),
      });
      if (op.security) req.auth = op.security.length === 0 ? { type: 'none' } : openapiAuth(doc, schemes, op.security);
      if (swagger) {
        const body = params.find((p) => p.in === 'body');
        const form = params.filter((p) => p.in === 'formData');
        if (body) req.body = { type: 'json', content: JSON.stringify(sample(doc, body.schema), null, 2) };
        else if (form.length) req.body = { type: 'form', content: form.map((p) => kv(p.name, value(p))) };
      } else {
        const content = resolveRef(doc, op.requestBody)?.content ?? {};
        const type = Object.keys(content).find((c) => /json/.test(c)) ?? Object.keys(content)[0];
        if (type) {
          const media = content[type];
          const example = media.example ?? Object.values<Json>(media.examples ?? {}).map((e) => resolveRef(doc, e)?.value)[0] ?? sample(doc, media.schema);
          if (/json/.test(type)) req.body = { type: 'json', content: JSON.stringify(example, null, 2) };
          else if (/form/.test(type)) req.body = { type: 'form', content: Object.entries((example as object) ?? {}).map(([k, v]) => kv(k, typeof v === 'object' ? JSON.stringify(v) : v)) };
          else req.body = bodyFor(typeof example === 'string' ? example : '', type);
          if (!/form-data/.test(type)) req.headers.push(kv('Content-Type', type));
        }
      }
      if (op.responses?.['200'] || op.responses?.['201']) req.assertions.push({ type: 'statusEquals', expected: op.responses['200'] ? 200 : 201 });
      const tag = op.tags?.[0];
      if (tag) {
        if (!byTag.has(tag)) byTag.set(tag, folder(tag));
        byTag.get(tag)!.requests.push(req);
      } else root.requests.push(req);
    }
  }
  root.folders = [...byTag.values()];
  const environments = [{ id: id(), name: title, variables: [...vars].map(([k, v]) => kv(k, v)) }];
  return { format: swagger ? 'swagger' : 'openapi', collections: [root], environments, warnings: [] };
}

// ───────────────────────────── HAR ─────────────────────────────

function fromHar(json: Json): ImportResult {
  const root = folder(json.log?.pages?.[0]?.title || 'HAR', { type: 'none' });
  for (const entry of json.log?.entries ?? []) {
    const r = entry.request ?? {};
    const split = splitUrl(r.url ?? '');
    const headers = (r.headers ?? []).filter((h: Json) => !String(h.name).startsWith(':')).map((h: Json) => kv(h.name, h.value));
    const req = request(`${r.method} ${split.url.replace(/^https?:\/\/[^/]+/, '') || '/'}`, r.method, split.url, { headers, query: split.query });
    const post = r.postData;
    if (post?.params?.length && /multipart/.test(post.mimeType ?? '')) req.body = { type: 'form', content: post.params.map((p: Json) => kv(p.name, p.value)) };
    else if (post?.text) req.body = bodyFor(post.text, post.mimeType);
    root.requests.push(req);
  }
  return { format: 'har', collections: [root], environments: [], warnings: [] };
}

// ───────────────────────────── Insomnia ─────────────────────────────

/** Insomnia escribe las variables como {{ _.nombre }}. */
const insomniaVars = (s: unknown) => String(s ?? '').replace(/\{\{\s*_\.([\w.-]+)\s*\}\}/g, '{{$1}}');

function insomniaAuth(a: Json): Auth {
  switch (a?.type) {
    case 'bearer': return { type: 'bearer', token: insomniaVars(a.token) };
    case 'basic': return { type: 'basic', username: insomniaVars(a.username), password: insomniaVars(a.password) };
    case 'apikey': return { type: 'apiKey', key: a.key || 'X-API-Key', value: insomniaVars(a.value), location: a.addTo === 'queryParams' ? 'query' : 'header' };
    case 'oauth2': return { type: 'oauth2', tokenUrl: insomniaVars(a.accessTokenUrl), clientId: insomniaVars(a.clientId), clientSecret: insomniaVars(a.clientSecret), scope: insomniaVars(a.scope) };
    case 'digest': return { type: 'digest', username: insomniaVars(a.username), password: insomniaVars(a.password) };
    case 'iam': return { type: 'awsSigV4', accessKey: insomniaVars(a.accessKeyId), secretKey: insomniaVars(a.secretAccessKey), sessionToken: insomniaVars(a.sessionToken), region: insomniaVars(a.region) || 'us-east-1', service: insomniaVars(a.service) || 'execute-api' };
    case 'none': return { type: 'none' };
    default: return { type: 'inherit' };
  }
}

function fromInsomnia(json: Json): ImportResult {
  const resources: Json[] = json.resources ?? [];
  const warnings: ImportWarning[] = [];
  const nodes = new Map<string, Folder>();
  const collections: Collection[] = [];
  for (const r of resources.filter((r) => r._type === 'workspace')) {
    const c = folder(r.name, { type: 'none' });
    nodes.set(r._id, c);
    collections.push(c);
  }
  const groups = resources.filter((r) => r._type === 'request_group');
  // Los grupos pueden venir antes que su padre: se insertan en pasadas hasta que no quede ninguno colgando.
  let pendingGroups = groups;
  while (pendingGroups.length) {
    const rest = pendingGroups.filter((g) => {
      const parent = nodes.get(g.parentId);
      if (!parent) return true;
      const f = folder(g.name, insomniaAuth(g.authentication));
      nodes.set(g._id, f);
      parent.folders.push(f);
      return false;
    });
    if (rest.length === pendingGroups.length) break;
    pendingGroups = rest;
  }
  const orphanRoot = () => {
    if (!collections.length) collections.push(folder('Insomnia', { type: 'none' }));
    return collections[0];
  };
  for (const r of resources) {
    if (r._type === 'request') {
      const split = splitUrl(insomniaVars(r.url));
      const headers = (r.headers ?? []).map((h: Json) => kv(h.name, insomniaVars(h.value), !h.disabled));
      const query = [...split.query, ...(r.parameters ?? []).map((p: Json) => kv(p.name, insomniaVars(p.value), !p.disabled))];
      const req = request(r.name, r.method, split.url, { headers, query, auth: insomniaAuth(r.authentication) });
      const body = r.body ?? {};
      if (body.mimeType === 'application/graphql') {
        const gql = JSON.parse(body.text || '{}');
        Object.assign(req, { protocol: 'graphql', method: 'POST', graphql: { query: gql.query ?? '', variables: JSON.stringify(gql.variables ?? {}) } });
      } else if (/multipart/.test(body.mimeType ?? '')) req.body = { type: 'form', content: (body.params ?? []).map((p: Json) => kv(p.name, insomniaVars(p.value), !p.disabled)) };
      else if (body.text) req.body = bodyFor(insomniaVars(body.text), body.mimeType);
      (nodes.get(r.parentId) ?? orphanRoot()).requests.push(req);
    } else if (r._type === 'grpc_request' || r._type === 'websocket_request') {
      warnings.push({ kind: 'unsupported', item: r.name });
    }
  }
  const environments = resources
    .filter((r) => r._type === 'environment' && r.data && Object.keys(r.data).length)
    .map((r) => ({ id: id(), name: r.name, variables: Object.entries<unknown>(r.data).map(([k, v]) => kv(k, typeof v === 'object' ? JSON.stringify(v) : v)) }));
  return { format: 'insomnia', collections, environments, warnings };
}

// ───────────────────────────── Bruno (export JSON) ─────────────────────────────

function brunoAuth(a: Json): Auth {
  switch (a?.mode) {
    case 'none': return { type: 'none' };
    case 'bearer': return { type: 'bearer', token: a.bearer?.token ?? '' };
    case 'basic': return { type: 'basic', username: a.basic?.username ?? '', password: a.basic?.password ?? '' };
    case 'apikey': return { type: 'apiKey', key: a.apikey?.key ?? 'X-API-Key', value: a.apikey?.value ?? '', location: a.apikey?.placement === 'queryparams' ? 'query' : 'header' };
    default: return { type: 'inherit' };
  }
}

function brunoItems(items: Json[], into: Folder) {
  for (const item of items ?? []) {
    if (item.type === 'folder') {
      const f = folder(item.name);
      brunoItems(item.items, f);
      into.folders.push(f);
      continue;
    }
    const r = item.request ?? {};
    const split = splitUrl(r.url ?? '');
    const req = request(item.name, r.method, split.url, {
      headers: (r.headers ?? []).map((h: Json) => kv(h.name, h.value, h.enabled !== false)),
      query: (r.params ?? []).filter((p: Json) => p.type !== 'path').map((p: Json) => kv(p.name, p.value, p.enabled !== false)),
      auth: brunoAuth(r.auth),
    });
    if (!req.query.length) req.query = split.query;
    const b = r.body ?? {};
    if (item.type === 'graphql-request') Object.assign(req, { protocol: 'graphql', method: 'POST', graphql: { query: b.graphql?.query ?? '', variables: b.graphql?.variables || '{}' } });
    else if (b.mode === 'json') req.body = { type: 'json', content: b.json ?? '' };
    else if (b.mode === 'xml') req.body = { type: 'xml', content: b.xml ?? '' };
    else if (b.mode === 'text') req.body = { type: 'raw', content: b.text ?? '' };
    else if (b.mode === 'multipartForm') req.body = { type: 'form', content: (b.multipartForm ?? []).map((f: Json) => kv(f.name, f.value, f.enabled !== false)) };
    into.requests.push(req);
  }
}

function fromBruno(json: Json): ImportResult {
  const root = folder(json.name ?? 'Bruno', { type: 'none' });
  brunoItems(json.items, root);
  const environments = (json.environments ?? []).map((e: Json) => ({ id: id(), name: e.name, variables: (e.variables ?? []).map((v: Json) => kv(v.name, v.value, v.enabled !== false)) }));
  return { format: 'bruno', collections: [root], environments, warnings: [] };
}

// ───────────────────────────── Detección ─────────────────────────────

/** Reconoce el formato por su forma. Devuelve null si es un workspace de KronoREQ u otra cosa. */
export function importData(data: Json): ImportResult | null {
  if (!data || typeof data !== 'object') return null;
  if (typeof data.openapi === 'string' || typeof data.swagger === 'string') return fromOpenApi(data);
  if (String(data.info?.schema ?? '').includes('getpostman.com') || (data.info && Array.isArray(data.item))) return fromPostmanV2(data);
  if (Array.isArray(data.requests) && data.order !== undefined) return fromPostmanV1(data);
  if (Array.isArray(data.values) && (data._postman_variable_scope || data.name)) {
    return { format: 'postmanEnv', collections: [], environments: [{ id: id(), name: data.name ?? 'Postman', variables: data.values.map((v: Json) => kv(v.key, v.value, v.enabled !== false)) }], warnings: [] };
  }
  if (data.log && Array.isArray(data.log.entries)) return fromHar(data);
  if (data._type === 'export' && Array.isArray(data.resources)) return fromInsomnia(data);
  if (Array.isArray(data.items) && data.version && data.name) return fromBruno(data);
  // Exportación completa de datos de Postman: varias colecciones y entornos en un archivo.
  if (Array.isArray(data.collections) && Array.isArray(data.environments)) {
    const parts = [...data.collections, ...data.environments.map((e: Json) => ({ _postman_variable_scope: 'environment', ...e }))].map(importData).filter((r): r is ImportResult => !!r);
    return { format: 'postman', collections: parts.flatMap((p) => p.collections), environments: parts.flatMap((p) => p.environments), warnings: parts.flatMap((p) => p.warnings) };
  }
  return null;
}
