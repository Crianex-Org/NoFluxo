import {createHash} from 'node:crypto';
import {z} from 'zod';
import {EditorialError, requireCondition, uuid} from './contracts';
import {Json, hashJson} from './review-hash';

/* ------------------------------------------------------------------ constants */
export const VALIDATOR = 'claude-code-subagent';
export const RUBRIC_VERSION = 'cgu-content-rubric-v1';
export const ENCODING_VERSION = 'c1';
/** Replaces key-review-v2 (maintainer decision of 2026-10-15, plan section 19). */
export const HUMAN_RULE_VERSION = 'key-review-v3';
export const NAMESPACE_NAME = 'https://nofluxo.crianex.com/study/cgu-prod-review-20261015';
export const AUTHORING_RUN = 'cgu-prod-review-20261015';
export const MAX_FIX_ROUNDS = 2, MAX_REPLACEMENT_ATTEMPTS = 2, AGENTS_CAP = 150;

/* ------------------------------------------------------------------ UUIDv5 with domain tags */
const NS_URL = '6ba7b811-9dad-11d1-80b4-00c04fd430c8';
/** RFC 4122 name-based UUID (SHA-1); same value as `uuid_generate_v5(namespace, name)`. */
export function uuidV5(namespace: string, name: string): string {
  const hash = createHash('sha1').update(Buffer.from(namespace.replace(/-/g, ''), 'hex')).update(Buffer.from(name, 'utf8')).digest();
  const b = Buffer.from(hash.subarray(0, 16));
  b[6] = (b[6] & 0x0f) | 0x50; b[8] = (b[8] & 0x3f) | 0x80;
  const h = b.toString('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
/** `NS`: `uuid_generate_v5(uuid_ns_url(), 'https://nofluxo.crianex.com/study/cgu-prod-review-20261015')`, recorded in the manifest. */
export const STUDY_NAMESPACE = uuidV5(NS_URL, NAMESPACE_NAME);
export const fixRevisionId = (itemId: string, runId: string, round: number, ns = STUDY_NAMESPACE) => uuidV5(ns, `fix|${itemId}|${runId}|${round}`);
export const replacementItemId = (replacedItemId: string, runId: string, attempt: number, ns = STUDY_NAMESPACE) => uuidV5(ns, `replacement|${replacedItemId}|${runId}|${attempt}`);
export const replacementFamilyId = (newItemId: string, ns = STUDY_NAMESPACE) => uuidV5(ns, `family|${newItemId}`);
export const replacementRevisionId = (newItemId: string, ns = STUDY_NAMESPACE) => uuidV5(ns, `revision|${newItemId}|1`);
export const verdictId = (revisionId: string, ns = STUDY_NAMESPACE) => uuidV5(ns, `verdict|${revisionId}`);

/* ------------------------------------------------------------------ rubric */
const level3 = ['low', 'medium', 'high'] as const;
const rank = (c: string) => level3.indexOf(c as typeof level3[number]);
export const stage1Schema = z.object({
  independent_answer: z.string().min(1).max(8).nullable(),
  justification: z.string().max(300),
  confidence: z.enum(level3),
  self_contained: z.enum(['ok', 'needs_external_context']),
}).strict();
export type Stage1 = z.infer<typeof stage1Schema>;

/** Check name -> allowed values in the order that defines the c1 digit (index in the list). */
export const QUESTION_CHECKS = {
  answer_key: ['ok', 'wrong', 'ambiguous'], answer_key_confidence: [...level3], single_correct: ['ok', 'multiple', 'none', 'na'],
  ce_absolute_terms: ['ok', 'problematic', 'na'], option_cues: ['ok', 'cue_present', 'na'], explanation: ['ok', 'inconsistent'],
  distractors: ['ok', 'issue', 'na'], alignment: ['ok', 'weak', 'off_topic'], edital_scope: ['ok', 'outside'],
  portuguese: ['ok', 'minor', 'major'], source_support: ['ok', 'weak', 'unsupported'], rights: ['no_evidence_of_copying', 'possible_copying'],
  currency: ['ok', 'depends_on_dated_norm', 'unknown'], difficulty_rationale: ['consistent', 'mismatch'],
} as const;
export const THEORY_CHECKS = {
  conceptual_correctness: ['ok', 'error'], teaches_coverage: ['ok', 'partial', 'missing'], internal_consistency: ['ok', 'inconsistent'],
  answer_leakage: ['none', 'leaks'], markdown_mathjax: ['valid', 'broken'], portuguese: ['ok', 'minor', 'major'],
  source_support: ['ok', 'weak', 'unsupported'], rights: ['no_evidence_of_copying', 'possible_copying'], currency: ['ok', 'depends_on_dated_norm', 'unknown'],
} as const;
type ChecksOf<T extends Record<string, readonly string[]>> = {[K in keyof T]: T[K][number]};
export type QuestionChecks = ChecksOf<typeof QUESTION_CHECKS>;
export type TheoryChecks = ChecksOf<typeof THEORY_CHECKS>;
const checksSchema = (table: Record<string, readonly string[]>) => z.object(Object.fromEntries(
  Object.entries(table).map(([k, v]) => [k, z.enum(v as [string, ...string[]])]))).strict();
export const questionChecksSchema = checksSchema(QUESTION_CHECKS) as unknown as z.ZodType<QuestionChecks>;
export const theoryChecksSchema = checksSchema(THEORY_CHECKS) as unknown as z.ZodType<TheoryChecks>;

export const findingSchema = z.object({k: z.string().min(1).max(40), t: z.string().min(1).max(300)}).strict();
export type Finding = z.infer<typeof findingSchema>;
/** Neutral value of each check (a finding is only emitted for a check whose value differs). */
/** Values that mean "nothing to report": a finding is only legal for a check whose value is not one of these. */
export const NEUTRAL_VALUES = ['ok', 'na', 'none', 'valid', 'consistent', 'no_evidence_of_copying'];
const isOk = (name: string, value: string) => NEUTRAL_VALUES.includes(value) && !(name === 'answer_key_confidence');

/* ------------------------------------------------------------------ compact c1 encoding */
/** Per item: {"i":<index>,"c":"<one digit per check, in table order>","dup":<index|null>,"f":[findings of non-ok checks only]}. */
export const compactItemSchema = z.object({i: z.number().int().min(0), c: z.string().regex(/^[0-9]+$/), dup: z.number().int().min(0).nullable(), f: z.array(findingSchema).max(14)}).strict();
export type CompactItem = z.infer<typeof compactItemSchema>;
export type VerdictKind = 'question' | 'theory';
const tableOf = (kind: VerdictKind) => kind === 'question' ? QUESTION_CHECKS : THEORY_CHECKS;

export function encodeChecks(kind: VerdictKind, checks: Record<string, string>): string {
  return Object.entries(tableOf(kind)).map(([name, values]) => {
    const at = (values as readonly string[]).indexOf(checks[name]);
    requireCondition(at >= 0, 'REVIEW_CHECK_VALUE');
    return String(at);
  }).join('');
}
export function decodeChecks(kind: VerdictKind, codes: string): Record<string, string> {
  const table = Object.entries(tableOf(kind));
  requireCondition(codes.length === table.length, 'REVIEW_CODE_LENGTH');
  const out: Record<string, string> = {};
  table.forEach(([name, values], pos) => {
    const value = (values as readonly string[])[Number(codes[pos])];
    requireCondition(value !== undefined, 'REVIEW_CHECK_VALUE');
    out[name] = value;
  });
  return out;
}
export interface ItemVerdict {index: number; kind: VerdictKind; checks: Record<string, string>; dup: number | null; findings: Finding[]}
export function encodeItem(v: ItemVerdict): CompactItem {
  const findings = v.findings;
  for (const f of findings) requireCondition(f.k in tableOf(v.kind) && !isOk(f.k, v.checks[f.k]), 'REVIEW_FINDING_FOR_OK_CHECK');
  return {i: v.index, c: encodeChecks(v.kind, v.checks), dup: v.dup, f: findings};
}
export function decodeItem(kind: VerdictKind, item: unknown): ItemVerdict {
  const parsed = compactItemSchema.parse(item);
  const checks = decodeChecks(kind, parsed.c);
  for (const f of parsed.f) requireCondition(f.k in checks && !isOk(f.k, checks[f.k]), 'REVIEW_FINDING_FOR_OK_CHECK');
  return {index: parsed.i, kind, checks, dup: parsed.dup, findings: parsed.f};
}
/** Output schema for a batch: minItems = maxItems = batch size; the compiler additionally requires an exact permutation of 0..n-1. */
export const compactBatchSchema = (size: number) => z.object({items: z.array(compactItemSchema).min(size).max(size)}).strict();
export function assertIndexPermutation(items: {i: number}[], size: number): void {
  requireCondition(items.length === size, 'REVIEW_INDEX_PERMUTATION');
  const seen = new Set<number>();
  for (const {i} of items) { requireCondition(Number.isInteger(i) && i >= 0 && i < size && !seen.has(i), 'REVIEW_INDEX_PERMUTATION'); seen.add(i); }
}

/* ------------------------------------------------------------------ answer key */
export interface QuestionPayload {format: string; correct_boolean?: boolean; correct_option_id?: string; stem?: string; options?: {id: string; text: string}[]}
/** Canonical answer: 'C'/'E' for CE, the option id upper-cased otherwise. */
export function answerKey(payload: QuestionPayload): string {
  if (payload.format === 'CE') { requireCondition(typeof payload.correct_boolean === 'boolean', 'REVIEW_PAYLOAD_KEY'); return payload.correct_boolean ? 'C' : 'E'; }
  requireCondition(typeof payload.correct_option_id === 'string' && payload.correct_option_id.length > 0, 'REVIEW_PAYLOAD_KEY');
  return payload.correct_option_id!.toUpperCase();
}
const normalizeAnswer = (a: string | null) => a === null ? null : a.trim().toUpperCase();

/* ------------------------------------------------------------------ deterministic decision rules (section 4.4) */
export type QuestionDecision =
  | {decision: 'needs_tiebreak'; reasons: string[]; backlog: string[]}
  | {decision: 'pass' | 'pass_reconfirmed'; reasons: []; backlog: string[]}
  | {decision: 'fix'; reasons: string[]; backlog: string[]};

/** Rule 1: etapa 1 equals the key and (format is not CE or confidence >= medium). */
export function blindOk(stage1: Stage1, payload: QuestionPayload): boolean {
  return normalizeAnswer(stage1.independent_answer) === answerKey(payload) && (payload.format !== 'CE' || rank(stage1.confidence) >= rank('medium'));
}
export function questionRubricFailures(c: QuestionChecks, stage1: Stage1, dup: number | null): string[] {
  const failures: string[] = [];
  if (c.answer_key !== 'ok') failures.push('answer_key');
  if (!['ok', 'na'].includes(c.single_correct)) failures.push('single_correct');
  if (c.ce_absolute_terms === 'problematic') failures.push('ce_absolute_terms');
  if (c.option_cues === 'cue_present') failures.push('option_cues');
  if (c.explanation !== 'ok') failures.push('explanation');
  if (c.alignment === 'off_topic') failures.push('alignment');
  if (c.edital_scope !== 'ok') failures.push('edital_scope');
  if (c.portuguese === 'major') failures.push('portuguese');
  if (c.source_support === 'unsupported') failures.push('source_support');
  if (c.rights !== 'no_evidence_of_copying') failures.push('rights');
  if (stage1.self_contained !== 'ok') failures.push('self_contained');
  if (dup !== null) failures.push('dup');
  return failures;
}
/** Rule 4: cosmetic and currency backlog (never blocks). */
export function questionBacklog(c: QuestionChecks): string[] {
  const backlog: string[] = [];
  if (c.alignment === 'weak' || c.portuguese === 'minor' || c.distractors === 'issue' || c.source_support === 'weak' || c.difficulty_rationale === 'mismatch') backlog.push('cosmetic');
  if (c.currency !== 'ok') backlog.push('currency-review');
  return backlog;
}
/**
 * The only route to `pass` is a blind answer equal to the key; a divergence needs a third blind resolution (tiebreak) and
 * `answer_key=ok` with high confidence. Stage 2 alone can never approve a divergence.
 */
export function decideQuestion(input: {payload: QuestionPayload; stage1: Stage1; checks: QuestionChecks; dup: number | null; tiebreak?: Stage1 | null}): QuestionDecision {
  const backlog = questionBacklog(input.checks);
  const rubric = questionRubricFailures(input.checks, input.stage1, input.dup);
  if (blindOk(input.stage1, input.payload)) return rubric.length ? {decision: 'fix', reasons: rubric, backlog} : {decision: 'pass', reasons: [], backlog};
  if (!input.tiebreak) return {decision: 'needs_tiebreak', reasons: ['blind_divergence'], backlog};
  const reconfirmed = input.checks.answer_key === 'ok' && input.checks.answer_key_confidence === 'high'
    && normalizeAnswer(input.tiebreak.independent_answer) === answerKey(input.payload) && rank(input.tiebreak.confidence) >= rank('medium');
  const reasons = reconfirmed ? rubric : ['blind_divergence_not_reconfirmed', ...rubric];
  return reasons.length ? {decision: 'fix', reasons, backlog} : {decision: 'pass_reconfirmed', reasons: [], backlog};
}
export function theoryFailures(c: TheoryChecks): string[] {
  const f: string[] = [];
  if (c.conceptual_correctness !== 'ok') f.push('conceptual_correctness');
  if (c.teaches_coverage === 'missing') f.push('teaches_coverage');
  if (c.internal_consistency !== 'ok') f.push('internal_consistency');
  if (c.answer_leakage !== 'none') f.push('answer_leakage');
  if (c.markdown_mathjax !== 'valid') f.push('markdown_mathjax');
  if (c.portuguese === 'major') f.push('portuguese');
  if (c.source_support === 'unsupported') f.push('source_support');
  if (c.rights !== 'no_evidence_of_copying') f.push('rights');
  return f;
}
export function decideTheory(c: TheoryChecks): {decision: 'pass' | 'fix'; reasons: string[]; backlog: string[]} {
  const reasons = theoryFailures(c), backlog: string[] = [];
  if (c.teaches_coverage === 'partial' || c.portuguese === 'minor' || c.source_support === 'weak') backlog.push('cosmetic');
  if (c.currency !== 'ok') backlog.push('currency-review');
  return {decision: reasons.length ? 'fix' : 'pass', reasons, backlog};
}
/** Rule 5: a bait (same item reviewed twice in different batches) that fails in either review goes to fix/tiebreak. */
export const baitDecision = <T extends {decision: string}>(a: T, b: T): T => (a.decision === 'pass' || a.decision === 'pass_reconfirmed') ? b : a;
/** More than 80% of one key inside a node is reported so the excess goes to fixing. */
export function keyBalanceReport(keys: string[], limit = 0.8): {key: string; share: number} | null {
  if (!keys.length) return null;
  const counts = new Map<string, number>();
  for (const k of keys) counts.set(k, (counts.get(k) ?? 0) + 1);
  const [key, n] = [...counts.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0];
  return n / keys.length > limit ? {key, share: n / keys.length} : null;
}

/* ------------------------------------------------------------------ key-review-v3 (lineage rule) */
export interface Lineage {payloads: QuestionPayload[]; replacement: boolean; kind: VerdictKind}
export type AnswerSignature = {format: string; key: string};
export const answerSignature = (payload: QuestionPayload): AnswerSignature => ({format: payload.format, key: answerKey(payload)});
/** Union of adjacent diffs: original->r1, r1->r2, ...; reverting and re-changing still counts. */
export function answerChangedAlongLineage(payloads: QuestionPayload[]): boolean {
  for (let i = 1; i < payloads.length; i++) {
    const a = answerSignature(payloads[i - 1]), b = answerSignature(payloads[i]);
    if (a.format !== b.format || a.key !== b.key) return true;
  }
  return false;
}
/** Human review is mandatory only for (a) a correct answer (letter, C/E verdict or format) that changed and (b) every replacement. */
export function humanReviewRequired(l: Lineage): {required: boolean; reasons: string[]} {
  const reasons: string[] = [];
  if (l.replacement) reasons.push('replacement');
  if (l.kind === 'question' && answerChangedAlongLineage(l.payloads)) reasons.push('answer_changed');
  return {required: reasons.length > 0, reasons};
}
export const requiredSetSha256 = (revisionIds: string[]): string =>
  hashJson({rule_version: HUMAN_RULE_VERSION, revision_ids: [...new Set(revisionIds)].sort()});

/** Maintainer-written line of human-key-review.jsonl, bound to the hashes of the final revision. */
export const humanReviewSchema = z.object({
  revision_id: uuid, review_hash: z.string().regex(/^[0-9a-f]{64}$/), payload_hash: z.string().regex(/^[0-9a-f]{64}$/),
  reviewer: z.string().min(1), decision: z.enum(['approved', 'rejected']), note: z.string(), reviewed_at: z.string().datetime({offset: true}),
  rule_version: z.literal(HUMAN_RULE_VERSION),
}).strict();
export type HumanReview = z.infer<typeof humanReviewSchema>;
/** Sole gate of human approvals (the importer cannot re-verify them). */
export function resolveHumanApprovals(lines: unknown[], required: Map<string, {review_hash: string; payload_hash: string}>): Map<string, HumanReview> {
  const byRevision = new Map<string, HumanReview>();
  for (const raw of lines) {
    const line = humanReviewSchema.parse(raw);
    const prior = byRevision.get(line.revision_id);
    if (prior && (prior.decision !== line.decision || prior.review_hash !== line.review_hash || prior.payload_hash !== line.payload_hash)) throw new EditorialError('HUMAN_REVIEW_CONFLICT');
    byRevision.set(line.revision_id, line);
  }
  for (const [revisionId, hashes] of required) {
    const line = byRevision.get(revisionId);
    requireCondition(line, 'HUMAN_REVIEW_MISSING');
    requireCondition(line!.decision === 'approved', 'HUMAN_REVIEW_NOT_APPROVED');
    requireCondition(line!.review_hash === hashes.review_hash && line!.payload_hash === hashes.payload_hash, 'HUMAN_REVIEW_HASH_MISMATCH');
  }
  return byRevision;
}

/* ------------------------------------------------------------------ generation_metadata of corrected / replacement revisions */
export const FIX_METADATA_KEYS = ['authoring_run', 'syllabus_key', 'original_material', 'official_question_reproduction', 'original_generation_metadata_sha256', 'fix_lineage'] as const;
export const REPLACEMENT_METADATA_KEYS = ['syllabus_key', 'authoring_run', 'original_material', 'official_question_reproduction', 'replaces_item_id', 'replaces_revision_id', 'replacement_attempt', 'run_id', 'validator'] as const;
export interface FixLineageEntry {revision_id: string; payload_hash: string; generation_metadata_sha256: string; round: number}
export function fixGenerationMetadata(original: {[k: string]: Json}, chain: FixLineageEntry[], runId: string): {[k: string]: Json} {
  requireCondition(chain.length >= 1 && chain.length <= MAX_FIX_ROUNDS + 1, 'REVIEW_FIX_LINEAGE');
  return {
    authoring_run: (original.authoring_run ?? AUTHORING_RUN) as Json, syllabus_key: (original.syllabus_key ?? null) as Json,
    original_material: true, official_question_reproduction: false,
    original_generation_metadata_sha256: hashJson(original),
    fix_lineage: {chain: chain as unknown as Json, run_id: runId, validator: VALIDATOR},
  };
}
export function replacementGenerationMetadata(i: {syllabus_key: string; replaced_item_id: string; replaced_revision_id: string; attempt: number; run_id: string}): {[k: string]: Json} {
  return {
    syllabus_key: i.syllabus_key, authoring_run: AUTHORING_RUN, original_material: true, official_question_reproduction: false,
    replaces_item_id: i.replaced_item_id, replaces_revision_id: i.replaced_revision_id, replacement_attempt: i.attempt, run_id: i.run_id, validator: VALIDATOR,
  };
}
export function assertMetadataWhitelist(metadata: {[k: string]: unknown}, allowed: readonly string[]): void {
  for (const key of Object.keys(metadata)) requireCondition(allowed.includes(key), 'REVIEW_METADATA_NOT_WHITELISTED');
  for (const key of allowed) requireCondition(key in metadata, 'REVIEW_METADATA_INCOMPLETE');
  requireCondition(metadata.original_material === true && metadata.official_question_reproduction === false, 'REVIEW_METADATA_FLAGS');
}

/* ------------------------------------------------------------------ verdict rows and run gates */
export const verdictRowSchema = z.object({
  content_revision_id: uuid, review_hash: z.string().regex(/^[0-9a-f]{64}$/), decision: z.enum(['pass', 'pass_reconfirmed']),
  lineage: z.enum(['original', 'fix', 'replacement']), human_key_review: z.enum(['not_required', 'approved']),
  stage1: stage1Schema.nullable(), checks: z.record(z.string(), z.string()), findings: z.array(findingSchema),
}).strict().superRefine((v, ctx) => {
  if (v.lineage === 'replacement' && v.human_key_review !== 'approved') ctx.addIssue({code: 'custom', message: 'REPLACEMENT_REQUIRES_HUMAN_APPROVAL'});
});
export type VerdictRow = z.infer<typeof verdictRowSchema>;

const sha64 = z.string().regex(/^[0-9a-f]{64}$/);
export const runSchema = z.object({
  id: uuid, validator: z.literal(VALIDATOR), model_requested: z.string().min(1), model_resolved: z.string().min(1), rubric_version: z.string().min(1), rubric_sha256: sha64,
  encoding_version: z.string().min(1), journals_sha256: z.array(sha64).min(1), canaries_commit_sha256: sha64, packets_sha256: sha64, uuid_namespace: uuid,
  agents_used: z.number().int().min(0), agents_cap: z.number().int().min(1), agents_override_ref: z.string().nullable(),
  max_fix_rounds_per_item: z.number().int().min(0).max(MAX_FIX_ROUNDS), max_replacement_attempts_per_item: z.number().int().min(0).max(MAX_REPLACEMENT_ATTEMPTS),
  fixed_items: z.number().int().min(0), replacements: z.number().int().min(0), unresolved_items: z.literal(0),
  canary_recall: z.number().min(0.9).max(1).refine(v => Number(v.toFixed(4)) === v, 'canary_recall_decimals'), canary_strata_ok: z.literal(true),
  audit_pairs: z.number().int().min(0), audit_key_disagreements: z.number().int().min(0), audit_allowance: z.number().int().min(0), audit_override_ref: z.string().nullable(),
  human_rule_version: z.literal(HUMAN_RULE_VERSION), human_required_set_sha256: sha64, human_queue_stop: z.number().int().min(1),
  human_key_review_required: z.number().int().min(0), human_key_review_approved: z.number().int().min(0),
  human_sample_size: z.union([z.literal(30), z.literal(100)]), human_key_errors: z.number().int().min(0), human_blocking: z.number().int().min(0),
  coverage_gate_passed: z.literal(true), summary: z.record(z.string(), z.unknown()),
}).strict().superRefine((r, ctx) => {
  const fail = (message: string) => ctx.addIssue({code: 'custom', message});
  if (r.agents_used > r.agents_cap) fail('agents_used>agents_cap');
  if (r.agents_cap > AGENTS_CAP && !r.agents_override_ref) fail('agents_cap_override_missing');
  if (r.audit_key_disagreements > r.audit_allowance && !r.audit_override_ref) fail('audit_override_missing');
  if (r.human_key_review_approved !== r.human_key_review_required) fail('human_approved<>required');
  const sampleOk = (r.human_sample_size === 30 && r.human_key_errors === 0 && r.human_blocking <= 1) || (r.human_sample_size === 100 && r.human_key_errors <= 1 && r.human_blocking <= 3);
  if (!sampleOk) fail('human_sample_gate');
});
export type ReviewRun = z.infer<typeof runSchema>;
/** Same conditions as the CHECKs of study.agent_review_runs; throws `REVIEW_RUN_GATE` listing the first failing condition. */
export function assertRunGates(run: unknown): ReviewRun {
  const parsed = runSchema.safeParse(run);
  if (!parsed.success) throw new EditorialError('REVIEW_RUN_GATE:' + parsed.error.issues.map(i => i.path.join('.') + ':' + i.message).slice(0, 3).join(';'));
  return parsed.data;
}
