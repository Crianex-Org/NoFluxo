/** Driver for plan 2026-10-16 (v3): primary sources + enriched theory revisions in the LOCAL study database.
 *
 *   backend/node_modules/.bin/tsx scripts/studies/enrich_sources.ts <command> [batch] [flags]
 *
 * Commands: plan | build <n> | stage <n> | review-input <n> | register <n> --raw <file> | publish <n> | snapshot | recover <n>
 *           | verify [--head <uuid>] | preflight | learner <status|pause|resume> [--execute]
 * Common flags: --packs <dir> --out <dir> --env-file <file> --review-model <claude-...> --originals <dir>
 *
 * Only local, allow-listed editorial MCP tools are called (never SQL writes, never a provider API). Read-only SQL is used only by
 * `preflight` and `verify`. No git operation is performed here. Pure helpers are exported for unit tests; the CLI only runs as a script.
 */
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {spawn, spawnSync} from 'node:child_process';
import dotenv from '../../backend/node_modules/dotenv';
import {localPool} from '../../backend/src/services/studies/database';
import {EditorialError, canonical, digest, manifestSchema, parseManifest, sha} from '../../backend/src/services/studies/contracts';
import {AgentReviewValidator} from '../../backend/src/services/studies/agent-review';
import {validationResultSchema} from '../../backend/src/services/studies/validator';

/* ------------------------------------------------------------------ constants */
export const root = path.resolve(__dirname, '../..');
export const RUN = 'cgu-source-enrichment-20261016';
export const SCRATCH_PACKS = '/private/tmp/claude-501/-Users-otaviomaya-Documents-GitHub-2025-1-NoFluxoUNB/10ca09ee-c9cb-4c26-9926-5c28dee6c879/scratchpad/qexp/';
export const OUT_DIR = path.join(root, 'supabase/study-content/cgu-source-enrichment-20261016');
export const SUBJECT_SLUG = 'cgu-infra-dev-20261013';
export const SUBJECT_ID = '0794dbc3-08d1-54f7-9c0c-3bd18a56a519';
export const BASE_HEAD = '846d5609-2aa8-56a9-aec5-36db88d0fcdd';
export const EXPECTED_TOPICS = 30;
export const EXPECTED_ADOPTED = 4096, EXPECTED_THEORIES = 196, EXPECTED_VECTORS = 4292;
export const RULES_HEADING = '## Regras, condições e exceções';
export const RUBRIC_VERSION = 'theory-source-rubric-v1';
export const DEFAULT_REVIEW_MODEL = 'claude-opus-5-5';
export const REVIEWER_AGENT_TYPE = 'study-theory-source-reviewer';
export const LIMITS = {maxSources: 30, maxTargets: 100, maxBytes: 1_500_000, hardBytes: 2_000_000, baseBytes: 90_000, perTopicOverhead: 20_000, maxBody: 7500, maxExcerpt: 200_000};
export const OFFICIAL_DOMAINS = ['planalto.gov.br', 'in.gov.br', 'gov.br', 'camara.leg.br', 'senado.leg.br', 'tcu.gov.br', 'cgu.gov.br'];
export const ALLOWED_TOOLS = new Set(['studies_subjects', 'studies_tree', 'studies_inventory', 'studies_content', 'studies_prepare_batch', 'studies_prepare_revision',
  'studies_stage_batch', 'studies_replace_batch', 'studies_preview_batch', 'studies_validate_batch', 'studies_publish_batch', 'studies_recover_batch']);
const SOL_KEYS = ['agent_review', 'author_file_sha256', 'independent_review_sha256', 'historical_agent_review', 'historical_author_file_sha256', 'acceptance_campaign'];
const LEARNER_PORT = 58430;

/* ------------------------------------------------------------------ small utils */
export class DriverError extends Error { constructor(public code: string, public detail?: unknown) { super(code); } }
export function need(cond: unknown, code: string, detail?: unknown): asserts cond { if (!cond) throw new DriverError(code, detail); }
export const sha256 = (b: string | Buffer): string => createHash('sha256').update(b).digest('hex');
export const readJson = (p: string): any => JSON.parse(fs.readFileSync(p, 'utf8'));
export function writeJson(p: string, v: unknown, mode?: number): void {
  fs.mkdirSync(path.dirname(p), {recursive: true});
  fs.writeFileSync(p, JSON.stringify(v, null, 2) + '\n', mode ? {mode} : undefined);
}
export const pad2 = (n: number): string => String(n).padStart(2, '0');
export function slugify(s: string, max = 40): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, max).replace(/-+$/, '') || 'topico';
}

/* ------------------------------------------------------------------ deterministic ids (UUIDv5, dedicated namespace, typed prefixes) */
const NS_URL = '6ba7b811-9dad-11d1-80b4-00c04fd430c8';
export function uuidV5(namespace: string, name: string): string {
  const h = createHash('sha1').update(Buffer.from(namespace.replace(/-/g, ''), 'hex')).update(Buffer.from(name, 'utf8')).digest();
  const b = Buffer.from(h.subarray(0, 16)); b[6] = (b[6] & 0x0f) | 0x50; b[8] = (b[8] & 0x3f) | 0x80;
  const x = b.toString('hex');
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20)}`;
}
export const NAMESPACE_NAME = 'https://nofluxo.crianex.com/study/cgu-source-enrichment-20261016';
export const NAMESPACE = uuidV5(NS_URL, NAMESPACE_NAME);
export const entityIds = {
  source: (key: string, ns = NAMESPACE) => uuidV5(ns, `source:${key}`),
  sourceRevision: (key: string, ns = NAMESPACE) => uuidV5(ns, `source_revision:${key}`),
  theoryRevision: (itemId: string, round: number, ns = NAMESPACE) => uuidV5(ns, `theory_revision:${itemId}:r${round}`),
  release: (batch: number, attempt: number, ns = NAMESPACE) => uuidV5(ns, `release:enrich-${batch}:a${attempt}`),
};

/* ------------------------------------------------------------------ source mapping (plan section 4) */
export type PackSource = {title: string; publisher: string; url: string; retrieved_at: string; license: string; locator: string; text: string; key_rules?: string[]};
export type PackTopic = {index: number; node_id: string; sources: PackSource[]; gaps?: string[]};
export type SourceClass = 'law' | 'open' | 'paraphrase';
export type MappedSource = {
  n: number; key: string; id: string; revision_id: string; title: string; url: string; kind: 'law' | 'author_reference'; excerpt: string; locator: string;
  rights_notes: string; reference_date: string; license: string; class: SourceClass; fidelity: 'unverified' | 'reviewed_against_original' | null; flags: string[];
};
const asciiHost = (u: string): string => { try { return new URL(u).hostname.toLowerCase(); } catch { return ''; } };
export const isOfficialHost = (url: string): boolean => { const h = asciiHost(url); return OFFICIAL_DOMAINS.some(d => h === d || h.endsWith('.' + d)); };
export const isUsGov = (license: string): boolean => /17[\s-]*(u\.?s\.?c\.?|usc)/i.test(license) || /U\.S\. Government/i.test(license);
export const isRestrictiveLicense = (license: string): boolean => /(^|[-\s])(NC|ND)([-\s]|$)/.test(license);
export function classOf(license: string): SourceClass {
  if (license === 'public_domain_official_act') return 'law';
  if (license === 'copyrighted_paraphrased') return 'paraphrase';
  need(license.startsWith('open_license:'), 'UNKNOWN_LICENSE', license);
  return 'open';
}
export function buildRightsNotes(s: PackSource, cls: SourceClass, fidelity: 'unverified' | 'reviewed_against_original' | null): string {
  const head = `license=${s.license}; publisher=${s.publisher}; retrieved=${s.retrieved_at}; url=${s.url}.`;
  if (cls === 'law') return `${head} Official act, not protected by copyright (Lei 9.610/1998, art. 8, IV); literal excerpt, omitted passages marked [...].`;
  if (cls === 'open') {
    const name = s.license.slice('open_license:'.length);
    const gov = isUsGov(s.license) ? ' U.S. Government work (17 U.S.C. § 105), public domain in the United States.' : '';
    return `${head} Open license: ${name}; attribution: ${s.title}, ${s.publisher}, ${s.url}.${gov}${/^Par[aá]frase/i.test(s.text) ? ' Excerpt is a paraphrase.' : ''}`;
  }
  need(fidelity !== null, 'FIDELITY_REQUIRED');
  return `${head} Copyrighted source: the excerpt is an original paraphrase, not a reproduction. paraphrase_fidelity=${fidelity}`;
}
export function mapSource(s: PackSource, topicSlug: string, n: number, fidelity: Record<string, string> = {}): MappedSource {
  for (const k of ['title', 'publisher', 'url', 'retrieved_at', 'license', 'locator', 'text'] as const) need(typeof s[k] === 'string' && s[k].trim().length > 0, 'PACK_SOURCE_FIELD_MISSING', k);
  const cls = classOf(s.license), flags: string[] = [];
  need(/^https:\/\//.test(s.url), 'SOURCE_URL_NOT_HTTPS', s.url);
  need(/^\d{4}-\d{2}-\d{2}$/.test(s.retrieved_at), 'SOURCE_DATE_INVALID', s.retrieved_at);
  const excerpt = s.text.trim();
  need(excerpt.length <= LIMITS.maxExcerpt, 'SOURCE_EXCERPT_TOO_LARGE');
  if (cls === 'law') {
    need(isOfficialHost(s.url), 'LAW_SOURCE_NOT_OFFICIAL_DOMAIN', s.url);
    if (/\(\s*(revogad[oa]|vetad[oa])/i.test(excerpt)) flags.push('revoked_or_vetoed_marker');
    if (/Reda[cç][aã]o dada/i.test(excerpt)) flags.push('redacao_dada_present');
  }
  if (isRestrictiveLicense(s.license)) flags.push('restrictive_license_needs_decision');
  const cf = /constituicao\.htm|^Constitui[cç][aã]o da Rep/i.test(s.url + ' ' + s.title) && cls === 'law';
  const key = cf ? `cgu-src-20261016-cf88-${topicSlug}-${n}` : `cgu-src-20261016-${topicSlug}-${n}`;
  const fid = cls === 'paraphrase' ? (fidelity[key] === 'reviewed_against_original' ? 'reviewed_against_original' : 'unverified') : null;
  const isPara = cls === 'paraphrase' || /^Par[aá]frase/i.test(excerpt);
  const locator = isPara && !/\(par[aá]frase\)\s*$/i.test(s.locator) ? `${s.locator.trim()} (paráfrase)` : s.locator.trim();
  return {n, key, id: entityIds.source(key), revision_id: entityIds.sourceRevision(key), title: s.title.trim(), url: s.url, kind: cls === 'law' ? 'law' : 'author_reference',
    excerpt, locator, rights_notes: buildRightsNotes(s, cls, fid), reference_date: s.retrieved_at, license: s.license, class: cls, fidelity: fid, flags};
}

/* ------------------------------------------------------------------ paraphrase overlap (8 normalized words) */
export function normWords(t: string): string[] {
  return t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
}
/** First run of `n` consecutive normalized words shared by both texts, or null. */
export function overlapRun(candidate: string, original: string, n = 8): string | null {
  const o = normWords(original), c = normWords(candidate);
  if (o.length < n || c.length < n) return null;
  const grams = new Set<string>();
  for (let i = 0; i + n <= o.length; i++) grams.add(o.slice(i, i + n).join(' '));
  for (let i = 0; i + n <= c.length; i++) { const g = c.slice(i, i + n).join(' '); if (grams.has(g)) return g; }
  return null;
}

/* ------------------------------------------------------------------ rules section: citation / paraphrase rule enforcement */
export type RuleSource = {n: number; class: SourceClass; fidelity: 'unverified' | 'reviewed_against_original' | null};
export function parseRulesSection(body: string): {items: string[]; found: boolean} {
  const at = body.indexOf(RULES_HEADING);
  if (at < 0) return {items: [], found: false};
  const rest = body.slice(at + RULES_HEADING.length).split('\n');
  const items: string[] = [];
  for (const line of rest) {
    if (/^##\s/.test(line)) break;
    if (/^\s*(?:[-*]|\d+[.)])\s+/.test(line)) items.push(line.replace(/^\s*(?:[-*]|\d+[.)])\s+/, '').trim());
    else if (line.trim() && items.length) items[items.length - 1] += ' ' + line.trim();
  }
  return {items, found: true};
}
export function citedF(item: string): number[] {
  const out = new Set<number>();
  for (const m of item.matchAll(/\[(F\d[^\]]*)\]/g)) for (const f of m[1].matchAll(/\bF(\d+)\b/g)) out.add(Number(f[1]));
  return [...out].sort((a, b) => a - b);
}
export function checkRulesSection(body: string, sources: RuleSource[]): {errors: string[]; cited: number[]; items: number} {
  const errors: string[] = [], parsed = parseRulesSection(body), byN = new Map(sources.map(s => [s.n, s]));
  const cited = new Set<number>();
  if (!parsed.found) return {errors: ['RULES_SECTION_MISSING'], cited: [], items: 0};
  if (!parsed.items.length) errors.push('RULES_SECTION_EMPTY');
  parsed.items.forEach((item, i) => {
    const fs_ = citedF(item);
    if (!fs_.length) { errors.push(`RULE_${i + 1}_UNCITED`); return; }
    for (const f of fs_) { cited.add(f); if (!byN.has(f)) errors.push(`RULE_${i + 1}_CITES_UNKNOWN_F${f}`); }
    const known = fs_.map(f => byN.get(f)).filter((s): s is RuleSource => !!s);
    const unverified = known.some(s => s.class === 'paraphrase' && s.fidelity !== 'reviewed_against_original');
    if (unverified && !known.some(s => s.class === 'law' || s.class === 'open')) errors.push(`RULE_${i + 1}_UNVERIFIED_PARAPHRASE_WITHOUT_LAW_OR_OPEN_SOURCE`);
  });
  return {errors, cited: [...cited].sort((a, b) => a - b), items: parsed.items.length};
}
export function checkBodyPreserved(oldBody: string, newBody: string): string[] {
  const errors: string[] = [];
  if (oldBody.includes(RULES_HEADING)) errors.push('OLD_BODY_ALREADY_HAS_RULES_SECTION');
  if (!newBody.startsWith(oldBody)) errors.push('BODY_NOT_PRESERVED');
  else if (!newBody.slice(oldBody.length).startsWith('\n\n' + RULES_HEADING)) errors.push('RULES_SECTION_MUST_START_AFTER_OLD_BODY');
  if (newBody.length > LIMITS.maxBody) errors.push('BODY_TOO_LONG');
  if (/<\/?[a-z!][^>]*>|https?:\/\/|javascript\s*:/i.test(newBody.slice(oldBody.length))) errors.push('NEW_BODY_HAS_MARKUP_OR_LINK');
  return errors;
}

/* ------------------------------------------------------------------ provenance rewrite (plan 6.2) */
export const hashMetadata = (m: unknown): string => sha(canonical(m));
export const honestAuthorLabel = (itemId: string, authorModel: string): string => `claude-code-subagent enrichment of ${itemId} (author ${authorModel})`;
export function rebuildMetadata(a: {priorRevisionId: string; priorMetadata: Record<string, unknown>; authorModel: string; authorOutputSha256: string;
  reviewerModel: string; newSourceRevisionIds: string[]; run?: string}): Record<string, unknown> {
  const run = a.run ?? RUN, syllabus = a.priorMetadata?.syllabus_key;
  return {
    prior_revision: {revision_id: a.priorRevisionId, generation_metadata_sha256: hashMetadata(a.priorMetadata ?? {})},
    source_enrichment: {run,
      author: {validator: 'claude-code-subagent', model_self_reported: a.authorModel, author_output_sha256: a.authorOutputSha256},
      reviewer: {validator: 'claude-code-subagent', model_self_reported: a.reviewerModel, rubric_version: RUBRIC_VERSION},
      new_source_revision_ids: [...a.newSourceRevisionIds]},
    authoring_run: run, original_material: true, official_question_reproduction: false,
    ...(typeof syllabus === 'string' ? {syllabus_key: syllabus} : {}),
    development_dataset: true, claude_api_validation: 'pending',
  };
}
export function solProvenanceViolations(label: string, metadata: Record<string, unknown>): string[] {
  const out: string[] = [], {prior_revision: _p, ...active} = metadata;
  for (const k of SOL_KEYS) if (Object.prototype.hasOwnProperty.call(metadata, k)) out.push('TOP_KEY_' + k);
  if (label.startsWith('Sol ') || label.includes('gpt-6.1-sol')) out.push('AUTHOR_LABEL');
  const walk = (v: unknown): boolean => typeof v === 'string' ? v === 'gpt-6.1-sol' : Array.isArray(v) ? v.some(walk) : v && typeof v === 'object' ? Object.values(v).some(walk) : false;
  if (walk(active)) out.push('SOL_STRING');
  return out;
}

/* ------------------------------------------------------------------ batch packing (plan 5) */
export type PackUnit = {index: number; sources: number; targets: number; bytes: number};
export function estimateTopicBytes(excerptBytes: number[]): number {
  return Math.ceil(excerptBytes.reduce((a, b) => a + b, 0) * 1.15) + LIMITS.perTopicOverhead;
}
/** First-fit by topic; a topic's sources always travel together. Throws when a single topic cannot fit. */
export function packBatches(units: PackUnit[], l = {maxSources: LIMITS.maxSources, maxTargets: LIMITS.maxTargets, maxBytes: LIMITS.maxBytes, baseBytes: LIMITS.baseBytes}): PackUnit[][] {
  const batches: {units: PackUnit[]; sources: number; targets: number; bytes: number}[] = [];
  for (const u of [...units].sort((a, b) => a.index - b.index)) {
    need(u.sources <= l.maxSources && u.targets <= l.maxTargets && l.baseBytes + u.bytes <= l.maxBytes, 'TOPIC_EXCEEDS_BATCH_LIMITS', u.index);
    let b = batches.find(x => x.sources + u.sources <= l.maxSources && x.targets + u.targets <= l.maxTargets && x.bytes + u.bytes <= l.maxBytes);
    if (!b) { b = {units: [], sources: 0, targets: 0, bytes: l.baseBytes}; batches.push(b); }
    b.units.push(u); b.sources += u.sources; b.targets += u.targets; b.bytes += u.bytes;
  }
  return batches.map(b => b.units.sort((x, y) => x.index - y.index));
}

/* ------------------------------------------------------------------ manifest precheck (local mirror of stage-time errors) */
export function precheckManifest(m: unknown): {ok: true; hash: string; bytes: number} | {ok: false; code: string; issue?: string} {
  const bytes = Buffer.byteLength(JSON.stringify(m));
  try {
    const parsed = parseManifest(m);
    if (parsed.sources.length > LIMITS.maxSources) return {ok: false, code: 'BATCH_TOO_LARGE', issue: 'sources>' + LIMITS.maxSources};
    return {ok: true, hash: digest(parsed), bytes};
  } catch (e) {
    const code = e instanceof EditorialError ? e.code : 'INVALID_MANIFEST';
    const z = code === 'INVALID_MANIFEST' ? manifestSchema.safeParse(m) : null;
    const issue = z && !z.success ? `${z.error.issues[0]?.path.join('.')}: ${z.error.issues[0]?.message}` : undefined;
    return {ok: false, code, issue};
  }
}

/* ------------------------------------------------------------------ review artifacts (v3 shapes shared with agent-review.ts) */
export type Reviewer = {validator: 'claude-code-subagent'; model_requested: string; model_self_reported: string; agent_type: string; rubric_version: string; rubric_file: string; rubric_sha256: string};
export function reviewerBlock(model: string, rubricSha: string, requested = 'opus'): Reviewer {
  return {validator: 'claude-code-subagent', model_requested: requested, model_self_reported: model, agent_type: REVIEWER_AGENT_TYPE, rubric_version: RUBRIC_VERSION,
    rubric_file: `rubric/${RUBRIC_VERSION}.md`, rubric_sha256: rubricSha};
}
export function parseRawReview(rawText: string): {self_reported_model: string; packet_hash: string; manifest_hash: string; revision_outcomes: {revision_id: string; decision: string; reviewed_packet_content_hash: string; findings?: unknown}[]} {
  let raw: any;
  try { raw = JSON.parse(rawText); } catch { throw new DriverError('RAW_NOT_JSON'); }
  need(raw && typeof raw === 'object' && typeof raw.self_reported_model === 'string' && /^claude-[a-z0-9]+(-[a-z0-9.]+)*$/.test(raw.self_reported_model), 'RAW_MODEL_INVALID');
  need(typeof raw.packet_hash === 'string' && typeof raw.manifest_hash === 'string' && Array.isArray(raw.revision_outcomes), 'RAW_SHAPE_INVALID');
  for (const r of raw.revision_outcomes) need(r && typeof r.revision_id === 'string' && ['pass', 'fail'].includes(r.decision) && typeof r.reviewed_packet_content_hash === 'string', 'RAW_OUTCOME_INVALID');
  return raw;
}
export function buildRegistryEntry(a: {file: string; packet: any; batchId: string; version: number; reviewer: Reviewer; rawFile: string; rawText: string; reviewFile: string; reviewText: string; reason: string; contentHashes: Record<string, string>}): any {
  return {file: a.file, manifest_hash: a.packet.manifest_hash, packet_hash: digest(a.packet), subject_id: a.packet.subject_id, expected_release_id: a.packet.expected_release_id,
    release_id: a.packet.release_id, batch_id: a.batchId, batch_version: a.version, reviewer: a.reviewer,
    raw_output_file: a.rawFile, raw_output_sha256: sha256(a.rawText), review_file: a.reviewFile, review_sha256: sha256(a.reviewText),
    revision_outcomes: a.packet.validation_revision_ids.map((id: string) => ({revision_id: id, decision: 'pass', answer: null, reviewed_packet_content_hash: a.contentHashes[id], reason: a.reason})),
    topic_outcomes: []};
}
export function buildReviewReport(packet: any, reviewer: Reviewer, outcomes: {revision_id: string; findings?: unknown}[]): any {
  return {schema_version: 3, reviewer, packet_hash: digest(packet), manifest_hash: packet.manifest_hash, outcome: 'pass', blocking_issues_remaining: 0,
    totals: {read_and_reviewed: packet.validation_revision_ids.length}, topic_outcomes: [],
    revision_outcomes: outcomes.map(o => ({revision_id: o.revision_id, outcome: 'pass', findings: o.findings ?? []}))};
}
export function upsertRegistry(reg: any, entry: any): any {
  const base = reg && reg.schema_version === 3 ? reg : {schema_version: 3, overall: 'pass', evidence_class: 'independent_agent_review_not_API_semantic_receipt', manifests: []};
  const manifests = base.manifests.filter((m: any) => m.manifest_hash !== entry.manifest_hash);
  manifests.push(entry);
  manifests.sort((a: any, b: any) => String(a.file).localeCompare(String(b.file)));
  return {schema_version: 3, overall: 'pass', evidence_class: 'independent_agent_review_not_API_semantic_receipt', manifests};
}

/* ------------------------------------------------------------------ MCP client (allow-listed, explicit absolute env) */
export function childEnv(a: {out: string; envFile: string; model?: string}): Record<string, string> {
  const {getDefaultEnvironment} = require(root + '/backend/node_modules/@modelcontextprotocol/sdk/dist/cjs/client/stdio.js');
  for (const p of [a.out, a.envFile]) need(path.isAbsolute(p) && p.startsWith(root + path.sep), 'ENV_PATH_NOT_UNDER_THIS_WORKTREE', p);
  return {...getDefaultEnvironment(), STUDY_ENV_FILE: a.envFile, STUDY_VALIDATOR: 'local_review', STUDY_ALLOW_LOCAL_REVIEW: 'true',
    STUDY_REVIEW_APPROVAL: path.join(a.out, 'review-registry.json'), STUDY_AUTHOR_ROOT: a.out,
    ...(a.model ? {STUDY_REVIEW_PROFILE: 'claude-code-subagent', STUDY_REVIEW_MODEL: a.model} : {})};
}
export type Mcp = {call: (name: string, args: any) => Promise<any>; close: () => Promise<void>};
export async function connectMcp(a: {out: string; envFile: string; model?: string}): Promise<Mcp> {
  const {Client} = require(root + '/backend/node_modules/@modelcontextprotocol/sdk/dist/cjs/client/index.js');
  const {StdioClientTransport} = require(root + '/backend/node_modules/@modelcontextprotocol/sdk/dist/cjs/client/stdio.js');
  const t = new StdioClientTransport({command: process.execPath, args: [root + '/backend/node_modules/tsx/dist/cli.mjs', root + '/backend/src/studies-mcp.ts'], env: childEnv(a), stderr: 'pipe'});
  const c = new Client({name: 'cgu-source-enrichment-driver', version: '1.0.0'});
  await c.connect(t);
  return {
    async call(name, args) {
      need(ALLOWED_TOOLS.has(name), 'UNAUTHORIZED_TOOL', name);
      const r = await c.callTool({name, arguments: args});
      const text = r.content?.[0]?.text ?? '';
      if (r.isError) { let code = 'EDITORIAL_OPERATION_FAILED'; try { code = JSON.parse(text).error ?? code; } catch { /* keep */ } throw new DriverError(code, name); }
      return JSON.parse(text);
    },
    close: () => c.close(),
  };
}

/* ------------------------------------------------------------------ context (paths, flags, registry) */
export type Ctx = {out: string; packs: string; envFile: string; originals: string; reviewModel: string; flags: Record<string, string | boolean>; positional: string[]};
export function parseArgs(argv: string[]): {cmd: string; ctx: Ctx} {
  const flags: Record<string, string | boolean> = {}, positional: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) { const nx = argv[i + 1]; if (nx !== undefined && !nx.startsWith('--')) { flags[a.slice(2)] = nx; i++; } else flags[a.slice(2)] = true; } else positional.push(a);
  }
  const out = path.resolve(String(flags.out ?? OUT_DIR));
  return {cmd: positional[0] ?? '', ctx: {out, packs: path.resolve(String(flags.packs ?? SCRATCH_PACKS)), envFile: path.resolve(String(flags['env-file'] ?? path.join(root, '.env.study-development'))),
    originals: path.resolve(String(flags.originals ?? path.join(out, 'private-originals'))), reviewModel: String(flags['review-model'] ?? DEFAULT_REVIEW_MODEL), flags, positional: positional.slice(1)}};
}
const P = (c: Ctx, ...p: string[]): string => path.join(c.out, ...p);
function loadRegistry(c: Ctx): any { return fs.existsSync(P(c, 'registry.json')) ? readJson(P(c, 'registry.json')) : {run: RUN, batches: {}}; }
function saveRegistry(c: Ctx, r: any): void { writeJson(P(c, 'registry.json'), r); }
function batchNo(c: Ctx): number { const n = Number(c.positional[0]); need(Number.isInteger(n) && n >= 1, 'BATCH_NUMBER_REQUIRED'); return n; }
function loadPlan(c: Ctx, tolerateBlocking = false): any { need(fs.existsSync(P(c, 'plan.json')), 'PLAN_REQUIRED_RUN_plan_FIRST'); const p = readJson(P(c, 'plan.json')); need(tolerateBlocking || !p.blocking.length, 'PLAN_HAS_BLOCKING_ISSUES', p.blocking); return p; }
function requireAuthorization(c: Ctx): void {
  const f = P(c, 'AUTHORIZATION.json');
  need(fs.existsSync(f) && readJson(f).status === 'authorized' && readJson(f).authorized_by, 'AUTHORIZATION_REQUIRED');
}
function ensureHygiene(c: Ctx): void {
  fs.mkdirSync(c.out, {recursive: true});
  const g = P(c, '.gitignore');
  if (!fs.existsSync(g)) fs.writeFileSync(g, '# never versioned (plan 2026-10-16 section 9)\nprivate-originals/\nruntime/\n');
}

/* ------------------------------------------------------------------ packs */
export function loadPacks(dir: string): {topics: PackTopic[]; files: {file: string; sha256: string}[]} {
  const files: {file: string; sha256: string}[] = [], topics: PackTopic[] = [];
  const add = (f: string, v: any): void => {
    need(v && typeof v.index === 'number' && typeof v.node_id === 'string' && Array.isArray(v.sources), 'PACK_TOPIC_SHAPE_INVALID', f);
    topics.push({index: v.index, node_id: v.node_id, sources: v.sources, gaps: Array.isArray(v.gaps) ? v.gaps : []});
  };
  for (const f of ['srcpack_0.json', 'srcpack_1.json']) {
    const p = path.join(dir, f); need(fs.existsSync(p), 'PACK_MISSING', f);
    const raw = fs.readFileSync(p); files.push({file: f, sha256: sha256(raw)});
    let v: any; try { v = JSON.parse(raw.toString('utf8')); } catch { throw new DriverError('PACK_NOT_JSON', f); }
    need(Array.isArray(v), 'PACK_NOT_ARRAY', f); v.forEach((t: any) => add(f, t));
  }
  for (let i = 20; i <= 29; i++) {
    const f = `srcpack_2_${i}.json`, p = path.join(dir, f); need(fs.existsSync(p), 'PACK_MISSING', f);
    const raw = fs.readFileSync(p); files.push({file: f, sha256: sha256(raw)});
    let v: any; try { v = JSON.parse(raw.toString('utf8')); } catch { throw new DriverError('PACK_NOT_JSON', f); }
    add(f, v);
  }
  topics.sort((a, b) => a.index - b.index);
  need(topics.length === EXPECTED_TOPICS && topics.every((t, i) => t.index === i), 'PACK_TOPIC_SET_INCOMPLETE', topics.map(t => t.index));
  need(new Set(topics.map(t => t.node_id)).size === topics.length, 'PACK_DUPLICATE_NODE');
  return {topics, files};
}
function loadFidelity(c: Ctx): Record<string, string> { return fs.existsSync(P(c, 'fidelity.json')) ? readJson(P(c, 'fidelity.json')) : {}; }
function originalFile(c: Ctx, index: number, n: number): string { return path.join(c.originals, `${index}-${n}.txt`); }

/* ------------------------------------------------------------------ plan */
async function discover(m: Mcp): Promise<{subject: any; tree: any}> {
  const subjects = await m.call('studies_subjects', {});
  const subject = subjects.find((s: any) => s.slug === SUBJECT_SLUG);
  need(subject && subject.id === SUBJECT_ID, 'SUBJECT_NOT_FOUND');
  return {subject, tree: await m.call('studies_tree', {subject_id: subject.id})};
}
async function theoryFor(m: Mcp, subjectId: string, node: any): Promise<any> {
  need(node.topic_revision_id, 'NODE_WITHOUT_TOPIC', node.id);
  const inv = await m.call('studies_inventory', {subject_id: subjectId, scope: 'adopted', topic_revision_id: node.topic_revision_id, kind: 'theory', limit: 5});
  need(inv.items.length === 1, 'EXPECTED_ONE_THEORY_PER_NODE', {node: node.id, found: inv.items.length});
  const it = inv.items[0];
  need(Array.isArray(it.placements) && it.placements.some((p: any) => p.node_id === node.id && p.purpose === 'theory'), 'THEORY_PLACEMENT_MISSING', node.id);
  return it;
}
async function cmdPlan(c: Ctx): Promise<void> {
  ensureHygiene(c);
  const {topics, files} = loadPacks(c.packs);
  const fidelity = loadFidelity(c);
  const mcp = await connectMcp({out: c.out, envFile: c.envFile});
  try {
    const {subject, tree} = await discover(mcp);
    need(tree.release.id === subject.release_id, 'TREE_RELEASE_MISMATCH');
    const blocking: string[] = [], warnings: string[] = [], planTopics: any[] = [], keys = new Set<string>();
    const auth = fs.existsSync(P(c, 'AUTHORIZATION.json')) ? readJson(P(c, 'AUTHORIZATION.json')) : null;
    for (const t of topics) {
      const node = tree.nodes.find((n: any) => n.id === t.node_id);
      if (!node) { blocking.push(`T${t.index}: node ${t.node_id} not in head tree`); continue; }
      const slug = `t${t.index}-${slugify(node.title, 28)}`;
      const theory = await theoryFor(mcp, subject.id, node);
      const mapped: MappedSource[] = [];
      t.sources.forEach((s, i) => {
        try {
          const m = mapSource(s, slug, i + 1, fidelity);
          if (keys.has(m.key)) throw new DriverError('DUPLICATE_SOURCE_KEY', m.key);
          keys.add(m.key);
          const of = originalFile(c, t.index, i + 1);
          if (m.class === 'paraphrase') {
            if (fs.existsSync(of)) {
              const hit = overlapRun(m.excerpt, fs.readFileSync(of, 'utf8'));
              if (hit) blocking.push(`T${t.index} F${i + 1}: paraphrase shares 8+ words with the private original ("${hit}")`);
            } else m.flags.push('original_unavailable');
          }
          if (m.flags.includes('restrictive_license_needs_decision') && auth?.license_decisions?.[m.license] !== 'allow') blocking.push(`T${t.index} F${i + 1}: license ${m.license} needs an explicit 'allow' in AUTHORIZATION.json license_decisions`);
          if (m.flags.includes('revoked_or_vetoed_marker')) warnings.push(`T${t.index} F${i + 1}: revoked/vetoed marker in law excerpt; reviewer must confirm the provision is not used as a current rule`);
          mapped.push(m);
        } catch (e) { blocking.push(`T${t.index} F${i + 1}: ${(e as any).code ?? (e as Error).message}${(e as any).detail ? ' ' + JSON.stringify((e as any).detail) : ''}`); }
      });
      if (!mapped.some(m => m.class !== 'paraphrase')) warnings.push(`T${t.index}: no law/open source (paraphrases only; every rule would be refused at build)`);
      planTopics.push({index: t.index, node_id: node.id, node_title: node.title, slug, topic_revision_id: node.topic_revision_id, item_id: theory.item_id, current_revision_id: theory.revision_id,
        placements: theory.placements, gaps: t.gaps ?? [], sources: mapped.map(m => ({n: m.n, key: m.key, id: m.id, revision_id: m.revision_id, kind: m.kind, class: m.class, license: m.license, fidelity: m.fidelity, flags: m.flags, locator: m.locator, url: m.url, excerpt_sha256: sha256(m.excerpt), excerpt_bytes: Buffer.byteLength(m.excerpt)}))});
    }
    const units: PackUnit[] = planTopics.map(t => ({index: t.index, sources: t.sources.length, targets: 1, bytes: estimateTopicBytes(t.sources.map((s: any) => s.excerpt_bytes))}));
    let batches: PackUnit[][] = [];
    try { batches = packBatches(units); } catch (e) { blocking.push('PACKING: ' + (e as any).code + ' ' + JSON.stringify((e as any).detail)); }
    let head = subject.release_id;
    const planBatches = batches.map((b, i) => {
      const n = i + 1, row = {n, topic_indexes: b.map(u => u.index), sources: b.reduce((a, u) => a + u.sources, 0), targets: b.length, estimated_bytes: LIMITS.baseBytes + b.reduce((a, u) => a + u.bytes, 0),
        expected_release_id: head, release_id: entityIds.release(n, 1), idempotency_key: `cgu-src-enrich-20261016-${n}`};
      head = row.release_id; return row;
    });
    const plan = {run: RUN, namespace: {name: NAMESPACE_NAME, uuid: NAMESPACE}, subject_id: subject.id, base_head: subject.release_id, base_revision_no: tree.release.revision_no,
      srcpacks: files, topic_count: planTopics.length, source_count: planTopics.reduce((a, t) => a + t.sources.length, 0), batches: planBatches, expected_final_release_id: head,
      topics: planTopics, blocking, warnings};
    // Freeze packs (never overwrite a frozen copy with different bytes).
    for (const f of files) {
      const dst = P(c, 'srcpacks', f.file);
      if (fs.existsSync(dst)) need(sha256(fs.readFileSync(dst)) === f.sha256, 'FROZEN_PACK_CHANGED', f.file);
      else { fs.mkdirSync(path.dirname(dst), {recursive: true}); fs.copyFileSync(path.join(c.packs, f.file), dst); }
    }
    writeJson(P(c, 'srcpacks', 'srcpacks.sha256.json'), files);
    writeJson(P(c, 'plan.json'), plan);
    writeSkeletons(c, plan, topics);
    console.log(JSON.stringify({plan: 'written', topics: plan.topic_count, sources: plan.source_count, batches: planBatches.map(b => ({n: b.n, topics: b.topic_indexes.length, sources: b.sources, est_bytes: b.estimated_bytes})),
      base_head: plan.base_head, blocking, warnings}, null, 2));
    if (blocking.length) process.exitCode = 2;
  } finally { await mcp.close(); }
}
function writeSkeletons(c: Ctx, plan: any, topics: PackTopic[]): void {
  if (!fs.existsSync(P(c, 'AUTHORIZATION.json'))) {
    const lic = [...new Set(topics.flatMap(t => t.sources.map(s => s.license)))].sort();
    writeJson(P(c, 'AUTHORIZATION.json'), {run: RUN, status: 'pending_maintainer_authorization', authorized_by: null, authorized_at: null,
      scope: {environment: 'local only', database: '127.0.0.1:58422', subject_id: SUBJECT_ID, base_head: BASE_HEAD, paid_apis: 'Voyage incremental only (D3); no Claude API', remote_db: false},
      decisions_recorded_from_plan: {D1: 'claude-code-subagent reviewer profile in local_review', D2: 'head move allowed; learner API :58430 paused during batches and restarted', D3: 'incremental Voyage reindex approved', D4: 'new sources + one new theory revision per topic'},
      gate_step1_not_frozen_confirmed: null,
      license_decisions: Object.fromEntries(lic.filter(isRestrictiveLicense).map(l => [l, null])), licenses_seen: lic});
  }
  const rows = plan.topics.flatMap((t: any) => t.sources.map((s: any) => `| T${t.index} | F${s.n} | \`${s.key}\` | ${s.kind} | ${s.license} | ${s.fidelity ?? '-'} | ${s.flags.join(', ') || '-'} | ${s.url} |`));
  fs.writeFileSync(P(c, 'RIGHTS.md'), ['# Rights register: cgu-source-enrichment-20261016', '',
    'Generated by `scripts/studies/enrich_sources.ts plan` from the frozen source packs. Per-source `rights_notes` are stored with each source revision.', '',
    '- `law`: official acts (Lei 9.610/1998 art. 8, IV), literal excerpts from official domains only.',
    '- `author_reference` + open license: attribution kept in `rights_notes`; U.S. Government works (17 U.S.C. § 105) are noted.',
    '- `copyrighted_paraphrased`: original paraphrase; the original text is held outside Git (`private-originals/`). `paraphrase_fidelity=unverified` until a reviewer compares against the original (`fidelity.json`).',
    '- Restrictive licenses (NC/ND) need an explicit decision in `AUTHORIZATION.json` before build.', '',
    '| Topic | F | Source key | Kind | License | Fidelity | Flags | URL |', '|---|---|---|---|---|---|---|---|', ...rows, ''].join('\n'));
  fs.mkdirSync(P(c, 'rubric'), {recursive: true});
  const rf = P(c, 'rubric', `${RUBRIC_VERSION}.md`);
  if (!fs.existsSync(rf)) fs.writeFileSync(rf, RUBRIC_TEXT);
}
export const RUBRIC_TEXT = `# ${RUBRIC_VERSION}

Independent review of an enriched theory revision ("${RULES_HEADING}") against its cited source excerpts.

For each revision under review, FAIL it if any of these hold:

1. A rule is not faithful to the cited excerpt (wrong condition, exception, deadline, competence, or number).
2. A rule has no source, or cites an [F<n>] that does not support it.
3. A rule rests on a revoked, vetoed or superseded provision, or uses an outdated wording ("Redação dada por ...") as current law.
4. A paraphrase source is reproduced literally (8 or more consecutive words shared with the original).
5. A rule rests only on a paraphrase source with paraphrase_fidelity=unverified and cites no law or open-license source.
6. Any text of the previous body was removed or altered (the new body must start with the previous body byte for byte).
7. The new content leaves the topic scope or objectives of the contract, or contradicts the listed gaps (do not invent rules the gaps say are unsupported).
8. The section contains HTML, links, or text that is not original wording.

Output: raw JSON only, with self_reported_model (your model id), packet_hash and manifest_hash (copy them literally from the input),
and revision_outcomes: [{revision_id, decision: "pass"|"fail", reviewed_packet_content_hash (copy literally), findings: [...]}].
Never quote protected original text in findings.
`;

/* ------------------------------------------------------------------ build */
async function cmdBuild(c: Ctx): Promise<void> {
  const dry = c.flags['dry-run'] === true; // dry run: tolerates plan blockers, writes neither manifest nor registry
  const n = batchNo(c), plan = loadPlan(c, dry), reg = loadRegistry(c);
  need(fs.existsSync(P(c, 'rubric', `${RUBRIC_VERSION}.md`)), 'RUBRIC_MISSING_RUN_plan');
  const pb = plan.batches.find((b: any) => b.n === n); need(pb, 'UNKNOWN_BATCH');
  const attempt = Number(c.flags.attempt ?? reg.batches[n]?.attempt ?? 1);
  const releaseId = entityIds.release(n, attempt);
  const exclude: number[] = c.flags.exclude !== undefined ? String(c.flags.exclude).split(',').filter(Boolean).map(Number) : (reg.batches[n]?.excluded ?? []);
  const indexes: number[] = pb.topic_indexes.filter((i: number) => !exclude.includes(i));
  need(indexes.length > 0, 'EMPTY_BATCH');
  const fidelity = loadFidelity(c), packs = loadPacks(P(c, 'srcpacks')).topics;
  const mcp = await connectMcp({out: c.out, envFile: c.envFile});
  try {
    const m: any = await mcp.call('studies_prepare_batch', {subject_id: plan.subject_id, title: `CGU source enrichment ${n}`,
      rationale: `Primary sources and enriched theory revisions (${RUN}) batch ${n}: new sources with rights notes plus one new theory revision per topic; prior text and sources preserved.`});
    const expectedHead = n === 1 ? plan.base_head : plan.batches[n - 2].release_id;
    need(m.expected_release_id === expectedHead, 'HEAD_NOT_AT_EXPECTED_RELEASE_PUBLISH_PREVIOUS_BATCH_FIRST', {head: m.expected_release_id, expected: expectedHead});
    m.release_id = releaseId;
    m.expected_release_id = expectedHead;
    const problems: string[] = [], uncited: Record<string, string[]> = {};
    for (const idx of indexes) {
      const t = plan.topics.find((x: any) => x.index === idx), pack = packs.find(p => p.index === idx)!;
      const authorFile = path.join(String(c.flags.authors ?? P(c, 'authors')), `t${idx}.json`);
      if (!fs.existsSync(authorFile)) { problems.push(`T${idx}: authors/t${idx}.json missing`); continue; }
      const authorRaw = fs.readFileSync(authorFile, 'utf8'), author = JSON.parse(authorRaw);
      if (!(author.payload && typeof author.payload.summary === 'string' && typeof author.payload.body_markdown === 'string' && /^claude-[a-z0-9]+(-[a-z0-9.]+)*$/.test(String(author.self_reported_model)))) { problems.push(`T${idx}: author file shape invalid`); continue; }
      const round = Number.isInteger(author.round) ? author.round : 1;
      const rev: any = await mcp.call('studies_prepare_revision', {revision_id: t.current_revision_id});
      need(rev.id === t.item_id, 'ITEM_MISMATCH', idx);
      const oldBody: string = rev.payload.body_markdown;
      const mapped: MappedSource[] = pack.sources.map((s, i) => mapSource(s, t.slug, i + 1, fidelity));
      mapped.forEach((ms, i) => need(ms.key === t.sources[i].key && sha256(ms.excerpt) === t.sources[i].excerpt_sha256, 'PLAN_STALE_RERUN_plan', ms.key));
      const errs = [...checkBodyPreserved(oldBody, author.payload.body_markdown),
        ...checkRulesSection(author.payload.body_markdown, mapped.map(s => ({n: s.n, class: s.class, fidelity: s.fidelity}))).errors];
      const cited = checkRulesSection(author.payload.body_markdown, mapped.map(s => ({n: s.n, class: s.class, fidelity: s.fidelity}))).cited;
      if (errs.length) { problems.push(`T${idx}: ${errs.join(', ')}`); continue; }
      const used = mapped.filter(s => cited.includes(s.n));
      uncited[`T${idx}`] = mapped.filter(s => !cited.includes(s.n)).map(s => s.key);
      const entry = {...rev, revision_id: entityIds.theoryRevision(rev.id, round),
        payload: {...rev.payload, summary: author.payload.summary, body_markdown: author.payload.body_markdown},
        author_label: honestAuthorLabel(rev.id, author.self_reported_model),
        generation_metadata: rebuildMetadata({priorRevisionId: t.current_revision_id, priorMetadata: rev.generation_metadata ?? {}, authorModel: author.self_reported_model,
          authorOutputSha256: sha256(authorRaw), reviewerModel: c.reviewModel, newSourceRevisionIds: used.map(s => s.revision_id)}),
        sources: [...rev.sources, ...used.map(s => ({source_revision_id: s.revision_id, locator: s.locator}))],
        placements: t.placements.map((p: any) => ({node_id: p.node_id, purpose: p.purpose}))};
      const viol = solProvenanceViolations(entry.author_label, entry.generation_metadata); if (viol.length) { problems.push(`T${idx}: ${viol.join(',')}`); continue; }
      m.contents.push(entry);
      for (const s of used) m.sources.push({id: s.id, revision_id: s.revision_id, key: s.key, title: s.title, url: s.url, kind: s.kind, excerpt: s.excerpt, locator: s.locator, rights_notes: s.rights_notes, reference_date: s.reference_date});
    }
    need(!problems.length, 'BUILD_REFUSED', problems);
    const pre = precheckManifest(m);
    need(pre.ok, 'MANIFEST_PRECHECK_FAILED', pre);
    const parsed = parseManifest(m);
    const file = `manifests/batch-${pad2(n)}.json`, mh = digest(parsed);
    if (dry) { console.log(JSON.stringify({dry_run: true, manifest_hash: mh, bytes: pre.ok ? pre.bytes : 0, topics: indexes.length, sources: parsed.sources.length, contents: parsed.contents.length, release_id: releaseId, expected_release_id: expectedHead,
      uncited_sources_dropped: uncited, first_content: {revision_id: parsed.contents[0]?.revision_id, author_label: parsed.contents[0]?.author_label, placements: parsed.contents[0]?.placements, sources: parsed.contents[0]?.sources.length, generation_metadata: parsed.contents[0]?.generation_metadata}}, null, 2)); return; }
    writeJson(P(c, file), parsed);
    reg.batches[n] = {...(reg.batches[n] ?? {}), n, attempt, excluded: exclude, manifest_file: file, manifest_hash: mh, manifest_sha256: sha256(fs.readFileSync(P(c, file))), manifest_bytes: pre.ok ? pre.bytes : 0,
      subject_id: m.subject_id, expected_release_id: expectedHead, release_id: releaseId, review_model: c.reviewModel, topics: indexes, built_at: new Date().toISOString()};
    saveRegistry(c, reg);
    console.log(JSON.stringify({built: file, manifest_hash: mh, bytes: pre.ok ? pre.bytes : 0, topics: indexes.length, sources: parsed.sources.length, contents: parsed.contents.length, uncited_sources_dropped: uncited}, null, 2));
  } finally { await mcp.close(); }
}

/* ------------------------------------------------------------------ stage / preview */
const BAD_JOB = new Set(['unknown', 'inflight']);
export function summarizePreview(packet: any, extra: {batchId: string; version: number}): any {
  const modes: Record<string, number> = {};
  for (const x of packet.carried_validation) modes[x.validation_mode] = (modes[x.validation_mode] ?? 0) + 1;
  return {batch_id: extra.batchId, batch_version: extra.version, manifest_hash: packet.manifest_hash, packet_hash: digest(packet), grounding: packet.grounding,
    subject_id: packet.subject_id, expected_release_id: packet.expected_release_id, release_id: packet.release_id,
    validation_revision_ids: packet.validation_revision_ids, new_topic_revision_ids: packet.new_topic_revision_ids, carried_total: packet.carried_validation.length, carried_modes: modes,
    content: packet.content.filter((x: any) => packet.validation_revision_ids.includes(x.revision_id)).map((x: any) => ({revision_id: x.revision_id, item_id: x.item_id, kind: x.kind,
      content_hash: digest(x), sources: x.sources.map((s: any) => ({revision_id: s.revision_id, checksum: s.checksum}))}))};
}
async function previewAndAssert(mcp: Mcp, c: Ctx, n: number, b: any, plan: any): Promise<any> {
  const packet = await mcp.call('studies_preview_batch', {batch_id: b.batch_id});
  const manifest = readJson(P(c, b.manifest_file));
  need(packet.grounding === true, 'PREVIEW_GROUNDING_FAILED');
  need(digest([...packet.validation_revision_ids].sort()) === digest(manifest.contents.map((x: any) => x.revision_id).sort()), 'PREVIEW_TARGETS_MISMATCH');
  need(packet.content.filter((x: any) => packet.validation_revision_ids.includes(x.revision_id)).every((x: any) => x.kind === 'theory'), 'PREVIEW_TARGET_NOT_THEORY');
  need(packet.new_topic_revision_ids.length === 0, 'PREVIEW_NEW_TOPICS_UNEXPECTED');
  need(packet.carried_validation.every((x: any) => x.validation_mode === 'local_review'), 'PREVIEW_CARRIED_NOT_LOCAL_REVIEW');
  need(packet.manifest_hash === b.manifest_hash && packet.release_id === b.release_id && packet.expected_release_id === b.expected_release_id, 'PREVIEW_MANIFEST_MISMATCH');
  void plan;
  return packet;
}
async function cmdStage(c: Ctx): Promise<void> {
  requireAuthorization(c);
  const n = batchNo(c), plan = loadPlan(c), reg = loadRegistry(c), b = reg.batches[n];
  need(b?.manifest_file, 'BUILD_REQUIRED');
  const manifest = readJson(P(c, b.manifest_file)); need(digest(parseManifest(manifest)) === b.manifest_hash, 'MANIFEST_CHANGED_SINCE_BUILD');
  const mcp = await connectMcp({out: c.out, envFile: c.envFile});
  try {
    let batch: any = null;
    if (b.batch_id) {
      batch = await mcp.call('studies_recover_batch', {batch_id: b.batch_id});
      if (batch.status === 'published') { b.status = 'published'; saveRegistry(c, reg); console.log(JSON.stringify({already_published: true, batch_id: batch.id})); return; }
      const bad = (batch.validation_jobs ?? []).some((j: any) => BAD_JOB.has(j.status));
      if (bad) {
        need(c.flags['force-restage'] === true, 'BATCH_HAS_UNKNOWN_OR_INFLIGHT_JOB_USE_--force-restage');
        b.restage_count = (b.restage_count ?? 0) + 1; b.idempotency_key = `${plan.batches.find((x: any) => x.n === n).idempotency_key}-r${b.restage_count}`; batch = null;
      } else if (batch.manifest_hash !== b.manifest_hash) {
        batch = await mcp.call('studies_replace_batch', {batch_id: batch.id, expected_version: batch.version, manifest}); // topic retired / rebuilt
      }
    }
    if (!batch) batch = await mcp.call('studies_stage_batch', {manifest, idempotency_key: b.idempotency_key ?? plan.batches.find((x: any) => x.n === n).idempotency_key});
    need(batch.manifest_hash === b.manifest_hash, 'STORED_MANIFEST_HASH_MISMATCH');
    b.batch_id = batch.id; b.version = batch.version; b.status = batch.status; b.idempotency_key = b.idempotency_key ?? plan.batches.find((x: any) => x.n === n).idempotency_key;
    saveRegistry(c, reg);
    const packet = await previewAndAssert(mcp, c, n, b, plan);
    b.packet_hash = digest(packet); b.staged_at = new Date().toISOString(); saveRegistry(c, reg);
    writeJson(P(c, 'runtime', `preview-${pad2(n)}.full.json`), packet, 0o600);
    writeJson(P(c, 'previews', `batch-${pad2(n)}.summary.json`), summarizePreview(packet, {batchId: batch.id, version: batch.version}));
    console.log(JSON.stringify({staged: n, batch_id: batch.id, version: batch.version, packet_hash: b.packet_hash, targets: packet.validation_revision_ids.length}, null, 2));
  } finally { await mcp.close(); }
}

/* ------------------------------------------------------------------ review-input / register */
async function cmdReviewInput(c: Ctx): Promise<void> {
  const n = batchNo(c), plan = loadPlan(c), reg = loadRegistry(c), b = reg.batches[n];
  need(b?.packet_hash && fs.existsSync(P(c, 'runtime', `preview-${pad2(n)}.full.json`)), 'STAGE_REQUIRED');
  const packet = readJson(P(c, 'runtime', `preview-${pad2(n)}.full.json`));
  need(digest(packet) === b.packet_hash, 'PREVIEW_FILE_CHANGED');
  const mcp = await connectMcp({out: c.out, envFile: c.envFile});
  try {
    const rubricText = fs.readFileSync(P(c, 'rubric', `${RUBRIC_VERSION}.md`), 'utf8'), manifest = readJson(P(c, b.manifest_file));
    const revisions: any[] = [], withOriginals: any[] = [];
    for (const rid of packet.validation_revision_ids) {
      const content = packet.content.find((x: any) => x.revision_id === rid), entry = manifest.contents.find((x: any) => x.revision_id === rid);
      const topic = plan.topics.find((t: any) => t.item_id === content.item_id);
      const prev: any = await mcp.call('studies_content', {revision_id: entry.expected_library_revision_id});
      const oldBody: string = prev.content.payload.body_markdown;
      const row = {revision_id: rid, item_id: content.item_id, topic_index: topic.index, node_title: topic.node_title, reviewed_packet_content_hash: digest(content), packet_content: content,
        previous_payload: prev.content.payload, appended_text: content.payload.body_markdown.slice(oldBody.length), body_preserved: content.payload.body_markdown.startsWith(oldBody),
        sources_by_F: topic.sources.map((s: any) => ({F: s.n, key: s.key, kind: s.kind, class: s.class, license: s.license, fidelity: s.fidelity, flags: s.flags})), gaps: topic.gaps};
      revisions.push(row);
      const originals: Record<string, string> = {};
      for (const s of topic.sources) { const f = originalFile(c, topic.index, s.n); if (s.class === 'paraphrase' && fs.existsSync(f)) originals['F' + s.n] = fs.readFileSync(f, 'utf8'); }
      withOriginals.push({...row, private_originals: originals});
    }
    const input = {batch: n, batch_id: b.batch_id, batch_version: b.version, packet_hash: b.packet_hash, manifest_hash: b.manifest_hash,
      rubric: {version: RUBRIC_VERSION, file: `rubric/${RUBRIC_VERSION}.md`, sha256: sha256(fs.readFileSync(P(c, 'rubric', `${RUBRIC_VERSION}.md`)))}, rubric_text: rubricText,
      instructions: 'Echo packet_hash, manifest_hash and each reviewed_packet_content_hash literally; do not compute hashes. Return raw JSON only.',
      expected_output: {self_reported_model: '<your model id>', packet_hash: b.packet_hash, manifest_hash: b.manifest_hash,
        revision_outcomes: [{revision_id: '<uuid>', decision: 'pass|fail', reviewed_packet_content_hash: '<echo>', findings: []}]}, revisions};
    writeJson(P(c, 'review-input', `batch-${pad2(n)}.json`), input);
    writeJson(P(c, 'runtime', `review-input-${pad2(n)}.with-originals.json`), {...input, revisions: withOriginals}, 0o600);
    console.log(JSON.stringify({review_input: `review-input/batch-${pad2(n)}.json`, local_with_originals: `runtime/review-input-${pad2(n)}.with-originals.json`, revisions: revisions.length}, null, 2));
  } finally { await mcp.close(); }
}
function privateOriginalTexts(c: Ctx, plan: any, indexes: number[]): string[] {
  const out: string[] = [];
  for (const i of indexes) for (const s of plan.topics.find((t: any) => t.index === i).sources) { const f = originalFile(c, i, s.n); if (s.class === 'paraphrase' && fs.existsSync(f)) out.push(fs.readFileSync(f, 'utf8')); }
  return out;
}
async function cmdRegister(c: Ctx): Promise<void> {
  const n = batchNo(c), plan = loadPlan(c), reg = loadRegistry(c), b = reg.batches[n];
  need(b?.packet_hash, 'STAGE_REQUIRED');
  need(typeof c.flags.raw === 'string', 'RAW_FILE_REQUIRED(--raw)');
  const packet = readJson(P(c, 'runtime', `preview-${pad2(n)}.full.json`)); need(digest(packet) === b.packet_hash, 'PREVIEW_FILE_CHANGED');
  const rawText = fs.readFileSync(path.resolve(String(c.flags.raw)), 'utf8'), raw = parseRawReview(rawText);
  need(raw.self_reported_model === b.review_model, 'REVIEW_MODEL_DIFFERS_FROM_BUILD_REBUILD_WITH_--review-model', {raw: raw.self_reported_model, build: b.review_model});
  need(raw.packet_hash === b.packet_hash && raw.manifest_hash === b.manifest_hash, 'RAW_HASH_MISMATCH');
  const expected = new Map<string, string>(packet.validation_revision_ids.map((id: string) => [id, digest(packet.content.find((x: any) => x.revision_id === id))]));
  need(raw.revision_outcomes.length === expected.size && new Set(raw.revision_outcomes.map(r => r.revision_id)).size === expected.size, 'RAW_REVISION_SET_MISMATCH');
  for (const r of raw.revision_outcomes) need(expected.get(r.revision_id) === r.reviewed_packet_content_hash, 'RAW_CONTENT_HASH_MISMATCH', r.revision_id);
  const failed = raw.revision_outcomes.filter(r => r.decision !== 'pass');
  const rawN = (reg.batches[n].raw_rounds ?? 0) + 1;
  const hit = privateOriginalTexts(c, plan, b.topics).map(o => overlapRun(rawText, o)).find(Boolean);
  const keepPrivate = c.flags['keep-raw-private'] === true;
  need(!hit || keepPrivate, 'RAW_CONTAINS_PROTECTED_TEXT_REDO_REVIEW_OR_USE_--keep-raw-private', hit);
  const rawRel = `${keepPrivate ? 'runtime/review-raw' : 'review-raw'}/batch-${pad2(n)}.r${rawN}.json`;
  fs.mkdirSync(path.dirname(P(c, rawRel)), {recursive: true});
  fs.writeFileSync(P(c, rawRel), rawText); // byte-exact: the validator hashes this file
  reg.batches[n].raw_rounds = rawN; reg.batches[n].last_raw = rawRel;
  if (failed.length) { saveRegistry(c, reg); console.log(JSON.stringify({registered: false, failed: failed.map(f => ({revision_id: f.revision_id, findings: f.findings}))}, null, 2)); process.exitCode = 3; return; }
  const rubricSha = sha256(fs.readFileSync(P(c, 'rubric', `${RUBRIC_VERSION}.md`)));
  const reviewer = reviewerBlock(raw.self_reported_model, rubricSha);
  const reportRel = `review-files/batch-${pad2(n)}.json`;
  const reportText = JSON.stringify(buildReviewReport(packet, reviewer, raw.revision_outcomes), null, 2) + '\n';
  fs.mkdirSync(P(c, 'review-files'), {recursive: true}); fs.writeFileSync(P(c, reportRel), reportText);
  const entry = buildRegistryEntry({file: b.manifest_file, packet, batchId: b.batch_id, version: b.version, reviewer, rawFile: rawRel, rawText, reviewFile: reportRel, reviewText: reportText,
    reason: `Independent Claude Code subagent review against the cited source excerpts (rubric ${RUBRIC_VERSION}); not Claude API semantic validation.`, contentHashes: Object.fromEntries(expected)});
  const existing = fs.existsSync(P(c, 'review-registry.json')) ? readJson(P(c, 'review-registry.json')) : null;
  writeJson(P(c, 'review-registry.json'), upsertRegistry(existing, entry));
  reg.batches[n].registered_at = new Date().toISOString(); saveRegistry(c, reg);
  console.log(JSON.stringify({registered: true, batch: n, manifest_hash: b.manifest_hash, raw: rawRel, review_file: reportRel}, null, 2));
}

/* ------------------------------------------------------------------ publish (re-preview, in-process pre-check, validate, publish with idempotent retry) */
const sleep = (ms: number): Promise<void> => new Promise(r => setTimeout(r, ms));
export async function inProcessPrecheck(c: Ctx, packet: any, model: string): Promise<void> {
  const profile = {kind: 'claude-code-subagent', provider: 'claude-code-subagent', model};
  const v: any = new (AgentReviewValidator as any)(c.out, P(c, 'review-registry.json'), profile);
  need(v.provider === 'claude-code-subagent' && v.model === model, 'AGENT_REVIEW_PROFILE_UNAVAILABLE');
  const out = await v.validate(packet);
  need(validationResultSchema.safeParse(out.result).success, 'PRECHECK_RESULT_NOT_SCHEMA_VALID');
  need((out.result as any).decision === 'pass', 'PRECHECK_FAILED', (out.result as any).reason);
}
async function cmdPublish(c: Ctx): Promise<void> {
  requireAuthorization(c);
  const n = batchNo(c), reg = loadRegistry(c), b = reg.batches[n];
  need(b?.batch_id && b.packet_hash && b.registered_at, 'REGISTER_REQUIRED');
  if (c.flags['skip-preflight'] !== true) { const pf = await preflight(c, {quiet: true}); need(pf.blocking.length === 0, 'PREFLIGHT_BLOCKING', pf.blocking); }
  const model = b.review_model;
  const mcp = await connectMcp({out: c.out, envFile: c.envFile, model});
  try {
    const packet = await mcp.call('studies_preview_batch', {batch_id: b.batch_id});
    need(digest(packet) === b.packet_hash, 'PACKET_CHANGED_SINCE_REVIEW_REVIEW_AGAIN');
    await inProcessPrecheck(c, packet, model);
    const batch = await mcp.call('studies_recover_batch', {batch_id: b.batch_id});
    need(batch.version === b.version, 'BATCH_VERSION_CHANGED');
    let result: any = null;
    if (batch.status === 'published') result = batch.result;
    else {
      if (batch.status !== 'validated') {
        const receipt = await mcp.call('studies_validate_batch', {batch_id: b.batch_id});
        need(receipt.decision === 'pass' && receipt.mode === 'local_review' && receipt.provider === 'claude-code-subagent' && receipt.model === model, 'VALIDATION_NOT_PASS', receipt);
      }
      for (let attempt = 1; attempt <= 3 && !result; attempt++) {
        try { result = await mcp.call('studies_publish_batch', {batch_id: b.batch_id, expected_version: b.version}); } catch (e) {
          const code = (e as DriverError).code;
          if (!['EDITORIAL_OPERATION_FAILED', 'CONCURRENT_EDIT_CONFLICT'].includes(code) || attempt === 3) throw e;
          const rec = await mcp.call('studies_recover_batch', {batch_id: b.batch_id});
          if (rec.status === 'published') result = rec.result; else await sleep(3000 * attempt);
        }
      }
    }
    need(result && result.release_id === b.release_id && result.mode === 'local_review', 'PUBLISH_RESULT_MISMATCH', result);
    const inv = await mcp.call('studies_inventory', {subject_id: b.subject_id, scope: 'adopted', release_id: b.release_id, limit: 1});
    const th = await mcp.call('studies_inventory', {subject_id: b.subject_id, scope: 'adopted', release_id: b.release_id, kind: 'theory', limit: 1});
    need(inv.total === EXPECTED_ADOPTED && th.total === EXPECTED_THEORIES, 'INVENTORY_MISMATCH', {total: inv.total, theories: th.total});
    const subjects = await mcp.call('studies_subjects', {});
    need(subjects.find((s: any) => s.id === b.subject_id)?.release_id === b.release_id, 'HEAD_NOT_MOVED');
    b.status = 'published'; b.published_at = new Date().toISOString(); saveRegistry(c, reg);
    writeJson(P(c, 'published', `batch-${pad2(n)}.json`), {batch: n, batch_id: b.batch_id, release_id: result.release_id, catalog_seq: result.catalog_seq, mode: result.mode, revision_ids: result.revision_ids, adopted_total: inv.total, theories: th.total});
    console.log(JSON.stringify({published: n, release_id: result.release_id, adopted: inv.total, theories: th.total}, null, 2));
  } finally { await mcp.close(); }
}

/* ------------------------------------------------------------------ recover / snapshot */
async function cmdRecover(c: Ctx): Promise<void> {
  const n = batchNo(c), reg = loadRegistry(c), b = reg.batches[n];
  need(b?.batch_id, 'NO_BATCH_REGISTERED');
  const mcp = await connectMcp({out: c.out, envFile: c.envFile});
  try {
    const r = await mcp.call('studies_recover_batch', {batch_id: b.batch_id});
    b.status = r.status; b.version = r.version; saveRegistry(c, reg);
    const bad = (r.validation_jobs ?? []).some((j: any) => BAD_JOB.has(j.status));
    console.log(JSON.stringify({batch_id: r.id, status: r.status, version: r.version, manifest_hash_matches: r.manifest_hash === b.manifest_hash, jobs: (r.validation_jobs ?? []).map((j: any) => ({status: j.status, provider: j.provider, model: j.model})),
      next: r.status === 'published' ? 'done' : bad ? `stage ${n} --force-restage (new idempotency key, same ids)` : 'review/register/publish'}, null, 2));
  } finally { await mcp.close(); }
}
async function cmdSnapshot(c: Ctx): Promise<void> {
  const env = childEnv({out: c.out, envFile: c.envFile, model: c.reviewModel});
  const effective = Object.fromEntries(Object.entries(env).filter(([k]) => k.startsWith('STUDY_')));
  for (const k of ['STUDY_ENV_FILE', 'STUDY_REVIEW_APPROVAL', 'STUDY_AUTHOR_ROOT']) need(effective[k].startsWith(root + path.sep), 'PATH_NOT_UNDER_THIS_WORKTREE', k);
  const mcp = await connectMcp({out: c.out, envFile: c.envFile});
  try {
    const {subject, tree} = await discover(mcp);
    const inv = await mcp.call('studies_inventory', {subject_id: subject.id, scope: 'adopted', limit: 1});
    const th = await mcp.call('studies_inventory', {subject_id: subject.id, scope: 'adopted', kind: 'theory', limit: 1});
    console.log(JSON.stringify({study_env_effective_paths: effective, worktree_root: root, subject: subject.slug, head: subject.release_id, revision_no: tree.release.revision_no, nodes: tree.nodes.length, adopted: inv.total, theories: th.total,
      tools: [...ALLOWED_TOOLS]}, null, 2));
  } finally { await mcp.close(); }
}

/* ------------------------------------------------------------------ read-only SQL: preflight and verify */
async function readOnly<T>(c: Ctx, fn: (q: (sql: string, p?: any[]) => Promise<any[]>) => Promise<T>): Promise<T> {
  const env = dotenv.parse(fs.readFileSync(c.envFile));
  const pool = localPool(env.STUDY_DATABASE_URL ?? '');
  const client = await pool.connect();
  try {
    await client.query('BEGIN READ ONLY');
    const q = async (sql: string, p: any[] = []): Promise<any[]> => (await client.query(sql, p)).rows;
    const r = await fn(q);
    await client.query('ROLLBACK');
    return r;
  } finally { client.release(); await pool.end(); }
}
export const VECTOR_SQL = `WITH cur AS (SELECT revision_id FROM study.resolve_adoptions($1) UNION
  SELECT topic_revision_id FROM study.curriculum_nodes WHERE release_id=$1 AND topic_revision_id IS NOT NULL)
 SELECT count(*)::int docs, count(v.text_hash)::int ready FROM cur JOIN study.search_documents d ON d.revision_id=cur.revision_id
 LEFT JOIN study.search_vectors v ON v.text_hash=d.text_hash AND v.input_type='document' AND v.profile_id='voyage-4-512-v1'`;
async function preflight(c: Ctx, o: {quiet?: boolean} = {}): Promise<{blocking: string[]; info: any}> {
  const info = await readOnly(c, async q => {
    const head = (await q('SELECT h.release_id, r.revision_no FROM study.subject_heads h JOIN study.curriculum_releases r ON r.id=h.release_id WHERE h.subject_id=$1', [SUBJECT_ID]))[0];
    const modes = await q(`SELECT coalesce(pm.mode,'legacy_structural') mode, count(*)::int n FROM study.resolve_adoptions($1) a LEFT JOIN study.editorial_publication_modes pm ON pm.revision_id=a.revision_id GROUP BY 1`, [head.release_id]);
    const vec = (await q(VECTOR_SQL, [head.release_id]))[0];
    const sessions = await q(`SELECT pid, application_name, state, left(query,80) AS query FROM pg_stat_activity WHERE datname=current_database() AND pid<>pg_backend_pid() AND backend_type='client backend'`);
    return {head, modes, vectors: vec, sessions};
  });
  const blocking: string[] = [];
  const plan = fs.existsSync(P(c, 'plan.json')) ? readJson(P(c, 'plan.json')) : null, reg = loadRegistry(c);
  const published = Object.values<any>(reg.batches).filter(b => b.status === 'published').map(b => b.release_id);
  const expectedHeads = [plan?.base_head ?? BASE_HEAD, ...published];
  if (!expectedHeads.includes(info.head.release_id)) blocking.push(`head ${info.head.release_id} is neither the base head nor a release published by this run`);
  if (info.modes.some((m: any) => m.mode !== 'local_review')) blocking.push('adoptions with mode other than local_review: ' + JSON.stringify(info.modes));
  const ready = info.vectors.docs === EXPECTED_VECTORS && info.vectors.ready === EXPECTED_VECTORS;
  if (!ready && published.length === 0) blocking.push(`vectors ${info.vectors.ready}/${info.vectors.docs}, expected ${EXPECTED_VECTORS}/${EXPECTED_VECTORS} before the first batch`);
  for (const s of info.sessions) if (s.state !== 'idle' || /jest|test|script/i.test(s.application_name)) blocking.push(`session pid=${s.pid} app=${s.application_name || '(none)'} state=${s.state}: ${s.query}`);
  if (!o.quiet) console.log(JSON.stringify({preflight: blocking.length ? 'BLOCKED' : 'ok', blocking, ...info}, null, 2));
  return {blocking, info};
}
async function cmdVerify(c: Ctx): Promise<void> {
  const reg = loadRegistry(c), pubs = Object.values<any>(reg.batches).filter(b => b.status === 'published');
  const head = String(c.flags.head ?? [...pubs].sort((a, b) => a.n - b.n).pop()?.release_id ?? BASE_HEAD), old = String(c.flags['base-head'] ?? BASE_HEAD);
  const expectChanged = c.flags.head === undefined ? pubs.reduce((a, b) => a + (b.topics?.length ?? 0), 0) : Number(c.flags['expect-changed'] ?? 0);
  const res = await readOnly(c, async q => ({
    current_head: (await q('SELECT h.release_id, r.revision_no FROM study.subject_heads h JOIN study.curriculum_releases r ON r.id=h.release_id WHERE h.subject_id=$1', [SUBJECT_ID]))[0],
    diff: (await q(`WITH o AS (SELECT * FROM study.resolve_adoptions($1)), n AS (SELECT * FROM study.resolve_adoptions($2))
      SELECT count(*) FILTER (WHERE o.revision_id<>n.revision_id)::int changed,
        count(*) FILTER (WHERE o.revision_id<>n.revision_id AND NOT (o.placements @> n.placements AND n.placements @> o.placements))::int placement_changed,
        count(*) FILTER (WHERE o.item_id IS NULL OR n.item_id IS NULL)::int membership_changed,
        coalesce(bool_and(o.revision_id=n.revision_id OR r.generation_metadata ? 'source_enrichment'),true) only_enriched
      FROM o FULL JOIN n USING(item_id) LEFT JOIN study.content_revisions r ON r.id=n.revision_id`, [old, head]))[0],
    enriched: await q(`SELECT r.id,
      count(*) FILTER (WHERE s.source_key LIKE 'cgu-src-20261016-%')::int n_new,
      bool_and(sr.status='published' AND sr.checksum=encode(sha256(convert_to(sr.excerpt,'UTF8')),'hex')) integ,
      (SELECT bool_and(EXISTS(SELECT 1 FROM study.content_sources c2 WHERE c2.content_revision_id=r.id AND c2.source_revision_id=c1.source_revision_id AND c2.locator=c1.locator))
         FROM study.content_sources c1 WHERE c1.content_revision_id=(r.generation_metadata->'prior_revision'->>'revision_id')::uuid) prior_kept,
      position('${RULES_HEADING}' in r.payload->>'body_markdown')>0 secao,
      EXISTS(SELECT 1 FROM study.library_bindings b WHERE b.item_id=r.item_id AND b.valid_to_seq IS NULL AND b.revision_id=r.id) lib_head
      FROM study.content_revisions r JOIN study.content_sources cs ON cs.content_revision_id=r.id
      JOIN study.source_revisions sr ON sr.id=cs.source_revision_id JOIN study.sources s ON s.id=sr.source_id
      WHERE r.generation_metadata ? 'source_enrichment' GROUP BY r.id`),
    sol_marks: (await q(`SELECT count(*)::int n FROM study.content_revisions r WHERE r.generation_metadata ? 'source_enrichment'
      AND (r.author_label LIKE 'Sol %' OR r.author_label LIKE '%gpt-6.1-sol%'
        OR r.generation_metadata ?| ARRAY['agent_review','author_file_sha256','independent_review_sha256','historical_agent_review','historical_author_file_sha256','acceptance_campaign']
        OR EXISTS(SELECT 1 FROM jsonb_path_query(r.generation_metadata - 'prior_revision','lax $.**') v WHERE v = '"gpt-6.1-sol"'::jsonb))`))[0].n,
    receipts: await q(`SELECT pm.mode, er.provider, er.model, count(*)::int n FROM study.editorial_publication_modes pm
      JOIN study.editorial_receipts er ON er.id=pm.receipt_id JOIN study.content_revisions r ON r.id=pm.revision_id
      WHERE r.generation_metadata ? 'source_enrichment' GROUP BY 1,2,3`),
    kinds: await q(`SELECT r.kind, count(*)::int n FROM study.resolve_adoptions($1) a JOIN study.content_revisions r ON r.id=a.revision_id GROUP BY 1 ORDER BY 1`, [head]),
    sources: await q(`SELECT s.kind, count(*)::int n FROM study.sources s WHERE s.source_key LIKE 'cgu-src-20261016-%' GROUP BY 1`),
    vectors: (await q(VECTOR_SQL, [head]))[0],
  }));
  const checks: Record<string, boolean> = {
    head_is_target: res.current_head.release_id === head,
    diff_changed_matches: res.diff.changed === expectChanged, no_placement_change: res.diff.placement_changed === 0, no_membership_change: res.diff.membership_changed === 0, only_enriched: res.diff.only_enriched === true,
    enriched_rows_ok: res.enriched.length === expectChanged && res.enriched.every((r: any) => r.n_new >= 1 && r.integ && r.prior_kept !== false && r.secao && r.lib_head),
    no_sol_marks: res.sol_marks === 0,
    receipts_ok: res.receipts.every((r: any) => r.mode === 'local_review' && r.provider === 'claude-code-subagent' && /^claude-/.test(r.model)),
    kinds_ok: res.kinds.find((k: any) => k.kind === 'question')?.n === EXPECTED_ADOPTED - EXPECTED_THEORIES && res.kinds.find((k: any) => k.kind === 'theory')?.n === EXPECTED_THEORIES,
    ...(c.flags['require-vectors'] ? {vectors_complete: res.vectors.docs === EXPECTED_VECTORS && res.vectors.ready === EXPECTED_VECTORS} : {}),
  };
  const ok = Object.values(checks).every(Boolean);
  console.log(JSON.stringify({verify: ok ? 'pass' : 'FAIL', head, base_head: old, expected_changed: expectChanged, checks, ...res}, null, 2));
  if (!ok) process.exitCode = 1;
}

/* ------------------------------------------------------------------ learner API pause / restart helper (records first) */
const SECRETISH = /(KEY|SECRET|TOKEN|PASS|JWT|CREDENTIAL|_URL|DSN)/i;
function run(cmd: string, args: string[]): string { const r = spawnSync(cmd, args, {encoding: 'utf8'}); return r.status === 0 ? r.stdout : ''; }
export function parsePsEnv(line: string): string[] { return [...line.matchAll(/(?:^|\s)([A-Z_][A-Z0-9_]*)=/g)].map(m => m[1]); }
export function describeLearner(): any {
  const pid = Number((run('lsof', ['-nP', `-iTCP:${LEARNER_PORT}`, '-sTCP:LISTEN', '-Fp']).match(/^p(\d+)/m) ?? [])[1]);
  if (!pid) return {listening: false};
  const command = run('ps', ['-o', 'command=', '-p', String(pid)]).trim();
  const cwd = (run('lsof', ['-a', '-p', String(pid), '-d', 'cwd', '-Fn']).match(/^n(.+)$/m) ?? [])[1] ?? null;
  const envLine = run('ps', ['eww', '-p', String(pid), '-o', 'command=']);
  const keys = parsePsEnv(envLine.slice(command.length)), nonSecret: Record<string, string> = {};
  for (const k of keys) if (!SECRETISH.test(k)) { const m = envLine.match(new RegExp(`(?:^|\\s)${k}=(\\S*)`)); if (m) nonSecret[k] = m[1]; }
  return {listening: true, pid, command, cwd, env_keys: keys, env_non_secret: nonSecret};
}
async function waitPort(listening: boolean, secs: number): Promise<boolean> {
  for (let i = 0; i < secs * 2; i++) { if (Boolean(describeLearner().listening) === listening) return true; await sleep(500); }
  return false;
}
async function cmdLearner(c: Ctx): Promise<void> {
  const sub = c.positional[0], exec = c.flags.execute === true, rec = P(c, 'runtime', 'learner-api-before.json');
  if (sub === 'status') { console.log(JSON.stringify(describeLearner(), null, 2)); return; }
  if (sub === 'pause') {
    const d = describeLearner(); need(d.listening, 'LEARNER_API_NOT_LISTENING');
    if (!exec) { console.log(JSON.stringify({dry_run: true, would_record: rec, would_signal: `SIGTERM pid ${d.pid}`, learner: {...d, env_non_secret: Object.keys(d.env_non_secret)}}, null, 2)); return; }
    requireAuthorization(c);
    writeJson(rec, {recorded_at: new Date().toISOString(), ...d}, 0o600);
    process.kill(d.pid, 'SIGTERM');
    console.log(JSON.stringify({paused: true, recorded: rec, port_free: await waitPort(false, 15)}));
    return;
  }
  if (sub === 'resume') {
    need(fs.existsSync(rec), 'NO_LEARNER_RECORD'); const r = readJson(rec);
    need(!describeLearner().listening, 'LEARNER_ALREADY_LISTENING');
    if (!exec) { console.log(JSON.stringify({dry_run: true, would_run: r.command, cwd: r.cwd, env_keys: r.env_keys})); return; }
    requireAuthorization(c);
    const log = fs.openSync(P(c, 'runtime', 'learner-api-restart.log'), 'a');
    const child = spawn('/bin/sh', ['-c', r.command], {cwd: r.cwd, env: {...process.env, ...r.env_non_secret}, detached: true, stdio: ['ignore', log, log]});
    child.unref();
    const up = await waitPort(true, 40);
    console.log(JSON.stringify({resumed: up, port: LEARNER_PORT, note: 'secrets come from the application\'s own env file, as before'}));
    if (!up) process.exitCode = 1;
    return;
  }
  throw new DriverError('LEARNER_SUBCOMMAND(status|pause|resume)');
}

/* ------------------------------------------------------------------ main */
async function main(): Promise<void> {
  const {cmd, ctx} = parseArgs(process.argv.slice(2));
  const table: Record<string, (c: Ctx) => Promise<void>> = {plan: cmdPlan, build: cmdBuild, stage: cmdStage, 'review-input': cmdReviewInput, register: cmdRegister,
    publish: cmdPublish, recover: cmdRecover, snapshot: cmdSnapshot, verify: cmdVerify, preflight: async c => { await preflight(c); }, learner: cmdLearner};
  need(table[cmd], 'USAGE: plan|build|stage|review-input|register|publish|recover|snapshot|verify|preflight|learner');
  await table[cmd](ctx);
}
if (require.main === module) main().catch(e => { console.error(JSON.stringify({error: e.code ?? e.message, detail: e.detail})); process.exitCode = 1; });
