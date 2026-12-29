import { t } from '../i18n';
import type { ApiRequest, Auth, AuthType, Collection, Folder, Protocol } from './types';

export const newId = () => crypto.randomUUID();

export const HTTP_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'] as const;

export const PROTOCOL_LABEL: Record<Protocol, string> = {
  rest: 'REST',
  graphql: 'GraphQL',
  soap: 'SOAP',
  grpc: 'gRPC',
  websocket: 'WebSocket',
  mcp: 'MCP',
};

/** Protocolos de request/respuesta: los únicos que pueden ir en flujos y pruebas de estrés. */
export const isRequestResponse = (r: { protocol: Protocol }) => r.protocol !== 'websocket' && r.protocol !== 'mcp';

export function newRequest(protocol: Protocol, name = t('request.newName')): ApiRequest {
  const base: ApiRequest = {
    id: newId(),
    name,
    protocol,
    method: 'GET',
    url: '',
    headers: [],
    query: [],
    body: { type: 'none' },
    auth: { type: 'inherit' },
    extractors: [],
    assertions: [],
  };
  switch (protocol) {
    case 'graphql':
      return { ...base, method: 'POST', graphql: { query: 'query {\n  \n}', variables: '{}' } };
    case 'soap':
      return { ...base, method: 'POST', body: { type: 'xml', content: '' }, soap: { action: '', version: '1.1' } };
    case 'mcp':
      return { ...base, method: 'POST', url: 'https://' };
    case 'websocket':
      return { ...base, url: 'wss://', live: { mode: 'ws', message: '{\n  "type": "hola"\n}', event: 'message' } };
    case 'grpc':
      return { ...base, method: 'POST', grpc: { service: '', method: '', message: '{}', proto: '', useReflection: true } };
    default:
      return base;
  }
}

export function newFolder(name: string, auth: Auth = { type: 'inherit' }): Folder {
  return { id: newId(), name, auth, folders: [], requests: [] };
}

export function newCollection(name: string): Collection {
  return newFolder(name, { type: 'none' });
}

/** Auth con campos vacíos para el tipo elegido en el selector. */
export function emptyAuth(type: AuthType): Auth {
  switch (type) {
    case 'bearer':
      return { type, token: '' };
    case 'apiKey':
      return { type, key: 'X-API-Key', value: '', location: 'header' };
    case 'basic':
    case 'wsSecurity':
    case 'digest':
      return { type, username: '', password: '' };
    case 'oauth2':
      return { type, tokenUrl: '', clientId: '', clientSecret: '', scope: '' };
    case 'awsSigV4':
      return { type, accessKey: '{{aws_access_key}}', secretKey: '{{aws_secret_key}}', sessionToken: '', region: 'us-east-1', service: 'execute-api' };
    case 'jwt':
      return { type, algorithm: 'HS256', secret: '{{jwt_secret}}', payload: '{\n  "sub": "usuario-1",\n  "iat": 1700000000\n}' };
    default:
      return { type };
  }
}

export const INTROSPECTION_QUERY = `query IntrospectionQuery {
  __schema {
    queryType { name }
    mutationType { name }
    types {
      name
      kind
      description
      fields { name description args { name type { name kind ofType { name kind } } } type { name kind ofType { name kind } } }
    }
  }
}`;
