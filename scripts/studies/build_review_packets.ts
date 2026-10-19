/** Packet builder of the CGU content-validation campaign (plan 2026-10-15, section 4; pilot 4.10).
 *
 * READ ONLY: the LOCAL study database (127.0.0.1:58422) is read inside `BEGIN ... READ ONLY`; nothing is written to it, no network is used.
 * Output root: supabase/study-content/cgu-prod-review-20261015/ (override with --out-root).
 *
 *   cd backend && npx tsx ../scripts/studies/build_review_packets.ts <command> [flags]
 *
 *   select --pilot [--batches 1,2] [--decoys 3] [--seed <run seed>]     -> selection.json
 *   canaries --from <file> [--offline] | canaries --reveal               -> canaries.commit, private/{canaries.json,canaries.salt}
 *   stage1 <batch>  [--revisions-from fixes/ [--round r]]                -> packets/stage1-<batch>.json (+ runtime/maps)
 *   stage2 <batch>  [--revisions-from fixes/ [--round r]]                -> packets/stage2-<batch>.json
 *   tiebreak --from <divergence.json> [--tag t1] [--revisions-from fixes/]
 *   fix --from <failures.json> [--tag f1] [--revisions-from fixes/]
 */
import fs from 'node:fs';
import path from 'node:path';
import {randomBytes} from 'node:crypto';
import dotenv from '../../backend/node_modules/dotenv';
import {localPool} from '../../backend/src/services/studies/database';
import {EditorialError, requireCondition} from '../../backend/src/services/studies/contracts';
import {CGU_SUBJECT_ID} from '../../backend/src/services/studies/community';
import {readOnly, readSnapshot} from './export_content_bundle';
import {
  Canary, Corpus, Selection, Spec, STAGE_LIMIT_FIRST_PASS, STAGE_LIMIT_PER_NODE, RUN_SEED, argValue, assertTokenLimit, assignCanaries, buildCorpus, buildPacket,
  buildSelection, canariesCommit, firstMultipleChoiceBatch, deepScanForbiddenKeys, outPaths, overlayFixes, packByNode, readFixFiles, readJson, specFromCanary, specFromRevision, validateCanaries,
  writeJson, writePacket, reviewHashOf, BuiltPacket,
} from './review_pilot_lib';

const root = path.resolve(__dirname, '../..');

async function loadCorpus(argv: string[]): Promise<{corpus: Corpus; pool: ReturnType<typeof localPool>; snap: Awaited<ReturnType<typeof readSnapshot>>}> {
  const env = dotenv.parse(fs.readFileSync(path.resolve(argValue(argv, '--env-file') ?? path.join(root, '.env.study-development'))));
  const pool = localPool(env.STUDY_DATABASE_URL);
  const snap = await readOnly(pool, c => readSnapshot(c, CGU_SUBJECT_ID));
  return {corpus: buildCorpus(snap), pool, snap};
}
const parseBatches = (v: string): number[] => v.split(',').flatMap(x => { const m = /^(\d+)-(\d+)$/.exec(x); return m ? Array.from({length: +m[2] - +m[1] + 1}, (_, i) => +m[1] + i) : [Number(x)]; });

function loadCanaries(rootDir: string): Canary[] {
  const p = outPaths(rootDir);
  const file = path.join(p.private, 'canaries.json'), saltFile = path.join(p.private, 'canaries.salt');
  if (!fs.existsSync(file)) return [];
  requireCondition(fs.existsSync(p.commit) && fs.existsSync(saltFile), 'CANARIES_COMMIT_MISSING');
  const list = readJson(file);
  requireCondition(canariesCommit(list, fs.readFileSync(saltFile, 'utf8').trim()) === fs.readFileSync(p.commit, 'utf8').trim(), 'CANARIES_COMMIT_MISMATCH');
  return validateCanaries(list);
}
function loadSelection(rootDir: string, corpus: Corpus): Selection {
  const sel: Selection = readJson(outPaths(rootDir).selection);
  requireCondition(sel.snapshot.release_id === corpus.release_id && sel.snapshot.committed_seq === corpus.committed_seq, 'SELECTION_STALE_SNAPSHOT');
  return sel;
}

/** Pure: specs of a first-pass batch (real items + decoys + assigned canaries). Exported for tests. */
export function firstPassSpecs(corpus: Corpus, sel: Selection, batch: number, stage: 'stage1' | 'stage2', canaries: Canary[]): Spec[] {
  const items = sel.items.filter(i => i.batch === batch && (stage === 'stage2' || i.kind === 'question'));
  requireCondition(items.length > 0, 'BATCH_UNKNOWN');
  const specs = items.map(i => specFromRevision(corpus, i.revision_id, i.is_decoy));
  if (canaries.length) {
    const assigned = assignCanaries(canaries, sel, corpus);
    for (const k of canaries) if (assigned.get(k.canary_id) === batch && (stage === 'stage2' || k.kind === 'question')) specs.push(specFromCanary(corpus, k));
  }
  return specs;
}

function report(b: BuiltPacket, label: string): void {
  const hits = deepScanForbiddenKeys(b.packet);
  const blind = b.packet.stage === 'stage1' || b.packet.stage === 'tiebreak';
  console.log(JSON.stringify({packet: label, items: b.map.n, extras: b.map.m, tokens_estimate: b.tokens, chars: b.chars, deep_scan_forbidden_keys: blind ? hits.length : 'n/a (stage carries keys by design)'}));
}

export async function main(argv = process.argv.slice(2)): Promise<void> {
  const cmd = argv[0];
  const rootDir = path.resolve(argValue(argv, '--out-root') ?? outPaths().root);
  const p = outPaths(rootDir);
  const seed = argValue(argv, '--seed') ?? RUN_SEED;

  if (cmd === 'canaries' && argv.includes('--reveal')) {
    const list = readJson(path.join(p.private, 'canaries.json')); const salt = fs.readFileSync(path.join(p.private, 'canaries.salt'), 'utf8').trim();
    requireCondition(canariesCommit(list, salt) === fs.readFileSync(p.commit, 'utf8').trim(), 'CANARIES_COMMIT_MISMATCH');
    writeJson(path.join(rootDir, 'canaries.json'), list); fs.writeFileSync(path.join(rootDir, 'canaries.salt'), salt + '\n');
    console.log(JSON.stringify({revealed: list.length})); return;
  }
  if (cmd === 'canaries') {
    const from = argValue(argv, '--from'); requireCondition(from, 'CANARIES_FROM_REQUIRED');
    requireCondition(argv.includes('--force') || !fs.existsSync(p.commit), 'CANARIES_COMMIT_EXISTS'); // --force only regenerates this tooling's own commit/salt
    const raw = readJson(path.resolve(from!));
    let corpus: Corpus | undefined, pool: ReturnType<typeof localPool> | undefined;
    if (!argv.includes('--offline')) { const l = await loadCorpus(argv); corpus = l.corpus; pool = l.pool; }
    try {
      const list = validateCanaries(raw, corpus);
      const salt = randomBytes(32).toString('hex'); // the only random value of the toolchain
      writeJson(path.join(p.private, 'canaries.json'), list);
      fs.writeFileSync(path.join(p.private, 'canaries.salt'), salt + '\n', {mode: 0o600});
      fs.writeFileSync(p.commit, canariesCommit(list, salt) + '\n');
      const by = (f: (k: Canary) => string) => list.reduce((m: Record<string, number>, k) => { m[f(k)] = (m[f(k)] ?? 0) + 1; return m; }, {});
      console.log(JSON.stringify({canaries: list.length, by_kind: by(k => k.kind), by_defect: by(k => k.defect), commit: fs.readFileSync(p.commit, 'utf8').trim()}));
    } finally { await pool?.end(); }
    return;
  }

  const {corpus, pool, snap} = await loadCorpus(argv);
  try {
    if (cmd === 'select') {
      const mcBatch = firstMultipleChoiceBatch(corpus);
      requireCondition(mcBatch !== null, 'NO_MULTIPLE_CHOICE_BATCH');
      // pilot = batch 1 + the first first-pass batch with ABCD/ABCDE questions (batches 1..7 are 100% CE; maintainer-side decision)
      const batches = argv.includes('--pilot') ? parseBatches(argValue(argv, '--batches') ?? `1,${mcBatch}`) : parseBatches(argValue(argv, '--batches') ?? '');
      requireCondition(batches.length > 0 && batches.every(Number.isInteger), 'BATCHES_REQUIRED');
      const decoys = Number(argValue(argv, '--decoys') ?? 3); requireCondition(decoys >= 2 && decoys <= 3, 'DECOYS_RANGE');
      const sel = buildSelection(corpus, {batches, seed, decoys});
      // hash parity: DB function (migration 0020) when present, else the TS twin alone
      const ids = sel.items.map(i => i.revision_id);
      const dbRows = await readOnly(pool, async c => {
        const has = (await c.query("SELECT to_regprocedure('study.content_review_hash(uuid)') f")).rows[0].f;
        if (!has) return null;
        return (await c.query('SELECT id, study.content_review_hash(id) h FROM study.content_revisions WHERE id=ANY($1::uuid[])', [ids])).rows as {id: string; h: string}[];
      });
      if (dbRows) {
        const byId = new Map(dbRows.map(r => [r.id, r.h]));
        for (const i of sel.items) requireCondition(byId.get(i.revision_id) === i.review_hash, 'REVIEW_HASH_PARITY');
        sel.hash_source = 'db_function'; sel.hash_parity = `asserted_on_${ids.length}_items`;
      } else { sel.hash_source = 'ts_twin'; sel.hash_parity = 'db_function_absent_locally_ts_twin_only'; }
      if (argv.includes('--pilot')) {
        const mix = (b: number) => sel.items.filter(i => i.batch === b).reduce((m: Record<string, number>, i) => { const k = (i.kind === 'theory' ? 'theory' : i.format!) + (i.is_decoy ? '_decoy' : ''); m[k] = (m[k] ?? 0) + 1; return m; }, {});
        sel.pilot_deviation = {
          rule: `batch 1 + first first-pass batch containing ABCD/ABCDE questions (batch ${mcBatch})`, reason: 'first-pass batches 1 and 2 (and up to 7) are 100% CE, so the multiple-choice paths would go unexercised',
          decided_by: 'maintainer side (coordinator message of 2026-10-17)', plan_text: 'plan 4.10 says only "2 lotes"; the choice of batches is not in the plan', batches, batch_format_mix: Object.fromEntries(batches.map(b => [b, mix(b)])),
        };
      }
      for (const i of sel.items) requireCondition(i.review_hash === reviewHashOf(corpus.revisions.get(i.revision_id)!), 'REVIEW_HASH_TWIN');
      for (const r of snap.revisions) if (ids.includes(r.id)) requireCondition(r.payload_hash.length === 64, 'PAYLOAD_HASH_MISSING');
      writeJson(p.selection, sel);
      console.log(JSON.stringify({batches: sel.batches, hash_source: sel.hash_source, hash_parity: sel.hash_parity, items: sel.items.length, totals: sel.totals}));
      return;
    }

    const optsBase = {seed};
    if (cmd === 'stage1' || cmd === 'stage2') {
      const batchArg = argv[1]; requireCondition(batchArg && !batchArg.startsWith('--'), 'BATCH_REQUIRED');
      const fixDir = argValue(argv, '--revisions-from');
      if (fixDir) {
        const latest = overlayFixes(corpus, readFixFiles(path.resolve(fixDir)), argValue(argv, '--round') ? Number(argValue(argv, '--round')) : undefined);
        const specs = latest.filter(r => cmd === 'stage2' || r.kind === 'question').map(r => specFromRevision(corpus, r.id));
        requireCondition(specs.length > 0, 'NO_FIXED_REVISIONS');
        const bins = packByNode(corpus, cmd, batchArg, specs, STAGE_LIMIT_PER_NODE, optsBase);
        for (const b of bins) { assertTokenLimit(b, STAGE_LIMIT_PER_NODE); report(b, writePacket(rootDir, b)); }
        return;
      }
      const sel = loadSelection(rootDir, corpus);
      const specs = firstPassSpecs(corpus, sel, Number(batchArg), cmd, loadCanaries(rootDir));
      const b = buildPacket(corpus, cmd, batchArg, specs, optsBase);
      assertTokenLimit(b, STAGE_LIMIT_FIRST_PASS);
      report(b, writePacket(rootDir, b));
      if (!fs.existsSync(path.join(p.private, 'canaries.json'))) console.log(JSON.stringify({warning: 'NO_CANARIES_IN_PACKET'}));
      return;
    }

    if (cmd === 'tiebreak' || cmd === 'fix') {
      const from = argValue(argv, '--from'); requireCondition(from, 'FROM_REQUIRED');
      const fixDir = argValue(argv, '--revisions-from');
      if (fixDir) overlayFixes(corpus, readFixFiles(path.resolve(fixDir)));
      const input = readJson(path.resolve(from!));
      let list: any[] = input.items ?? [];
      if (cmd === 'fix') { const skipped = list.filter(x => x.exhausted).length; list = list.filter(x => !x.exhausted); if (skipped) console.log(JSON.stringify({skipped_exhausted: skipped})); }
      requireCondition(list.length > 0, 'NO_ITEMS');
      const specs = list.map(x => {
        const s = specFromRevision(corpus, x.revision_id);
        if (cmd === 'fix') s.failure = {reasons: x.reasons, checks: x.checks ?? {}, findings: x.findings ?? []};
        return s;
      });
      const tag = argValue(argv, '--tag') ?? (cmd === 'fix' ? 'f1' : 't1');
      const bins = packByNode(corpus, cmd, tag, specs, STAGE_LIMIT_PER_NODE, optsBase);
      for (const b of bins) { assertTokenLimit(b, STAGE_LIMIT_PER_NODE); report(b, writePacket(rootDir, b)); }
      return;
    }
    throw new EditorialError('UNKNOWN_COMMAND');
  } finally { await pool.end(); }
}
if (require.main === module) main().catch(e => { console.error(e instanceof EditorialError ? e.code : e); process.exit(1); });
