import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import {randomBytes, randomUUID} from 'node:crypto';
import {Pool, PoolClient} from 'pg';
import {localPool, transaction} from '../src/services/studies/database';
import {Manifest, sha} from '../src/services/studies/contracts';
import {EditorialService} from '../src/services/studies/editorial';
import {LocalTestValidator, Validator} from '../src/services/studies/validator';
import {LearnerService} from '../src/services/studies/learner';
import {StudyCommunity} from '../src/services/studies/community';
import {CGU_BLUEPRINT} from '../src/services/studies/exam-blueprint';

const integration = process.env.STUDY_INTEGRATION === '1' ? describe : describe.skip;
const timeout = 60000;
const syntheticValidator: Validator = {
  provider: 'independent-exam-regression-fixture', model: 'synthetic-only', mode: 'semantic',
  reserveMicrousd: () => 0, validate: packet => new LocalTestValidator().validate(packet),
};

// Independent integration checks: never inspect hosted data, use Auth HTTP, or publish real CGU material.
// The runner must serialize this suite with the other PostgreSQL suites.
integration('independent final-choice exam revision regressions', () => {
  let pool: Pool, community: StudyCommunity, learner: LearnerService;
  let subject: string, topic: string, user: string, other: string;

  beforeAll(async () => {
    const env = dotenv.parse(fs.readFileSync(path.resolve(__dirname, '../../.env.study-learner')));
    pool = localPool(env.STUDY_DATABASE_URL);
    const node = randomUUID(), release = randomUUID(); subject = randomUUID();
    let objective = '';
    await transaction(pool, async c => {
      const baseline = (await c.query(`SELECT r.id,r.objectives FROM study.topic_revisions r
        JOIN study.topics t ON t.id=r.topic_id WHERE t.slug='modelos-servico-nuvem'
        AND r.status='published' ORDER BY r.revision_no DESC LIMIT 1`)).rows[0];
      if (!baseline) throw new Error('LOCAL_SYNTHETIC_BASELINE_REQUIRED');
      topic = baseline.id; objective = baseline.objectives[0].key;
      await c.query(`INSERT INTO study.subjects(id,slug,title,kind,context)
        VALUES($1,$2,'Independent answer-revision fixture','concurso','{"test_fixture":true}')`,
      [subject, 'exam-revision-review-' + subject]);
      await c.query(`INSERT INTO study.curriculum_releases(id,subject_id,revision_no,title)
        VALUES($1,$2,1,'Synthetic exam revision baseline')`, [release, subject]);
      await c.query(`INSERT INTO study.curriculum_nodes(release_id,id,title,topic_revision_id)
        VALUES($1,$2,'Synthetic managed application',$3)`, [release, node, topic]);
      await c.query('SELECT study.publish_curriculum_release($1)', [release]);
      await c.query('INSERT INTO study.subject_heads VALUES($1,$2)', [subject, release]);
    });
    const key = 'study_test_' + randomBytes(32).toString('base64url');
    await pool.query(`INSERT INTO study.editorial_keys(secret_hash,label,subject_ids,capabilities,expires_at)
      VALUES($1,'Independent synthetic exam fixture',ARRAY[$2::uuid],
      ARRAY['read','read_library','stage','validate','publish','shared_write'],now()+interval '1 hour')`,
    [sha(key), subject]);
    const editor = new EditorialService(pool, randomBytes(48).toString('base64url'), syntheticValidator);
    const manifest = await editor.prepare(key, subject, 'Synthetic exam revision bank',
      'Controlled test fixture only; no provider validation or real CGU publication.') as Manifest;
    const source = {id: randomUUID(), revision_id: randomUUID(), key: 'exam-review-' + randomUUID(),
      title: 'Synthetic SaaS definition', kind: 'author_reference' as const,
      excerpt: 'Synthetic test definition: SaaS supplies a managed application. Used only for regression checks.',
      locator: 'Controlled original fixture', rights_notes: 'Synthetic authored test fixture'};
    manifest.sources = [source];
    for (let i = 0; i < 20; i++) manifest.contents.push({
      id: randomUUID(), revision_id: randomUUID(), kind: 'question', origin: 'human_authored',
      expected_library_revision_id: null, family_id: randomUUID(), family_label: 'Synthetic revision family ' + i,
      author_label: 'independent regression', generation_metadata: {test_fixture: true},
      payload: {format: 'CE', stem: 'Synthetic revision ' + i + ': SaaS supplies a managed application.',
        correct_boolean: true, explanation: 'Synthetic controlled definition only.', difficulty: 1,
        difficulty_rationale: 'Controlled direct definition.'},
      alignments: [{topic_revision_id: topic, role: 'primary', objective_keys: []},
        {topic_revision_id: topic, role: 'assesses', objective_keys: [objective]}],
      sources: [{source_revision_id: source.revision_id, locator: source.locator}],
      placements: [{node_id: node, purpose: 'guided'}],
    });
    manifest.contents.push({id: randomUUID(), revision_id: randomUUID(), kind: 'theory', origin: 'human_authored',
      expected_library_revision_id: null, family_id: null, author_label: 'independent regression',
      generation_metadata: {test_fixture: true},
      payload: {summary: 'Synthetic managed application', body_markdown: 'Synthetic: SaaS supplies a managed application.'},
      alignments: [{topic_revision_id: topic, role: 'teaches', objective_keys: [objective]}],
      sources: [{source_revision_id: source.revision_id, locator: source.locator}],
      placements: [{node_id: node, purpose: 'theory'}]});
    const batch: any = await editor.stage(key, manifest, 'exam-revision-test-' + randomUUID());
    await editor.validate(key, batch.id); await editor.publish(key, batch.id, 1);
    community = new StudyCommunity(pool, true, true); learner = new LearnerService(pool, true, true);
  }, timeout);

  beforeEach(async () => {
    user = randomUUID(); other = randomUUID();
    await transaction(pool, async c => {
      for (const id of [user, other]) await c.query('INSERT INTO auth.users(id,email) VALUES($1,$2)',
        [id, 'exam-revision-' + id + '@example.invalid']);
    });
  }, timeout);
  afterAll(async () => { await pool?.end(); }, timeout);

  async function paper(owner = user): Promise<any> {
    return community.createExam(owner, {event_id: randomUUID(), subject_id: subject, preset: 'infra_training_v1'});
  }
  async function progress(): Promise<any> {
    const p: any = await learner.progress(user, subject);
    return p.topics.find((t: any) => t.topic_revision_id === topic);
  }
  function observeQueries(before: (c: PoolClient, sql: string, params?: any[]) => Promise<void>): Pool {
    return {connect: async () => {
      const c = await pool.connect();
      return {release: () => c.release(), query: async (sql: string, params?: any[]) => {
        await before(c, sql, params); return c.query(sql, params);
      }} as unknown as PoolClient;
    }} as Pool;
  }

  test('two queued remote-device revisions cannot both supersede the same version', async () => {
    const exam = await paper(), slot = exam.slots[0], initial = randomUUID();
    await community.answerExam(user, exam.id, {event_id: initial, slot_id: slot.id, answer: false});
    const blocker = await pool.connect();
    let releaseBarrier!: () => void, arrived = 0;
    const bothAtLock = new Promise<void>(resolve => { releaseBarrier = resolve; });
    const observed = new StudyCommunity(observeQueries(async (_c, sql, params) => {
      if (sql.includes('pg_advisory_xact_lock') && params?.[0] === user) {
        arrived++; if (arrived === 2) releaseBarrier();
      }
    }), true, true);
    let calls: Promise<any>[] = [], barrierTimer: ReturnType<typeof setTimeout> | undefined;
    try {
      await blocker.query('BEGIN');
      await blocker.query('SELECT pg_advisory_xact_lock(hashtextextended($1,812041))', [user]);
      calls = [true, false].map(answer => observed.answerExam(user, exam.id,
        {event_id: randomUUID(), slot_id: slot.id, answer, expected_event_id: initial}));
      await Promise.race([bothAtLock, new Promise<never>((_resolve, reject) => {
        barrierTimer = setTimeout(() => reject(new Error('TWO_CALLS_DID_NOT_REACH_USER_LOCK')), 4500);
      })]); // Both transaction bodies reached the same lock before either answer is accepted.
      clearTimeout(barrierTimer);
      await blocker.query('COMMIT');
      const results = await Promise.allSettled(calls);
      expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(1);
      const rejected = results.filter(r => r.status === 'rejected') as PromiseRejectedResult[];
      expect(rejected).toHaveLength(1); expect(rejected[0].reason.message).toBe('EXAM_ANSWER_CONFLICT');
      const children = await pool.query('SELECT event_id FROM study.exam_answers WHERE supersedes_event_id=$1', [initial]);
      expect(children.rowCount).toBe(1);
    } finally { clearTimeout(barrierTimer); await blocker.query('ROLLBACK'); blocker.release(); await Promise.allSettled(calls); }
    await community.finishExam(user, exam.id);
  }, timeout);

  test('legacy retries and versioned retries preserve old immutable choices without resurrecting them', async () => {
    const exam = await paper(), slot = exam.slots[0];
    const first = {event_id: randomUUID(), slot_id: slot.id, answer: false};
    const second = {event_id: randomUUID(), slot_id: slot.id, answer: true, expected_event_id: first.event_id};
    const clear = {event_id: randomUUID(), slot_id: slot.id, answer: null, expected_event_id: second.event_id};
    await community.answerExam(user, exam.id, first); await community.answerExam(user, exam.id, second);
    await community.answerExam(user, exam.id, clear);
    await expect(community.answerExam(user, exam.id, {event_id: randomUUID(), slot_id: slot.id, answer: true}))
      .rejects.toThrow('EXAM_ANSWER_CONFLICT');
    await expect(community.answerExam(user, exam.id, {...first, answer: true})).rejects.toThrow('EVENT_CONFLICT');
    const finish: any = await community.finishExam(user, exam.id);
    expect(finish.slots[0]).toMatchObject({answer: null, event_id: clear.event_id});
    expect(finish.score).toEqual({correct: 0, total: 20, unanswered: 20});
    for (const event of [first, second, clear]) expect(await community.answerExam(user, exam.id, event))
      .toMatchObject({accepted: true, replayed: true});
    expect((await community.exam(user, exam.id) as any).slots[0]).toMatchObject({answer: null, event_id: clear.event_id});
    expect((await pool.query(`SELECT event_id,answer,supersedes_event_id FROM study.exam_answers
      WHERE slot_id=$1 ORDER BY accepted_seq`, [slot.id])).rows).toEqual([
      {event_id: first.event_id, answer: false, supersedes_event_id: null},
      {event_id: second.event_id, answer: true, supersedes_event_id: first.event_id},
      {event_id: clear.event_id, answer: null, supersedes_event_id: second.event_id},
    ]);
    await expect(pool.query('UPDATE study.exam_answers SET answer=answer WHERE event_id=$1', [first.event_id]))
      .rejects.toThrow('IMMUTABLE');
    await expect(pool.query('DELETE FROM study.exam_answers WHERE event_id=$1', [first.event_id])).rejects.toThrow('IMMUTABLE');
    expect(await progress()).toMatchObject({valid_attempts: 0, last10_correct: 0, mastered: false});
  }, timeout);

  test('ten corrected final choices count ten events, not twenty answer versions', async () => {
    const exam = await paper();
    for (const slot of exam.slots.slice(0, 10)) {
      const previous = randomUUID();
      await community.answerExam(user, exam.id, {event_id: previous, slot_id: slot.id, answer: false});
      await community.answerExam(user, exam.id, {event_id: randomUUID(), slot_id: slot.id,
        answer: true, expected_event_id: previous});
    }
    expect(await progress()).toMatchObject({valid_attempts: 0, mastered: false});
    const result: any = await community.finishExam(user, exam.id);
    expect(result.score).toEqual({correct: 10, total: 20, unanswered: 10});
    expect(await progress()).toMatchObject({valid_attempts: 10, last10_correct: 10, mastered: true});
    expect((await pool.query('SELECT count(*)::int n FROM study.exam_answers WHERE session_id=$1', [exam.id])).rows[0].n).toBe(20);
  }, timeout);

  test('clearing the tenth correct choice neither fills the mastery window nor opens comments/feedback', async () => {
    const exam = await paper(); let oldEvent = '', clearEvent = '';
    for (const [i, slot] of exam.slots.slice(0, 10).entries()) {
      const event = randomUUID(); await community.answerExam(user, exam.id,
        {event_id: event, slot_id: slot.id, answer: true});
      if (i === 9) { oldEvent = event; clearEvent = randomUUID();
        await community.answerExam(user, exam.id, {event_id: clearEvent, slot_id: slot.id,
          answer: null, expected_event_id: event}); }
    }
    await expect(community.comments(user, subject, exam.slots[0].item_id)).rejects.toThrow('ANSWER_OR_READ_REQUIRED');
    await community.finishExam(user, exam.id);
    expect(await progress()).toMatchObject({valid_attempts: 9, last10_correct: 9, mastered: false});
    expect((await community.comments(user, subject, exam.slots[0].item_id) as any).items).toEqual([]);
    await expect(community.comments(user, subject, exam.slots[9].item_id)).rejects.toThrow('ANSWER_OR_READ_REQUIRED');
    await expect(community.feedbackExam(user, exam.id, oldEvent, {classification: 'memory'})).rejects.toThrow('NOT_FOUND');
    await expect(community.feedbackExam(user, exam.id, clearEvent, {classification: 'memory'})).rejects.toThrow('FEEDBACK_REQUIRES_MISTAKE');
  }, timeout);

  test('expired final mistakes allow feedback but superseded mistakes and other owners do not', async () => {
    const exam = await paper(), slot = exam.slots[0], initial = randomUUID(), final = randomUUID();
    await community.answerExam(user, exam.id, {event_id: initial, slot_id: slot.id, answer: false});
    await community.answerExam(user, exam.id, {event_id: final, slot_id: slot.id, answer: false, expected_event_id: initial});
    await expect(community.feedbackExam(user, exam.id, final, {classification: 'memory'})).rejects.toThrow('EXAM_NOT_FINISHED');
    await pool.query("UPDATE study.exam_sessions SET deadline=created_at+interval '1 millisecond' WHERE id=$1", [exam.id]);
    await expect(community.feedbackExam(user, exam.id, initial, {classification: 'memory'})).rejects.toThrow('NOT_FOUND');
    await expect(community.feedbackExam(other, exam.id, final, {classification: 'memory'})).rejects.toThrow('NOT_FOUND');
    expect(await community.feedbackExam(user, exam.id, final, {classification: 'memory'}))
      .toEqual({event_id: final, classification: 'memory'});
    await expect(community.feedbackExam(user, exam.id, final, {classification: 'uncertain'})).rejects.toThrow('FEEDBACK_CONFLICT');
    expect(await progress()).toMatchObject({valid_attempts: 1, last10_correct: 0});
    expect((await community.comments(user, subject, slot.item_id) as any).items).toEqual([]);
  }, timeout);

  test('a new revision received after the deadline fails even if preliminary validation occurred before it', async () => {
    const exam = await paper(), slot = exam.slots[0], first = randomUUID();
    await community.answerExam(user, exam.id, {event_id: first, slot_id: slot.id, answer: true});
    await pool.query("UPDATE study.exam_sessions SET deadline=clock_timestamp()+interval '1 second' WHERE id=$1", [exam.id]);
    let reachedInsert = false;
    const delayed = new StudyCommunity(observeQueries(async (c, sql) => {
      if (sql.startsWith('WITH accepted AS MATERIALIZED')) {
        reachedInsert = true; await c.query('SELECT pg_sleep(1.1)');
      }
    }), true, true);
    await expect(delayed.answerExam(user, exam.id, {event_id: randomUUID(), slot_id: slot.id,
      answer: false, expected_event_id: first})).rejects.toThrow('EXAM_DEADLINE');
    expect(reachedInsert).toBe(true);
    expect((await community.exam(user, exam.id) as any).slots[0]).toMatchObject({answer: true, event_id: first});
    expect((await pool.query('SELECT count(*)::int n FROM study.exam_answers WHERE slot_id=$1', [slot.id])).rows[0].n).toBe(1);
  }, timeout);

  test('session, slot, predecessor and event ownership cannot be mixed across devices/accounts', async () => {
    const a = await paper(), b = await paper(other), first = randomUUID();
    await community.answerExam(user, a.id, {event_id: first, slot_id: a.slots[0].id, answer: false});
    await expect(community.answerExam(other, a.id, {event_id: randomUUID(), slot_id: a.slots[0].id,
      answer: true, expected_event_id: first})).rejects.toThrow('NOT_FOUND');
    await expect(community.answerExam(other, b.id, {event_id: randomUUID(), slot_id: a.slots[0].id,
      answer: true, expected_event_id: first})).rejects.toThrow('NOT_FOUND');
    await expect(community.answerExam(other, b.id, {event_id: randomUUID(), slot_id: b.slots[0].id,
      answer: true, expected_event_id: first})).rejects.toThrow('EXAM_ANSWER_CONFLICT');
    await expect(community.answerExam(other, b.id, {event_id: first, slot_id: b.slots[0].id,
      answer: false})).rejects.toThrow('EVENT_CONFLICT');
    await expect(community.exam(other, a.id)).rejects.toThrow('NOT_FOUND');
    await expect(community.finishExam(other, a.id)).rejects.toThrow('NOT_FOUND');
    await community.finishExam(user, a.id); await community.finishExam(other, b.id);
  }, timeout);

  test('weighted exam projection grades final choices and treats cleared versions as blanks in every section', async () => {
    // Directly seed pinned rules on our synthetic subject to test projection, NOT official coverage/selection.
    const template = await paper(); await community.finishExam(user, template.id);
    const id = randomUUID();
    await transaction(pool, async c => {
      await c.query(`INSERT INTO study.exam_sessions(id,user_id,subject_id,release_id,question_count,deadline,request_hash,preset,blueprint)
        VALUES($1,$2,$3,$4,170,clock_timestamp()+interval '5 hours',$5,$6,$7)`,
      [id, user, subject, template.release_id, sha(id), CGU_BLUEPRINT.id, CGU_BLUEPRINT]);
      await c.query(`INSERT INTO study.exam_slots(session_id,item_id,revision_id,position,evidence_hash,section,weight)
        SELECT $1,sl.item_id,sl.revision_id,i,sl.evidence_hash,
          CASE WHEN i<40 THEN 'basic' WHEN i<80 THEN 'complementary' ELSE 'specific' END,
          CASE WHEN i<80 THEN 1 ELSE 2 END
        FROM generate_series(0,169) i JOIN study.exam_slots sl ON sl.session_id=$2 AND sl.position=i%20`, [id, template.id]);
    });
    const exam: any = await community.exam(user, id);
    for (const [position, answer] of [[0, false], [1, true], [40, false], [80, true], [81, false]] as const)
      await community.answerExam(user, id, {event_id: randomUUID(), slot_id: exam.slots[position].id, answer});
    for (const position of [2, 82]) {
      const initial = randomUUID();
      await community.answerExam(user, id, {event_id: initial, slot_id: exam.slots[position].id, answer: true});
      await community.answerExam(user, id, {event_id: randomUUID(), slot_id: exam.slots[position].id,
        answer: null, expected_event_id: initial});
    }
    const final: any = await community.finishExam(user, id);
    expect(final.score).toMatchObject({correct: 2, total: 170, unanswered: 165, weighted_score: -1,
      max_score: 260, objective_minima_met: false});
    expect(final.score.sections.map((s: any) => [s.id, s.correct, s.wrong, s.unanswered, s.score]))
      .toEqual([['basic', 1, 1, 38, 0], ['complementary', 0, 1, 39, -1], ['specific', 1, 1, 88, 0]]);
  }, timeout);
});
