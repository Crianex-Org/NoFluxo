import { randomUUID } from 'node:crypto';
import path from 'node:path';
import dotenv from 'dotenv';
import { Pool } from 'pg';
import { localPool, transaction } from '../src/services/studies/database';
import { telemetrySchema, StudyTelemetry } from '../src/services/studies/telemetry';
import { createTelemetryRouter } from '../src/services/studies/telemetry-router';
import express from 'express';
import { AddressInfo } from 'node:net';

dotenv.config({path:path.resolve(__dirname,'../../.env.local'),quiet:true});
const integration=process.env.STUDY_INTEGRATION==='1'?describe:describe.skip;
const sample={section:'theory',code:'load',count:2,total_duration_ms:200,max_duration_ms:150};
const batch=()=>({device_id:randomUUID(),sequence:1,day:new Date().toISOString().slice(0,10),samples:[sample],platform:'ios',app_version:'0.1.0',dropped_count:0});
describe('telemetry transport constraints',()=>{
 test('rejects raw text, unknown metrics and oversized batches',()=>{
  expect(telemetrySchema.safeParse({...batch(),password:'secret'}).success).toBe(false);
  expect(telemetrySchema.safeParse({...batch(),samples:[{...sample,code:'stacktrace'}]}).success).toBe(false);
  expect(telemetrySchema.safeParse({...batch(),samples:Array(33).fill(sample)}).success).toBe(false);
 });
 test('HTTP router requires upstream verified identity and ignores spoofed headers',async()=>{
  const service={accept:jest.fn()} as unknown as StudyTelemetry;
  const app=express();app.use(express.json());app.use(createTelemetryRouter(service));
  const server=app.listen(0,'127.0.0.1');await new Promise<void>(r=>server.once('listening',r));
  try {
   const r=await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/batches`,{method:'POST',headers:{'Content-Type':'application/json','User-ID':randomUUID()},body:JSON.stringify(batch())});
   expect(r.status).toBe(401);expect(service.accept).not.toHaveBeenCalled();
  } finally {await new Promise<void>((r,j)=>server.close(e=>e?j(e):r()));}
 });
});
integration('local compact telemetry PostgreSQL',()=>{
 let pool:Pool,s:StudyTelemetry,user:string,other:string;
 beforeAll(async()=>{pool=localPool(process.env.STUDY_DATABASE_URL??'');s=new StudyTelemetry(pool);user=randomUUID();other=randomUUID();
  await transaction(pool,async c=>{for(const id of [user,other]) await c.query('INSERT INTO auth.users(id,email) VALUES($1,$2)',[id,'telemetry-'+id+'@example.invalid']);});
 });
 beforeEach(async()=>{for(const t of ['telemetry_daily','telemetry_loss_daily','telemetry_devices']) await pool.query(`DELETE FROM study.${t} WHERE user_id=ANY($1::uuid[])`,[[user,other]]);});
 afterAll(async()=>{await pool.query('DELETE FROM auth.users WHERE id=ANY($1::uuid[])',[[user,other]]);await pool.end();});
 test('concurrent identical uploads increment daily counters once and retain one watermark',async()=>{
  const b=batch();const a=await Promise.all([s.accept(user,b),s.accept(user,b)]);
  expect(a).toEqual(expect.arrayContaining([expect.objectContaining({replayed:true}),expect.objectContaining({replayed:false})]));
  expect(Number((await pool.query('SELECT count FROM study.telemetry_daily WHERE user_id=$1',[user])).rows[0].count)).toBe(2);
  expect((await pool.query('SELECT * FROM study.telemetry_devices WHERE user_id=$1',[user])).rowCount).toBe(1);
 });
 test('replay with a modified body conflicts; gaps fail without changing counters',async()=>{
  const b=batch();await s.accept(user,b);
  await expect(s.accept(user,{...b,dropped_count:9})).rejects.toThrow('TELEMETRY_REPLAY_CONFLICT');
  await expect(s.accept(user,{...b,sequence:3})).rejects.toThrow('TELEMETRY_SEQUENCE_GAP');
  expect(Number((await pool.query('SELECT count FROM study.telemetry_daily WHERE user_id=$1',[user])).rows[0].count)).toBe(2);
 });
 test('older replay is acknowledged after watermark advancement and cannot double-count',async()=>{
  const b=batch();await s.accept(user,b);await s.accept(user,{...b,sequence:2});
  expect(await s.accept(user,b)).toEqual(expect.objectContaining({replayed:true}));
  expect(Number((await pool.query('SELECT count FROM study.telemetry_daily WHERE user_id=$1',[user])).rows[0].count)).toBe(4);
 });
 test('device namespace is per authenticated account',async()=>{
  const b=batch();await s.accept(user,b);await s.accept(other,b);
  expect((await pool.query('SELECT * FROM study.telemetry_daily WHERE user_id=ANY($1::uuid[])',[[user,other]])).rowCount).toBe(2);
 });
 test('expired offline bucket ACKs without retaining stale events',async()=>{
  const b=batch();b.day=new Date(Date.now()-9*86400000).toISOString().slice(0,10);
  expect(await s.accept(user,b)).toEqual(expect.objectContaining({expired:true,accepted:true}));
  expect((await pool.query('SELECT * FROM study.telemetry_daily WHERE user_id=$1',[user])).rowCount).toBe(0);
  expect(await s.accept(user,{...b,sequence:2,day:new Date().toISOString().slice(0,10)})).toEqual(expect.objectContaining({expired:false}));
 });
 test('rejects impossible/future dates, duplicate metrics and inconsistent durations atomically',async()=>{
  for(const b of [{...batch(),day:'2026-02-30'}, {...batch(),day:'2999-01-01'}, {...batch(),samples:[sample,sample]},
   {...batch(),samples:[{...sample,max_duration_ms:300}]}]) await expect(s.accept(user,b)).rejects.toThrow();
  expect((await pool.query('SELECT * FROM study.telemetry_devices WHERE user_id=$1',[user])).rowCount).toBe(0);
 });
 test('device cardinality cap is enforced before writing daily data',async()=>{
  for(let i=0;i<8;i++) await s.accept(user,batch());await expect(s.accept(user,batch())).rejects.toThrow('TELEMETRY_DEVICE_LIMIT');
  expect((await pool.query('SELECT * FROM study.telemetry_devices WHERE user_id=$1',[user])).rowCount).toBe(8);
 });
 test('app versions are metadata rather than new row keys; loss counters deduplicate',async()=>{
  const b={...batch(),dropped_count:3};await s.accept(user,b);await s.accept(user,b);
  await s.accept(user,{...b,sequence:2,app_version:'0.2.0',platform:'android'});
  const r=(await pool.query('SELECT * FROM study.telemetry_daily WHERE user_id=$1',[user])).rows;
  expect(r).toHaveLength(1);expect(r[0].platform_bits).toBe(3);expect(r[0].latest_app_version).toBe('0.2.0');
  expect(Number((await pool.query('SELECT dropped_count FROM study.telemetry_loss_daily WHERE user_id=$1',[user])).rows[0].dropped_count)).toBe(6);
 });
 test('retention prunes error30/usage180 and keeps idempotency watermarks',async()=>{
  const b=batch();await s.accept(user,b);
  for(const [code,age] of [['timeout',31],['open',181],['render',100]] as const) await pool.query(`INSERT INTO study.telemetry_daily
   (user_id,day,section,code,count,total_duration_ms,max_duration_ms,platform_bits,latest_app_version)
   VALUES($1,(now() AT TIME ZONE 'UTC')::date-$2::int,'theory',$3,1,0,0,1,'test')`,[user,age,code]);
  await s.prune();const rows=(await pool.query('SELECT code FROM study.telemetry_daily WHERE user_id=$1',[user])).rows.map(x=>x.code);
  expect(rows.sort()).toEqual(['load','render']);expect((await pool.query('SELECT * FROM study.telemetry_devices WHERE user_id=$1',[user])).rowCount).toBe(1);
 });
 test('authenticated/anonymous SQL roles have no metrics or watermark access',async()=>{
  for(const role of ['anon','authenticated']) {
   const c=await pool.connect();try {await c.query('BEGIN');await c.query('SET LOCAL ROLE '+role);
    await expect(c.query('SELECT * FROM study.telemetry_daily')).rejects.toThrow();
   } finally {await c.query('ROLLBACK');c.release();}
  }
 });
});
