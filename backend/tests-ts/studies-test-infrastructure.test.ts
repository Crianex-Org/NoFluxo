import fs from 'node:fs';
import path from 'node:path';
// eslint-disable-next-line @typescript-eslint/no-var-requires
const yaml = require('js-yaml');
const root = path.resolve(__dirname, '../..');
const ci = yaml.load(fs.readFileSync(path.join(root, '.github/workflows/pipelineCI.yml'), 'utf8'));
const stepsText = (job: any) => job.steps.map((s: any) => s.run ?? '').join('\n');
describe('study regression suites remain enforceable on clean CI runners', () => {
  test('SQL, editorial and content changes trigger real integration tests on PRs', () => {
    const filters = yaml.load(ci.jobs.changes.steps.find((s: any) => s.id === 'filter').with.filters);
    for (const pattern of ['backend/**', 'supabase/migrations/*_study*.sql', 'supabase/fixtures/studies/**', 'supabase/study-content/**', 'scripts/studies/**']) expect(filters.studies).toContain(pattern);
    expect(ci.jobs['testes-studies'].if).toContain("needs.changes.outputs.studies == 'true'");
    expect(ci.jobs['testes-studies'].env.STUDY_INTEGRATION).toBe('1');
    expect(ci.jobs['testes-studies']['continue-on-error']).toBeUndefined();
  });
  test('fresh local stack precedes fixtures, enrollment, Auth and complete test discovery', () => {
    const job = ci.jobs['testes-studies'];
    const commands = stepsText(job);
    const ordered = ['local_database.py', 'test_migration_chain.py', 'load_fixtures.py', 'setup_editorial.py', 'setup_learner.py', 'npm run test:studies'];
    expect(ordered.map(s => commands.indexOf(s))).toEqual([...ordered.map(s => commands.indexOf(s))].sort((a, b) => a - b));
    for (const s of ordered) expect(commands).toContain(s);
    expect(commands).toContain('test_*bootstrap.py');
    expect(commands).toContain('tsc --noEmit');
    expect(commands).not.toMatch(/db (push|reset)|--linked|secrets\./);
    for (const step of job.steps) expect(step['continue-on-error']).toBeUndefined();
    const pkg = JSON.parse(fs.readFileSync(path.join(root, 'backend/package.json'), 'utf8'));
    // Discovery must pick up future study regression suites, rather than a frozen list.
    expect(pkg.scripts['test:studies']).toContain('studies-.*');
    expect(pkg.scripts['test:studies']).toContain('--runInBand');
  });
  test('Flutter changes activate analyzer and tests with public configuration only', () => {
    const filters = yaml.load(ci.jobs.changes.steps.find((s: any) => s.id === 'filter').with.filters);
    expect(filters.flutter).toContain('nofluxo_estudos/**');
    const job = ci.jobs['testes-flutter'];
    expect(job.if).toContain("needs.changes.outputs.flutter == 'true'");
    expect(stepsText(job)).toContain('cp .env.example .env');
    expect(stepsText(job)).toContain('flutter pub get --enforce-lockfile');
    expect(stepsText(job)).toContain('flutter analyze');
    expect(stepsText(job)).toContain('flutter test');
    expect(JSON.stringify(job)).not.toMatch(/secrets\.|STUDY_TEST_.*PASSWORD|SERVICE_ROLE/);
    expect(job['continue-on-error']).toBeUndefined();
  });
});
