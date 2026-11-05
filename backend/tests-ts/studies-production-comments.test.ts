import {randomUUID} from 'node:crypto';
import type {Server} from 'node:http';

import {Pool} from 'pg';
import {createProductionStudyApp,resolveCommentsMode} from '../src/studies-production-http';
import {PRODUCTION_STUDY_TARGET,PRODUCTION_EXECUTABLE_FUNCTIONS,PRODUCTION_COMMENT_FUNCTIONS,PRODUCTION_PROJECT,PRODUCTION_DATABASE_ROLE,COMMENT_OBJECTS_SQL,commentObjectsPresent,previewObjectsPresent} from '../src/services/studies/production';
import {StudyCommunity,COMMUNITY_TERMS_VERSION} from '../src/services/studies/community';
import {StudyRuntimeTarget} from '../src/services/studies/runtime-target';

const OK_VERIFY_ROW={role:PRODUCTION_DATABASE_ROLE,project_ref:PRODUCTION_PROJECT,editorial_write:false,catalog_write:false,privileged:false,can_validate:false,member_of_role:false,unsafe_table:false,extra_function:false};
function fakePool(options:{verify?:object;onQuery?:(sql:string,params?:unknown[])=>void}={}){
 const queries:{sql:string;params?:unknown[]}[]=[];
 const client={query:async(sql:string,params?:unknown[])=>{queries.push({sql,params});options.onQuery?.(sql,params);if(sql.includes('production_runtime'))return {rows:[options.verify??OK_VERIFY_ROW]};return {rows:[],rowCount:0};},release:()=>undefined};
 return {pool:{connect:async()=>client,query:client.query} as unknown as Pool,queries};
}
const PROD_ENV=(extra:Record<string,string>={})=>({NODE_ENV:'production',STUDY_SUPABASE_URL:'https://lijmhbstgdinsukovyfl.supabase.co',STUDY_SUPABASE_ANON_KEY:'x'.repeat(40),GIT_COMMIT:'abc123',...extra}) as unknown as NodeJS.ProcessEnv;
const TELEGRAM={TELEGRAM_BOT_TOKEN:'123:secret',TELEGRAM_CHAT_IDS:'42'};

describe('production EXECUTE allowlist (v2.1 N1)',()=>{
 test('7 evidence/runtime + 8 public comment functions, schema qualified, private helper excluded',()=>{
  expect(PRODUCTION_EXECUTABLE_FUNCTIONS).toHaveLength(15);expect(PRODUCTION_COMMENT_FUNCTIONS).toHaveLength(8);
  expect(PRODUCTION_EXECUTABLE_FUNCTIONS.every(f=>/^study\.[a-z_]+\(.*\)$/.test(f))).toBe(true);
  expect(PRODUCTION_EXECUTABLE_FUNCTIONS).toEqual(expect.arrayContaining(['study.hash_json(jsonb)','study.learning_payload_hash(uuid)','study.resolve_adoptions(uuid,bigint)','study.learner_catalog_lock()','study.prune_learner_telemetry()','study.university_release_is_reviewed(uuid)','study.topic_usage_statistics(uuid,uuid,uuid[])','study.comment_report(uuid,uuid,uuid,text)','study.comment_delete_own(uuid)','study.comment_moderation_queue(text)','study.comment_moderate(uuid,text)','study.comment_suspend_author(uuid,text)','study.comment_active_suspensions()','study.comment_lift_suspension(uuid)','study.comment_moderation_housekeeping()']));
  expect(PRODUCTION_EXECUTABLE_FUNCTIONS.join(',')).not.toContain('_comment_moderator');expect(new Set(PRODUCTION_EXECUTABLE_FUNCTIONS).size).toBe(15);
 });
 test('verify() filters with to_regprocedure(text) (never ::regprocedure literals) and binds the list',async()=>{
  const {pool,queries}=fakePool();const c=await pool.connect();await PRODUCTION_STUDY_TARGET.verify(c,randomUUID());
  const q=queries.find(x=>x.sql.includes('extra_function'))!;expect(q.sql).toContain('to_regprocedure(x)::oid');expect(q.sql).toContain('unnest($1::text[])');expect(q.sql).toContain('f IS NOT NULL');expect(q.sql).not.toContain('::regprocedure');expect(q.sql).not.toContain('<>ALL');
  expect(q.params).toEqual([PRODUCTION_EXECUTABLE_FUNCTIONS]);
 });
 test('verify() still refuses an extra EXECUTE and sets the caller',async()=>{
  const bad=fakePool({verify:{...OK_VERIFY_ROW,extra_function:true}});await expect(PRODUCTION_STUDY_TARGET.verify(await bad.pool.connect())).rejects.toThrow('UNENROLLED_PRODUCTION_DATABASE');
  const user=randomUUID();const ok=fakePool();await PRODUCTION_STUDY_TARGET.verify(await ok.pool.connect(),user);expect(ok.queries.at(-1)).toMatchObject({params:[user]});
 });
 test('0027 object probe lists tables and the 8 public functions and degrades to false on error',async()=>{
  expect(COMMENT_OBJECTS_SQL).toContain("to_regclass('study.comment_blocks')");expect(COMMENT_OBJECTS_SQL).toContain('to_regprocedure(f) IS NULL');
  expect(await commentObjectsPresent({query:async()=>({rows:[{present:true}]})} as unknown as Pool)).toBe(true);
  expect(await commentObjectsPresent({query:async()=>({rows:[{present:false}]})} as unknown as Pool)).toBe(false);
  expect(await commentObjectsPresent({query:async()=>{throw new Error('down');}} as unknown as Pool)).toBe(false);
 });
});

describe('preview capability detection before mounting the production learner',()=>{
 test.each([true,false,undefined,'true'])('only a verified SQL boolean enables the capability: %s',async present=>{
  const pool={query:async()=>({rows:[{present}]})} as unknown as Pool;
  expect(await previewObjectsPresent(pool)).toBe(present===true);
 });
 test('an unavailable database fails startup instead of assuming preview access',async()=>{
  const pool={query:async()=>{throw new Error('fixture database unavailable');}} as unknown as Pool;
  await expect(previewObjectsPresent(pool)).rejects.toThrow('fixture database unavailable');
 });
});

describe('comments mode resolution (v2.1 N3)',()=>{
 test.each([
  [{},true,{enabled:false,alerts:false}],
  [{STUDY_COMMENTS_ENABLED:'false',...TELEGRAM},true,{enabled:false,alerts:true}],
  [{STUDY_COMMENTS_ENABLED:'true'},true,{enabled:false,alerts:false,degraded:'telegram_not_configured'}],
  [{STUDY_COMMENTS_ENABLED:'true',TELEGRAM_BOT_TOKEN:'t'},true,{enabled:false,alerts:false,degraded:'telegram_not_configured'}],
  [{STUDY_COMMENTS_ENABLED:'true',TELEGRAM_BOT_TOKEN:'t',TELEGRAM_CHAT_IDS:'abc, ,12x,@a'},true,{enabled:false,alerts:false,degraded:'telegram_not_configured'}],
  [{STUDY_COMMENTS_ENABLED:'true',TELEGRAM_BOT_TOKEN:'t',TELEGRAM_CHAT_IDS:'bad, 42 ,42,-100'},true,{enabled:true,alerts:true}],
  [{STUDY_COMMENTS_ENABLED:'true',TELEGRAM_BOT_TOKEN:'t',TELEGRAM_CHAT_ID:'42'},true,{enabled:false,alerts:false,degraded:'telegram_not_configured'}],
  [{STUDY_COMMENTS_ENABLED:'true',...TELEGRAM},false,{enabled:false,alerts:true,degraded:'comment_objects_missing'}],
  [{STUDY_COMMENTS_ENABLED:'true',...TELEGRAM},true,{enabled:true,alerts:true}],
 ])('%j objects=%s',(env,objects,expected)=>expect(resolveCommentsMode(env as NodeJS.ProcessEnv,objects as boolean)).toEqual(expected));
});

describe('production app wiring',()=>{
 let server:Server|undefined;let base='';let authCalls=0;const logs:string[]=[];
 async function start(env:NodeJS.ProcessEnv,commentObjects:boolean,previewObjects?:boolean){
  const {pool}=fakePool();authCalls=0;logs.length=0;
  const {app}=createProductionStudyApp(pool,env,{commentObjects,previewObjects,log:m=>logs.push(m),baseAuth:(_q,res,next)=>{authCalls++;res.locals.studyUserId=USER;next();}});
  await new Promise<void>(r=>{server=app.listen(0,'127.0.0.1',()=>r());});const a=server!.address();if(!a||typeof a==='string')throw Error('TCP listener required');base=`http://127.0.0.1:${a.port}`;
 }
 const USER='11111111-1111-4111-8111-111111111111';
 afterEach(async()=>{if(server)await new Promise<void>(r=>server!.close(()=>r()));server=undefined;});
 const post=(p:string,body:unknown={})=>fetch(base+p,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
 const remaining=(r:Response)=>Number(/r=(\d+)/.exec(r.headers.get('ratelimit')??'')?.[1]);

 test.each([undefined,false,true])('health exposes previews only after the startup object probe: %s',async previewObjects=>{
  await start(PROD_ENV({STUDY_MAINTAINER_PREVIEWS:'true'}),false,previewObjects);
  const health=await fetch(base+'/health');expect(health.status).toBe(200);
  const body=await health.json() as {features:string[]};
  expect(body.features.includes('maintainer_preview')).toBe(previewObjects===true);
  expect(body.features).toContain('study');expect(body.features).toContain('telemetry');
 });
 test('flag off: status says false, comment routes answer 404 COMMENTS_DISABLED, study routes unaffected',async()=>{
  await start(PROD_ENV(),true);
  const status=await fetch(base+'/studies/community/status');expect(status.status).toBe(200);expect(await status.json()).toEqual({comments:false,rules_version:COMMUNITY_TERMS_VERSION});expect(status.headers.get('cache-control')).toBe('private, no-store');
  for(const [m,p] of [['GET','/studies/subjects/s/content/i/comments'],['POST','/studies/subjects/s/content/i/comments'],['POST','/studies/comments/c/delete'],['GET','/studies/community/blocks'],['POST','/studies/community/terms'],['GET','/studies/community/terms'],['GET','/studies/moderation/reports'],['POST','/studies/moderation/c/suspend-author']]){
   const r=await fetch(base+p,{method:m,headers:{'Content-Type':'application/json'},body:m==='POST'?'{}':undefined});expect([m,p,r.status,await r.json()]).toEqual([m,p,404,{error:'COMMENTS_DISABLED'}]);
  }
  expect((await fetch(base+'/studies/activity')).status).not.toBe(404);
 });
 test('flag on: comment, community and moderation routes are mounted; exams stay unmounted',async()=>{
  await start(PROD_ENV({STUDY_COMMENTS_ENABLED:'true',...TELEGRAM}),true);
  expect(await (await fetch(base+'/studies/community/status')).json()).toEqual({comments:true,rules_version:COMMUNITY_TERMS_VERSION});
  const terms=await post('/studies/community/terms',{version:'wrong'});expect(terms.status).toBe(400);expect(await terms.json()).toEqual({error:'INVALID_REQUEST'});
  const queue=await fetch(base+'/studies/moderation/reports?state=bogus');expect(queue.status).toBe(400);
  const del=await post('/studies/comments/not-a-uuid/delete');expect(del.status).toBe(400);
  for(const [m,p] of [['POST','/studies/exams'],['GET','/studies/exams/x'],['GET','/studies/subjects/s/exam-blueprint'],['POST','/studies/exams/x/finish']]){const r=await fetch(base+p,{method:m,headers:{'Content-Type':'application/json'},body:m==='POST'?'{}':undefined});expect([p,r.status,await r.json()]).toEqual([p,404,{error:'NOT_FOUND'}]);}
 });
 test('unauthenticated requests never reach a route (auth is app level)',async()=>{
  const {pool}=fakePool();const {app}=createProductionStudyApp(pool,PROD_ENV({STUDY_COMMENTS_ENABLED:'true',...TELEGRAM}),{commentObjects:true,baseAuth:(_q,res)=>{res.status(401).json({error:'LOGIN_REQUIRED'});}});
  await new Promise<void>(r=>{server=app.listen(0,'127.0.0.1',()=>r());});const a=server!.address() as any;base=`http://127.0.0.1:${a.port}`;
  for(const p of ['/studies/community/status','/studies/community/terms','/studies/moderation/reports','/studies/activity','/studies/telemetry/devices'])expect((await fetch(base+p)).status).toBe(401);
 });
 test('one authentication and one rate-limit count per request, telemetry included',async()=>{
  await start(PROD_ENV({STUDY_COMMENTS_ENABLED:'true',...TELEGRAM}),true);
  const paths=['/studies/community/status','/studies/community/terms','/studies/telemetry/devices','/studies/activity'];
  let previous:number|null=null;
  for(const p of paths){const before=authCalls;const r=await fetch(base+p);expect(authCalls-before).toBe(1);const left=remaining(r);expect(Number.isFinite(left)).toBe(true);if(previous!==null)expect(previous-left).toBe(1);previous=left;}
  const r=await post('/studies/telemetry/batches',{});expect(r.status).toBe(400);expect(previous!-remaining(r)).toBe(1);
 });
 test('/health lists comments only when on and exposes moderation_alerts',async()=>{
  await start(PROD_ENV({STUDY_COMMENTS_ENABLED:'true',...TELEGRAM}),true);
  let body:any=await (await fetch(base+'/health')).json();expect(body).toMatchObject({status:'ok',features:['study','telemetry','comments'],moderation_alerts:true});expect(body.comments_degraded).toBeUndefined();expect(JSON.stringify(body)).not.toContain('secret');
  await new Promise<void>(r=>server!.close(()=>r()));
  await start(PROD_ENV(),true);body=await (await fetch(base+'/health')).json();expect(body).toMatchObject({features:['study','telemetry'],moderation_alerts:false});
 });
 test('flag on but Telegram missing: degrades to off, health says why, loud log, study keeps serving',async()=>{
  await start(PROD_ENV({STUDY_COMMENTS_ENABLED:'true'}),true);
  const body:any=await (await fetch(base+'/health')).json();expect(body.features).toEqual(['study','telemetry']);expect(body.moderation_alerts).toBe(false);expect(body.comments_degraded).toBe('telegram_not_configured');
  expect(logs.join('\n')).toContain('COMMENTS DISABLED');expect(logs.join('\n')).toContain('telegram_not_configured');
  expect((await fetch(base+'/studies/community/terms')).status).toBe(404);expect((await fetch(base+'/studies/activity')).status).not.toBe(404);
 });
 test('flag on but 0027 objects missing: degrades to off',async()=>{
  await start(PROD_ENV({STUDY_COMMENTS_ENABLED:'true',...TELEGRAM}),false);
  const body:any=await (await fetch(base+'/health')).json();expect(body.features).toEqual(['study','telemetry']);expect(body.comments_degraded).toBe('comment_objects_missing');expect(body.moderation_alerts).toBe(true);
  expect(await (await fetch(base+'/studies/community/status')).json()).toMatchObject({comments:false});
 });
});

/** Fake client answering the gate and content queries so StudyCommunity logic can be exercised without a database. */
function communityHarness(options:{universityReviews?:boolean;terms?:boolean;suspended?:boolean;prior?:object|null;insertError?:Error}={}){
 const subject=randomUUID(),item=randomUUID(),revision=randomUUID();const log:{sql:string;params?:unknown[]}[]=[];
 const handler=(sql:string,params?:unknown[])=>{log.push({sql,params});
  if(sql.includes('FROM study.subjects s JOIN'))return {rows:[{id:subject,slug:'calculo-1',context:{},release_id:randomUUID()}]};
  if(sql.includes('study.resolve_adoptions($1) a JOIN'))return {rows:[{id:revision,kind:'theory',item_id:item}]};
  if(sql.includes('learner_theory_reads'))return {rows:[{}],rowCount:1};
  if(sql.includes('community_terms_acceptances'))return {rows:options.terms===false?[]:[{}],rowCount:options.terms===false?0:1};
  if(sql.includes('comment_suspensions'))return {rows:options.suspended?[{}]:[],rowCount:options.suspended?1:0};
  if(sql.includes("status='visible'")&&sql.includes('FROM study.comments WHERE id=$1'))return {rows:[{}],rowCount:1};
  if(sql.startsWith('SELECT EXISTS(SELECT 1 FROM study.comments m'))return {rows:[{h:false}]};
  if(sql.includes('FROM study.comments WHERE id=$1'))return {rows:options.prior?[options.prior]:[],rowCount:options.prior?1:0};
  if(sql.includes("count(*)::int n FROM study.comments"))return {rows:[{n:0}]};
  if(sql.startsWith('INSERT INTO study.comments')&&options.insertError)throw options.insertError;
  return {rows:[],rowCount:0};};
 const client={query:async(sql:string,params?:unknown[])=>handler(sql,params),release:()=>undefined};
 const target:StudyRuntimeTarget={universityReviews:options.universityReviews,verify:async()=>undefined,lockCatalog:async()=>undefined};
 return {community:new StudyCommunity({connect:async()=>client} as unknown as Pool,false,false,target),subject,item,log,revision};
}
describe('community service behaviour without a database',()=>{
 const user=randomUUID();
 test('university_review receipts are accepted for comments only on the production target',async()=>{
  const prod=communityHarness({universityReviews:true});await prod.community.comments(user,prod.subject,prod.item);
  const sql=prod.log.find(l=>l.sql.includes('study.resolve_adoptions($1) a JOIN'))!.sql;expect(sql).toContain("m.mode='university_review'");expect(sql).toContain('study.university_release_is_reviewed($1)');
  const local=communityHarness();await local.community.comments(user,local.subject,local.item);expect(local.log.find(l=>l.sql.includes('study.resolve_adoptions($1) a JOIN'))!.sql).not.toContain('university_review');
 });
 test('terms not accepted: empty list with terms_required and the current version',async()=>{
  const h=communityHarness({terms:false});expect(await h.community.comments(user,h.subject,h.item)).toEqual({items:[],next_before:null,hidden_by_you:false,terms_required:true,terms_version:COMMUNITY_TERMS_VERSION});
  expect(h.log.some(l=>l.sql.includes('FROM study.comments m WHERE m.subject_id'))).toBe(false);
 });
 const body={event_id:randomUUID(),body:'Boa questão, obrigado!'};
 test('missing terms and active suspension refuse before anything is stored',async()=>{
  const a=communityHarness({terms:false});await expect(a.community.comment(user,a.subject,a.item,body)).rejects.toThrow('COMMENT_TERMS_REQUIRED');expect(a.log.some(l=>l.sql.startsWith('INSERT INTO study.comments'))).toBe(false);
  const b=communityHarness({suspended:true});await expect(b.community.comment(user,b.subject,b.item,body)).rejects.toThrow('COMMENT_SUSPENDED');expect(b.log.some(l=>l.sql.startsWith('INSERT INTO study.comments'))).toBe(false);
 });
 test.each([['fale comigo em fulano@gmail.com','INVALID_COMMENT_CONTACT'],['seu idiota','INVALID_COMMENT_TERMS']])('filter: %s -> %s and nothing is stored',async(text,code)=>{
  const h=communityHarness();await expect(h.community.comment(user,h.subject,h.item,{event_id:randomUUID(),body:text})).rejects.toThrow(code);
  expect(h.log.some(l=>/^(INSERT|UPDATE|DELETE)/.test(l.sql)&&!l.sql.includes('set_config'))).toBe(false);expect(h.log.some(l=>l.sql==='ROLLBACK')).toBe(true);
 });
 test('accepted comments store the filter version',async()=>{
  const h=communityHarness();expect(await h.community.comment(user,h.subject,h.item,body)).toEqual({id:body.event_id,accepted:true,replayed:false});
  const insert=h.log.find(l=>l.sql.startsWith('INSERT INTO study.comments'))!;expect(insert.sql).toContain('filter_version');expect(insert.params!.at(-1)).toMatch(/^2026-/);
 });
 test('replay of a deleted comment succeeds without comparing the hash; another user conflicts',async()=>{
  const deleted=communityHarness({prior:{user_id:user,status:'deleted_by_author',request_hash:'deleted'}});
  expect(await deleted.community.comment(user,deleted.subject,deleted.item,{event_id:body.event_id,body:'completamente outro texto'})).toEqual({id:body.event_id,accepted:true,replayed:true});
  const other=communityHarness({prior:{user_id:randomUUID(),status:'deleted_by_author',request_hash:'deleted'}});await expect(other.community.comment(user,other.subject,other.item,body)).rejects.toThrow('EVENT_CONFLICT');
  const changed=communityHarness({prior:{user_id:user,status:'visible',request_hash:'not-the-hash'}});await expect(changed.community.comment(user,changed.subject,changed.item,body)).rejects.toThrow('EVENT_CONFLICT');
 });
 test('event id of another user that RLS hides collides on comments_pkey and becomes EVENT_CONFLICT',async()=>{
  const h=communityHarness({insertError:Object.assign(new Error('duplicate key'),{code:'23505',constraint:'comments_pkey'})});await expect(h.community.comment(user,h.subject,h.item,body)).rejects.toThrow('EVENT_CONFLICT');
 });
 test('a comment deleted by a concurrent account erasure (FK to study.comments) is NOT_FOUND, lock waits are COMMENT_BUSY',async()=>{
  const fk=communityHarness({insertError:Object.assign(new Error('fk'),{code:'23503',detail:'Key (parent_id)=(x) is not present in table "comments".'})});await expect(fk.community.comment(user,fk.subject,fk.item,{...body,parent_id:randomUUID()})).rejects.toMatchObject({code:'NOT_FOUND'});
  const busy=communityHarness({insertError:Object.assign(new Error('lock'),{code:'55P03'})});await expect(busy.community.comment(user,busy.subject,busy.item,body)).rejects.toMatchObject({code:'COMMENT_BUSY'});
 });
 test('terms: only the current version can be accepted',async()=>{
  const h=communityHarness();await expect(h.community.acceptTerms(user,{version:'2020-01-01'})).rejects.toThrow('INVALID_REQUEST');await expect(h.community.acceptTerms(user,{version:COMMUNITY_TERMS_VERSION,extra:1})).rejects.toThrow('INVALID_REQUEST');
  expect(await h.community.acceptTerms(user,{version:COMMUNITY_TERMS_VERSION})).toEqual({accepted:true,version:COMMUNITY_TERMS_VERSION});expect(h.log.find(l=>l.sql.includes('INSERT INTO study.community_terms_acceptances'))!.sql).toContain('ON CONFLICT DO NOTHING');
 });
});
