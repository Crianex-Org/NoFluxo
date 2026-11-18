/** Compiles the verdict artifacts of the validation campaign (plan 4.4, 4.6, 4.8, 4.9, 4.10). Prints only aggregate counts/rates.
 *
 *   cd backend && npx tsx ../scripts/studies/compile_review_verdicts.ts [--out-root <dir>] [--human-queue-stop 200]
 *
 * Joins stage1 + stage2 + tiebreak (+ revalidation of fix revisions) per revision through the runtime index maps and applies
 * decideQuestion / decideTheory / baitDecision from review-verdict.ts. Writes divergence.json (tiebreak input), failures.json (fix input),
 * decisions.jsonl (every item), verdicts.jsonl (passing items only, shape of `verdictRowSchema`) and summary.json (pilot metrics + projections).
 * It does not touch any database. Canary gates are reported but only apply to the full 48-canary campaign.
 */
import fs from 'node:fs';
import path from 'node:path';
import {EditorialError, requireCondition} from '../../backend/src/services/studies/contracts';
import {
  CompactItem, MAX_FIX_ROUNDS, QuestionChecks, Stage1, TheoryChecks, baitDecision, blindOk, decideQuestion, decideTheory, decodeItem, humanReviewRequired, requiredSetSha256,
  verdictRowSchema, HUMAN_RULE_VERSION, QuestionPayload, keyBalanceReport, resolveHumanApprovals,
} from '../../backend/src/services/studies/review-verdict';
import {sha256Hex} from '../../backend/src/services/studies/review-hash';
import {AnswerSignature} from '../../backend/src/services/studies/review-verdict';
import {CANARY_FAIL, Canary, PacketMap, RUN_SEED, Selection, answerPayloadFromSig, argValue, hashParts, outPaths, readFixFiles, readJson, readJsonl, sha256File, assertAuditRecord, tokenEstimate, wilson, writeJson, answerKey, FixFileShape} from './review_pilot_lib';

export const KEY_BALANCE_MIN_ITEMS = 5;

type Decision = 'pass' | 'pass_reconfirmed' | 'fix' | 'needs_tiebreak' | 'incomplete';
interface Appearance {
  label: string; revision_id: string; item_id: string; node_id: string; kind: 'question' | 'theory'; is_decoy: boolean; sig: AnswerSignature | null;
  stage1: Stage1 | null; checks: Record<string, string> | null; dup: number | null; dupRevision: string | null; findings: {k: string; t: string}[];
  tiebreak: Stage1 | null; decision: Decision; reasons: string[]; backlog: string[];
}

const dirOf = (root: string, d: string) => path.join(root, d);
function loadStage(root: string, stage: 'stage1' | 'stage2' | 'tiebreak'): Map<string, {map: PacketMap; items: any[]}> {
  const out = new Map<string, {map: PacketMap; items: any[]}>();
  const dir = dirOf(root, stage);
  if (!fs.existsSync(dir)) return out;
  for (const f of fs.readdirSync(dir).filter(x => x.endsWith('.json') && x !== 'manifest.json')) {
    const data = readJson(path.join(dir, f));
    const mapFile = path.join(outPaths(root).maps, `${stage}-${data.batch}.json`);
    const packetFile = path.join(outPaths(root).packets, `${stage}-${data.batch}.json`);
    // answers are bound to the exact packet and index map they were given for; a rebuilt packet must never re-attribute them
    if (!fs.existsSync(mapFile) || !fs.existsSync(packetFile)) throw new EditorialError(`MAP_BINDING_MISSING:${stage}:${data.batch}`);
    if (data.map_sha256 !== sha256File(mapFile) || data.packet_sha256 !== sha256File(packetFile)) throw new EditorialError(`MAP_BINDING_MISMATCH:${stage}:${data.batch}`);
    assertAuditRecord(root, stage, data); // default agent mode: no clean tool-use audit record, no verdict
    out.set(data.batch, {map: readJson(mapFile), items: data.items});
  }
  return out;
}
const stripI = (x: any): Stage1 => { const {i: _i, ...rest} = x; return rest as Stage1; };
const rank = (c: string) => ['low', 'medium', 'high'].indexOf(c);

/** Pure decision for one appearance. */
export function decideAppearance(a: Pick<Appearance, 'kind' | 'sig' | 'stage1' | 'checks' | 'dup' | 'tiebreak'>): {decision: Decision; reasons: string[]; backlog: string[]} {
  if (!a.checks) return {decision: 'incomplete', reasons: ['stage2_missing'], backlog: []};
  if (a.kind === 'theory') return decideTheory(a.checks as unknown as TheoryChecks);
  if (!a.stage1) return {decision: 'incomplete', reasons: ['stage1_missing'], backlog: []};
  return decideQuestion({payload: answerPayloadFromSig(a.sig!), stage1: a.stage1, checks: a.checks as unknown as QuestionChecks, dup: a.dup, tiebreak: a.tiebreak});
}

export function projectCampaign(i: {
  total_items: number; question_share: number; first_pass_batches: number; d0: number; f1: number; f2: number; p1: number; p2: number; blind_divergence_rate: number; x_extra: number;
  cost: {blind: number; stage2: number; author: number; extra: number};
}) {
  const k = (n: number) => 195 * (1 - Math.exp(-n / 195));
  const P = (wItem: number, wNode: number, n: number) => (n <= 0 ? 0 : Math.ceil((wItem * n + wNode * k(n)) / 50_000));
  const wS2 = i.question_share * 450 + (1 - i.question_share) * 1100;
  const Pt = (n: number) => P(150, 650, n), Pfix = (n: number) => P(900, 1200, n), Ps1 = (n: number) => P(150, 650, Math.round(n * i.question_share)), Ps2 = (n: number) => P(wS2, 1200, n), Paut = (n: number) => P(1500, 1200, n);
  const d = (f: number) => Math.round(f * i.question_share * i.blind_divergence_rate);
  const rounds = [i.f1, i.f2].map(f => ({f, fix: Pfix(f), s1: Ps1(f), s2: Ps2(f), t: Pt(d(f))}));
  const attempts = [i.p1, i.p2].map(p => ({p, aut: p > 0 ? Paut(p) : 0, s1: p > 0 ? Ps1(p) : 0, s2: p > 0 ? Ps2(p) : 0, t: p > 0 ? Pt(d(p)) : 0}));
  const base = 1 + 2 * i.first_pass_batches + Pt(i.d0);
  const sum = rounds.reduce((a, r) => a + r.fix + r.s1 + r.s2 + r.t, 0) + attempts.reduce((a, r) => a + r.aut + r.s1 + r.s2 + r.t, 0);
  const N = base + sum + i.x_extra;
  const nBlind = i.first_pass_batches + Pt(i.d0) + rounds.reduce((a, r) => a + r.s1 + r.t, 0) + attempts.reduce((a, r) => a + r.s1 + r.t, 0);
  const nStage2 = i.first_pass_batches + rounds.reduce((a, r) => a + r.s2, 0) + attempts.reduce((a, r) => a + r.s2, 0);
  const nAuthor = rounds.reduce((a, r) => a + r.fix, 0) + attempts.reduce((a, r) => a + r.aut, 0);
  const C = i.cost.blind * nBlind + i.cost.stage2 * nStage2 + i.cost.author * nAuthor + i.cost.extra * i.x_extra;
  return {N, C: Math.round(C * 100) / 100, n_blind: nBlind, n_stage2: nStage2, n_author: nAuthor, terms: {base, rounds, attempts}, agents_cap: 150, over_cap: N > 150};
}

export function compile(rootDir: string, o: {humanQueueStop?: number} = {}): Record<string, any> {
  const p = outPaths(rootDir);
  const sel: Selection | null = fs.existsSync(p.selection) ? readJson(p.selection) : null;
  const s1 = loadStage(rootDir, 'stage1'), s2 = loadStage(rootDir, 'stage2'), tb = loadStage(rootDir, 'tiebreak');
  const fixHashes: Record<string, {item_id: string; original_revision_id: string; round: number; review_hash: string; payload_hash: string; original_answer_sig?: AnswerSignature}> = fs.existsSync(path.join(p.runtime, 'fix-hashes.json')) ? readJson(path.join(p.runtime, 'fix-hashes.json')) : {};
  const fixFiles: FixFileShape[] = readFixFiles(p.fixes);
  const canaryFile = [path.join(p.private, 'canaries.json'), path.join(rootDir, 'canaries.json')].find(f => fs.existsSync(f));
  const canaries: Canary[] = canaryFile ? readJson(canaryFile) : [];
  const roundOf = (rev: string) => fixHashes[rev]?.round ?? 0;

  // tiebreak by revision
  const tieByRev = new Map<string, Stage1>();
  for (const {map, items} of tb.values()) for (const it of items) { const m = map.items[it.i]; if (m.revision_id) tieByRev.set(m.revision_id, stripI(it)); }
  const stage1ByLabel = new Map<string, Map<string, Stage1>>();
  const stage1Any = new Map<string, Stage1>();
  for (const [label, {map, items}] of s1) {
    const m = new Map<string, Stage1>();
    for (const it of items) { const mi = map.items[it.i]; if (mi.revision_id) { m.set(mi.revision_id, stripI(it)); stage1Any.set(mi.revision_id, stripI(it)); } }
    stage1ByLabel.set(label, m);
  }

  const apps: Appearance[] = [];
  const canaryResults: {canary_id: string; defect: string; target_check: string; kind: string; format: string | null; detected: boolean}[] = [];
  let invalidDup = 0;
  for (const [label, {map, items}] of s2) {
    for (const it of items) {
      const mi = map.items[it.i];
      const dec = decodeItem(mi.kind, it as CompactItem);
      if (mi.canary_id) {
        const k = canaries.find(c => c.canary_id === mi.canary_id);
        if (k) canaryResults.push({canary_id: k.canary_id, defect: k.defect, target_check: k.target_check, kind: k.kind, format: mi.format, detected: CANARY_FAIL[k.target_check].includes(dec.checks[k.target_check])});
        continue;
      }
      let dupRevision: string | null = null;
      if (dec.dup !== null) { dupRevision = dec.dup < map.n ? map.items[dec.dup].revision_id : map.extras.find(e => e.x === dec.dup)?.revision_id ?? null; if (!dupRevision) invalidDup++; }
      const a: Appearance = {
        label, revision_id: mi.revision_id!, item_id: mi.item_id!, node_id: mi.node_id, kind: mi.kind, is_decoy: mi.is_decoy, sig: mi.answer_sig,
        stage1: mi.kind === 'question' ? stage1ByLabel.get(label)?.get(mi.revision_id!) ?? stage1Any.get(mi.revision_id!) ?? null : null,
        checks: dec.checks, dup: dupRevision ? 1 : null, dupRevision, findings: dec.findings, tiebreak: tieByRev.get(mi.revision_id!) ?? null, decision: 'incomplete', reasons: [], backlog: [],
      };
      Object.assign(a, decideAppearance(a));
      apps.push(a);
    }
  }

  // per revision: fold appearances with the bait rule
  const byRev = new Map<string, Appearance[]>();
  for (const a of apps) byRev.set(a.revision_id, [...(byRev.get(a.revision_id) ?? []), a]);
  const finalByRev = new Map<string, Appearance>();
  let pairs = 0, keyDisagreements = 0;
  for (const [rev, list] of byRev) {
    list.sort((x, y) => (x.label < y.label ? -1 : 1));
    finalByRev.set(rev, list.length > 1 ? list.slice(1).reduce((acc, b) => baitDecision(acc, b), list[0]) : list[0]);
    if (list.length > 1) {
      pairs++;
      const [a, b] = list;
      const keyDiff = a.checks!.answer_key !== b.checks!.answer_key; // any difference (ok/wrong/ambiguous)
      const blindDiff = a.stage1 && b.stage1 && a.stage1.independent_answer !== b.stage1.independent_answer && rank(a.stage1.confidence) >= 1 && rank(b.stage1.confidence) >= 1;
      if (keyDiff || blindDiff) keyDisagreements++;
    }
  }

  // per item: latest revision wins
  const latestByItem = new Map<string, Appearance>();
  for (const a of finalByRev.values()) { const cur = latestByItem.get(a.item_id); if (!cur || roundOf(a.revision_id) > roundOf(cur.revision_id)) latestByItem.set(a.item_id, a); }
  const reviewHashOfRev = (rev: string): string | null => fixHashes[rev]?.review_hash ?? sel?.items.find(i => i.revision_id === rev)?.review_hash ?? null;

  const divergence: any[] = [], failures: any[] = [], decisions: any[] = [], verdicts: string[] = [];
  const warnings: string[] = [];
  const approvals = fs.existsSync(path.join(rootDir, 'human-key-review.jsonl')) ? readJsonl(path.join(rootDir, 'human-key-review.jsonl')) : [];
  const seed = sel?.run_seed ?? RUN_SEED;
  const extraFindings = new Map<string, {k: string; t: string}[]>();
  const isPass = (a: Appearance) => a.decision === 'pass' || a.decision === 'pass_reconfirmed';

  // key balance per node (and per family CE / multiple choice): >80% of one key sends the (seeded, deterministic) excess to fixing
  let keyBalanceMoved = 0;
  const balanceGroups = new Map<string, Appearance[]>();
  for (const a of latestByItem.values()) if (a.kind === 'question' && a.sig && a.decision !== 'incomplete') { const k = `${a.node_id}|${a.sig.format === 'CE' ? 'CE' : 'MC'}`; balanceGroups.set(k, [...(balanceGroups.get(k) ?? []), a]); }
  for (const [gk, list] of [...balanceGroups.entries()].sort((x, y) => (x[0] < y[0] ? -1 : 1))) {
    const [node, family] = gk.split('|');
    const expected = sel ? sel.items.filter(i => !i.is_decoy && i.kind === 'question' && i.node_id === node && (family === 'CE') === (i.format === 'CE')).length : list.length;
    if (list.length < Math.max(KEY_BALANCE_MIN_ITEMS, expected)) continue; // incomplete or tiny group: not judged
    const keys = list.map(a => a.sig!.key);
    const report = keyBalanceReport(keys);
    if (!report) continue;
    const excess = keys.filter(k => k === report.key).length - Math.floor(0.8 * keys.length);
    const candidates = list.filter(a => a.sig!.key === report.key && isPass(a)).sort((x, y) => (hashParts(seed, 'key_balance', node, x.revision_id) < hashParts(seed, 'key_balance', node, y.revision_id) ? -1 : 1));
    for (const a of candidates.slice(0, Math.max(0, excess))) {
      a.decision = 'fix'; a.reasons = ['key_balance']; keyBalanceMoved++;
      extraFindings.set(a.revision_id, [{k: 'key_balance', t: `O gabarito ${report.key} concentra mais de 80% das questões deste tópico; reescreva o item para que a resposta correta seja outra, mantendo o conteúdo avaliado.`}]);
    }
  }

  // key-review-v3 and human approvals (schema, hashes and conflicts through resolveHumanApprovals)
  const human = new Map<string, {required: boolean; hash: string | null; fixFile?: FixFileShape}>();
  let humanOfFixed = 0, fixedFinal = 0;
  for (const a of latestByItem.values()) {
    if (!isPass(a)) continue;
    const f = fixFiles.find(x => x.item_id === a.item_id);
    let required = false;
    if (f) {
      fixedFinal++;
      if (a.kind === 'question') {
        const origSig: AnswerSignature | undefined = (f as FixFileShape & {original_answer_sig?: AnswerSignature}).original_answer_sig ?? fixHashes[f.rounds[0].revision_id]?.original_answer_sig;
        if (!origSig) throw new EditorialError('ORIGINAL_SIG_MISSING'); // fail closed: never guess the original answer
        const sigs = [origSig, ...f.rounds.map(r => ({format: String((r.payload as any).format), key: answerKey(r.payload as unknown as QuestionPayload)}))];
        required = humanReviewRequired({payloads: sigs.map(answerPayloadFromSig), replacement: false, kind: 'question'}).required;
      }
      if (required) humanOfFixed++;
    }
    human.set(a.revision_id, {required, hash: fixHashes[a.revision_id]?.review_hash ?? sel?.items.find(i => i.revision_id === a.revision_id)?.review_hash ?? null, fixFile: f});
  }
  const requiredRevs = [...human.entries()].filter(([, h]) => h.required).map(([rev]) => rev).sort();
  const lineByRev = new Map<string, any>(approvals.map(l => [l.revision_id, l]));
  const rejectedRevs = requiredRevs.filter(rev => lineByRev.get(rev)?.decision === 'rejected');
  for (const rev of rejectedRevs) { const a = [...latestByItem.values()].find(x => x.revision_id === rev)!; a.decision = 'fix'; a.reasons = ['human_rejected']; extraFindings.set(rev, [{k: 'human_rejected', t: 'O mantenedor rejeitou a chave desta revisão.'}]); }
  const subset = new Map(requiredRevs.filter(rev => lineByRev.has(rev) && !rejectedRevs.includes(rev)).map(rev => [rev, {review_hash: human.get(rev)!.hash ?? '', payload_hash: fixHashes[rev]?.payload_hash ?? ''}]));
  if (approvals.length) resolveHumanApprovals(approvals, subset); // throws on schema, conflict, not-approved or hash mismatch
  const humanRequired = requiredRevs.filter(rev => !rejectedRevs.includes(rev));
  let awaitingHuman = 0, passCount = 0, passWithoutHash = 0;

  for (const a of [...latestByItem.values()].sort((x, y) => (x.revision_id < y.revision_id ? -1 : 1))) {
    const round = roundOf(a.revision_id);
    const rev = a.revision_id;
    decisions.push({revision_id: rev, item_id: a.item_id, node_id: a.node_id, kind: a.kind, round, decision: a.decision, reasons: a.reasons, backlog: a.backlog, is_decoy_pair: (byRev.get(rev)?.length ?? 0) > 1});
    if (a.decision === 'needs_tiebreak') divergence.push({revision_id: rev, item_id: a.item_id, node_id: a.node_id, kind: 'question'});
    if (a.decision === 'fix') {
      const failing = Object.fromEntries(a.reasons.filter(r => a.checks && r in a.checks).map(r => [r, a.checks![r]]));
      const findings = [...a.findings, ...(extraFindings.get(rev) ?? [])];
      if (a.reasons.includes('dup')) findings.push({k: 'dup', t: 'Quase duplicata de outra questão do mesmo tópico.'});
      if (a.reasons.includes('self_contained')) findings.push({k: 'self_contained', t: 'A questão exige contexto externo para ser resolvida.'});
      failures.push({
        revision_id: rev, item_id: a.item_id, node_id: a.node_id, kind: a.kind, round,
        reasons: a.reasons.map(r => (r === 'blind_divergence_not_reconfirmed' ? 'key_not_independently_confirmed' : r)), checks: failing, findings, exhausted: round >= MAX_FIX_ROUNDS,
      });
    }
    if (isPass(a)) {
      passCount++;
      const h = human.get(rev)!;
      if (h.required && !lineByRev.has(rev)) { awaitingHuman++; continue; }
      if (!h.hash) { passWithoutHash++; warnings.push('passing_without_review_hash:' + rev); continue; } // reported, never silently dropped
      verdicts.push(JSON.stringify(verdictRowSchema.parse({
        content_revision_id: rev, review_hash: h.hash, decision: a.decision, lineage: round > 0 ? 'fix' : 'original', human_key_review: h.required ? 'approved' : 'not_required',
        stage1: a.kind === 'question' ? a.stage1 : null, checks: a.checks, findings: a.findings,
      })));
    }
  }

  // completeness against the selection: items/batches without any stage-2 appearance, canaries without a result
  const seenRevisions = new Set(byRev.keys());
  const missingByBatch: Record<string, number> = {};
  for (const i of sel?.items ?? []) if (!i.is_decoy && !seenRevisions.has(i.revision_id)) missingByBatch[String(i.batch)] = (missingByBatch[String(i.batch)] ?? 0) + 1;
  const missingBatches = (sel?.batches ?? []).map(b => b.batch).filter(b => !s2.has(String(b)));
  const canariesMissing = canaries.filter(k => !canaryResults.some(r => r.canary_id === k.canary_id)).map(k => k.canary_id);

  /* ---- metrics (section 4.10) */
  const first = [...finalByRev.values()].filter(a => roundOf(a.revision_id) === 0);
  const firstUnique = new Map(first.map(a => [a.revision_id, a]));
  const decided = [...firstUnique.values()].filter(a => ['pass', 'pass_reconfirmed', 'fix'].includes(a.decision));
  const questions1 = [...firstUnique.values()].filter(a => a.kind === 'question' && a.stage1);
  const diverged = questions1.filter(a => !blindOk(a.stage1!, answerPayloadFromSig(a.sig!)));
  const tiebreakRows = diverged.map(a => ({a, t: tieByRev.get(a.revision_id) ?? null}));
  const pct = (x: number, n: number) => (n ? Math.round((x / n) * 10000) / 10000 : null);
  const canaryDetected = canaryResults.filter(c => c.detected).length;
  const byDefect = Object.fromEntries([...new Set(canaryResults.map(c => c.defect))].map(d => { const l = canaryResults.filter(c => c.defect === d); return [d, {n: l.length, detected: l.filter(c => c.detected).length}]; }));
  const manifest = (s: string) => { const f = path.join(rootDir, s === 'fix' ? 'fixout' : s, 'manifest.json'); return fs.existsSync(f) ? readJson(f) : null; };
  const agents: Record<string, number> = {};
  for (const s of ['stage1', 'stage2', 'tiebreak', 'fix']) { const m = manifest(s); agents[s] = m ? Object.values(m.agents_started as Record<string, number>).reduce((x, y) => x + y, 0) : 0; }
  const sizes = fs.existsSync(p.sizes) ? readJson(p.sizes) : {};
  const s2Chars = [...s2.entries()].reduce((a, [, v]) => a + JSON.stringify(v.items).length, 0), s2Items = [...s2.values()].reduce((a, v) => a + v.items.length, 0);
  const total = sel ? sel.totals.questions + sel.totals.theories : 4096;
  const qShare = sel ? sel.totals.questions / total : 3900 / 4096;
  const rejection = pct(decided.filter(a => a.decision === 'fix').length, decided.length);
  const bdr = pct(diverged.length, questions1.length) ?? 0;
  const f1Rate = rejection ?? 0;
  const revalFail = (() => { const r1 = fixFiles.filter(f => f.rounds.length >= 1); const failed = r1.filter(f => { const x = latestByItem.get(f.item_id); return x && x.decision === 'fix'; }); return r1.length ? failed.length / r1.length : null; })();
  const inputs = {
    total_items: total, question_share: qShare, first_pass_batches: sel?.totals.batches_full_campaign ?? 39,
    d0: Math.round(bdr * total * qShare), f1: Math.round(f1Rate * total), f2: Math.round(f1Rate * total * (revalFail ?? 0.2)),
    p1: Math.round(f1Rate * total * (revalFail ?? 0.2) * 0.25), p2: Math.round(f1Rate * total * (revalFail ?? 0.2) * 0.25 * 0.25), blind_divergence_rate: bdr,
    x_extra: 4 + Math.ceil(0.05 * (1 + 2 * (sel?.totals.batches_full_campaign ?? 39))) + 3,
    cost: {blind: 0.54, stage2: 0.98, author: 1.0, extra: 0.8},
  };
  const projection = projectCampaign(inputs);
  const humanRate = pct(humanOfFixed, fixedFinal);
  const summary = {
    rule_version: HUMAN_RULE_VERSION, required_set_sha256: requiredSetSha256(humanRequired),
    counts: {
      items_with_decision: latestByItem.size, pass: passCount, fix: failures.length, pending_tiebreak: divergence.length, incomplete: decisions.filter(d => d.decision === 'incomplete').length,
      verdict_rows_written: verdicts.length, awaiting_human_approval: awaitingHuman, passing_without_review_hash: passWithoutHash, key_balance_moved_to_fix: keyBalanceMoved,
      selection_items_missing_by_batch: missingByBatch, selection_batches_without_stage2: missingBatches, canaries_missing: canariesMissing.length, warnings, invalid_dup_index: invalidDup, exhausted_fix_rounds: failures.filter(f => f.exhausted).length,
    },
    pilot: {
      rejection_rate: rejection, rejection_basis: {decided: decided.length, fix: decided.filter(a => a.decision === 'fix').length},
      blind_divergence_rate: bdr, blind_basis: {questions: questions1.length, diverged: diverged.length},
      tiebreak: {requested: diverged.length, returned: tiebreakRows.filter(x => x.t).length, matches_key: tiebreakRows.filter(x => x.t && x.t.independent_answer === answerKey(answerPayloadFromSig(x.a.sig!))).length,
        pass_reconfirmed: tiebreakRows.filter(x => x.a.decision === 'pass_reconfirmed').length, to_fix: tiebreakRows.filter(x => x.t && x.a.decision === 'fix').length},
      human_trigger_rate_key_review_v3: {required_among_fixed: humanOfFixed, fixed_items_passed: fixedFinal, rate_among_fixed: humanRate, required_total: humanRequired.length, passing_items: passCount, rate_among_passing: pct(humanRequired.length, passCount),
        note: 'before any fix round the queue is empty by rule; the rate is measured over lineages that changed'},
      compact_output: {stage2_items: s2Items, chars_per_100_items: s2Items ? Math.round((s2Chars / s2Items) * 100) : null, tokens_per_100_items_estimate: s2Items ? Math.ceil((s2Chars / s2Items) * 100 / 3.6) : null},
      packet_tokens: sizes, agents, agents_total: Object.values(agents).reduce((a, b) => a + b, 0),
      canaries: {
        total: canaryResults.length, detected: canaryDetected, recall: pct(canaryDetected, canaryResults.length), wilson95: wilson(canaryDetected, canaryResults.length), by_defect: byDefect,
        gates_apply_to: 'full 48-canary campaign (global >=90%, per question defect >=7/9, theory >=5/6, copy >=4/6); pilot numbers are indicative only',
      },
      audit: {pairs, key_disagreements: keyDisagreements, allowance_scaled: Math.floor((5 * pairs) / 100), threshold: '<=5 per ~100 pairs; the pilot does not calibrate it'},
      projection: {inputs, ...projection, human_queue_projection: Math.round((humanRate ?? 0) * inputs.f1) + inputs.p1 + inputs.p2, human_queue_stop: o.humanQueueStop ?? 200,
        assumptions: 'f2 uses the observed revalidation failure share when available, else 0.20; p1=0.25*f2; p2=0.25*p1; author cost 1.00 USD/agent is the Opus estimate (re-estimate with Sonnet fixers/authors from the pilot)',
        observed_revalidation_failure_share: revalFail},
    },
  };

  writeJson(path.join(rootDir, 'divergence.json'), {items: divergence});
  writeJson(path.join(rootDir, 'failures.json'), {items: failures});
  fs.writeFileSync(path.join(rootDir, 'decisions.jsonl'), decisions.map(d => JSON.stringify(d)).join('\n') + (decisions.length ? '\n' : ''));
  fs.writeFileSync(path.join(rootDir, 'verdicts.jsonl'), verdicts.join('\n') + (verdicts.length ? '\n' : ''));
  writeJson(path.join(rootDir, 'summary.json'), summary);
  void sha256Hex; void tokenEstimate; void requireCondition;
  return summary;
}

if (require.main === module) {
  try {
    const argv = process.argv.slice(2);
    const s = compile(path.resolve(argValue(argv, '--out-root') ?? outPaths().root), {humanQueueStop: argValue(argv, '--human-queue-stop') ? Number(argValue(argv, '--human-queue-stop')) : undefined});
    const pl = s.pilot;
    console.log(JSON.stringify({counts: s.counts, rejection_rate: pl.rejection_rate, blind_divergence_rate: pl.blind_divergence_rate, tiebreak: pl.tiebreak,
      human_trigger_rate: pl.human_trigger_rate_key_review_v3.rate_among_fixed, canary_recall: pl.canaries.recall, audit: pl.audit, projected_N: pl.projection.N, projected_C: pl.projection.C}));
  } catch (e) { console.error(e instanceof EditorialError ? e.code : e); process.exit(1); }
}
