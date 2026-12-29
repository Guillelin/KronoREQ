import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import type { LiveEvent, Account, ApiRequest, ApiResponse, Auth, CloudProvider, Flow, FlowStepResult, JwtInfo, KronoError, MetricsSnapshot, ProviderStatus, SoapVersion, Stage, StressConfig, StressProfile, StressReport, WsdlInfo, WsdlOperation } from '../core/types';

/** Versión publicada en GitHub más nueva que la instalada. */
export interface UpdateInfo {
  version: string;
  url: string;
  notes: string;
}

export type DocKind = 'collection' | 'flow' | 'environment' | 'stress' | 'history';
type Vars = Record<string, string>;

/** Normaliza cualquier error de invoke al formato tipado `{ kind, message }`. */
export function toKronoError(error: unknown): KronoError {
  if (error && typeof error === 'object' && 'kind' in error && 'message' in error) return error as KronoError;
  return { kind: 'unknown', message: String(error) };
}

async function call<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  try {
    return await invoke<T>(command, args);
  } catch (error) {
    throw toKronoError(error);
  }
}

// Puente IPC: un método por comando Rust (src-tauri/src/commands).
export const api = {
  executeRequest: (request: ApiRequest, inheritedAuth: Auth[], variables: Vars) =>
    call<ApiResponse>('execute_request', { request, inheritedAuth, variables }),

  loadWsdl: (source: string) => call<WsdlInfo>('load_wsdl', { source }),
  buildSoapEnvelope: (operation: WsdlOperation, version: SoapVersion, values: Vars) =>
    call<string>('build_soap_envelope', { operation, version, values }),

  wsConnect: (id: string, url: string, headers: { key: string; value: string; enabled: boolean }[]) => call<void>('ws_connect', { id, url, headers }),
  wsSend: (id: string, text: string) => call<void>('ws_send', { id, text }),
  wsClose: (id: string) => call<void>('ws_close', { id }),
  onLiveEvent: (handler: (e: LiveEvent) => void): Promise<UnlistenFn> => listen<LiveEvent>('live://event', (e) => handler(e.payload)),

  runFlow: (flow: Flow, variables: Vars) => call<FlowStepResult[]>('run_flow', { flow, variables }),
  onFlowStep: (handler: (step: FlowStepResult) => void): Promise<UnlistenFn> =>
    listen<FlowStepResult>('flow://step', (e) => handler(e.payload)),

  startStress: (config: StressConfig) => call<StressReport>('start_stress_test', { config }),
  stopStress: () => call<void>('stop_stress_test'),
  previewStages: (profile: StressProfile, vus: number, durationSecs: number, rampUpSecs: number) =>
    call<Stage[]>('preview_stages', { profile, vus, durationSecs, rampUpSecs }),
  exportK6: (config: StressConfig) => call<string>('export_k6_script', { config }),
  exportCi: (config: StressConfig, platform: 'github' | 'azure') => call<string>('export_ci_pipeline', { config, platform }),
  onStressMetrics: (handler: (m: MetricsSnapshot) => void): Promise<UnlistenFn> =>
    listen<MetricsSnapshot>('stress://metrics', (e) => handler(e.payload)),

  listDocuments: <T>(kind: DocKind) => call<T[]>('list_documents', { kind }),
  saveDocument: (kind: DocKind, document: { id: string }) => call<void>('save_document', { kind, document }),
  deleteDocument: (kind: DocKind, id: string) => call<void>('delete_document', { kind, id }),
  exportWorkspace: (path: string) => call<void>('export_workspace', { path }),
  importWorkspace: (path: string) => call<number>('import_workspace', { path }),
  writeTextFile: (path: string, content: string) => call<void>('write_text_file', { path, content }),
  readDataFile: (path: string) => call<unknown>('read_data_file', { path }),
  readTextFile: (path: string) => call<string>('read_text_file', { path }),

  decodeJwt: (token: string) => call<JwtInfo>('decode_jwt', { token }),
  cloudProviders: () => call<ProviderStatus[]>('cloud_providers'),
  cloudSignIn: (provider: CloudProvider, endpoint?: string, token?: string) => call<Account>('cloud_sign_in', { provider, endpoint, token }),
  cloudCancelSignIn: () => call<void>('cloud_cancel_sign_in'),
  cloudSignOut: () => call<void>('cloud_sign_out'),
  cloudStatus: () => call<Account | null>('cloud_status'),
  cloudPush: () => call<void>('cloud_push'),
  cloudPull: () => call<number>('cloud_pull'),

  getUpdateStatus: () => call<UpdateInfo | null>('get_update_status'),
  checkForUpdates: () => call<UpdateInfo | null>('check_for_updates'),
  onUpdateAvailable: (handler: (u: UpdateInfo) => void): Promise<UnlistenFn> =>
    listen<UpdateInfo>('update://available', (e) => handler(e.payload)),
};
