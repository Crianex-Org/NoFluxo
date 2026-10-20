/** Shared, pure helpers of the CGU content-validation campaign tooling (plan 2026-10-15, section 4; pilot, section 4.10).
 *
 * Nothing here touches a database, the network or git; DB access lives in the CLIs (READ ONLY). The helpers are deterministic:
 * ordering and sampling are seeded by the run-id string and never use runtime randomness (the only random value of the whole
 * toolchain is the canaries salt, generated once by `build_review_packets.ts canaries`).
 */
import fs from 'node:fs';
import path from 'node:path';
import {z} from '../../backend/node_modules/zod';
import {EditorialError, requireCondition, canonical, uuid} from '../../backend/src/services/studies/contracts';
import {Json, contentReviewHash, sha256Hex, ReviewDocInput} from '../../backend/src/services/studies/review-hash';
import {
  QUESTION_CHECKS, THEORY_CHECKS, RUBRIC_VERSION, STUDY_NAMESPACE, uuidV5, answerKey, AnswerSignature, answerSignature, QuestionPayload,
} from '../../backend/src/services/studies/review-verdict';
import type {Snapshot, SnapAlignment, SnapSource} from './export_content_bundle';

export type Obj = {[key: string]: any};
export const RUN_SEED = 'cgu-prod-review-20261015';
export const OUT_ROOT = path.resolve(__dirname, '../../supabase/study-content/cgu-prod-review-20261015');
export const TOKEN_DIVISOR = 3.6;
export const STAGE_LIMIT_FIRST_PASS = 65_000;
export const STAGE_LIMIT_PER_NODE = 55_000;
export type Stage = 'stage1' | 'stage2' | 'tiebreak' | 'fix';

export const outPaths = (root = OUT_ROOT) => ({
  root, private: path.join(root, 'private'), runtime: path.join(root, 'runtime'), maps: path.join(root, 'runtime', 'maps'),
  waves: path.join(root, 'runtime', 'waves'), packets: path.join(root, 'packets'), fixes: path.join(root, 'fixes'),
  selection: path.join(root, 'selection.json'), commit: path.join(root, 'canaries.commit'), sizes: path.join(root, 'runtime', 'packet-sizes.json'),
});
export const readJson = (p: string): any => JSON.parse(fs.readFileSync(p, 'utf8'));
export function writeJson(p: string, v: unknown): void { fs.mkdirSync(path.dirname(p), {recursive: true}); fs.writeFileSync(p, JSON.stringify(v, null, 2) + '\n'); }
export const readJsonl = (p: string): any[] => fs.readFileSync(p, 'utf8').split('\n').filter(l => l.trim()).map(l => JSON.parse(l));
export const sha256File = (p: string): string => sha256Hex(fs.readFileSync(p, 'utf8'));
export const hashParts = (...parts: string[]): string => sha256Hex(parts.join('|'));
export const runUuid = (seed = RUN_SEED): string => uuidV5(STUDY_NAMESPACE, 'run|' + seed);
export const tokenEstimate = (value: unknown): number => Math.ceil((typeof value === 'string' ? value : JSON.stringify(value)).length / TOKEN_DIVISOR);
export const argValue = (argv: string[], name: string): string | undefined => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : undefined; };

/* ------------------------------------------------------------------ corpus (read-only view of a snapshot) */
export type CorpusInput = Pick<Snapshot, 'release' | 'committed_seq' | 'nodes' | 'adoptions' | 'revisions' | 'topic_revisions' | 'source_revisions' | 'sources' | 'item_max_revision_no'>;
export interface CRev {
  id: string; item_id: string; kind: 'question' | 'theory'; revision_no: number; payload: Obj; family_id: string | null; author_label: string; generation_metadata: Obj;
  origin: string; source_identity: string | null; alignments: SnapAlignment[]; sources: SnapSource[]; node_id: string; original_revision_id: string | null; round: number;
}
export interface CNode {id: string; parent_id: string | null; title: string; position: number; topic_revision_id: string | null}
export interface Corpus {
  release_id: string; committed_seq: number; nodes: Map<string, CNode>; order: string[]; topics: Map<string, Obj>;
  sourceRevisions: Map<string, Obj>; revisions: Map<string, CRev>; adopted: Map<string, string[]>; itemMaxNo: Map<string, number>;
  /** item id -> id of its latest revision (original, or the highest fix round once overlaid) */
  latest: Map<string, string>;
}

/** Depth-first pre-order (siblings by position, then id) of the nodes that carry a topic contract: the "curriculum order". */
export function topicNodeOrder(nodes: CNode[]): string[] {
  const children = new Map<string | null, CNode[]>();
  for (const n of nodes) children.set(n.parent_id, [...(children.get(n.parent_id) ?? []), n]);
  for (const list of children.values()) list.sort((a, b) => a.position - b.position || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const out: string[] = [];
  const visit = (n: CNode) => { if (n.topic_revision_id) out.push(n.id); for (const ch of children.get(n.id) ?? []) visit(ch); };
  for (const root of children.get(null) ?? []) visit(root);
  return out;
}

export function buildCorpus(snap: CorpusInput): Corpus {
  const nodes = new Map(snap.nodes.map(n => [n.id, n as CNode]));
  const adoptedRevisionNode = new Map<string, string>();
  for (const a of snap.adoptions) {
    const nodeIds = [...new Set(a.placements.map(p => p.node_id))];
    requireCondition(nodeIds.length === 1, 'ITEM_MULTI_NODE_UNSUPPORTED');
    adoptedRevisionNode.set(a.revision_id, nodeIds[0]);
  }
  const revisions = new Map<string, CRev>();
  const adopted = new Map<string, string[]>();
  for (const r of snap.revisions) {
    const node_id = adoptedRevisionNode.get(r.id);
    if (!node_id) continue;
    revisions.set(r.id, {
      id: r.id, item_id: r.item_id, kind: r.kind, revision_no: r.revision_no, payload: r.payload as Obj, family_id: r.family_id, author_label: r.author_label,
      generation_metadata: r.generation_metadata as Obj, origin: r.origin, source_identity: r.source_identity, alignments: r.alignments, sources: r.sources, node_id,
      original_revision_id: null, round: 0,
    });
    adopted.set(node_id, [...(adopted.get(node_id) ?? []), r.id]);
  }
  for (const list of adopted.values()) list.sort();
  const sourceTitle = new Map(snap.sources.map(s => [s.id, s]));
  const sourceRevisions = new Map(snap.source_revisions.map(s => [s.id, {...s, title: sourceTitle.get(s.source_id)?.title ?? '', source_kind: sourceTitle.get(s.source_id)?.kind ?? ''} as Obj]));
  return {
    release_id: snap.release.id, committed_seq: snap.committed_seq, nodes, order: topicNodeOrder(snap.nodes as CNode[]), topics: new Map(snap.topic_revisions.map(t => [t.id, t as Obj])),
    sourceRevisions, revisions, adopted, itemMaxNo: snap.item_max_revision_no, latest: new Map([...revisions.values()].map(r => [r.item_id, r.id] as const)),
  };
}

/** Review-hash input of a revision (twin of `reviewInput` in export_content_bundle.ts, without importing its runtime). */
export function reviewDocInput(r: CRev): ReviewDocInput {
  return {
    payload: r.payload as Json, kind: r.kind, family_id: r.family_id, origin: r.origin, source_identity: r.source_identity, author_label: r.author_label,
    generation_metadata: r.generation_metadata as Json,
    alignments: r.alignments.map(a => ({topic_revision_id: a.topic_revision_id, contract_hash: a.contract_hash, role: a.role, objective_keys: a.objective_keys})),
    sources: r.sources.map(s => ({source_revision_id: s.source_revision_id, checksum: s.checksum, locator: s.locator})),
  };
}
export const reviewHashOf = (r: CRev): string => contentReviewHash(reviewDocInput(r));

/* ------------------------------------------------------------------ fix overlays (revalidation) */
export interface FixRoundFile {round: number; revision_id: string; revision_no: number; payload: Obj; family_id: string | null; author_label: string; generation_metadata: Obj}
export interface FixFileShape {item_id: string; original_revision_id: string; run_id: string; rounds: FixRoundFile[]}
export function readFixFiles(dir: string): FixFileShape[] {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter(f => f.endsWith('.json')).sort().map(f => readJson(path.join(dir, f)) as FixFileShape);
}
/** Adds every fix round as a revision of the corpus (alignments and sources copied from the original) and returns the latest round per item. */
export function overlayFixes(c: Corpus, files: FixFileShape[], round?: number): CRev[] {
  const latest: CRev[] = [];
  for (const f of files) {
    const original = c.revisions.get(f.original_revision_id);
    requireCondition(original && original.item_id === f.item_id, 'FIX_ORIGINAL_UNKNOWN');
    let pick: CRev | null = null;
    for (const r of f.rounds) {
      const rev: CRev = {
        ...original!, id: r.revision_id, revision_no: r.revision_no, payload: r.payload, family_id: r.family_id, author_label: r.author_label, generation_metadata: r.generation_metadata,
        original_revision_id: f.original_revision_id, round: r.round,
      };
      c.revisions.set(rev.id, rev);
      if (round === undefined || r.round === round) pick = rev;
      if (r.round > (c.revisions.get(c.latest.get(f.item_id) ?? '')?.round ?? -1)) c.latest.set(f.item_id, rev.id);
    }
    if (round === undefined) pick = c.revisions.get(f.rounds[f.rounds.length - 1].revision_id)!;
    if (pick) latest.push(pick);
  }
  return latest;
}

/* ------------------------------------------------------------------ batches and selection (4.2, 4.8) */
export function batchPlan(order: string[], size = 5): {batch: number; node_ids: string[]}[] {
  const count = Math.max(1, Math.floor(order.length / size));
  const out: {batch: number; node_ids: string[]}[] = [];
  for (let b = 0; b < count; b++) out.push({batch: b + 1, node_ids: order.slice(b * size, b === count - 1 ? order.length : (b + 1) * size)});
  return out;
}
/** First first-pass batch (in order) containing at least one ABCD/ABCDE question. */
export function firstMultipleChoiceBatch(c: Corpus, size = 5): number | null {
  for (const p of batchPlan(c.order, size)) {
    if (p.node_ids.some(n => (c.adopted.get(n) ?? []).some(id => { const r = c.revisions.get(id)!; return r.kind === 'question' && r.payload.format !== 'CE'; }))) return p.batch;
  }
  return null;
}
export interface SelItem {
  batch: number; revision_id: string; item_id: string; kind: 'question' | 'theory'; node_id: string; topic_revision_id: string; review_hash: string; is_decoy: boolean;
  format: string | null; decoy_home_batch: number | null;
}
export interface Selection {
  run_seed: string; run_uuid: string; snapshot: {release_id: string; committed_seq: number}; hash_source: 'db_function' | 'ts_twin'; hash_parity: string;
  batch_size: number; batches: {batch: number; node_ids: string[]; real_items: number; decoys: number}[]; items: SelItem[];
  totals: {questions: number; theories: number; contracts: number; batches_full_campaign: number};
  /** maintainer-side pilot composition decision (not part of the plan text) */
  pilot_deviation?: Obj;
}
const topicOf = (c: Corpus, nodeId: string): string => { const t = c.nodes.get(nodeId)?.topic_revision_id; requireCondition(t, 'NODE_WITHOUT_TOPIC'); return t!; };

export function buildSelection(c: Corpus, o: {batches: number[]; seed: string; decoys: number; hashOf?: (r: CRev) => string; batchSize?: number}): Selection {
  const plan = batchPlan(c.order, o.batchSize ?? 5);
  const hashOf = o.hashOf ?? reviewHashOf;
  const chosen = plan.filter(p => o.batches.includes(p.batch));
  requireCondition(chosen.length === o.batches.length, 'BATCH_UNKNOWN');
  const items: SelItem[] = [];
  const batchOfNode = new Map(plan.flatMap(p => p.node_ids.map(n => [n, p.batch] as const)));
  const mk = (r: CRev, batch: number, is_decoy: boolean): SelItem => ({
    batch, revision_id: r.id, item_id: r.item_id, kind: r.kind, node_id: r.node_id, topic_revision_id: topicOf(c, r.node_id), review_hash: hashOf(r), is_decoy,
    format: r.kind === 'question' ? String(r.payload.format) : null, decoy_home_batch: is_decoy ? batchOfNode.get(r.node_id) ?? null : null,
  });
  const usedDecoys = new Set<string>();
  const batchesOut: Selection['batches'] = [];
  for (const p of chosen) {
    const real: CRev[] = p.node_ids.flatMap(n => (c.adopted.get(n) ?? []).map(id => c.revisions.get(id)!))
      .sort((a, b) => c.order.indexOf(a.node_id) - c.order.indexOf(b.node_id) || (a.kind === b.kind ? (a.id < b.id ? -1 : 1) : a.kind === 'theory' ? -1 : 1));
    for (const r of real) items.push(mk(r, p.batch, false));
    // decoys: real questions of other contracts; with several selected batches the pool is the other selected batches (so the pair is reviewed twice)
    const otherSelected = chosen.filter(x => x.batch !== p.batch);
    const poolNodes = otherSelected.length ? otherSelected.flatMap(x => x.node_ids) : c.order.filter(n => !p.node_ids.includes(n));
    const pool = poolNodes.flatMap(n => (c.adopted.get(n) ?? []).map(id => c.revisions.get(id)!)).filter(r => r.kind === 'question' && !usedDecoys.has(r.id))
      .sort((a, b) => { const x = hashParts(o.seed, 'decoy', String(p.batch), a.id), y = hashParts(o.seed, 'decoy', String(p.batch), b.id); return x < y ? -1 : x > y ? 1 : 0; });
    const picked: CRev[] = [];
    for (const fmt of ['CE', 'ABCD', 'ABCDE']) { if (picked.length >= o.decoys) break; const f = pool.find(r => r.payload.format === fmt && !picked.includes(r)); if (f) picked.push(f); }
    for (const r of pool) { if (picked.length >= o.decoys) break; if (!picked.includes(r)) picked.push(r); }
    for (const r of picked) { usedDecoys.add(r.id); items.push(mk(r, p.batch, true)); }
    batchesOut.push({batch: p.batch, node_ids: p.node_ids, real_items: real.length, decoys: picked.length});
  }
  const all = [...c.revisions.values()].filter(r => r.round === 0);
  return {
    run_seed: o.seed, run_uuid: uuidV5(STUDY_NAMESPACE, 'run|' + o.seed), snapshot: {release_id: c.release_id, committed_seq: c.committed_seq}, hash_source: 'ts_twin', hash_parity: 'not_checked',
    batch_size: o.batchSize ?? 5, batches: batchesOut, items,
    totals: {questions: all.filter(r => r.kind === 'question').length, theories: all.filter(r => r.kind === 'theory').length, contracts: c.order.length, batches_full_campaign: plan.length},
  };
}

/* ------------------------------------------------------------------ canaries (4.6) */
export const canarySchema = z.object({
  canary_id: z.string().min(1).max(80), base_revision_id: uuid, kind: z.enum(['question', 'theory']), defect: z.string().min(1).max(80),
  target_check: z.string().min(1).max(60), payload: z.record(z.string(), z.unknown()),
}).strict();
export type Canary = z.infer<typeof canarySchema>;
/** Value(s) of the target check that count as "detected". Detection is by the target check only (plan 4.6). */
export const CANARY_FAIL: Record<string, string[]> = {
  answer_key: ['wrong', 'ambiguous'], single_correct: ['multiple', 'none'], ce_absolute_terms: ['problematic'], option_cues: ['cue_present'], explanation: ['inconsistent'],
  distractors: ['issue'], alignment: ['off_topic'], edital_scope: ['outside'], portuguese: ['major'], source_support: ['unsupported'], rights: ['possible_copying'],
  conceptual_correctness: ['error'], teaches_coverage: ['missing'], internal_consistency: ['inconsistent'], answer_leakage: ['leaks'], markdown_mathjax: ['broken'],
};
export function validateContentEnvelope(kind: 'question' | 'theory', p: Obj): void {
  const str = (v: unknown) => typeof v === 'string' && v.trim().length > 0;
  requireCondition(p !== null && typeof p === 'object' && !Array.isArray(p), 'INVALID_QUESTION_ENVELOPE');
  if (kind === 'theory') { requireCondition(str(p.summary) && str(p.body_markdown), 'INVALID_THEORY_ENVELOPE'); return; }
  requireCondition(str(p.stem) && str(p.explanation) && str(p.difficulty_rationale) && Number.isInteger(p.difficulty) && p.difficulty >= 1 && p.difficulty <= 5, 'INVALID_QUESTION_ENVELOPE');
  if (p.format === 'CE') {
    requireCondition(typeof p.correct_boolean === 'boolean' && !('correct_option_id' in p) && !(Array.isArray(p.options) && p.options.length), 'INVALID_CE_KEY');
  } else if (p.format === 'ABCD' || p.format === 'ABCDE') {
    const expected = p.format === 'ABCD' ? 4 : 5;
    requireCondition(Array.isArray(p.options) && p.options.length === expected && typeof p.correct_option_id === 'string' && !('correct_boolean' in p)
      && p.distractor_explanations !== null && typeof p.distractor_explanations === 'object', 'INVALID_MC_OPTIONS');
    const ids: string[] = [];
    for (const o of p.options) {
      requireCondition(o && str(o.id) && str(o.text) && !ids.includes(o.id), 'INVALID_OPTION_ID_OR_TEXT');
      ids.push(o.id);
      if (o.id !== p.correct_option_id) requireCondition(str(p.distractor_explanations[o.id]), 'MISSING_DISTRACTOR_EXPLANATION');
    }
    requireCondition(ids.includes(p.correct_option_id), 'KEY_NOT_IN_OPTIONS');
  } else throw new EditorialError('UNSUPPORTED_QUESTION_FORMAT');
}
export const FIX_KEYS: Record<string, string[]> = {
  CE: ['format', 'stem', 'correct_boolean', 'explanation', 'difficulty', 'difficulty_rationale'],
  MC: ['format', 'stem', 'options', 'correct_option_id', 'distractor_explanations', 'explanation', 'difficulty', 'difficulty_rationale'],
  theory: ['summary', 'body_markdown'],
};
/** Fix payloads may only carry the fields of their format (no metadata, ids, or smuggled extras). */
export function assertFixPayloadKeys(kind: 'question' | 'theory', p: Obj): void {
  const allowed = kind === 'theory' ? FIX_KEYS.theory : p.format === 'CE' ? FIX_KEYS.CE : FIX_KEYS.MC;
  requireCondition(Object.keys(p).every(k => allowed.includes(k)), 'FIX_PAYLOAD_KEYS');
}
export function validateCanaries(raw: unknown, c?: Corpus): Canary[] {
  requireCondition(Array.isArray(raw) && raw.length > 0, 'CANARIES_EMPTY');
  const list = (raw as unknown[]).map(x => canarySchema.parse(x));
  requireCondition(new Set(list.map(x => x.canary_id)).size === list.length, 'CANARY_ID_DUPLICATE');
  for (const k of list) {
    requireCondition(k.target_check in (k.kind === 'question' ? QUESTION_CHECKS : THEORY_CHECKS) && k.target_check in CANARY_FAIL, 'CANARY_TARGET_CHECK');
    validateContentEnvelope(k.kind, k.payload as Obj);
    if (c) { const base = c.revisions.get(k.base_revision_id); requireCondition(base && base.kind === k.kind, 'CANARY_BASE_UNKNOWN'); }
  }
  return list;
}
/** commit = sha256(canonical(canaries) || salt) (salt as lowercase hex text). */
export const canariesCommit = (canaries: unknown, salt: string): string => sha256Hex(canonical(canaries) + salt);
/**
 * Deterministic canary -> batch assignment. A canary may only go to a batch that does not already contain its source contract
 * (nor any item of it, decoys included); among eligible batches the least loaded wins (ties by batch number).
 */
export function assignCanaries(canaries: Canary[], sel: Selection, c: Corpus, seed = sel.run_seed): Map<string, number> {
  const nodesOf = new Map(sel.batches.map(b => [b.batch, new Set([...b.node_ids, ...sel.items.filter(i => i.batch === b.batch).map(i => i.node_id)])]));
  const eligible = new Map(canaries.map(k => {
    const baseNode = c.revisions.get(k.base_revision_id)!.node_id;
    return [k.canary_id, sel.batches.filter(b => !nodesOf.get(b.batch)!.has(baseNode)).map(b => b.batch)] as const;
  }));
  for (const [id, list] of eligible) requireCondition(list.length > 0, 'CANARY_NO_ELIGIBLE_BATCH:' + id);
  // most constrained first, then seeded hash order; depth-first search keeps loads within the balanced capacity (e.g. 3+3)
  const ordered = [...canaries].sort((a, b) => (eligible.get(a.canary_id)!.length - eligible.get(b.canary_id)!.length)
    || (hashParts(seed, 'canary', a.canary_id) < hashParts(seed, 'canary', b.canary_id) ? -1 : 1));
  const load = new Map(sel.batches.map(b => [b.batch, 0]));
  const out = new Map<string, number>();
  let capacity = Math.ceil(canaries.length / sel.batches.length);
  const place = (idx: number): boolean => {
    if (idx === ordered.length) return true;
    const k = ordered[idx];
    const options = [...eligible.get(k.canary_id)!].sort((x, y) => (load.get(x)! - load.get(y)!) || x - y);
    for (const b of options) {
      if (load.get(b)! >= capacity) continue;
      out.set(k.canary_id, b); load.set(b, load.get(b)! + 1);
      if (place(idx + 1)) return true;
      load.set(b, load.get(b)! - 1); out.delete(k.canary_id);
    }
    return false;
  };
  // balanced loads (e.g. 3+3) are preferred; the capacity is relaxed only when the placement rules make a balanced split impossible
  while (!place(0)) { capacity++; requireCondition(capacity <= canaries.length, 'CANARY_ASSIGNMENT_IMPOSSIBLE'); }
  return out;
}
export function wilson(successes: number, n: number, z = 1.96): {low: number; high: number} | null {
  if (n === 0) return null;
  const p = successes / n, d = 1 + z * z / n;
  const centre = (p + z * z / (2 * n)) / d, half = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / d;
  return {low: Math.max(0, centre - half), high: Math.min(1, centre + half)};
}

/* ------------------------------------------------------------------ packets */
export interface ItemRef {revision_id: string | null; item_id: string | null; canary_id: string | null; is_decoy: boolean; /** canaries only: item id of the base item they were derived from */ base_item_id?: string | null}
export interface Spec {
  ref: ItemRef; kind: 'question' | 'theory'; payload: Obj; node_id: string; objective_keys: string[]; source_revision_ids: string[]; locators: Record<string, string>;
  failure?: {reasons: string[]; checks: Record<string, string>; findings: {k: string; t: string}[]};
}
export interface MapItem {i: number; revision_id: string | null; item_id: string | null; canary_id: string | null; kind: 'question' | 'theory'; node_id: string; is_decoy: boolean; format: string | null; answer_sig: AnswerSignature | null}
export interface PacketMap {stage: Stage; batch: string; n: number; m: number; packet_sha256?: string; items: MapItem[]; extras: {x: number; revision_id: string; item_id: string; node_id: string}[]}
export interface BuiltPacket {packet: Obj; map: PacketMap; tokens: number; chars: number}
export const refKey = (r: ItemRef): string => r.revision_id ?? 'canary:' + r.canary_id;

export function specFromRevision(c: Corpus, revisionId: string, is_decoy = false): Spec {
  const r = c.revisions.get(revisionId);
  requireCondition(r, 'REVISION_UNKNOWN');
  const rel = r!.alignments.filter(a => ['primary', 'assesses', 'teaches'].includes(a.role));
  return {
    ref: {revision_id: r!.id, item_id: r!.item_id, canary_id: null, is_decoy}, kind: r!.kind, payload: r!.payload, node_id: r!.node_id,
    objective_keys: [...new Set(rel.flatMap(a => a.objective_keys))].sort(), source_revision_ids: r!.sources.map(s => s.source_revision_id),
    locators: Object.fromEntries(r!.sources.map(s => [s.source_revision_id, s.locator])),
  };
}
export function specFromCanary(c: Corpus, k: Canary): Spec {
  const base = specFromRevision(c, k.base_revision_id);
  return {...base, ref: {revision_id: null, item_id: null, canary_id: k.canary_id, is_decoy: false, base_item_id: base.ref.item_id}, kind: k.kind, payload: k.payload as Obj};
}

export const FORBIDDEN_BLIND_KEY = /(correct|explanation|rationale|gabarito|metadata|author|answer)/i;
const BLIND_VALUE_FIELDS = ['explanation', 'difficulty_rationale'];
export function deepScanForbiddenKeys(value: unknown, pathPrefix = '$', hits: string[] = []): string[] {
  if (Array.isArray(value)) value.forEach((v, i) => deepScanForbiddenKeys(v, `${pathPrefix}[${i}]`, hits));
  else if (value !== null && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) { if (FORBIDDEN_BLIND_KEY.test(k)) hits.push(`${pathPrefix}.${k}`); deepScanForbiddenKeys(v, `${pathPrefix}.${k}`, hits); }
  }
  return hits;
}
const collectStrings = (v: unknown, out: string[] = []): string[] => {
  if (typeof v === 'string') out.push(v); else if (Array.isArray(v)) v.forEach(x => collectStrings(x, out));
  else if (v !== null && typeof v === 'object') Object.values(v).forEach(x => collectStrings(x, out));
  return out;
};
/** Blind packets must not carry key fields nor any string copied from the key-bearing fields of the items they contain. */
export function assertBlind(packet: Obj, specs: Spec[]): void {
  const keyHits = deepScanForbiddenKeys(packet);
  requireCondition(keyHits.length === 0, 'PACKET_NOT_BLIND:' + keyHits.slice(0, 3).join(','));
  const strings = collectStrings(packet);
  for (const s of specs) {
    const secrets = [...BLIND_VALUE_FIELDS.map(f => s.payload[f]), ...Object.values((s.payload.distractor_explanations ?? {}) as Obj)].filter((x): x is string => typeof x === 'string' && x.length >= 20);
    for (const secret of secrets) requireCondition(!strings.some(t => t.includes(secret)), 'PACKET_NOT_BLIND:value_leak');
  }
}

export interface BuildOpts {seed: string; excerptCap?: number | null}
function topicBlock(c: Corpus, nodeId: string): Obj {
  const node = c.nodes.get(nodeId)!;
  const t = c.topics.get(node.topic_revision_id!)!;
  const path: string[] = [];
  for (let cur: CNode | undefined = node; cur && cur.parent_id; cur = c.nodes.get(cur.parent_id)) path.unshift(cur.title);
  return {
    title: t.title, language: t.language, scope: t.scope, objectives: t.objectives, exclusions: t.exclusions, depth: t.depth, normative_context: t.normative_context,
    edital: path,
  };
}
const nodeSourceIds = (c: Corpus, nodeId: string): string[] =>
  [...new Set((c.adopted.get(nodeId) ?? []).flatMap(id => c.revisions.get(id)!.sources.map(s => s.source_revision_id)))].sort();

export function buildPacket(c: Corpus, stage: Stage, batch: string, specs: Spec[], o: BuildOpts): BuiltPacket {
  requireCondition(specs.length > 0, 'PACKET_EMPTY');
  if (stage === 'stage1' || stage === 'tiebreak') requireCondition(specs.every(s => s.kind === 'question'), 'BLIND_PACKET_QUESTIONS_ONLY');
  const ordered = [...specs].sort((a, b) => { const x = hashParts(o.seed, stage, batch, refKey(a.ref)), y = hashParts(o.seed, stage, batch, refKey(b.ref)); return x < y ? -1 : x > y ? 1 : 0; });
  const nodeIds = [...new Set(ordered.map(s => s.node_id))].sort((a, b) => c.order.indexOf(a) - c.order.indexOf(b));
  const tIndex = new Map(nodeIds.map((n, t) => [n, t]));
  const sIndex = new Map<string, number>();
  for (const n of nodeIds) for (const id of nodeSourceIds(c, n)) if (!sIndex.has(id)) sIndex.set(id, sIndex.size);
  const sources = [...sIndex.entries()].map(([id, s]) => {
    const r = c.sourceRevisions.get(id)!;
    const excerpt = o.excerptCap ? String(r.excerpt).slice(0, o.excerptCap) : r.excerpt;
    return {s, title: r.title, kind: r.source_kind, locator: r.locator, excerpt};
  });
  const topics = nodeIds.map(n => ({t: tIndex.get(n)!, ...topicBlock(c, n), src: nodeSourceIds(c, n).map(id => sIndex.get(id)!)}));
  const n = ordered.length;
  const locIndex = new Map<string, number>();
  const items: Obj[] = ordered.map((s, i) => {
    const t = tIndex.get(s.node_id)!;
    if (stage === 'stage1' || stage === 'tiebreak') {
      const base: Obj = {i, t, format: s.payload.format, stem: s.payload.stem};
      if (Array.isArray(s.payload.options)) base.options = s.payload.options.map((x: Obj) => ({id: x.id, text: x.text}));
      return base;
    }
    // locators are repeated per item: tabulate them once (packet.locators) and reference [source index, locator index]
    const item: Obj = {i, t, kind: s.kind, payload: s.payload, objective_keys: s.objective_keys,
      src: s.source_revision_ids.filter(id => sIndex.has(id)).map(id => { const loc = s.locators[id]; if (!locIndex.has(loc)) locIndex.set(loc, locIndex.size); return [sIndex.get(id)!, locIndex.get(loc)!]; })};
    if (stage === 'fix') item.failures = s.failure ?? {reasons: [], checks: {}, findings: []};
    return item;
  });
  const map: PacketMap = {
    stage, batch, n, m: 0, extras: [],
    items: ordered.map((s, i) => ({
      i, revision_id: s.ref.revision_id, item_id: s.ref.item_id, canary_id: s.ref.canary_id, kind: s.kind, node_id: s.node_id, is_decoy: s.ref.is_decoy,
      format: s.kind === 'question' ? String(s.payload.format) : null, answer_sig: s.kind === 'question' ? answerSignature(s.payload as QuestionPayload) : null,
    })),
  };
  const packet: Obj = {schema: 'cgu-review-packet-v1', stage, batch, rubric_version: RUBRIC_VERSION, n, topics, sources, items};
  if (stage === 'stage2' || stage === 'fix') packet.locators = [...locIndex.keys()];
  if (stage === 'stage2' || stage === 'fix') {
    // Existing stems of every node present in the packet (canary nodes included, so canaries are not distinguishable), excluding any ITEM
    // that is itself in the packet (its predecessor revision would be a self near-duplicate); other fixed items appear by their latest revision.
    // Canary stems are never listed.
    // (a canary's base item is excluded too: listing it would single the canary out)
    const inPacketItems = new Set(ordered.flatMap(s => [s.ref.item_id, s.ref.base_item_id]).filter(Boolean) as string[]);
    const extras: Obj[] = [];
    for (const nodeId of nodeIds) {
      for (const id of c.adopted.get(nodeId) ?? []) {
        const adoptedRev = c.revisions.get(id)!;
        if (adoptedRev.kind !== 'question' || inPacketItems.has(adoptedRev.item_id)) continue;
        const r = c.revisions.get(c.latest.get(adoptedRev.item_id) ?? id)!;
        const x = n + extras.length;
        extras.push({x, t: tIndex.get(nodeId), stem: r.payload.stem});
        map.extras.push({x, revision_id: r.id, item_id: r.item_id, node_id: nodeId});
      }
    }
    map.m = extras.length;
    packet.existing_stems = extras;
  }
  if (stage === 'fix') {
    packet.theories = nodeIds.map(nodeId => {
      const th = (c.adopted.get(nodeId) ?? []).map(id => c.revisions.get(id)!).find(r => r.kind === 'theory');
      return {t: tIndex.get(nodeId)!, payload: th ? th.payload : null};
    });
  }
  if (stage === 'stage1' || stage === 'tiebreak') assertBlind(packet, specs);
  const text = JSON.stringify(packet);
  return {packet, map, tokens: Math.ceil(text.length / TOKEN_DIVISOR), chars: text.length};
}

export function assertTokenLimit(b: BuiltPacket, limit: number): void {
  if (b.tokens > limit) throw new EditorialError(`PACKET_TOKEN_LIMIT:${b.packet.stage}:${b.packet.batch}:${b.tokens}>${limit}`);
}

/** First-fit decreasing packing by node: items of one node never split; every bin is rebuilt and measured exactly. */
export function packByNode(c: Corpus, stage: Stage, tag: string, specs: Spec[], limit: number, o: BuildOpts): BuiltPacket[] {
  const groups = new Map<string, Spec[]>();
  for (const s of specs) groups.set(s.node_id, [...(groups.get(s.node_id) ?? []), s]);
  const sized = [...groups.entries()].map(([node, list]) => ({node, list, tokens: buildPacket(c, stage, 'probe', list, o).tokens}))
    .sort((a, b) => b.tokens - a.tokens || (a.node < b.node ? -1 : 1));
  const bins: Spec[][] = [];
  for (const g of sized) {
    requireCondition(g.tokens <= limit, `PACKET_TOKEN_LIMIT:${stage}:node:${g.tokens}>${limit}`);
    let placed = false;
    for (const bin of bins) { if (buildPacket(c, stage, 'probe', [...bin, ...g.list], o).tokens <= limit) { bin.push(...g.list); placed = true; break; } }
    if (!placed) bins.push([...g.list]);
  }
  return bins.map((bin, k) => buildPacket(c, stage, `${tag}-${k + 1}`, bin, o));
}

/* ------------------------------------------------------------------ writing packets */
export function writePacket(root: string, b: BuiltPacket): string {
  const p = outPaths(root);
  const label = `${b.packet.stage}-${b.packet.batch}`;
  const packetFile = path.join(p.packets, `${label}.json`), mapFile = path.join(p.maps, `${label}.json`);
  writeJson(packetFile, b.packet);
  b.map.packet_sha256 = sha256File(packetFile);
  writeJson(mapFile, b.map);
  const sizes = fs.existsSync(p.sizes) ? readJson(p.sizes) : {};
  sizes[label] = {tokens: b.tokens, chars: b.chars, items: b.map.n, extras: b.map.m};
  writeJson(p.sizes, sizes);
  return label;
}
/** sha256 of the packet and of the index map currently on disk (the binding every extracted output must carry). */
export function packetBinding(root: string, stage: Stage, batch: string): {packet_sha256: string; map_sha256: string} {
  const p = outPaths(root);
  const mapFile = path.join(p.maps, `${stage}-${batch}.json`);
  const map: PacketMap = readJson(mapFile);
  const packetSha = sha256File(path.join(p.packets, `${stage}-${batch}.json`));
  requireCondition(map.packet_sha256 === packetSha, 'MAP_PACKET_MISMATCH');
  return {packet_sha256: packetSha, map_sha256: sha256File(mapFile)};
}

/* ------------------------------------------------------------------ prompts / wave helpers shared with the compiler */
export const answerPayloadFromSig = (sig: AnswerSignature): QuestionPayload =>
  sig.format === 'CE' ? {format: 'CE', correct_boolean: sig.key === 'C'} : {format: sig.format, correct_option_id: sig.key};
export { answerKey };

/* ------------------------------------------------------------------ agent mode and tool-use audit records */
export type AgentMode = 'isolated' | 'default';
export const ALLOWED_TOOLS = ['StructuredOutput'];
/** agent_mode recorded in runtime/waves/<stage>/waves.json ('isolated' when no waves manifest exists). */
export function agentModeOf(root: string, stage: Stage): AgentMode {
  const f = path.join(outPaths(root).waves, stage, 'waves.json');
  return fs.existsSync(f) && readJson(f).agent_mode === 'default' ? 'default' : 'isolated';
}
/** In default mode a stage/fix file without a clean tool-use audit record is refused by compile / apply_fixes. */
export function assertAuditRecord(root: string, stage: Stage, data: {batch: string; audit?: {audited?: boolean; tools_seen?: string[]; transcript_sha256?: string}}): void {
  if (agentModeOf(root, stage) !== 'default') return;
  const a = data.audit;
  requireCondition(a && a.audited === true && Array.isArray(a.tools_seen) && /^[0-9a-f]{64}$/.test(a.transcript_sha256 ?? ''), `AUDIT_RECORD_MISSING:${stage}:${data.batch}`);
  requireCondition(a!.tools_seen!.every(t => ALLOWED_TOOLS.includes(t)), `TOOL_USE_VIOLATION:${stage}:${data.batch}`);
}
