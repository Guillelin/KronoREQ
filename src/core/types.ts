// Espejo TS de las entidades del dominio Rust (src-tauri/src/domain/entities).

export type Protocol = 'rest' | 'graphql' | 'soap' | 'grpc' | 'websocket' | 'mcp';

export interface KeyValue {
  key: string;
  value: string;
  enabled: boolean;
  /** Solo en form-data: `value` es la ruta de un archivo que se adjunta. */
  file?: boolean;
}

export type Body =
  | { type: 'none' }
  | { type: 'json'; content: string }
  | { type: 'xml'; content: string }
  | { type: 'raw'; content: string }
  | { type: 'form'; content: KeyValue[] }
  /** Envía un archivo tal cual; `content` es su ruta. */
  | { type: 'file'; content: string };

export type Auth =
  | { type: 'inherit' }
  | { type: 'none' }
  | { type: 'bearer'; token: string }
  | { type: 'apiKey'; key: string; value: string; location: 'header' | 'query' }
  | { type: 'basic'; username: string; password: string }
  | { type: 'oauth2'; tokenUrl: string; clientId: string; clientSecret: string; scope: string }
  | { type: 'wsSecurity'; username: string; password: string }
  | { type: 'digest'; username: string; password: string }
  | { type: 'awsSigV4'; accessKey: string; secretKey: string; sessionToken: string; region: string; service: string }
  | { type: 'jwt'; algorithm: 'HS256' | 'HS384' | 'HS512'; secret: string; payload: string };

export type AuthType = Auth['type'];
export type SoapVersion = '1.1' | '1.2';

export interface Extractor {
  variable: string;
  source: 'jsonPath' | 'xPath' | 'header';
  path: string;
}

export type Assertion =
  | { type: 'statusEquals'; expected: number }
  | { type: 'timeBelow'; ms: number }
  | { type: 'fieldNotNull'; path: string }
  | { type: 'bodyContains'; text: string };

export interface ApiRequest {
  id: string;
  name: string;
  protocol: Protocol;
  method: string;
  url: string;
  headers: KeyValue[];
  query: KeyValue[];
  body: Body;
  auth: Auth;
  graphql?: { query: string; variables: string } | null;
  soap?: { action: string; version: SoapVersion } | null;
  grpc?: { service: string; method: string; message: string; proto: string; useReflection: boolean } | null;
  /** Conexión en vivo: WebSocket simple o Socket.IO; `message`/`event` es lo último escrito en el editor. */
  live?: { mode: 'ws' | 'socketio'; message: string; event: string } | null;
  extractors: Extractor[];
  assertions: Assertion[];
  /** JavaScript con la API pm.* (Postman): antes de enviar y después de recibir. */
  scripts?: { pre: string; post: string } | null;
}

export interface LiveEvent {
  id: string;
  kind: 'open' | 'in' | 'out' | 'close' | 'error';
  data: string;
  binary: boolean;
  at: number;
}

export interface Timings {
  ttfbMs: number;
  downloadMs: number;
  totalMs: number;
}

export interface SoapFault {
  code: string;
  reason: string;
  detail?: string | null;
}

export interface AssertionResult {
  assertion: Assertion;
  passed: boolean;
  actual: string;
}

export interface ApiResponse {
  status: number;
  statusText: string;
  headers: KeyValue[];
  body: string;
  sizeBytes: number;
  timings: Timings;
  soapFault?: SoapFault | null;
  extracted: Record<string, string>;
  assertions: AssertionResult[];
  /** Cuerpo original en base64 si no es texto (imagen, PDF…). */
  bodyBase64?: string | null;
}

/** Error tipado que llega desde Rust (KronoError serializado). */
export interface KronoError {
  kind: string;
  /** Dato variable (nombre de variable, causa técnica) que la UI inserta en su frase traducida. */
  detail?: string;
  message: string;
}

// Organización (solo vive en el frontend y en SQLite como JSON).
export interface Folder {
  id: string;
  name: string;
  auth: Auth;
  folders: Folder[];
  requests: ApiRequest[];
}

export type Collection = Folder;

export interface Environment {
  id: string;
  name: string;
  variables: KeyValue[];
}

export interface HistoryEntry {
  id: string;
  at: string;
  request: ApiRequest;
  status: number | null;
  totalMs: number | null;
}

export interface FlowStep {
  id: string;
  request: ApiRequest;
  inheritedAuth: Auth[];
}

export interface Flow {
  id: string;
  name: string;
  steps: FlowStep[];
  stopOnFailure: boolean;
  /** Pausa entre pasos, en ms. */
  delayMs?: number;
  /** Datos de prueba: el flujo se ejecuta una vez por fila, con sus columnas como variables. */
  data?: { name: string; rows: Record<string, string>[] } | null;
}

export interface FlowStepResult {
  stepId: string;
  index: number;
  passed: boolean;
  response?: ApiResponse | null;
  error?: KronoError | null;
  variables: Record<string, string>;
}

export type StressProfile = 'smoke' | 'load' | 'stress' | 'spike';
/** latency: meta «el percent % responde en menos de max ms»; errorRate: límite de fallas (fracción 0..1). */
export type ThresholdMetric = 'latency' | 'avgMs' | 'errorRate';

export interface Threshold {
  metric: ThresholdMetric;
  max: number;
  /** Solo para latency. */
  percent: number;
}

export interface ThresholdResult {
  threshold: Threshold;
  actual: number;
  passed: boolean;
}

export interface Stage {
  durationSecs: number;
  targetVus: number;
}

export interface StressConfig {
  request: ApiRequest;
  inheritedAuth: Auth[];
  setup?: ApiRequest | null;
  profile: StressProfile;
  vus: number;
  durationSecs: number;
  rampUpSecs: number;
  thresholds: Threshold[];
  /** Detiene la prueba (reprobada) apenas se incumple una meta o el límite de fallas. */
  abortOnFail: boolean;
  /** Activo: una caída (sin conexión, 5xx) o un timeout cuenta como falla y la prueba sigue. Inactivo: la prueba muere. */
  continueOnError: boolean;
  /** Tiempo máximo por request en ms; 0 = el del cliente (30 s). */
  requestTimeoutMs: number;
  variables: Record<string, string>;
}

export interface MetricsSnapshot {
  elapsedSecs: number;
  activeVus: number;
  totalRequests: number;
  totalErrors: number;
  rps: number;
  avgMs: number;
  p50: number;
  p95: number;
  p99: number;
  errorRate: number;
}

export interface StressReport {
  summary: MetricsSnapshot;
  thresholds: ThresholdResult[];
  passed: boolean;
  /** Meta que detuvo la prueba antes de tiempo. */
  abortedBy?: ThresholdResult | null;
  /** Caída o timeout que mató la prueba (con continueOnError inactivo). */
  stoppedByError?: KronoError | null;
  setupVariables: string[];
}

export interface WsdlOperation {
  name: string;
  soapAction: string;
  inputElement: string;
  namespace: string;
  qualified: boolean;
  fields: string[];
}

export interface WsdlInfo {
  targetNamespace: string;
  serviceName: string;
  endpoint: string;
  version: SoapVersion;
  operations: WsdlOperation[];
}

export interface JwtInfo {
  header: Record<string, unknown>;
  payload: Record<string, unknown>;
  issuedAt?: string | null;
  expiresAt?: string | null;
  exp?: number | null;
  secondsRemaining?: number | null;
  expired: boolean;
}

/** Dónde se respalda el workspace: Drive, OneDrive o un servidor propio (futuro KronoREQ Cloud). */
export type CloudProvider = 'google' | 'microsoft' | 'custom';

export interface Account {
  provider: CloudProvider;
  /** Correo de la cuenta, o la URL en un servidor propio. */
  email: string;
}

export interface ProviderStatus {
  provider: CloudProvider;
  configured: boolean;
}
