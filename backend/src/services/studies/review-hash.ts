import {createHash} from 'node:crypto';
import {EditorialError} from './contracts';

export type Json = null | boolean | number | string | Json[] | {[key: string]: Json};

/** Byte order of UTF-8 text equals code point order, i.e. PostgreSQL `COLLATE "C"` on a UTF8 database. */
export const compareCodePoints = (a: string, b: string): number => Buffer.compare(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8'));

function jsonbString(value: string): string {
  let out = '"';
  for (const ch of value) {
    const code = ch.codePointAt(0)!;
    if (ch === '"') out += '\\"';
    else if (ch === '\\') out += '\\\\';
    else if (ch === '\b') out += '\\b';
    else if (ch === '\f') out += '\\f';
    else if (ch === '\n') out += '\\n';
    else if (ch === '\r') out += '\\r';
    else if (ch === '\t') out += '\\t';
    else if (code < 0x20) out += '\\u' + code.toString(16).padStart(4, '0');
    else out += ch;
  }
  return out + '"';
}

/** jsonb stores object keys ordered by UTF-8 length, then bytes. */
function compareJsonbKeys(a: string, b: string): number {
  const x = Buffer.from(a, 'utf8'), y = Buffer.from(b, 'utf8');
  return x.length !== y.length ? x.length - y.length : Buffer.compare(x, y);
}

/** Twin of PostgreSQL `jsonb::text` (what `study.hash_json` hashes). Numbers must round-trip exactly through JS. */
export function jsonbText(value: Json): string {
  if (value === null) return 'null';
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (typeof value === 'string') return jsonbString(value);
  if (typeof value === 'number') {
    const text = String(value);
    if (!Number.isFinite(value) || /e/i.test(text) || (Number.isInteger(value) && !Number.isSafeInteger(value))) throw new EditorialError('STUDY_JSONB_NUMBER_UNSUPPORTED');
    return text;
  }
  if (Array.isArray(value)) return '[' + value.map(jsonbText).join(', ') + ']';
  if (typeof value === 'object') {
    return '{' + Object.keys(value).sort(compareJsonbKeys).map(k => jsonbString(k) + ': ' + jsonbText(value[k])).join(', ') + '}';
  }
  throw new EditorialError('STUDY_JSONB_VALUE_UNSUPPORTED');
}
export const sha256Hex = (text: string): string => createHash('sha256').update(text, 'utf8').digest('hex');
/** Twin of `study.hash_json(jsonb)`. */
export const hashJson = (value: Json): string => sha256Hex(jsonbText(value));

export interface ReviewAlignment {topic_revision_id: string; contract_hash: string; role: string; objective_keys: string[]}
export interface ReviewSource {source_revision_id: string; checksum: string; locator: string}
export interface ReviewDocInput {
  payload: Json; kind: string; family_id: string | null; origin: string; source_identity: string | null;
  author_label: string; generation_metadata: Json; alignments: ReviewAlignment[]; sources: ReviewSource[];
}
const DOC_KEYS = ['payload', 'kind', 'family_id', 'origin', 'source_identity', 'author_label', 'generation_metadata', 'alignments', 'sources'];
const ALIGNMENT_KEYS = ['topic_revision_id', 'contract_hash', 'role', 'objective_keys'];
const SOURCE_KEYS = ['source_revision_id', 'checksum', 'locator'];

function closedShape(value: unknown, keys: string[]): asserts value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new EditorialError('STUDY_REVIEW_DOC_SHAPE');
  const actual = Object.keys(value);
  if (actual.length !== keys.length || !keys.every(k => actual.includes(k))) throw new EditorialError('STUDY_REVIEW_DOC_SHAPE');
}

/**
 * Twin of `study.content_review_doc(...)`: seq-free, closed shapes, rejects extra or missing keys.
 * Alignments are ordered by (topic_revision_id, role), sources by (source_revision_id, locator), both by code point.
 */
export function contentReviewDoc(input: ReviewDocInput): Json {
  closedShape(input, DOC_KEYS);
  const isObject = (v: unknown) => v !== null && typeof v === 'object' && !Array.isArray(v);
  const text = (v: unknown) => typeof v === 'string';
  const nullableText = (v: unknown) => v === null || typeof v === 'string';
  if (!Array.isArray(input.alignments) || !Array.isArray(input.sources) || !isObject(input.payload) || !isObject(input.generation_metadata)
    || !text(input.kind) || !text(input.origin) || !text(input.author_label) || !nullableText(input.family_id) || !nullableText(input.source_identity)) throw new EditorialError('STUDY_REVIEW_DOC_SHAPE');
  for (const a of input.alignments) {
    closedShape(a, ALIGNMENT_KEYS);
    if (!text(a.topic_revision_id) || !text(a.contract_hash) || !text(a.role) || !Array.isArray(a.objective_keys) || a.objective_keys.some(k => typeof k !== 'string')) throw new EditorialError('STUDY_REVIEW_DOC_SHAPE');
  }
  for (const s of input.sources) {
    closedShape(s, SOURCE_KEYS);
    if (!SOURCE_KEYS.every(k => text(s[k]))) throw new EditorialError('STUDY_REVIEW_DOC_SHAPE');
  }
  const alignments = [...input.alignments].sort((x, y) => compareCodePoints(x.topic_revision_id, y.topic_revision_id) || compareCodePoints(x.role, y.role));
  const sources = [...input.sources].sort((x, y) => compareCodePoints(x.source_revision_id, y.source_revision_id) || compareCodePoints(x.locator, y.locator));
  return {
    kind: input.kind, payload: input.payload, family_id: input.family_id, origin: input.origin, source_identity: input.source_identity,
    author_label: input.author_label, generation_metadata: input.generation_metadata,
    alignments: alignments.map(a => ({topic_revision_id: a.topic_revision_id, contract_hash: a.contract_hash, role: a.role, objective_keys: a.objective_keys})),
    sources: sources.map(s => ({source_revision_id: s.source_revision_id, checksum: s.checksum, locator: s.locator})),
  };
}
/** Twin of `study.hash_json(study.content_review_doc(...))` = `content_review_hash(revision)`. */
export const contentReviewHash = (input: ReviewDocInput): string => hashJson(contentReviewDoc(input));

export interface TopicContractInput {title: string; language: string; scope: string; objectives: Json; exclusions: Json; depth: string; normative_context: Json}
/** Twin of `study.topic_contract_hash(...)` (generated column `topic_revisions.contract_hash`). */
export const topicContractHash = (t: TopicContractInput): string => hashJson({
  title: t.title, language: t.language, scope: t.scope, objectives: t.objectives, exclusions: t.exclusions, depth: t.depth, normative_context: t.normative_context,
});
