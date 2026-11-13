import fs from 'node:fs';
import path from 'node:path';
import {Pool} from 'pg';
import {resolveVectorType, vectorTypeFor, cachedVectorType} from '../src/services/studies/vector-schema';
import {StudySearch, PROFILE} from '../src/services/studies/search';
import {localPool} from '../src/services/studies/database';

const vector = Array.from({length: 512}, (_, i) => i === 0 ? 1 : 0);
const queryable = (rows: any[]) => ({calls: 0, query: async function (this: any) { this.calls++; return {rows}; }});

describe('installed pgvector schema resolution', () => {
  test('accepts only public and extensions, with a validated identifier', () => {
    expect(vectorTypeFor('public')).toEqual({schema: 'public', type: 'public.vector', cosineOperator: 'OPERATOR(public.<=>)'});
    expect(vectorTypeFor('extensions').type).toBe('extensions.vector');
    for (const bad of ['pg_catalog', 'study', 'public; DROP TABLE x', 'Public', '', null, undefined, 3])
      expect(() => vectorTypeFor(bad)).toThrow('UNSUPPORTED_VECTOR_SCHEMA');
  });
  test('reads the namespace from the catalog and refuses ambiguous or missing columns', async () => {
    await expect(resolveVectorType(queryable([{nspname: 'public'}]))).resolves.toMatchObject({schema: 'public'});
    await expect(resolveVectorType(queryable([]))).rejects.toThrow('UNSUPPORTED_VECTOR_SCHEMA');
    await expect(resolveVectorType(queryable([{nspname: 'public'}, {nspname: 'extensions'}]))).rejects.toThrow('UNSUPPORTED_VECTOR_SCHEMA');
    await expect(resolveVectorType(queryable([{nspname: 'pg_temp'}]))).rejects.toThrow('UNSUPPORTED_VECTOR_SCHEMA');
  });
  test('caches per Pool and never caches a failed lookup', async () => {
    const pool = {} as Pool, other = {} as Pool;
    const good = queryable([{nspname: 'extensions'}]);
    await cachedVectorType(pool, good); await cachedVectorType(pool, good);
    expect(good.calls).toBe(1);
    await cachedVectorType(other, good);
    expect(good.calls).toBe(2);
    const bad = queryable([]), failing = {} as Pool;
    await expect(cachedVectorType(failing, bad)).rejects.toThrow('UNSUPPORTED_VECTOR_SCHEMA');
    await new Promise(resolve => setImmediate(resolve));
    await expect(cachedVectorType(failing, good)).resolves.toMatchObject({schema: 'extensions'});
  });
  test('search.ts carries no hard-coded extensions schema literal', () => {
    const source = fs.readFileSync(path.resolve(__dirname, '../src/services/studies/search.ts'), 'utf8');
    expect(source).not.toContain('extensions.');
    expect(source).toContain('cachedVectorType');
  });
  test('writes use the schema of the installed column (hosted layout: public)', async () => {
    const seen: string[] = [];
    const client = {release: () => undefined, query: async (sql: string) => {
      seen.push(sql);
      if (sql.includes('FROM study.editorial_runtime')) return {rows: [{environment: 'local', project_id: 'nofluxo-studies-local-20261012'}]};
      if (sql.includes('FROM pg_attribute')) return {rows: [{nspname: 'public'}]};
      if (sql.includes('FROM study.search_vectors WHERE')) return {rows: []};
      if (sql.includes('FROM study.search_profile')) return {rows: [{price_micro_per_token: '0.06', monthly_cap_microusd: '500000'}]};
      if (sql.includes('sum(CASE')) return {rows: [{cost: '0'}]};
      if (sql.includes('INSERT INTO study.search_jobs')) return {rows: [{id: 'job', status: 'pending'}]};
      return {rows: []};
    }};
    const pool = {connect: async () => client} as unknown as Pool;
    const search = new StudySearch(pool, {embed: async () => ({vector, tokens: 10})});
    await search.vector('texto de teste', 'document');
    const insert = seen.find(sql => sql.includes('INSERT INTO study.search_vectors'))!;
    expect(insert).toContain('$3::public.vector');
    expect(PROFILE).toBe('voyage-4-512-v1');
  });
});

const integration = process.env.STUDY_INTEGRATION === '1' ? describe : describe.skip;
integration('local database layout', () => {
  test('local stack keeps pgvector in extensions', async () => {
    const dotenv = require('dotenv');
    const env = dotenv.parse(fs.readFileSync(path.resolve(__dirname, '../../.env.local')));
    const pool = localPool(env.STUDY_DATABASE_URL);
    try { expect((await resolveVectorType(pool)).schema).toBe('extensions'); } finally { await pool.end(); }
  });
});
