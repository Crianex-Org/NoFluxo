import { Pool } from 'pg';
import { z } from 'zod';
import { digest, requireCondition, uuid } from './contracts';
import {LOCAL_STUDY_TARGET,StudyRuntimeTarget} from './runtime-target';

export const telemetrySchema=z.object({
 device_id:uuid, sequence:z.number().int().min(1).max(Number.MAX_SAFE_INTEGER),
 day:z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
 platform:z.enum(['ios','android']).default('android'),
 app_version:z.string().regex(/^[A-Za-z0-9.+_-]{1,40}$/).default('0.1.0'),
 samples:z.array(z.object({
  section:z.enum(['auth','subjects','tree','theory','practice','diagnostic','general','review','progress','history','download','sync','settings','comments','simulado']),
  code:z.enum(['open','load','render','timeout','network','sync_conflict','unexpected','closed']),
  count:z.number().int().min(1).max(10000),
  total_duration_ms:z.number().int().min(0).max(100000000),
  max_duration_ms:z.number().int().min(0).max(600000),
 }).strict()).max(32),
 dropped_count:z.number().int().min(0).max(1000000).default(0),
}).strict();
export type TelemetryBatch=z.infer<typeof telemetrySchema>;

/** One watermark/device instead of one receipt/tap/batch; all metric rows have bounded keys. */
export class StudyTelemetry {
 constructor(readonly pool:Pool,private readonly target:StudyRuntimeTarget=LOCAL_STUDY_TARGET) {}
 async accept(user:string,input:unknown):Promise<unknown> {
  requireCondition(uuid.safeParse(user).success,'UNAUTHORIZED');
  const parsed=telemetrySchema.safeParse(input);requireCondition(parsed.success,'INVALID_TELEMETRY');
  const b=parsed.data;
  const day=new Date(b.day+'T00:00:00Z');
  requireCondition(Number.isFinite(day.getTime())&&day.toISOString().slice(0,10)===b.day,'INVALID_TELEMETRY_DAY');
  const keys=b.samples.map(s=>s.section+':'+s.code);
  requireCondition(new Set(keys).size===keys.length,'DUPLICATE_METRIC');
  for(const s of b.samples) requireCondition(s.max_duration_ms<=s.total_duration_ms &&
   s.total_duration_ms<=s.count*600000 && s.total_duration_ms<=s.count*s.max_duration_ms,'INVALID_DURATION');
  const hash=digest(b),c=await this.pool.connect();
  try {
   await c.query('BEGIN');await this.target.verify(c,user);
   await c.query("SET LOCAL lock_timeout='5s'");
   await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,17))',[user]);
   const now=(await c.query("SELECT (now() AT TIME ZONE 'UTC')::date::text AS today")).rows[0].today;
   requireCondition(b.day<=now,'INVALID_TELEMETRY_DAY');
   const elapsed=(Date.parse(now+'T00:00:00Z')-day.getTime())/86400000;
   const previous=(await c.query('SELECT * FROM study.telemetry_devices WHERE user_id=$1 AND device_id=$2 FOR UPDATE',[user,b.device_id])).rows[0];
   requireCondition(!previous?.retired_at,'TELEMETRY_DEVICE_RETIRED');
   if(previous && b.sequence<=Number(previous.last_sequence)) {
    if(b.sequence===Number(previous.last_sequence)) requireCondition(previous.last_hash===hash,'TELEMETRY_REPLAY_CONFLICT');
    await c.query('COMMIT');return {device_id:b.device_id,sequence:b.sequence,accepted:true,replayed:true,expired:elapsed>7};
   }
   requireCondition(b.sequence===(previous?Number(previous.last_sequence)+1:1),'TELEMETRY_SEQUENCE_GAP');
   if(!previous){const counts=(await c.query('SELECT count(*)::int total,count(*) FILTER(WHERE retired_at IS NULL)::int active FROM study.telemetry_devices WHERE user_id=$1',[user])).rows[0];requireCondition(counts.active<8&&counts.total<64,'TELEMETRY_DEVICE_LIMIT');}
   if(elapsed<=7) {
    for(const s of b.samples) await c.query(`INSERT INTO study.telemetry_daily(user_id,day,section,code,count,total_duration_ms,max_duration_ms,platform_bits,latest_app_version)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT(user_id,day,section,code) DO UPDATE SET
     count=least(1000000000,study.telemetry_daily.count+excluded.count),
     total_duration_ms=least(1000000000000,study.telemetry_daily.total_duration_ms+excluded.total_duration_ms),
     max_duration_ms=greatest(study.telemetry_daily.max_duration_ms,excluded.max_duration_ms),
     platform_bits=study.telemetry_daily.platform_bits|excluded.platform_bits,latest_app_version=excluded.latest_app_version`,
     [user,b.day,s.section,s.code,s.count,s.total_duration_ms,s.max_duration_ms,b.platform==='ios'?1:2,b.app_version]);
    if(b.dropped_count) await c.query(`INSERT INTO study.telemetry_loss_daily(user_id,day,dropped_count) VALUES($1,$2,$3)
     ON CONFLICT(user_id,day) DO UPDATE SET dropped_count=least(1000000000,study.telemetry_loss_daily.dropped_count+excluded.dropped_count)`,[user,b.day,b.dropped_count]);
   }
   await c.query(`INSERT INTO study.telemetry_devices(user_id,device_id,last_sequence,last_hash) VALUES($1,$2,$3,$4)
    ON CONFLICT(user_id,device_id) DO UPDATE SET last_sequence=excluded.last_sequence,last_hash=excluded.last_hash,last_seen_at=now()`,[user,b.device_id,b.sequence,hash]);
   await c.query('COMMIT');return {device_id:b.device_id,sequence:b.sequence,accepted:true,replayed:false,expired:elapsed>7};
  } catch(e) {await c.query('ROLLBACK');throw e;} finally {c.release();}
 }
 async devices(user:string):Promise<object>{requireCondition(uuid.safeParse(user).success,'UNAUTHORIZED');const c=await this.pool.connect();try{await c.query('BEGIN');await this.target.verify(c,user);const result={items:(await c.query('SELECT device_id,last_seen_at,retired_at FROM study.telemetry_devices WHERE user_id=$1 ORDER BY last_seen_at DESC',[user])).rows};await c.query('COMMIT');return result;}catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}}
 async retire(user:string,device:string):Promise<object>{requireCondition(uuid.safeParse(user).success&&uuid.safeParse(device).success,'INVALID_REQUEST');const c=await this.pool.connect();try{await c.query('BEGIN');await this.target.verify(c,user);await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,17))',[user]);requireCondition((await c.query('UPDATE study.telemetry_devices SET retired_at=coalesce(retired_at,now()) WHERE user_id=$1 AND device_id=$2 RETURNING device_id',[user,device])).rowCount,'NOT_FOUND');await c.query('COMMIT');return {accepted:true};}catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}}
 async prune():Promise<void> {
  const c=await this.pool.connect();try {
   await c.query('BEGIN');await this.target.verify(c);
   if(this.target.pruneTelemetry){await this.target.pruneTelemetry(c);await c.query('COMMIT');return;}
   await c.query(`DELETE FROM study.telemetry_daily WHERE day<(now() AT TIME ZONE 'UTC')::date-
    CASE WHEN code IN ('timeout','network','sync_conflict','unexpected') THEN 30 ELSE 180 END`);
   await c.query("DELETE FROM study.telemetry_loss_daily WHERE day<(now() AT TIME ZONE 'UTC')::date-180");
   // Keep device watermarks: deleting them would permit replays to count twice.
   await c.query('COMMIT');
  } catch(e) {await c.query('ROLLBACK');throw e;} finally {c.release();}
 }
}
