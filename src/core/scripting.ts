// Scripts antes y después de cada request, con la API `pm.*` de Postman (subconjunto).
// Corren en un Web Worker: sin acceso a la app (IPC de Tauri), al DOM ni a los archivos, y con tiempo límite.

export interface ScriptRequest {
  url: string;
  method: string;
  headers: { key: string; value: string; enabled: boolean }[];
  body: string;
}

export interface ScriptInput {
  phase: 'pre' | 'post';
  requestName: string;
  request: ScriptRequest;
  variables: Record<string, string>;
  response?: { status: number; statusText: string; headers: { key: string; value: string }[]; body: string; timeMs: number };
}

export interface ScriptTest {
  name: string;
  passed: boolean;
  error?: string;
}

export interface ScriptOutput {
  tests: ScriptTest[];
  logs: string[];
  /** Variables creadas o cambiadas por el script (pm.environment.set, pm.variables.set…). */
  setVariables: Record<string, string>;
  unsetVariables: string[];
  /** La request tal como la dejó el script de antes (pm.request.headers.add…). */
  request: ScriptRequest;
  error?: string;
}

/**
 * Ejecuta el script. Autocontenida (sin referencias externas) porque se serializa con toString() para el Worker.
 */
export function sandbox(code: string, input: ScriptInput): ScriptOutput {
  const out: ScriptOutput = { tests: [], logs: [], setVariables: {}, unsetVariables: [], request: JSON.parse(JSON.stringify(input.request)) };
  const vars: Record<string, string> = { ...input.variables };
  const show = (v: unknown) => (typeof v === 'string' ? v : (() => { try { return JSON.stringify(v); } catch { return String(v); } })());

  const store = {
    get: (k: string) => vars[k],
    has: (k: string) => k in vars,
    set: (k: string, v: unknown) => {
      const value = typeof v === 'string' ? v : JSON.stringify(v);
      vars[k] = value;
      out.setVariables[k] = value;
      out.unsetVariables = out.unsetVariables.filter((u) => u !== k);
    },
    unset: (k: string) => {
      delete vars[k];
      delete out.setVariables[k];
      out.unsetVariables.push(k);
    },
    replaceIn: (s: string) => s.replace(/\{\{\s*([\w.-]+)\s*\}\}/g, (all, n: string) => vars[n] ?? all),
    toObject: () => ({ ...vars }),
  };

  const deepEqual = (a: unknown, b: unknown): boolean => {
    if (Object.is(a, b)) return true;
    if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) return false;
    const ka = Object.keys(a), kb = Object.keys(b);
    return ka.length === kb.length && ka.every((k) => deepEqual((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
  };

  // expect al estilo Chai: las palabras de enlace (to, be, have…) devuelven el mismo objeto.
  const expect = (actual: unknown, message?: string) => {
    let negate = false;
    let deep = false;
    const check = (ok: boolean, what: string) => {
      if (ok === negate) throw new Error(message ?? `se esperaba que ${show(actual)} ${negate ? 'no ' : ''}${what}`);
      return chain;
    };
    const chain: Record<string, unknown> = {};
    for (const word of ['to', 'be', 'been', 'is', 'that', 'which', 'and', 'has', 'have', 'with', 'at', 'of', 'same', 'does', 'still', 'also']) Object.defineProperty(chain, word, { get: () => chain });
    Object.defineProperty(chain, 'not', { get: () => ((negate = !negate), chain) });
    Object.defineProperty(chain, 'deep', { get: () => ((deep = true), chain) });
    Object.defineProperty(chain, 'ok', { get: () => check(!!actual, 'fuera verdadero') });
    Object.defineProperty(chain, 'true', { get: () => check(actual === true, 'fuera true') });
    Object.defineProperty(chain, 'false', { get: () => check(actual === false, 'fuera false') });
    Object.defineProperty(chain, 'null', { get: () => check(actual === null, 'fuera null') });
    Object.defineProperty(chain, 'undefined', { get: () => check(actual === undefined, 'fuera undefined') });
    Object.defineProperty(chain, 'exist', { get: () => check(actual !== null && actual !== undefined, 'existiera') });
    Object.defineProperty(chain, 'empty', { get: () => check(actual != null && (typeof actual === 'object' ? Object.keys(actual).length === 0 : String(actual).length === 0), 'estuviera vacío') });
    const equal = (expected: unknown) => check(deep ? deepEqual(actual, expected) : actual === expected, `fuera igual a ${show(expected)}`);
    Object.assign(chain, {
      equal, equals: equal, eq: equal,
      eql: (expected: unknown) => check(deepEqual(actual, expected), `fuera igual a ${show(expected)}`),
      include: (x: unknown) => check(typeof actual === 'string' ? actual.includes(String(x)) : Array.isArray(actual) ? actual.some((v) => deepEqual(v, x)) : !!actual && typeof x === 'object' && Object.entries(x as object).every(([k, v]) => deepEqual((actual as Record<string, unknown>)[k], v)), `incluyera ${show(x)}`),
      above: (n: number) => check((actual as number) > n, `fuera mayor que ${n}`),
      below: (n: number) => check((actual as number) < n, `fuera menor que ${n}`),
      least: (n: number) => check((actual as number) >= n, `fuera al menos ${n}`),
      most: (n: number) => check((actual as number) <= n, `fuera como mucho ${n}`),
      within: (a: number, b: number) => check((actual as number) >= a && (actual as number) <= b, `estuviera entre ${a} y ${b}`),
      a: (type: string) => check(type === 'array' ? Array.isArray(actual) : type === 'null' ? actual === null : typeof actual === type && !(type === 'object' && (actual === null || Array.isArray(actual))), `fuera de tipo ${type}`),
      lengthOf: (n: number) => check((actual as { length?: number })?.length === n, `tuviera largo ${n}`),
      property: (name: string, ...value: unknown[]) => {
        const has = !!actual && typeof actual === 'object' && name in (actual as object);
        check(has && (value.length === 0 || deepEqual((actual as Record<string, unknown>)[name], value[0])), `tuviera la propiedad ${name}${value.length ? ` = ${show(value[0])}` : ''}`);
        return has && !negate ? expect((actual as Record<string, unknown>)[name]) : chain;
      },
      match: (re: RegExp) => check(re.test(String(actual)), `coincidiera con ${re}`),
      oneOf: (list: unknown[]) => check(list.some((v) => deepEqual(v, actual)), `fuera uno de ${show(list)}`),
      status: (code: number) => check((actual as { code?: number })?.code === code, `tuviera status ${code}`),
    });
    chain.an = chain.a;
    chain.contain = chain.contains = chain.includes = chain.include;
    chain.greaterThan = chain.gt = chain.above;
    chain.lessThan = chain.lt = chain.below;
    chain.length = chain.lengthOf;
    return chain;
  };

  const headerApi = (list: { key: string; value: string; enabled?: boolean }[]) => ({
    get: (name: string) => list.find((h) => h.key.toLowerCase() === name.toLowerCase())?.value,
    has: (name: string) => list.some((h) => h.key.toLowerCase() === name.toLowerCase()),
    add: (h: { key: string; value: string }) => list.push({ key: h.key, value: String(h.value), enabled: true }),
    upsert: (h: { key: string; value: string }) => {
      const found = list.find((x) => x.key.toLowerCase() === h.key.toLowerCase());
      if (found) found.value = String(h.value);
      else list.push({ key: h.key, value: String(h.value), enabled: true });
    },
    remove: (name: string) => {
      const i = list.findIndex((h) => h.key.toLowerCase() === name.toLowerCase());
      if (i >= 0) list.splice(i, 1);
    },
    toObject: () => Object.fromEntries(list.map((h) => [h.key, h.value])),
  });

  const req = out.request;
  const request = {
    get url() { return req.url; },
    set url(v: string) { req.url = String(v); },
    get method() { return req.method; },
    set method(v: string) { req.method = String(v).toUpperCase(); },
    headers: headerApi(req.headers),
    body: { get raw() { return req.body; }, set raw(v: string) { req.body = String(v); } },
  };

  const res = input.response;
  const response = res && {
    code: res.status,
    status: res.statusText,
    responseTime: res.timeMs,
    headers: headerApi(res.headers),
    text: () => res.body,
    json: () => JSON.parse(res.body),
    get to() { return expect(response).to; },
  };

  const test = (name: string, fn: () => void) => {
    try {
      fn();
      out.tests.push({ name, passed: true });
    } catch (e) {
      out.tests.push({ name, passed: false, error: e instanceof Error ? e.message : String(e) });
    }
  };
  const unsupported = (what: string) => () => {
    throw new Error(`${what} no está disponible en KronoREQ`);
  };

  const pm = {
    environment: store, variables: store, collectionVariables: store, globals: store, iterationData: store,
    request, response, test, expect,
    info: { requestName: input.requestName, eventName: input.phase === 'pre' ? 'prerequest' : 'test' },
    sendRequest: unsupported('pm.sendRequest'),
  };
  // Postman antiguo: tests["nombre"] = condición.
  const tests = new Proxy({} as Record<string, boolean>, { set: (_t, name, ok) => (out.tests.push({ name: String(name), passed: !!ok }), true) });
  const console = Object.fromEntries(['log', 'info', 'warn', 'error', 'debug'].map((level) => [level, (...args: unknown[]) => out.logs.push(`${level === 'log' ? '' : `[${level}] `}${args.map(show).join(' ')}`)]));

  try {
    new Function('pm', 'console', 'tests', 'require', 'responseBody', 'responseCode', code)(pm, console, tests, unsupported('require()'), res?.body, res && { code: res.status });
  } catch (e) {
    out.error = e instanceof Error ? e.message : String(e);
  }
  return out;
}

const TIMEOUT_MS = 5000;

/** Corre el script en un Worker y lo termina si tarda más de 5 s (p. ej. un bucle infinito). */
export function runScript(code: string, input: ScriptInput): Promise<ScriptOutput> {
  const source = `const sandbox = ${sandbox.toString()};\nself.onmessage = (e) => self.postMessage(sandbox(e.data.code, e.data.input));`;
  const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
  const worker = new Worker(url);
  return new Promise<ScriptOutput>((resolve) => {
    const done = (result: ScriptOutput) => {
      clearTimeout(timer);
      worker.terminate();
      URL.revokeObjectURL(url);
      resolve(result);
    };
    const timer = setTimeout(() => done({ tests: [], logs: [], setVariables: {}, unsetVariables: [], request: input.request, error: `el script superó ${TIMEOUT_MS / 1000} s y se detuvo` }), TIMEOUT_MS);
    worker.onmessage = (e: MessageEvent<ScriptOutput>) => done(e.data);
    worker.onerror = (e) => (e.preventDefault(), done({ tests: [], logs: [], setVariables: {}, unsetVariables: [], request: input.request, error: e.message }));
    worker.postMessage({ code, input });
  });
}

/** Fragmentos listos para insertar. */
type SnippetId = 'status200' | 'timeBelow' | 'jsonField' | 'saveVar' | 'header' | 'setHeader' | 'timestamp' | 'log';
export const SNIPPETS: { id: SnippetId; phase: 'pre' | 'post'; code: string }[] = [
  { id: 'status200', phase: 'post', code: 'pm.test("Status 200", () => {\n  pm.response.to.have.status(200);\n});' },
  { id: 'timeBelow', phase: 'post', code: 'pm.test("Responde en menos de 500 ms", () => {\n  pm.expect(pm.response.responseTime).to.be.below(500);\n});' },
  { id: 'jsonField', phase: 'post', code: 'pm.test("Trae un id", () => {\n  const data = pm.response.json();\n  pm.expect(data).to.have.property("id");\n});' },
  { id: 'saveVar', phase: 'post', code: 'const data = pm.response.json();\npm.environment.set("token", data.token);' },
  { id: 'header', phase: 'post', code: 'pm.test("Devuelve JSON", () => {\n  pm.expect(pm.response.headers.get("Content-Type")).to.include("application/json");\n});' },
  { id: 'setHeader', phase: 'pre', code: 'pm.request.headers.upsert({ key: "X-Request-Id", value: crypto.randomUUID() });' },
  { id: 'timestamp', phase: 'pre', code: 'pm.variables.set("timestamp", Date.now());' },
  { id: 'log', phase: 'pre', code: 'console.log("Enviando a", pm.request.url);' },
];
