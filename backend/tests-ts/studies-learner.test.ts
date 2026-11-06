import fs from 'node:fs';
import path from 'node:path';
import { randomBytes,randomUUID } from 'node:crypto';
import dotenv from 'dotenv';
import express from 'express';
import { createClient } from '@supabase/supabase-js';
import { Pool } from 'pg';
import { LearnerService,publicQuestion,gradeAnswer,streakFrom,SCHEDULER_PARAMETERS } from '../src/services/studies/learner';
import { createLearnerAuthenticator,createLearnerRouter } from '../src/services/studies/learner-router';
import { localPool,transaction } from '../src/services/studies/database';
import { EditorialService } from '../src/services/studies/editorial';
import { LocalTestValidator,Validator } from '../src/services/studies/validator';
import { Manifest,sha } from '../src/services/studies/contracts';
import { learnerPort } from '../src/studies-http';
const xp=JSON.parse(fs.readFileSync(path.resolve(__dirname,'../../docs/nofluxo-dos-estudos/xp-v1.json'),'utf8'));
const root=path.resolve(__dirname,'../..');
const integration=process.env.STUDY_INTEGRATION==='1'?describe:describe.skip;

describe('learner public envelope and scheduler policy',()=>{
 test('only intentional public fields survive a hostile editorial payload',()=>{
  const q:any={item_id:randomUUID(),revision_id:randomUUID(),payload:{format:'ABCD',stem:'Q',difficulty:2,correct_option_id:'A',explanation:'Secret',generation_metadata:{secret:true},options:[{id:'A',text:'A',secret:'key'},{id:'B',text:'B',explanation:'secret'}]}};
  const dto:any=publicQuestion(q);expect(Object.keys(dto).sort()).toEqual(['difficulty','format','item_id','options','revision_id','stem']);expect(dto.options).toEqual([{id:'A',text:'A'},{id:'B',text:'B'}]);expect(JSON.stringify(dto)).not.toContain('Secret');
 });
 test('CE answers cannot exploit truthiness; MC must be a real option',()=>{
  expect(()=>gradeAnswer({format:'CE',correct_boolean:true},'true')).toThrow('INVALID_ANSWER');
  expect(()=>gradeAnswer({format:'ABCD',options:[{id:'A'}],correct_option_id:'A'},'Z')).toThrow('INVALID_ANSWER');
  expect(gradeAnswer({format:'CE',correct_boolean:false},false)).toBe(true);
 });
 test('Auth availability failures return503 while invalid credentials remain401',async()=>{
  const request={header:()=> 'Bearer invalid-test-token'};const response:any={locals:{},status:jest.fn().mockReturnThis(),json:jest.fn().mockReturnThis()};
  const fetchSpy=jest.spyOn(global,'fetch').mockResolvedValue(new Response(JSON.stringify({message:'Service temporarily unavailable'}),{status:503,headers:{'Content-Type':'application/json'}}));
  const middleware:any=createLearnerAuthenticator('http://127.0.0.1:58421','a'.repeat(48));await middleware(request,response,jest.fn());expect(response.status).toHaveBeenCalledWith(503);expect(response.json).toHaveBeenCalledWith({error:'AUTH_UNAVAILABLE'});fetchSpy.mockRestore();
 });
 test('only exact local auth endpoint is accepted; scheduler fuzz is disabled',()=>{
  for(const url of ['https://example.supabase.co','http://127.0.0.1:54321','http://127.0.0.1:58421/auth','http://127.0.0.1:58421?host=remote'])expect(()=>createLearnerAuthenticator(url,'a'.repeat(48))).toThrow('LOCAL_AUTH_REQUIRED');
  expect(SCHEDULER_PARAMETERS.enable_fuzz).toBe(false);expect(SCHEDULER_PARAMETERS.request_retention).toBe(0.9);
 });
});
describe('topic statistics HTTP projection',()=>{
 test('failure diagnostics include only route templates, status and timing',async()=>{
  const subject=randomUUID(),node=randomUUID(),user=randomUUID();const logs:string[]=[];
  const app=express();
  app.use('/studies',createLearnerRouter({topicStatistics:async()=>{throw Error('private database detail');}} as any,
   (_req,res,next)=>{res.locals.studyUserId=user;next();},line=>logs.push(line)));
  const server=app.listen(0,'127.0.0.1');await new Promise<void>(r=>server.once('listening',r));
  try{
   const url='http://127.0.0.1:'+((server.address() as any).port)+'/studies/subjects/'+subject+'/topic-statistics?node_id='+node;
   expect((await fetch(url,{headers:{Authorization:'Bearer private-test-token'}})).status).toBe(503);
   expect(logs.map(line=>JSON.parse(line))).toEqual([{event:'study_request',method:'get',route:'/subjects/:id/topic-statistics',
    status:503,duration_ms:expect.any(Number),handler_ms:expect.any(Number)}]);
  }finally{await new Promise<void>((resolve,reject)=>server.close(error=>error?reject(error):resolve()));}
 });
 test('authenticated selector reaches the service and responses cannot be cached',async()=>{
  const user=randomUUID(), subject=randomUUID(), node=randomUUID();
  const topicStatistics=jest.fn().mockResolvedValue({app_usage:{status:'insufficient_sample'}});
  const app=express();app.use('/studies',createLearnerRouter({topicStatistics} as any,(_req,res,next)=>{res.locals.studyUserId=user;next();}));
  const server=app.listen(0,'127.0.0.1');await new Promise<void>(r=>server.once('listening',r));
  try{const response=await fetch('http://127.0.0.1:'+((server.address() as any).port)+'/studies/subjects/'+subject+'/topic-statistics?node_id='+node);
   expect(response.status).toBe(200);expect(response.headers.get('cache-control')).toBe('private, no-store');
   expect(topicStatistics).toHaveBeenCalledWith(user,subject,{node_id:node});
   expect(await response.json()).toEqual({app_usage:{status:'insufficient_sample'}});
  }finally{await new Promise<void>((resolve,reject)=>server.close(error=>error?reject(error):resolve()));}
 });
});
describe('activity streak rule and learner port',()=>{
 const T='2026-10-15';
 test('streakFrom: empty, yesterday only, today+yesterday, gaps, older longer run, injected today',()=>{
  expect(streakFrom([],T)).toEqual({current:0,longest:0,today_active:false});
  expect(streakFrom(['2026-10-14'],T)).toEqual({current:1,longest:1,today_active:false});
  expect(streakFrom(['2026-10-14','2026-10-15'],T)).toEqual({current:2,longest:2,today_active:true});
  expect(streakFrom(['2026-10-13'],T)).toEqual({current:0,longest:1,today_active:false});
  expect(streakFrom(['2026-10-15','2026-10-13','2026-10-12'],T)).toEqual({current:1,longest:2,today_active:true});
  expect(streakFrom(['2026-09-01','2026-09-02','2026-09-03','2026-09-04','2026-10-14','2026-10-15','2026-10-15'],T)).toEqual({current:2,longest:4,today_active:true});
  expect(streakFrom(['2026-02-28','2026-03-01'],'2026-03-01')).toEqual({current:2,longest:2,today_active:true});
  expect(streakFrom(['2026-10-14'],'2026-10-20')).toEqual({current:0,longest:1,today_active:false});
 });
 test('learnerPort accepts only 58430 and 58433',()=>{
  expect(learnerPort({})).toBe(58430);expect(learnerPort({STUDY_LEARNER_PORT:'58430'})).toBe(58430);expect(learnerPort({STUDY_LEARNER_PORT:'58433'})).toBe(58433);
  for(const bad of ['58434','abc','','58433.0','0x72b1','-58430'])expect(()=>learnerPort({STUDY_LEARNER_PORT:bad})).toThrow('LOCAL_LEARNER_PORT_REQUIRED');
 });
 test('xp-v1 fixture is the documented rule set',()=>{expect(xp).toMatchObject({rules:'xp-v1',timezone:'America/Sao_Paulo',days:42});});
});
integration('authenticated learner workflow on real PostgreSQL and local Supabase Auth',()=>{
 const pgTest=(name:string,fn:()=>Promise<void>)=>test(name,fn,60000);
 // Real Auth/editorial fixtures get explicit bounded lifecycle budgets under native-build load.
 // Pure tests retain their unit default; runtime Auth/SQL/lock deadlines remain unchanged.
 let pool:Pool,service:LearnerService,editor:EditorialService,env:Record<string,string>,userA:string,userB:string,tokenA:string,tokenB:string;
 let server:ReturnType<express.Express['listen']>,base:string;
 const secret=randomBytes(48).toString('base64url');
 // Synthetic fixture transport only. This is not a model/API semantic-validation claim.
 const fixtureValidator:Validator={provider:'fixture-no-api',model:'synthetic-test-only',mode:'semantic',reserveMicrousd:()=>0,validate:p=>new LocalTestValidator().validate(p)};
 async function fixture(count=20,development=false,localTest=false):Promise<any> {
  const fixtureMode=development?'local_review':localTest?'local_test':'semantic';
  const fixtureEditor=fixtureMode==='semantic'?editor:new EditorialService(pool,secret,{...fixtureValidator,mode:fixtureMode},localTest,development);
  const subject=randomUUID();let topic:string,node:string,taxonomy:string,category:string,objectives:any[];
  await transaction(pool,async c=>{
   const t=(await c.query(`SELECT r.* FROM study.topic_revisions r JOIN study.topics t ON t.id=r.topic_id WHERE t.slug='modelos-servico-nuvem' AND r.status='published' ORDER BY r.revision_no DESC LIMIT 1`)).rows[0];topic=t.id;objectives=t.objectives;
   const cl=(await c.query('SELECT taxonomy_release_id,category_id FROM study.topic_classifications WHERE topic_revision_id=$1 AND valid_to_seq IS NULL LIMIT 1',[topic])).rows[0];taxonomy=cl.taxonomy_release_id;category=cl.category_id;
   await c.query(`INSERT INTO study.subjects(id,slug,title,kind,context) VALUES($1,$2,'Synthetic learner test','concurso',$3)`,[subject,(development?'cgu-infra-dev-learner-test-':'learner-test-')+subject,{test_fixture:true,...(development?{local_development_dataset:true}:{})}]);
   const rel=randomUUID();node=randomUUID();await c.query(`INSERT INTO study.curriculum_releases(id,subject_id,revision_no,title) VALUES($1,$2,1,'Synthetic learner baseline')`,[rel,subject]);
   await c.query('INSERT INTO study.curriculum_nodes(release_id,id,title,topic_revision_id) VALUES($1,$2,$3,$4)',[rel,node,'Cloud',topic]);
   await c.query('SELECT study.publish_curriculum_release($1)',[rel]);await c.query('INSERT INTO study.subject_heads(subject_id,release_id) VALUES($1,$2)',[subject,rel]);
  });
  const key='study_test_'+randomBytes(32).toString('base64url');await pool.query(`INSERT INTO study.editorial_keys(secret_hash,label,subject_ids,capabilities,expires_at) VALUES($1,'learner synthetic test',ARRAY[$2::uuid],ARRAY['read','read_library','stage','validate','publish','shared_write','load_development'],now()+interval '1 hour')`,[sha(key),subject]);
  const m=await fixtureEditor.prepare(key,subject,'Synthetic learner question bank','Local test, no real provider call') as Manifest;
  const src={id:randomUUID(),revision_id:randomUUID(),key:'learner-fixture-'+randomUUID(),title:'Synthetic cloud evidence',kind:'author_reference' as const,
   excerpt:'Synthetic test definition: SaaS provides a managed application; a SaaS provider manages its application. Controlled fixture to test grading and storage only.',locator:'Synthetic definition',rights_notes:'Synthetic test only'};
  m.sources=[src];
  for(let i=0;i<count;i++)m.contents.push({id:randomUUID(),revision_id:randomUUID(),kind:'question',origin:'ai_generated',expected_library_revision_id:null,
   family_id:randomUUID(),family_label:'Synthetic fixture '+i,author_label:'test',generation_metadata:{test_fixture:true},
   payload:i===0?{format:'ABCD',stem:'Na definição sintética, o que SaaS fornece?',options:['A','B','C','D'].map(id=>({id,text:id==='A'?'Aplicação gerenciada':'Distrator sintético '+id})),correct_option_id:'A',distractor_explanations:{B:'Não corresponde à definição.',C:'Não corresponde à definição.',D:'Não corresponde à definição.'},explanation:'Aplicação gerenciada pela definição sintética.',difficulty:1,difficulty_rationale:'Teste direto.'}:
   {format:'CE',stem:'Item sintético '+i+': SaaS fornece uma aplicação gerenciada.',correct_boolean:true,explanation:'Conforme a definição sintética.',difficulty:1,difficulty_rationale:'Teste direto.'},
   alignments:[{topic_revision_id:topic!,role:'primary',objective_keys:[]},{topic_revision_id:topic!,role:'assesses',objective_keys:[objectives![0].key]}],sources:[{source_revision_id:src.revision_id,locator:src.locator}],placements:[{node_id:node!,purpose:'guided'}]});
  m.contents.push({id:randomUUID(),revision_id:randomUUID(),kind:'theory',origin:'human_authored',expected_library_revision_id:null,family_id:null,author_label:'test',generation_metadata:{test_fixture:true},payload:{summary:'Definição sintética de SaaS',body_markdown:'SaaS fornece aplicação gerenciada. Conteúdo sintético de teste.'},alignments:[{topic_revision_id:topic!,role:'teaches',objective_keys:[objectives![0].key]}],sources:[{source_revision_id:src.revision_id,locator:src.locator}],placements:[{node_id:node!,purpose:'theory'}]});
  await publish(key,m,fixtureEditor);return {subject,topic:topic!,node:node!,key,taxonomy:taxonomy!,category:category!,objectives:objectives!};
 }
 async function publish(key:string,m:Manifest,publisher=editor):Promise<any>{const b=await publisher.stage(key,m,'learner-fixture-'+randomUUID()) as any;await publisher.validate(key,b.id);return publisher.publish(key,b.id,1);}
 const input=(s:any,slot:any,answer:any)=>({event_id:randomUUID(),session_id:s.id,slot_id:slot.id,answer,client_answered_at:'2099-01-01T00:00:00Z'});
 const right=(slot:any)=>slot.question.format==='CE'?true:'A';const wrong=(slot:any)=>slot.question.format==='CE'?false:'B';
 async function answer(s:any,correctCount:number,user=userA):Promise<any[]> {const a=[];for(const slot of s.slots)a.push(await service.submit(user,input(s,slot,slot.position<correctCount?right(slot):wrong(slot))));return a;}
 async function http(url:string,token:string|undefined,body?:any):Promise<{status:number;body:any}>{const response=await fetch(base+url,{method:body===undefined?'GET':'POST',headers:{...(token?{Authorization:'Bearer '+token}:{}),'Content-Type':'application/json','User-ID':userB},...(body===undefined?{}:{body:JSON.stringify(body)})});return {status:response.status,body:await response.json()};}
 beforeAll(async()=>{
  env=dotenv.parse(fs.readFileSync(root+'/.env.study-learner'));pool=localPool(env.STUDY_DATABASE_URL);service=new LearnerService(pool,true,true);editor=new EditorialService(pool,secret,fixtureValidator);
  const admin=createClient(env.STUDY_SUPABASE_URL,env.STUDY_SUPABASE_SERVICE_KEY,{auth:{persistSession:false,autoRefreshToken:false}});
  const credentials:Record<string,{email:string;password:string}>={};
  for(const suffix of ['A','B']) {const email='learner-suite-'+suffix.toLowerCase()+'-'+randomUUID()+'@studies.local.invalid';const password=randomBytes(32).toString('base64url');const {data,error}=await admin.auth.admin.createUser({email,password,email_confirm:true});if(error||!data.user)throw new Error('LOCAL_TEST_ACCOUNT_FAILED');if(suffix==='A')userA=data.user.id;else userB=data.user.id;credentials[suffix]={email,password};}
  for(const suffix of ['A','B']){const client=createClient(env.STUDY_SUPABASE_URL,env.STUDY_SUPABASE_ANON_KEY,{auth:{persistSession:false,autoRefreshToken:false}});const {data,error}=await client.auth.signInWithPassword(credentials[suffix]);if(error||!data.session)throw new Error('LOCAL_TEST_AUTH_FAILED');if(suffix==='A')tokenA=data.session.access_token;else tokenB=data.session.access_token;}
  const app=express();app.use(express.json({limit:'128kb'}));app.use('/studies',createLearnerRouter(service,createLearnerAuthenticator(env.STUDY_SUPABASE_URL,env.STUDY_SUPABASE_ANON_KEY)));server=app.listen(0,'127.0.0.1');await new Promise<void>(r=>server.once('listening',r));base='http://127.0.0.1:'+((server.address() as any).port)+'/studies';
 },60000);
 afterAll(async()=>{await new Promise<void>((r,e)=>server.close(err=>err?e(err):r()));await pool.end();},60000);
 pgTest('real JWT required; token tampering and User-ID/body impersonation do not authorize',async()=>{
  const f=await fixture();expect((await http('/subjects',undefined)).status).toBe(401);expect((await http('/subjects',tokenA+'x')).status).toBe(401);
  const s=await http('/sessions',tokenA,{subject_id:f.subject,topic_revision_id:f.topic,mode:'practice'});expect(s.status).toBe(200);
  expect((await pool.query('SELECT user_id FROM study.learner_sessions WHERE id=$1',[s.body.id])).rows[0].user_id).toBe(userA);
  expect((await http('/sessions',tokenA,{subject_id:f.subject,topic_revision_id:f.topic,mode:'practice',user_id:userB})).status).toBe(400);
  expect((await http('/sessions/'+s.body.id,tokenB)).status).toBe(404);
 });
 pgTest('download/session projections hide all answer keys, explanations and source metadata until submitted',async()=>{
  const f=await fixture();const d:any=await service.download(userA,f.subject,f.topic);expect(d.questions).toHaveLength(20);expect(d.theories).toHaveLength(1);
  for(const q of d.questions){expect(q).not.toHaveProperty('correct_boolean');expect(q).not.toHaveProperty('correct_option_id');expect(q).not.toHaveProperty('explanation');expect(q).not.toHaveProperty('generation_metadata');}
  const s:any=await service.createSession(userA,{subject_id:f.subject,topic_revision_id:f.topic,mode:'practice'});expect(s.slots).toHaveLength(10);expect(s.slots.every((x:any)=>x.ack===null)).toBe(true);
  const {warning,...sessionDto}=s;expect(await service.session(userA,s.id)).toEqual(sessionDto);expect(warning).toBeNull();
  const ack:any=await service.submit(userA,input(s,s.slots[0],right(s.slots[0])));const fetched:any=await service.session(userA,s.id);expect(fetched.slots[0].ack).toEqual(ack);expect(fetched.slots[1].ack).toBeNull();
 });
 pgTest('compact study reads preserve selection and accepted-answer privacy',async()=>{
  const f=await fixture();
  const summary:any=await service.download(userA,f.subject,f.topic,'summary');
  expect(summary.question_count).toBe(20);expect(summary).not.toHaveProperty('questions');
  expect(summary.theories[0]).not.toHaveProperty('body_markdown');
  const lesson:any=await service.download(userA,f.subject,f.topic,'lesson',summary.theories[0].item_id);
  expect(lesson.theories).toHaveLength(1);expect(lesson.theories[0].body_markdown).toBeTruthy();
  const session:any=await service.createSession(userA,{subject_id:f.subject,topic_revision_id:f.topic,mode:'practice'});
  const slot=session.slots[0];
  await service.submit(userA,input(session,slot,right(slot)));
  const list:any=await service.history(userA,f.subject,1,undefined,'list');
  expect(list.items[0]).toMatchObject({slot_id:slot.id,correct:true});
  expect(list.items[0]).not.toHaveProperty('explanation');
  expect((await service.history(userA,f.subject,1,list.next_before,'list') as any).items).toEqual([]);
  const detail:any=await service.history(userA,f.subject,1,undefined,undefined,slot.id);
  expect(detail.items[0].explanation).toBeTruthy();
  const other:any=await service.history(userB,f.subject,1,undefined,undefined,slot.id);
  expect(other.items).toEqual([]);
  const accuracy:any=await service.history(userA,f.subject,100,undefined,'accuracy');
  expect(Object.keys(accuracy.items[0]).sort()).toEqual(['client_answered_at','correct']);
  const counts:any=await service.reviewCounts(userA);
  const legacy:any=await service.reviews(userA,f.subject);
  expect(counts.counts[f.subject]).toBe(legacy.items.length);
 });
 pgTest('batched review counts match legacy queues for due, future and stale cards across courses',async()=>{
  const a=await fixture(3),b=await fixture(3,true),empty=await fixture(1),hidden=await fixture(1,true);
  async function populate(f:any,user:string,count:number){
   const session:any=await service.createSession(user,{subject_id:f.subject,topic_revision_id:f.topic,mode:'practice'});
   for(const slot of session.slots.slice(0,count))await service.submit(user,input(session,slot,right(slot)));
   return session;
  }
  const sa=await populate(a,userA,3),sb=await populate(b,userA,1);
  await populate(a,userB,1);await populate(hidden,userA,1);
  await pool.query("UPDATE study.learner_cards SET due='2099-01-01' WHERE user_id=$1 AND subject_id=$2",[userB,a.subject]);
  for(const [subject,slot,due,stale] of [
   [a.subject,sa.slots[0],'2000-01-01T00:00:00Z',false],
   [a.subject,sa.slots[1],'2099-01-01T00:00:00Z',false],
   [a.subject,sa.slots[2],'2099-01-01T00:00:00Z',true],
   [b.subject,sb.slots[0],'2000-01-01T00:00:00Z',false],
  ] as const){
   await pool.query(`UPDATE study.learner_cards SET due=$4,evidence_hash=CASE WHEN $5 THEN repeat('f',64) ELSE evidence_hash END
    WHERE user_id=$1 AND subject_id=$2 AND item_id=$3`,[userA,subject,slot.item_id,due,stale]);
  }
  const {counts}=await service.reviewCounts(userA) as any;
  expect(counts).toMatchObject({[a.subject]:2,[b.subject]:1,[empty.subject]:0});
  for(const f of [a,b,empty])expect(counts[f.subject]).toBe((await service.reviews(userA,f.subject) as any).items.length);
  const other=await service.reviewCounts(userB) as any;
  expect(other.counts[b.subject]).toBe(0);expect(other.counts[a.subject]).toBe(0);
  const gated=await new LearnerService(pool,false,true).reviewCounts(userA) as any;
  expect(gated.counts[a.subject]).toBe(2);expect(gated.counts[hidden.subject]).toBeUndefined();
 });
 pgTest('fresh course progress returns neutral states and can record theory before any answer',async()=>{
  const f=await fixture();
  const before:any=await service.progress(userA,f.subject);
  expect(before.topics[0]).toMatchObject({valid_attempts:0,learned:false,mastered:false,theory_read:false});
  const download:any=await service.download(userA,f.subject,f.topic);
  const lesson=download.theories[0];
  await service.theoryRead(userA,{event_id:randomUUID(),subject_id:f.subject,item_id:lesson.item_id,
   revision_id:lesson.revision_id,client_read_at:'2026-10-15T00:00:00Z'});
  const after:any=await service.progress(userA,f.subject);
  expect(after.topics[0]).toEqual({...before.topics[0],theory_read:true});
 });
 pgTest('practice completes at ten answers regardless accuracy, independent of mastery/theory',async()=>{
  const f=await fixture();await expect(service.createSession(userA,{subject_id:f.subject,mode:'general'})).rejects.toThrow('NO_LEARNED_TOPICS');
  const s:any=await service.createSession(userA,{subject_id:f.subject,topic_revision_id:f.topic,mode:'practice'});await answer(s,2);
  const p:any=await service.progress(userA,f.subject);expect(p.topics[0]).toMatchObject({practice_completed:true,learned:true,known:false,mastered:false,valid_attempts:10,last10_correct:2,theory_read:false});
  expect((await service.createSession(userA,{subject_id:f.subject,mode:'general'}) as any).slots).toHaveLength(10);
 });
 pgTest('mastery is 8 of last10 attempts; repeats count, retries do not, client future clock does not order',async()=>{
  const f=await fixture(10);const s:any=await service.createSession(userA,{subject_id:f.subject,topic_revision_id:f.topic,mode:'practice'});await answer(s,8);
  let p:any=await service.progress(userA,f.subject);expect(p.topics[0].mastered).toBe(true);
  const second:any=await service.createSession(userA,{subject_id:f.subject,topic_revision_id:f.topic,mode:'practice'});expect(second.slots[0].item_id).toBe(s.slots[0].item_id);
  const event=input(second,second.slots[0],wrong(second.slots[0]));const ack:any=await service.submit(userA,event);expect(await service.submit(userA,event)).toEqual(ack);
  p=await service.progress(userA,f.subject);expect(p.topics[0]).toMatchObject({valid_attempts:11,last10_correct:7,mastered:false,practice_completed:true});expect(new Date(ack.accepted_at).getUTCFullYear()).toBeLessThan(2099);
 });
 pgTest('diagnostic requires ten distinct questions and8correct, but low coverage practice remains usable',async()=>{
  const f=await fixture(3);await expect(service.createSession(userA,{subject_id:f.subject,topic_revision_id:f.topic,mode:'diagnostic'})).rejects.toThrow('INSUFFICIENT_DIAGNOSTIC_QUESTIONS');
  const s:any=await service.createSession(userA,{subject_id:f.subject,topic_revision_id:f.topic,mode:'practice'});expect(s.warning).toBe('NEEDS_MORE_QUESTIONS');expect(new Set(s.slots.map((x:any)=>x.item_id)).size).toBe(3);
  const g=await fixture();const diagnostic:any=await service.createSession(userB,{subject_id:g.subject,topic_revision_id:g.topic,mode:'diagnostic'});expect(new Set(diagnostic.slots.map((x:any)=>x.item_id)).size).toBe(10);await answer(diagnostic,8,userB);
  expect((await service.progress(userB,g.subject) as any).topics[0]).toMatchObject({known:true,learned:true,mastered:true,practice_completed:false,theory_read:false});
 });
 pgTest('parallel same-event deliveries produce one immutable attempt and one FSRS transition',async()=>{
  const f=await fixture();const s:any=await service.createSession(userA,{subject_id:f.subject,topic_revision_id:f.topic,mode:'practice'});const event=input(s,s.slots[0],right(s.slots[0]));
  const responses=await Promise.all(Array.from({length:4},()=>service.submit(userA,event)));for(const a of responses)expect(a).toEqual(responses[0]);
  const rows=(await pool.query('SELECT count(*)::int n FROM study.learner_attempts WHERE event_id=$1',[event.event_id])).rows;expect(rows[0].n).toBe(1);
  expect((await pool.query('SELECT card FROM study.learner_cards WHERE user_id=$1 AND subject_id=$2',[userA,f.subject])).rows[0].card.reps).toBe(1);
  await expect(service.submit(userA,{...event,answer:wrong(s.slots[0])})).rejects.toThrow('EVENT_CONFLICT');await expect(service.submit(userB,event)).rejects.toThrow('NOT_FOUND');
 });
 pgTest('parallel different events cannot answer one session slot twice; invalid answers write nothing',async()=>{
  const f=await fixture();const s:any=await service.createSession(userA,{subject_id:f.subject,topic_revision_id:f.topic,mode:'practice'});const slot=s.slots[0];
  const responses=await Promise.allSettled([service.submit(userA,input(s,slot,right(slot))),service.submit(userA,input(s,slot,wrong(slot)))]);expect(responses.filter(r=>r.status==='fulfilled')).toHaveLength(1);expect((responses.find(r=>r.status==='rejected') as PromiseRejectedResult).reason.message).toBe('SLOT_ALREADY_ANSWERED');
  await expect(service.submit(userA,input(s,s.slots[1],'Z'))).rejects.toThrow('INVALID_ANSWER');expect((await service.session(userA,s.id) as any).slots[1].ack).toBeNull();
 });
 pgTest('ledger immutable in PostgreSQL; feedback is owned, fixed enum, only after mistakes and idempotent',async()=>{
  const f=await fixture();const s:any=await service.createSession(userA,{subject_id:f.subject,topic_revision_id:f.topic,mode:'practice'});const event=input(s,s.slots[0],wrong(s.slots[0]));const ack:any=await service.submit(userA,event);
  await expect(pool.query('UPDATE study.learner_attempts SET correct=true WHERE id=$1',[ack.attempt_id])).rejects.toThrow('IMMUTABLE');await expect(pool.query('DELETE FROM study.learner_attempts WHERE id=$1',[ack.attempt_id])).rejects.toThrow('IMMUTABLE');
  expect(await service.feedback(userA,event.event_id,{classification:'misread'})).toEqual(await service.feedback(userA,event.event_id,{classification:'misread'}));await expect(service.feedback(userA,event.event_id,{classification:'memory'})).rejects.toThrow('EVENT_CONFLICT');await expect(service.feedback(userB,event.event_id,{classification:'misread'})).rejects.toThrow('NOT_FOUND');await expect(service.feedback(userA,event.event_id,{classification:'free text'})).rejects.toThrow('INVALID_REQUEST');
  const correct=input(s,s.slots[1],right(s.slots[1]));await service.submit(userA,correct);await expect(service.feedback(userA,correct.event_id,{classification:'misread'})).rejects.toThrow('FEEDBACK_REQUIRES_MISTAKE');
 });
 pgTest('theory read is independent, event retry idempotent and mismatch rejected',async()=>{
  const f=await fixture();const d:any=await service.download(userA,f.subject,f.topic);const t=d.theories[0];const event={event_id:randomUUID(),subject_id:f.subject,item_id:t.item_id,revision_id:t.revision_id,client_read_at:new Date().toISOString()};
  const first=await service.theoryRead(userA,event);expect(await service.theoryRead(userA,event)).toEqual(first);await expect(service.theoryRead(userA,{...event,client_read_at:'2020-01-01T00:00:00Z'})).rejects.toThrow('EVENT_CONFLICT');await expect(service.theoryRead(userB,event)).rejects.toThrow('NOT_FOUND');
  expect((await service.progress(userA,f.subject) as any).topics[0]).toMatchObject({theory_read:true,learned:false,mastered:false});
 });
 async function revise(f:any,item:string,mutate:(entry:Manifest['contents'][number],m:Manifest)=>void):Promise<any>{const m=await editor.prepare(f.key,f.subject,'Controlled correction','Test evidence invalidation') as Manifest;const inv:any=await editor.inventory(f.key,{subject_id:f.subject,scope:'adopted',limit:100});const old=inv.items.find((q:any)=>q.item_id===item);const entry=await editor.prepareRevision(f.key,old.revision_id) as Manifest['contents'][number];entry.placements=(await pool.query('SELECT a.placements FROM study.subject_heads h CROSS JOIN LATERAL study.resolve_adoptions(h.release_id) a WHERE h.subject_id=$1 AND a.item_id=$2',[f.subject,item])).rows[0].placements;mutate(entry,m);m.contents=[entry];await publish(f.key,m);return entry;}
 pgTest('payload correction invalidates only affected learning, preserves attempts, stale offline grading cannot grant progress',async()=>{
  const f=await fixture();const s:any=await service.createSession(userA,{subject_id:f.subject,topic_revision_id:f.topic,mode:'practice'});await answer(s,10);const offline:any=await service.createSession(userA,{subject_id:f.subject,topic_revision_id:f.topic,mode:'practice'});
  const changed=s.slots.find((x:any)=>x.question.format==='CE')??s.slots[0];await revise(f,changed.item_id,e=>{e.payload={...e.payload,explanation:'Controlled correction test. '+e.payload.explanation};});
  const p:any=await service.progress(userA,f.subject);expect(p.topics[0]).toMatchObject({valid_attempts:9,mastered:false,learned:false});const sessionAfter:any=await service.session(userA,s.id);const staleSlot=sessionAfter.slots.find((x:any)=>x.item_id===changed.item_id);expect(staleSlot.current_evidence_valid).toBe(false);expect(staleSlot.ack.stale_evidence).toBe(false);const h:any=await service.history(userA,f.subject);expect(h.items).toHaveLength(10);expect(h.items.filter((x:any)=>x.evidence_valid)).toHaveLength(9);
  const due:any=await service.reviews(userA,f.subject);expect(due.items.find((x:any)=>x.item_id===changed.item_id).stale_evidence).toBe(true);
  // Prepare a stale slot for the revised item by re-reading a stored earlier session; its original version remains readable.
  const oldSession:any=await service.createSession(userB,{subject_id:f.subject,topic_revision_id:f.topic,mode:'practice'});
  const target=oldSession.slots[0];await revise(f,target.item_id,e=>{e.payload={...e.payload,explanation:'Second controlled correction. '+e.payload.explanation};});
  const ack:any=await service.submit(userB,input(oldSession,target,right(target)));expect(ack.stale_evidence).toBe(true);expect(ack.review_due).toBeNull();expect((await service.progress(userB,f.subject) as any).topics[0].valid_attempts).toBe(0);
  expect((await service.session(userA,offline.id) as any).slots).toHaveLength(10);
 });
 pgTest('new revision with identical payload/mapping keeps evidence, while split does not transfer credit to new child',async()=>{
  const f=await fixture();const s:any=await service.createSession(userA,{subject_id:f.subject,topic_revision_id:f.topic,mode:'practice'});await answer(s,10);const changed=s.slots[0];
  await revise(f,changed.item_id,()=>{});expect((await service.progress(userA,f.subject) as any).topics[0]).toMatchObject({learned:true,valid_attempts:10,mastered:true});
  let child:string='';await revise(f,changed.item_id,(entry,m)=>{child=randomUUID();const newTopic={id:randomUUID(),revision_id:child,slug:'learner-split-'+randomUUID(),title:'Synthetic narrower cloud topic',scope:'Controlled narrower test fixture scope',depth:'introductory',aliases:[],exclusions:[],normative_context:[],objectives:f.objectives,taxonomy_release_id:f.taxonomy,category_id:f.category};m.topics=[newTopic];const childNode=randomUUID();m.nodes.push({id:childNode,parent_id:f.node,title:'Narrower child',position:0,topic_revision_id:child});entry.alignments=[{topic_revision_id:child,role:'primary',objective_keys:[]},{topic_revision_id:child,role:'assesses',objective_keys:[f.objectives[0].key]}];entry.placements=[{node_id:childNode,purpose:'guided'}];});
  const p:any=await service.progress(userA,f.subject);expect(p.topics.find((x:any)=>x.topic_revision_id===f.topic)).toMatchObject({valid_attempts:9,learned:false});expect(p.topics.find((x:any)=>x.topic_revision_id===child)).toMatchObject({valid_attempts:0,learned:false,known:false,mastered:false});expect((await service.history(userA,f.subject) as any).items).toHaveLength(10);
  const childSession:any=await service.createSession(userA,{subject_id:f.subject,topic_revision_id:child,mode:'practice'});await service.submit(userA,input(childSession,childSession.slots[0],right(childSession.slots[0])));
  const card=(await pool.query('SELECT card FROM study.learner_cards WHERE user_id=$1 AND subject_id=$2 AND item_id=$3',[userA,f.subject,changed.item_id])).rows[0].card;expect(card.reps).toBe(1);
 });
 pgTest('one due item yields one distinct review slot and JSON-persisted FSRS card can advance',async()=>{
  const f=await fixture();const s:any=await service.createSession(userA,{subject_id:f.subject,topic_revision_id:f.topic,mode:'practice'});const slot=s.slots[0];await service.submit(userA,input(s,slot,wrong(slot)));
  await pool.query("UPDATE study.learner_cards SET due=now()-interval '1 minute' WHERE user_id=$1 AND subject_id=$2",[userA,f.subject]);
  const review:any=await service.createSession(userA,{subject_id:f.subject,mode:'review'});expect(review.question_count).toBe(1);expect(review.slots).toHaveLength(1);expect(review.slots[0].item_id).toBe(slot.item_id);
  const ack:any=await service.submit(userA,input(review,review.slots[0],right(review.slots[0])));expect(ack.stale_evidence).toBe(false);
  const card=(await pool.query('SELECT card,parameters,scheduler_version FROM study.learner_cards WHERE user_id=$1 AND subject_id=$2',[userA,f.subject])).rows[0];expect(card.card.reps).toBe(2);expect(card.parameters).toEqual(JSON.parse(JSON.stringify(SCHEDULER_PARAMETERS)));expect(card.scheduler_version).toBe('ts-fsrs@5.4.2');expect(new Date(ack.review_due).getTime()).toBeGreaterThan(new Date(ack.accepted_at).getTime());
 });
 pgTest('secondary assesses alignment is searchable and receives mastery evidence without silently completing its practice',async()=>{
  const f=await fixture(10);let secondary='';const m=await editor.prepare(f.key,f.subject,'Multi assessed fixture','Test secondary assessed topic') as Manifest;
  secondary=randomUUID();const node=randomUUID();m.topics=[{id:randomUUID(),revision_id:secondary,slug:'learner-secondary-'+randomUUID(),title:'Secondary assessed fixture',scope:'Controlled second scope',depth:'introductory',aliases:[],exclusions:[],normative_context:[],objectives:f.objectives,taxonomy_release_id:f.taxonomy,category_id:f.category}];m.nodes.push({id:node,parent_id:f.node,title:'Secondary assessed',position:0,topic_revision_id:secondary});
  const inv:any=await editor.inventory(f.key,{subject_id:f.subject,scope:'adopted',limit:100});for(const q of inv.items){const e=await editor.prepareRevision(f.key,q.revision_id) as Manifest['contents'][number];e.alignments.push({topic_revision_id:secondary,role:e.kind==='question'?'assesses':'teaches',objective_keys:[f.objectives[0].key]});e.placements=(await pool.query('SELECT a.placements FROM study.subject_heads h CROSS JOIN LATERAL study.resolve_adoptions(h.release_id) a WHERE h.subject_id=$1 AND a.item_id=$2',[f.subject,q.item_id])).rows[0].placements;m.contents.push(e);}await publish(f.key,m);
  const download:any=await service.download(userA,f.subject,secondary);expect(download.questions).toHaveLength(10);expect(download.theories).toHaveLength(1);const tree:any=await service.tree(userA,f.subject);expect(tree.nodes.find((n:any)=>n.id===node)).toMatchObject({questions:10,theories:1,needs_more_questions:true});
  const s:any=await service.createSession(userA,{subject_id:f.subject,topic_revision_id:f.topic,mode:'practice'});await answer(s,8);const p:any=await service.progress(userA,f.subject);
  expect(p.topics.find((t:any)=>t.topic_revision_id===secondary)).toMatchObject({valid_attempts:10,mastered:true,practice_completed:false,known:false,learned:true});
 });
 pgTest('development content requires explicit flag and exact subject marker; local_test never allowed',async()=>{
  // Self-contained mode-gating fixtures; no preloaded 1960-question corpus or durable runtime subject ID is required.
  const dev=await fixture(20,true);const excluded=await fixture(20,false,true);
  const disabled=new LearnerService(pool,false,true);expect((await disabled.subjects(userA) as any).subjects.some((s:any)=>s.id===dev.subject)).toBe(false);expect((await service.subjects(userA) as any).subjects.some((s:any)=>s.id===dev.subject)).toBe(true);
  expect((await service.subjects(userA) as any).subjects.some((s:any)=>s.id===excluded.subject)).toBe(false);
  await expect(disabled.createSession(userA,{subject_id:dev.subject,mode:'general'})).rejects.toThrow('NO_LEARNED_TOPICS');
  await expect(disabled.tree(userA,dev.subject)).rejects.toThrow('CONTENT_NOT_AVAILABLE');
 });
 pgTest('HTTP wrong body and ownership return sanitized errors; submitted answer is returned only to its owner',async()=>{
  const f=await fixture();const s=await http('/sessions',tokenA,{subject_id:f.subject,topic_revision_id:f.topic,mode:'practice'});const event=input(s.body,s.body.slots[0],right(s.body.slots[0]));expect((await http('/attempts',tokenB,event)).status).toBe(404);
  const ack=await http('/attempts',tokenA,event);expect(ack.status).toBe(200);expect(ack.body).toHaveProperty('correct_answer');expect((await http('/attempts',tokenA,{...event,answer:'Z'})).body).toEqual({error:'EVENT_CONFLICT'});
  const h=await http('/subjects/'+f.subject+'/history',tokenB);expect(h.body.items).toEqual([]);
 });

 async function freshUser():Promise<{id:string;token:string}> {
  const admin=createClient(env.STUDY_SUPABASE_URL,env.STUDY_SUPABASE_SERVICE_KEY,{auth:{persistSession:false,autoRefreshToken:false}});
  const email='learner-activity-'+randomUUID()+'@studies.local.invalid';const password=randomBytes(32).toString('base64url');
  const {data,error}=await admin.auth.admin.createUser({email,password,email_confirm:true});if(error||!data.user)throw new Error('LOCAL_TEST_ACCOUNT_FAILED');
  const client=createClient(env.STUDY_SUPABASE_URL,env.STUDY_SUPABASE_ANON_KEY,{auth:{persistSession:false,autoRefreshToken:false}});
  const {data:login,error:e2}=await client.auth.signInWithPassword({email,password});if(e2||!login.session)throw new Error('LOCAL_TEST_AUTH_FAILED');
  return {id:data.user.id,token:login.session.access_token};
 }
 async function practice(f:any,u:string,correct:number):Promise<void> {const s:any=await service.createSession(u,{subject_id:f.subject,topic_revision_id:f.topic,mode:'practice'});await answer(s,correct,u);}
 pgTest('activity: new user has zeros and a 42-day window ending today',async()=>{
  const u=await freshUser();const a:any=await service.activity(u.id);
  expect(a).toMatchObject({rules:xp.rules,timezone:xp.timezone,xp:{total:0,today:0},streak:{current:0,longest:0,today_active:false},counts:{answered:0,correct:0,theory_reads:0,sessions_completed:0,perfect_sessions:0}});
  expect(a.days).toHaveLength(xp.days);expect(a.days[xp.days-1]).toEqual({day:a.today,xp:0,active:false});expect(a.days.every((d:any)=>d.xp===0&&!d.active)).toBe(true);
 });
 pgTest('activity: session of 10 with 7 correct earns 70 + completion bonus and lights today',async()=>{
  const f=await fixture();const u=await freshUser();await practice(f,u.id,7);const a:any=await service.activity(u.id);
  const expected=7*xp.correct+xp.completion_bonus;expect(expected).toBe(90);
  expect(a.xp).toEqual({total:expected,today:expected});expect(a.streak).toEqual({current:1,longest:1,today_active:true});
  expect(a.days[xp.days-1]).toEqual({day:a.today,xp:expected,active:true});expect(a.counts).toEqual({answered:10,correct:7,theory_reads:0,sessions_completed:1,perfect_sessions:0});
 });
 pgTest('activity: 4 correct earns 40 with no completion bonus; incorrect answers still light the day',async()=>{
  const f=await fixture();const u=await freshUser();await practice(f,u.id,4);const a:any=await service.activity(u.id);
  expect(4*xp.correct).toBe(40);expect(a.xp.today).toBe(40);expect(a.streak.today_active).toBe(true);expect(a.counts).toMatchObject({answered:10,correct:4,sessions_completed:1,perfect_sessions:0});
  const z=await freshUser();await practice(f,z.id,0);const b:any=await service.activity(z.id);expect(b.xp.today).toBe(0);expect(b.streak).toEqual({current:1,longest:1,today_active:true});
 });
 pgTest('activity: perfect session earns 100 + 20 + 10',async()=>{
  const f=await fixture();const u=await freshUser();await practice(f,u.id,10);const a:any=await service.activity(u.id);
  const expected=10*xp.correct+xp.completion_bonus+xp.perfect_bonus;expect(expected).toBe(130);expect(a.xp.today).toBe(expected);expect(a.counts).toMatchObject({sessions_completed:1,perfect_sessions:1});
 });
 pgTest('activity: an unfinished session earns per-answer XP only',async()=>{
  const f=await fixture();const u=await freshUser();const s:any=await service.createSession(u.id,{subject_id:f.subject,topic_revision_id:f.topic,mode:'practice'});
  for(const slot of s.slots.slice(0,9))await service.submit(u.id,input(s,slot,right(slot)));const a:any=await service.activity(u.id);expect(a.xp.today).toBe(90);expect(a.counts).toMatchObject({answered:9,sessions_completed:0});
 });
 pgTest('activity: theory read twice pays once, still active; exam answer lights the day with no XP; cleared answer does not',async()=>{
  const f=await fixture();const u=await freshUser();const t=(await service.download(u.id,f.subject,f.topic) as any).theories[0];
  const read=()=>service.theoryRead(u.id,{event_id:randomUUID(),subject_id:f.subject,item_id:t.item_id,revision_id:t.revision_id,client_read_at:new Date().toISOString()});
  await read();let a:any=await service.activity(u.id);expect(a.xp.today).toBe(xp.first_theory_read);expect(a.counts.theory_reads).toBe(1);expect(a.streak.today_active).toBe(true);
  await read();a=await service.activity(u.id);expect(a.xp.today).toBe(xp.first_theory_read);expect(a.counts.theory_reads).toBe(1);expect(a.counts.answered).toBe(0);
  // exam answers: insert directly through the ledger tables (no exam HTTP path is needed to exercise the activity rule)
  const x=await freshUser();const session=randomUUID(),slotId=randomUUID(),rel=(await pool.query('SELECT release_id FROM study.subject_heads WHERE subject_id=$1',[f.subject])).rows[0].release_id;
  const item=(await service.download(x.id,f.subject,f.topic) as any).questions[0];
  await pool.query("INSERT INTO study.exam_sessions(id,user_id,subject_id,release_id,question_count,deadline,request_hash,preset) VALUES($1,$2,$3,$4,1,now()+interval '1 hour','h','infra_training_v1')",[session,x.id,f.subject,rel]);
  await pool.query('INSERT INTO study.exam_slots(id,session_id,item_id,revision_id,position) VALUES($1,$2,$3,$4,0)',[slotId,session,item.item_id,item.revision_id]);
  const ans=(event:string,answer:any)=>pool.query('INSERT INTO study.exam_answers(event_id,user_id,session_id,slot_id,answer,correct,request_hash) VALUES($1,$2,$3,$4,$5::jsonb,false,$6)',[event,x.id,session,slotId,JSON.stringify(answer),'h']);
  await ans(randomUUID(),null);let b:any=await service.activity(x.id);expect(b.streak.today_active).toBe(false);expect(b.counts.answered).toBe(0);
  await ans(randomUUID(),'A');b=await service.activity(x.id);expect(b.streak).toEqual({current:1,longest:1,today_active:true});expect(b.xp.total).toBe(0);expect(b.counts.answered).toBe(0);
 });
 pgTest('activity: attempt day is clamped by session creation and the 36h backdate window',async()=>{
  const f=await fixture();
  const spDay=async(hours:number)=>(await pool.query("SELECT to_char(((clock_timestamp()-make_interval(hours=>$1)) AT TIME ZONE 'America/Sao_Paulo')::date,'YYYY-MM-DD') AS d",[hours])).rows[0].d;
  // Sessions are immutable (UPDATE denied), so insert one with an explicit created_at and slots cloned from a real session.
  const attemptAged=async(hours:number):Promise<string[]>=>{
   const u=await freshUser();const base:any=await service.createSession(u.id,{subject_id:f.subject,topic_revision_id:f.topic,mode:'practice'});const id=randomUUID(),slot=randomUUID();
   await pool.query("INSERT INTO study.learner_sessions(id,user_id,subject_id,release_id,topic_revision_id,mode,question_count,created_at) SELECT $1,user_id,subject_id,release_id,topic_revision_id,mode,question_count,clock_timestamp()-make_interval(hours=>$3) FROM study.learner_sessions WHERE id=$2",[id,base.id,hours]);
   await pool.query('INSERT INTO study.learner_slots(id,session_id,position,item_id,revision_id,topic_revision_id,evidence_hash,assessed_topics) SELECT $1,$2,position,item_id,revision_id,topic_revision_id,evidence_hash,assessed_topics FROM study.learner_slots WHERE id=$3',[slot,id,base.slots[0].id]);
   await service.submit(u.id,{event_id:randomUUID(),session_id:id,slot_id:slot,answer:right(base.slots[0]),client_answered_at:new Date(Date.now()-hours*3600e3).toISOString()});
   const a:any=await service.activity(u.id);return a.days.filter((d:any)=>d.active).map((d:any)=>d.day);
  };
  expect(await attemptAged(5*24)).toEqual([await spDay(36)]);
  expect(await attemptAged(20)).toEqual([await spDay(20)]);
 });
 pgTest('activity: users are isolated and HTTP requires a token',async()=>{
  const f=await fixture();const a=await freshUser(),b=await freshUser();await practice(f,a.id,10);
  const other:any=await service.activity(b.id);expect(other.xp.total).toBe(0);expect(other.counts.answered).toBe(0);expect(other.streak.today_active).toBe(false);
  const mine=await http('/activity',a.token);expect(mine.status).toBe(200);expect(mine.body.xp.today).toBe(130);expect(mine.body.rules).toBe('xp-v1');
  const theirs=await http('/activity',b.token);expect(theirs.status).toBe(200);expect(theirs.body.xp.total).toBe(0);
  expect((await http('/activity',undefined)).status).toBe(401);expect((await http('/activity',a.token+'x')).status).toBe(401);
 });
});

describe('publication modes visible to learners',()=>{
 const source=fs.readFileSync(path.resolve(__dirname,'../src/services/studies/learner.ts'),'utf8');
 test('agent_semantic is accepted next to semantic in every learner visibility filter; local_review stays dev-only',()=>{
  const filters=source.match(/m\.mode IN\('semantic','agent_semantic'\)/g)??[];
  expect(filters).toHaveLength(2);
  expect(source).not.toMatch(/m\.mode='semantic'/);
  const localReview=source.match(/[^\n]*m\.mode='local_review'[^\n]*/g)??[];
  expect(localReview).toHaveLength(2);
  expect(localReview[0]).toContain('${localReview}');
  expect(source).toContain("this.eligibleRosterSql('$1::uuid','$2::boolean')");
  expect(source).toContain('withCards.map(s=>this.localReview(s))');
  for(const line of localReview.slice(1)){
   expect(line).toMatch(/\$[12]::boolean/);
   expect(line).toContain("s.slug LIKE 'cgu-infra-dev-%'");
  }
 });
});
