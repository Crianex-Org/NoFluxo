import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {EditorialError, digest, parseManifest, sha} from '../src/services/studies/contracts';
import {AgentReviewValidator} from '../src/services/studies/agent-review';
import {
  LIMITS, NAMESPACE, RULES_HEADING, RUN, buildRegistryEntry, buildReviewReport, checkBodyPreserved, checkRulesSection, childEnv, classOf, entityIds, estimateTopicBytes,
  hashMetadata, honestAuthorLabel, loadPacks, mapSource, normWords, overlapRun, packBatches, parseArgs, parsePsEnv, parseRawReview, parseRulesSection, precheckManifest, rebuildMetadata,
  reviewerBlock, slugify, solProvenanceViolations, upsertRegistry, uuidV5, PackSource, root,
} from '../../scripts/studies/enrich_sources';
import {parseIndexArgs, LEGACY_OUTPUT} from '../../scripts/studies/index_cgu_incremental';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const item = '11111111-1111-4111-8111-111111111111';

describe('UUIDv5 naming', () => {
  it('is a valid deterministic v5 in the dedicated namespace', () => {
    const a = entityIds.theoryRevision(item, 1);
    expect(a).toMatch(UUID_RE);
    expect(entityIds.theoryRevision(item, 1)).toBe(a);
    expect(NAMESPACE).toMatch(UUID_RE);
  });
  it('known RFC 4122 vector (DNS namespace, python.org)', () => {
    expect(uuidV5('6ba7b810-9dad-11d1-80b4-00c04fd430c8', 'python.org')).toBe('886313e1-3b8a-5372-9b90-0c9aee199e5d');
  });
  it('entity prefixes, round and attempt change the id', () => {
    const ids = new Set([entityIds.source('k'), entityIds.sourceRevision('k'), entityIds.theoryRevision(item, 1), entityIds.theoryRevision(item, 2),
      entityIds.release(1, 1), entityIds.release(1, 2), entityIds.release(2, 1)]);
    expect(ids.size).toBe(7);
  });
  it('does not collide with the cgu_development.cjs scheme (sha1 of a bare string)', () => {
    const {createHash} = require('node:crypto');
    const legacy = (s: string) => { const h = createHash('sha1').update('nofluxo-cgu-development-20261013:' + s).digest(); h[6] = (h[6] & 15) | 80; h[8] = (h[8] & 63) | 128; const a = h.subarray(0, 16).toString('hex'); return `${a.slice(0, 8)}-${a.slice(8, 12)}-${a.slice(12, 16)}-${a.slice(16, 20)}-${a.slice(20)}`; };
    expect(entityIds.release(1, 1)).not.toBe(legacy('release:1'));
    expect(entityIds.release(1, 1)).not.toBe(legacy('release:enrich-1:a1'));
  });
});

describe('metadata rebuild (plan 6.2)', () => {
  const prior = {agent_review: {model: 'gpt-6.1-sol'}, author_file_sha256: 'x', independent_review_sha256: 'y', historical_agent_review: {}, acceptance_campaign: 'c', syllabus_key: 'cgu-1-2', development_dataset: true};
  const meta = rebuildMetadata({priorRevisionId: item, priorMetadata: prior, authorModel: 'claude-sonnet-5-5', authorOutputSha256: 'a'.repeat(64), reviewerModel: 'claude-opus-5-5', newSourceRevisionIds: ['s1', 's2']});
  it('references the prior revision only by hash', () => {
    expect(meta.prior_revision).toEqual({revision_id: item, generation_metadata_sha256: hashMetadata(prior)});
    expect(JSON.stringify(meta)).not.toContain('gpt-6.1-sol');
  });
  it('carries production-whitelist fields and syllabus_key; no Sol keys', () => {
    expect(meta).toMatchObject({authoring_run: RUN, original_material: true, official_question_reproduction: false, syllabus_key: 'cgu-1-2', development_dataset: true, claude_api_validation: 'pending'});
    expect((meta.source_enrichment as any).author).toEqual({validator: 'claude-code-subagent', model_self_reported: 'claude-sonnet-5-5', author_output_sha256: 'a'.repeat(64)});
    expect((meta.source_enrichment as any).new_source_revision_ids).toEqual(['s1', 's2']);
    expect(solProvenanceViolations(honestAuthorLabel(item, 'claude-sonnet-5-5'), meta)).toEqual([]);
  });
  it('omits syllabus_key when the prior had none', () => {
    const m = rebuildMetadata({priorRevisionId: item, priorMetadata: {}, authorModel: 'claude-sonnet-5-5', authorOutputSha256: 'b', reviewerModel: 'claude-opus-5-5', newSourceRevisionIds: []});
    expect('syllabus_key' in m).toBe(false);
  });
  it('detects Sol marks (keys, label, exact string) but not the author_output_sha256 field', () => {
    expect(solProvenanceViolations('x', {agent_review: {}})).toContain('TOP_KEY_agent_review');
    expect(solProvenanceViolations('Sol autor independente', {})).toContain('AUTHOR_LABEL');
    expect(solProvenanceViolations('x', {nested: {a: ['gpt-6.1-sol']}})).toContain('SOL_STRING');
    expect(solProvenanceViolations('x', {prior_revision: {m: 'gpt-6.1-sol'}})).toEqual([]);
    expect(solProvenanceViolations('x', {note: 'solicitação, solução, isolamento'})).toEqual([]);
  });
  it('honest author label names the claude subagent', () => {
    expect(honestAuthorLabel(item, 'claude-sonnet-5-5')).toBe(`claude-code-subagent enrichment of ${item} (author claude-sonnet-5-5)`);
  });
});

describe('rules section / paraphrase rule', () => {
  const src = [{n: 1, class: 'law' as const, fidelity: null}, {n: 2, class: 'paraphrase' as const, fidelity: 'unverified' as const},
    {n: 3, class: 'paraphrase' as const, fidelity: 'reviewed_against_original' as const}, {n: 4, class: 'open' as const, fidelity: null}];
  const body = (items: string[]) => `Texto anterior.\n\n${RULES_HEADING}\n\n${items.map(i => '- ' + i).join('\n')}\n`;
  it('accepts cited items and returns the cited set', () => {
    const r = checkRulesSection(body(['Regra A. [F1, art. 5º]', 'Regra B. [F2, F1]']), src);
    expect(r.errors).toEqual([]); expect(r.cited).toEqual([1, 2]); expect(r.items).toBe(2);
  });
  it('refuses missing section, empty section, uncited item and unknown F', () => {
    expect(checkRulesSection('sem seção', src).errors).toEqual(['RULES_SECTION_MISSING']);
    expect(checkRulesSection(`x\n\n${RULES_HEADING}\n`, src).errors).toEqual(['RULES_SECTION_EMPTY']);
    expect(checkRulesSection(body(['Sem citação.']), src).errors).toEqual(['RULE_1_UNCITED']);
    expect(checkRulesSection(body(['Regra. [F9]']), src).errors).toEqual(['RULE_1_CITES_UNKNOWN_F9']);
  });
  it('refuses an unverified paraphrase without a law/open co-citation, accepts with one', () => {
    expect(checkRulesSection(body(['Só paráfrase. [F2]']), src).errors).toEqual(['RULE_1_UNVERIFIED_PARAPHRASE_WITHOUT_LAW_OR_OPEN_SOURCE']);
    expect(checkRulesSection(body(['Com lei. [F2, F1]']), src).errors).toEqual([]);
    expect(checkRulesSection(body(['Com aberta. [F2, F4]']), src).errors).toEqual([]);
  });
  it('a fidelity-reviewed paraphrase may stand alone; two paraphrases do not make an anchor', () => {
    expect(checkRulesSection(body(['Revisada. [F3]']), src).errors).toEqual([]);
    expect(checkRulesSection(body(['Duas. [F2][F3]']), [src[1], {...src[2], fidelity: 'unverified'}]).errors).toEqual(['RULE_1_UNVERIFIED_PARAPHRASE_WITHOUT_LAW_OR_OPEN_SOURCE']);
  });
  it('joins wrapped lines and ignores later headings', () => {
    const p = parseRulesSection(`a\n\n${RULES_HEADING}\n- item um\n  continua [F1]\n1. dois [F1]\n\n## Outra\n- fora [F1]`);
    expect(p.items).toEqual(['item um continua [F1]', 'dois [F1]']);
  });
  it('body must start with the old body and the section must follow it', () => {
    const old = 'Corpo antigo.';
    expect(checkBodyPreserved(old, `${old}\n\n${RULES_HEADING}\n\n- x [F1]`)).toEqual([]);
    expect(checkBodyPreserved(old, `Corpo ANTIGO.\n\n${RULES_HEADING}\n- x`)).toContain('BODY_NOT_PRESERVED');
    expect(checkBodyPreserved(old, `${old}\n${RULES_HEADING}\n- x`)).toContain('RULES_SECTION_MUST_START_AFTER_OLD_BODY');
    expect(checkBodyPreserved(old, `${old}\n\n${RULES_HEADING}\n- <b>x</b>`)).toContain('NEW_BODY_HAS_MARKUP_OR_LINK');
    expect(checkBodyPreserved(old, `${old}\n\n${RULES_HEADING}\n- ` + 'a'.repeat(LIMITS.maxBody))).toContain('BODY_TOO_LONG');
    expect(checkBodyPreserved(`${old}\n\n${RULES_HEADING}\n- y`, `${old}\n\n${RULES_HEADING}\n- y\n\n${RULES_HEADING}\n- z`)).toContain('OLD_BODY_ALREADY_HAS_RULES_SECTION');
  });
});

describe('8-word overlap against private originals', () => {
  const original = 'A autoridade competente poderá, mediante decisão fundamentada, autorizar a prorrogação do prazo por igual período';
  it('detects 8 consecutive shared words, ignoring case, accents and punctuation', () => {
    expect(overlapRun('Segundo o texto, A AUTORIDADE competente poderá mediante decisão fundamentada autorizar algo', original)).toBe('a autoridade competente podera mediante decisao fundamentada autorizar');
  });
  it('7 shared words are allowed', () => {
    expect(overlapRun('a autoridade competente poderá mediante decisão fundamentada outra coisa', original)).toBeNull();
  });
  it('short texts and unrelated texts do not match', () => {
    expect(overlapRun('curto', original)).toBeNull();
    expect(overlapRun('nada em comum com o original aqui nesta frase longa o suficiente para testar', original)).toBeNull();
    expect(normWords('Ação, Cidadã!')).toEqual(['acao', 'cidada']);
  });
});

describe('source mapping', () => {
  const base: PackSource = {title: 'Lei X', publisher: 'Presidência', url: 'https://www.planalto.gov.br/ccivil_03/leis/x.htm', retrieved_at: '2026-10-16', license: 'public_domain_official_act', locator: 'art. 1º', text: 'Art. 1º Texto.'};
  it('maps official acts to kind law with literal excerpt', () => {
    const m = mapSource(base, 't1-x', 1);
    expect(m).toMatchObject({kind: 'law', class: 'law', excerpt: 'Art. 1º Texto.', fidelity: null, reference_date: '2026-10-16'});
    expect(m.key).toBe('cgu-src-20261016-t1-x-1'); expect(m.id).toMatch(UUID_RE); expect(m.revision_id).not.toBe(m.id);
  });
  it('law outside the official domains is refused; revoked marker is flagged', () => {
    expect(() => mapSource({...base, url: 'https://example.com/x'}, 't', 1)).toThrow('LAW_SOURCE_NOT_OFFICIAL_DOMAIN');
    expect(mapSource({...base, text: 'Art. 2º (Revogado pela Lei Y)'}, 't', 1).flags).toContain('revoked_or_vetoed_marker');
    expect(mapSource({...base, text: 'Art. 2º Texto (Redação dada pela Lei Y)'}, 't', 1).flags).toContain('redacao_dada_present');
  });
  it('constitution gets the cf88 key form', () => {
    expect(mapSource({...base, url: 'https://www.planalto.gov.br/ccivil_03/constituicao/constituicao.htm', title: 'Constituição da República'}, 't2-y', 1).key).toBe('cgu-src-20261016-cf88-t2-y-1');
  });
  it('copyrighted paraphrase: author_reference, "(paráfrase)" locator, rights_notes ends with fidelity', () => {
    const p = mapSource({...base, license: 'copyrighted_paraphrased', url: 'https://example.com/book', text: 'Paráfrase: algo.'}, 't', 2);
    expect(p).toMatchObject({kind: 'author_reference', class: 'paraphrase', fidelity: 'unverified'});
    expect(p.locator).toBe('art. 1º (paráfrase)');
    expect(p.rights_notes.endsWith('paraphrase_fidelity=unverified')).toBe(true);
    const r = mapSource({...base, license: 'copyrighted_paraphrased', url: 'https://example.com/book'}, 't', 2, {'cgu-src-20261016-t-2': 'reviewed_against_original'});
    expect(r.rights_notes.endsWith('paraphrase_fidelity=reviewed_against_original')).toBe(true);
  });
  it('open licenses keep attribution; US Government works cite 17 U.S.C. 105; NC/ND flagged', () => {
    const gov = mapSource({...base, license: 'open_license:U.S. Government work (17 U.S.C. § 105) — orientação técnica voluntária', url: 'https://csrc.nist.gov/x'}, 't', 1);
    expect(gov.kind).toBe('author_reference'); expect(gov.rights_notes).toContain('17 U.S.C. § 105');
    expect(mapSource({...base, license: 'open_license:CC-BY-4.0', url: 'https://kubernetes.io/x'}, 't', 1).rights_notes).toContain('attribution');
    expect(mapSource({...base, license: 'open_license:CC-BY-NC-ND-4.0', url: 'https://x.org/y'}, 't', 1).flags).toContain('restrictive_license_needs_decision');
    expect(mapSource({...base, license: 'open_license:CC-BY-SA-4.0', url: 'https://x.org/y'}, 't', 1).flags).not.toContain('restrictive_license_needs_decision');
  });
  it('rejects non-https, bad dates, unknown licenses', () => {
    expect(() => mapSource({...base, url: 'http://www.planalto.gov.br/x'}, 't', 1)).toThrow('SOURCE_URL_NOT_HTTPS');
    expect(() => mapSource({...base, retrieved_at: '16/10/2026'}, 't', 1)).toThrow('SOURCE_DATE_INVALID');
    expect(() => classOf('proprietary')).toThrow('UNKNOWN_LICENSE');
  });
});

describe('batch packing', () => {
  const unit = (index: number, sources: number, bytes = 10_000) => ({index, sources, targets: 1, bytes});
  it('never exceeds 30 sources / 100 targets / byte budget; keeps topics whole and ordered', () => {
    const units = Array.from({length: 30}, (_, i) => unit(i, 3 + (i % 3)));
    const batches = packBatches(units);
    for (const b of batches) { expect(b.reduce((a, u) => a + u.sources, 0)).toBeLessThanOrEqual(30); expect(b.map(u => u.index)).toEqual([...b.map(u => u.index)].sort((a, c) => a - c)); }
    expect(batches.flat().map(u => u.index).sort((a, b) => a - b)).toEqual(Array.from({length: 30}, (_, i) => i));
    expect(batches.length).toBeGreaterThanOrEqual(Math.ceil(units.reduce((a, u) => a + u.sources, 0) / 30));
  });
  it('first-fit fills earlier batches with later small topics', () => {
    const b = packBatches([unit(0, 28), unit(1, 5), unit(2, 2)]);
    expect(b.map(x => x.map(u => u.index))).toEqual([[0, 2], [1]]);
  });
  it('byte budget splits batches and an oversize topic throws', () => {
    expect(packBatches([unit(0, 1, 800_000), unit(1, 1, 800_000)]).length).toBe(2);
    expect(() => packBatches([unit(0, 31)])).toThrow('TOPIC_EXCEEDS_BATCH_LIMITS');
    expect(() => packBatches([unit(0, 1, LIMITS.maxBytes)])).toThrow('TOPIC_EXCEEDS_BATCH_LIMITS');
  });
  it('target limit applies', () => {
    expect(packBatches(Array.from({length: 4}, (_, i) => ({index: i, sources: 1, targets: 60, bytes: 1})), {maxSources: 30, maxTargets: 100, maxBytes: 1e9, baseBytes: 0}).length).toBe(4);
  });
  it('estimates grow with excerpts', () => { expect(estimateTopicBytes([1000, 2000])).toBeGreaterThan(estimateTopicBytes([1000])); });
});

describe('manifest precheck', () => {
  const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
  const base = () => ({subject_id: id(1), expected_release_id: id(2), release_id: id(3), title: 't', rationale: 'r', topics: [], nodes: [{id: id(4), parent_id: null, title: 'raiz', position: 0, topic_revision_id: null}], sources: [], contents: [], adoptions: []});
  const theory = (payload: any) => ({id: id(10), revision_id: id(11), kind: 'theory', origin: 'ai_generated', expected_library_revision_id: id(12), payload, family_id: null, author_label: 'a', generation_metadata: {},
    alignments: [{topic_revision_id: id(13), role: 'teaches', objective_keys: ['k']}], sources: [{source_revision_id: id(14), locator: 'l'}], placements: [{node_id: id(4), purpose: 'theory'}]});
  it('accepts a valid manifest', () => { expect(precheckManifest(base()).ok).toBe(true); });
  it('INVALID_MANIFEST with the first issue', () => { const r: any = precheckManifest({...base(), nodes: []}); expect(r).toMatchObject({ok: false, code: 'INVALID_MANIFEST'}); expect(r.issue).toContain('nodes'); });
  it('UNSAFE_MARKUP', () => { expect((precheckManifest({...base(), contents: [theory({summary: 's', body_markdown: '<script>x</script>'})]}) as any).code).toBe('UNSAFE_MARKUP'); });
  it('BATCH_TOO_LARGE', () => { expect((precheckManifest({...base(), title: 'x'.repeat(2_100_000)}) as any).code).toBe('BATCH_TOO_LARGE'); });
  it('mirrors parseManifest', () => { expect(() => parseManifest({...base(), nodes: []})).toThrow(EditorialError); });
});

describe('review artifacts match the Claude profile in agent-review.ts', () => {
  let dir: string;
  beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'enrich-review-')); });
  afterEach(() => fs.rmSync(dir, {recursive: true, force: true}));
  const rid = '00000000-0000-4000-8000-0000000000a1', MODEL = 'claude-opus-5-5';

  function sources(): any { return [{id: '00000000-0000-4000-8000-0000000000b1', revision_id: '00000000-0000-4000-8000-0000000000b2', key: 'k', title: 't', kind: 'law', excerpt: 'texto da lei', locator: 'art. 1º', rights_notes: 'n'}]; }
  it('register/report/raw shapes are accepted by AgentReviewValidator (claude profile)', async () => {
    const sid = '00000000-0000-4000-8000-0000000000b2';
    const manifest: any = {subject_id: '00000000-0000-4000-8000-000000000001', expected_release_id: '00000000-0000-4000-8000-000000000002', release_id: '00000000-0000-4000-8000-000000000003', title: 't', rationale: 'r',
      topics: [], nodes: [{id: '00000000-0000-4000-8000-000000000004', parent_id: null, title: 'raiz', position: 0, topic_revision_id: null}], sources: sources(),
      contents: [{id: '00000000-0000-4000-8000-0000000000a0', revision_id: rid, kind: 'theory', origin: 'ai_generated', expected_library_revision_id: null, payload: {summary: 's', body_markdown: 'corpo'}, family_id: null,
        author_label: honestAuthorLabel('x', 'claude-sonnet-5-5'), generation_metadata: rebuildMetadata({priorRevisionId: rid, priorMetadata: {}, authorModel: 'claude-sonnet-5-5', authorOutputSha256: 'a', reviewerModel: MODEL, newSourceRevisionIds: [sid]}),
        alignments: [{topic_revision_id: '00000000-0000-4000-8000-0000000000c1', role: 'teaches', objective_keys: ['k']}], sources: [{source_revision_id: sid, locator: 'art. 1º'}],
        placements: [{node_id: '00000000-0000-4000-8000-000000000004', purpose: 'theory'}]}], adoptions: []};
    fs.mkdirSync(path.join(dir, 'manifests')); fs.mkdirSync(path.join(dir, 'rubric')); fs.mkdirSync(path.join(dir, 'review-raw')); fs.mkdirSync(path.join(dir, 'review-files'));
    fs.writeFileSync(path.join(dir, 'manifests/batch-01.json'), JSON.stringify(manifest));
    const parsed = parseManifest(manifest), content = {revision_id: rid, item_id: manifest.contents[0].id, kind: 'theory', family_id: null, payload: manifest.contents[0].payload, author_label: manifest.contents[0].author_label,
      generation_metadata: manifest.contents[0].generation_metadata, origin: 'ai_generated', alignments: [], sources: [{revision_id: sid, checksum_kind: 'excerpt_utf8_sha256', checksum: sha('texto da lei'), excerpt: 'texto da lei', content_locator: 'art. 1º'}]};
    const packet: any = {policy: 'p', batch_id: 'b', batch_version: 1, manifest_hash: digest(parsed), subject_id: manifest.subject_id, expected_release_id: manifest.expected_release_id, release_id: manifest.release_id,
      topics: [], content: [content], nodes: manifest.nodes, adoptions: [], changed_revision_ids: [rid], validation_revision_ids: [rid], new_topic_revision_ids: [], coverage: [], grounding: true, carried_validation: []};
    const rubric = '# rubrica\n'; fs.writeFileSync(path.join(dir, 'rubric/theory-source-rubric-v1.md'), rubric);
    const reviewer = reviewerBlock(MODEL, sha(rubric));
    const hash = digest(content);
    const raw = JSON.stringify({self_reported_model: MODEL, packet_hash: digest(packet), manifest_hash: packet.manifest_hash, revision_outcomes: [{revision_id: rid, decision: 'pass', reviewed_packet_content_hash: hash, findings: []}]});
    expect(parseRawReview(raw).revision_outcomes).toHaveLength(1);
    fs.writeFileSync(path.join(dir, 'review-raw/batch-01.r1.json'), raw);
    const report = JSON.stringify(buildReviewReport(packet, reviewer, [{revision_id: rid}]), null, 2) + '\n';
    fs.writeFileSync(path.join(dir, 'review-files/batch-01.json'), report);
    const entry = buildRegistryEntry({file: 'manifests/batch-01.json', packet, batchId: 'b', version: 1, reviewer, rawFile: 'review-raw/batch-01.r1.json', rawText: raw, reviewFile: 'review-files/batch-01.json', reviewText: report, reason: 'ok', contentHashes: {[rid]: hash}});
    const registry = upsertRegistry(null, entry);
    expect(registry).toMatchObject({schema_version: 3, overall: 'pass'}); expect('model' in registry).toBe(false);
    expect(upsertRegistry(registry, {...entry, packet_hash: 'zz'}).manifests).toHaveLength(1); // upsert by manifest_hash, never duplicated
    fs.writeFileSync(path.join(dir, 'review-registry.json'), JSON.stringify(registry));
    const v = new AgentReviewValidator(dir, path.join(dir, 'review-registry.json'), {kind: 'claude-code-subagent', provider: 'claude-code-subagent', model: MODEL});
    const out: any = await v.validate(packet);
    expect(out.result.decision).toBe('pass');
    expect(out.result.items[0]).toMatchObject({revision_id: rid, decision: 'pass', answer: null});
    // a changed packet is refused as a fail receipt, never thrown
    const bad: any = await v.validate({...packet, grounding: false, batch_id: 'other', content: [{...content, payload: {summary: 'x', body_markdown: 'y'}}]});
    expect(bad.result.decision).toBe('fail'); expect(bad.result.reason).toMatch(/^ARTIFACT_MISMATCH:/);
  });
  it('rejects raw output without a claude model or with failed shape', () => {
    expect(() => parseRawReview('{')).toThrow('RAW_NOT_JSON');
    expect(() => parseRawReview(JSON.stringify({self_reported_model: 'gpt-6.1-sol', packet_hash: 'a', manifest_hash: 'b', revision_outcomes: []}))).toThrow('RAW_MODEL_INVALID');
    expect(() => parseRawReview(JSON.stringify({self_reported_model: MODEL, packet_hash: 'a', manifest_hash: 'b', revision_outcomes: [{revision_id: 'x', decision: 'maybe', reviewed_packet_content_hash: 'h'}]}))).toThrow('RAW_OUTCOME_INVALID');
  });
});

describe('environment, paths and CLI helpers', () => {
  it('child env is explicit, absolute and under this worktree; profile only with a model', () => {
    const out = path.join(root, 'supabase/study-content/cgu-source-enrichment-20261016'), envFile = path.join(root, '.env.study-development');
    const e = childEnv({out, envFile, model: 'claude-opus-5-5'});
    expect(e).toMatchObject({STUDY_ENV_FILE: envFile, STUDY_VALIDATOR: 'local_review', STUDY_ALLOW_LOCAL_REVIEW: 'true', STUDY_REVIEW_APPROVAL: path.join(out, 'review-registry.json'), STUDY_AUTHOR_ROOT: out,
      STUDY_REVIEW_PROFILE: 'claude-code-subagent', STUDY_REVIEW_MODEL: 'claude-opus-5-5'});
    expect('STUDY_REVIEW_PROFILE' in childEnv({out, envFile})).toBe(false);
    expect(Object.keys(e).some(k => /ANTHROPIC|VOYAGE|SERVICE_ROLE/i.test(k))).toBe(false);
    expect(() => childEnv({out: '/elsewhere/out', envFile})).toThrow('ENV_PATH_NOT_UNDER_THIS_WORKTREE');
  });
  it('parseArgs handles flags and positionals', () => {
    const {cmd, ctx} = parseArgs(['build', '2', '--exclude', '22,23', '--execute', '--review-model', 'claude-opus-5-5']);
    expect(cmd).toBe('build'); expect(ctx.positional).toEqual(['2']); expect(ctx.flags).toMatchObject({exclude: '22,23', execute: true}); expect(ctx.reviewModel).toBe('claude-opus-5-5');
  });
  it('slugify and ps env key parsing', () => {
    expect(slugify('Orquestração de Contêineres (Kubernetes)')).toBe('orquestracao-de-conteineres-kubernetes');
    expect(parsePsEnv('PORT=3000 NODE_ENV=production SOME_KEY=abc')).toEqual(['PORT', 'NODE_ENV', 'SOME_KEY']);
  });
  it('loadPacks refuses an incomplete directory', () => {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), 'packs-'));
    try { expect(() => loadPacks(d)).toThrow('PACK_MISSING'); } finally { fs.rmSync(d, {recursive: true, force: true}); }
  });
});

describe('index_cgu_incremental argument contract', () => {
  it('requires --output-dir', () => {
    expect(() => parseIndexArgs(['--execute-local-index'])).toThrow('OUTPUT_DIR_REQUIRED');
    expect(() => parseIndexArgs(['--execute-local-index', '--output-dir'])).toThrow('OUTPUT_DIR_REQUIRED');
    expect(() => parseIndexArgs([])).toThrow('EXPLICIT_LOCAL_INDEX_REQUIRED');
  });
  it('accepts a new folder under the repo, refuses the DEC-STUDY-012 folder and outside paths', () => {
    expect(parseIndexArgs(['--execute-local-index', '--output-dir', 'supabase/study-content/cgu-source-enrichment-20261016/index']).directory).toBe(path.join(root, 'supabase/study-content/cgu-source-enrichment-20261016/index'));
    expect(() => parseIndexArgs(['--execute-local-index', '--output-dir', LEGACY_OUTPUT])).toThrow('OUTPUT_DIR_MUST_BE_NEW_FOLDER_UNDER_REPO');
    expect(() => parseIndexArgs(['--execute-local-index', '--output-dir', '/tmp/x'])).toThrow('OUTPUT_DIR_MUST_BE_NEW_FOLDER_UNDER_REPO');
  });
  it('legacy folder only with --legacy-output, never combined', () => {
    expect(parseIndexArgs(['--execute-local-index', '--legacy-output']).directory).toBe(path.join(root, LEGACY_OUTPUT));
    expect(() => parseIndexArgs(['--execute-local-index', '--legacy-output', '--output-dir', 'x'])).toThrow('OUTPUT_DIR_AND_LEGACY_CONFLICT');
    expect(() => parseIndexArgs(['--execute-local-index', '--bogus'])).toThrow('UNKNOWN_ARGUMENT');
  });
});
