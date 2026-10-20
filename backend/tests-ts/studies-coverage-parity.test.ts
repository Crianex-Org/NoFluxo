import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import {localPool} from '../src/services/studies/database';
import {CGU_BLUEPRINT} from '../src/services/studies/exam-blueprint';
import {CGU_SUBJECT_ID, OFFICIAL_COVERAGE_SQL, CoverageRow, evaluateOfficialCoverage, visibleModes} from '../src/services/studies/community';
import {applyOverlays, coverageRowsFromFinal, readOnly, readSnapshot} from '../../scripts/studies/export_content_bundle';
import {syntheticBlueprint, syntheticSnapshot} from '../../scripts/studies/ci/build_synthetic_bundle';

const rows = (over: Partial<CoverageRow> = {}): CoverageRow[] => CGU_BLUEPRINT.groups.flatMap(g => g.node_ids.map(node_id => ({node_id, questions: 20, theories: 1, ce_families: 20, ...over})));

describe('coverage gate: TypeScript evaluator', () => {
  test('requires the pinned subject, 20 questions and 1 theory per node, and CE families per group', () => {
    expect(evaluateOfficialCoverage(rows(), true).available).toBe(true);
    expect(evaluateOfficialCoverage(rows(), false).available).toBe(false); // not the CGU subject
    expect(evaluateOfficialCoverage(rows({questions: 19}), true).available).toBe(false);
    expect(evaluateOfficialCoverage(rows({theories: 0}), true).missing_topics).toBe(195);
    expect(evaluateOfficialCoverage(rows({ce_families: 0}), true).groups.map(g => g.available_families)).toEqual([0, 0, 0]);
  });
  test('a blueprint may lower the per-node minima (synthetic CI bundles only)', () => {
    const blueprint = {...syntheticBlueprint(), min_questions_per_node: 2, min_theories_per_node: 0};
    const few: CoverageRow[] = blueprint.groups[0].node_ids.map(node_id => ({node_id, questions: 2, theories: 0, ce_families: 15}));
    expect(evaluateOfficialCoverage(few, true, blueprint)).toMatchObject({available: true, missing_topics: 0});
    expect(evaluateOfficialCoverage(few, true, syntheticBlueprint()).available).toBe(false);
  });
  test('the service query takes release, publication modes and blueprint nodes as $1..$3', () => {
    expect(OFFICIAL_COVERAGE_SQL).toContain('resolve_adoptions($1)');
    expect(OFFICIAL_COVERAGE_SQL).toContain('m.mode=ANY($2::text[])');
    expect(OFFICIAL_COVERAGE_SQL).toContain('unnest($3::text[])');
    expect(CGU_SUBJECT_ID).toBe('0794dbc3-08d1-54f7-9c0c-3bd18a56a519');
  });
  test('the synthetic snapshot passes its own gate with the stated minima', () => {
    const final = applyOverlays(syntheticSnapshot(), {fixes: [], replacements: []});
    expect(evaluateOfficialCoverage(coverageRowsFromFinal(final, syntheticBlueprint()), true, syntheticBlueprint()).available).toBe(true);
  });
});

const local = process.env.STUDY_LOCAL_PARITY === '1' ? describe : describe.skip;
local('coverage: service SQL versus exporter rows versus the SQL twin (local database, read only)', () => {
  const root = path.resolve(__dirname, '../..');
  let pool: ReturnType<typeof localPool>;
  beforeAll(() => { pool = localPool(dotenv.parse(fs.readFileSync(path.join(root, '.env.study-development'))).STUDY_DATABASE_URL); });
  afterAll(async () => pool?.end());

  test('per-node counts from OFFICIAL_COVERAGE_SQL equal those computed over the exported final set', async () => {
    const { sqlRows, snapshot } = await readOnly(pool, async c => {
      const release = (await c.query('SELECT release_id FROM study.subject_heads WHERE subject_id=$1', [CGU_SUBJECT_ID])).rows[0].release_id;
      const nodes = CGU_BLUEPRINT.groups.flatMap(g => g.node_ids);
      return {sqlRows: (await c.query(OFFICIAL_COVERAGE_SQL, [release, visibleModes(true), nodes])).rows as CoverageRow[], snapshot: await readSnapshot(c, CGU_SUBJECT_ID)};
    });
    const tsRows = coverageRowsFromFinal(applyOverlays(snapshot, {fixes: [], replacements: []}), CGU_BLUEPRINT);
    expect(tsRows).toHaveLength(195);
    const byNode = (a: CoverageRow, b: CoverageRow) => (a.node_id < b.node_id ? -1 : 1);
    expect([...tsRows].sort(byNode)).toEqual(sqlRows.map(r => ({node_id: r.node_id, questions: r.questions, theories: r.theories, ce_families: r.ce_families})).sort(byNode));
    expect(evaluateOfficialCoverage(sqlRows, true)).toMatchObject({available: true, missing_topics: 0});
  }, 120000);

  test('study.evaluate_official_coverage (migration 0021), when applied locally, agrees with the TypeScript evaluator', async () => {
    const result = await readOnly(pool, async c => {
      if (!(await c.query("SELECT to_regprocedure('study.evaluate_official_coverage(uuid,text[],jsonb)') f")).rows[0].f) return null;
      const release = (await c.query('SELECT release_id FROM study.subject_heads WHERE subject_id=$1', [CGU_SUBJECT_ID])).rows[0].release_id;
      const sql = (await c.query('SELECT study.evaluate_official_coverage($1,$2::text[],$3::jsonb) r', [release, visibleModes(true), JSON.stringify(CGU_BLUEPRINT)])).rows[0].r;
      const tsRows = (await c.query(OFFICIAL_COVERAGE_SQL, [release, visibleModes(true), CGU_BLUEPRINT.groups.flatMap(g => g.node_ids)])).rows as CoverageRow[];
      return {sql, ts: evaluateOfficialCoverage(tsRows, true)};
    });
    if (!result) return; // 0021 is not applied to the shared local database yet
    expect(result.sql).toMatchObject({available: result.ts.available, missing_topics: result.ts.missing_topics, topic_count: result.ts.topic_count, groups: result.ts.groups});
  }, 120000);
});
