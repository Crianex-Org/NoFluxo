/** Extracts and validates stage outputs from a workflow journal (plan section 4.5): runs OUTSIDE the model, prints counts only.
 *
 *   cd backend && npx tsx ../scripts/studies/extract_journal.ts --journal <journal.jsonl> --stage stage1|stage2|tiebreak|fix [--out-root <dir>]
 *
 * Journal lines: {"type":"started","key","agentId","label","phase"} then {"type":"result","key","agentId","result"}; agents of nested
 * child workflows appear in the same journal. Results are mapped by label (`<stage>:<batch>:a<attempt>`), validated against the zod
 * schemas of review-verdict.ts (+ exact index permutation) and written to <stageDir>/<batch>.json with sha256 per item line and per file.
 */
import fs from 'node:fs';
import path from 'node:path';
import {z} from '../../backend/node_modules/zod';
import {EditorialError, requireCondition} from '../../backend/src/services/studies/contracts';
import {sha256Hex} from '../../backend/src/services/studies/review-hash';
import {assertIndexPermutation, compactBatchSchema, decodeItem, stage1Schema} from '../../backend/src/services/studies/review-verdict';
import {ALLOWED_TOOLS, PacketMap, Stage, agentModeOf, argValue, assertFixPayloadKeys, outPaths, packetBinding, readJson, validateContentEnvelope, writeJson} from './review_pilot_lib';

export const stageDir = (s: Stage): string => (s === 'fix' ? 'fixout' : s);
const blindResultSchema = z.object({items: z.array(z.object({
  i: z.number().int().min(0), answer: z.string().regex(/^[A-E]$/).nullable(), confidence: z.enum(['low', 'medium', 'high']),
  justification: z.string().max(300), self_contained: z.enum(['ok', 'needs_external_context']),
}).strict())}).strict();
const fixResultSchema = z.object({items: z.array(z.object({i: z.number().int().min(0), payload: z.record(z.string(), z.unknown()), change_note: z.string().max(400)}).strict())}).strict();
const FORMAT_ANSWERS: Record<string, string[]> = {CE: ['C', 'E'], ABCD: ['A', 'B', 'C', 'D'], ABCDE: ['A', 'B', 'C', 'D', 'E']};

export function validateBlind(result: unknown, map: PacketMap): unknown[] {
  const parsed = blindResultSchema.parse(result);
  assertIndexPermutation(parsed.items, map.n);
  return [...parsed.items].sort((a, b) => a.i - b.i).map(it => {
    const fmt = map.items[it.i].format;
    requireCondition(it.answer === null || (fmt !== null && FORMAT_ANSWERS[fmt].includes(it.answer)), 'REVIEW_ANSWER_FORMAT');
    return {i: it.i, ...stage1Schema.parse({independent_answer: it.answer, justification: it.justification, confidence: it.confidence, self_contained: it.self_contained})};
  });
}
export function validateCompact(result: unknown, map: PacketMap): unknown[] {
  const parsed = compactBatchSchema(map.n).parse(result);
  assertIndexPermutation(parsed.items, map.n);
  const sorted = [...parsed.items].sort((a, b) => a.i - b.i);
  for (const it of sorted) {
    const self = map.items[it.i];
    decodeItem(self.kind, it);
    if (it.dup !== null) {
      requireCondition(self.kind === 'question' && it.dup !== it.i && it.dup < map.n + map.m, 'REVIEW_DUP_INDEX');
      if (it.dup < map.n) requireCondition(map.items[it.dup].kind === 'question' && map.items[it.dup].canary_id === null, 'REVIEW_DUP_TARGET');
    }
  }
  return sorted;
}
export function validateFix(result: unknown, map: PacketMap): unknown[] {
  const parsed = fixResultSchema.parse(result);
  assertIndexPermutation(parsed.items, map.n);
  const sorted = [...parsed.items].sort((a, b) => a.i - b.i);
  for (const it of sorted) {
    validateContentEnvelope(map.items[it.i].kind, it.payload as Record<string, unknown>);
    assertFixPayloadKeys(map.items[it.i].kind, it.payload as Record<string, unknown>);
  }
  return sorted;
}
export const validatorFor = (s: Stage) => (s === 'stage1' || s === 'tiebreak' ? validateBlind : s === 'stage2' ? validateCompact : validateFix);

export interface JournalAgent {label: string; started: number; results: {attempt: number; agentId: string; result: unknown}[]}
export function parseJournal(lines: any[], stage: Stage): Map<string, Map<number, {agentId: string; result: unknown; started: number; sha12: string}>> {
  const startedByKey = new Map<string, {label: string; agentId: string}>();
  const startsPerLabel = new Map<string, number>();
  const out = new Map<string, Map<number, {agentId: string; result: unknown; started: number; sha12: string}>>();
  const re = new RegExp(`^${stage}:([^:]+):a(\\d+):([0-9a-f]{12})$`); // the label carries the packet sha prefix the agent was given
  for (const l of lines) {
    if (l.type === 'started' && typeof l.label === 'string' && re.test(l.label)) {
      startedByKey.set(l.key ?? l.agentId, {label: l.label, agentId: l.agentId});
      startsPerLabel.set(l.label, (startsPerLabel.get(l.label) ?? 0) + 1);
    }
  }
  for (const l of lines) {
    if (l.type !== 'result') continue;
    const s = startedByKey.get(l.key ?? l.agentId) ?? startedByKey.get(l.agentId);
    if (!s) continue;
    const m = re.exec(s.label)!;
    const batch = m[1], attempt = Number(m[2]);
    const byAttempt = out.get(batch) ?? new Map();
    byAttempt.set(attempt, {agentId: s.agentId, result: l.result, started: startsPerLabel.get(s.label) ?? 1, sha12: m[3]});
    out.set(batch, byAttempt);
  }
  for (const [label, count] of startsPerLabel) { // started without result (killed): keep for the agent count
    const m = re.exec(label)!; const byAttempt = out.get(m[1]) ?? new Map();
    if (!byAttempt.has(Number(m[2]))) byAttempt.set(Number(m[2]), {agentId: '', result: undefined, started: count, sha12: m[3]});
    out.set(m[1], byAttempt);
  }
  return out;
}
export const asObject = (r: unknown): unknown => { if (typeof r === 'string') { try { return JSON.parse(r); } catch { return r; } } return r; };

/** Tool-use audit of one agent transcript (`<journal dir>/agent-<agentId>.jsonl`): every assistant `tool_use` name must be StructuredOutput. */
export function auditTranscript(dir: string, agentId: string): {audited: true; agent_id: string; tools_seen: string[]; transcript_sha256: string} {
  const file = path.join(dir, `agent-${agentId}.jsonl`);
  let text: string;
  try { requireCondition(agentId, 'TRANSCRIPT_MISSING'); text = fs.readFileSync(file, 'utf8'); } catch { throw new EditorialError('TRANSCRIPT_MISSING'); }
  const names = new Set<string>();
  for (const raw of text.split('\n')) {
    if (!raw.trim()) continue;
    let line: any;
    try { line = JSON.parse(raw); } catch { throw new EditorialError('TRANSCRIPT_MISSING'); } // unreadable transcript counts as missing
    const content = line?.message?.content ?? line?.content;
    if (Array.isArray(content)) for (const c of content) if (c && c.type === 'tool_use') names.add(String(c.name));
  }
  const seen = [...names].sort();
  const bad = seen.filter(n => !ALLOWED_TOOLS.includes(n));
  if (bad.length) throw new EditorialError('TOOL_USE_VIOLATION:' + bad.join(','));
  return {audited: true, agent_id: agentId, tools_seen: seen, transcript_sha256: sha256Hex(text)};
}

export function extract(rootDir: string, journalPaths: string | string[], stage: Stage, opts: {audit?: boolean} = {}): {extracted: number; invalid: string[]; missing: string[]; agents_started: number} {
  const p = outPaths(rootDir);
  const journals = (Array.isArray(journalPaths) ? journalPaths : [journalPaths]).map(j => path.resolve(j));
  const audit = opts.audit !== false;
  requireCondition(audit || agentModeOf(rootDir, stage) !== 'default', 'AUDIT_REQUIRED_IN_DEFAULT_MODE');
  const wavesFile = path.join(p.waves, stage, 'waves.json');
  requireCondition(fs.existsSync(wavesFile), 'WAVES_MANIFEST_REQUIRED');
  const expectedEntries: {batch: string; packet_sha256: string; map_sha256: string}[] = readJson(wavesFile).expected;
  requireCondition(expectedEntries.every(e => /^[0-9a-f]{64}$/.test(e.packet_sha256 ?? '') && /^[0-9a-f]{64}$/.test(e.map_sha256 ?? '')), 'WAVES_MANIFEST_UNBOUND');
  const expected = expectedEntries.map(e => e.batch);
  const dir = path.join(rootDir, stageDir(stage));
  const manifestFile = path.join(dir, 'manifest.json');
  const manifest = fs.existsSync(manifestFile) ? readJson(manifestFile) : {stage, files: {}, agents_started: {}};
  manifest.agent_counts = manifest.agent_counts ?? {};
  type Entry = {attempt: number; dir: string; agentId: string; result: unknown; sha12: string};
  const byBatch = new Map<string, Entry[]>();
  const sha = new Set<string>(manifest.journal_sha256 ?? []);
  for (const jp of journals) {
    const text = fs.readFileSync(jp, 'utf8');
    const jsha = sha256Hex(text);
    sha.add(jsha);
    const perBatchStarts: Record<string, number> = {};
    for (const [batch, attempts] of parseJournal(text.split('\n').filter(l => l.trim()).map(l => JSON.parse(l)), stage)) {
      for (const [attempt, r] of attempts) {
        byBatch.set(batch, [...(byBatch.get(batch) ?? []), {attempt, dir: path.dirname(jp), agentId: r.agentId, result: r.result, sha12: r.sha12}]);
        perBatchStarts[batch] = (perBatchStarts[batch] ?? 0) + r.started;
      }
    }
    manifest.agent_counts[jsha] = perBatchStarts; // per journal, so re-running the same journal never double counts
  }
  manifest.journal_sha256 = [...sha];
  manifest.agents_started = {};
  for (const counts of Object.values(manifest.agent_counts) as Record<string, number>[]) for (const [b, n] of Object.entries(counts)) manifest.agents_started[b] = (manifest.agents_started[b] ?? 0) + n;
  const invalid: string[] = [];
  let extracted = 0;
  for (const batch of expected) {
    const file = path.join(dir, `${batch}.json`);
    const attempts = byBatch.get(batch);
    if (!attempts) continue; // already-extracted batches are left untouched; absent ones are listed as missing below
    // the answers were given to the packet recorded in waves.json: a rebuilt packet/map must never re-attribute them
    const want = expectedEntries.find(e => e.batch === batch)!;
    let binding: {packet_sha256: string; map_sha256: string};
    try { binding = packetBinding(rootDir, stage, batch); } catch { invalid.push(`${stage}:${batch}:BINDING_UNREADABLE`); continue; }
    if (binding.packet_sha256 !== want.packet_sha256 || binding.map_sha256 !== want.map_sha256) { invalid.push(`${stage}:${batch}:BINDING_MISMATCH`); continue; }
    for (const r of [...attempts].sort((a, b) => a.attempt - b.attempt)) {
      const label = `${stage}:${batch}:a${r.attempt}:${r.sha12}`;
      if (r.sha12 !== binding.packet_sha256.slice(0, 12)) { invalid.push(`${label}:LABEL_PACKET_MISMATCH`); continue; } // answers were given to a different packet
      if (r.result === undefined || r.result === null) { invalid.push(`${label}:null`); continue; }
      try {
        const auditRecord = audit ? auditTranscript(r.dir, r.agentId) : {audited: false as const, agent_id: r.agentId};
        const mapFile = path.join(p.maps, `${stage}-${batch}.json`);
        requireCondition(fs.existsSync(mapFile), 'INDEX_MAP_MISSING');
        const map: PacketMap = readJson(mapFile);
        const items = validatorFor(stage)(asObject(r.result), map);
        const lineHashes = items.map(it => sha256Hex(JSON.stringify(it)));
        const record = {stage, batch, label, attempt: r.attempt, agent_id: r.agentId, n: map.n, ...binding, audit: auditRecord, output_chars: JSON.stringify(items).length, items, line_sha256: lineHashes};
        if (fs.existsSync(file)) { // frozen: an extracted file is never overwritten with different content
          const prior = readJson(file);
          if (JSON.stringify(prior.items) !== JSON.stringify(items) || prior.map_sha256 !== binding.map_sha256 || prior.packet_sha256 !== binding.packet_sha256) throw new EditorialError('EXTRACT_FROZEN_CONFLICT');
        } else writeJson(file, record);
        manifest.files[batch] = {label, attempt: r.attempt, agent_id: r.agentId, items: items.length, ...binding, audit: auditRecord, file_sha256: sha256Hex(fs.readFileSync(file, 'utf8')), line_sha256: lineHashes};
        extracted++; break;
      } catch (e) { invalid.push(`${label}:${e instanceof EditorialError ? e.code : e instanceof z.ZodError ? 'SCHEMA' : String(e).slice(0, 60)}`); }
    }
  }
  const missing = expected.filter(b => !fs.existsSync(path.join(dir, `${b}.json`))).map(b => `${stage}:${b}`);
  manifest.missing = missing; manifest.invalid = invalid;
  writeJson(manifestFile, manifest);
  return {extracted, invalid, missing, agents_started: Object.values(manifest.agents_started as Record<string, number>).reduce((x, y) => x + y, 0)};
}

if (require.main === module) {
  try {
    const argv = process.argv.slice(2);
    const journals = argv.flatMap((a, i) => (a === '--journal' ? [argv[i + 1]] : []));
    const stage = argValue(argv, '--stage') as Stage;
    requireCondition(journals.length > 0 && ['stage1', 'stage2', 'tiebreak', 'fix'].includes(stage), 'ARGS_REQUIRED');
    const r = extract(path.resolve(argValue(argv, '--out-root') ?? outPaths().root), journals, stage, {audit: !argv.includes('--no-audit')});
    console.log(JSON.stringify({stage, extracted: r.extracted, invalid: r.invalid.length, missing: r.missing.length, agents_started: r.agents_started, invalid_labels: r.invalid, missing_labels: r.missing}));
  } catch (e) { console.error(e instanceof EditorialError ? e.code : e); process.exit(1); }
}
