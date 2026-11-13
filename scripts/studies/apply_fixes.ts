/** Applies extracted fix outputs as fix revisions FILES (plan 4.7); never writes to any database.
 *
 *   cd backend && npx tsx ../scripts/studies/apply_fixes.ts [--fixout <dir>] [--out-root <dir>] [--run-id <uuid>] [--allow-format-change]
 *
 * For every item of fixout/<batch>.json (validated by extract_journal.ts --stage fix) it validates the payload with the validate_content
 * envelope twin, assigns `fixRevisionId`, `revision_no = max(local revision_no)+round`, the `fix_lineage` metadata (`fixGenerationMetadata`,
 * whitelist enforced) and `author_label = 'claude-code-subagent fix of <original>'`, then appends the round to fixes/<original revision>.json
 * (shape of `FixFile` in export_content_bundle.ts). Review/payload hashes of the new revisions go to runtime/fix-hashes.json.
 * Revalidation: `build_review_packets.ts stage1|stage2 <tag> --revisions-from fixes/`.
 */
import fs from 'node:fs';
import path from 'node:path';
import {EditorialError, requireCondition} from '../../backend/src/services/studies/contracts';
import {CGU_SUBJECT_ID} from '../../backend/src/services/studies/community';
import {hashJson, Json} from '../../backend/src/services/studies/review-hash';
import {FIX_METADATA_KEYS, FixLineageEntry, MAX_FIX_ROUNDS, assertMetadataWhitelist, fixGenerationMetadata, fixRevisionId} from '../../backend/src/services/studies/review-verdict';
import dotenv from '../../backend/node_modules/dotenv';
import {localPool} from '../../backend/src/services/studies/database';
import {readOnly, readSnapshot} from './export_content_bundle';
import {answerKey, answerSignature, QuestionPayload} from '../../backend/src/services/studies/review-verdict';
import {CRev, Corpus, FixFileShape, FixRoundFile, Obj, PacketMap, argValue, assertAuditRecord, assertFixPayloadKeys, sha256File, buildCorpus, outPaths, overlayFixes, readFixFiles, readJson, reviewHashOf, runUuid, validateContentEnvelope, writeJson} from './review_pilot_lib';

/** Pure: next fix round for one revision. `current` is the revision that was reviewed (original or a previous fix round). */
export function buildFixRound(corpus: Corpus, existing: FixFileShape | undefined, current: CRev, payload: Obj, runId: string, o: {allowFormatChange?: boolean} = {}): {file: FixFileShape & {original_answer_sig?: unknown}; round: FixRoundFile; revision: CRev} {
  const originalId = current.original_revision_id ?? current.id;
  const original = corpus.revisions.get(originalId)!;
  const round = (existing?.rounds.length ?? 0) + 1;
  requireCondition(round <= MAX_FIX_ROUNDS, 'FIX_ROUNDS_EXCEEDED');
  requireCondition(!existing || existing.rounds[existing.rounds.length - 1].revision_id === current.id, 'FIX_NOT_ON_LATEST_ROUND');
  validateContentEnvelope(original.kind, payload);
  assertFixPayloadKeys(original.kind, payload);
  if (original.kind === 'question' && !o.allowFormatChange) requireCondition(payload.format === original.payload.format, 'FIX_FORMAT_CHANGED');
  requireCondition(hashJson(payload as Json) !== hashJson(current.payload as Json), 'FIX_NO_CHANGE');
  const chain: FixLineageEntry[] = [
    {revision_id: original.id, payload_hash: hashJson(original.payload as Json), generation_metadata_sha256: hashJson(original.generation_metadata as Json), round: 0},
    ...(existing?.rounds ?? []).map(r => ({revision_id: r.revision_id, payload_hash: hashJson(r.payload as Json), generation_metadata_sha256: hashJson(r.generation_metadata as Json), round: r.round})),
  ];
  const generation_metadata = fixGenerationMetadata(original.generation_metadata as {[k: string]: Json}, chain, runId);
  assertMetadataWhitelist(generation_metadata, FIX_METADATA_KEYS);
  const maxNo = corpus.itemMaxNo.get(original.item_id) ?? original.revision_no;
  const roundFile: FixRoundFile = {
    round, revision_id: fixRevisionId(original.item_id, runId, round), revision_no: maxNo + round, payload, family_id: original.kind === 'theory' ? null : original.family_id,
    author_label: `claude-code-subagent fix of ${original.author_label}`, generation_metadata,
  };
  const revision: CRev = {...original, id: roundFile.revision_id, revision_no: roundFile.revision_no, payload, family_id: roundFile.family_id, author_label: roundFile.author_label, generation_metadata, original_revision_id: original.id, round};
  // the original's answer signature is stored (fail-closed input of the key-review-v3 lineage rule)
  const original_answer_sig = original.kind === 'question' ? answerSignature(original.payload as unknown as QuestionPayload) : null;
  return {file: {item_id: original.item_id, original_revision_id: original.id, run_id: runId, original_answer_sig, rounds: [...(existing?.rounds ?? []), roundFile]}, round: roundFile, revision};
}

export function applyFixOutputs(corpus: Corpus, rootDir: string, runId: string, o: {fixoutDir?: string; allowFormatChange?: boolean} = {}): {applied: number; rejected: Record<string, number>} {
  const p = outPaths(rootDir);
  const existing = readFixFiles(p.fixes);
  overlayFixes(corpus, existing);
  const files = new Map(existing.map(f => [f.original_revision_id, f]));
  const hashesFile = path.join(p.runtime, 'fix-hashes.json');
  const hashes: Record<string, unknown> = fs.existsSync(hashesFile) ? readJson(hashesFile) : {};
  const dir = o.fixoutDir ?? path.join(rootDir, 'fixout');
  const rejected: Record<string, number> = {};
  let applied = 0;
  const doneSources = new Set<string>(Object.values(hashes).map((h: any) => h.source as string).filter(Boolean));
  for (const f of fs.readdirSync(dir).filter(x => x.endsWith('.json') && x !== 'manifest.json').sort()) {
    const out = readJson(path.join(dir, f));
    const map: PacketMap = readJson(path.join(p.maps, `fix-${out.batch}.json`));
    const mapFile = path.join(p.maps, `fix-${out.batch}.json`);
    if (out.map_sha256 !== sha256File(mapFile) || out.packet_sha256 !== sha256File(path.join(p.packets, `fix-${out.batch}.json`))) throw new EditorialError(`MAP_BINDING_MISMATCH:fix:${out.batch}`);
    assertAuditRecord(rootDir, 'fix', out);
    const outSha = sha256File(path.join(dir, f));
    for (const it of out.items) {
      const ref = map.items[it.i];
      const source = `${outSha}:${it.i}`;
      if (doneSources.has(source)) continue; // idempotent re-run: checked before anything is built
      try {
        requireCondition(ref.revision_id && corpus.revisions.has(ref.revision_id), 'REVISION_UNKNOWN');
        const current = corpus.revisions.get(ref.revision_id!)!;
        const origId = current.original_revision_id ?? current.id;
        const r = buildFixRound(corpus, files.get(origId), current, it.payload, runId, o);
        files.set(origId, r.file); corpus.revisions.set(r.revision.id, r.revision);
        writeJson(path.join(p.fixes, `${origId}.json`), r.file);
        hashes[r.revision.id] = {item_id: r.revision.item_id, original_revision_id: origId, round: r.round.round, review_hash: reviewHashOf(r.revision), payload_hash: hashJson(it.payload as Json), original_answer_sig: r.file.original_answer_sig ?? null, source};
        doneSources.add(source);
        applied++;
      } catch (e) { const code = e instanceof EditorialError ? e.code : 'ERROR'; rejected[code] = (rejected[code] ?? 0) + 1; }
    }
  }
  writeJson(hashesFile, hashes);
  return {applied, rejected};
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const rootDir = path.resolve(argValue(argv, '--out-root') ?? outPaths().root);
  const root = path.resolve(__dirname, '../..');
  const sel = outPaths(rootDir).selection;
  const runId = argValue(argv, '--run-id') ?? (fs.existsSync(sel) ? readJson(sel).run_uuid : runUuid());
  const env = dotenv.parse(fs.readFileSync(path.resolve(argValue(argv, '--env-file') ?? path.join(root, '.env.study-development'))));
  const pool = localPool(env.STUDY_DATABASE_URL); // READ ONLY snapshot; fixes are written as files only
  try {
    const corpus = buildCorpus(await readOnly(pool, c => readSnapshot(c, CGU_SUBJECT_ID)));
    const r = applyFixOutputs(corpus, rootDir, runId, {fixoutDir: argValue(argv, '--fixout') ? path.resolve(argValue(argv, '--fixout')!) : undefined, allowFormatChange: argv.includes('--allow-format-change')});
    console.log(JSON.stringify({applied: r.applied, rejected: r.rejected}));
  } finally { await pool.end(); }
}
if (require.main === module) main().catch(e => { console.error(e instanceof EditorialError ? e.code : e); process.exit(1); });
