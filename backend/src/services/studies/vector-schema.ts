import {Pool} from 'pg';
import {EditorialError} from './contracts';

/** pgvector lives in `extensions` locally and in `public` on the hosted project; the installed column type decides. */
export const VECTOR_SCHEMAS = ['public', 'extensions'] as const;
export interface VectorType {schema: string; type: string; cosineOperator: string}
interface Queryable {query(sql: string): Promise<{rows: any[]}>}

const cache = new WeakMap<Pool, Promise<VectorType>>();

export function vectorTypeFor(schema: unknown): VectorType {
  if (typeof schema !== 'string' || !/^[a-z_][a-z0-9_]*$/.test(schema)
    || !(VECTOR_SCHEMAS as readonly string[]).includes(schema)) throw new EditorialError('UNSUPPORTED_VECTOR_SCHEMA');
  return {schema, type: schema + '.vector', cosineOperator: 'OPERATOR(' + schema + '.<=>)'};
}

/** Reads the namespace of the installed `study.search_vectors.embedding` type (pg catalog, no extension lookup by name). */
export async function resolveVectorType(c: Queryable): Promise<VectorType> {
  const result = await c.query(`SELECT n.nspname FROM pg_attribute a JOIN pg_type t ON t.oid=a.atttypid
    JOIN pg_namespace n ON n.oid=t.typnamespace
    WHERE a.attrelid=to_regclass('study.search_vectors') AND a.attname='embedding' AND NOT a.attisdropped AND t.typname='vector'`);
  if (result.rows.length !== 1) throw new EditorialError('UNSUPPORTED_VECTOR_SCHEMA');
  return vectorTypeFor(result.rows[0].nspname);
}

/** Cached per Pool; a failed lookup is never cached. */
export function cachedVectorType(pool: Pool, c: Queryable): Promise<VectorType> {
  let found = cache.get(pool);
  if (!found) {
    found = resolveVectorType(c);
    cache.set(pool, found);
    found.catch(() => { if (cache.get(pool) === found) cache.delete(pool); });
  }
  return found;
}
