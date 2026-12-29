// Autoverificación de la lógica pura del frontend (importadores y generación de código).
// Ejecuta: npm run test:core
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { CODE_TARGETS, generateCode, toHttp } from '../src/core/codegen';
import { parseCsv, rowsFromJson, toCsv } from '../src/core/dataset';
import { importData, parseCurl } from '../src/core/importers';
import { filterJson, parseJsonPrecise, prettyJson } from '../src/core/jsonView';
import { readRpc, rpc, sampleArgs } from '../src/core/mcp';
import { sandbox } from '../src/core/scripting';
import { decodeSocketIo, encodeSocketIoEvent, socketIoUrl } from '../src/core/socketio';

// cURL: comillas, continuaciones, -u, -G y JSON.
const curl = parseCurl(`curl -X POST 'https://api.test/users?page=2' \\
  -H 'Content-Type: application/json' -H "Authorization: Bearer abc" \\
  --data-raw '{"name":"Ana O'\\''Neil"}' -u ana:secreto`);
assert.equal(curl.method, 'POST');
assert.equal(curl.url, 'https://api.test/users');
assert.deepEqual(curl.query.map((q) => [q.key, q.value]), [['page', '2']]);
assert.equal(curl.headers.length, 2);
assert.deepEqual(curl.body, { type: 'json', content: `{"name":"Ana O'Neil"}` });
assert.deepEqual(curl.auth, { type: 'basic', username: 'ana', password: 'secreto' });
const get = parseCurl(`curl -G api.test/search -d q=hola%20mundo -d n=5`);
assert.equal(get.method, 'GET');
assert.equal(get.url, 'http://api.test/search');
assert.deepEqual(get.query.map((q) => q.value), ['hola mundo', '5']);
assert.equal(parseCurl('curl -XDELETE https://x.io/a').method, 'DELETE');
assert.deepEqual(parseCurl('curl https://x.io -F file=@a.png;type=image/png -F name=ana').body, { type: 'form', content: [{ key: 'file', value: 'a.png', enabled: true, file: true }, { key: 'name', value: 'ana', enabled: true }] });

// Postman v2.1: carpetas, auth heredada, variables y aviso de scripts.
const postman = importData({
  info: { name: 'Demo', schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json' },
  auth: { type: 'bearer', bearer: [{ key: 'token', value: '{{jwt}}' }] },
  variable: [{ key: 'host', value: 'api.test' }],
  item: [
    { name: 'Usuarios', item: [{ name: 'Listar', request: { method: 'GET', url: { raw: '{{host}}/u?x=1', query: [{ key: 'x', value: '1' }] } } }] },
    { name: 'Crear', event: [{ listen: 'test', script: { exec: ['pm.test("ok")'] } }], request: { method: 'POST', url: '{{host}}/u', body: { mode: 'raw', raw: '{"a":1}', options: { raw: { language: 'json' } } } } },
  ],
})!;
assert.equal(postman.format, 'postman');
assert.equal(postman.collections[0].auth.type, 'bearer');
assert.equal(postman.collections[0].folders[0].requests[0].url, '{{host}}/u');
assert.equal(postman.collections[0].requests[0].body.type, 'json');
assert.equal(postman.environments[0].variables[0].key, 'host');
assert.equal(postman.warnings.length, 1);

// OpenAPI 3: servidor, parámetros de ruta, $ref, ejemplo del cuerpo y seguridad.
const openapi = importData({
  openapi: '3.0.0',
  info: { title: 'Pets' },
  servers: [{ url: 'https://pets.test/v1' }],
  components: {
    securitySchemes: { jwt: { type: 'http', scheme: 'bearer' } },
    schemas: { Pet: { type: 'object', properties: { name: { type: 'string', example: 'Rex' }, age: { type: 'integer' } } } },
  },
  security: [{ jwt: [] }],
  paths: {
    '/pets/{id}': { get: { tags: ['pets'], summary: 'Ver', parameters: [{ name: 'id', in: 'path' }, { name: 'full', in: 'query', example: true }] } },
    '/pets': { post: { tags: ['pets'], requestBody: { content: { 'application/json': { schema: { $ref: '#/components/schemas/Pet' } } } }, responses: { '201': {} } } },
  },
})!;
const pets = openapi.collections[0].folders[0].requests;
assert.equal(pets[0].url, '{{baseUrl}}/pets/{{id}}');
assert.equal(pets[0].query[0].value, 'true');
assert.deepEqual(JSON.parse((pets[1].body as { content: string }).content), { name: 'Rex', age: 0 });
assert.deepEqual(pets[1].assertions, [{ type: 'statusEquals', expected: 201 }]);
assert.equal(openapi.collections[0].auth.type, 'bearer');
assert.deepEqual(openapi.environments[0].variables.map((v) => v.key), ['baseUrl', 'token', 'id']);
assert.equal(openapi.environments[0].variables[0].value, 'https://pets.test/v1');

// Swagger 2, HAR, Insomnia y Bruno.
const swagger = importData({ swagger: '2.0', info: { title: 'S' }, host: 'a.test', basePath: '/api', paths: { '/x': { get: {} } } })!;
assert.equal(swagger.environments[0].variables[0].value, 'https://a.test/api');
const har = importData({ log: { entries: [{ request: { method: 'POST', url: 'https://h.test/a?b=1', headers: [{ name: ':authority', value: 'h' }, { name: 'X', value: '1' }], postData: { mimeType: 'application/json', text: '{}' } } }] } })!;
assert.equal(har.collections[0].requests[0].headers.length, 1);
assert.equal(har.collections[0].requests[0].body.type, 'json');
const insomnia = importData({
  _type: 'export',
  resources: [
    { _type: 'request', _id: 'r', parentId: 'g', name: 'R', method: 'GET', url: '{{ _.base }}/r', headers: [], authentication: { type: 'bearer', token: '{{ _.tok }}' } },
    { _type: 'request_group', _id: 'g', parentId: 'w', name: 'G' },
    { _type: 'workspace', _id: 'w', name: 'W' },
    { _type: 'environment', name: 'Base', data: { base: 'https://i.test' } },
  ],
})!;
assert.equal(insomnia.collections[0].folders[0].requests[0].url, '{{base}}/r');
assert.deepEqual(insomnia.collections[0].folders[0].requests[0].auth, { type: 'bearer', token: '{{tok}}' });
assert.equal(insomnia.environments[0].variables[0].value, 'https://i.test');
const bruno = importData({ name: 'B', version: '1', items: [{ type: 'http-request', name: 'b', request: { method: 'post', url: 'https://b.test', body: { mode: 'json', json: '{}' } } }] })!;
assert.equal(bruno.collections[0].requests[0].method, 'POST');
assert.equal(importData({ app: 'KronoREQ', collection: [] }), null);

// Generación de código: auth y variables resueltas, query en la URL, y sintaxis válida en JS y Python.
const tricky = `{"name":"O'Neil \\"quoted\\" $HOME"}`;
const http = toHttp(
  { ...curl, query: [{ key: 'q', value: 'a b', enabled: true }], body: { type: 'json', content: tricky }, headers: [] },
  { type: 'bearer', token: '{{jwt}}' },
  { jwt: 'tok' },
);
assert.equal(http.url, 'https://api.test/users?q=a%20b');
assert.deepEqual(http.headers, [['Authorization', 'Bearer tok'], ['Content-Type', 'application/json']]);
const form = toHttp({ ...curl, body: { type: 'form', content: [{ key: 'a', value: '1', enabled: true }] } }, { type: 'none' });
for (const target of CODE_TARGETS) {
  for (const h of [http, form]) assert.ok(generateCode(target.id, h).length > 20, target.id);
}
const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;
new AsyncFunction(generateCode('fetch', http));
new AsyncFunction(generateCode('fetch', form));
assert.ok(generateCode('curl', http).includes(`'{"name":"O'\\''Neil`), generateCode('curl', http));
try {
  for (const id of ['python', 'python-http']) execFileSync('python3', ['-c', 'import sys; compile(sys.stdin.read(), "x", "exec")'], { input: generateCode(id, http) });
} catch (e) {
  if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
}

// Datos de flujos: CSV con comillas, saltos de línea y ; ; JSON; y vuelta a CSV.
assert.deepEqual(parseCsv('\uFEFFuser,pass\r\nana,"a,""b"""\n"multi\nline",x\n\n'), [{ user: 'ana', pass: 'a,"b"' }, { user: 'multi\nline', pass: 'x' }]);
assert.deepEqual(parseCsv('a;b\n1;2'), [{ a: '1', b: '2' }]);
assert.deepEqual(rowsFromJson([{ id: 1, tags: ['x'], name: 'n' }]), [{ id: '1', tags: '["x"]', name: 'n' }]);
assert.equal(toCsv([{ a: 'x,y', b: 'q"' }]), 'a,b\n"x,y","q"""');
assert.deepEqual(parseCsv(toCsv([{ a: 'x,y', b: 'q"' }])), [{ a: 'x,y', b: 'q"' }]);

// Socket.IO sobre WebSocket.
assert.equal(socketIoUrl('https://chat.test'), 'wss://chat.test/socket.io/?EIO=4&transport=websocket');
assert.equal(socketIoUrl('http://localhost:3000/socket.io'), 'ws://localhost:3000/socket.io/?EIO=4&transport=websocket');
assert.deepEqual(decodeSocketIo('0{"sid":"x"}'), { type: 'open' });
assert.deepEqual(decodeSocketIo('2'), { type: 'ping' });
assert.deepEqual(decodeSocketIo('40{"sid":"y"}'), { type: 'connect', data: { sid: 'y' } });
assert.deepEqual(decodeSocketIo('42["chat",{"t":"hola"},2]'), { type: 'event', event: 'chat', args: [{ t: 'hola' }, 2] });
assert.deepEqual(decodeSocketIo('42/admin,["x"]'), { type: 'event', event: 'x', args: [] });
assert.equal(encodeSocketIoEvent('chat', '{"t":1}'), '42["chat",{"t":1}]');
assert.equal(encodeSocketIoEvent('chat', 'hola'), '42["chat","hola"]');
assert.equal(encodeSocketIoEvent('ping', ''), '42["ping"]');

// Visor JSON: precisión de enteros grandes, formato y filtro.
assert.equal(prettyJson('{"id":12345678901234567890,"a":[],"b":{"c":"x\\"y"}}'), '{\n  "id": 12345678901234567890,\n  "a": [],\n  "b": {\n    "c": "x\\"y"\n  }\n}');
assert.equal(prettyJson('nope'), null);
const big = parseJsonPrecise('{"id":12345678901234567890,"n":5}') as { id: unknown; n: number };
assert.equal(big.n, 5);
if (typeof big.id === 'string') assert.equal(big.id, '12345678901234567890'); // Node sin context.source deja el número aproximado
const doc = { data: { items: [{ id: 1, tags: ['a'] }, { id: 2 }] }, 'raro key': true };
assert.deepEqual(filterJson(doc, '$.data.items[*].id'), [1, 2]);
assert.deepEqual(filterJson(doc, '$.data.items[-1]'), [{ id: 2 }]);
assert.deepEqual(filterJson(doc, '$..id'), [1, 2]);
assert.deepEqual(filterJson(doc, "$['raro key']"), [true]);
assert.deepEqual(filterJson(doc, '$.nada'), []);

// Scripts pm.*: tests, variables, request modificada, errores y la versión serializada para el Worker.
const input = {
  phase: 'post' as const,
  requestName: 'R',
  request: { url: 'https://a.test', method: 'GET', headers: [], body: '' },
  variables: { host: 'a.test' },
  response: { status: 201, statusText: 'Created', headers: [{ key: 'Content-Type', value: 'application/json' }], body: '{"id":7,"tags":["x"],"user":{"name":"ana"}}', timeMs: 120 },
};
const post = sandbox(
  `pm.test("status", () => pm.response.to.have.status(201));
   pm.test("falla", () => pm.expect(pm.response.code).to.equal(200));
   const d = pm.response.json();
   pm.test("json", () => { pm.expect(d).to.have.property("user").that.has.property("name", "ana"); pm.expect(d.tags).to.include("x").and.have.lengthOf(1); pm.expect(d).to.deep.equal({ id: 7, tags: ["x"], user: { name: "ana" } }); });
   pm.test("negación", () => pm.expect(d.id).to.not.be.above(10));
   pm.test("header", () => pm.expect(pm.response.headers.get("content-type")).to.include("json"));
   tests["legacy"] = responseCode.code === 201;
   pm.environment.set("id", d.id); pm.variables.unset("host");
   console.log("listo", { a: 1 });`,
  input,
);
assert.equal(post.error, undefined, post.error);
assert.deepEqual(post.tests.map((t) => [t.name, t.passed]), [['status', true], ['falla', false], ['json', true], ['negación', true], ['header', true], ['legacy', true]]);
assert.match(post.tests[1].error!, /201.*200/);
assert.deepEqual(post.setVariables, { id: '7' });
assert.deepEqual(post.unsetVariables, ['host']);
assert.deepEqual(post.logs, ['listo {"a":1}']);
const pre = sandbox('pm.request.headers.upsert({ key: "X-A", value: 1 }); pm.request.url = pm.variables.replaceIn("https://{{host}}/v2"); pm.request.method = "post";', { ...input, phase: 'pre', response: undefined });
assert.deepEqual(pre.request, { url: 'https://a.test/v2', method: 'POST', headers: [{ key: 'X-A', value: '1', enabled: true }], body: '' });
assert.match(sandbox('throw new Error("roto")', input).error!, /roto/);
assert.match(sandbox('require("lodash")', input).error!, /require/);
const serialized = new Function(`return (${sandbox.toString()})`)() as typeof sandbox;
assert.equal(serialized('pm.test("ok", () => pm.expect(1).to.be.ok)', input).tests[0].passed, true);

// MCP: JSON-RPC por JSON o SSE y argumentos de ejemplo.
assert.equal(rpc(1, 'tools/list'), '{"jsonrpc":"2.0","id":1,"method":"tools/list"}');
assert.equal(rpc(null, 'notifications/initialized'), '{"jsonrpc":"2.0","method":"notifications/initialized"}');
assert.deepEqual(readRpc('{"jsonrpc":"2.0","id":3,"result":{"tools":[]}}', 3), { jsonrpc: '2.0', id: 3, result: { tools: [] } });
assert.deepEqual(readRpc('event: message\ndata: {"jsonrpc":"2.0","method":"notifications/progress"}\n\nevent: message\ndata: {"jsonrpc":"2.0","id":2,"result":{"ok":true}}\n\n', 2)?.result, { ok: true });
assert.equal(readRpc('basura', 1), null);
assert.deepEqual(JSON.parse(sampleArgs({ name: 't', inputSchema: { type: 'object', properties: { city: { type: 'string', example: 'Lima' }, days: { type: 'integer' } } } })), { city: 'Lima', days: 0 });

console.log('check-core: OK');
