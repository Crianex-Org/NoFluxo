/** Exports the CGU Infra head of the LOCAL study database as a production content bundle (plan 2026-10-15, section 6.1).
 *
 * READ ONLY: the local database is read inside `BEGIN ... READ ONLY`; nothing is written to it and no remote service is called.
 * Output (`--out <dir>`): staging.csv, manifest.json, load.psql. Only manifest.json is meant to be versioned.
 *
 *   cd backend && npx tsx ../scripts/studies/export_content_bundle.ts --out <dir> \
 *     --review-dir ../supabase/study-content/cgu-prod-review-20261015 [--vectors <file.jsonl>] [--env-file ../.env.study-development]
 *   ... --allow-unvalidated-dry --out <dir>-UNVALIDATED-DRY     (rehearsal only, never importable into production)
 *
 * Bundle format (all docs are the "Campos no staging" of the plan table; the importer recreates what production assigns):
 *   entities in staging order, each sorted by its natural key with bytewise (COLLATE "C") comparison;
 *   manifest.entities[name] = {count, sha256 = study.hash_json(jsonb_agg(doc ORDER BY ordinal))};
 *   bundle_sha256 = study.hash_json(manifest) (jsonb text of the manifest, reproducible inside the database).
 */
import fs from 'node:fs';
import path from 'node:path';
import dotenv from '../../backend/node_modules/dotenv';
import {localPool, transaction, verifyTarget} from '../../backend/src/services/studies/database';
import {EditorialError, requireCondition, digest} from '../../backend/src/services/studies/contracts';
import {CGU_BLUEPRINT, CGU_BLUEPRINT_HASH} from '../../backend/src/services/studies/exam-blueprint';
import {CGU_SUBJECT_ID, CoverageBlueprint, CoverageRow, evaluateOfficialCoverage} from '../../backend/src/services/studies/community';
import {Json, compareCodePoints, contentReviewHash, hashJson, jsonbText, ReviewDocInput, topicContractHash} from '../../backend/src/services/studies/review-hash';
import {contentSearchDocument, searchTextHash, topicSearchDocument} from '../../backend/src/services/studies/search-document';
import {
  HUMAN_RULE_VERSION, MAX_FIX_ROUNDS, REPLACEMENT_METADATA_KEYS, FIX_METADATA_KEYS, STUDY_NAMESPACE, VALIDATOR, ENCODING_VERSION, ReviewRun, VerdictRow,
  assertMetadataWhitelist, assertRunGates, fixRevisionId, humanReviewRequired, replacementFamilyId, replacementItemId, replacementRevisionId,
  requiredSetSha256, resolveHumanApprovals, runSchema, uuidV5, verdictRowSchema,
} from '../../backend/src/services/studies/review-verdict';

/* ------------------------------------------------------------------ types */
// `pg` is resolved from backend/node_modules; scripts outside backend/ borrow its types through the database module.
type Pool = ReturnType<typeof localPool>;
type PoolClient = Parameters<Parameters<typeof transaction>[1]>[0];
type Obj = {[key: string]: Json};
export interface Placement {node_id: string; purpose: string}
export interface SnapAlignment {topic_revision_id: string; role: string; objective_keys: string[]; contract_hash: string}
export interface SnapSource {source_revision_id: string; checksum: string; locator: string}
export interface SnapRevision {
  id: string; item_id: string; kind: 'question' | 'theory'; revision_no: number; payload: Obj; family_id: string | null; created_by: string | null;
  author_label: string; generation_metadata: Obj; status: string; payload_hash: string; origin: string; source_identity: string | null;
  alignments: SnapAlignment[]; sources: SnapSource[];
}
export interface Snapshot {
  committed_seq: number;
  subject: {id: string; slug: string; title: string; kind: string; context: Obj};
  release: {id: string; title: string; source_revision_id: string | null; revision_no: number; status: string};
  nodes: {id: string; parent_id: string | null; title: string; position: number; topic_revision_id: string | null}[];
  prerequisites: {node_id: string; required_node_id: string; rationale: string}[];
  adoptions: {item_id: string; revision_id: string; rationale: string; placements: Placement[]}[];
  revisions: SnapRevision[];
  families: {id: string; label: string; rationale: string}[];
  topics: {id: string; slug: string; aliases: string[]}[];
  topic_revisions: {id: string; topic_id: string; revision_no: number; title: string; language: string; scope: string; objectives: Json; exclusions: Json; depth: string; normative_context: Json; contract_hash: string; status: string}[];
  prior_knowledge_count: number;
  taxonomy_releases: {id: string; revision_no: number; title: string}[];
  taxonomy_nodes: {release_id: string; id: string; parent_id: string | null; slug: string; title: string; position: number}[];
  classifications: {taxonomy_release_id: string; category_id: string; topic_revision_id: string; rationale: string}[];
  sources: {id: string; source_key: string; title: string; url: string | null; kind: string}[];
  source_revisions: {id: string; source_id: string; revision_no: number; checksum: string; checksum_kind: string; locator: string | null; reference_date: string | null; excerpt: string; rights_notes: string}[];
  /** item ids adopted by any non-fixture subject other than the exported one */
  shared_items: string[];
  /** `kind|revision_id` -> text_hash of local search_documents (parity check of the TS twin) */
  search_documents: Map<string, string>;
  /** text_hash -> `embedding::text` of local document vectors (profile voyage-4-512-v1) */
  vectors: Map<string, string>;
  item_max_revision_no: Map<string, number>;
  existing_ids: Set<string>;
}

/* ------------------------------------------------------------------ overlays written by the validation campaign (stage 2) */
export interface FixRound {round: number; revision_id: string; revision_no: number; payload: Obj; family_id: string | null; author_label: string; generation_metadata: Obj}
export interface FixFile {item_id: string; original_revision_id: string; run_id: string; rounds: FixRound[]}
export interface ReplacementFile {
  replaced_item_id: string; replaced_revision_id: string; attempt: number; run_id: string; kind: 'question' | 'theory';
  new_item_id: string; new_revision_id: string; new_family_id: string | null;
  payload: Obj; author_label: string; generation_metadata: Obj;
  alignments: {topic_revision_id: string; role: string; objective_keys: string[]}[]; sources: {source_revision_id: string; locator: string}[]; placements: Placement[];
}
export interface Overlays {fixes: FixFile[]; replacements: ReplacementFile[]}

/* ------------------------------------------------------------------ final set */
export interface FinalRevision extends SnapRevision {
  lineage: 'original' | 'fix' | 'replacement';
  /** payloads along the lineage, original first (key-review-v3 compares adjacent pairs) */
  chain: Obj[];
  replaced_item_id?: string;
}
export interface FinalSet {
  revisions: FinalRevision[]; adoptions: Snapshot['adoptions']; families: Snapshot['families'];
  replaced_item_ids: string[]; dropped_revision_ids: string[];
}

const sortPlacements = (p: Placement[]): Placement[] => [...p].sort((a, b) => compareCodePoints(a.node_id, b.node_id) || compareCodePoints(a.purpose, b.purpose));
const samePlacements = (a: Placement[], b: Placement[]) => jsonbText(sortPlacements(a) as unknown as Json) === jsonbText(sortPlacements(b) as unknown as Json);
const same = (a: unknown, b: unknown) => jsonbText(a as Json) === jsonbText(b as Json);

export function applyOverlays(snap: Snapshot, overlays: Overlays): FinalSet {
  const byItem = new Map(snap.revisions.map(r => [r.item_id, r]));
  const adoption = new Map(snap.adoptions.map(a => [a.item_id, a]));
  const finals = new Map<string, FinalRevision>(snap.revisions.map(r => [r.item_id, {...r, lineage: 'original' as const, chain: [r.payload]}]));
  const families = new Map(snap.families.map(f => [f.id, f]));
  const adoptions = new Map(snap.adoptions.map(a => [a.item_id, a]));
  const replaced: string[] = [], dropped: string[] = [];
  const touched = new Set<string>();

  for (const fix of overlays.fixes) {
    requireCondition(!touched.has(fix.item_id), 'OVERLAY_DUPLICATE_ITEM'); touched.add(fix.item_id);
    const original = byItem.get(fix.item_id);
    requireCondition(original && original.id === fix.original_revision_id, 'FIX_ORIGINAL_UNKNOWN');
    requireCondition(fix.rounds.length >= 1 && fix.rounds.length <= MAX_FIX_ROUNDS, 'FIX_ROUNDS_EXCEEDED');
    const maxNo = snap.item_max_revision_no.get(original!.item_id) ?? original!.revision_no;
    const chain: Obj[] = [original!.payload];
    fix.rounds.forEach((r, i) => {
      requireCondition(r.round === i + 1, 'FIX_ROUND_ORDER');
      requireCondition(r.revision_id === fixRevisionId(fix.item_id, fix.run_id, r.round), 'FIX_REVISION_ID');
      requireCondition(r.revision_no === maxNo + r.round, 'FIX_REVISION_NO');
      requireCondition(r.family_id === null || r.family_id === original!.family_id || families.has(r.family_id), 'FIX_FAMILY_UNKNOWN');
      assertMetadataWhitelist(r.generation_metadata, FIX_METADATA_KEYS);
      chain.push(r.payload);
    });
    const last = fix.rounds[fix.rounds.length - 1];
    requireCondition(last.author_label.startsWith('claude-code-subagent fix of '), 'FIX_AUTHOR_LABEL');
    requireCondition(original!.kind === 'theory' || last.family_id !== null, 'QUESTION_FAMILY_REQUIRED');
    finals.set(fix.item_id, {
      ...original!, id: last.revision_id, revision_no: last.revision_no, payload: last.payload, family_id: original!.kind === 'theory' ? null : last.family_id,
      author_label: last.author_label, generation_metadata: last.generation_metadata, payload_hash: '', created_by: null, lineage: 'fix', chain,
    });
    dropped.push(original!.id);
  }

  for (const rep of overlays.replacements) {
    requireCondition(!touched.has(rep.replaced_item_id), 'OVERLAY_DUPLICATE_ITEM'); touched.add(rep.replaced_item_id);
    const original = byItem.get(rep.replaced_item_id);
    requireCondition(original && original.id === rep.replaced_revision_id && original.kind === rep.kind, 'REPLACEMENT_ORIGINAL_UNKNOWN');
    requireCondition(Number.isInteger(rep.attempt) && rep.attempt >= 1 && rep.attempt <= 2, 'REPLACEMENT_ATTEMPT');
    requireCondition(rep.new_item_id === replacementItemId(rep.replaced_item_id, rep.run_id, rep.attempt), 'REPLACEMENT_ITEM_ID');
    requireCondition(rep.new_revision_id === replacementRevisionId(rep.new_item_id), 'REPLACEMENT_REVISION_ID');
    requireCondition(rep.kind === 'theory' ? rep.new_family_id === null : rep.new_family_id === replacementFamilyId(rep.new_item_id), 'REPLACEMENT_FAMILY_ID');
    for (const id of [rep.new_item_id, rep.new_revision_id, ...(rep.new_family_id ? [rep.new_family_id] : [])]) requireCondition(!snap.existing_ids.has(id), 'REPLACEMENT_ID_NOT_UNIQUE');
    const originalAdoption = adoption.get(rep.replaced_item_id)!;
    requireCondition(samePlacements(rep.placements, originalAdoption.placements), 'REPLACEMENT_PLACEMENTS');
    if (rep.kind === 'theory') requireCondition(rep.placements.every(p => p.purpose === 'theory'), 'REPLACEMENT_THEORY_PLACEMENT');
    assertMetadataWhitelist(rep.generation_metadata, REPLACEMENT_METADATA_KEYS);
    requireCondition(rep.generation_metadata.replaces_item_id === rep.replaced_item_id && rep.generation_metadata.replaces_revision_id === rep.replaced_revision_id
      && rep.generation_metadata.replacement_attempt === rep.attempt && rep.generation_metadata.run_id === rep.run_id && rep.generation_metadata.validator === VALIDATOR, 'REPLACEMENT_METADATA');
    requireCondition(rep.author_label === VALIDATOR, 'REPLACEMENT_AUTHOR_LABEL');

    const nodeTopics = new Set(rep.placements.map(p => snap.nodes.find(n => n.id === p.node_id)?.topic_revision_id ?? null));
    requireCondition(!nodeTopics.has(null), 'REPLACEMENT_NODE_UNKNOWN');
    const topicOf = new Map(snap.topic_revisions.map(t => [t.id, t]));
    const roles = rep.alignments.map(a => a.role);
    if (rep.kind === 'question') {
      requireCondition(roles.every(r => r === 'primary' || r === 'assesses') && roles.filter(r => r === 'primary').length === 1 && roles.includes('assesses'), 'REPLACEMENT_ALIGNMENT_ROLES');
    } else {
      requireCondition(roles.length >= 1 && roles.every(r => r === 'teaches'), 'REPLACEMENT_ALIGNMENT_ROLES');
      const taught = original!.alignments.filter(a => a.role === 'teaches').map(a => a.topic_revision_id);
      requireCondition(taught.every(t => rep.alignments.some(a => a.topic_revision_id === t)), 'REPLACEMENT_THEORY_COVERAGE');
    }
    const aligned: SnapAlignment[] = rep.alignments.map(a => {
      const topic = topicOf.get(a.topic_revision_id);
      requireCondition(topic && nodeTopics.has(a.topic_revision_id), 'REPLACEMENT_TOPIC');
      const keys = new Set((topic!.objectives as {key: string}[]).map(o => o.key));
      requireCondition(a.objective_keys.every(k => keys.has(k)), 'REPLACEMENT_OBJECTIVES');
      return {...a, contract_hash: topic!.contract_hash};
    });
    const nodeIds = new Set(rep.placements.map(p => p.node_id));
    const allowedSources = new Set(snap.revisions.filter(r => adoption.get(r.item_id)!.placements.some(p => nodeIds.has(p.node_id))).flatMap(r => r.sources.map(s => s.source_revision_id)));
    const srcRevisions = new Map(snap.source_revisions.map(s => [s.id, s]));
    const sources: SnapSource[] = rep.sources.map(s => {
      requireCondition(allowedSources.has(s.source_revision_id) && srcRevisions.has(s.source_revision_id), 'REPLACEMENT_SOURCE_SCOPE');
      return {source_revision_id: s.source_revision_id, locator: s.locator, checksum: srcRevisions.get(s.source_revision_id)!.checksum};
    });
    requireCondition(sources.length >= 1, 'CONTENT_SOURCE_REQUIRED');
    finals.delete(rep.replaced_item_id);
    finals.set(rep.new_item_id, {
      id: rep.new_revision_id, item_id: rep.new_item_id, kind: rep.kind, revision_no: 1, payload: rep.payload, family_id: rep.new_family_id, created_by: null,
      author_label: rep.author_label, generation_metadata: rep.generation_metadata, status: 'published', payload_hash: '', origin: 'ai_generated', source_identity: null,
      alignments: aligned, sources, lineage: 'replacement', chain: [rep.payload], replaced_item_id: rep.replaced_item_id,
    });
    adoptions.delete(rep.replaced_item_id);
    adoptions.set(rep.new_item_id, {item_id: rep.new_item_id, revision_id: rep.new_revision_id, rationale: originalAdoption.rationale, placements: sortPlacements(originalAdoption.placements)});
    if (rep.kind === 'question') {
      const base = families.get(original!.family_id!);
      families.set(rep.new_family_id!, {
        id: rep.new_family_id!, label: 'Substituto: ' + (base?.label ?? ''),
        rationale: `Item novo (${VALIDATOR}) que substitui ${rep.replaced_item_id}, tentativa ${rep.attempt}`,
      });
    }
    replaced.push(rep.replaced_item_id); dropped.push(original!.id);
  }

  // Fixed revisions replace the adopted revision of the same item.
  for (const f of finals.values()) if (f.lineage === 'fix') adoptions.set(f.item_id, {...adoptions.get(f.item_id)!, revision_id: f.id});
  const revisions = [...finals.values()];
  for (const r of revisions) {
    requireCondition(r.kind === 'question' ? r.family_id !== null : r.family_id === null, r.kind === 'question' ? 'QUESTION_FAMILY_REQUIRED' : 'THEORY_FAMILY_FORBIDDEN');
  }
  const used = new Set(revisions.map(r => r.family_id).filter((f): f is string => f !== null));
  for (const f of used) requireCondition(families.has(f), 'FAMILY_UNKNOWN');
  // Families are derived only from the final revisions; a family without any final question never ships.
  const finalFamilies = [...used].map(id => families.get(id)!);
  return {revisions, adoptions: [...adoptions.values()], families: finalFamilies, replaced_item_ids: replaced, dropped_revision_ids: dropped};
}

/* ------------------------------------------------------------------ review hash of a final revision */
export function reviewInput(r: FinalRevision): ReviewDocInput {
  return {
    payload: r.payload, kind: r.kind, family_id: r.family_id, origin: r.origin, source_identity: r.source_identity, author_label: r.author_label,
    generation_metadata: r.generation_metadata,
    alignments: r.alignments.map(a => ({topic_revision_id: a.topic_revision_id, contract_hash: a.contract_hash, role: a.role, objective_keys: a.objective_keys})),
    sources: r.sources.map(s => ({source_revision_id: s.source_revision_id, checksum: s.checksum, locator: s.locator})),
  };
}

/* ------------------------------------------------------------------ coverage over staged rows */
export function coverageRowsFromFinal(final: FinalSet, blueprint: CoverageBlueprint): CoverageRow[] {
  const byItem = new Map(final.revisions.map(r => [r.item_id, r]));
  const perNode = new Map<string, {q: Set<string>; t: Set<string>; ce: Set<string>}>();
  for (const a of final.adoptions) {
    const r = byItem.get(a.item_id)!;
    for (const p of a.placements) {
      const bucket = perNode.get(p.node_id) ?? {q: new Set(), t: new Set(), ce: new Set()};
      if (r.kind === 'question') { bucket.q.add(r.item_id); if (r.payload.format === 'CE' && r.family_id) bucket.ce.add(r.family_id); } else bucket.t.add(r.item_id);
      perNode.set(p.node_id, bucket);
    }
  }
  return blueprint.groups.flatMap(g => g.node_ids).map(node_id => {
    const b = perNode.get(node_id);
    return {node_id, questions: b?.q.size ?? 0, theories: b?.t.size ?? 0, ce_families: b?.ce.size ?? 0};
  });
}

/* ------------------------------------------------------------------ secrets */
const SECRET_PATTERNS: [string, RegExp][] = [
  ['private_key', /-----BEGIN [A-Z ]*PRIVATE KEY-----/], ['jwt', /\beyJ[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{10,}/],
  ['api_key', /\b(?:sk|pa|rk)-[A-Za-z0-9_-]{24,}/], ['aws_key', /\bAKIA[0-9A-Z]{16}\b/], ['google_key', /\bAIza[0-9A-Za-z_-]{30,}/],
  ['connection_string', /postgres(?:ql)?:\/\/[^\s:@/]+:[^\s@/]+@/],
];
export function findSecrets(text: string, known: string[] = []): string[] {
  const hits: string[] = [];
  for (const [name, re] of SECRET_PATTERNS) if (re.test(text)) hits.push(name);
  for (const value of known) if (value.length >= 16 && text.includes(value)) hits.push('known_secret_value');
  return hits;
}
export function knownSecretValues(root: string): string[] {
  const values: string[] = [];
  for (const name of fs.readdirSync(root)) {
    if (!name.startsWith('.env') || name.endsWith('.example')) continue;
    const file = path.join(root, name);
    if (!fs.statSync(file).isFile()) continue;
    for (const [k, v] of Object.entries(dotenv.parse(fs.readFileSync(file)))) if (/KEY|SECRET|TOKEN|PASSWORD|URL/i.test(k) && String(v).length >= 16) values.push(String(v));
  }
  return [...new Set(values)];
}

/* ------------------------------------------------------------------ staging */
export const ENTITIES = [
  'source', 'source_revision', 'topic', 'topic_revision', 'taxonomy_release', 'taxonomy_node', 'classification', 'family', 'content_item', 'content_revision',
  'alignment', 'content_source', 'subject', 'curriculum_release', 'curriculum_node', 'prerequisite', 'adoption', 'review_run', 'verdict', 'vector',
] as const;
export type EntityName = typeof ENTITIES[number];
export interface StagedEntity {name: EntityName; docs: Obj[]}

/** Twin of `study._bundle_spec()` (migration 0021): `fields` are transported and projected, `extra` fields are checked then discarded. */
export const BUNDLE_SPEC: Record<EntityName, {fields: string[]; extra: string[]; key: string[]}> = {
  source: {fields: ['id', 'source_key', 'title', 'url', 'kind'], extra: [], key: ['id']},
  source_revision: {fields: ['id', 'source_id', 'revision_no', 'checksum', 'checksum_kind', 'locator', 'reference_date', 'excerpt', 'rights_notes'], extra: [], key: ['id']},
  topic: {fields: ['id', 'slug', 'aliases'], extra: [], key: ['id']},
  topic_revision: {fields: ['id', 'topic_id', 'revision_no', 'title', 'language', 'scope', 'objectives', 'exclusions', 'depth', 'normative_context'], extra: ['contract_hash'], key: ['id']},
  taxonomy_release: {fields: ['id', 'revision_no', 'title'], extra: [], key: ['id']},
  taxonomy_node: {fields: ['release_id', 'id', 'parent_id', 'slug', 'title', 'position'], extra: [], key: ['release_id', 'id']},
  classification: {fields: ['taxonomy_release_id', 'category_id', 'topic_revision_id', 'rationale'], extra: [], key: ['taxonomy_release_id', 'category_id', 'topic_revision_id']},
  family: {fields: ['id', 'label', 'rationale'], extra: [], key: ['id']},
  content_item: {fields: ['id', 'kind', 'origin', 'source_identity'], extra: [], key: ['id']},
  content_revision: {fields: ['id', 'item_id', 'kind', 'revision_no', 'payload', 'family_id', 'author_label', 'generation_metadata'], extra: ['payload_hash'], key: ['id']},
  alignment: {fields: ['content_revision_id', 'topic_revision_id', 'role', 'objective_keys'], extra: [], key: ['content_revision_id', 'topic_revision_id', 'role']},
  content_source: {fields: ['content_revision_id', 'source_revision_id', 'locator'], extra: [], key: ['content_revision_id', 'source_revision_id', 'locator']},
  subject: {fields: ['id', 'slug', 'title', 'kind', 'context'], extra: [], key: ['id']},
  curriculum_release: {fields: ['id', 'title', 'source_revision_id'], extra: ['revision_no'], key: ['id']},
  curriculum_node: {fields: ['id', 'parent_id', 'title', 'position', 'topic_revision_id'], extra: ['release_id'], key: ['id']},
  prerequisite: {fields: ['node_id', 'required_node_id', 'rationale'], extra: ['release_id'], key: ['node_id', 'required_node_id']},
  adoption: {fields: ['item_id', 'revision_id', 'rationale', 'placements'], extra: [], key: ['item_id']},
  review_run: {fields: ['id', 'validator', 'model_requested', 'model_resolved', 'rubric_version', 'rubric_sha256', 'encoding_version', 'journals_sha256', 'canaries_commit_sha256', 'packets_sha256', 'uuid_namespace', 'agents_used', 'agents_cap', 'agents_override_ref', 'max_fix_rounds_per_item', 'max_replacement_attempts_per_item', 'fixed_items', 'replacements', 'unresolved_items', 'canary_recall', 'canary_strata_ok', 'audit_pairs', 'audit_key_disagreements', 'audit_allowance', 'audit_override_ref', 'human_rule_version', 'human_required_set_sha256', 'human_queue_stop', 'human_key_review_required', 'human_key_review_approved', 'human_sample_size', 'human_key_errors', 'human_blocking', 'coverage_gate_passed', 'summary'], extra: [], key: ['id']},
  verdict: {fields: ['content_revision_id', 'review_hash', 'decision', 'lineage', 'human_key_review', 'stage1', 'checks', 'findings'], extra: [], key: ['content_revision_id']},
  vector: {fields: ['text_hash', 'embedding_text'], extra: [], key: ['text_hash']},
};

/** Twin of `study.bundle_projection(entity, row)`: exactly the transported fields (missing = null); subject drops context.bundle_sha256; adoption placements are deduplicated and ordered. */
export function projectDoc(name: EntityName, doc: Obj): Obj {
  const out: Obj = {};
  for (const f of BUNDLE_SPEC[name].fields) out[f] = (doc[f] === undefined ? null : doc[f]) as Json;
  if (name === 'subject' && out.context !== null && typeof out.context === 'object' && !Array.isArray(out.context)) {
    const {bundle_sha256: _dropped, ...rest} = out.context as Obj; out.context = rest;
  }
  if (name === 'adoption' && Array.isArray(out.placements)) {
    const unique = new Map<string, Placement>();
    for (const e of out.placements as unknown as Placement[]) unique.set(e.node_id + '\u0000' + e.purpose, {node_id: e.node_id, purpose: e.purpose});
    out.placements = sortPlacements([...unique.values()]) as unknown as Json;
  }
  return out;
}
/** Twin of `study._bundle_key(entity, projection)`; entities are digested ordered by it with bytewise comparison. */
export function bundleKey(name: EntityName, projected: Obj): string {
  return BUNDLE_SPEC[name].key.map(k => { const v = projected[k]; return v === null || v === undefined ? '' : typeof v === 'string' ? v : jsonbText(v); }).join('|');
}
export const sortByBundleKey = (name: EntityName, projected: Obj[]): Obj[] => [...projected].sort((a, b) => compareCodePoints(bundleKey(name, a), bundleKey(name, b)));
/** Parents before children (the importer inserts trees in staging order); ties by bundle key. */
export function topologicalOrder(name: 'taxonomy_node' | 'curriculum_node', docs: Obj[]): Obj[] {
  const byId = new Map(docs.map(d => [String(d.id), d]));
  const depth = (d: Obj): number => { let n = 0; for (let cur: Obj | undefined = d; cur && cur.parent_id; cur = byId.get(String(cur.parent_id))) { n++; if (n > docs.length) throw new EditorialError('TREE_CYCLE'); } return n; };
  return sortByBundleKey(name, docs).map(d => [depth(d), d] as const).sort((a, b) => a[0] - b[0]).map(x => x[1]);
}

export interface Blueprint extends CoverageBlueprint {[key: string]: unknown}
export interface ValidationInput {
  run: ReviewRun; verdicts: VerdictRow[]; approvals: unknown[]; unvalidatedDry: boolean;
}
export interface BuildOptions {
  blueprint: Blueprint; blueprintTsSha256: string; subjectId: string;
  overrides: {slug: string; title: string; release_title: string; display_title: string};
  validation: ValidationInput | null; unvalidatedDry: boolean; bundleKind?: string; vectors: Map<string, string>; knownSecrets: string[];
  overlays: Overlays;
}
export interface BuiltBundle {
  manifest: Obj; entities: StagedEntity[]; bundleSha256: string; requiredHuman: Map<string, {review_hash: string; payload_hash: string}>;
  coverage: ReturnType<typeof evaluateOfficialCoverage>;
}

/** Hash of the document the TS twin of refresh_search_documents() would index for the revision. */
function documentFor(kind: 'topic' | 'question' | 'theory', row: any): string {
  return kind === 'topic' ? topicSearchDocument(row) : contentSearchDocument(row.payload);
}

export function buildBundle(snap: Snapshot, opts: BuildOptions): BuiltBundle {
  requireCondition(snap.subject.id === opts.subjectId, 'SUBJECT_MISMATCH');
  requireCondition(!snap.subject.context.test_fixture, 'FIXTURE_SUBJECT_REFUSED');
  requireCondition(snap.release.status === 'published' && snap.nodes.length > 0, 'HEAD_REQUIRED');
  requireCondition(snap.shared_items.length === 0, 'SHARED_ITEM_REFUSED');
  requireCondition(snap.prior_knowledge_count === 0, 'PRIOR_KNOWLEDGE_UNSUPPORTED');
  for (const r of snap.revisions) {
    requireCondition(r.status === 'published', 'REVISION_NOT_PUBLISHED');
    requireCondition(r.created_by === null, 'CREATED_BY_PRESENT');
    requireCondition(hashJson(r.payload) === r.payload_hash, 'PAYLOAD_HASH_PARITY');
  }

  const final = applyOverlays(snap, opts.overlays);
  const run0 = opts.validation;
  requireCondition(run0, 'VALIDATION_REQUIRED');
  if (opts.unvalidatedDry) {
    requireCondition(run0!.unvalidatedDry && opts.overlays.fixes.length === 0 && opts.overlays.replacements.length === 0, 'DRY_MODE_WITHOUT_OVERLAYS_ONLY');
  } else requireCondition(!run0!.unvalidatedDry, 'DRY_VALIDATION_REFUSED');

  // coverage gate over the final rows
  const coverage = evaluateOfficialCoverage(coverageRowsFromFinal(final, opts.blueprint), true, opts.blueprint);
  requireCondition(coverage.available, 'COVERAGE_GATE_FAILED');

  // hashes and per-revision verdict gates
  const reviewHashes = new Map(final.revisions.map(r => [r.id, contentReviewHash(reviewInput(r))]));
  const payloadHashes = new Map(final.revisions.map(r => [r.id, hashJson(r.payload)]));
  const verdictByRevision = new Map(run0!.verdicts.map(v => [v.content_revision_id, v]));
  requireCondition(verdictByRevision.size === run0!.verdicts.length, 'VERDICT_DUPLICATE');
  const requiredHuman = new Map<string, {review_hash: string; payload_hash: string}>();
  for (const r of final.revisions) {
    const v = verdictByRevision.get(r.id);
    requireCondition(v, 'VERDICT_MISSING');
    requireCondition(v!.review_hash === reviewHashes.get(r.id), 'VERDICT_HASH_MISMATCH');
    requireCondition(v!.lineage === r.lineage, 'VERDICT_LINEAGE_MISMATCH');
    const need = humanReviewRequired({payloads: r.chain as never, replacement: r.lineage === 'replacement', kind: r.kind});
    if (!opts.unvalidatedDry) requireCondition(need.required === (v!.human_key_review === 'approved'), 'VERDICT_HUMAN_FLAG_MISMATCH');
    if (need.required) requiredHuman.set(r.id, {review_hash: reviewHashes.get(r.id)!, payload_hash: payloadHashes.get(r.id)!});
  }
  requireCondition(run0!.verdicts.length === final.revisions.length, 'VERDICT_EXTRA');
  if (!opts.unvalidatedDry) {
    resolveHumanApprovals(run0!.approvals, requiredHuman);
    const run = assertRunGates(run0!.run);
    requireCondition(run.uuid_namespace === STUDY_NAMESPACE, 'RUN_NAMESPACE');
    requireCondition(run.fixed_items === opts.overlays.fixes.length && run.replacements === opts.overlays.replacements.length, 'RUN_COUNTS');
    requireCondition(run.human_key_review_required === requiredHuman.size && run.human_required_set_sha256 === requiredSetSha256([...requiredHuman.keys()]), 'RUN_HUMAN_SET');
    requireCondition(opts.overlays.fixes.every(f => f.run_id === run.id) && opts.overlays.replacements.every(f => f.run_id === run.id), 'RUN_ID_MISMATCH');
  }

  /* --- documents */
  const adoptedRevisionIds = new Set(final.revisions.map(r => r.id));
  const topicsUsed = new Set<string>(), sourceRevisionsUsed = new Set<string>();
  for (const n of snap.nodes) if (n.topic_revision_id) topicsUsed.add(n.topic_revision_id);
  for (const r of final.revisions) { r.alignments.forEach(a => topicsUsed.add(a.topic_revision_id)); r.sources.forEach(s => sourceRevisionsUsed.add(s.source_revision_id)); }
  if (snap.release.source_revision_id) sourceRevisionsUsed.add(snap.release.source_revision_id);
  const topicRevisions = snap.topic_revisions.filter(t => topicsUsed.has(t.id));
  for (const t of topicRevisions) requireCondition(topicContractHash(t) === t.contract_hash, 'CONTRACT_HASH_PARITY');
  requireCondition(topicRevisions.length === topicsUsed.size && topicRevisions.every(t => t.status === 'published'), 'TOPIC_CLOSURE');
  const topicIds = new Set(topicRevisions.map(t => t.topic_id));
  const sourceRevisions = snap.source_revisions.filter(s => sourceRevisionsUsed.has(s.id));
  requireCondition(sourceRevisions.length === sourceRevisionsUsed.size, 'SOURCE_CLOSURE');
  const sourceIds = new Set(sourceRevisions.map(s => s.source_id));
  const classifications = snap.classifications.filter(c => topicsUsed.has(c.topic_revision_id));
  const taxonomyIds = new Set(classifications.map(c => c.taxonomy_release_id));

  const docs: Record<EntityName, Obj[]> = {
    source: snap.sources.filter(s => sourceIds.has(s.id)).map(s => ({id: s.id, source_key: s.source_key, title: s.title, url: s.url, kind: s.kind})),
    source_revision: sourceRevisions.map(s => ({id: s.id, source_id: s.source_id, revision_no: s.revision_no, checksum: s.checksum, checksum_kind: s.checksum_kind, locator: s.locator, reference_date: s.reference_date, excerpt: s.excerpt, rights_notes: s.rights_notes})),
    topic: snap.topics.filter(t => topicIds.has(t.id)).map(t => ({id: t.id, slug: t.slug, aliases: t.aliases})),
    topic_revision: topicRevisions.map(t => ({id: t.id, topic_id: t.topic_id, revision_no: t.revision_no, title: t.title, language: t.language, scope: t.scope, objectives: t.objectives, exclusions: t.exclusions, depth: t.depth, normative_context: t.normative_context, contract_hash: t.contract_hash})),
    taxonomy_release: snap.taxonomy_releases.filter(t => taxonomyIds.has(t.id)).map(t => ({id: t.id, revision_no: t.revision_no, title: t.title})),
    taxonomy_node: snap.taxonomy_nodes.filter(n => taxonomyIds.has(n.release_id)).map(n => ({release_id: n.release_id, id: n.id, parent_id: n.parent_id, slug: n.slug, title: n.title, position: n.position})),
    classification: classifications.map(c => ({taxonomy_release_id: c.taxonomy_release_id, category_id: c.category_id, topic_revision_id: c.topic_revision_id, rationale: c.rationale})),
    family: final.families.map(f => ({id: f.id, label: f.label, rationale: f.rationale})),
    content_item: final.revisions.map(r => ({id: r.item_id, kind: r.kind, origin: r.origin, source_identity: r.source_identity})),
    content_revision: final.revisions.map(r => ({id: r.id, item_id: r.item_id, kind: r.kind, revision_no: r.revision_no, payload: r.payload, family_id: r.family_id, author_label: r.author_label, generation_metadata: r.generation_metadata, payload_hash: payloadHashes.get(r.id)!})),
    alignment: final.revisions.flatMap(r => r.alignments.map(a => ({content_revision_id: r.id, topic_revision_id: a.topic_revision_id, role: a.role, objective_keys: a.objective_keys}))),
    content_source: final.revisions.flatMap(r => r.sources.map(s => ({content_revision_id: r.id, source_revision_id: s.source_revision_id, locator: s.locator}))),
    subject: [{id: snap.subject.id, slug: opts.overrides.slug, title: opts.overrides.title, kind: snap.subject.kind, context: {} as Obj}],
    curriculum_release: [{id: snap.release.id, title: opts.overrides.release_title, source_revision_id: snap.release.source_revision_id, revision_no: 1}],
    curriculum_node: snap.nodes.map(n => ({id: n.id, parent_id: n.parent_id, title: n.title, position: n.position, topic_revision_id: n.topic_revision_id, release_id: snap.release.id})),
    prerequisite: snap.prerequisites.map(p => ({node_id: p.node_id, required_node_id: p.required_node_id, rationale: p.rationale, release_id: snap.release.id})),
    adoption: final.adoptions.map(a => ({item_id: a.item_id, revision_id: a.revision_id, rationale: a.rationale, placements: sortPlacements(a.placements) as unknown as Json})),
    review_run: [], verdict: [], vector: [],
  };
  for (const a of final.adoptions) requireCondition(adoptedRevisionIds.has(a.revision_id), 'ADOPTION_REVISION_MISSING');
  requireCondition(final.adoptions.length === final.revisions.length, 'ADOPTION_COUNT');

  /* --- search vectors for every current document (adopted revisions + node topics) */
  const vectors = new Map<string, string>();
  const needed = new Map<string, string>();
  for (const t of topicRevisions) if (snap.nodes.some(n => n.topic_revision_id === t.id)) {
    const hash = searchTextHash(documentFor('topic', t));
    const local = snap.search_documents.get('topic|' + t.id);
    requireCondition(local === undefined || local === hash, 'SEARCH_DOCUMENT_PARITY');
    needed.set(hash, 'topic');
  }
  for (const r of final.revisions) {
    const hash = searchTextHash(documentFor(r.kind, r));
    const local = snap.search_documents.get(r.kind + '|' + r.id);
    requireCondition(r.lineage !== 'original' || local === undefined || local === hash, 'SEARCH_DOCUMENT_PARITY');
    needed.set(hash, r.kind);
  }
  for (const hash of needed.keys()) {
    const v = opts.vectors.get(hash) ?? snap.vectors.get(hash);
    requireCondition(v, 'VECTOR_MISSING');
    vectors.set(hash, v!);
  }
  docs.vector = [...vectors].map(([text_hash, embedding_text]) => ({text_hash, embedding_text}));

  /* --- run and verdicts */
  const runDoc = run0!.run as unknown as Obj;
  docs.review_run = [runDoc];
  docs.verdict = run0!.verdicts.map(v => ({...v}) as unknown as Obj);

  /* --- subject context (full replacement) */
  const validationStatus = opts.unvalidatedDry ? 'UNVALIDATED_DRY_REHEARSAL' : 'agent_semantic';
  const context: Obj = {
    display_title: opts.overrides.display_title, provenance: 'content_bundle', source_subject_slug: snap.subject.slug,
    agent_validation: {validator: VALIDATOR, run_id: String(runDoc.id), rubric_version: String(runDoc.rubric_version), status: validationStatus},
    claude_api_validation: 'not_run',
    provenance_notice: opts.unvalidatedDry
      ? 'REHEARSAL BUNDLE: content NOT validated by the review campaign; never import into production.'
      : 'Conteúdo gerado por IA e validado por subagentes Claude Code (agent_semantic); não é validação pela Claude API nem prova oficial. generation_metadata original preservado.',
  };
  docs.subject[0].context = context;

  /* --- secrets */
  for (const name of ENTITIES) {
    if (name === 'vector') continue;
    const hits = findSecrets(JSON.stringify(docs[name]), opts.knownSecrets);
    requireCondition(hits.length === 0, 'SECRET_DETECTED:' + name + ':' + hits[0]);
  }

  /* --- staging order, per-entity digests (over projected documents ordered by bundle key) and manifest */
  const entities: StagedEntity[] = ENTITIES.map(name => ({
    name, docs: name === 'taxonomy_node' || name === 'curriculum_node' ? topologicalOrder(name, docs[name]) : sortByBundleKey(name, docs[name]),
  }));
  const expected: Obj = {};
  for (const e of entities) {
    const projected = sortByBundleKey(e.name, e.docs.map(d => projectDoc(e.name, d)));
    expected[e.name] = {count: projected.length, sha256: hashJson(projected as unknown as Json)};
  }
  const questions = final.revisions.filter(r => r.kind === 'question').length;
  const manifest: Obj = {
    format: 'nofluxo-study-content-bundle-v1', projection_version: 'bundle-projection-v1',
    bundle_kind: opts.bundleKind ?? (opts.unvalidatedDry ? 'UNVALIDATED_DRY_NOT_FOR_PRODUCTION' : 'production'), unvalidated_dry: opts.unvalidatedDry,
    uuid_namespace: STUDY_NAMESPACE, search_profile: 'voyage-4-512-v1',
    source: {committed_seq: snap.committed_seq, subject_id: snap.subject.id, subject_slug: snap.subject.slug, head_release_id: snap.release.id, head_revision_no: snap.release.revision_no},
    subject_id: snap.subject.id, release_id: snap.release.id,
    prod_overrides: {slug: opts.overrides.slug, title: opts.overrides.title, release_title: opts.overrides.release_title, release_revision_no: 1, context},
    blueprint: opts.blueprint as unknown as Json, blueprint_hash: hashJson(opts.blueprint as unknown as Json), ts_sha256: opts.blueprintTsSha256,
    coverage: {available: coverage.available, topic_count: coverage.topic_count, missing_topics: coverage.missing_topics, groups: coverage.groups as unknown as Json},
    counts: {
      questions, theories: final.revisions.length - questions, families: final.families.length, nodes: snap.nodes.length, adoptions: final.adoptions.length,
      vectors: docs.vector.length, verdicts: docs.verdict.length, fixed_items: opts.overlays.fixes.length, replacements: opts.overlays.replacements.length,
      human_key_review_required: requiredHuman.size,
    },
    review_run_id: String(runDoc.id), human_review: {rule_version: HUMAN_RULE_VERSION, required: requiredHuman.size, required_set_sha256: requiredSetSha256([...requiredHuman.keys()])},
    expected,
  };
  return {manifest, entities, bundleSha256: hashJson(manifest), requiredHuman, coverage};
}

/* ------------------------------------------------------------------ dry-run validation placeholder (rehearsal only) */
const sha64 = (label: string) => digest({unvalidated_dry_rehearsal: label});
/**
 * Placeholder run and verdicts so that the importer can be rehearsed before the campaign exists. Values only satisfy the CHECKs of
 * study.agent_review_runs; the run says so in `summary`, the manifest says `unvalidated_dry`, and the importer must accept such a
 * bundle only in a scratch database (study_ops.scratch_marker).
 */
export function unvalidatedDryValidation(snap: Snapshot, final: FinalSet, hashOf: (r: FinalRevision) => string): ValidationInput {
  const run: ReviewRun = {
    id: uuidV5(STUDY_NAMESPACE, 'run|unvalidated-dry-rehearsal'), validator: VALIDATOR, model_requested: 'none', model_resolved: 'none',
    rubric_version: 'UNVALIDATED-DRY-REHEARSAL', rubric_sha256: sha64('rubric'), encoding_version: ENCODING_VERSION, journals_sha256: [sha64('journal')],
    canaries_commit_sha256: sha64('canaries'), packets_sha256: sha64('packets'), uuid_namespace: STUDY_NAMESPACE, agents_used: 0, agents_cap: 150, agents_override_ref: null,
    max_fix_rounds_per_item: 0, max_replacement_attempts_per_item: 0, fixed_items: 0, replacements: 0, unresolved_items: 0, canary_recall: 0.9, canary_strata_ok: true,
    audit_pairs: 0, audit_key_disagreements: 0, audit_allowance: 0, audit_override_ref: null, human_rule_version: HUMAN_RULE_VERSION,
    human_required_set_sha256: requiredSetSha256([]), human_queue_stop: 200, human_key_review_required: 0, human_key_review_approved: 0,
    human_sample_size: 30, human_key_errors: 0, human_blocking: 0, coverage_gate_passed: true,
    summary: {unvalidated_dry: true, not_for_production: true, note: 'Placeholder values that only satisfy table CHECKs. No review campaign has run.', source_committed_seq: snap.committed_seq},
  };
  const verdicts: VerdictRow[] = final.revisions.map(r => ({
    content_revision_id: r.id, review_hash: hashOf(r), decision: 'pass', lineage: 'original', human_key_review: 'not_required', stage1: null,
    checks: {unvalidated_dry: 'true'}, findings: [],
  }));
  return {run, verdicts, approvals: [], unvalidatedDry: true};
}

/* ------------------------------------------------------------------ rendering */
const csvField = (text: string) => '"' + text.replace(/"/g, '""') + '"';
export function renderStaging(entities: StagedEntity[]): string {
  const lines: string[] = [];
  for (const e of entities) e.docs.forEach((doc, ordinal) => lines.push(`${e.name},${ordinal},${csvField(JSON.stringify(doc))}`));
  return lines.join('\n') + '\n';
}
/** psql script run by the maintainer: `psql -X "$URL" -v mode=dry_run|apply -f load.psql`. */
export function renderLoadScript(dir: string, bundleSha256: string): string {
  const abs = path.resolve(dir);
  return [
    '\\set ON_ERROR_STOP on',
    '\\if :{?mode}',
    '\\else',
    "SELECT (CASE WHEN false THEN '0' ELSE 'STUDY_BUNDLE_MODE_REQUIRED' END)::int;",
    '\\endif',
    `\\set sha '${bundleSha256}'`,
    `\\set manifest \`cat '${abs}/manifest.json'\``,
    'BEGIN;',
    "SET LOCAL lock_timeout='3s'; SET LOCAL statement_timeout='60min';",
    'CREATE TEMP TABLE study_bundle_staging(entity text NOT NULL, ordinal int NOT NULL, doc jsonb NOT NULL, PRIMARY KEY(entity,ordinal)) ON COMMIT DROP;',
    `\\copy study_bundle_staging(entity,ordinal,doc) FROM '${abs}/staging.csv' WITH (FORMAT csv)`,
    "SELECT study.import_content_bundle(:'sha', :'manifest'::jsonb, :'mode');",
    'COMMIT;', '',
  ].join('\n');
}
export function writeBundle(dir: string, built: BuiltBundle): void {
  fs.mkdirSync(dir, {recursive: true});
  fs.writeFileSync(path.join(dir, 'staging.csv'), renderStaging(built.entities));
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(built.manifest, null, 2) + '\n');
  fs.writeFileSync(path.join(dir, 'load.psql'), renderLoadScript(dir, built.bundleSha256));
  fs.writeFileSync(path.join(dir, 'bundle.sha256'), built.bundleSha256 + '\n');
}

/* ------------------------------------------------------------------ database snapshot (READ ONLY) */
export async function readOnly<T>(pool: Pool, action: (c: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    await verifyTarget(client);
    await client.query("SET LOCAL lock_timeout='5s'");
    await client.query("SET LOCAL study.environment='local'");
    const result = await action(client);
    await client.query('ROLLBACK');
    return result;
  } catch (error) { await client.query('ROLLBACK').catch(() => undefined); throw error; } finally { client.release(); }
}

export async function readSnapshot(c: PoolClient, subjectId: string, newIds: string[] = []): Promise<Snapshot> {
  const q = async (sql: string, params: unknown[] = []) => (await c.query(sql, params)).rows;
  const committed_seq = Number((await q('SELECT committed_seq FROM study.catalog_clock WHERE singleton'))[0].committed_seq);
  const subject = (await q('SELECT s.id,s.slug,s.title,s.kind,s.context,h.release_id FROM study.subjects s JOIN study.subject_heads h ON h.subject_id=s.id WHERE s.id=$1', [subjectId]))[0];
  requireCondition(subject, 'HEAD_REQUIRED');
  const release = (await q('SELECT id,title,source_revision_id,revision_no,status FROM study.curriculum_releases WHERE id=$1', [subject.release_id]))[0];
  const nodes = await q('SELECT id,parent_id,title,position,topic_revision_id FROM study.curriculum_nodes WHERE release_id=$1', [release.id]);
  const prerequisites = await q('SELECT node_id,required_node_id,rationale FROM study.curriculum_prerequisites WHERE release_id=$1', [release.id]);
  const adoptionRows = await q('SELECT item_id,revision_id,rationale,placements FROM study.resolve_adoptions($1)', [release.id]);
  const adoptions = adoptionRows.map(a => ({item_id: a.item_id, revision_id: a.revision_id, rationale: a.rationale, placements: sortPlacements(a.placements as Placement[])}));
  const revisionIds = adoptions.map(a => a.revision_id), itemIds = adoptions.map(a => a.item_id);
  const revisionRows = await q(`SELECT r.id,r.item_id,r.kind,r.revision_no,r.payload,r.family_id,r.created_by,r.author_label,r.generation_metadata,r.status,r.payload_hash,i.origin,i.source_identity
    FROM study.content_revisions r JOIN study.content_items i ON i.id=r.item_id WHERE r.id=ANY($1::uuid[])`, [revisionIds]);
  const alignRows = await q(`SELECT a.content_revision_id,a.topic_revision_id,a.role,a.objective_keys,t.contract_hash FROM study.content_alignments a
    JOIN study.topic_revisions t ON t.id=a.topic_revision_id WHERE a.content_revision_id=ANY($1::uuid[])`, [revisionIds]);
  const sourceRows = await q(`SELECT x.content_revision_id,x.source_revision_id,x.locator,s.checksum FROM study.content_sources x
    JOIN study.source_revisions s ON s.id=x.source_revision_id WHERE x.content_revision_id=ANY($1::uuid[])`, [revisionIds]);
  const revisions: SnapRevision[] = revisionRows.map(r => ({
    ...r, alignments: alignRows.filter(a => a.content_revision_id === r.id).map(a => ({topic_revision_id: a.topic_revision_id, role: a.role, objective_keys: a.objective_keys, contract_hash: a.contract_hash})),
    sources: sourceRows.filter(s => s.content_revision_id === r.id).map(s => ({source_revision_id: s.source_revision_id, checksum: s.checksum, locator: s.locator})),
  }));
  const families = await q('SELECT id,label,rationale FROM study.question_families WHERE id=ANY($1::uuid[])', [revisionRows.map(r => r.family_id).filter(Boolean)]);
  const topicIds = [...new Set<string>([...nodes.map(n => n.topic_revision_id), ...alignRows.map(a => a.topic_revision_id)].filter(Boolean))];
  const topic_revisions = await q(`SELECT id,topic_id,revision_no,title,language,scope,objectives,exclusions,depth,normative_context,contract_hash,status FROM study.topic_revisions WHERE id=ANY($1::uuid[])`, [topicIds]);
  const topics = await q('SELECT id,slug,aliases FROM study.topics WHERE id=ANY($1::uuid[])', [topic_revisions.map(t => t.topic_id)]);
  const prior_knowledge_count = Number((await q('SELECT count(*) n FROM study.topic_prior_knowledge WHERE topic_revision_id=ANY($1::uuid[])', [topicIds]))[0].n);
  const classifications = await q(`SELECT tc.taxonomy_release_id,tc.category_id,tc.topic_revision_id,tc.rationale FROM study.topic_classifications tc
    JOIN study.taxonomy_releases tr ON tr.id=tc.taxonomy_release_id WHERE tc.topic_revision_id=ANY($1::uuid[]) AND tc.valid_to_seq IS NULL AND tr.status='published'`, [topicIds]);
  const taxonomyIds = [...new Set<string>(classifications.map(x => x.taxonomy_release_id))];
  const taxonomy_releases = await q('SELECT id,revision_no,title FROM study.taxonomy_releases WHERE id=ANY($1::uuid[])', [taxonomyIds]);
  const taxonomy_nodes = await q('SELECT release_id,id,parent_id,slug,title,position FROM study.taxonomy_nodes WHERE release_id=ANY($1::uuid[])', [taxonomyIds]);
  const srcIds = [...new Set<string>([...sourceRows.map(s => s.source_revision_id), ...(release.source_revision_id ? [release.source_revision_id] : [])])];
  const source_revisions = await q(`SELECT id,source_id,revision_no,checksum,checksum_kind,locator,reference_date::text reference_date,excerpt,rights_notes FROM study.source_revisions WHERE id=ANY($1::uuid[])`, [srcIds]);
  const sources = await q('SELECT id,source_key,title,url,kind FROM study.sources WHERE id=ANY($1::uuid[])', [source_revisions.map(s => s.source_id)]);
  const shared = await q(`SELECT DISTINCT a.item_id FROM study.subject_heads h JOIN study.subjects s ON s.id=h.subject_id
    CROSS JOIN LATERAL study.resolve_adoptions(h.release_id) a WHERE h.subject_id<>$1 AND NOT (s.context @> '{"test_fixture":true}'::jsonb) AND a.item_id=ANY($2::uuid[])`, [subjectId, itemIds]);
  const docRows = await q('SELECT kind,revision_id,text_hash FROM study.search_documents WHERE revision_id=ANY($1::uuid[])', [[...revisionIds, ...topicIds]]);
  const vectorRows = await q(`SELECT text_hash,embedding::text embedding_text FROM study.search_vectors WHERE profile_id='voyage-4-512-v1' AND input_type='document' AND text_hash=ANY($1::text[])`, [docRows.map(d => d.text_hash)]);
  const maxRows = await q('SELECT item_id,max(revision_no)::int n FROM study.content_revisions WHERE item_id=ANY($1::uuid[]) GROUP BY item_id', [itemIds]);
  const existing = newIds.length ? await q(`SELECT id FROM study.content_items WHERE id=ANY($1::uuid[]) UNION SELECT id FROM study.content_revisions WHERE id=ANY($1::uuid[]) UNION SELECT id FROM study.question_families WHERE id=ANY($1::uuid[])`, [newIds]) : [];
  return {
    committed_seq, subject: {id: subject.id, slug: subject.slug, title: subject.title, kind: subject.kind, context: subject.context},
    release: {id: release.id, title: release.title, source_revision_id: release.source_revision_id, revision_no: release.revision_no, status: release.status},
    nodes, prerequisites, adoptions, revisions, families, topics, topic_revisions, prior_knowledge_count, taxonomy_releases, taxonomy_nodes, classifications,
    sources, source_revisions, shared_items: shared.map(s => s.item_id),
    search_documents: new Map(docRows.map(d => [d.kind + '|' + d.revision_id, d.text_hash])),
    vectors: new Map(vectorRows.map(v => [v.text_hash, v.embedding_text])),
    item_max_revision_no: new Map(maxRows.map(m => [m.item_id, m.n])), existing_ids: new Set(existing.map(e => e.id)),
  };
}

export async function requireValidationMigrations(c: PoolClient): Promise<void> {
  const r = (await c.query(`SELECT to_regclass('study.agent_review_runs') a, to_regprocedure('study.import_content_bundle(text,jsonb,text)') b`)).rows[0];
  requireCondition(r.a && r.b, 'MIGRATIONS_0020_0021_REQUIRED');
}

/* ------------------------------------------------------------------ reading the campaign artifacts */
const readJson = (file: string) => JSON.parse(fs.readFileSync(file, 'utf8'));
const readJsonl = (file: string) => fs.readFileSync(file, 'utf8').split('\n').filter(l => l.trim()).map(l => JSON.parse(l));
export function readOverlays(reviewDir: string): Overlays {
  const read = <T>(sub: string): T[] => {
    const dir = path.join(reviewDir, sub);
    if (!fs.existsSync(dir)) return [];
    return fs.readdirSync(dir).filter(f => f.endsWith('.json')).sort().flatMap(f => { const v = readJson(path.join(dir, f)); return Array.isArray(v) ? v : [v]; });
  };
  return {fixes: read<FixFile>('fixes'), replacements: read<ReplacementFile>('replacements')};
}
export function readValidation(reviewDir: string): ValidationInput {
  for (const f of ['verdicts.jsonl', 'summary.json', 'human-key-review.jsonl']) requireCondition(fs.existsSync(path.join(reviewDir, f)), 'VALIDATION_ARTIFACT_MISSING:' + f);
  const verdicts = readJsonl(path.join(reviewDir, 'verdicts.jsonl')).map(v => verdictRowSchema.parse(v));
  const run = readJson(path.join(reviewDir, 'summary.json')).run ?? readJson(path.join(reviewDir, 'summary.json'));
  return {run: runSchema.parse(run), verdicts, approvals: readJsonl(path.join(reviewDir, 'human-key-review.jsonl')), unvalidatedDry: false};
}
export function readVectorsFile(file: string): Map<string, string> {
  const map = new Map<string, string>();
  for (const line of readJsonl(file)) { requireCondition(/^[0-9a-f]{64}$/.test(line.text_hash) && typeof line.embedding_text === 'string', 'VECTOR_FILE_SHAPE'); map.set(line.text_hash, line.embedding_text); }
  return map;
}

export const PROD_OVERRIDES = {slug: 'cgu-2026-infra-ti', title: 'CGU · Infraestrutura de TI', release_title: 'CGU · Infraestrutura de TI', display_title: 'CGU · Infraestrutura de TI'};

/* ------------------------------------------------------------------ CLI */
function arg(name: string): string | undefined { const i = process.argv.indexOf(name); return i >= 0 ? process.argv[i + 1] : undefined; }

export async function main(): Promise<void> {
  const root = path.resolve(__dirname, '../..');
  const out = arg('--out'); requireCondition(out, 'OUT_REQUIRED');
  const dry = process.argv.includes('--allow-unvalidated-dry');
  const reviewDir = arg('--review-dir');
  const resolvedOut = path.resolve(out!);
  if (dry) {
    requireCondition(/UNVALIDATED-DRY/.test(path.basename(resolvedOut)), 'DRY_OUT_NAME');
    requireCondition(!resolvedOut.includes('cgu-prod-bundle-20261015'), 'DRY_OUT_VERSIONED_PATH');
    requireCondition(!reviewDir, 'DRY_WITH_REVIEW_DIR');
  } else requireCondition(reviewDir, 'REVIEW_DIR_REQUIRED');
  const env = dotenv.parse(fs.readFileSync(path.resolve(arg('--env-file') ?? path.join(root, '.env.study-development'))));
  const pool = localPool(env.STUDY_DATABASE_URL);
  try {
    const overlays: Overlays = dry ? {fixes: [], replacements: []} : readOverlays(path.resolve(reviewDir!));
    const newIds = overlays.replacements.flatMap(r => [r.new_item_id, r.new_revision_id, ...(r.new_family_id ? [r.new_family_id] : [])]);
    const snap = await readOnly(pool, async c => { if (!dry) await requireValidationMigrations(c); return readSnapshot(c, CGU_SUBJECT_ID, newIds); });
    const final = applyOverlays(snap, overlays);
    const validation = dry ? unvalidatedDryValidation(snap, final, r => contentReviewHash(reviewInput(r))) : readValidation(path.resolve(reviewDir!));
    const vectors = arg('--vectors') ? readVectorsFile(path.resolve(arg('--vectors')!)) : new Map<string, string>();
    const built = buildBundle(snap, {
      blueprint: CGU_BLUEPRINT as unknown as Blueprint, blueprintTsSha256: CGU_BLUEPRINT_HASH, subjectId: CGU_SUBJECT_ID, overrides: PROD_OVERRIDES,
      validation, unvalidatedDry: dry, vectors, knownSecrets: knownSecretValues(root), overlays,
    });
    writeBundle(resolvedOut, built);
    console.log(JSON.stringify({bundle_kind: built.manifest.bundle_kind, bundle_sha256: built.bundleSha256, counts: built.manifest.counts, out: resolvedOut}, null, 2));
  } finally { await pool.end(); }
}
if (require.main === module) main().catch(e => { console.error(e instanceof EditorialError ? e.code : e); process.exit(1); });
