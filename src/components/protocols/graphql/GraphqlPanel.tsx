import { useState } from 'react';
import { INTROSPECTION_QUERY } from '../../../core/factories';
import { inheritedAuth } from '../../../core/tree';
import type { ApiRequest, KronoError } from '../../../core/types';
import { t } from '../../../i18n';
import { api } from '../../../services/tauriApi';
import { useCollectionStore } from '../../../store/useCollectionStore';
import { useEnvStore } from '../../../store/useEnvStore';
import { ErrorCard } from '../../common/ErrorCard';
import { CodeEditor } from '../../editor/CodeEditor';

interface TypeRef { name: string | null; kind: string; ofType?: TypeRef | null }
interface Field { name: string; description?: string | null; args: { name: string; type: TypeRef }[]; type: TypeRef }
interface SchemaType { name: string; kind: string; fields: Field[] | null }

const typeName = (t: TypeRef): string => t.name ?? (t.ofType ? typeName(t.ofType) : '?');
const isLeaf = (t: TypeRef): boolean => (t.ofType ? isLeaf(t.ofType) : t.kind === 'SCALAR' || t.kind === 'ENUM');

function skeleton(operation: 'query' | 'mutation', field: Field): string {
  const args = field.args.length ? `(${field.args.map((a) => `${a.name}: $${a.name}`).join(', ')})` : '';
  const vars = field.args.length ? `(${field.args.map((a) => `$${a.name}: ${typeName(a.type)}`).join(', ')})` : '';
  const selection = isLeaf(field.type) ? '' : ' {\n    \n  }';
  return `${operation} ${field.name[0].toUpperCase()}${field.name.slice(1)}${vars} {\n  ${field.name}${args}${selection}\n}`;
}

export function GraphqlPanel({ request, patch }: { request: ApiRequest; patch: (p: Partial<ApiRequest>) => void }) {
  const graphql = request.graphql ?? { query: '', variables: '' };
  const [schema, setSchema] = useState<{ query: Field[]; mutation: Field[] } | null>(null);
  const [error, setError] = useState<KronoError | null>(null);
  const [loading, setLoading] = useState(false);

  // La introspección es una query más: usa la misma URL, auth heredada y variables.
  const introspect = async () => {
    setLoading(true);
    setError(null);
    try {
      const probe = { ...request, graphql: { query: INTROSPECTION_QUERY, variables: '' }, extractors: [], assertions: [] };
      const chain = inheritedAuth(useCollectionStore.getState().collections, request.id);
      const response = await api.executeRequest(probe, chain, useEnvStore.getState().variables());
      const data = JSON.parse(response.body)?.data?.__schema;
      if (!data) throw { kind: 'parse', detail: t('graphql.noSchema'), message: t('graphql.noSchema') };
      const fieldsOf = (name?: string) => (data.types as SchemaType[]).find((t) => t.name === name)?.fields ?? [];
      setSchema({ query: fieldsOf(data.queryType?.name), mutation: fieldsOf(data.mutationType?.name) });
    } catch (e) {
      setError(e as KronoError);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex h-full min-h-0 gap-2">
      <div className="flex min-w-0 flex-[2] flex-col gap-2">
        <span className="label">{t('graphql.query')}</span>
        <div className="min-h-0 flex-[3]">
          <CodeEditor ariaLabel={t('graphql.query')} language="graphql" value={graphql.query} onChange={(query) => patch({ graphql: { ...graphql, query } })} />
        </div>
        <span className="label">{t('graphql.variables')}</span>
        <div className="min-h-0 flex-1">
          <CodeEditor ariaLabel={t('graphql.variables')} language="json" value={graphql.variables} onChange={(variables) => patch({ graphql: { ...graphql, variables } })} />
        </div>
      </div>
      <aside className="flex min-w-0 flex-1 flex-col gap-2 overflow-auto" aria-label={t('graphql.schema')}>
        <button type="button" className="btn text-xs" onClick={introspect} disabled={loading || !request.url}>
          {loading ? t('graphql.reading') : t('graphql.introspect')}
        </button>
        {error && <ErrorCard error={error} />}
        {schema &&
          (['query', 'mutation'] as const).map((op) => (
            <section key={op}>
              <h3 className="label mt-2">{op === 'query' ? t('graphql.queries') : t('graphql.mutations')} ({schema[op].length})</h3>
              <ul className="text-xs">
                {schema[op].map((f) => (
                  <li key={f.name}>
                    <button type="button" className="w-full truncate rounded px-1 py-0.5 text-left font-mono hover:bg-raised" title={f.description ?? t('graphql.useTemplate')} onClick={() => patch({ graphql: { ...graphql, query: skeleton(op, f) } })}>
                      {f.name}
                      <span className="text-muted">: {typeName(f.type)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ))}
      </aside>
    </div>
  );
}
