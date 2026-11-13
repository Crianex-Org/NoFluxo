import { randomUUID } from 'node:crypto';
import { AddressInfo } from 'node:net';
import path from 'node:path';
import dotenv from 'dotenv';
import express from 'express';
import { Pool } from 'pg';
import { localPool, transaction } from '../src/services/studies/database';
import { EditorialError } from '../src/services/studies/contracts';
import { StudyTelemetry, telemetrySchema } from '../src/services/studies/telemetry';
import { createTelemetryRouter } from '../src/services/studies/telemetry-router';

dotenv.config({ path: path.resolve(__dirname, '../../.env.local'), quiet: true });
const integration = process.env.STUDY_INTEGRATION === '1' ? describe : describe.skip;
const sample = { section: 'theory', code: 'load', count: 2, total_duration_ms: 200, max_duration_ms: 150 };
const makeBatch = (day: string) => ({ device_id: randomUUID(), sequence: 1, day, samples: [sample], platform: 'ios', app_version: '0.1.0', dropped_count: 0 });

describe('independent telemetry transport review', () => {
  test('rejects nested free text and unsafe numeric representations before database work', async () => {
    const pool = { connect: jest.fn() } as unknown as Pool;
    const service = new StudyTelemetry(pool);
    const b = makeBatch('2026-10-13');
    for (const invalid of [
      { ...b, samples: [{ ...sample, stack: 'private error' }] },
      { ...b, samples: [{ ...sample, section: 'histories' }] },
      { ...b, samples: [{ ...sample, count: NaN }] },
      { ...b, sequence: Number.MAX_SAFE_INTEGER + 1 },
      { ...b, dropped_count: Infinity },
      { ...b, samples: [{ ...sample, total_duration_ms: 1, max_duration_ms: 150 }] },
    ]) await expect(service.accept(randomUUID(), invalid)).rejects.toThrow();
    expect(pool.connect).not.toHaveBeenCalled();
  });

  test('schema defaults make omitted public metadata equivalent to explicit defaults', () => {
    const b = makeBatch('2026-10-13');
    const { platform: _platform, app_version: _version, dropped_count: _loss, ...minimal } = b;
    expect(telemetrySchema.parse(minimal)).toEqual({ ...b, platform: 'android' });
  });

  test('router uses verified identity and preserves actionable status without leaking exceptions', async () => {
    const service = { accept: jest.fn() } as unknown as StudyTelemetry;
    const user = randomUUID();
    const app = express(); app.use(express.json());
    app.use((_req, res, next) => { res.locals.studyUserId = user; next(); });
    app.use(createTelemetryRouter(service));
    const server = app.listen(0, '127.0.0.1');
    await new Promise<void>((resolve, reject) => { server.once('listening', resolve); server.once('error', reject); });
    try {
      for (const [failure, status, body] of [
        [new EditorialError('TELEMETRY_SEQUENCE_GAP'), 409, 'TELEMETRY_SEQUENCE_GAP'],
        [new EditorialError('TELEMETRY_REPLAY_CONFLICT'), 409, 'TELEMETRY_REPLAY_CONFLICT'],
        [new EditorialError('TELEMETRY_DEVICE_LIMIT'), 409, 'TELEMETRY_DEVICE_LIMIT'],
        [new EditorialError('INVALID_TELEMETRY_DAY'), 400, 'INVALID_TELEMETRY_DAY'],
        [new Error('postgres password private-stack private-question'), 503, 'TELEMETRY_UNAVAILABLE'],
      ] as const) {
        (service.accept as jest.Mock).mockRejectedValueOnce(failure);
        const b = makeBatch('2026-10-13');
        const response = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/batches`, {
          method: 'POST', headers: { 'Content-Type': 'application/json', 'User-ID': randomUUID() }, body: JSON.stringify(b),
        });
        expect(response.status).toBe(status);
        expect(response.headers.get('cache-control')).toBe('private, no-store');
        expect(await response.json()).toEqual({ error: body });
        expect(service.accept).toHaveBeenLastCalledWith(user, b);
      }
    } finally { await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())); }
  });
});

integration('independent telemetry PostgreSQL adversarial review', () => {
  let pool: Pool, service: StudyTelemetry, user: string, other: string, today: string;
  beforeAll(async () => {
    pool = localPool(process.env.STUDY_DATABASE_URL ?? ''); service = new StudyTelemetry(pool);
    user = randomUUID(); other = randomUUID();
    await transaction(pool, async c => {
      for (const id of [user, other]) await c.query('INSERT INTO auth.users(id,email) VALUES($1,$2)', [id, 'telemetry-review-' + id + '@example.invalid']);
    });
  });
  beforeEach(async () => {
    today = (await pool.query("SELECT (now() AT TIME ZONE 'UTC')::date::text AS day")).rows[0].day;
    for (const table of ['telemetry_daily', 'telemetry_loss_daily', 'telemetry_devices'])
      await pool.query(`DELETE FROM study.${table} WHERE user_id=ANY($1::uuid[])`, [[user, other]]);
  });
  afterAll(async () => { await pool.query('DELETE FROM auth.users WHERE id=ANY($1::uuid[])', [[user, other]]); await pool.end(); });
  const priorDay = (age: number) => new Date(Date.parse(today + 'T00:00:00Z') - age * 86400000).toISOString().slice(0, 10);

  test('competing distinct bodies for one latest sequence allow precisely one commit', async () => {
    const b = makeBatch(today);
    const results = await Promise.allSettled([service.accept(user, b), service.accept(user, { ...b, dropped_count: 9 })]);
    expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter(r => r.status === 'rejected').map(r => (r as PromiseRejectedResult).reason.message)).toEqual(['TELEMETRY_REPLAY_CONFLICT']);
    expect(Number((await pool.query('SELECT count FROM study.telemetry_daily WHERE user_id=$1', [user])).rows[0].count)).toBe(2);
    expect((await pool.query('SELECT * FROM study.telemetry_devices WHERE user_id=$1', [user])).rowCount).toBe(1);
  });

  test('racing the eighth and ninth devices does not bypass the cap or partially write loss', async () => {
    for (let i = 0; i < 7; i++) await service.accept(user, makeBatch(today));
    const results = await Promise.allSettled([service.accept(user, { ...makeBatch(today), dropped_count: 3 }), service.accept(user, { ...makeBatch(today), dropped_count: 3 })]);
    expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter(r => r.status === 'rejected').map(r => (r as PromiseRejectedResult).reason.message)).toEqual(['TELEMETRY_DEVICE_LIMIT']);
    expect(Number((await pool.query('SELECT count FROM study.telemetry_daily WHERE user_id=$1', [user])).rows[0].count)).toBe(16);
    expect(Number((await pool.query('SELECT dropped_count FROM study.telemetry_loss_daily WHERE user_id=$1', [user])).rows[0].dropped_count)).toBe(3);
  });

  test('UTC midnight buckets remain distinct while retries retain the original day', async () => {
    const b = { ...makeBatch(priorDay(1)), dropped_count: 3 };
    await service.accept(user, b); await service.accept(user, { ...b, sequence: 2, day: today });
    expect(await service.accept(user, { ...b, dropped_count: 99 })).toEqual(expect.objectContaining({ replayed: true }));
    const metrics = (await pool.query('SELECT day::text,count FROM study.telemetry_daily WHERE user_id=$1 ORDER BY day', [user])).rows;
    expect(metrics).toEqual([{ day: priorDay(1), count: '2' }, { day: today, count: '2' }]);
    expect((await pool.query('SELECT dropped_count FROM study.telemetry_loss_daily WHERE user_id=$1 ORDER BY day', [user])).rows).toEqual([{ dropped_count: '3' }, { dropped_count: '3' }]);
  });

  test('exact offline acceptance boundary counts age seven and ACKs age eight without metrics or losses', async () => {
    const b = { ...makeBatch(priorDay(7)), dropped_count: 3 };
    expect(await service.accept(user, b)).toEqual(expect.objectContaining({ expired: false }));
    expect(await service.accept(user, { ...b, sequence: 2, day: priorDay(8) })).toEqual(expect.objectContaining({ expired: true }));
    expect((await pool.query('SELECT day::text FROM study.telemetry_daily WHERE user_id=$1', [user])).rows).toEqual([{ day: priorDay(7) }]);
    expect((await pool.query('SELECT day::text,dropped_count FROM study.telemetry_loss_daily WHERE user_id=$1', [user])).rows).toEqual([{ day: priorDay(7), dropped_count: '3' }]);
    expect((await pool.query('SELECT last_sequence FROM study.telemetry_devices WHERE user_id=$1', [user])).rows[0].last_sequence).toBe('2');
  });

  test('daily counts, durations and loss saturate without overflow and retry stays neutral', async () => {
    const b = { ...makeBatch(today), dropped_count: 1000000 };
    await service.accept(user, b);
    await pool.query('UPDATE study.telemetry_daily SET count=999999999,total_duration_ms=999999999999,max_duration_ms=600000 WHERE user_id=$1', [user]);
    await pool.query('UPDATE study.telemetry_loss_daily SET dropped_count=999999999 WHERE user_id=$1', [user]);
    const next = { ...b, sequence: 2, samples: [{ ...sample, max_duration_ms: 600000, total_duration_ms: 1200000 }] };
    await service.accept(user, next); await service.accept(user, next);
    const metric = (await pool.query('SELECT count,total_duration_ms,max_duration_ms FROM study.telemetry_daily WHERE user_id=$1', [user])).rows[0];
    expect(metric).toEqual({ count: '1000000000', total_duration_ms: '1000000000000', max_duration_ms: 600000 });
    expect((await pool.query('SELECT dropped_count FROM study.telemetry_loss_daily WHERE user_id=$1', [user])).rows[0].dropped_count).toBe('1000000000');
  });

  test('exact retention edges preserve error30 and usage/loss180 and prune older rows', async () => {
    const b = makeBatch(today); await service.accept(user, b);
    for (const code of ['timeout', 'network', 'sync_conflict', 'unexpected', 'open', 'load', 'render', 'closed']) {
      const boundary = ['timeout', 'network', 'sync_conflict', 'unexpected'].includes(code) ? 30 : 180;
      for (const age of [boundary, boundary + 1]) await pool.query(`INSERT INTO study.telemetry_daily
        (user_id,day,section,code,count,total_duration_ms,max_duration_ms,platform_bits,latest_app_version)
        VALUES($1,$2,'review',$3,1,0,0,1,'test')`, [user, priorDay(age), code]);
    }
    for (const age of [180, 181]) await pool.query('INSERT INTO study.telemetry_loss_daily(user_id,day,dropped_count) VALUES($1,$2,3)', [user, priorDay(age)]);
    await service.prune();
    const rows = (await pool.query("SELECT code,day::text FROM study.telemetry_daily WHERE user_id=$1 AND section='review'", [user])).rows;
    expect(rows).toHaveLength(8);
    for (const row of rows) expect(row.day).toBe(priorDay(['timeout', 'network', 'sync_conflict', 'unexpected'].includes(row.code) ? 30 : 180));
    expect((await pool.query('SELECT day::text FROM study.telemetry_loss_daily WHERE user_id=$1', [user])).rows).toEqual([{ day: priorDay(180) }]);
    expect(await service.accept(user, b)).toEqual(expect.objectContaining({ replayed: true }));
    expect((await pool.query('SELECT last_sequence FROM study.telemetry_devices WHERE user_id=$1', [user])).rows[0].last_sequence).toBe('1');
  });

  test('same device after account switch starts a separate sequence and cannot contaminate prior account', async () => {
    const b = { ...makeBatch(today), dropped_count: 3 };
    await service.accept(user, b); await service.accept(user, { ...b, sequence: 2 });
    await expect(service.accept(other, { ...b, sequence: 2 })).rejects.toThrow('TELEMETRY_SEQUENCE_GAP');
    await service.accept(other, b);
    expect((await pool.query('SELECT user_id,count FROM study.telemetry_daily WHERE user_id=ANY($1::uuid[])', [[user, other]])).rows).toEqual(expect.arrayContaining([{ user_id: user, count: '4' }, { user_id: other, count: '2' }]));
  });

  test('hash normalizes default metadata and JSON field ordering without false replay conflict', async () => {
    const b = { ...makeBatch(today), platform: 'android' };
    const { platform: _platform, app_version: _version, dropped_count: _loss, ...minimal } = b;
    await service.accept(user, minimal);
    const reordered = { dropped_count: 0, samples: [sample], day: today, app_version: '0.1.0', sequence: 1, platform: 'android', device_id: b.device_id };
    expect(await service.accept(user, reordered)).toEqual(expect.objectContaining({ replayed: true }));
  });

  test('history and progress remain independent buckets through retries and strict enum rejection', async () => {
    const b = { ...makeBatch(today), samples: [
      { ...sample, section: 'history' },
      { ...sample, section: 'progress', count: 3, total_duration_ms: 300 },
    ] };
    await service.accept(user, b);
    expect(await service.accept(user, b)).toEqual(expect.objectContaining({ replayed: true }));
    const next = { ...b, sequence: 2, samples: [{ ...sample, section: 'history', count: 4, total_duration_ms: 400 }] };
    await service.accept(user, next); await service.accept(user, next);
    await expect(service.accept(user, { ...next, sequence: 3, samples: [{ ...sample, section: 'histories' }] })).rejects.toThrow('INVALID_TELEMETRY');
    await expect(pool.query(`INSERT INTO study.telemetry_daily
      (user_id,day,section,code,count,total_duration_ms,max_duration_ms,platform_bits,latest_app_version)
      VALUES($1,$2,'histories','open',1,0,0,1,'test')`, [user, today])).rejects.toThrow(/telemetry_daily_section_check/);
    expect((await pool.query('SELECT section,count,total_duration_ms FROM study.telemetry_daily WHERE user_id=$1 ORDER BY section', [user])).rows)
      .toEqual([{ section: 'history', count: '6', total_duration_ms: '600' }, { section: 'progress', count: '3', total_duration_ms: '300' }]);
    expect((await pool.query('SELECT last_sequence FROM study.telemetry_devices WHERE user_id=$1', [user])).rows[0].last_sequence).toBe('2');
  });

  test('SQL clients cannot write any telemetry relation even without a matching row', async () => {
    for (const role of ['anon', 'authenticated']) for (const table of ['telemetry_daily', 'telemetry_loss_daily', 'telemetry_devices']) {
      const c = await pool.connect();
      try { await c.query('BEGIN'); await c.query('SET LOCAL ROLE ' + role);
        await expect(c.query(`DELETE FROM study.${table} WHERE user_id=$1`, [user])).rejects.toThrow(/permission denied/);
      } finally { await c.query('ROLLBACK'); c.release(); }
    }
  });

  test('account deletion cascades aggregates, loss and replay watermarks together', async () => {
    const disposable = randomUUID();
    await transaction(pool, async c => { await c.query('INSERT INTO auth.users(id,email) VALUES($1,$2)', [disposable, disposable + '@example.invalid']); });
    try {
      await service.accept(disposable, { ...makeBatch(today), dropped_count: 3 });
      await pool.query('DELETE FROM auth.users WHERE id=$1', [disposable]);
      for (const table of ['telemetry_daily', 'telemetry_loss_daily', 'telemetry_devices']) expect((await pool.query(`SELECT * FROM study.${table} WHERE user_id=$1`, [disposable])).rowCount).toBe(0);
    } finally { await pool.query('DELETE FROM auth.users WHERE id=$1', [disposable]); }
  });
});
