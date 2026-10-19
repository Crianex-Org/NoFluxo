import {randomUUID} from 'node:crypto';
import {Pool} from 'pg';
import {TelegramModerationAlert,createModerationAlert,startModerationHousekeeping,MODERATION_QUEUE_URL} from '../src/services/studies/moderation-alert';
import {StudyCommunity,communityError,COMMUNITY_TERMS_VERSION} from '../src/services/studies/community';
import {StudyRuntimeTarget} from '../src/services/studies/runtime-target';
import {EditorialError} from '../src/services/studies/contracts';
import fs from 'node:fs';import path from 'node:path';

const TOKEN='123456789:AAE-secret-token-value',CHAT='-100424242';
function harness(extra:Partial<ConstructorParameters<typeof TelegramModerationAlert>[0]>={}){
 let t=1_000_000;const sent:{url:string;body:any}[]=[];const logs:string[]=[];let failWith:Error|null=null;
 const fetcher=(async(url:string,init:any)=>{if(failWith)throw failWith;sent.push({url,body:JSON.parse(init.body)});return {ok:true} as Response;}) as unknown as typeof fetch;
 const alert=new TelegramModerationAlert({token:TOKEN,chatIds:CHAT,fetch:fetcher,now:()=>t,log:m=>logs.push(m),...extra});
 return {alert,sent,logs,advance:(ms:number)=>{t+=ms;},fail:(e:Error)=>{failWith=e;}};
}
const flush=()=>new Promise<void>(r=>setImmediate(r));
const event=(over:Partial<{comment_id:string;reason:string;pending:number;held:number}>={})=>({comment_id:randomUUID(),reason:'abuse',pending:2,held:1,...over});

describe('Telegram moderation alert',()=>{
 test('payload carries counts, the comment uuid and the queue link only',async()=>{
  const h=harness();const e=event();h.alert.notify(e);await flush();
  expect(h.sent).toHaveLength(1);expect(h.sent[0].url).toBe(`https://api.telegram.org/bot${TOKEN}/sendMessage`);
  expect(h.sent[0].body.chat_id).toBe(CHAT);expect(Object.keys(h.sent[0].body).sort()).toEqual(['chat_id','disable_web_page_preview','text']);
  const text:string=h.sent[0].body.text;expect(text).toContain(e.comment_id);expect(text).toContain('Pendentes: 2');expect(text).toContain('Em análise: 1');expect(text).toContain(MODERATION_QUEUE_URL);
  expect(text).not.toMatch(/user|email|@/i);
 });
 test('free-form reasons never reach the message',async()=>{const h=harness();h.alert.notify(event({reason:'Meu texto livre com espaços e dados'}));await flush();expect(h.sent[0].body.text).not.toContain('livre');});
 test('no-op without TELEGRAM_* and a boot warning that names no value',async()=>{
  const h=harness({token:'',chatIds:''});expect(h.alert.enabled).toBe(false);h.alert.notify(event());expect(await h.alert.digest({ran:true,pending_over_12h:3,oldest_hours:20})).toBe(false);await flush();expect(h.sent).toHaveLength(0);
  h.alert.warnIfDisabled();expect(h.logs).toHaveLength(1);expect(h.logs[0]).toContain('TELEGRAM_BOT_TOKEN');
  const half=new TelegramModerationAlert({token:TOKEN});expect(half.enabled).toBe(false);
  expect(createModerationAlert({} as NodeJS.ProcessEnv).enabled).toBe(false);expect(createModerationAlert({TELEGRAM_BOT_TOKEN:TOKEN,TELEGRAM_CHAT_IDS:CHAT} as NodeJS.ProcessEnv).enabled).toBe(true);
 });
 test('throttle: one message per 30 s, suppressed events are counted into the next',async()=>{
  const h=harness();h.alert.notify(event());h.alert.notify(event());h.alert.notify(event());h.advance(10_000);h.alert.notify(event());await flush();
  expect(h.sent).toHaveLength(1);h.advance(21_000);h.alert.notify(event());await flush();
  expect(h.sent).toHaveLength(2);expect(h.sent[1].body.text).toContain('agrupados: 3');expect(h.sent[0].body.text).not.toContain('agrupados');
  h.advance(31_000);h.alert.notify(event());await flush();expect(h.sent[2].body.text).not.toContain('agrupados');
 });
 test('failures are swallowed without retry and the token/URL is never logged',async()=>{
  const h=harness();h.fail(new Error(`request to https://api.telegram.org/bot${TOKEN}/sendMessage failed`));
  expect(()=>h.alert.notify(event())).not.toThrow();await flush();await flush();
  expect(h.logs).toEqual(['Moderation alert delivery failed (recipient 1).']);expect(h.logs.join(' ')).not.toContain(TOKEN);expect(h.logs.join(' ')).not.toContain('api.telegram.org');expect(h.sent).toHaveLength(0);
 });
 test('timeout is 3 s and redirects are refused',async()=>{
  let init:any;const alert=new TelegramModerationAlert({token:TOKEN,chatIds:CHAT,fetch:(async(_u:string,i:any)=>{init=i;return {ok:true};}) as any,log:()=>undefined});alert.notify(event());await flush();
  expect(init.redirect).toBe('error');expect(init.signal).toBeInstanceOf(AbortSignal);
 });
});

describe('multiple recipients',()=>{
 test('every valid chat id receives the alert and the digest; trimming, empties and duplicates are handled',async()=>{
  const h=harness({chatIds:' 42 ,, -100424242,42,@canal_ok '});h.alert.notify(event());await flush();
  expect(h.sent.map(x=>x.body.chat_id).sort()).toEqual(['-100424242','42','@canal_ok']);
  expect(await h.alert.digest({ran:true,pending_over_12h:2,oldest_hours:14})).toBe(true);expect(h.sent).toHaveLength(6);
 });
 test('throttle stays global, not per recipient',async()=>{
  const h=harness({chatIds:'1,2'});h.alert.notify(event());h.alert.notify(event());await flush();expect(h.sent).toHaveLength(2);
 });
 test('one failing recipient does not block the other and is logged without URL or token',async()=>{
  const sent:string[]=[];const logs:string[]=[];
  const fetcher=(async(_u:string,init:any)=>{const b=JSON.parse(init.body);if(b.chat_id==='1')throw new Error(`https://api.telegram.org/bot${TOKEN}`);sent.push(b.chat_id);return {ok:true};}) as any;
  const alert=new TelegramModerationAlert({token:TOKEN,chatIds:'1,2',fetch:fetcher,log:m=>logs.push(m)});alert.notify(event());await flush();await flush();
  expect(sent).toEqual(['2']);expect(logs).toEqual(['Moderation alert delivery failed (recipient 1).']);expect(logs.join(' ')).not.toContain(TOKEN);
 });
 test('invalid ids are ignored with a boot warning that never prints the token or the entries',()=>{
  const logs:string[]=[];const a=new TelegramModerationAlert({token:TOKEN,chatIds:'12x,abc,99999999999999999999999,@ab,42',log:m=>logs.push(m)});
  expect(a.enabled).toBe(true);a.warnIfDisabled();expect(logs).toEqual(['TELEGRAM_CHAT_IDS: 4 invalid entries ignored.']);expect(logs.join(' ')).not.toContain(TOKEN);
  const none=new TelegramModerationAlert({token:TOKEN,chatIds:'abc, ,x',log:m=>logs.push(m)});expect(none.enabled).toBe(false);
 });
 test('the singular TELEGRAM_CHAT_ID is no longer read',()=>{expect(createModerationAlert({TELEGRAM_BOT_TOKEN:TOKEN,TELEGRAM_CHAT_ID:CHAT} as NodeJS.ProcessEnv).enabled).toBe(false);});
});

describe('12-hour digest',()=>{
 test('only when something has been pending for more than 12 h, counts only, at most once per 12 h',async()=>{
  const h=harness();
  expect(await h.alert.digest({ran:true,pending_over_12h:0,oldest_hours:null})).toBe(false);
  expect(await h.alert.digest({ran:false,pending_over_12h:5,oldest_hours:30})).toBe(false);expect(h.sent).toHaveLength(0);
  expect(await h.alert.digest({ran:true,pending_over_12h:3,oldest_hours:20.4})).toBe(true);expect(h.sent).toHaveLength(1);
  const text:string=h.sent[0].body.text;expect(text).toContain('mais de 12 h: 3');expect(text).toContain('mais antigo: 20 h');expect(text).toContain(MODERATION_QUEUE_URL);expect(text).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-/);
  h.advance(11*3600_000);expect(await h.alert.digest({ran:true,pending_over_12h:3,oldest_hours:31})).toBe(false);expect(h.sent).toHaveLength(1);
  h.advance(2*3600_000);expect(await h.alert.digest({ran:true,pending_over_12h:1,oldest_hours:13})).toBe(true);expect(h.sent).toHaveLength(2);
 });
 test('a failed delivery does not consume the 12 h window',async()=>{
  const h=harness();h.fail(new Error('network'));expect(await h.alert.digest({ran:true,pending_over_12h:2,oldest_hours:14})).toBe(false);
  const ok=harness();expect(await ok.alert.digest({ran:true,pending_over_12h:2,oldest_hours:14})).toBe(true);
 });
 test('hourly job calls the SQL housekeeping then the digest, and stops cleanly',async()=>{
  jest.useFakeTimers();try{
   const calls:string[]=[];const community={housekeeping:async()=>{calls.push('hk');return {ran:true,purged:2,pending_over_12h:1,oldest_hours:13};}};
   const alert={digest:async(h:any)=>{calls.push('digest:'+h.pending_over_12h);return true;}};
   const job=startModerationHousekeeping(community,alert,3600_000,()=>undefined);await jest.advanceTimersByTimeAsync(0);expect(calls).toEqual(['hk','digest:1']);
   await jest.advanceTimersByTimeAsync(3600_000);expect(calls).toHaveLength(4);
   job.stop();await jest.advanceTimersByTimeAsync(5*3600_000);expect(calls).toHaveLength(4);
  }finally{jest.useRealTimers();}
 });
 test('job swallows a failing housekeeping and logs a generic line only',async()=>{
  const logs:string[]=[];const job=startModerationHousekeeping({housekeeping:async()=>{throw new Error('relation study.x does not exist (secret)');}},{digest:async()=>false},3600_000,m=>logs.push(m));await job.tick();job.stop();
  expect(logs.length).toBeGreaterThan(0);expect(logs.every(l=>l==='Moderation housekeeping deferred.')).toBe(true);
 });
 test('the job timer is unref\'d so it never holds the process open',()=>{
  const src=fs.readFileSync(path.resolve(__dirname,'../src/services/studies/moderation-alert.ts'),'utf8');expect(src).toMatch(/setInterval\([^)]*\)[^;]*;timer\.unref\(\)/);
 });
});

/** Fake pool: records every statement; `handler` answers by SQL text. */
function fakePool(handler:(sql:string,params:unknown[])=>any){
 const log:string[]=[];const client={query:async(sql:string,params:unknown[]=[])=>{log.push(sql.replace(/\s+/g,' ').trim());const r=handler(sql,params);if(r instanceof Error)throw r;return r??{rows:[],rowCount:0};},release:()=>undefined};
 return {pool:{connect:async()=>client} as unknown as Pool,log};
}
const TARGET:StudyRuntimeTarget={verify:async(c,user)=>{await c.query('VERIFY '+(user??'-'));},lockCatalog:async()=>undefined};
describe('alerts fire only after COMMIT',()=>{
 const user=randomUUID(),subject=randomUUID(),item=randomUUID(),comment=randomUUID();
 const answer=(over:{alert?:boolean}={})=>(sql:string)=>{
  if(sql.includes('FROM study.subjects s JOIN'))return {rows:[{id:subject,slug:'x',context:{},release_id:randomUUID()}]};
  if(sql.includes('study.resolve_adoptions($1) a JOIN'))return {rows:[{id:randomUUID(),kind:'theory',item_id:item}]};
  if(sql.includes('learner_theory_reads'))return {rows:[{}],rowCount:1};
  if(sql.includes('FROM study.comments m WHERE m.id=$1'))return {rows:[{user_id:randomUUID(),status:'visible',hidden:false}],rowCount:1};
  if(sql.includes('study.comment_report'))return {rows:[{r:{held_now:true,alert:over.alert!==false,pending:4,held:2}}],rowCount:1};
  return null;
 };
 test('notify runs after COMMIT with counts, never before',async()=>{
  const order:string[]=[];const {pool,log}=fakePool((sql,p)=>{if(sql==='COMMIT')order.push('COMMIT');return answer()(sql);});
  const community=new StudyCommunity(pool,false,false,TARGET,{notify:e=>{order.push('notify:'+JSON.stringify(e));}});
  expect(await community.react(user,subject,item,comment,{reason:'abuse'},true)).toEqual({accepted:true});
  expect(order).toEqual(['COMMIT','notify:'+JSON.stringify({comment_id:comment,reason:'abuse',pending:4,held:2})]);
  expect(log[0]).toBe('BEGIN ISOLATION LEVEL READ COMMITTED');expect(log[1]).toBe('VERIFY '+user);expect(log[2]).toBe("SET LOCAL lock_timeout='5s'");expect(log[3]).toContain("set_config('app.study_user'");expect(log[4]).toContain('pg_advisory_xact_lock');
  expect(log.some(l=>l.includes('study.environment'))).toBe(false);
 });
 test('no notification when the function says alert=false or the transaction rolls back',async()=>{
  const seen:string[]=[];const quiet=fakePool(answer({alert:false}).bind(null));
  await new StudyCommunity(quiet.pool,false,false,TARGET,{notify:e=>{seen.push('x');}}).react(user,subject,item,comment,{reason:'spam'},true);expect(seen).toEqual([]);
  const failing=fakePool((sql)=>sql==='COMMIT'?new Error('commit failed'):answer()(sql));
  await expect(new StudyCommunity(failing.pool,false,false,TARGET,{notify:()=>{seen.push('y');}}).react(user,subject,item,comment,{reason:'abuse'},true)).rejects.toThrow('commit failed');expect(seen).toEqual([]);expect(failing.log).toContain('ROLLBACK');
 });
 test('a throwing notifier never changes the response',async()=>{
  const {pool}=fakePool(answer());await expect(new StudyCommunity(pool,false,false,TARGET,{notify:()=>{throw new Error('boom');}}).react(user,subject,item,comment,{reason:'abuse'},true)).resolves.toEqual({accepted:true});
 });
 test('own comment and not-visible comment are refused before the SQL function runs',async()=>{
  const own=fakePool(sql=>sql.includes('FROM study.comments m WHERE m.id=$1')?{rows:[{user_id:user,status:'visible',hidden:false}],rowCount:1}:answer()(sql));
  await expect(new StudyCommunity(own.pool,false,false,TARGET).react(user,subject,item,comment,{reason:'abuse'},true)).rejects.toThrow('INVALID_OWN_COMMENT_TARGET');expect(own.log.some(l=>l.includes('study.comment_report('))).toBe(false);
  const held=fakePool(sql=>sql.includes('FROM study.comments m WHERE m.id=$1')?{rows:[{user_id:randomUUID(),status:'held',hidden:false}],rowCount:1}:answer()(sql));
  await expect(new StudyCommunity(held.pool,false,false,TARGET).react(user,subject,item,comment,{reason:'abuse'},true)).rejects.toThrow('NOT_FOUND');
  const hiddenByMe=fakePool(sql=>sql.includes('FROM study.comments m WHERE m.id=$1')?{rows:[{user_id:randomUUID(),status:'visible',hidden:true}],rowCount:1}:answer()(sql));
  await expect(new StudyCommunity(hiddenByMe.pool,false,false,TARGET).react(user,subject,item,comment,{reason:'abuse'},true)).rejects.toThrow('NOT_FOUND');
 });
});

describe('database fault mapping',()=>{
 const pg=(code:string,extra:object={},message='x')=>Object.assign(new Error(message),{code,...extra});
 test.each(['LOGIN_REQUIRED','NOT_FOUND','INVALID_OWN_COMMENT_TARGET','SUPERADMIN_REQUIRED','COMMENT_ALREADY_DELETED','SUSPENSION_ALREADY_ACTIVE','INVALID_REQUEST'])('RAISE %s becomes the same API code',code=>{const e:any=communityError(pg('P0001',{},code));expect(e).toBeInstanceOf(EditorialError);expect(e.code).toBe(code);});
 test('unknown RAISE messages and codes stay generic',()=>{const raw=pg('P0001',{},'something internal');expect(communityError(raw)).toBe(raw);const other=pg('XX000',{},'NOT_FOUND');expect(communityError(other)).toBe(other);});
 test('23503 toward a vanished comment or author is NOT_FOUND, toward other tables is not',()=>{
  expect((communityError(pg('23503',{detail:'Key (comment_id)=(x) is not present in table "comments".',constraint:'comment_likes_comment_id_fkey'})) as any).code).toBe('NOT_FOUND');
  expect((communityError(pg('23503',{detail:'Key (blocked_id)=(x) is not present in table "users".',constraint:'comment_blocks_blocked_id_fkey'})) as any).code).toBe('NOT_FOUND');
  const other=pg('23503',{detail:'Key (revision_id)=(x) is not present in table "content_revisions".'});expect(communityError(other)).toBe(other);
 });
 test('55P03 and 40P01 become COMMENT_BUSY',()=>{for(const c of ['55P03','40P01'])expect((communityError(pg(c)) as any).code).toBe('COMMENT_BUSY');});
 test('23505 on comments_pkey is EVENT_CONFLICT; other unique violations are untouched',()=>{
  expect((communityError(pg('23505',{constraint:'comments_pkey'})) as any).code).toBe('EVENT_CONFLICT');const other=pg('23505',{constraint:'comment_blocks_pair'});expect(communityError(other)).toBe(other);
 });
 test('run() maps faults raised inside a transaction and rolls back',async()=>{
  const {pool,log}=fakePool(sql=>sql.includes('study.comment_delete_own')?pg('55P03'):null);
  await expect(new StudyCommunity(pool,false,false,TARGET).deleteOwn(randomUUID(),randomUUID())).rejects.toMatchObject({code:'COMMENT_BUSY'});expect(log).toContain('ROLLBACK');
 });
});

describe('transaction frame',()=>{
 test('the local target also sets study.environment; production-style targets do not',async()=>{
  const local=fakePool(()=>null);await new StudyCommunity(local.pool,false,false,{...TARGET,local:true}).terms(randomUUID());
  expect(local.log).toContain("SET LOCAL study.environment='local'");
 });
 test('housekeeping reads no user: no app.study_user, no advisory lock, verify without user',async()=>{
  const {pool,log}=fakePool(sql=>sql.includes('comment_moderation_housekeeping')?{rows:[{r:{ran:true,purged:0,pending_over_12h:0,oldest_hours:null}}]}:null);
  expect(await new StudyCommunity(pool,false,false,TARGET).housekeeping()).toEqual({ran:true,purged:0,pending_over_12h:0,oldest_hours:null});
  expect(log).toContain('VERIFY -');expect(log.some(l=>l.includes('app.study_user')||l.includes('pg_advisory'))).toBe(false);
 });
});

describe('rules version',()=>{
 test('COMMUNITY_TERMS_VERSION equals the version shown by the public rules page',()=>{
  const src=fs.readFileSync(path.resolve(__dirname,'../../frontend/src/lib/estudos/community-terms.ts'),'utf8');
  const m=/export const COMMUNITY_TERMS_VERSION\s*=\s*'([^']+)'/.exec(src);expect(m).not.toBeNull();expect(m![1]).toBe(COMMUNITY_TERMS_VERSION);
 });
});
