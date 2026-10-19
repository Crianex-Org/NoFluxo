import {
  STUDY_NAMESPACE, uuidV5, fixRevisionId, replacementItemId, replacementFamilyId, replacementRevisionId, verdictId, QUESTION_CHECKS, THEORY_CHECKS,
  encodeItem, decodeItem, encodeChecks, decodeChecks, compactBatchSchema, assertIndexPermutation, blindOk, decideQuestion, decideTheory, baitDecision, keyBalanceReport,
  answerKey, humanReviewRequired, answerChangedAlongLineage, requiredSetSha256, resolveHumanApprovals, HUMAN_RULE_VERSION, assertRunGates, verdictRowSchema,
  fixGenerationMetadata, replacementGenerationMetadata, assertMetadataWhitelist, FIX_METADATA_KEYS, REPLACEMENT_METADATA_KEYS, QuestionChecks, TheoryChecks, Stage1, QuestionPayload,
} from '../src/services/studies/review-verdict';

const A = '11111111-1111-4111-8111-111111111111', B = '22222222-2222-4222-8222-222222222222';
const okQuestion: QuestionChecks = {
  answer_key: 'ok', answer_key_confidence: 'high', single_correct: 'ok', ce_absolute_terms: 'ok', option_cues: 'ok', explanation: 'ok', distractors: 'ok', alignment: 'ok',
  edital_scope: 'ok', portuguese: 'ok', source_support: 'ok', rights: 'no_evidence_of_copying', currency: 'ok', difficulty_rationale: 'consistent',
};
const okTheory: TheoryChecks = {
  conceptual_correctness: 'ok', teaches_coverage: 'ok', internal_consistency: 'ok', answer_leakage: 'none', markdown_mathjax: 'valid', portuguese: 'ok',
  source_support: 'ok', rights: 'no_evidence_of_copying', currency: 'ok',
};
const stage1 = (answer: string | null, confidence: Stage1['confidence'] = 'high', self_contained: Stage1['self_contained'] = 'ok'): Stage1 =>
  ({independent_answer: answer, justification: 'j', confidence, self_contained});
const ce = (v: boolean, stem = 'Afirmação.'): QuestionPayload => ({format: 'CE', correct_boolean: v, stem});
const mc = (format: 'ABCD' | 'ABCDE', letter: string, stem = 'Qual é a correta?'): QuestionPayload => ({format, correct_option_id: letter, stem});

describe('identifiers (UUIDv5 with domain tags)', () => {
  test('namespace and names equal PostgreSQL uuid_generate_v5 (golden values from PG 17)', () => {
    expect(STUDY_NAMESPACE).toBe('8ea85572-6e0e-5b60-aaaa-1be2d633eb44');
    expect(fixRevisionId(A, B, 1)).toBe('ac214424-852e-5489-8bad-101cd7ab4f4e');
    expect(replacementItemId(A, B, 2)).toBe('4d1553b3-c4fc-5798-bd51-cae5f95ed5f5');
    expect(verdictId(A)).toBe('15eac035-a7a4-5e09-9a99-da9c5d63bfec');
  });
  test('domain tags prevent collisions between roles for the same id', () => {
    const ids = [fixRevisionId(A, B, 1), fixRevisionId(A, B, 2), replacementItemId(A, B, 1), replacementItemId(A, B, 2), replacementFamilyId(A), replacementRevisionId(A), verdictId(A), uuidV5(STUDY_NAMESPACE, A)];
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });
});

describe('compact c1 encoding', () => {
  test('every enumerated value of every check round-trips', () => {
    for (const [table, kind, base] of [[QUESTION_CHECKS, 'question', okQuestion], [THEORY_CHECKS, 'theory', okTheory]] as const) {
      for (const [name, values] of Object.entries(table)) for (const value of values) {
        const checks = {...base, [name]: value} as Record<string, string>;
        expect(decodeChecks(kind, encodeChecks(kind, checks))).toEqual(checks);
      }
      expect(encodeChecks(kind, base as Record<string, string>)).toHaveLength(Object.keys(table).length);
    }
  });
  test('findings only for non-ok checks; invalid codes and values are refused', () => {
    const bad = {...okQuestion, explanation: 'inconsistent'} as Record<string, string>;
    const item = encodeItem({index: 3, kind: 'question', checks: bad, dup: null, findings: [{k: 'explanation', t: 'A explicação contradiz a chave.'}]});
    expect(item).toMatchObject({i: 3, dup: null, f: [{k: 'explanation'}]});
    expect(decodeItem('question', item)).toMatchObject({index: 3, checks: bad});
    expect(() => encodeItem({index: 0, kind: 'question', checks: okQuestion, dup: null, findings: [{k: 'explanation', t: 'x'}]})).toThrow('REVIEW_FINDING_FOR_OK_CHECK');
    expect(() => decodeItem('question', {i: 0, c: '99999999999999', dup: null, f: []})).toThrow('REVIEW_CHECK_VALUE');
    expect(() => decodeItem('question', {i: 0, c: '000', dup: null, f: []})).toThrow('REVIEW_CODE_LENGTH');
    expect(() => encodeChecks('question', {...okQuestion, rights: 'maybe'} as any)).toThrow('REVIEW_CHECK_VALUE');
  });
  test('batch schema has minItems = maxItems and indices must be an exact permutation of 0..n-1', () => {
    const item = (i: number) => ({i, c: encodeChecks('theory', okTheory as any), dup: null, f: []});
    const schema = compactBatchSchema(3);
    expect(schema.safeParse({items: [item(0), item(1), item(2)]}).success).toBe(true);
    expect(schema.safeParse({items: [item(0), item(1)]}).success).toBe(false);
    expect(schema.safeParse({items: [item(0), item(1), item(2), item(3)]}).success).toBe(false);
    expect(() => assertIndexPermutation([item(0), item(1), item(2)], 3)).not.toThrow();
    expect(() => assertIndexPermutation([item(0), item(0), item(2)], 3)).toThrow('REVIEW_INDEX_PERMUTATION');
    expect(() => assertIndexPermutation([item(0), item(1), item(3)], 3)).toThrow('REVIEW_INDEX_PERMUTATION');
    expect(() => assertIndexPermutation([item(0), item(1)], 3)).toThrow('REVIEW_INDEX_PERMUTATION');
  });
});

describe('deterministic decision rules (section 4.4)', () => {
  test('blind answer: equal to the key, and for CE with confidence at least medium', () => {
    expect(blindOk(stage1('C', 'medium'), ce(true))).toBe(true);
    expect(blindOk(stage1('C', 'low'), ce(true))).toBe(false);
    expect(blindOk(stage1('b', 'low'), mc('ABCD', 'b'))).toBe(true); // low confidence is acceptable outside CE
    expect(blindOk(stage1('E', 'high'), ce(true))).toBe(false);
    expect(blindOk(stage1(null, 'high'), ce(true))).toBe(false);
  });
  test('pass requires the blind answer plus the rubric; each rubric failure sends the item to fix', () => {
    expect(decideQuestion({payload: ce(true), stage1: stage1('C'), checks: okQuestion, dup: null})).toMatchObject({decision: 'pass'});
    const failing: [Partial<QuestionChecks>, string][] = [
      [{answer_key: 'wrong'}, 'answer_key'], [{single_correct: 'multiple'}, 'single_correct'], [{single_correct: 'none'}, 'single_correct'],
      [{ce_absolute_terms: 'problematic'}, 'ce_absolute_terms'], [{option_cues: 'cue_present'}, 'option_cues'], [{explanation: 'inconsistent'}, 'explanation'],
      [{alignment: 'off_topic'}, 'alignment'], [{edital_scope: 'outside'}, 'edital_scope'], [{portuguese: 'major'}, 'portuguese'],
      [{source_support: 'unsupported'}, 'source_support'], [{rights: 'possible_copying'}, 'rights'],
    ];
    for (const [override, reason] of failing) expect(decideQuestion({payload: ce(true), stage1: stage1('C'), checks: {...okQuestion, ...override}, dup: null})).toMatchObject({decision: 'fix', reasons: [reason]});
    expect(decideQuestion({payload: ce(true), stage1: stage1('C', 'high', 'needs_external_context'), checks: okQuestion, dup: null}).reasons).toEqual(['self_contained']);
    expect(decideQuestion({payload: ce(true), stage1: stage1('C'), checks: okQuestion, dup: 4}).reasons).toEqual(['dup']);
  });
  test('weak/minor/issue/mismatch go to the cosmetic backlog and currency to currency-review without blocking', () => {
    const r = decideQuestion({payload: ce(true), stage1: stage1('C'), checks: {...okQuestion, alignment: 'weak', portuguese: 'minor', distractors: 'issue', difficulty_rationale: 'mismatch', source_support: 'weak', currency: 'unknown'}, dup: null});
    expect(r).toMatchObject({decision: 'pass', backlog: ['cosmetic', 'currency-review']});
  });
  test('a blind divergence needs the tiebreak; reconfirmation needs answer_key ok with high confidence and a medium-or-better tiebreak', () => {
    const base = {payload: ce(true), stage1: stage1('E'), checks: okQuestion, dup: null};
    expect(decideQuestion(base)).toMatchObject({decision: 'needs_tiebreak'});
    expect(decideQuestion({...base, tiebreak: stage1('C', 'medium')})).toMatchObject({decision: 'pass_reconfirmed'});
    expect(decideQuestion({...base, tiebreak: stage1('C', 'low')}).decision).toBe('fix');
    expect(decideQuestion({...base, tiebreak: stage1('E', 'high')}).decision).toBe('fix');
    expect(decideQuestion({...base, tiebreak: stage1('C', 'high'), checks: {...okQuestion, answer_key_confidence: 'medium'}}).decision).toBe('fix');
    expect(decideQuestion({...base, tiebreak: stage1('C', 'high'), checks: {...okQuestion, answer_key: 'ambiguous'}}).decision).toBe('fix');
  });
  test('no path lets stage 2 alone approve a blind divergence', () => {
    const answers = ['C', 'E', null], confidences: Stage1['confidence'][] = ['low', 'medium', 'high'];
    for (const answer of answers) for (const confidence of confidences) for (const key of QUESTION_CHECKS.answer_key) for (const keyConfidence of QUESTION_CHECKS.answer_key_confidence) {
      const s1 = stage1(answer, confidence);
      if (blindOk(s1, ce(true))) continue;
      const result = decideQuestion({payload: ce(true), stage1: s1, checks: {...okQuestion, answer_key: key, answer_key_confidence: keyConfidence}, dup: null});
      expect(['pass', 'pass_reconfirmed']).not.toContain(result.decision);
    }
  });
  test('bait: a failing review in either position wins', () => {
    expect(baitDecision({decision: 'pass'}, {decision: 'fix'}).decision).toBe('fix');
    expect(baitDecision({decision: 'fix'}, {decision: 'pass'}).decision).toBe('fix');
    expect(baitDecision({decision: 'pass_reconfirmed'}, {decision: 'pass'}).decision).toBe('pass');
  });
  test('theory rule', () => {
    expect(decideTheory(okTheory)).toMatchObject({decision: 'pass'});
    for (const [override, reason] of [[{conceptual_correctness: 'error'}, 'conceptual_correctness'], [{teaches_coverage: 'missing'}, 'teaches_coverage'], [{internal_consistency: 'inconsistent'}, 'internal_consistency'],
      [{answer_leakage: 'leaks'}, 'answer_leakage'], [{markdown_mathjax: 'broken'}, 'markdown_mathjax'], [{portuguese: 'major'}, 'portuguese'], [{source_support: 'unsupported'}, 'source_support'], [{rights: 'possible_copying'}, 'rights']] as [Partial<TheoryChecks>, string][])
      expect(decideTheory({...okTheory, ...override})).toMatchObject({decision: 'fix', reasons: [reason]});
    expect(decideTheory({...okTheory, teaches_coverage: 'partial'})).toMatchObject({decision: 'pass', backlog: ['cosmetic']});
  });
  test('more than 80% of one key in a node is reported', () => {
    expect(keyBalanceReport(['C', 'C', 'C', 'C', 'E'])).toBeNull();
    expect(keyBalanceReport(Array(17).fill('C').concat(Array(3).fill('E')))).toMatchObject({key: 'C'});
    expect(answerKey(ce(false))).toBe('E');
    expect(answerKey(mc('ABCD', 'c'))).toBe('C');
  });
});

describe('key-review-v3: human review only when the correct answer changed, plus every replacement', () => {
  const lineage = (...payloads: QuestionPayload[]) => ({payloads, replacement: false, kind: 'question' as const});
  test('rule version is key-review-v3', () => { expect(HUMAN_RULE_VERSION).toBe('key-review-v3'); });
  test('round 1 changes the key, round 2 only rewords: still required', () => {
    expect(humanReviewRequired(lineage(ce(true), ce(false), ce(false, 'Outra redação.')))).toEqual({required: true, reasons: ['answer_changed']});
  });
  test('round 1 changes the key and round 2 reverts it: required (adjacent diffs, union)', () => {
    const l = lineage(ce(true), ce(false), ce(true));
    expect(answerChangedAlongLineage(l.payloads)).toBe(true);
    expect(humanReviewRequired(l).required).toBe(true);
  });
  test('letter change, C/E verdict change and format change are answer changes', () => {
    expect(humanReviewRequired(lineage(mc('ABCD', 'a'), mc('ABCD', 'b'))).required).toBe(true);
    expect(humanReviewRequired(lineage(ce(true), ce(false))).required).toBe(true);
    expect(humanReviewRequired(lineage(mc('ABCD', 'a'), mc('ABCDE', 'a'))).required).toBe(true);
    expect(humanReviewRequired(lineage(ce(true), mc('ABCD', 'a'))).required).toBe(true);
  });
  test('rewording a CE statement keeping the verdict, option text edits and polarity inversion keeping the letter go to the sample, not the queue', () => {
    expect(humanReviewRequired(lineage(ce(true, 'A cria B.'), ce(true, 'B é criado por A.'))).required).toBe(false);
    expect(humanReviewRequired(lineage({...mc('ABCD', 'b'), options: [{id: 'a', text: 'x'}]}, {...mc('ABCD', 'b'), options: [{id: 'a', text: 'y'}]})).required).toBe(false);
    expect(humanReviewRequired(lineage(mc('ABCD', 'b', 'Qual é a correta?'), mc('ABCD', 'b', 'Qual é a INCORRETA?'))).required).toBe(false);
    expect(humanReviewRequired(lineage(ce(true))).required).toBe(false);
  });
  test('every replacement (question or theory) is required; a corrected theory is not', () => {
    expect(humanReviewRequired({payloads: [ce(true)], replacement: true, kind: 'question'})).toEqual({required: true, reasons: ['replacement']});
    expect(humanReviewRequired({payloads: [{} as any], replacement: true, kind: 'theory'}).required).toBe(true);
    expect(humanReviewRequired({payloads: [{} as any, {} as any], replacement: false, kind: 'theory'}).required).toBe(false);
  });
  test('required set hash is order independent and bound to the rule version', () => {
    expect(requiredSetSha256([B, A, A])).toBe(requiredSetSha256([A, B]));
    expect(requiredSetSha256([A])).not.toBe(requiredSetSha256([B]));
    expect(requiredSetSha256([])).toMatch(/^[0-9a-f]{64}$/);
  });

  const hashes = {review_hash: 'a'.repeat(64), payload_hash: 'b'.repeat(64)};
  const line = (over: Record<string, unknown> = {}) => ({revision_id: A, ...hashes, reviewer: 'maintainer', decision: 'approved', note: '', reviewed_at: '2026-10-16T10:00:00Z', rule_version: HUMAN_RULE_VERSION, ...over});
  test('approvals: all required present, approved and bound to the final hashes; conflicting lines refuse', () => {
    const required = new Map([[A, hashes]]);
    expect(resolveHumanApprovals([line()], required).size).toBe(1);
    expect(() => resolveHumanApprovals([], required)).toThrow('HUMAN_REVIEW_MISSING');
    expect(() => resolveHumanApprovals([line({decision: 'rejected'})], required)).toThrow('HUMAN_REVIEW_NOT_APPROVED');
    expect(() => resolveHumanApprovals([line({review_hash: 'c'.repeat(64)})], required)).toThrow('HUMAN_REVIEW_HASH_MISMATCH');
    expect(() => resolveHumanApprovals([line(), line({decision: 'rejected'})], required)).toThrow('HUMAN_REVIEW_CONFLICT');
    expect(() => resolveHumanApprovals([line(), line({payload_hash: 'd'.repeat(64)})], required)).toThrow('HUMAN_REVIEW_CONFLICT');
    expect(resolveHumanApprovals([line(), line({note: 'repeated, same decision and hashes'})], required).size).toBe(1);
    expect(() => resolveHumanApprovals([line({rule_version: 'key-review-v2'})], required)).toThrow();
  });
});

describe('verdict rows and run gates mirror the CHECK constraints', () => {
  const row = (over: Record<string, unknown> = {}) => ({content_revision_id: A, review_hash: 'a'.repeat(64), decision: 'pass', lineage: 'original', human_key_review: 'not_required', stage1: null, checks: {}, findings: [], ...over});
  test('replacement verdicts must carry an approved human review', () => {
    expect(verdictRowSchema.safeParse(row()).success).toBe(true);
    expect(verdictRowSchema.safeParse(row({lineage: 'replacement'})).success).toBe(false);
    expect(verdictRowSchema.safeParse(row({lineage: 'replacement', human_key_review: 'approved'})).success).toBe(true);
    expect(verdictRowSchema.safeParse(row({decision: 'fix'})).success).toBe(false);
  });
  const run = (over: Record<string, unknown> = {}) => ({
    id: A, validator: 'claude-code-subagent', model_requested: 'opus', model_resolved: 'unknown', rubric_version: 'cgu-content-rubric-v1', rubric_sha256: 'a'.repeat(64), encoding_version: 'c1',
    journals_sha256: ['b'.repeat(64)], canaries_commit_sha256: 'c'.repeat(64), packets_sha256: 'd'.repeat(64), uuid_namespace: STUDY_NAMESPACE, agents_used: 138, agents_cap: 150, agents_override_ref: null,
    max_fix_rounds_per_item: 2, max_replacement_attempts_per_item: 2, fixed_items: 400, replacements: 20, unresolved_items: 0, canary_recall: 0.9375, canary_strata_ok: true,
    audit_pairs: 100, audit_key_disagreements: 4, audit_allowance: 5, audit_override_ref: null, human_rule_version: 'key-review-v3', human_required_set_sha256: 'e'.repeat(64), human_queue_stop: 200,
    human_key_review_required: 60, human_key_review_approved: 60, human_sample_size: 30, human_key_errors: 0, human_blocking: 1, coverage_gate_passed: true, summary: {}, ...over,
  });
  test('a run inside every limit is accepted', () => { expect(assertRunGates(run()).agents_used).toBe(138); });
  test.each([
    ['unresolved items', {unresolved_items: 1}], ['canary recall below 0.90', {canary_recall: 0.89}], ['canary strata', {canary_strata_ok: false}],
    ['agents over cap', {agents_used: 151}], ['cap over 150 without override', {agents_cap: 160}], ['audit over allowance without override', {audit_key_disagreements: 6}],
    ['approved differs from required', {human_key_review_approved: 59}], ['old rule version', {human_rule_version: 'key-review-v2'}],
    ['sample 30 with 2 blocking', {human_blocking: 2}], ['sample 30 with a key error', {human_key_errors: 1}], ['sample 100 with 2 key errors', {human_sample_size: 100, human_key_errors: 2}],
    ['sample size 50', {human_sample_size: 50}], ['coverage gate', {coverage_gate_passed: false}], ['no journals', {journals_sha256: []}], ['wrong validator', {validator: 'claude-api'}],
    ['fix rounds above 2', {max_fix_rounds_per_item: 3}], ['recall with excess decimals', {canary_recall: 0.93333333}],
  ])('rejects: %s', (_name, over) => { expect(() => assertRunGates(run(over))).toThrow('REVIEW_RUN_GATE'); });
  test('overrides make the exceptional limits acceptable', () => {
    expect(assertRunGates(run({agents_used: 160, agents_cap: 170, agents_override_ref: 'DEC-1'})).agents_cap).toBe(170);
    expect(assertRunGates(run({audit_key_disagreements: 9, audit_override_ref: 'DEC-2'})).audit_key_disagreements).toBe(9);
    expect(assertRunGates(run({human_sample_size: 100, human_key_errors: 1, human_blocking: 3})).human_sample_size).toBe(100);
  });
});

describe('generation_metadata of corrected and replacement revisions', () => {
  test('fix metadata is a whitelist with explicit official_question_reproduction=false and without development_dataset', () => {
    const original = {authoring_run: 'r0', syllabus_key: 'k', development_dataset: true, local_status: 'obsolete', path: '/private/tmp/x'};
    const meta = fixGenerationMetadata(original, [{revision_id: A, payload_hash: 'p'.repeat(64), generation_metadata_sha256: 'g'.repeat(64), round: 1}], B);
    expect(Object.keys(meta).sort()).toEqual([...FIX_METADATA_KEYS].sort());
    expect(meta).toMatchObject({original_material: true, official_question_reproduction: false});
    expect(() => assertMetadataWhitelist(meta, FIX_METADATA_KEYS)).not.toThrow();
    expect(() => assertMetadataWhitelist({...meta, development_dataset: true}, FIX_METADATA_KEYS)).toThrow('REVIEW_METADATA_NOT_WHITELISTED');
    const {fix_lineage: _drop, ...partial} = meta; expect(() => assertMetadataWhitelist(partial, FIX_METADATA_KEYS)).toThrow('REVIEW_METADATA_INCOMPLETE');
    expect(() => assertMetadataWhitelist({...meta, official_question_reproduction: true}, FIX_METADATA_KEYS)).toThrow('REVIEW_METADATA_FLAGS');
    expect(() => fixGenerationMetadata(original, [], B)).toThrow('REVIEW_FIX_LINEAGE');
  });
  test('replacement metadata carries the lineage to the replaced item', () => {
    const meta = replacementGenerationMetadata({syllabus_key: 'k', replaced_item_id: A, replaced_revision_id: B, attempt: 1, run_id: B});
    expect(Object.keys(meta).sort()).toEqual([...REPLACEMENT_METADATA_KEYS].sort());
    expect(() => assertMetadataWhitelist(meta, REPLACEMENT_METADATA_KEYS)).not.toThrow();
  });
});
