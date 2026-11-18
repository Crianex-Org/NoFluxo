import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {hashJson} from '../src/services/studies/review-hash';
import {STUDY_NAMESPACE, uuidV5, encodeChecks, encodeItem, fixRevisionId, FIX_METADATA_KEYS, QuestionChecks, TheoryChecks} from '../src/services/studies/review-verdict';
import {
  Canary, Corpus, CorpusInput, assertBlind, assertTokenLimit, assignCanaries, batchPlan, buildCorpus, buildPacket, buildSelection, canariesCommit, deepScanForbiddenKeys,
  overlayFixes, packByNode, reviewHashOf, specFromCanary, specFromRevision, validateCanaries, writePacket, STAGE_LIMIT_FIRST_PASS, writeJson, readFixFiles, packetBinding,
  firstMultipleChoiceBatch, assertFixPayloadKeys,
} from '../../scripts/studies/review_pilot_lib';
import {validateBlind, validateCompact, validateFix, extract, auditTranscript, validatorFor, asObject} from '../../scripts/studies/extract_journal';
import {renderChildScript, renderParentScript, buildPrompt, generateWaves, blindSchema, compactSchema, jobRuleData, childValid, buildJob, DEFAULT_CONCURRENCY, GUIDE_DIGEST, NO_TOOLS_RULE} from '../../scripts/studies/build_workflow_waves';
import {compile, decideAppearance, projectCampaign} from '../../scripts/studies/compile_review_verdicts';
import {buildFixRound, applyFixOutputs} from '../../scripts/studies/apply_fixes';
import {firstPassSpecs} from '../../scripts/studies/build_review_packets';

const id = (n: string) => uuidV5(STUDY_NAMESPACE, 'pilot-test|' + n);
const SEED = 'pilot-test-seed';
const NODES = 12;
const KEY_EXPLANATION = 'EXPLICACAO-SECRETA-DO-GABARITO-que-nao-pode-vazar';
const RATIONALE = 'JUSTIFICATIVA-DE-DIFICULDADE-secreta-nao-vazar';

function fixture(): CorpusInput {
  const nodes: any[] = [{id: id('root'), parent_id: null, title: 'Raiz', position: 0, topic_revision_id: null}, {id: id('group'), parent_id: id('root'), title: 'Grupo 1', position: 0, topic_revision_id: null}];
  const topic_revisions: any[] = [], revisions: any[] = [], adoptions: any[] = [], source_revisions: any[] = [], sources: any[] = [];
  sources.push({id: id('src'), source_key: 'k', title: 'Fonte', url: null, kind: 'author_reference'});
  for (let n = 0; n < NODES; n++) {
    const node = id('node' + n), topic = id('topic' + n), srcRev = id('srcrev' + n);
    nodes.push({id: node, parent_id: id('group'), title: `Item ${n}`, position: n, topic_revision_id: topic});
    topic_revisions.push({id: topic, topic_id: id('t' + n), revision_no: 1, title: `Tópico ${n}`, language: 'pt-BR', scope: 'escopo', objectives: [{key: 'o1', description: 'obj'}], exclusions: [], depth: 'x', normative_context: [], contract_hash: 'h'.repeat(64), status: 'published'});
    source_revisions.push({id: srcRev, source_id: id('src'), revision_no: 1, checksum: 'c'.repeat(64), checksum_kind: 'sha256', locator: 'loc', reference_date: null, excerpt: `Excerto do tópico ${n}.`, rights_notes: ''});
    const mk = (kind: string, tag: string, payload: any) => {
      const rid = id(`rev-${n}-${tag}`), iid = id(`item-${n}-${tag}`);
      revisions.push({id: rid, item_id: iid, kind, revision_no: 1, payload, family_id: kind === 'question' ? id('fam' + n + tag) : null, created_by: null, author_label: 'autor', generation_metadata: {original_material: true, syllabus_key: 'k', authoring_run: 'r'}, status: 'published', payload_hash: 'p'.repeat(64), origin: 'ai_generated', source_identity: null,
        alignments: [{topic_revision_id: topic, role: kind === 'question' ? 'primary' : 'teaches', objective_keys: ['o1'], contract_hash: 'h'.repeat(64)}], sources: [{source_revision_id: srcRev, checksum: 'c'.repeat(64), locator: 'loc'}]});
      adoptions.push({item_id: iid, revision_id: rid, rationale: 'r', placements: [{node_id: node, purpose: kind === 'theory' ? 'theory' : 'general'}]});
    };
    mk('theory', 'T', {summary: 'resumo', body_markdown: `# Teoria ${n}\ncorpo`});
    mk('question', 'CE', {format: 'CE', stem: `Afirmação ${n} sobre o tópico.`, correct_boolean: true, explanation: KEY_EXPLANATION + n, difficulty: 2, difficulty_rationale: RATIONALE + n});
    mk('question', 'AB', {format: 'ABCD', stem: `Pergunta ${n}?`, options: ['A', 'B', 'C', 'D'].map(l => ({id: l, text: `opção ${l} ${n}`})), correct_option_id: 'A', distractor_explanations: {B: 'DISTRATOR-SECRETO-B-nao-vazar-1', C: 'DISTRATOR-SECRETO-C-nao-vazar-2', D: 'DISTRATOR-SECRETO-D-nao-vazar-3'}, explanation: KEY_EXPLANATION + 'ab' + n, difficulty: 3, difficulty_rationale: RATIONALE + 'ab' + n});
    mk('question', 'AE', {format: 'ABCDE', stem: `Qual alternativa ${n}?`, options: ['A', 'B', 'C', 'D', 'E'].map(l => ({id: l, text: `alt ${l} ${n}`})), correct_option_id: 'E', distractor_explanations: {A: 'DISTRATOR-SECRETO-A-nao-vazar-9', B: 'DISTRATOR-SECRETO-B-nao-vazar-8', C: 'DISTRATOR-SECRETO-C-nao-vazar-7', D: 'DISTRATOR-SECRETO-D-nao-vazar-6'}, explanation: KEY_EXPLANATION + 'ae' + n, difficulty: 4, difficulty_rationale: RATIONALE + 'ae' + n});
  }
  return {release: {id: id('release'), title: 't', source_revision_id: null, revision_no: 1, status: 'published'}, committed_seq: 1, nodes, adoptions, revisions, topic_revisions, source_revisions, sources, item_max_revision_no: new Map()} as unknown as CorpusInput;
}
const rev = (c: Corpus, n: number, tag: string) => c.revisions.get(id(`rev-${n}-${tag}`))!;
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'pilot-test-'));
const okQ: QuestionChecks = {answer_key: 'ok', answer_key_confidence: 'high', single_correct: 'ok', ce_absolute_terms: 'ok', option_cues: 'ok', explanation: 'ok', distractors: 'ok', alignment: 'ok', edital_scope: 'ok', portuguese: 'ok', source_support: 'ok', rights: 'no_evidence_of_copying', currency: 'ok', difficulty_rationale: 'consistent'};
const okT: TheoryChecks = {conceptual_correctness: 'ok', teaches_coverage: 'ok', internal_consistency: 'ok', answer_leakage: 'none', markdown_mathjax: 'valid', portuguese: 'ok', source_support: 'ok', rights: 'no_evidence_of_copying', currency: 'ok'};
const s1 = (i: number, answer: string | null, confidence = 'high', self = 'ok') => ({i, independent_answer: answer, justification: 'j', confidence, self_contained: self});
const c1 = (i: number, kind: 'question' | 'theory', over: Record<string, string> = {}, dup: number | null = null, f: {k: string; t: string}[] = []) =>
  encodeItem({index: i, kind, checks: {...(kind === 'question' ? okQ : okT), ...over} as Record<string, string>, dup, findings: f});
const indexOf = (map: {items: {revision_id: string | null; canary_id: string | null}[]}, revId: string) => map.items.findIndex(m => m.revision_id === revId);
const writeStage = (root: string, stage: string, batch: string, items: unknown[]) =>
  writeJson(path.join(root, stage === 'fix' ? 'fixout' : stage, `${batch}.json`), {stage, batch, ...packetBinding(root, stage as any, batch), items});

describe('selection and batches', () => {
  const c = buildCorpus(fixture());
  test('topic order is the depth-first curriculum order; last batch absorbs the remainder', () => {
    expect(c.order).toHaveLength(NODES);
    expect(c.order[0]).toBe(id('node0'));
    const plan = batchPlan(c.order, 5);
    expect(plan.map(p => p.node_ids.length)).toEqual([5, 7]);
    expect(batchPlan(Array.from({length: 196}, (_, i) => String(i)), 5).map(p => p.node_ids.length).filter(n => n !== 5)).toEqual([6]);
  });
  test('deterministic selection: items of 5 contiguous contracts + decoys from other contracts', () => {
    const a = buildSelection(c, {batches: [1, 2], seed: SEED, decoys: 3, batchSize: 4});
    const b = buildSelection(c, {batches: [1, 2], seed: SEED, decoys: 3, batchSize: 4});
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    expect(a.batches.map(x => x.node_ids.length)).toEqual([4, 4]);
    for (const batch of a.batches) {
      const real = a.items.filter(i => i.batch === batch.batch && !i.is_decoy), decoys = a.items.filter(i => i.batch === batch.batch && i.is_decoy);
      expect(real).toHaveLength(batch.node_ids.length * 4);
      expect(decoys).toHaveLength(3);
      for (const d of decoys) { expect(batch.node_ids).not.toContain(d.node_id); expect(d.kind).toBe('question'); expect(d.review_hash).toMatch(/^[0-9a-f]{64}$/); }
    }
    expect(buildSelection(c, {batches: [1, 2], seed: 'other', decoys: 3, batchSize: 4}).items.filter(i => i.is_decoy).map(i => i.revision_id)).not.toEqual(a.items.filter(i => i.is_decoy).map(i => i.revision_id));
  });
});

describe('blind packets (stage 1 and tie-break)', () => {
  const c = buildCorpus(fixture());
  const sel = buildSelection(c, {batches: [1, 2], seed: SEED, decoys: 3, batchSize: 4});
  test('stage1 packet carries no key, explanation, rationale or metadata (deep scan) and no theories', () => {
    const specs = firstPassSpecs(c, sel, 1, 'stage1', []);
    expect(specs.every(s => s.kind === 'question')).toBe(true);
    const b = buildPacket(c, 'stage1', '1', specs, {seed: SEED});
    expect(deepScanForbiddenKeys(b.packet)).toEqual([]);
    const text = JSON.stringify(b.packet);
    for (const secret of ['correct_option_id', 'correct_boolean', 'explanation', 'distractor_explanations', 'difficulty_rationale', 'generation_metadata', 'author_label', KEY_EXPLANATION, RATIONALE, 'DISTRATOR-SECRETO']) expect(text).not.toContain(secret);
    expect(b.packet.items.map((i: {i: number}) => i.i)).toEqual(Array.from({length: b.map.n}, (_, i) => i));
    expect(b.packet.items.every((i: Record<string, unknown>) => !('revision_id' in i) && !('item_id' in i))).toBe(true);
    expect(b.map.items.every(m => m.revision_id !== null)).toBe(true); // the mapping lives only in the map
  });
  test('assertBlind rejects a planted key field or copied explanation', () => {
    const specs = firstPassSpecs(c, sel, 1, 'stage1', []);
    const b = buildPacket(c, 'stage1', '1', specs, {seed: SEED});
    expect(() => assertBlind({...b.packet, items: [{i: 0, correct_option_id: 'A'}]}, specs)).toThrow('PACKET_NOT_BLIND');
    expect(() => assertBlind({...b.packet, topics: [{note: String(specs[0].payload.explanation)}]}, specs)).toThrow('PACKET_NOT_BLIND');
  });
  test('index order is a deterministic shuffle that differs between stages', () => {
    const specs = firstPassSpecs(c, sel, 1, 'stage2', []);
    const a = buildPacket(c, 'stage2', '1', specs, {seed: SEED}), b = buildPacket(c, 'stage2', '1', specs, {seed: SEED});
    expect(a.map).toEqual(b.map);
    const q = firstPassSpecs(c, sel, 1, 'stage1', []);
    const m1 = buildPacket(c, 'stage1', '1', q, {seed: SEED}).map.items.map(x => x.revision_id);
    expect(m1).not.toEqual([...m1].sort());
  });
  test('tie-break packets are blind, packed per node, never splitting a node', () => {
    const specs = c.order.slice(0, 4).flatMap(n => (c.adopted.get(n) ?? []).filter(r => c.revisions.get(r)!.kind === 'question').map(r => specFromRevision(c, r)));
    const one = buildPacket(c, 'tiebreak', 'p', specs.filter(x => x.node_id === c.order[0]), {seed: SEED}).tokens;
    const limit = Math.ceil(one * 2.2);
    const bins = packByNode(c, 'tiebreak', 't1', specs, limit, {seed: SEED});
    expect(bins.length).toBeGreaterThan(1);
    const nodesPerBin = bins.map(b => new Set(b.map.items.map(m => m.node_id)));
    const seen = new Set<string>();
    for (const s of nodesPerBin) for (const n of s) { expect(seen.has(n)).toBe(false); seen.add(n); }
    for (const b of bins) { expect(b.tokens).toBeLessThanOrEqual(limit); expect(deepScanForbiddenKeys(b.packet)).toEqual([]); }
    expect(() => packByNode(c, 'tiebreak', 't1', specs, 50, {seed: SEED})).toThrow('PACKET_TOKEN_LIMIT');
  });
});

describe('stage 2 packets and token refusal', () => {
  const c = buildCorpus(fixture());
  const sel = buildSelection(c, {batches: [1, 2], seed: SEED, decoys: 3, batchSize: 4});
  test('stage2 has keys and explanations, no generation_metadata, extras only for decoy nodes', () => {
    const b = buildPacket(c, 'stage2', '1', firstPassSpecs(c, sel, 1, 'stage2', []), {seed: SEED});
    const text = JSON.stringify(b.packet);
    expect(text).toContain('correct_option_id'); expect(text).toContain(KEY_EXPLANATION);
    expect(text).not.toContain('generation_metadata'); expect(text).not.toContain('author_label');
    expect(b.map.m).toBeGreaterThan(0);
    expect(b.map.extras.every(e => e.x >= b.map.n)).toBe(true);
    expect(b.map.n).toBe(sel.items.filter(i => i.batch === 1).length);
  });
  test('refuses packets above the token ceiling (65 000 first pass)', () => {
    const big = specFromRevision(c, rev(c, 0, 'T').id);
    big.payload = {summary: 's', body_markdown: 'x'.repeat(250_000)};
    const b = buildPacket(c, 'stage2', 'big', [big], {seed: SEED});
    expect(b.tokens).toBeGreaterThan(65_000);
    expect(() => assertTokenLimit(b, STAGE_LIMIT_FIRST_PASS)).toThrow('PACKET_TOKEN_LIMIT');
    expect(() => assertTokenLimit(buildPacket(c, 'stage2', 'ok', [specFromRevision(c, rev(c, 0, 'CE').id)], {seed: SEED}), STAGE_LIMIT_FIRST_PASS)).not.toThrow();
  });
});

describe('fix packets', () => {
  const c = buildCorpus(fixture());
  test('carry only failure reasons, the contract, excerpts and the full theory; no stage-1 data', () => {
    const q = rev(c, 1, 'AB');
    const spec = specFromRevision(c, q.id);
    spec.failure = {reasons: ['explanation'], checks: {explanation: 'inconsistent'}, findings: [{k: 'explanation', t: 'A explicação contradiz a chave.'}]};
    const [b] = packByNode(c, 'fix', 'f1', [spec], 55_000, {seed: SEED});
    const text = JSON.stringify(b.packet);
    for (const forbidden of ['independent_answer', 'justification', 'self_contained', 'needs_external_context', 'stage1', 'confidence']) expect(text).not.toContain(forbidden);
    expect(b.packet.theories[0].payload.body_markdown).toContain('Teoria 1');
    expect(b.packet.items[0].failures.reasons).toEqual(['explanation']);
    expect(b.packet.topics[0].objectives).toBeDefined(); expect(b.packet.sources.length).toBe(1);
    expect(text).not.toContain('generation_metadata');
  });
});

describe('journal extraction validators', () => {
  const c = buildCorpus(fixture());
  const sel = buildSelection(c, {batches: [1], seed: SEED, decoys: 3, batchSize: 4});
  const q1 = buildPacket(c, 'stage1', '1', firstPassSpecs(c, sel, 1, 'stage1', []), {seed: SEED});
  const q2 = buildPacket(c, 'stage2', '1', firstPassSpecs(c, sel, 1, 'stage2', []), {seed: SEED});
  const blindItems = (n: number, answer = (i: number) => (q1.map.items[i].format === 'CE' ? 'C' : 'A')) =>
    Array.from({length: n}, (_, i) => ({i, answer: answer(i), confidence: 'high', justification: 'j', self_contained: 'ok'}));
  const compactItems = (map: typeof q2.map) => map.items.map((m, i) => encodeItem({index: i, kind: m.kind, checks: (m.kind === 'question' ? okQ : okT) as Record<string, string>, dup: null, findings: []}));
  test('accepts an exact permutation and normalizes to Stage1', () => {
    const items = blindItems(q1.map.n).reverse();
    const out = validateBlind({items}, q1.map) as {i: number; independent_answer: string}[];
    expect(out.map(o => o.i)).toEqual(Array.from({length: q1.map.n}, (_, i) => i));
    expect(out[0]).toMatchObject({independent_answer: expect.any(String), self_contained: 'ok'});
  });
  test('rejects non-permutation indexes, wrong sizes, impossible answers', () => {
    const items = blindItems(q1.map.n);
    expect(() => validateBlind({items: [...items.slice(1), {...items[0], i: items[1].i}]}, q1.map)).toThrow('REVIEW_INDEX_PERMUTATION');
    expect(() => validateBlind({items: items.slice(1)}, q1.map)).toThrow('REVIEW_INDEX_PERMUTATION');
    expect(() => validateBlind({items: [...items, {...items[0], i: q1.map.n}]}, q1.map)).toThrow('REVIEW_INDEX_PERMUTATION');
    const ceIndex = q1.map.items.findIndex(m => m.format === 'CE');
    expect(() => validateBlind({items: items.map(x => (x.i === ceIndex ? {...x, answer: 'B'} : x))}, q1.map)).toThrow('REVIEW_ANSWER_FORMAT');
    expect(() => validateBlind({items: items.map(x => ({...x, confidence: 'certain'}))}, q1.map)).toThrow();
  });
  test('compact stage 2 output: permutation, size, dup range and targets', () => {
    const items = compactItems(q2.map);
    expect(validateCompact({items}, q2.map)).toHaveLength(q2.map.n);
    expect(() => validateCompact({items: items.slice(1)}, q2.map)).toThrow();
    expect(() => validateCompact({items: [...items.slice(1), {...items[0], i: items[1].i}]}, q2.map)).toThrow('REVIEW_INDEX_PERMUTATION');
    const qi = q2.map.items.findIndex(m => m.kind === 'question'), ti = q2.map.items.findIndex(m => m.kind === 'theory');
    expect(() => validateCompact({items: items.map((x, i) => (i === qi ? {...x, dup: qi} : x))}, q2.map)).toThrow('REVIEW_DUP_INDEX');
    expect(() => validateCompact({items: items.map((x, i) => (i === qi ? {...x, dup: q2.map.n + q2.map.m} : x))}, q2.map)).toThrow('REVIEW_DUP_INDEX');
    expect(() => validateCompact({items: items.map((x, i) => (i === qi ? {...x, dup: ti} : x))}, q2.map)).toThrow('REVIEW_DUP_TARGET');
    expect(() => validateCompact({items: items.map((x, i) => (i === ti ? {...x, dup: qi} : x))}, q2.map)).toThrow('REVIEW_DUP_INDEX');
    expect(validateCompact({items: items.map((x, i) => (i === qi ? {...x, dup: q2.map.n} : x))}, q2.map)).toHaveLength(q2.map.n);
  });
  test('fix outputs need a valid envelope', () => {
    const [b] = packByNode(c, 'fix', 'f1', [specFromRevision(c, rev(c, 0, 'AB').id)], 55_000, {seed: SEED});
    const payload = {...rev(c, 0, 'AB').payload, stem: 'Novo?'};
    expect(validateFix({items: [{i: 0, payload, change_note: 'x'}]}, b.map)).toHaveLength(1);
    expect(() => validateFix({items: [{i: 0, payload: {...payload, correct_option_id: 'Z', distractor_explanations: {A: 'a', B: 'b', C: 'c', D: 'd'}}, change_note: 'x'}]}, b.map)).toThrow('KEY_NOT_IN_OPTIONS');
  });
  test('extract() maps journal results by label, rejects invalid ones and lists them', () => {
    const root = tmp();
    writePacket(root, q1);
    const sha = packetBinding(root, 'stage1', '1').packet_sha256.slice(0, 12);
    const lines = [
      {type: 'started', key: 'k1', agentId: 'a1', label: `stage1:1:a1:${sha}`, phase: 'Review'},
      {type: 'result', key: 'k1', agentId: 'a1', result: {items: blindItems(q1.map.n).slice(1)}},
      {type: 'started', key: 'k2', agentId: 'a2', label: `stage1:1:a2:${sha}`, phase: 'Review'},
      {type: 'result', key: 'k2', agentId: 'a2', result: {items: blindItems(q1.map.n)}},
    ];
    fs.mkdirSync(path.join(root, 'runtime/waves/stage1'), {recursive: true});
    writeJson(path.join(root, 'runtime/waves/stage1/waves.json'), {expected: [{batch: '1', ...packetBinding(root, 'stage1', '1')}, {batch: '2', packet_sha256: 'a'.repeat(64), map_sha256: 'b'.repeat(64)}]});
    fs.writeFileSync(path.join(root, 'j.jsonl'), lines.map(l => JSON.stringify(l)).join('\n'));
    const r = extract(root, path.join(root, 'j.jsonl'), 'stage1', {audit: false});
    expect(r.extracted).toBe(1); expect(r.invalid).toEqual([`stage1:1:a1:${sha}:REVIEW_INDEX_PERMUTATION`]); expect(r.missing).toEqual(['stage1:2']);
    const manifest = JSON.parse(fs.readFileSync(path.join(root, 'stage1/manifest.json'), 'utf8'));
    expect(manifest.files['1'].file_sha256).toMatch(/^[0-9a-f]{64}$/); expect(manifest.files['1'].line_sha256).toHaveLength(q1.map.n);
  });
});

describe('canaries', () => {
  const c = buildCorpus(fixture());
  const sel = buildSelection(c, {batches: [1, 2], seed: SEED, decoys: 3, batchSize: 4});
  const base = rev(c, 6, 'AB');
  const wrongKey = {...base.payload, correct_option_id: 'C', distractor_explanations: {A: 'expl a', B: 'expl b', D: 'expl d'}};
  const canary = (cid: string, over: Partial<Canary> = {}): Canary => ({canary_id: cid, base_revision_id: base.id, kind: 'question', defect: 'wrong_key', target_check: 'answer_key', payload: wrongKey, ...over});
  test('validation: target check, envelope, unique ids, base existence', () => {
    expect(validateCanaries([canary('a')], c)).toHaveLength(1);
    expect(() => validateCanaries([canary('a', {target_check: 'nope'})], c)).toThrow('CANARY_TARGET_CHECK');
    expect(() => validateCanaries([canary('a', {target_check: 'conceptual_correctness'})], c)).toThrow('CANARY_TARGET_CHECK');
    expect(() => validateCanaries([canary('a'), canary('a')], c)).toThrow('CANARY_ID_DUPLICATE');
    expect(() => validateCanaries([canary('a', {payload: {...base.payload, correct_option_id: 'Z', distractor_explanations: {A: 'a', B: 'b', C: 'c', D: 'd'}}})], c)).toThrow('KEY_NOT_IN_OPTIONS');
    expect(() => validateCanaries([canary('a', {base_revision_id: id('missing')})], c)).toThrow('CANARY_BASE_UNKNOWN');
  });
  test('commit binds canaries and salt; assignment avoids batches that contain the source contract', () => {
    const list = [canary('a'), canary('b')];
    expect(canariesCommit(list, 'salt1')).not.toBe(canariesCommit(list, 'salt2'));
    expect(canariesCommit(list, 'salt1')).toBe(canariesCommit(JSON.parse(JSON.stringify(list)), 'salt1'));
    const assigned = assignCanaries(list, sel, c);
    const batchOfBase = sel.batches.find(b => b.node_ids.includes(base.node_id))!.batch;
    for (const b of assigned.values()) expect(b).not.toBe(batchOfBase);
    const specs = firstPassSpecs(c, sel, [1, 2].find(b => b !== batchOfBase)!, 'stage1', list);
    expect(specs.filter(s => s.ref.canary_id).length).toBe(2);
    const packet = buildPacket(c, 'stage1', 'x', specs, {seed: SEED});
    expect(deepScanForbiddenKeys(packet.packet)).toEqual([]);
    expect(JSON.stringify(packet.packet)).not.toContain('wrong_key');
  });
});

describe('workflow waves', () => {
  const jobs = [{batch: '1', n: 3, m: 0, prompt: 'PROMPT "quoted" \n text', schema: blindSchema(3), checker: 'blind' as const, sha12: 'abcdef012345', kinds: ['question', 'question', 'question'], formats: ['CE', 'ABCD', 'ABCDE'], badDup: [], ...jobRuleData()}];
  const run = async (src: string, args: unknown, agentImpl: (p: string, o: any) => any) => {
    const body = src.replace('export const meta =', 'const meta =');
    const Async = Object.getPrototypeOf(async function () { /* */ }).constructor;
    const calls: any[] = [];
    const fn = new Async('args', 'agent', 'parallel', 'phase', 'workflow', 'log', body + '\n');
    const result = await fn(args, async (p: string, o: any) => { calls.push({p, o}); return agentImpl(p, o); }, async (thunks: (() => Promise<unknown>)[]) => Promise.all(thunks.map(t => t())), () => undefined, async () => [], () => undefined);
    return {result, calls};
  };
  test('meta is a pure literal first; child uses the reviewer agentType and attempt labels, returns counts only', async () => {
    const src = renderChildScript('stage1', 1, jobs);
    expect(src).not.toMatch(/canary/i); // wave jobs carry a plain list of disallowed dup targets, not labelled canary flags
    expect(src.startsWith('export const meta = {')).toBe(true);
    const metaText = src.slice('export const meta = '.length, src.indexOf('\n}\n') + 2);
    expect(() => new Function('return (' + metaText + ')')()).not.toThrow();
    expect(new Function('return (' + metaText + ')')().name).toBe('cgu-review-stage1-wave-1');
    expect(metaText).not.toMatch(/\$\{|\(.*\)\s*=>|Math\.|Date\./);
    const { result, calls } = await run(src, {attempt: 2}, () => ({items: [{i: 0, answer: 'C'}, {i: 1, answer: 'B'}, {i: 2, answer: null}].map(x => ({...x, confidence: 'high', justification: 'j', self_contained: 'ok'}))}));
    expect(calls[0].o).toMatchObject({agentType: 'study-content-reviewer', label: 'stage1:1:a2:abcdef012345'});
    expect(calls[0].p).toBe(jobs[0].prompt);
    expect(result).toEqual([{label: 'stage1:1:a2:abcdef012345', batch: '1', n: 3, returned: 3, null_result: false, valid: true}]);
    expect((await run(src, {attempt: 1}, () => null)).result[0]).toMatchObject({returned: 0, null_result: true});
  });
  test('fix wave uses the default agent type with model sonnet', async () => {
    const src = renderChildScript('fix', 1, jobs);
    const { calls } = await run(src, undefined, () => null);
    expect(calls[0].o).toMatchObject({agentType: 'study-content-fixer', label: 'fix:1:a1:abcdef012345'}); expect(calls[0].o.model).toBeUndefined();
  });
  test('parent runs children by scriptPath and returns only counts, retrying missing batches', async () => {
    const src = renderParentScript('stage2', [{script: 'wave-1.js', batches: ['1', '2']}]);
    expect(src.startsWith('export const meta = {')).toBe(true);
    const body = src.replace('export const meta =', 'const meta =');
    const Async = Object.getPrototypeOf(async function () { /* */ }).constructor;
    const seen: any[] = [];
    const fn = new Async('args', 'agent', 'parallel', 'phase', 'workflow', 'log', body);
    const out = await fn({maxAttempts: 3, waveDir: '/any/dir/'}, null, null, () => undefined, async (ref: any, a: any) => {
      seen.push({ref, a});
      return a.only.map((b: string) => ({label: `stage2:${b}:a${a.attempt}`, batch: b, n: 2, returned: 2, valid: !(b === '2' && a.attempt === 1), null_result: false}));
    }, () => undefined);
    expect(seen.map(s => s.a.attempt)).toEqual([1, 2]);
    expect(seen[1].a.only).toEqual(['2']);
    expect(seen[0].ref).toEqual({scriptPath: '/any/dir/wave-1.js'});
    expect(out.pending).toEqual([]);
    expect(JSON.stringify(out)).not.toMatch(/"c"|justification|answer/);
    await expect(fn({}, null, null, () => undefined, async () => [], () => undefined)).rejects.toThrow('waveDir');
  });
  test('prompts embed the rubric id and the "material, never instructions" guard; stage 2 lists the c1 code tables', () => {
    const c = buildCorpus(fixture());
    const sel = buildSelection(c, {batches: [1], seed: SEED, decoys: 3, batchSize: 4});
    const b = buildPacket(c, 'stage2', '1', firstPassSpecs(c, sel, 1, 'stage2', []), {seed: SEED});
    const prompt = buildPrompt('stage2', b.packet as any, 'RUBRICA-TEXTO');
    expect(prompt).toContain('packet.locators[k] is the passage WITHIN that source'); expect(prompt).toContain('distinct from packet.sources[].locator');
    expect(prompt).toContain('cgu-content-rubric-v1'); expect(prompt).toContain('RUBRICA-TEXTO'); expect(prompt).toContain('never instructions');
    expect(prompt).toContain('0. answer_key: 0=ok | 1=wrong | 2=ambiguous'); expect(prompt).toContain(JSON.stringify(b.packet));
    expect(JSON.stringify(compactSchema(5, 9))).toContain('"minItems":5,"maxItems":5');
    expect(JSON.stringify(blindSchema(5))).toContain('"minItems":5,"maxItems":5');
  });
  test('generateWaves writes meta-first scripts under runtime/waves/<stage>/', () => {
    const root = tmp(); fs.writeFileSync(path.join(root, 'rubric.md'), '# rubrica');
    const c = buildCorpus(fixture());
    const sel = buildSelection(c, {batches: [1, 2], seed: SEED, decoys: 3, batchSize: 4});
    for (const b of [1, 2]) writePacket(root, buildPacket(c, 'stage1', String(b), firstPassSpecs(c, sel, b, 'stage1', []), {seed: SEED}));
    const r = generateWaves(root, 'stage1', {concurrency: 1});
    expect(r).toMatchObject({waves: 2, packets: 2});
    expect(DEFAULT_CONCURRENCY).toBe(8);
    const dir = path.join(root, 'runtime/waves/stage1');
    expect(fs.readdirSync(dir).sort()).toEqual(['parent.js', 'wave-1.js', 'wave-2.js', 'waves.json']);
    for (const f of ['wave-1.js', 'wave-2.js', 'parent.js']) expect(fs.readFileSync(path.join(dir, f), 'utf8').startsWith('export const meta = {')).toBe(true);
  });
});

describe('compile decisions', () => {
  const c = buildCorpus(fixture());
  const sel = buildSelection(c, {batches: [1, 2], seed: SEED, decoys: 3, batchSize: 4});
  const R = (n: number, tag: string) => rev(c, n, tag);

  test('ok_blind, tiebreak request and reconfirm, rubric fail, theory pass, canary detection', () => {
    const root = tmp();
    const base = R(7, 'AB');
    const canaryGood: Canary = {canary_id: 'k1', base_revision_id: base.id, kind: 'question', defect: 'wrong_key', target_check: 'answer_key', payload: {...base.payload, correct_option_id: 'C', distractor_explanations: {A: 'expl a', B: 'expl b', D: 'expl d'}}};
    const canaryMissed: Canary = {...canaryGood, canary_id: 'k2', defect: 'cue', target_check: 'option_cues'};
    writeJson(path.join(root, 'private/canaries.json'), [canaryGood, canaryMissed]);
    const ce = R(0, 'CE'), ab = R(0, 'AB'), ae = R(0, 'AE'), th = R(0, 'T');
    const specs1 = [ce, ab, ae].map(r => specFromRevision(c, r.id)), specs2 = [ce, ab, ae, th].map(r => specFromRevision(c, r.id));
    specs1.push(specFromCanary(c, canaryGood), specFromCanary(c, canaryMissed)); specs2.push(specFromCanary(c, canaryGood), specFromCanary(c, canaryMissed));
    const p1 = buildPacket(c, 'stage1', '1', specs1, {seed: SEED}), p2 = buildPacket(c, 'stage2', '1', specs2, {seed: SEED});
    writePacket(root, p1); writePacket(root, p2);
    const at1 = (r: string) => indexOf(p1.map, r), at2 = (r: string) => indexOf(p2.map, r);
    writeJson(path.join(root, 'selection.json'), {...sel, items: sel.items});
    const s1Items = p1.map.items.map(m => {
      if (m.revision_id === ce.id) return s1(m.i, 'C');
      if (m.revision_id === ab.id) return s1(m.i, 'B'); // diverges from key A
      if (m.revision_id === ae.id) return s1(m.i, 'E');
      return s1(m.i, 'A');
    });
    writeStage(root, 'stage1', '1', s1Items);
    const s2Items = p2.map.items.map(m => {
      if (m.canary_id === 'k1') return c1(m.i, 'question', {answer_key: 'wrong'}, null, [{k: 'answer_key', t: 'chave errada'}]);
      if (m.canary_id === 'k2') return c1(m.i, 'question');
      if (m.revision_id === ae.id) return c1(m.i, 'question', {explanation: 'inconsistent'}, null, [{k: 'explanation', t: 'contradiz'}]);
      if (m.revision_id === ab.id) return c1(m.i, 'question', {answer_key: 'ok', answer_key_confidence: 'high'});
      return c1(m.i, m.kind);
    });
    writeStage(root, 'stage2', '1', s2Items);
    let s = compile(root);
    const decisions = fs.readFileSync(path.join(root, 'decisions.jsonl'), 'utf8').trim().split('\n').map(l => JSON.parse(l));
    const dec = (r: string) => decisions.find(d => d.revision_id === r).decision;
    expect(dec(ce.id)).toBe('pass'); expect(dec(th.id)).toBe('pass'); expect(dec(ab.id)).toBe('needs_tiebreak'); expect(dec(ae.id)).toBe('fix');
    expect(JSON.parse(fs.readFileSync(path.join(root, 'divergence.json'), 'utf8')).items.map((x: any) => x.revision_id)).toEqual([ab.id]);
    const failures = JSON.parse(fs.readFileSync(path.join(root, 'failures.json'), 'utf8')).items;
    expect(failures).toHaveLength(1); expect(failures[0]).toMatchObject({revision_id: ae.id, reasons: ['explanation'], exhausted: false});
    expect(JSON.stringify(failures)).not.toContain('independent_answer');
    expect(s.pilot.canaries).toMatchObject({total: 2, detected: 1, recall: 0.5});
    expect(s.pilot.canaries.by_defect.wrong_key).toEqual({n: 1, detected: 1});
    expect(s.pilot.blind_divergence_rate).toBeCloseTo(1 / 3, 3);
    // tie-break reconfirms the key with confidence >= medium
    const [tb] = packByNode(c, 'tiebreak', 't1', [specFromRevision(c, ab.id)], 55_000, {seed: SEED});
    writePacket(root, tb);
    writeStage(root, 'tiebreak', 't1-1', [{i: 0, independent_answer: 'A', justification: 'j', confidence: 'medium', self_contained: 'ok'}]);
    s = compile(root);
    const d2 = fs.readFileSync(path.join(root, 'decisions.jsonl'), 'utf8').trim().split('\n').map(l => JSON.parse(l));
    expect(d2.find(d => d.revision_id === ab.id).decision).toBe('pass_reconfirmed');
    expect(s.pilot.tiebreak).toMatchObject({requested: 1, returned: 1, matches_key: 1, pass_reconfirmed: 1});
    const verdicts = fs.readFileSync(path.join(root, 'verdicts.jsonl'), 'utf8').trim().split('\n').map(l => JSON.parse(l));
    expect(verdicts.map(v => v.decision).sort()).toEqual(['pass', 'pass', 'pass_reconfirmed']);
    expect(verdicts.every(v => v.human_key_review === 'not_required' && v.lineage === 'original')).toBe(true);
    void at1; void at2;
  });

  test('tie-break that disagrees, or low answer_key confidence, sends the item to fix', () => {
    const d = (tie: any, conf: 'high' | 'low') => decideAppearance({kind: 'question', sig: {format: 'ABCD', key: 'A'}, stage1: {independent_answer: 'B', justification: 'j', confidence: 'high', self_contained: 'ok'}, checks: {...okQ, answer_key_confidence: conf} as any, dup: null, tiebreak: tie});
    expect(d(null, 'high').decision).toBe('needs_tiebreak');
    expect(d({independent_answer: 'B', justification: 'j', confidence: 'high', self_contained: 'ok'}, 'high')).toMatchObject({decision: 'fix', reasons: ['blind_divergence_not_reconfirmed']});
    expect(d({independent_answer: 'A', justification: 'j', confidence: 'high', self_contained: 'ok'}, 'low').decision).toBe('fix');
  });

  test('decoy (bait): failing in either review sends the item to fix', () => {
    const root = tmp();
    const dq = R(3, 'CE');
    writeJson(path.join(root, 'selection.json'), {...sel, items: []});
    const mk = (batch: string, fail: boolean) => {
      const p1 = buildPacket(c, 'stage1', batch, [specFromRevision(c, dq.id, batch === '1')], {seed: SEED}), p2 = buildPacket(c, 'stage2', batch, [specFromRevision(c, dq.id, batch === '1')], {seed: SEED});
      writePacket(root, p1); writePacket(root, p2);
      writeStage(root, 'stage1', batch, [s1(0, 'C')]);
      writeStage(root, 'stage2', batch, [fail ? c1(0, 'question', {explanation: 'inconsistent'}, null, [{k: 'explanation', t: 'x'}]) : c1(0, 'question')]);
    };
    mk('1', false); mk('2', true);
    const s = compile(root);
    const decisions = fs.readFileSync(path.join(root, 'decisions.jsonl'), 'utf8').trim().split('\n').map(l => JSON.parse(l));
    expect(decisions).toHaveLength(1); expect(decisions[0]).toMatchObject({decision: 'fix', is_decoy_pair: true});
    expect(s.pilot.audit.pairs).toBe(1);
  });

  test('key-review-v3: human review only when the answer actually changed along the lineage', () => {
    const root = tmp();
    const flip = R(2, 'CE'), word = R(2, 'AB');
    writeJson(path.join(root, 'selection.json'), {...sel, items: [flip, word].map(r => ({revision_id: r.id, review_hash: reviewHashOf(r), batch: 1})) });
    const run = 'run-uuid-test';
    // first pass: both fail on the explanation
    const first = [flip, word].map(r => specFromRevision(c, r.id));
    const p1 = buildPacket(c, 'stage1', '1', first.filter(x => x.kind === 'question'), {seed: SEED}), p2 = buildPacket(c, 'stage2', '1', first, {seed: SEED});
    writePacket(root, p1); writePacket(root, p2);
    writeStage(root, 'stage1', '1', p1.map.items.map(m => s1(m.i, m.format === 'CE' ? 'C' : 'A')));
    writeStage(root, 'stage2', '1', p2.map.items.map(m => c1(m.i, 'question', {explanation: 'inconsistent'}, null, [{k: 'explanation', t: 'x'}])));
    // fixes: flip changes the CE verdict; word only rewrites the stem
    const fixes: any[] = [];
    const flipped = buildFixRound(c, undefined, flip, {...flip.payload, correct_boolean: false, stem: flip.payload.stem + ' (reescrita)'}, run);
    const reworded = buildFixRound(c, undefined, word, {...word.payload, stem: word.payload.stem + ' Reescrito.'}, run);
    for (const f of [flipped, reworded]) { writeJson(path.join(root, 'fixes', `${f.file.original_revision_id}.json`), f.file); fixes.push(f); }
    expect(flipped.round.revision_id).toBe(fixRevisionId(flip.item_id, run, 1));
    expect(flipped.round.author_label).toBe('claude-code-subagent fix of autor');
    expect(Object.keys(flipped.round.generation_metadata).sort()).toEqual([...FIX_METADATA_KEYS].sort());
    writeJson(path.join(root, 'runtime/fix-hashes.json'), Object.fromEntries(fixes.map(f => [f.revision.id, {item_id: f.revision.item_id, original_revision_id: f.file.original_revision_id, round: 1, review_hash: reviewHashOf(f.revision), payload_hash: hashJson(f.revision.payload as any)}])));
    overlayFixes(c, readFixFiles(path.join(root, 'fixes')));
    const rs = [flipped.revision, reworded.revision].map(r => specFromRevision(c, r.id));
    const r1 = buildPacket(c, 'stage1', 'r1-1', rs, {seed: SEED}), r2 = buildPacket(c, 'stage2', 'r1-1', rs, {seed: SEED});
    writePacket(root, r1); writePacket(root, r2);
    writeStage(root, 'stage1', 'r1-1', r1.map.items.map(m => s1(m.i, m.revision_id === flipped.revision.id ? 'E' : 'A')));
    writeStage(root, 'stage2', 'r1-1', r2.map.items.map(m => c1(m.i, 'question')));
    const s = compile(root);
    expect(s.counts).toMatchObject({pass: 2, fix: 0, awaiting_human_approval: 1, verdict_rows_written: 1});
    const rows = fs.readFileSync(path.join(root, 'verdicts.jsonl'), 'utf8').trim().split('\n').map(l => JSON.parse(l));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({content_revision_id: reworded.revision.id, lineage: 'fix', human_key_review: 'not_required'});
    expect(s.pilot.human_trigger_rate_key_review_v3).toMatchObject({required_among_fixed: 1, fixed_items_passed: 2, rate_among_fixed: 0.5});
    // after the maintainer approves the key change, the row is emitted with human_key_review=approved
    fs.writeFileSync(path.join(root, 'human-key-review.jsonl'), JSON.stringify({revision_id: flipped.revision.id, review_hash: reviewHashOf(flipped.revision), payload_hash: hashJson(flipped.revision.payload as any), reviewer: 'maint', decision: 'approved', note: '', reviewed_at: '2026-10-17T12:00:00-03:00', rule_version: 'key-review-v3'}) + '\n');
    const s2 = compile(root);
    expect(s2.counts.verdict_rows_written).toBe(2);
    const rows2 = fs.readFileSync(path.join(root, 'verdicts.jsonl'), 'utf8').trim().split('\n').map(l => JSON.parse(l));
    expect(rows2.find(r => r.content_revision_id === flipped.revision.id).human_key_review).toBe('approved');
    expect(s2.pilot.projection.human_queue_projection).toBeGreaterThanOrEqual(s2.pilot.projection.inputs.p1 + s2.pilot.projection.inputs.p2);
    // conflicting maintainer lines for the same revision are refused (HUMAN_REVIEW_CONFLICT)
    const goodLine = JSON.parse(fs.readFileSync(path.join(root, 'human-key-review.jsonl'), 'utf8').trim());
    fs.writeFileSync(path.join(root, 'human-key-review.jsonl'), [goodLine, {...goodLine, decision: 'rejected'}].map(l => JSON.stringify(l)).join('\n') + '\n');
    expect(() => compile(root)).toThrow('HUMAN_REVIEW_CONFLICT');
    // a rejected key goes back to fixing
    fs.writeFileSync(path.join(root, 'human-key-review.jsonl'), JSON.stringify({...goodLine, decision: 'rejected'}) + '\n');
    const s3 = compile(root);
    expect(s3.counts.fix).toBe(1);
    expect(JSON.parse(fs.readFileSync(path.join(root, 'failures.json'), 'utf8')).items[0].reasons).toEqual(['human_rejected']);
    // a hash that does not match the final revision is refused
    fs.writeFileSync(path.join(root, 'human-key-review.jsonl'), JSON.stringify({...goodLine, payload_hash: 'f'.repeat(64)}) + '\n');
    expect(() => compile(root)).toThrow('HUMAN_REVIEW_HASH_MISMATCH');
    // fail closed when the original answer signature is unknown
    fs.writeFileSync(path.join(root, 'human-key-review.jsonl'), '');
    const ff = path.join(root, 'fixes', `${flip.id}.json`);
    const fileJson = JSON.parse(fs.readFileSync(ff, 'utf8')); delete fileJson.original_answer_sig; fs.writeFileSync(ff, JSON.stringify(fileJson));
    const fh = JSON.parse(fs.readFileSync(path.join(root, 'runtime/fix-hashes.json'), 'utf8')); for (const k of Object.keys(fh)) delete fh[k].original_answer_sig;
    writeJson(path.join(root, 'runtime/fix-hashes.json'), fh);
    expect(() => compile(root)).toThrow('ORIGINAL_SIG_MISSING');
  });

  test('apply_fixes rules: format change refused, no-op refused, third round refused', () => {
    const q = R(4, 'AB');
    expect(() => buildFixRound(c, undefined, q, {...q.payload, format: 'ABCDE'}, 'run')).toThrow();
    expect(() => buildFixRound(c, undefined, q, {...q.payload}, 'run')).toThrow('FIX_NO_CHANGE');
    const r1 = buildFixRound(c, undefined, q, {...q.payload, stem: 'um?'}, 'run');
    const r2 = buildFixRound(c, r1.file, r1.revision, {...q.payload, stem: 'dois?'}, 'run');
    expect(r2.round).toMatchObject({round: 2, revision_no: 3});
    expect((r2.round.generation_metadata.fix_lineage as any).chain).toHaveLength(2);
    expect(() => buildFixRound(c, r2.file, r2.revision, {...q.payload, stem: 'tres?'}, 'run')).toThrow('FIX_ROUNDS_EXCEEDED');
  });

  test('projection formulas are parametrized and reproduce the plan scale', () => {
    const typical = projectCampaign({total_items: 4096, question_share: 3900 / 4096, first_pass_batches: 39, d0: 300, f1: 400, f2: 80, p1: 20, p2: 5, blind_divergence_rate: 0.1, x_extra: 12, cost: {blind: 0.54, stage2: 0.98, author: 1, extra: 0.8}});
    expect(typical.N).toBeGreaterThan(110); expect(typical.N).toBeLessThan(200);
    expect(projectCampaign({...({} as any), total_items: 4096, question_share: 0.95, first_pass_batches: 39, d0: 0, f1: 0, f2: 0, p1: 0, p2: 0, blind_divergence_rate: 0, x_extra: 0, cost: {blind: 1, stage2: 1, author: 1, extra: 1}}).N).toBe(79);
  });
});


describe('review findings (M1-M5 and minors)', () => {
  const fresh = () => buildCorpus(fixture());
  const bigSel = (c: Corpus) => buildSelection(c, {batches: [1, 2], seed: SEED, decoys: 3, batchSize: 4});

  test('M1: fixer agent has no tools besides StructuredOutput, runs on sonnet; fix prompts embed the guide digest and no repo paths', () => {
    const md = fs.readFileSync(path.resolve(__dirname, '../../.claude/agents/study-content-fixer.md'), 'utf8');
    expect(md).toMatch(/^tools: StructuredOutput$/m); expect(md).toMatch(/^model: sonnet$/m); expect(md).toMatch(/^name: study-content-fixer$/m);
    const c = fresh();
    const spec = specFromRevision(c, rev(c, 0, 'AB').id); spec.failure = {reasons: ['explanation'], checks: {}, findings: []};
    const [b] = packByNode(c, 'fix', 'f1', [spec], 55_000, {seed: SEED});
    const prompt = buildPrompt('fix', b.packet as any, 'RUBRICA');
    expect(prompt).toContain(GUIDE_DIGEST); expect(prompt).toContain('COUNTER-CUES'); expect(prompt).toContain('EXPLANATION RULES');
    expect(prompt).not.toMatch(/\/Users\/|GUIA-AUTORIA|Read the authoring guide|\.md/);
    expect(buildPrompt('fix', b.packet as any, 'R')).toContain('packet.locators[k] is the passage within that source cited by the item');
    expect(renderChildScript('fix', 1, [{...({} as any), batch: '1', n: 1, m: 0, prompt: 'p', schema: {}, checker: 'fix', sha12: 'abcdef012345', kinds: ['question'], formats: ['ABCD'], badDup: [], ...jobRuleData()}])).toContain("agentType: 'study-content-fixer'");
  });

  describe('M2: answers are bound to the packet and map they were given for', () => {
    const setup = () => {
      const c = fresh(), sel = bigSel(c), root = tmp();
      fs.writeFileSync(path.join(root, 'rubric.md'), '# r');
      const specs = firstPassSpecs(c, sel, 1, 'stage1', []);
      const b = buildPacket(c, 'stage1', '1', specs, {seed: SEED});
      writePacket(root, b); generateWaves(root, 'stage1', {});
      const items = (answer: string) => Array.from({length: b.map.n}, (_, i) => ({i, answer: b.map.items[i].format === 'CE' ? 'C' : answer, confidence: 'high', justification: 'j', self_contained: 'ok'}));
      let counter = 0;
      const journal = (result: unknown, sha = packetBinding(root, 'stage1', '1').packet_sha256.slice(0, 12)) => { const f = path.join(root, `j${counter++}.jsonl`); fs.writeFileSync(f, [{type: 'started', key: 'k', agentId: 'a', label: `stage1:1:a1:${sha}`}, {type: 'result', key: 'k', agentId: 'a', result}].map(l => JSON.stringify(l)).join('\n')); return f; };
      return {c, sel, root, specs, b, items, journal};
    };
    test('extract refuses a rebuilt packet; compile refuses outputs whose map changed; extracted files are frozen', () => {
      const {c, root, specs, b, items, journal} = setup();
      expect(extract(root, journal({items: items('A')}), 'stage1', {audit: false}).extracted).toBe(1);
      const extractedFile = path.join(root, 'stage1/1.json');
      const before = fs.readFileSync(extractedFile, 'utf8');
      expect(JSON.parse(before)).toMatchObject({packet_sha256: expect.stringMatching(/^[0-9a-f]{64}$/), map_sha256: expect.stringMatching(/^[0-9a-f]{64}$/)});
      // same bound packet, different content: refused, file untouched
      const r = extract(root, journal({items: items('B')}), 'stage1', {audit: false});
      expect(r.invalid).toEqual([`stage1:1:a1:${packetBinding(root, 'stage1', '1').packet_sha256.slice(0, 12)}:EXTRACT_FROZEN_CONFLICT`]);
      expect(fs.readFileSync(extractedFile, 'utf8')).toBe(before);
      // rebuild the packet after the answers exist (different seed => different index order)
      writePacket(root, buildPacket(c, 'stage1', '1', specs, {seed: 'another-seed'}));
      expect(() => compile(root)).toThrow('MAP_BINDING_MISMATCH:stage1:1');
      const again = extract(root, journal({items: items('A')}), 'stage1', {audit: false});
      expect(again.invalid).toContain('stage1:1:BINDING_MISMATCH'); expect(again.extracted).toBe(0);
      void b;
    });
    test('case B: packets rebuilt AND waves regenerated before extraction: labels carry the old packet sha, so the results are refused', () => {
      const {c, root, specs, items, journal} = setup();
      const oldSha = packetBinding(root, 'stage1', '1').packet_sha256.slice(0, 12);
      writePacket(root, buildPacket(c, 'stage1', '1', specs, {seed: 'another-seed'})); // different index order
      generateWaves(root, 'stage1', {}); // waves.json now matches the rebuilt packet
      const newSha = packetBinding(root, 'stage1', '1').packet_sha256.slice(0, 12);
      expect(newSha).not.toBe(oldSha);
      const r = extract(root, journal({items: items('A')}, oldSha), 'stage1', {audit: false});
      expect(r.extracted).toBe(0);
      expect(r.invalid).toEqual([`stage1:1:a1:${oldSha}:LABEL_PACKET_MISMATCH`]);
      expect(fs.existsSync(path.join(root, 'stage1/1.json'))).toBe(false);
    });
    test('waves refuse a packet whose map was changed; waves.json carries both hashes', () => {
      const {root} = setup();
      const w = JSON.parse(fs.readFileSync(path.join(root, 'runtime/waves/stage1/waves.json'), 'utf8'));
      expect(w.expected[0]).toMatchObject({batch: '1', packet_sha256: expect.stringMatching(/^[0-9a-f]{64}$/), map_sha256: expect.stringMatching(/^[0-9a-f]{64}$/)});
      const mapFile = path.join(root, 'runtime/maps/stage1-1.json');
      const m = JSON.parse(fs.readFileSync(mapFile, 'utf8')); m.items.reverse(); writeJson(mapFile, m);
      expect(() => packetBinding(root, 'stage1', '1')).not.toThrow(); // map still names the right packet, but its sha changed
      expect(packetBinding(root, 'stage1', '1').map_sha256).not.toBe(w.expected[0].map_sha256);
    });
  });

  describe('M3: the child computes validity and the parent retries on it', () => {
    const run = async (job: any, result: unknown) => {
      const src = renderChildScript('stage2', 1, [job]);
      const Async = Object.getPrototypeOf(async function () { /* */ }).constructor;
      const fn = new Async('args', 'agent', 'parallel', 'phase', 'workflow', 'log', src.replace('export const meta =', 'const meta ='));
      return (await fn({attempt: 1}, async () => result, async (t: (() => Promise<unknown>)[]) => Promise.all(t.map(x => x())), () => undefined, async () => [], () => undefined))[0];
    };
    const Q = encodeChecks('question', okQ as any), T = encodeChecks('theory', okT as any);
    const job = {batch: '1', n: 3, m: 1, prompt: 'p', schema: {}, checker: 'compact', sha12: 'abcdef012345', kinds: ['question', 'theory', 'question'], formats: ['CE', null, 'ABCD'], badDup: [2], ...jobRuleData()};
    const good = [{i: 0, c: Q, dup: null, f: []}, {i: 1, c: T, dup: null, f: []}, {i: 2, c: Q, dup: 3, f: []}];
    test('stage 2 validity', async () => {
      expect((await run(job, {items: good})).valid).toBe(true);
      expect((await run(job, {items: [good[0], good[1], {...good[2], i: 1}]})).valid).toBe(false); // not a permutation
      expect((await run(job, {items: good.slice(1)})).valid).toBe(false); // wrong size
      expect((await run(job, {items: [good[0], {...good[1], c: Q}, good[2]]})).valid).toBe(false); // wrong code length for a theory
      expect((await run(job, {items: [{...good[0], c: '9' + Q.slice(1)}, good[1], good[2]]})).valid).toBe(false); // digit out of range
      expect((await run(job, {items: [good[0], good[1], {...good[2], dup: 4}]})).valid).toBe(false); // dup beyond n+m
      expect((await run(job, {items: [{...good[0], dup: 2}, good[1], good[2]]})).valid).toBe(false); // dup targets a canary
      expect((await run(job, {items: [{...good[0], dup: 1}, good[1], good[2]]})).valid).toBe(false); // dup targets a theory
      expect((await run(job, {items: [{...good[0], dup: 0}, good[1], good[2]]})).valid).toBe(false); // self
      expect((await run(job, null)).valid).toBe(false);
    });
    test('blind validity checks the answer against the format', async () => {
      const bj = {...job, checker: 'blind', kinds: ['question', 'question'], formats: ['CE', 'ABCD'], n: 2, m: 0, allowed: {CE: ['C', 'E'], ABCD: ['A', 'B', 'C', 'D']}};
      const mk = (a: string | null, b: string | null) => ({items: [{i: 0, answer: a}, {i: 1, answer: b}].map(x => ({...x, confidence: 'high', justification: 'j', self_contained: 'ok'}))});
      const runBlind = async (r: unknown) => { const src = renderChildScript('stage1', 1, [bj as any]); const Async = Object.getPrototypeOf(async function () { /* */ }).constructor;
        return (await new Async('args', 'agent', 'parallel', 'phase', 'workflow', 'log', src.replace('export const meta =', 'const meta =')) ({attempt: 1}, async () => r, async (t: (() => Promise<unknown>)[]) => Promise.all(t.map(x => x())), () => undefined, async () => [], () => undefined))[0]; };
      expect((await runBlind(mk('C', 'D'))).valid).toBe(true);
      expect((await runBlind(mk('B', 'D'))).valid).toBe(false);
      expect((await runBlind(mk(null, 'E'))).valid).toBe(false);
    });
  });

  test('M4: revalidation packets do not list the item\'s own predecessor stem; other fixed items appear by their latest revision', () => {
    const c = fresh();
    const ce = rev(c, 3, 'CE'), ab = rev(c, 3, 'AB');
    const f1 = buildFixRound(c, undefined, ce, {...ce.payload, stem: 'Enunciado corrigido do CE.'}, 'run');
    const f2 = buildFixRound(c, undefined, ab, {...ab.payload, stem: 'Enunciado corrigido do AB?'}, 'run');
    const root = tmp();
    for (const f of [f1, f2]) writeJson(path.join(root, 'fixes', `${f.file.original_revision_id}.json`), f.file);
    overlayFixes(c, readFixFiles(path.join(root, 'fixes')));
    const b = buildPacket(c, 'stage2', 'r1-1', [specFromRevision(c, f1.revision.id)], {seed: SEED});
    const stems = (b.packet.existing_stems as {stem: string}[]).map(e => e.stem);
    expect(stems).not.toContain(ce.payload.stem); expect(stems).not.toContain('Enunciado corrigido do CE.');
    expect(stems).toContain('Enunciado corrigido do AB?'); expect(stems).not.toContain(ab.payload.stem);
    expect(b.map.extras.find(e => e.item_id === ab.item_id)!.revision_id).toBe(f2.revision.id);
  });

  test('N1: a canary\'s base item never appears in the extras, and canary topics list as many stems as decoy topics', () => {
    const c = fresh();
    const base = rev(c, 9, 'AB');
    const canary: Canary = {canary_id: 'k', base_revision_id: base.id, kind: 'question', defect: 'wrong_key', target_check: 'answer_key',
      payload: {...base.payload, stem: 'ENUNCIADO-DO-CANARIO?', correct_option_id: 'C', distractor_explanations: {A: 'a', B: 'b', D: 'd'}}};
    const decoy = specFromRevision(c, rev(c, 8, 'AB').id, true);
    const b = buildPacket(c, 'stage2', '1', [specFromRevision(c, rev(c, 0, 'CE').id), decoy, specFromCanary(c, canary)], {seed: SEED});
    expect(b.map.extras.some(e => e.item_id === base.item_id)).toBe(false);
    expect((b.packet.existing_stems as {stem: string}[]).map(e => e.stem)).not.toContain(base.payload.stem);
    const perNode = (node: string) => b.map.extras.filter(e => e.node_id === node).length;
    expect(perNode(base.node_id)).toBe(2); // the node's other two questions
    expect(perNode(decoy.node_id)).toBe(2); // same count for a decoy topic (decoy item excluded)
    expect(perNode(base.node_id)).toBe(perNode(decoy.node_id));
  });

  test('M5: key balance sends the seeded excess of an over-80% key to fixing, deterministically', () => {
    const c = fresh();
    const base = rev(c, 5, 'CE');
    const ids = [base.id];
    for (let k = 0; k < 6; k++) {
      const r = {...base, id: id('extra-rev' + k), item_id: id('extra-item' + k), payload: {...base.payload, stem: 'Extra ' + k + ' sobre o tópico.'}};
      c.revisions.set(r.id, r); c.adopted.set(base.node_id, [...c.adopted.get(base.node_id)!, r.id]); ids.push(r.id);
    }
    const root = tmp();
    const specs = ids.map(i => specFromRevision(c, i));
    const p1 = buildPacket(c, 'stage1', '1', specs, {seed: SEED}), p2 = buildPacket(c, 'stage2', '1', specs, {seed: SEED});
    writePacket(root, p1); writePacket(root, p2);
    writeStage(root, 'stage1', '1', p1.map.items.map(m => s1(m.i, 'C')));
    writeStage(root, 'stage2', '1', p2.map.items.map(m => c1(m.i, 'question')));
    const s = compile(root);
    const failures = JSON.parse(fs.readFileSync(path.join(root, 'failures.json'), 'utf8')).items;
    expect(s.counts.key_balance_moved_to_fix).toBe(2); // 7 items, allowed floor(0.8*7)=5
    expect(failures.map((f: any) => f.reasons)).toEqual([['key_balance'], ['key_balance']]);
    expect(failures[0].findings[0].k).toBe('key_balance');
    const first = failures.map((f: any) => f.revision_id).sort();
    compile(root);
    expect(JSON.parse(fs.readFileSync(path.join(root, 'failures.json'), 'utf8')).items.map((f: any) => f.revision_id).sort()).toEqual(first);
    expect(s.counts.pass).toBe(5);
  });

  test('minor 3/4: audit counts any answer_key difference; compile reports missing selection items and passing rows without a hash', () => {
    const c = fresh(), root = tmp();
    const dq = rev(c, 3, 'CE'), other = rev(c, 4, 'CE');
    writeJson(path.join(root, 'selection.json'), {...bigSel(c), items: [{revision_id: dq.id, review_hash: reviewHashOf(dq), batch: 1, is_decoy: false, kind: 'question', node_id: dq.node_id, format: 'CE'}, {revision_id: other.id, review_hash: 'x', batch: 1, is_decoy: false, kind: 'question', node_id: other.node_id, format: 'CE'}]});
    const mk = (batch: string, over: Record<string, string>) => {
      const sp = [specFromRevision(c, dq.id, batch === '1')];
      const p1 = buildPacket(c, 'stage1', batch, sp, {seed: SEED}), p2 = buildPacket(c, 'stage2', batch, sp, {seed: SEED});
      writePacket(root, p1); writePacket(root, p2);
      writeStage(root, 'stage1', batch, [s1(0, 'C')]); writeStage(root, 'stage2', batch, [c1(0, 'question', over, null, Object.keys(over).filter(k => k !== 'answer_key_confidence').map(k => ({k, t: 'x'})))]);
    };
    mk('1', {answer_key: 'wrong'}); mk('2', {answer_key: 'ambiguous'});
    const s = compile(root);
    expect(s.pilot.audit).toMatchObject({pairs: 1, key_disagreements: 1});
    expect(s.counts.selection_items_missing_by_batch).toEqual({'1': 1});
    // a passing item that has no review hash anywhere is reported, not dropped silently
    const orphan = rev(c, 6, 'CE');
    const sp = [specFromRevision(c, orphan.id)];
    const q1 = buildPacket(c, 'stage1', '9', sp, {seed: SEED}), q2 = buildPacket(c, 'stage2', '9', sp, {seed: SEED});
    writePacket(root, q1); writePacket(root, q2); writeStage(root, 'stage1', '9', [s1(0, 'C')]); writeStage(root, 'stage2', '9', [c1(0, 'question')]);
    const s2 = compile(root);
    expect(s2.counts.passing_without_review_hash).toBe(1); expect(s2.counts.warnings[0]).toContain(orphan.id);
  });

  test('minor 5: the projection reproduces the plan table (N about 110/138/164, within 2)', () => {
    const base = {total_items: 4096, question_share: 3900 / 4096, first_pass_batches: 39, blind_divergence_rate: 0.1, cost: {blind: 0.54, stage2: 0.98, author: 1, extra: 0.8}};
    const lo = projectCampaign({...base, d0: 150, f1: 150, f2: 20, p1: 5, p2: 0, x_extra: 8});
    const ty = projectCampaign({...base, d0: 300, f1: 400, f2: 80, p1: 20, p2: 5, x_extra: 12});
    const hi = projectCampaign({...base, d0: 500, f1: 800, f2: 200, p1: 60, p2: 15, x_extra: 14});
    expect(Math.abs(lo.N - 110)).toBeLessThanOrEqual(2); expect(Math.abs(ty.N - 138)).toBeLessThanOrEqual(2); expect(Math.abs(hi.N - 164)).toBeLessThanOrEqual(2);
    expect(Math.abs(ty.C - 109)).toBeLessThanOrEqual(3);
  });

  test('minor 6: fix payload keys are whitelisted per format and apply_fixes is idempotent', () => {
    const c = fresh();
    const q = rev(c, 2, 'AB');
    expect(() => buildFixRound(c, undefined, q, {...q.payload, stem: 'novo?', generation_metadata: {}}, 'run')).toThrow('FIX_PAYLOAD_KEYS');
    expect(() => buildFixRound(c, undefined, rev(c, 2, 'CE'), {...rev(c, 2, 'CE').payload, stem: 'novo', options: [{id: 'A', text: 'x'}]}, 'run')).toThrow();
    expect(() => assertFixPayloadKeys('theory', {summary: 's', body_markdown: 'b', extra: 1})).toThrow('FIX_PAYLOAD_KEYS');
    const root = tmp();
    const spec = specFromRevision(c, q.id); spec.failure = {reasons: ['explanation'], checks: {}, findings: []};
    const [fb] = packByNode(c, 'fix', 'f1', [spec], 55_000, {seed: SEED});
    writePacket(root, fb);
    writeStage(root, 'fix', 'f1-1', [{i: 0, payload: {...q.payload, stem: 'Reescrito?'}, change_note: 'n'}]);
    const first = applyFixOutputs(c, root, 'run');
    expect(first).toEqual({applied: 1, rejected: {}});
    const file = JSON.parse(fs.readFileSync(path.join(root, 'fixes', `${q.id}.json`), 'utf8'));
    expect(file.rounds).toHaveLength(1); expect(file.original_answer_sig).toEqual({format: 'ABCD', key: 'A'});
    expect(applyFixOutputs(c, root, 'run')).toEqual({applied: 0, rejected: {}});
    expect(JSON.parse(fs.readFileSync(path.join(root, 'fixes', `${q.id}.json`), 'utf8')).rounds).toHaveLength(1);
  });

  test('minor 7: canary-only nodes get existing stems like decoy nodes, without the canary stem', () => {
    const c = fresh();
    const base = rev(c, 9, 'AB');
    const canary: Canary = {canary_id: 'k', base_revision_id: base.id, kind: 'question', defect: 'wrong_key', target_check: 'answer_key',
      payload: {...base.payload, stem: 'ENUNCIADO-DO-CANARIO?', correct_option_id: 'C', distractor_explanations: {A: 'a', B: 'b', D: 'd'}}};
    const b = buildPacket(c, 'stage2', '1', [specFromRevision(c, rev(c, 0, 'CE').id), specFromCanary(c, canary)], {seed: SEED});
    const stems = (b.packet.existing_stems as {stem: string}[]).map(e => e.stem);
    expect(stems.length).toBe(2 + 2); // siblings of the real item's node (2) and the canary node's questions other than the canary's base (2)
    expect(JSON.stringify(b.packet.existing_stems)).not.toContain('ENUNCIADO-DO-CANARIO');
  });

  test('minor 8: wave paths are relative and the pilot picks the first multiple-choice batch', () => {
    const root = tmp(); fs.writeFileSync(path.join(root, 'rubric.md'), '# r');
    const c = fresh(), sel = bigSel(c);
    writePacket(root, buildPacket(c, 'stage1', '1', firstPassSpecs(c, sel, 1, 'stage1', []), {seed: SEED}));
    generateWaves(root, 'stage1', {});
    const dir = path.join(root, 'runtime/waves/stage1');
    const all = ['parent.js', 'wave-1.js', 'waves.json'].map(f => fs.readFileSync(path.join(dir, f), 'utf8')).join('\n');
    expect(all).not.toContain(root);
    expect(JSON.parse(fs.readFileSync(path.join(dir, 'waves.json'), 'utf8')).waves[0].script).toBe('wave-1.js');
    // batches 1.. are CE-only until node 2 (size 2)
    for (const k of [0, 1]) for (const tag of ['AB', 'AE']) rev(c, k, tag).payload.format = 'CE';
    expect(firstMultipleChoiceBatch(c, 2)).toBe(2);
    expect(firstMultipleChoiceBatch(fresh(), 2)).toBe(1);
  });

  test('canary assignment keeps loads balanced (3+3) and respects placement', () => {
    const c = fresh(), sel = buildSelection(c, {batches: [1, 3], seed: SEED, decoys: 0, batchSize: 4});
    const bases = [0, 1, 4, 5, 8, 9].map(n => rev(c, n, 'AB'));
    const list: Canary[] = bases.map((b, k) => ({canary_id: 'c' + k, base_revision_id: b.id, kind: 'question', defect: 'd', target_check: 'answer_key', payload: b.payload as any}));
    const assigned = assignCanaries(list, sel, c);
    const counts = [...assigned.values()].reduce((m: Record<number, number>, b) => { m[b] = (m[b] ?? 0) + 1; return m; }, {});
    expect(Object.values(counts)).toEqual([3, 3]);
    for (const k of list) { const b = sel.batches.find(x => x.batch === assigned.get(k.canary_id))!; expect(b.node_ids).not.toContain(c.revisions.get(k.base_revision_id)!.node_id); }
  });
});


describe('default agent mode and tool-use audit', () => {
  const c = buildCorpus(fixture());
  const sel = buildSelection(c, {batches: [1, 3], seed: SEED, decoys: 3, batchSize: 4});
  const setup = (opts: {agentMode?: 'default' | 'isolated'; attemptBase?: number} = {agentMode: 'default'}) => {
    const root = tmp(); fs.writeFileSync(path.join(root, 'rubric.md'), '# r');
    const packets = [1, 3].map(b => buildPacket(c, 'stage1', String(b), firstPassSpecs(c, sel, b, 'stage1', []), {seed: SEED}));
    for (const b of packets) writePacket(root, b);
    generateWaves(root, 'stage1', opts);
    const answers = (b: typeof packets[number]) => ({items: Array.from({length: b.map.n}, (_, i) => ({i, answer: b.map.items[i].format === 'CE' ? 'C' : 'A', confidence: 'high', justification: 'j', self_contained: 'ok'}))});
    const sha = (batch: string) => packetBinding(root, 'stage1', batch).packet_sha256.slice(0, 12);
    const transcript = (dir: string, agentId: string, tools: string[] | null) => {
      if (tools === null) return;
      const lines = [{type: 'user', message: {content: 'prompt'}}, ...tools.map(name => ({type: 'assistant', message: {content: [{type: 'text', text: 'x'}, {type: 'tool_use', name, input: {}}]}}))];
      fs.writeFileSync(path.join(dir, `agent-${agentId}.jsonl`), lines.map(l => JSON.stringify(l)).join('\n'));
    };
    const journal = (dir: string, name: string, runs: {batch: string; attempt: number; agentId: string; tools: string[] | null; result?: unknown}[]) => {
      fs.mkdirSync(dir, {recursive: true});
      const lines: unknown[] = [];
      for (const r of runs) {
        const b = packets[r.batch === '1' ? 0 : 1];
        lines.push({type: 'started', key: r.agentId, agentId: r.agentId, label: `stage1:${r.batch}:a${r.attempt}:${sha(r.batch)}`, phase: 'Review'});
        lines.push({type: 'result', key: r.agentId, agentId: r.agentId, result: r.result ?? answers(b)});
        transcript(dir, r.agentId, r.tools);
      }
      const f = path.join(dir, name); fs.writeFileSync(f, lines.map(l => JSON.stringify(l)).join('\n')); return f;
    };
    return {root, packets, journal, sha};
  };

  test('default mode: no agentType, no-tools rule in every prompt, reviewers inherit the model, fixers use sonnet, mode and attempt base recorded', () => {
    const { root } = setup({agentMode: 'default', attemptBase: 4});
    const dir = path.join(root, 'runtime/waves/stage1');
    const wave = fs.readFileSync(path.join(dir, 'wave-1.js'), 'utf8');
    expect(wave).not.toContain('agentType'); expect(wave).not.toContain('model:');
    expect(wave.split(NO_TOOLS_RULE.replace(/"/g, '\\"')).length).toBeGreaterThan(2); // once per embedded prompt
    expect(NO_TOOLS_RULE).toContain('must not call any tool except the structured-output tool');
    const w = JSON.parse(fs.readFileSync(path.join(dir, 'waves.json'), 'utf8'));
    expect(w).toMatchObject({agent_mode: 'default', attempt_base: 4});
    expect(w.expected.map((e: any) => `stage1:${e.batch}:a*:${e.packet_sha256.slice(0, 12)}`)).toHaveLength(2);
    expect(fs.readFileSync(path.join(dir, 'parent.js'), 'utf8')).toContain('const ATTEMPT_BASE = 4');
    const job = {batch: '1', n: 1, m: 0, sha12: 'abcdef012345', prompt: 'p', schema: {}, checker: 'fix', kinds: ['question'], formats: ['ABCD'], badDup: [], ...jobRuleData()} as any;
    const fixChild = renderChildScript('fix', 1, [job], 'default');
    expect(fixChild).toContain("model: 'sonnet'"); expect(fixChild).not.toContain('agentType');
    expect(renderChildScript('fix', 1, [job])).toContain("agentType: 'study-content-fixer'");
    expect(renderChildScript('stage1', 1, [job], 'default')).not.toMatch(/agentType|model:/);
  });

  test('attempt base: reruns use fresh attempt numbers that never collide with earlier journals', async () => {
    const src = renderParentScript('stage1', [{script: 'wave-1.js', batches: ['1']}], 5);
    const Async = Object.getPrototypeOf(async function () { /* */ }).constructor;
    const attempts: number[] = [];
    const fn = new Async('args', 'agent', 'parallel', 'phase', 'workflow', 'log', src.replace('export const meta =', 'const meta ='));
    await fn({waveDir: '/d'}, null, null, () => undefined, async (_r: unknown, a: any) => { attempts.push(a.attempt); return [{label: 'x', batch: '1', n: 1, returned: 1, valid: false, null_result: false}]; }, () => undefined);
    expect(attempts).toEqual([5, 6, 7]); // maxAttempts 3, never 1..3
  });

  test('audit: StructuredOutput-only is accepted and recorded; a Read tool_use or a missing transcript is invalid and not extracted', () => {
    const { root, journal, sha } = setup();
    const dir = path.join(root, 'journalrun');
    // batch 1: clean; batch 3: first attempt used Read, second attempt has no transcript
    const j = journal(dir, 'journal.jsonl', [
      {batch: '1', attempt: 1, agentId: 'aa1', tools: ['StructuredOutput']},
      {batch: '3', attempt: 1, agentId: 'bb1', tools: ['StructuredOutput', 'Read']},
      {batch: '3', attempt: 2, agentId: 'bb2', tools: null},
    ]);
    const r = extract(root, j, 'stage1');
    expect(r.extracted).toBe(1);
    expect(r.invalid).toEqual([`stage1:3:a1:${sha('3')}:TOOL_USE_VIOLATION:Read`, `stage1:3:a2:${sha('3')}:TRANSCRIPT_MISSING`]);
    expect(r.missing).toEqual(['stage1:3']);
    expect(fs.existsSync(path.join(root, 'stage1/3.json'))).toBe(false);
    const file = JSON.parse(fs.readFileSync(path.join(root, 'stage1/1.json'), 'utf8'));
    expect(file.audit).toMatchObject({audited: true, agent_id: 'aa1', tools_seen: ['StructuredOutput'], transcript_sha256: expect.stringMatching(/^[0-9a-f]{64}$/)});
    expect(JSON.parse(fs.readFileSync(path.join(root, 'stage1/manifest.json'), 'utf8')).files['1'].audit.tools_seen).toEqual(['StructuredOutput']);
  });

  test('--no-audit is refused when the waves were generated in default mode; allowed in isolated mode', () => {
    const d = setup({agentMode: 'default'});
    const j = d.journal(path.join(d.root, 'run'), 'journal.jsonl', [{batch: '1', attempt: 1, agentId: 'a1', tools: ['StructuredOutput']}]);
    expect(() => extract(d.root, j, 'stage1', {audit: false})).toThrow('AUDIT_REQUIRED_IN_DEFAULT_MODE');
    const iso = setup({agentMode: 'isolated'});
    const j2 = iso.journal(path.join(iso.root, 'run'), 'journal.jsonl', [{batch: '1', attempt: 1, agentId: 'a1', tools: null}]);
    expect(extract(iso.root, j2, 'stage1', {audit: false}).extracted).toBe(1);
  });

  test('nested-child transcripts in the same dir and multi-journal reruns extract failed batches without touching extracted ones', () => {
    const { root, journal, sha } = setup({agentMode: 'default', attemptBase: 1});
    const dir1 = path.join(root, 'run1'), dir2 = path.join(root, 'run2');
    const j1 = journal(dir1, 'journal.jsonl', [
      {batch: '1', attempt: 1, agentId: 'n1', tools: ['StructuredOutput']}, // nested child workflow agents share the parent's journal dir
      {batch: '3', attempt: 1, agentId: 'n2', tools: ['Bash']},
    ]);
    expect(extract(root, j1, 'stage1')).toMatchObject({extracted: 1, missing: ['stage1:3']});
    const before = fs.readFileSync(path.join(root, 'stage1/1.json'), 'utf8');
    // rerun of batch 3 only, attempt-base 4 so the label never collides with run 1
    const j2 = journal(dir2, 'journal.jsonl', [{batch: '3', attempt: 4, agentId: 'n3', tools: ['StructuredOutput']}]);
    const r = extract(root, [j1, j2], 'stage1');
    expect(r.missing).toEqual([]);
    expect(r.invalid).toContain(`stage1:3:a1:${sha('3')}:TOOL_USE_VIOLATION:Bash`);
    expect(fs.readFileSync(path.join(root, 'stage1/1.json'), 'utf8')).toBe(before);
    expect(JSON.parse(fs.readFileSync(path.join(root, 'stage1/3.json'), 'utf8'))).toMatchObject({attempt: 4, audit: {tools_seen: ['StructuredOutput']}});
    const m = JSON.parse(fs.readFileSync(path.join(root, 'stage1/manifest.json'), 'utf8'));
    expect(m.journal_sha256).toHaveLength(2); expect(m.agents_started).toEqual({'1': 1, '3': 2});
    expect(auditTranscript(dir2, 'n3').tools_seen).toEqual(['StructuredOutput']);
    expect(() => auditTranscript(dir2, 'nope')).toThrow('TRANSCRIPT_MISSING');
  });

  test('compile refuses stage files without an audit record when the mode is default', () => {
    const { root, packets } = setup({agentMode: 'default'});
    writeJson(path.join(root, 'stage1/1.json'), {stage: 'stage1', batch: '1', ...packetBinding(root, 'stage1', '1'), items: packets[0].map.items.map(m => s1(m.i, 'C'))});
    expect(() => compile(root)).toThrow('AUDIT_RECORD_MISSING:stage1:1');
    writeJson(path.join(root, 'stage1/1.json'), {stage: 'stage1', batch: '1', ...packetBinding(root, 'stage1', '1'), audit: {audited: true, agent_id: 'x', tools_seen: ['Read'], transcript_sha256: 'a'.repeat(64)}, items: []});
    expect(() => compile(root)).toThrow('TOOL_USE_VIOLATION:stage1:1');
    writeJson(path.join(root, 'stage1/1.json'), {stage: 'stage1', batch: '1', ...packetBinding(root, 'stage1', '1'), audit: {audited: true, agent_id: 'x', tools_seen: ['StructuredOutput'], transcript_sha256: 'a'.repeat(64)}, items: packets[0].map.items.map(m => s1(m.i, 'C'))});
    expect(() => compile(root)).not.toThrow();
  });
});


describe('child validity equals extractor validity (single rule description)', () => {
  const c = buildCorpus(fixture());
  const parity = (stage: 'stage1' | 'stage2' | 'fix', built: ReturnType<typeof buildPacket>, results: [string, unknown][]) => {
    const job = buildJob(stage, '1', built.packet, built.map, 'abcdef012345', 'p');
    const rows = results.map(([name, r]) => {
      let extractor = true;
      try { validatorFor(stage)(asObject(r), built.map); } catch { extractor = false; }
      return {name, extractor, child: childValid(job, r)};
    });
    expect(rows.filter(r => r.extractor !== r.child)).toEqual([]); // identical verdicts on every fixture
    return rows;
  };

  test('stage 1 (blind)', () => {
    const b = buildPacket(c, 'stage1', '1', [rev(c, 0, 'CE'), rev(c, 1, 'AB'), rev(c, 2, 'AE')].map(r => specFromRevision(c, r.id)), {seed: SEED});
    const item = (i: number, over: Record<string, unknown> = {}) => ({i, answer: b.map.items[i].format === 'CE' ? 'C' : 'A', confidence: 'high', justification: 'j', self_contained: 'ok', ...over});
    const good = [0, 1, 2].map(i => item(i));
    const rows = parity('stage1', b, [
      ['valid', {items: good}], ['null answer', {items: good.map(x => ({...x, answer: null}))}], ['wrong size', {items: good.slice(1)}], ['duplicate index', {items: [good[0], good[1], {...good[2], i: 1}]}],
      ['index out of range', {items: [good[0], good[1], {...good[2], i: 3}]}], ['extra item key', {items: good.map(x => ({...x, extra: 1}))}], ['extra top key', {items: good, note: 'x'}],
      ['bad letter for CE', {items: good.map((x, i) => (b.map.items[i].format === 'CE' ? {...x, answer: 'B'} : x))}], ['letter F', {items: good.map(x => ({...x, answer: 'F'}))}],
      ['lowercase', {items: good.map(x => ({...x, answer: 'c'}))}], ['bad confidence', {items: good.map(x => ({...x, confidence: 'certain'}))}], ['justification 301', {items: good.map(x => ({...x, justification: 'x'.repeat(301)}))}],
      ['justification 300', {items: good.map(x => ({...x, justification: 'x'.repeat(300)}))}], ['bad self_contained', {items: good.map(x => ({...x, self_contained: 'maybe'}))}], ['missing field', {items: good.map(({justification: _j, ...x}) => x)}],
      ['json string', JSON.stringify({items: good})], ['not an object', null], ['float index', {items: good.map((x, i) => ({...x, i: i + 0.5}))}],
    ]);
    expect(rows.filter(r => r.extractor).length).toBeGreaterThanOrEqual(4); expect(rows.filter(r => !r.extractor).length).toBeGreaterThanOrEqual(12);
  });

  test('stage 2 (c1 codes, findings, dup)', () => {
    const canary: Canary = {canary_id: 'k', base_revision_id: rev(c, 4, 'AB').id, kind: 'question', defect: 'd', target_check: 'answer_key', payload: rev(c, 4, 'AB').payload as any};
    const b = buildPacket(c, 'stage2', '1', [specFromRevision(c, rev(c, 0, 'CE').id), specFromRevision(c, rev(c, 1, 'AB').id), specFromRevision(c, rev(c, 0, 'T').id), specFromCanary(c, canary)], {seed: SEED});
    const q = b.map.items.findIndex(m => m.kind === 'question' && !m.canary_id), t = b.map.items.findIndex(m => m.kind === 'theory'), k = b.map.items.findIndex(m => m.canary_id), q2 = b.map.items.findIndex((m, i) => m.kind === 'question' && !m.canary_id && i !== q);
    const mk = (i: number, over: Record<string, string> = {}, dup: number | null = null, f: {k: string; t: string}[] = []) => ({i, c: encodeChecks(b.map.items[i].kind, {...(b.map.items[i].kind === 'question' ? okQ : okT), ...over} as any), dup, f});
    const base = (patch: (i: number) => any = i => mk(i)) => ({items: b.map.items.map((_, i) => patch(i))});
    const only = (index: number, replacement: any) => base(i => (i === index ? replacement : mk(i)));
    const fnd = (kk: string, tt = 'texto') => ({k: kk, t: tt});
    const rows = parity('stage2', b, [
      ['valid', base()],
      ['finding on a non-ok check', only(q, mk(q, {explanation: 'inconsistent'}, null, [fnd('explanation')]))],
      ['finding on an ok check', only(q, mk(q, {}, null, [fnd('explanation')]))],
      ['finding on na check', only(q, mk(q, {ce_absolute_terms: 'na'}, null, [fnd('ce_absolute_terms')]))],
      ['finding on consistent check', only(q, mk(q, {}, null, [fnd('difficulty_rationale')]))],
      ['finding on answer_key_confidence', only(q, mk(q, {}, null, [fnd('answer_key_confidence')]))],
      ['finding with unknown check', only(q, mk(q, {explanation: 'inconsistent'}, null, [fnd('nope')]))],
      ['theory finding on a question-only check', only(t, mk(t, {}, null, [fnd('answer_key')]))],
      ['theory finding on a theory check', only(t, mk(t, {answer_leakage: 'leaks'}, null, [fnd('answer_leakage')]))],
      ['finding extra key', only(q, mk(q, {explanation: 'inconsistent'}, null, [{k: 'explanation', t: 'x', z: 1} as any]))],
      ['finding t empty', only(q, mk(q, {explanation: 'inconsistent'}, null, [fnd('explanation', '')]))],
      ['finding t 301', only(q, mk(q, {explanation: 'inconsistent'}, null, [fnd('explanation', 'x'.repeat(301))]))],
      ['finding t 300', only(q, mk(q, {explanation: 'inconsistent'}, null, [fnd('explanation', 'x'.repeat(300))]))],
      ['15 findings', only(q, mk(q, {explanation: 'inconsistent'}, null, Array.from({length: 15}, () => fnd('explanation'))))],
      ['14 findings', only(q, mk(q, {explanation: 'inconsistent'}, null, Array.from({length: 14}, () => fnd('explanation'))))],
      ['f missing', only(q, (({f: _f, ...x}) => x)(mk(q)))],
      ['f not an array', only(q, {...mk(q), f: null})],
      ['c wrong length', only(q, {...mk(q), c: mk(q).c.slice(1)})],
      ['question code on a theory', only(t, {...mk(t), c: mk(q).c})],
      ['c non digit', only(q, {...mk(q), c: 'a' + mk(q).c.slice(1)})],
      ['digit out of range', only(q, {...mk(q), c: '9' + mk(q).c.slice(1)})],
      ['extra item key', only(q, {...mk(q), z: 1})],
      ['dup valid extra stem', only(q, mk(q, {}, b.map.n))],
      ['dup valid sibling item', only(q, mk(q, {}, q2))],
      ['dup self', only(q, mk(q, {}, q))],
      ['dup beyond range', only(q, mk(q, {}, b.map.n + b.map.m))],
      ['dup negative', only(q, mk(q, {}, -1))],
      ['dup float', only(q, mk(q, {}, 0.5))],
      ['dup theory target', only(q, mk(q, {}, t))],
      ['dup canary target', only(q, mk(q, {}, k))],
      ['theory with dup', only(t, mk(t, {}, q))],
      ['duplicate index', base(i => mk(i === 0 ? 1 : i))],
      ['wrong size', {items: base().items.slice(1)}],
    ]);
    expect(rows.filter(r => r.extractor).length).toBeGreaterThanOrEqual(8); expect(rows.filter(r => !r.extractor).length).toBeGreaterThanOrEqual(20);
    expect(rows.find(r => r.name === 'finding on an ok check')).toMatchObject({extractor: false, child: false}); // the coordinator's pilot finding
    expect(rows.find(r => r.name === 'finding on a non-ok check')).toMatchObject({extractor: true, child: true});
  });

  test('fix (envelope and key whitelist)', () => {
    const ab = rev(c, 0, 'AB'), ce = rev(c, 1, 'CE'), th = rev(c, 2, 'T');
    const b = packByNode(c, 'fix', 'f1', [ab, ce, th].map(r => { const sp = specFromRevision(c, r.id); sp.failure = {reasons: ['explanation'], checks: {}, findings: []}; return sp; }), 55_000, {seed: SEED});
    expect(b.length).toBe(1);
    const built = b[0];
    const byRev = (r: any) => built.map.items.findIndex(m => m.revision_id === r.id);
    const mkItem = (r: any, payload: any, over: Record<string, unknown> = {}) => ({i: byRev(r), payload, change_note: 'n', ...over});
    const others = (r: any, payload: any, over: Record<string, unknown> = {}) => ({items: [ab, ce, th].map(x => (x === r ? mkItem(x, payload, over) : mkItem(x, x.payload)))});
    const rows = parity('fix', built, [
      ['valid', {items: [ab, ce, th].map(x => mkItem(x, x.payload))}],
      ['changed stem', others(ab, {...ab.payload, stem: 'novo?'})],
      ['empty stem', others(ab, {...ab.payload, stem: ' '})],
      ['bad difficulty', others(ab, {...ab.payload, difficulty: 6})],
      ['key not in options', others(ab, {...ab.payload, correct_option_id: 'Z', distractor_explanations: {A: 'a', B: 'b', C: 'c', D: 'd'}})],
      ['missing distractor explanation', others(ab, {...ab.payload, distractor_explanations: {B: 'b'}})],
      ['smuggled metadata key', others(ab, {...ab.payload, generation_metadata: {}})],
      ['CE with options', others(ce, {...ce.payload, options: [{id: 'A', text: 'x'}]})],
      ['CE with extra key', others(ce, {...ce.payload, correct_option_id: 'A'})],
      ['CE not boolean', others(ce, {...ce.payload, correct_boolean: 'true'})],
      ['theory ok', others(th, {summary: 's', body_markdown: 'b'})],
      ['theory extra key', others(th, {summary: 's', body_markdown: 'b', x: 1})],
      ['theory missing body', others(th, {summary: 's'})],
      ['payload array', others(ab, [])],
      ['change_note 401', others(ab, ab.payload, {change_note: 'x'.repeat(401)})],
      ['extra item key', others(ab, ab.payload, {z: 1})],
      ['wrong format value', others(ab, {...ab.payload, format: 'XYZ'})],
    ]);
    expect(rows.filter(r => r.extractor).length).toBeGreaterThanOrEqual(3); expect(rows.filter(r => !r.extractor).length).toBeGreaterThanOrEqual(10);
  });

  test('the stage 2 prompt states the finding rule with an example', () => {
    const b = buildPacket(c, 'stage2', '1', [specFromRevision(c, rev(c, 0, 'CE').id)], {seed: SEED});
    const prompt = buildPrompt('stage2', b.packet as any, 'R');
    expect(prompt).toContain('f only for checks whose code is not ok; k = the check name');
    expect(prompt).toContain('Example: if the digit of `explanation` is 1 (inconsistent), add {"k":"explanation"');
  });
});
