import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import {localPool} from '../src/services/studies/database';
import {Json, compareCodePoints, contentReviewDoc, contentReviewHash, hashJson, jsonbText, ReviewDocInput, topicContractHash} from '../src/services/studies/review-hash';
import {contentSearchDocument, searchTextHash, topicSearchDocument} from '../src/services/studies/search-document';
import {readOnly} from '../../scripts/studies/export_content_bundle';

const base = (over: Partial<ReviewDocInput> = {}): ReviewDocInput => ({
  payload: {stem: 'x', format: 'CE', correct_boolean: true}, kind: 'question', family_id: 'f1', origin: 'ai_generated', source_identity: null,
  author_label: 'a', generation_metadata: {m: 1},
  alignments: [
    {topic_revision_id: 'b', contract_hash: 'h2', role: 'primary', objective_keys: ['k2', 'k1']},
    {topic_revision_id: 'a', contract_hash: 'h1', role: 'assesses', objective_keys: ['k1']},
    {topic_revision_id: 'a', contract_hash: 'h1', role: 'primary', objective_keys: ['k1']},
  ],
  sources: [{source_revision_id: 's2', checksum: 'c', locator: 'z'}, {source_revision_id: 's2', checksum: 'c', locator: 'a'}, {source_revision_id: 's1', checksum: 'c', locator: 'm'}],
  ...over,
});

describe('jsonb text twin (what study.hash_json hashes)', () => {
  test('matches PostgreSQL jsonb::text: key order by length then bytes, separators and escapes', () => {
    const value = {bb: 1, a: 'x\n\u0001é"\\/\t', aa: [1, 2.5, {z: null, y: true}], 'ç': [], c: {}} as Json;
    // golden value produced by PostgreSQL 17 `select '<json>'::jsonb::text`
    expect(jsonbText(value)).toBe('{"a": "x\\n\\u0001é\\"\\\\/\\t", "c": {}, "aa": [1, 2.5, {"y": true, "z": null}], "bb": 1, "ç": []}');
    expect(hashJson({b: 1, a: [1, 2]})).toBe('3813f9409eb0095bf9c8e1225c627acf867d89bd18b8856fc38588a0c8c490f3');
  });
  test('refuses numbers that cannot round-trip', () => {
    expect(() => jsonbText(1e21)).toThrow('STUDY_JSONB_NUMBER_UNSUPPORTED');
    expect(() => jsonbText(Number.MAX_SAFE_INTEGER + 2)).toThrow('STUDY_JSONB_NUMBER_UNSUPPORTED');
    expect(() => jsonbText(NaN)).toThrow('STUDY_JSONB_NUMBER_UNSUPPORTED');
  });
  test('code point ordering equals COLLATE "C" on UTF-8', () => {
    expect(compareCodePoints('a', 'B')).toBeGreaterThan(0);
    expect(compareCodePoints('Z', 'a')).toBeLessThan(0);
    expect(compareCodePoints('\u{1F600}', '￿')).toBeGreaterThan(0); // UTF-16 order would say the opposite
  });
});

describe('review document builder (seq-free, closed shapes)', () => {
  test('orders alignments by (topic_revision_id, role) and sources by (source_revision_id, locator)', () => {
    const doc = contentReviewDoc(base()) as any;
    expect(doc.alignments.map((a: any) => a.topic_revision_id + a.role)).toEqual(['aassesses', 'aprimary', 'bprimary']);
    expect(doc.sources.map((s: any) => s.source_revision_id + s.locator)).toEqual(['s1m', 's2a', 's2z']);
    expect(Object.keys(doc).sort()).toEqual(['alignments', 'author_label', 'family_id', 'generation_metadata', 'kind', 'origin', 'payload', 'source_identity', 'sources']);
  });
  test('hash does not depend on caller ordering', () => {
    const a = base(), b = base({alignments: [...base().alignments].reverse(), sources: [...base().sources].reverse()});
    expect(contentReviewHash(a)).toBe(contentReviewHash(b));
  });
  test('rejects extra or missing keys (no seqs, classifications or prior knowledge)', () => {
    const withSeq = base({alignments: [{...base().alignments[0], valid_from_seq: 7} as any]});
    expect(() => contentReviewDoc(withSeq)).toThrow('STUDY_REVIEW_DOC_SHAPE');
    expect(() => contentReviewDoc(base({sources: [{source_revision_id: 's', checksum: 'c', locator: 'l', published_seq: 3} as any]}))).toThrow('STUDY_REVIEW_DOC_SHAPE');
    expect(() => contentReviewDoc({...base(), published_seq: 1} as any)).toThrow('STUDY_REVIEW_DOC_SHAPE');
    expect(() => contentReviewDoc({...base(), payload: undefined} as any)).toThrow('STUDY_REVIEW_DOC_SHAPE');
    expect(() => contentReviewDoc(base({alignments: [{topic_revision_id: 'a', contract_hash: 'h', role: 'primary'} as any]}))).toThrow('STUDY_REVIEW_DOC_SHAPE');
  });
  test('any change in a bound field changes the hash', () => {
    const h = contentReviewHash(base());
    expect(contentReviewHash(base({payload: {stem: 'x', format: 'CE', correct_boolean: false}}))).not.toBe(h);
    expect(contentReviewHash(base({author_label: 'b'}))).not.toBe(h);
    expect(contentReviewHash(base({generation_metadata: {m: 2}}))).not.toBe(h);
  });
});

describe('search document twin (migration 0014)', () => {
  test('content document joins stem, summary, body and explanation with newlines and caps at 8000 characters', () => {
    expect(contentSearchDocument({stem: 'S', explanation: 'E'})).toBe('S\n\n\nE');
    expect(contentSearchDocument({summary: 'Sum', body_markdown: 'B'})).toBe('\nSum\nB\n');
    expect(Array.from(contentSearchDocument({stem: '😀'.repeat(9000)})).length).toBe(8000);
    expect(searchTextHash('a')).toBe('ca978112ca1bbdcafac231b39a23dc4da786eff8147c4e72b9807785afee48bb');
  });
  test('topic document uses jsonb text of objectives and exclusions', () => {
    expect(topicSearchDocument({title: 'T', scope: 'sc', depth: 'd', objectives: [{key: 'k', description: 'x'}], exclusions: ['e']}))
      .toBe('T\nsc\nd\n[{"key": "k", "description": "x"}]\n["e"]');
  });
  test('topic contract hash twin is the hash of the closed contract object', () => {
    const t = {title: 'T', language: 'pt-BR', scope: 's', objectives: [{key: 'k', description: 'd'}], exclusions: [], depth: 'x', normative_context: []};
    expect(topicContractHash(t)).toBe(hashJson(t as unknown as Json));
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Local-only parity against the real database (READ ONLY). Run with STUDY_LOCAL_PARITY=1.
const local = process.env.STUDY_LOCAL_PARITY === '1' ? describe : describe.skip;
local('500 real revisions: TypeScript twins versus PostgreSQL', () => {
  const root = path.resolve(__dirname, '../..');
  let pool: ReturnType<typeof localPool>;
  beforeAll(() => { pool = localPool(dotenv.parse(fs.readFileSync(path.join(root, '.env.study-development'))).STUDY_DATABASE_URL); });
  afterAll(async () => pool?.end());

  const sample = `SELECT r.id FROM study.subject_heads h CROSS JOIN LATERAL study.resolve_adoptions(h.release_id) a JOIN study.content_revisions r ON r.id=a.revision_id
    WHERE h.subject_id='0794dbc3-08d1-54f7-9c0c-3bd18a56a519' ORDER BY md5(r.id::text) LIMIT 500`;

  test('hash_json, payload_hash, contract_hash and generation_metadata text', async () => {
    const rows = await readOnly(pool, async c => (await c.query(`SELECT r.payload,r.payload::text payload_text,r.payload_hash,r.generation_metadata,r.generation_metadata::text metadata_text,
      study.hash_json(r.generation_metadata) metadata_hash FROM study.content_revisions r WHERE r.id IN(${sample})`)).rows);
    expect(rows).toHaveLength(500);
    for (const r of rows) {
      expect(jsonbText(r.payload)).toBe(r.payload_text);
      expect(hashJson(r.payload)).toBe(r.payload_hash);
      expect(jsonbText(r.generation_metadata)).toBe(r.metadata_text);
      expect(hashJson(r.generation_metadata)).toBe(r.metadata_hash);
    }
    const topics = await readOnly(pool, async c => (await c.query('SELECT title,language,scope,objectives,exclusions,depth,normative_context,contract_hash FROM study.topic_revisions WHERE status=\'published\' ORDER BY id LIMIT 500')).rows);
    for (const t of topics) expect(topicContractHash(t)).toBe(t.contract_hash);
  }, 120000);

  test('review hash equals the SQL builder expression of section 4.1 (and study.content_review_hash when 0020 is applied)', async () => {
    const result = await readOnly(pool, async c => {
      const has = (await c.query("SELECT to_regprocedure('study.content_review_hash(uuid)') f")).rows[0].f !== null;
      const rows = (await c.query(`SELECT r.id,r.payload,r.kind,r.family_id,i.origin,i.source_identity,r.author_label,r.generation_metadata,
        coalesce((SELECT jsonb_agg(jsonb_build_object('topic_revision_id',a.topic_revision_id,'contract_hash',t.contract_hash,'role',a.role,'objective_keys',to_jsonb(a.objective_keys))
          ORDER BY a.topic_revision_id::text COLLATE "C",a.role COLLATE "C") FROM study.content_alignments a JOIN study.topic_revisions t ON t.id=a.topic_revision_id WHERE a.content_revision_id=r.id),'[]'::jsonb) alignments,
        coalesce((SELECT jsonb_agg(jsonb_build_object('source_revision_id',x.source_revision_id,'checksum',s.checksum,'locator',x.locator)
          ORDER BY x.source_revision_id::text COLLATE "C",x.locator COLLATE "C") FROM study.content_sources x JOIN study.source_revisions s ON s.id=x.source_revision_id WHERE x.content_revision_id=r.id),'[]'::jsonb) sources,
        study.hash_json(jsonb_build_object('kind',r.kind,'payload',r.payload,'family_id',r.family_id,'origin',i.origin,'source_identity',i.source_identity,'author_label',r.author_label,
          'generation_metadata',r.generation_metadata,'alignments',coalesce((SELECT jsonb_agg(jsonb_build_object('topic_revision_id',a.topic_revision_id,'contract_hash',t.contract_hash,'role',a.role,'objective_keys',to_jsonb(a.objective_keys))
          ORDER BY a.topic_revision_id::text COLLATE "C",a.role COLLATE "C") FROM study.content_alignments a JOIN study.topic_revisions t ON t.id=a.topic_revision_id WHERE a.content_revision_id=r.id),'[]'::jsonb),
          'sources',coalesce((SELECT jsonb_agg(jsonb_build_object('source_revision_id',x.source_revision_id,'checksum',s.checksum,'locator',x.locator)
          ORDER BY x.source_revision_id::text COLLATE "C",x.locator COLLATE "C") FROM study.content_sources x JOIN study.source_revisions s ON s.id=x.source_revision_id WHERE x.content_revision_id=r.id),'[]'::jsonb))) sql_hash
        ${has ? ',study.content_review_hash(r.id) function_hash' : ''}
        FROM study.content_revisions r JOIN study.content_items i ON i.id=r.item_id WHERE r.id IN(${sample})`)).rows;
      return {has, rows};
    });
    expect(result.rows).toHaveLength(500);
    for (const r of result.rows) {
      const ts = contentReviewHash({payload: r.payload, kind: r.kind, family_id: r.family_id, origin: r.origin, source_identity: r.source_identity, author_label: r.author_label,
        generation_metadata: r.generation_metadata, alignments: [...r.alignments].reverse(), sources: [...r.sources].reverse()});
      expect(ts).toBe(r.sql_hash);
      if (result.has) expect(ts).toBe(r.function_hash);
    }
  }, 120000);

  test('search documents and their hashes equal refresh_search_documents output', async () => {
    const rows = await readOnly(pool, async c => (await c.query(`SELECT d.kind,d.revision_id,d.document,d.text_hash,r.payload,t.title,t.scope,t.depth,t.objectives,t.exclusions
      FROM study.search_documents d LEFT JOIN study.content_revisions r ON r.id=d.revision_id AND d.kind<>'topic' LEFT JOIN study.topic_revisions t ON t.id=d.revision_id AND d.kind='topic'
      WHERE d.revision_id IN(${sample}) OR d.kind='topic' ORDER BY d.revision_id LIMIT 700`)).rows);
    expect(rows.length).toBeGreaterThan(500);
    for (const d of rows) {
      const doc = d.kind === 'topic' ? topicSearchDocument(d) : contentSearchDocument(d.payload);
      expect(doc).toBe(d.document);
      expect(searchTextHash(doc)).toBe(d.text_hash);
    }
  }, 120000);
});
