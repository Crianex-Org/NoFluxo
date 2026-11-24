/** Builds a SMALL SYNTHETIC content bundle in the exact format of export_content_bundle.ts (plan 2026-10-15, section 6) for CI.
 * It never reads the database and never contains CGU content: one made-up subject, two nodes, 42 made-up items.
 *
 * CI step:
 *   cd backend && npx tsx ../scripts/studies/ci/build_synthetic_bundle.ts --out "$RUNNER_TEMP/synthetic-bundle" [--variant plain|lineage]
 * Output directory: staging.csv, manifest.json, load.psql, bundle.sha256 (same files as the real exporter) plus
 *   scratch_constants.sql  CREATE OR REPLACE of study._cgu_subject_id() / study._cgu_blueprint_hash() for the scratch database,
 *   approvals.jsonl        human approvals of the lineage variant (for exporter tests; not read by the importer).
 * Then, in the scratch database (named study_scratch_* and marked by study_ops.scratch_marker), after the chain bundle:
 *   psql -X "$SCRATCH_URL" -f "$OUT/scratch_constants.sql"
 *   psql -X "$SCRATCH_URL" -v mode=dry_run -f "$OUT/load.psql"      (exit code != 0 with STUDY_IMPORT_DRY_RUN_COMPLETE)
 *   psql -X "$SCRATCH_URL" -v mode=apply   -f "$OUT/load.psql"
 * `plain` has no corrections; `lineage` adds one corrected question whose key flipped and one replacement question (both human-approved),
 * which exercises lineage/human_key_review/fixed_items/replacements and the verdict CHECKs.
 */
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {EditorialError, digest} from '../../../backend/src/services/studies/contracts';
import {Json, contentReviewHash, hashJson, topicContractHash} from '../../../backend/src/services/studies/review-hash';
import {contentSearchDocument, searchTextHash, topicSearchDocument} from '../../../backend/src/services/studies/search-document';
import {
  AUTHORING_RUN, HUMAN_RULE_VERSION, STUDY_NAMESPACE, VALIDATOR, ENCODING_VERSION, ReviewRun, VerdictRow, fixGenerationMetadata, fixRevisionId, humanReviewRequired,
  replacementFamilyId, replacementGenerationMetadata, replacementItemId, replacementRevisionId, requiredSetSha256, uuidV5,
} from '../../../backend/src/services/studies/review-verdict';
import {
  Blueprint, BuiltBundle, FinalRevision, Overlays, Snapshot, SnapRevision, ValidationInput, applyOverlays, buildBundle, reviewInput, writeBundle,
} from '../export_content_bundle';

const SYN_NS = '5e0c2f10-6b53-4c1b-9d0e-0000c1c1c1c1';
const id = (name: string) => uuidV5(SYN_NS, 'synthetic|' + name);
const sha = (text: string) => createHash('sha256').update(text, 'utf8').digest('hex');
type Obj = {[key: string]: Json};

export const SYNTHETIC = {
  subjectId: id('subject'), releaseId: id('release'), nodes: [id('node-1'), id('node-2')], runId: uuidV5(STUDY_NAMESPACE, 'run|synthetic-ci'),
  overrides: {slug: 'synthetic-ci-bundle', title: 'Synthetic CI bundle', release_title: 'Synthetic CI bundle', display_title: 'Synthetic CI bundle'},
};

export function syntheticBlueprint(): Blueprint {
  return {
    id: 'synthetic_ci_v1', source_url: 'https://example.invalid/synthetic', observed_at: '2026-10-16', total_items: 30, max_score: 30, total_minimum: 0,
    groups: [{id: 'synthetic', count: 30, weight: 1, minimum: 0, node_ids: SYNTHETIC.nodes}],
  } as unknown as Blueprint;
}

const QUESTIONS_PER_NODE = 20;
function questionPayload(node: number, i: number): Obj {
  const base = {difficulty: 1, difficulty_rationale: 'Synthetic difficulty rationale.', explanation: `Synthetic explanation ${node}-${i}.`};
  if (i < 16) return {stem: `Synthetic proposition ${node}-${i} about made-up topic ${node}.`, format: 'CE', options: [], correct_boolean: i % 2 === 0, distractor_explanations: {false: 'Synthetic.'}, ...base};
  const format = i < 18 ? 'ABCD' : 'ABCDE', ids = format === 'ABCD' ? ['a', 'b', 'c', 'd'] : ['a', 'b', 'c', 'd', 'e'];
  const correct = ids[i % ids.length];
  return {
    stem: `Synthetic question ${node}-${i}: which option is correct?`, format, options: ids.map(o => ({id: o, text: `Option ${o} of ${node}-${i}`})), correct_option_id: correct,
    distractor_explanations: Object.fromEntries(ids.filter(o => o !== correct).map(o => [o, `Why ${o} is wrong.`])), ...base,
  };
}

export function syntheticSnapshot(): Snapshot {
  const topicIds = [id('topic-1'), id('topic-2')], topicRevisionIds = [id('topic-revision-1'), id('topic-revision-2')];
  const excerpt = 'Synthetic excerpt used only by CI.';
  const sourceRevision = {id: id('source-revision'), source_id: id('source'), revision_no: 1, checksum: sha(excerpt), checksum_kind: 'excerpt_utf8_sha256', locator: 'synthetic §1', reference_date: '2026-01-01', excerpt, rights_notes: 'Synthetic, no rights.'};
  const topicRevisions = topicRevisionIds.map((rid, k) => {
    const body = {title: `Synthetic topic ${k + 1}`, language: 'pt-BR', scope: `Scope of synthetic topic ${k + 1}.`, objectives: [{key: 'o1', description: 'Objective one.'}, {key: 'o2', description: 'Objective two.'}] as Json,
      exclusions: [] as Json, depth: 'basic', normative_context: [] as Json};
    return {id: rid, topic_id: topicIds[k], revision_no: 1, ...body, contract_hash: topicContractHash(body), status: 'published'};
  });
  const taxonomyId = id('taxonomy'), categories = [id('category-root'), id('category-1'), id('category-2')];
  const revisions: SnapRevision[] = [], adoptions: Snapshot['adoptions'] = [], families: Snapshot['families'] = [];
  SYNTHETIC.nodes.forEach((nodeId, k) => {
    const topicRevisionId = topicRevisionIds[k], contract_hash = topicRevisions[k].contract_hash;
    const source = {source_revision_id: sourceRevision.id, checksum: sourceRevision.checksum, locator: 'synthetic §1'};
    for (let i = 0; i < QUESTIONS_PER_NODE; i++) {
      const item = id(`question-${k}-${i}`), revision = id(`question-revision-${k}-${i}`), family = id(`family-${k}-${i}`);
      families.push({id: family, label: `Synthetic family ${k}-${i}`, rationale: 'Synthetic.'});
      revisions.push({
        id: revision, item_id: item, kind: 'question', revision_no: 1, payload: questionPayload(k, i), family_id: family, created_by: null, author_label: 'synthetic-author',
        generation_metadata: {authoring_run: 'synthetic-ci', syllabus_key: `syn-${k}`, original_material: true}, status: 'published', payload_hash: '', origin: 'ai_generated', source_identity: null,
        alignments: [{topic_revision_id: topicRevisionId, role: 'primary', objective_keys: ['o1'], contract_hash}, {topic_revision_id: topicRevisionId, role: 'assesses', objective_keys: ['o1'], contract_hash}],
        sources: [source],
      });
      adoptions.push({item_id: item, revision_id: revision, rationale: 'Synthetic adoption.', placements: [{node_id: nodeId, purpose: 'diagnostic'}, {node_id: nodeId, purpose: 'general'}]});
    }
    const item = id(`theory-${k}`), revision = id(`theory-revision-${k}`);
    revisions.push({
      id: revision, item_id: item, kind: 'theory', revision_no: 1, payload: {title: `Synthetic theory ${k + 1}`, summary: 'Synthetic summary.', body_markdown: `# Synthetic theory ${k + 1}\n\nMade-up content.`},
      family_id: null, created_by: null, author_label: 'synthetic-author', generation_metadata: {authoring_run: 'synthetic-ci', original_material: true}, status: 'published', payload_hash: '',
      origin: 'ai_generated', source_identity: null, alignments: [{topic_revision_id: topicRevisionId, role: 'teaches', objective_keys: ['o1', 'o2'], contract_hash}], sources: [source],
    });
    adoptions.push({item_id: item, revision_id: revision, rationale: 'Synthetic adoption.', placements: [{node_id: nodeId, purpose: 'theory'}]});
  });
  for (const r of revisions) r.payload_hash = hashJson(r.payload);
  const searchDocuments = new Map<string, string>(), vectors = new Map<string, string>();
  const nodes: Snapshot['nodes'] = [{id: id('node-root'), parent_id: null, title: 'Synthetic root', position: 0, topic_revision_id: null},
    ...SYNTHETIC.nodes.map((n, k) => ({id: n, parent_id: id('node-root'), title: `Synthetic node ${k + 1}`, position: k, topic_revision_id: topicRevisionIds[k]}))];
  return {
    committed_seq: 0, subject: {id: SYNTHETIC.subjectId, slug: 'synthetic-ci-source-subject', title: 'Synthetic CI subject', kind: 'concurso', context: {}},
    release: {id: SYNTHETIC.releaseId, title: 'Synthetic source release', source_revision_id: sourceRevision.id, revision_no: 1, status: 'published'},
    nodes, prerequisites: [{node_id: SYNTHETIC.nodes[1], required_node_id: SYNTHETIC.nodes[0], rationale: 'Synthetic prerequisite.'}],
    adoptions, revisions, families, topics: topicIds.map((tid, k) => ({id: tid, slug: `synthetic-ci-topic-${k + 1}`, aliases: []})), topic_revisions: topicRevisions, prior_knowledge_count: 0,
    taxonomy_releases: [{id: taxonomyId, revision_no: 7001, title: 'Synthetic taxonomy'}],
    taxonomy_nodes: categories.map((c, k) => ({release_id: taxonomyId, id: c, parent_id: k === 0 ? null : categories[0], slug: `synthetic-category-${k}`, title: `Synthetic category ${k}`, position: k})),
    classifications: topicRevisionIds.map((t, k) => ({taxonomy_release_id: taxonomyId, category_id: categories[k + 1], topic_revision_id: t, rationale: 'Synthetic.'})),
    sources: [{id: sourceRevision.source_id, source_key: 'synthetic-ci-source', title: 'Synthetic CI source', url: null, kind: 'syllabus'}], source_revisions: [sourceRevision],
    shared_items: [], search_documents: searchDocuments, vectors, item_max_revision_no: new Map(revisions.map(r => [r.item_id, 1])), existing_ids: new Set(),
  };
}

/** Deterministic 512-d vector text from a document hash; components k/10 print identically in pgvector. */
export function syntheticVectorText(textHash: string): string {
  const values: string[] = [];
  for (let i = 0; i < 512; i++) values.push(String((parseInt(textHash.slice((i * 2) % 62, ((i * 2) % 62) + 2), 16) % 9 + 1) / 10));
  return '[' + values.join(',') + ']';
}
function syntheticVectors(final: {revisions: FinalRevision[]}, snap: Snapshot): Map<string, string> {
  const map = new Map<string, string>();
  for (const t of snap.topic_revisions) if (snap.nodes.some(n => n.topic_revision_id === t.id)) { const h = searchTextHash(topicSearchDocument(t)); map.set(h, syntheticVectorText(h)); }
  for (const r of final.revisions) { const h = searchTextHash(contentSearchDocument(r.payload)); map.set(h, syntheticVectorText(h)); }
  return map;
}

export function syntheticOverlays(snap: Snapshot): Overlays {
  const runId = SYNTHETIC.runId;
  const flipped = snap.revisions.find(r => r.item_id === id('question-0-0'))!, replaced = snap.revisions.find(r => r.item_id === id('question-1-2'))!;
  const fixedId = fixRevisionId(flipped.item_id, runId, 1);
  const fixedPayload: Obj = {...flipped.payload, stem: 'Synthetic corrected proposition 0-0.', correct_boolean: !(flipped.payload.correct_boolean as boolean)};
  const fix = {
    item_id: flipped.item_id, original_revision_id: flipped.id, run_id: runId,
    rounds: [{round: 1, revision_id: fixedId, revision_no: 2, payload: fixedPayload, family_id: flipped.family_id, author_label: 'claude-code-subagent fix of synthetic-author',
      generation_metadata: fixGenerationMetadata(flipped.generation_metadata, [{revision_id: fixedId, payload_hash: hashJson(fixedPayload), generation_metadata_sha256: hashJson(flipped.generation_metadata), round: 1}], runId)}],
  };
  const newItem = replacementItemId(replaced.item_id, runId, 1), newRevision = replacementRevisionId(newItem);
  const replacement = {
    replaced_item_id: replaced.item_id, replaced_revision_id: replaced.id, attempt: 1, run_id: runId, kind: 'question' as const,
    new_item_id: newItem, new_revision_id: newRevision, new_family_id: replacementFamilyId(newItem),
    payload: {...questionPayload(1, 2), stem: 'Synthetic replacement proposition 1-2.'} as Obj, author_label: VALIDATOR,
    generation_metadata: replacementGenerationMetadata({syllabus_key: 'syn-1', replaced_item_id: replaced.item_id, replaced_revision_id: replaced.id, attempt: 1, run_id: runId}),
    alignments: replaced.alignments.map(a => ({topic_revision_id: a.topic_revision_id, role: a.role, objective_keys: a.objective_keys})),
    sources: replaced.sources.map(s => ({source_revision_id: s.source_revision_id, locator: s.locator})),
    placements: snap.adoptions.find(a => a.item_id === replaced.item_id)!.placements,
  };
  return {fixes: [fix], replacements: [replacement]};
}

/** Verdicts, human approvals and a run whose values only describe this synthetic fixture (summary.synthetic = true). */
export function syntheticValidation(snap: Snapshot, overlays: Overlays): ValidationInput & {approvals: Record<string, unknown>[]} {
  const final = applyOverlays(snap, overlays);
  const required: FinalRevision[] = [];
  const verdicts: VerdictRow[] = final.revisions.map(r => {
    const need = humanReviewRequired({payloads: r.chain as never, replacement: r.lineage === 'replacement', kind: r.kind }).required;
    if (need) required.push(r);
    return {content_revision_id: r.id, review_hash: contentReviewHash(reviewInput(r)), decision: 'pass', lineage: r.lineage, human_key_review: need ? 'approved' : 'not_required', stage1: null, checks: {synthetic: 'true'}, findings: []};
  });
  const approvals = required.map(r => ({
    revision_id: r.id, review_hash: contentReviewHash(reviewInput(r)), payload_hash: hashJson(r.payload), reviewer: 'synthetic-ci', decision: 'approved', note: 'synthetic fixture',
    reviewed_at: '2026-10-16T00:00:00Z', rule_version: HUMAN_RULE_VERSION,
  }));
  const placeholder = (label: string) => digest({synthetic_ci: label});
  const run: ReviewRun = {
    id: SYNTHETIC.runId, validator: VALIDATOR, model_requested: 'none', model_resolved: 'none', rubric_version: 'SYNTHETIC-CI', rubric_sha256: placeholder('rubric'), encoding_version: ENCODING_VERSION,
    journals_sha256: [placeholder('journal')], canaries_commit_sha256: placeholder('canaries'), packets_sha256: placeholder('packets'), uuid_namespace: STUDY_NAMESPACE, agents_used: 0, agents_cap: 150,
    agents_override_ref: null, max_fix_rounds_per_item: overlays.fixes.length ? 1 : 0, max_replacement_attempts_per_item: overlays.replacements.length ? 1 : 0, fixed_items: overlays.fixes.length,
    replacements: overlays.replacements.length, unresolved_items: 0, canary_recall: 0.9, canary_strata_ok: true, audit_pairs: 0, audit_key_disagreements: 0, audit_allowance: 0, audit_override_ref: null,
    human_rule_version: HUMAN_RULE_VERSION, human_required_set_sha256: requiredSetSha256(required.map(r => r.id)), human_queue_stop: 200, human_key_review_required: required.length,
    human_key_review_approved: required.length, human_sample_size: 30, human_key_errors: 0, human_blocking: 0, coverage_gate_passed: true,
    summary: {synthetic: true, note: 'CI fixture; no review campaign has run.'},
  };
  return {run, verdicts, approvals, unvalidatedDry: false};
}

export function buildSyntheticBundle(variant: 'plain' | 'lineage' = 'plain'): {built: BuiltBundle; blueprint: Blueprint; approvals: Record<string, unknown>[]} {
  const snap = syntheticSnapshot();
  const overlays: Overlays = variant === 'lineage' ? syntheticOverlays(snap) : {fixes: [], replacements: []};
  snap.existing_ids = new Set();
  const validation = syntheticValidation(snap, overlays);
  const final = applyOverlays(snap, overlays);
  const blueprint = syntheticBlueprint();
  const built = buildBundle(snap, {
    blueprint, blueprintTsSha256: digest(blueprint), subjectId: SYNTHETIC.subjectId, overrides: SYNTHETIC.overrides, validation, unvalidatedDry: false, bundleKind: 'synthetic_ci',
    vectors: syntheticVectors(final, snap), knownSecrets: [], overlays,
  });
  return {built, blueprint, approvals: validation.approvals};
}

export function scratchConstantsSql(blueprint: Blueprint): string {
  return [
    '\\set ON_ERROR_STOP on',
    '-- Scratch database only: pins the synthetic subject and blueprint for the importer. It refuses unless the database is named',
    '-- study_scratch_* AND carries study_ops.scratch_marker (a marker created by hand in any other database is not enough).',
    "DO $guard$ BEGIN IF current_database() NOT LIKE 'study\\_scratch\\_%' OR to_regclass('study_ops.scratch_marker') IS NULL THEN RAISE EXCEPTION 'STUDY_SCRATCH_CONSTANTS_REFUSED (%)', current_database(); END IF; END $guard$;",
    `CREATE OR REPLACE FUNCTION study._cgu_subject_id() RETURNS uuid LANGUAGE sql IMMUTABLE SET search_path='' AS $$ SELECT '${SYNTHETIC.subjectId}'::uuid $$;`,
    `CREATE OR REPLACE FUNCTION study._cgu_blueprint_hash() RETURNS text LANGUAGE sql IMMUTABLE SET search_path='' AS $$ SELECT '${hashJson(blueprint as unknown as Json)}'::text $$;`, '',
  ].join('\n');
}

function arg(name: string): string | undefined { const i = process.argv.indexOf(name); return i >= 0 ? process.argv[i + 1] : undefined; }
export function main(): void {
  const out = arg('--out'); if (!out) throw new EditorialError('OUT_REQUIRED');
  const variant = (arg('--variant') ?? 'plain') as 'plain' | 'lineage';
  if (variant !== 'plain' && variant !== 'lineage') throw new EditorialError('VARIANT_UNKNOWN');
  const {built, blueprint, approvals} = buildSyntheticBundle(variant);
  const dir = path.resolve(out);
  writeBundle(dir, built);
  fs.writeFileSync(path.join(dir, 'scratch_constants.sql'), scratchConstantsSql(blueprint));
  fs.writeFileSync(path.join(dir, 'approvals.jsonl'), approvals.map(a => JSON.stringify(a)).join('\n') + (approvals.length ? '\n' : ''));
  console.log(JSON.stringify({variant, bundle_sha256: built.bundleSha256, counts: built.manifest.counts, out: dir, authoring_run: AUTHORING_RUN}, null, 2));
}
if (require.main === module) { try { main(); } catch (e) { console.error(e instanceof EditorialError ? e.code : e); process.exit(1); } }
