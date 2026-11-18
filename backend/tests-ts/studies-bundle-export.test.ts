import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import dotenv from 'dotenv';
import {localPool} from '../src/services/studies/database';
import {digest} from '../src/services/studies/contracts';
import {Json, hashJson, jsonbText} from '../src/services/studies/review-hash';
import {STUDY_NAMESPACE, humanReviewSchema, verdictRowSchema} from '../src/services/studies/review-verdict';
import {CGU_BLUEPRINT, CGU_BLUEPRINT_HASH} from '../src/services/studies/exam-blueprint';
import {
  BUNDLE_SPEC, ENTITIES, EntityName, Overlays, Snapshot, applyOverlays, bundleKey, buildBundle, coverageRowsFromFinal, findSecrets, projectDoc, readOnly, readSnapshot,
  renderLoadScript, renderStaging, sortByBundleKey, topologicalOrder, writeBundle, unvalidatedDryValidation, reviewInput,
} from '../../scripts/studies/export_content_bundle';
import {SYNTHETIC, buildSyntheticBundle, syntheticBlueprint, syntheticOverlays, syntheticSnapshot, syntheticValidation, syntheticVectorText, scratchConstantsSql} from '../../scripts/studies/ci/build_synthetic_bundle';
import {contentReviewHash} from '../src/services/studies/review-hash';
import {contentSearchDocument, searchTextHash, topicSearchDocument} from '../src/services/studies/search-document';
import {evaluateOfficialCoverage} from '../src/services/studies/community';

type Obj = {[key: string]: any};
const root = path.resolve(__dirname, '../..');

/** Minimal parser of the staging.csv written by renderStaging: entity,ordinal,"<json with doubled quotes>". */
function parseStaging(text: string): Map<EntityName, Obj[]> {
  const out = new Map<EntityName, Obj[]>();
  for (const line of text.split('\n').filter(Boolean)) {
    const first = line.indexOf(','), second = line.indexOf(',', first + 1);
    const entity = line.slice(0, first) as EntityName;
    const quoted = line.slice(second + 1);
    expect(quoted.startsWith('"') && quoted.endsWith('"')).toBe(true);
    const doc = JSON.parse(quoted.slice(1, -1).replace(/""/g, '"'));
    out.set(entity, [...(out.get(entity) ?? []), doc]);
  }
  return out;
}
const digestOf = (name: EntityName, docs: Obj[]) => hashJson(sortByBundleKey(name, docs.map(d => projectDoc(name, d))) as unknown as Json);

function build(variant: 'plain' | 'lineage', tweak?: (s: Snapshot, o: Overlays, v: ReturnType<typeof syntheticValidation>) => void) {
  const snap = syntheticSnapshot();
  const overlays: Overlays = variant === 'lineage' ? syntheticOverlays(snap) : {fixes: [], replacements: []};
  const validation = syntheticValidation(snap, overlays);
  tweak?.(snap, overlays, validation);
  const final = applyOverlays(snap, overlays);
  const vectors = new Map<string, string>();
  for (const t of snap.topic_revisions) if (snap.nodes.some(n => n.topic_revision_id === t.id)) { const h = searchTextHash(topicSearchDocument(t)); vectors.set(h, syntheticVectorText(h)); }
  for (const r of final.revisions) { const h = searchTextHash(contentSearchDocument(r.payload)); vectors.set(h, syntheticVectorText(h)); }
  const blueprint = syntheticBlueprint();
  return () => buildBundle(snap, {blueprint, blueprintTsSha256: digest(blueprint), subjectId: SYNTHETIC.subjectId, overrides: SYNTHETIC.overrides, validation, unvalidatedDry: false,
    bundleKind: 'synthetic_ci', vectors, knownSecrets: [], overlays});
}

describe('synthetic bundle (CI fixture) in the exact bundle format', () => {
  const plain = buildSyntheticBundle('plain'), lineage = buildSyntheticBundle('lineage');
  test('counts, singleton entities and nothing that production assigns', () => {
    expect(plain.built.manifest.counts).toMatchObject({questions: 40, theories: 2, families: 40, nodes: 3, adoptions: 42, vectors: 44, verdicts: 42, fixed_items: 0, replacements: 0});
    const staged = parseStaging(renderStaging(plain.built.entities));
    for (const name of ['subject', 'curriculum_release', 'review_run']) expect(staged.get(name as EntityName)).toHaveLength(1);
    const text = renderStaging(plain.built.entities);
    for (const forbidden of ['valid_from_seq', 'valid_to_seq', 'published_seq', 'catalog_seq', 'created_by', 'epoch_id', 'search_text', 'search_fts'])
      expect(forbidden + ':' + text.includes(forbidden)).toBe(forbidden + ':false');
    for (const [name, docs] of staged) if (name !== 'subject' && name !== 'review_run') expect(docs.every(d => !('status' in d))).toBe(true);
    expect(Object.keys(staged.get('content_revision')![0]).sort()).toEqual(['author_label', 'family_id', 'generation_metadata', 'id', 'item_id', 'kind', 'payload', 'payload_hash', 'revision_no']);
    expect(staged.get('subject')![0].context).not.toHaveProperty('source_subject_id');
    expect(staged.get('curriculum_release')![0]).toMatchObject({revision_no: 1});
  });
  test('manifest digests are reproducible from the staging file through the projection twin; bundle sha = hash_json(manifest)', () => {
    for (const bundle of [plain, lineage]) {
      const staged = parseStaging(renderStaging(bundle.built.entities));
      const expected = bundle.built.manifest.expected as Obj;
      for (const name of ENTITIES) {
        const docs = staged.get(name) ?? [];
        expect(expected[name]).toEqual({count: docs.length, sha256: digestOf(name, docs)});
      }
      expect(bundle.built.bundleSha256).toBe(hashJson(bundle.built.manifest as Json));
    }
  });
  test('export is deterministic and the two variants differ', () => {
    expect(buildSyntheticBundle('plain').built.bundleSha256).toBe(plain.built.bundleSha256);
    expect(lineage.built.bundleSha256).not.toBe(plain.built.bundleSha256);
  });
  test('blueprint is carried with two hashes: jsonb hash for the database and the canonical TS digest', () => {
    const m = plain.built.manifest as Obj;
    expect(m.blueprint_hash).toBe(hashJson(plain.blueprint as unknown as Json));
    expect(m.ts_sha256).toBe(digest(plain.blueprint));
    expect(m.blueprint_hash).not.toBe(m.ts_sha256);
    expect(m.uuid_namespace).toBe(STUDY_NAMESPACE);
    expect(scratchConstantsSql(plain.blueprint)).toContain(m.blueprint_hash);
  });
  test('subject context is fully replaced and release revision_no is 1', () => {
    const m = plain.built.manifest as Obj;
    expect(Object.keys(m.prod_overrides.context).sort()).toEqual(['agent_validation', 'claude_api_validation', 'display_title', 'provenance', 'provenance_notice', 'source_subject_slug']);
    expect(m.prod_overrides.context).toMatchObject({provenance: 'content_bundle', claude_api_validation: 'not_run'});
    expect(m.prod_overrides.release_revision_no).toBe(1);
  });
  test('load script follows the documented shape and requires the mode variable', () => {
    const script = renderLoadScript('/abs/dir', 'a'.repeat(64));
    expect(script.split('\n')[0]).toBe('\\set ON_ERROR_STOP on');
    expect(script).toContain("STUDY_BUNDLE_MODE_REQUIRED");
    expect(script).toContain("\\copy study_bundle_staging(entity,ordinal,doc) FROM '/abs/dir/staging.csv' WITH (FORMAT csv)");
    expect(script).toContain("SELECT study.import_content_bundle(:'sha', :'manifest'::jsonb, :'mode');");
  });
  test('writeBundle writes the four files', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bundle-test-'));
    try { writeBundle(dir, plain.built); expect(fs.readdirSync(dir).sort()).toEqual(['bundle.sha256', 'load.psql', 'manifest.json', 'staging.csv']); } finally { fs.rmSync(dir, {recursive: true, force: true}); }
  });
  test('tree entities are staged parents first', () => {
    const staged = parseStaging(renderStaging(plain.built.entities));
    for (const name of ['taxonomy_node', 'curriculum_node'] as const) {
      const seen = new Set<string>();
      for (const d of staged.get(name)!) { if (d.parent_id) expect(seen.has(d.parent_id)).toBe(true); seen.add(d.id); }
    }
    const shuffled = [{id: 'b', parent_id: 'a'}, {id: 'c', parent_id: 'b'}, {id: 'a', parent_id: null}];
    expect(topologicalOrder('curriculum_node', shuffled as any).map(d => d.id)).toEqual(['a', 'b', 'c']);
  });
});

describe('transported-document projection twin of migration 0021', () => {
  test('BUNDLE_SPEC equals study._bundle_spec() of 0021', () => {
    const sql = fs.readFileSync(path.join(root, 'supabase/migrations/202610120021_study_content_import.sql'), 'utf8');
    const match = sql.match(/_bundle_spec\(\) RETURNS jsonb\s+LANGUAGE sql IMMUTABLE SET search_path='' AS \$\$ SELECT '(\{[\s\S]*?\})'::jsonb \$\$/);
    expect(match).not.toBeNull();
    expect(BUNDLE_SPEC).toEqual(JSON.parse(match![1]));
  });
  test('missing fields become null, extras are discarded, subject drops bundle_sha256, adoption placements are deduplicated and ordered', () => {
    expect(projectDoc('source', {id: 'x', source_key: 'k', title: 't', kind: 'law', junk: 1})).toEqual({id: 'x', source_key: 'k', title: 't', url: null, kind: 'law'});
    expect(projectDoc('subject', {id: 'x', slug: 's', title: 't', kind: 'concurso', context: {a: 1, bundle_sha256: 'h'}}).context).toEqual({a: 1});
    const placements = [{node_id: 'b', purpose: 'guided'}, {node_id: 'a', purpose: 'general'}, {node_id: 'b', purpose: 'guided'}, {node_id: 'a', purpose: 'diagnostic'}];
    expect(projectDoc('adoption', {item_id: 'i', revision_id: 'r', rationale: 'x', placements}).placements).toEqual([{node_id: 'a', purpose: 'diagnostic'}, {node_id: 'a', purpose: 'general'}, {node_id: 'b', purpose: 'guided'}]);
    expect(bundleKey('alignment', {content_revision_id: 'a', topic_revision_id: 'b', role: 'primary'})).toBe('a|b|primary');
  });
});

describe('lineage variant: corrections and replacements', () => {
  const { built } = buildSyntheticBundle('lineage');
  const staged = parseStaging(renderStaging(built.entities));
  const snap = syntheticSnapshot(), overlays = syntheticOverlays(snap);
  test('the corrected revision replaces the original; the replaced item is neither exported nor adopted; the substitute inherits the placements', () => {
    const rep = overlays.replacements[0], fix = overlays.fixes[0];
    const revisions = staged.get('content_revision')!, items = staged.get('content_item')!.map(i => i.id), adopted = staged.get('adoption')!;
    expect(revisions.map(r => r.id)).not.toContain(fix.original_revision_id);
    expect(revisions.map(r => r.id)).toContain(fix.rounds[0].revision_id);
    expect(revisions.find(r => r.id === fix.rounds[0].revision_id)).toMatchObject({item_id: fix.item_id, revision_no: 2});
    expect(items).not.toContain(rep.replaced_item_id);
    expect(items).toContain(rep.new_item_id);
    expect(adopted.map(a => a.item_id)).not.toContain(rep.replaced_item_id);
    expect(adopted.find(a => a.item_id === rep.new_item_id)!.placements).toEqual(snap.adoptions.find(a => a.item_id === rep.replaced_item_id)!.placements);
    expect(adopted.find(a => a.item_id === fix.item_id)!.revision_id).toBe(fix.rounds[0].revision_id);
    const families = staged.get('family')!;
    expect(families).toHaveLength(40);
    expect(families.find(f => f.id === rep.new_family_id)).toMatchObject({label: expect.stringMatching(/^Substituto: /), rationale: expect.stringContaining(rep.replaced_item_id)});
    const orphan = snap.revisions.find(r => r.item_id === rep.replaced_item_id)!.family_id;
    expect(families.map(f => f.id)).not.toContain(orphan);
  });
  test('verdicts: lineage and human review flags follow key-review-v3; run counts agree', () => {
    const verdicts = staged.get('verdict')!.map(v => verdictRowSchema.parse(v));
    expect(verdicts.filter(v => v.lineage === 'fix').map(v => v.human_key_review)).toEqual(['approved']);
    expect(verdicts.filter(v => v.lineage === 'replacement').map(v => v.human_key_review)).toEqual(['approved']);
    expect(verdicts.filter(v => v.lineage === 'original').every(v => v.human_key_review === 'not_required')).toBe(true);
    expect(staged.get('review_run')![0]).toMatchObject({fixed_items: 1, replacements: 1, human_key_review_required: 2, human_key_review_approved: 2, human_rule_version: 'key-review-v3'});
  });
  test('substitute and corrected metadata are whitelisted', () => {
    const revisions = staged.get('content_revision')!;
    const fixed = revisions.find(r => r.id === overlays.fixes[0].rounds[0].revision_id)!, substitute = revisions.find(r => r.id === overlays.replacements[0].new_revision_id)!;
    expect(fixed.generation_metadata).toMatchObject({original_material: true, official_question_reproduction: false});
    expect(fixed.generation_metadata).not.toHaveProperty('development_dataset');
    expect(substitute.generation_metadata).toMatchObject({replaces_item_id: overlays.replacements[0].replaced_item_id, validator: 'claude-code-subagent'});
  });
});

describe('exporter gates', () => {
  test('missing verdict, wrong review hash, wrong lineage and extra verdict are refused', () => {
    expect(build('plain', (_s, _o, v) => { v.verdicts.pop(); })).toThrow('VERDICT_MISSING');
    expect(build('plain', (_s, _o, v) => { v.verdicts[0] = {...v.verdicts[0], review_hash: 'f'.repeat(64)}; })).toThrow('VERDICT_HASH_MISMATCH');
    expect(build('plain', (_s, _o, v) => { v.verdicts[0] = {...v.verdicts[0], lineage: 'fix'}; })).toThrow('VERDICT_LINEAGE_MISMATCH');
    expect(build('plain', (_s, _o, v) => { v.verdicts.push({...v.verdicts[0], content_revision_id: '99999999-9999-4999-8999-999999999999'}); })).toThrow('VERDICT_EXTRA');
  });
  test('a payload edited after validation changes the review hash and is refused', () => {
    expect(build('plain', (s) => { (s.revisions[0].payload as any).stem = 'edited after validation'; s.revisions[0].payload_hash = hashJson(s.revisions[0].payload as any); })).toThrow('VERDICT_HASH_MISMATCH');
  });
  test('required human approvals: missing, conflicting, hash-mismatched or rejected lines are refused', () => {
    expect(build('lineage', (_s, _o, v) => { v.approvals.length = 0; })).toThrow('HUMAN_REVIEW_MISSING');
    expect(build('lineage', (_s, _o, v) => { v.approvals.push({...v.approvals[0], decision: 'rejected'}); })).toThrow('HUMAN_REVIEW_CONFLICT');
    expect(build('lineage', (_s, _o, v) => { v.approvals[0] = {...v.approvals[0], review_hash: 'e'.repeat(64)}; })).toThrow('HUMAN_REVIEW_HASH_MISMATCH');
    expect(build('lineage', (_s, _o, v) => { v.approvals[0] = {...v.approvals[0], decision: 'rejected'}; })).toThrow('HUMAN_REVIEW_NOT_APPROVED');
    expect(build('lineage', (_s, _o, v) => { v.approvals[0] = {...v.approvals[0], rule_version: 'key-review-v2'}; })).toThrow();
    for (const line of buildSyntheticBundle('lineage').approvals) expect(humanReviewSchema.safeParse(line).success).toBe(true);
  });
  test('verdict human flag must match the rule: an unapproved flag on a key change is refused', () => {
    expect(build('lineage', (_s, _o, v) => { const i = v.verdicts.findIndex(x => x.lineage === 'fix'); v.verdicts[i] = {...v.verdicts[i], human_key_review: 'not_required'}; })).toThrow('VERDICT_HUMAN_FLAG_MISMATCH');
  });
  test('run gates: counts, namespace, required-set hash and run id', () => {
    expect(build('lineage', (_s, _o, v) => { v.run = {...v.run, fixed_items: 0}; })).toThrow('RUN_COUNTS');
    expect(build('lineage', (_s, _o, v) => { v.run = {...v.run, human_required_set_sha256: 'a'.repeat(64)}; })).toThrow('RUN_HUMAN_SET');
    expect(build('lineage', (_s, _o, v) => { v.run = {...v.run, uuid_namespace: '00000000-0000-4000-8000-000000000000'}; })).toThrow('RUN_NAMESPACE');
    expect(build('plain', (_s, _o, v) => { v.run = {...v.run, canary_recall: 0.5}; })).toThrow('REVIEW_RUN_GATE');
    expect(build('plain', (_s, _o, v) => { v.run = {...v.run, unresolved_items: 1 as never}; })).toThrow('REVIEW_RUN_GATE');
  });
  test('coverage gate over the staged rows blocks the bundle (one question short in a node)', () => {
    const run = build('plain', (s, _o, v) => {
      const gone = s.revisions.find(r => r.kind === 'question' && r.payload.format === 'ABCD')!;
      s.revisions = s.revisions.filter(r => r !== gone); s.adoptions = s.adoptions.filter(a => a.item_id !== gone.item_id);
      v.verdicts = v.verdicts.filter(x => x.content_revision_id !== gone.id);
    });
    expect(run).toThrow('COVERAGE_GATE_FAILED');
  });
  test('coverage rows from the final set are evaluated by the shared TypeScript gate', () => {
    const snap = syntheticSnapshot();
    const final = applyOverlays(snap, {fixes: [], replacements: []});
    const rows = coverageRowsFromFinal(final, syntheticBlueprint());
    expect(rows).toEqual(SYNTHETIC.nodes.map(node_id => ({node_id, questions: 20, theories: 1, ce_families: 16})));
    expect(evaluateOfficialCoverage(rows, true, syntheticBlueprint())).toMatchObject({available: true, topic_count: 2});
  });
  test('fixtures, shared items, prior knowledge and created_by are refused', () => {
    expect(build('plain', s => { s.subject.context = {test_fixture: true}; })).toThrow('FIXTURE_SUBJECT_REFUSED');
    expect(build('plain', s => { s.shared_items = [s.revisions[0].item_id]; })).toThrow('SHARED_ITEM_REFUSED');
    expect(build('plain', s => { s.prior_knowledge_count = 1; })).toThrow('PRIOR_KNOWLEDGE_UNSUPPORTED');
    expect(build('plain', s => { s.revisions[0].created_by = '99999999-9999-4999-8999-999999999999'; })).toThrow('CREATED_BY_PRESENT');
    expect(build('plain', s => { s.revisions[0].payload_hash = '0'.repeat(64); })).toThrow('PAYLOAD_HASH_PARITY');
    expect(build('plain', s => { s.topic_revisions[0].contract_hash = '0'.repeat(64); })).toThrow('CONTRACT_HASH_PARITY');
  });
  test('planted secrets are detected by pattern and by known value', () => {
    expect(build('plain', s => { s.source_revisions[0].excerpt = 'x -----BEGIN PRIVATE KEY----- y'; })).toThrow('SECRET_DETECTED:source_revision');
    expect(findSecrets('postgresql://postgres:hunter2@db.example.com/x')).toContain('connection_string');
    expect(findSecrets('contains my-known-secret-value-1234 inside', ['my-known-secret-value-1234'])).toContain('known_secret_value');
    expect(findSecrets('Texto comum sobre tokens e chaves de API em redes.')).toEqual([]);
  });
  test('vectors are mandatory for every current document', () => {
    const snap = syntheticSnapshot(), overlays: Overlays = {fixes: [], replacements: []}, validation = syntheticValidation(snap, overlays), blueprint = syntheticBlueprint();
    expect(() => buildBundle(snap, {blueprint, blueprintTsSha256: 'x', subjectId: SYNTHETIC.subjectId, overrides: SYNTHETIC.overrides, validation, unvalidatedDry: false, vectors: new Map(), knownSecrets: [], overlays})).toThrow('VECTOR_MISSING');
  });
});

describe('overlays (corrections and replacements)', () => {
  test('identity, numbering, metadata, scope and placements are enforced', () => {
    const base = () => { const s = syntheticSnapshot(); return {s, o: syntheticOverlays(s)}; };
    let t = base(); t.o.fixes[0].rounds[0].revision_id = '99999999-9999-4999-8999-999999999999'; expect(() => applyOverlays(t.s, t.o)).toThrow('FIX_REVISION_ID');
    t = base(); t.o.fixes[0].rounds[0].revision_no = 9; expect(() => applyOverlays(t.s, t.o)).toThrow('FIX_REVISION_NO');
    t = base(); (t.o.fixes[0].rounds[0].generation_metadata as any).development_dataset = true; expect(() => applyOverlays(t.s, t.o)).toThrow('REVIEW_METADATA_NOT_WHITELISTED');
    t = base(); t.o.fixes[0].rounds[0].author_label = 'someone'; expect(() => applyOverlays(t.s, t.o)).toThrow('FIX_AUTHOR_LABEL');
    t = base(); t.o.replacements[0].new_item_id = '99999999-9999-4999-8999-999999999999'; expect(() => applyOverlays(t.s, t.o)).toThrow('REPLACEMENT_ITEM_ID');
    t = base(); t.s.existing_ids = new Set([t.o.replacements[0].new_item_id]); expect(() => applyOverlays(t.s, t.o)).toThrow('REPLACEMENT_ID_NOT_UNIQUE');
    t = base(); t.o.replacements[0].placements = [{node_id: SYNTHETIC.nodes[0], purpose: 'general'}]; expect(() => applyOverlays(t.s, t.o)).toThrow('REPLACEMENT_PLACEMENTS');
    t = base(); t.o.replacements[0].alignments[0].objective_keys = ['not-in-contract']; expect(() => applyOverlays(t.s, t.o)).toThrow('REPLACEMENT_OBJECTIVES');
    t = base(); t.o.replacements[0].sources = [{source_revision_id: '99999999-9999-4999-8999-999999999999', locator: 'x'}]; expect(() => applyOverlays(t.s, t.o)).toThrow('REPLACEMENT_SOURCE_SCOPE');
    t = base(); t.o.replacements[0].alignments = t.o.replacements[0].alignments.filter(a => a.role === 'primary'); expect(() => applyOverlays(t.s, t.o)).toThrow('REPLACEMENT_ALIGNMENT_ROLES');
    t = base(); t.o.replacements[0].author_label = 'someone'; expect(() => applyOverlays(t.s, t.o)).toThrow('REPLACEMENT_AUTHOR_LABEL');
    t = base(); t.o.fixes.push(t.o.fixes[0]); expect(() => applyOverlays(t.s, t.o)).toThrow('OVERLAY_DUPLICATE_ITEM');
  });
  test('a fixed theory keeps no family and a fixed question must keep one', () => {
    const s = syntheticSnapshot(), theory = s.revisions.find(r => r.kind === 'theory')!;
    const o: Overlays = {replacements: [], fixes: [{item_id: theory.item_id, original_revision_id: theory.id, run_id: SYNTHETIC.runId, rounds: [{
      round: 1, revision_id: syntheticOverlays(s).fixes[0].rounds[0].revision_id, revision_no: 2, payload: theory.payload, family_id: null, author_label: 'claude-code-subagent fix of x', generation_metadata: {} }]}]};
    expect(() => applyOverlays(s, o)).toThrow();
  });
});

describe('dry rehearsal mode', () => {
  test('placeholder validation is clearly marked and refused unless explicitly requested', () => {
    const snap = syntheticSnapshot(), final = applyOverlays(snap, {fixes: [], replacements: []});
    const validation = unvalidatedDryValidation(snap, final, r => contentReviewHash(reviewInput(r))), blueprint = syntheticBlueprint();
    const vectors = new Map<string, string>();
    for (const t of snap.topic_revisions) if (snap.nodes.some(n => n.topic_revision_id === t.id)) { const h = searchTextHash(topicSearchDocument(t)); vectors.set(h, syntheticVectorText(h)); }
    for (const r of final.revisions) { const h = searchTextHash(contentSearchDocument(r.payload)); vectors.set(h, syntheticVectorText(h)); }
    const options = {blueprint, blueprintTsSha256: 'x', subjectId: SYNTHETIC.subjectId, overrides: SYNTHETIC.overrides, validation, vectors, knownSecrets: [], overlays: {fixes: [], replacements: []}};
    const dry = buildBundle(snap, {...options, unvalidatedDry: true});
    expect(dry.manifest).toMatchObject({unvalidated_dry: true, bundle_kind: 'UNVALIDATED_DRY_NOT_FOR_PRODUCTION'});
    expect((dry.manifest as Obj).prod_overrides.context.agent_validation.status).toBe('UNVALIDATED_DRY_REHEARSAL');
    expect((dry.manifest as Obj).prod_overrides.context.provenance_notice).toMatch(/never import into production/);
    expect(dry.entities.find(e => e.name === 'review_run')!.docs[0]).toMatchObject({rubric_version: 'UNVALIDATED-DRY-REHEARSAL', summary: {unvalidated_dry: true, not_for_production: true}});
    expect(() => buildBundle(snap, {...options, unvalidatedDry: false})).toThrow('DRY_VALIDATION_REFUSED');
    const real = syntheticValidation(snap, {fixes: [], replacements: []});
    expect(() => buildBundle(snap, {...options, validation: real, unvalidatedDry: true})).toThrow('DRY_MODE_WITHOUT_OVERLAYS_ONLY');
    expect(() => buildBundle(snap, {...options, validation: null, unvalidatedDry: false})).toThrow('VALIDATION_REQUIRED');
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Local-only: the real head exported from the local database in rehearsal mode (READ ONLY). Run with STUDY_LOCAL_PARITY=1.
const local = process.env.STUDY_LOCAL_PARITY === '1' ? describe : describe.skip;
local('real CGU head from the local database (read only, unvalidated dry mode)', () => {
  let pool: ReturnType<typeof localPool>;
  beforeAll(() => { pool = localPool(dotenv.parse(fs.readFileSync(path.join(root, '.env.study-development'))).STUDY_DATABASE_URL); });
  afterAll(async () => pool?.end());

  test('the read-only transaction rejects writes', async () => {
    await expect(readOnly(pool, c => c.query('CREATE TEMP TABLE must_not_exist(a int)'))).rejects.toThrow(/read-only/);
  });
  test('closure counts, exclusions, coverage, hashes and vectors of the head', async () => {
    const snap = await readOnly(pool, c => readSnapshot(c, '0794dbc3-08d1-54f7-9c0c-3bd18a56a519'));
    const final = applyOverlays(snap, {fixes: [], replacements: []});
    const validation = unvalidatedDryValidation(snap, final, r => contentReviewHash(reviewInput(r)));
    const built = buildBundle(snap, {blueprint: CGU_BLUEPRINT as any, blueprintTsSha256: CGU_BLUEPRINT_HASH, subjectId: '0794dbc3-08d1-54f7-9c0c-3bd18a56a519',
      overrides: {slug: 'cgu-2026-infra-ti', title: 'CGU · Infraestrutura de TI', release_title: 'CGU · Infraestrutura de TI', display_title: 'CGU · Infraestrutura de TI'},
      validation, unvalidatedDry: true, vectors: new Map(), knownSecrets: [], overlays: {fixes: [], replacements: []}});
    const count = (name: EntityName) => (built.manifest.expected as Obj)[name].count;
    expect(built.manifest.counts).toMatchObject({questions: 3900, theories: 196, families: 2886, nodes: 284, adoptions: 4096, vectors: 4292});
    expect([count('source'), count('source_revision'), count('topic_revision'), count('taxonomy_release'), count('taxonomy_node'), count('classification'), count('alignment'), count('content_source')])
      .toEqual([350, 350, 196, 2, 45, 196, 7996, 8162]);
    expect(count('prerequisite')).toBe(0);
    expect((built.manifest as Obj).coverage).toMatchObject({available: true, topic_count: 195, missing_topics: 0});
    expect((built.manifest as Obj).blueprint_hash).toBe(hashJson(CGU_BLUEPRINT as any));
    expect((built.manifest as Obj).ts_sha256).toBe(CGU_BLUEPRINT_HASH);
    const staged = parseStaging(renderStaging(built.entities));
    expect(staged.get('content_revision')!.every(r => r.generation_metadata && !('created_by' in r))).toBe(true);
    expect(jsonbText(staged.get('subject')![0].context as Json)).not.toContain('source_subject_id');
    // the staged payload hash equals the generated column of the source database (checked per row by the exporter, spot-check here)
    const hashes = new Map((await pool.query('SELECT id,payload_hash FROM study.content_revisions WHERE id=ANY($1::uuid[])', [staged.get('content_revision')!.map(r => r.id)])).rows.map(r => [r.id, r.payload_hash]));
    for (const r of staged.get('content_revision')!) expect(r.payload_hash).toBe(hashes.get(r.id));
  }, 180000);
});
