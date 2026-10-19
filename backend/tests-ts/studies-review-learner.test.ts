import fs from 'node:fs';
import path from 'node:path';
import { randomBytes, randomUUID } from 'node:crypto';
import dotenv from 'dotenv';
import { Pool, PoolClient } from 'pg';
import { createClient } from '@supabase/supabase-js';
import { LearnerService } from '../src/services/studies/learner';
import { createLearnerAuthenticator } from '../src/services/studies/learner-router';
import { localPool, transaction } from '../src/services/studies/database';
import { EditorialService } from '../src/services/studies/editorial';
import { LocalTestValidator, Validator } from '../src/services/studies/validator';
import { Manifest, sha } from '../src/services/studies/contracts';

const integration=process.env.STUDY_INTEGRATION==='1'?describe:describe.skip;

describe('independent learner authentication regressions',()=>{
 afterEach(()=>jest.restoreAllMocks());
 test.each([
  {name:'anonymous account',body:{id:randomUUID(),is_anonymous:true},status:200,expected:401},
  {name:'malformed user identity',body:{id:'not-a-uuid',is_anonymous:false},status:200,expected:401},
  {name:'revoked credential',body:{message:'invalid JWT',error_code:'bad_jwt'},status:401,expected:401},
  {name:'temporarily rate-limited Auth',body:{message:'temporary rate limit',error_code:'over_request_rate_limit'},status:429,expected:503},
  {name:'network timeout',body:null,status:0,expected:503},
 ])('$name cannot reach the learner service',async({body,status,expected})=>{
  jest.spyOn(console,'error').mockImplementation(()=>undefined);
  const fetchSpy=jest.spyOn(global,'fetch');
  if(status===0)fetchSpy.mockRejectedValue(new DOMException('timeout','TimeoutError'));
  else fetchSpy.mockResolvedValue(new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json'}}));
  const res:any={locals:{},status:jest.fn().mockReturnThis(),json:jest.fn().mockReturnThis()};const next=jest.fn();
  await (createLearnerAuthenticator('http://127.0.0.1:58421','a'.repeat(48)) as any)({header:()=> 'Bearer synthetic-review-token'},res,next);
  expect(res.status).toHaveBeenCalledWith(expected);expect(next).not.toHaveBeenCalled();expect(res.locals.studyUserId).toBeUndefined();
 });
});

integration('independent learner ledger, bounded reads and due ordering on local PostgreSQL',()=>{
 // Each case publishes a fresh20-question bank; the history case also submits130 real transactions.
 // Bound these fixtures under native-build load without changing8s Auth/30s SQL/5s lock runtime deadlines.
 // Explicit per-case/hook limits preserve the default timeout of the pure Auth cases above.
 const fixtureTimeoutMs=60000;
 const pgTest=(name:string,run:()=>Promise<void>)=>test(name,run,fixtureTimeoutMs);
 let pool:Pool,service:LearnerService,editor:EditorialService,user:string;
 const fixtureValidator:Validator={provider:'review-fixture-no-api',model:'synthetic-test-only',mode:'semantic',reserveMicrousd:()=>0,validate:p=>new LocalTestValidator().validate(p)};
 const observations:{sql:string;rows:number;bytes:number;ackRows:number;params?:unknown[]}[]=[];
 beforeAll(async()=>{
  const env=dotenv.parse(fs.readFileSync(path.resolve(__dirname,'../../.env.study-learner')));pool=localPool(env.STUDY_DATABASE_URL);
  const admin=createClient(env.STUDY_SUPABASE_URL,env.STUDY_SUPABASE_SERVICE_KEY,{auth:{persistSession:false,autoRefreshToken:false}});
  const {data,error}=await admin.auth.admin.createUser({email:'learner-review-'+randomUUID()+'@studies.local.invalid',password:randomBytes(32).toString('base64url'),email_confirm:true});
  if(error||!data.user)throw new Error('LOCAL_REVIEW_ACCOUNT_FAILED');user=data.user.id;
  const observedPool={connect:async()=>{const c=await pool.connect();return {release:()=>c.release(),query:async(sql:string,params?:unknown[])=>{
   const result=await c.query(sql,params);if(/\bFROM\s+study\.learner_attempts\b/i.test(sql))observations.push({sql,rows:result.rows.length,bytes:Buffer.byteLength(JSON.stringify(result.rows)),ackRows:result.rows.filter(r=>r.ack!==undefined).length,params});return result;
  }} as unknown as PoolClient;}} as Pool;
  service=new LearnerService(observedPool,true,true);editor=new EditorialService(pool,randomBytes(48).toString('base64url'),fixtureValidator);
 },fixtureTimeoutMs);
 afterAll(async()=>{await pool?.end();},fixtureTimeoutMs);
 async function fixture(){
  const subject=randomUUID(),node=randomUUID();let topic='',objective='';
  await transaction(pool,async c=>{
   const found=(await c.query(`SELECT r.id,r.objectives FROM study.topic_revisions r JOIN study.topics t ON t.id=r.topic_id
    WHERE t.slug='modelos-servico-nuvem' AND r.status='published' ORDER BY r.revision_no DESC LIMIT 1`)).rows[0];
   if(!found)throw new Error('LOCAL_SYNTHETIC_BASELINE_REQUIRED');topic=found.id;objective=found.objectives[0].key;
   const release=randomUUID();
   await c.query(`INSERT INTO study.subjects(id,slug,title,kind,context) VALUES($1,$2,'Independent learner review','concurso','{"test_fixture":true}')`,[subject,'learner-review-'+subject]);
   await c.query("INSERT INTO study.curriculum_releases(id,subject_id,revision_no,title) VALUES($1,$2,1,'Owned review fixture')",[release,subject]);
   await c.query("INSERT INTO study.curriculum_nodes(release_id,id,title,topic_revision_id) VALUES($1,$2,'Synthetic topic',$3)",[release,node,topic]);
   await c.query('SELECT study.publish_curriculum_release($1)',[release]);await c.query('INSERT INTO study.subject_heads VALUES($1,$2)',[subject,release]);
  });
  const key='study_test_'+randomBytes(32).toString('base64url');
  await pool.query(`INSERT INTO study.editorial_keys(secret_hash,label,subject_ids,capabilities,expires_at) VALUES($1,'Independent review fixture',ARRAY[$2::uuid],ARRAY['read','read_library','stage','validate','publish','shared_write'],now()+interval '1 hour')`,[sha(key),subject]);
  const m=await editor.prepare(key,subject,'Independent synthetic review bank','Controlled regression only, no real provider') as Manifest;
  const source={id:randomUUID(),revision_id:randomUUID(),key:'review-source-'+randomUUID(),title:'Synthetic review definition',kind:'author_reference' as const,excerpt:'Synthetic definition: SaaS provides a managed application. The SaaS provider manages that application. This is test data only.',locator:'Synthetic test definition',rights_notes:'Synthetic authored test material'};m.sources=[source];
  for(let i=0;i<20;i++)m.contents.push({id:randomUUID(),revision_id:randomUUID(),kind:'question',origin:'human_authored',expected_library_revision_id:null,
   family_id:randomUUID(),family_label:'Owned synthetic family '+i,author_label:'independent review',generation_metadata:{test_fixture:true},
   payload:{format:'CE',stem:'Synthetic review '+i+': SaaS provides a managed application.',correct_boolean:true,explanation:'Synthetic archival explanation: SaaS provides a managed application. '.repeat(40),difficulty:1,difficulty_rationale:'Controlled direct definition.'},
   alignments:[{topic_revision_id:topic,role:'primary',objective_keys:[]},{topic_revision_id:topic,role:'assesses',objective_keys:[objective]}],sources:[{source_revision_id:source.revision_id,locator:source.locator}],placements:[{node_id:node,purpose:'guided'}]});
  m.contents.push({id:randomUUID(),revision_id:randomUUID(),kind:'theory',origin:'human_authored',expected_library_revision_id:null,family_id:null,author_label:'independent review',generation_metadata:{test_fixture:true},
   payload:{summary:'Synthetic managed SaaS application',body_markdown:'SaaS provides an application managed by its provider. Synthetic test only.'},alignments:[{topic_revision_id:topic,role:'teaches',objective_keys:[objective]}],sources:[{source_revision_id:source.revision_id,locator:source.locator}],placements:[{node_id:node,purpose:'theory'}]});
  await publish(key,m);return {subject,topic,key};
 }
 async function publish(key:string,m:Manifest){const b=await editor.stage(key,m,'review-fixture-'+randomUUID()) as any;await editor.validate(key,b.id);await editor.publish(key,b.id,1);}
 async function respond(session:any,slot:any,correct=true){
  const p=(await pool.query('SELECT payload FROM study.content_revisions WHERE id=$1',[slot.revision_id])).rows[0].payload;
  const answer=p.format==='CE'?(correct?p.correct_boolean:!p.correct_boolean):(correct?p.correct_option_id:p.options.find((o:any)=>o.id!==p.correct_option_id).id);
  return service.submit(user,{event_id:randomUUID(),session_id:session.id,slot_id:slot.id,answer,client_answered_at:'2000-01-01T00:00:00Z'});
 }
 pgTest('history page bounds database transfer and cursor pagination returns every event exactly once',async()=>{
  const f=await fixture();for(let i=0;i<13;i++){const s:any=await service.createSession(user,{subject_id:f.subject,topic_revision_id:f.topic,mode:'practice'});for(const slot of s.slots)await respond(s,slot);}
  observations.length=0;let before:string|undefined;const seen:string[]=[];let largest=0;
  do{const page:any=await service.history(user,f.subject,7,before);seen.push(...page.items.map((a:any)=>a.event_id));before=page.next_before??undefined;
   for(const o of observations.splice(0))largest=Math.max(largest,o.rows);
  }while(before);
  expect(seen).toHaveLength(130);expect(new Set(seen).size).toBe(130);expect(largest).toBeLessThanOrEqual(8);
 });
 pgTest('progress projection transfers no explanation-bearing ACKs from the attempt ledger',async()=>{
  const f=await fixture();const s:any=await service.createSession(user,{subject_id:f.subject,topic_revision_id:f.topic,mode:'practice'});for(const slot of s.slots)await respond(s,slot);
  observations.length=0;const progress:any=await service.progress(user,f.subject);expect(progress.topics.find((t:any)=>t.topic_revision_id===f.topic)).toMatchObject({learned:true,mastered:true});
  expect(observations.reduce((n,o)=>n+o.ackRows,0)).toBe(0);
 });
 pgTest('review serves the ten earliest due distinct items even after an unrelated answer shifts total attempt count',async()=>{
  const f=await fixture();for(let i=0;i<2;i++){const s:any=await service.createSession(user,{subject_id:f.subject,topic_revision_id:f.topic,mode:'practice'});for(const slot of s.slots)await respond(s,slot);}
  const extra:any=await service.createSession(user,{subject_id:f.subject,topic_revision_id:f.topic,mode:'practice'});await respond(extra,extra.slots[0]);
  await pool.query(`WITH ordered AS (SELECT item_id,row_number() OVER(ORDER BY item_id) n FROM study.learner_cards WHERE user_id=$1 AND subject_id=$2)
   UPDATE study.learner_cards c SET due=now()-interval '1 day'+ordered.n*interval '1 second' FROM ordered WHERE c.user_id=$1 AND c.subject_id=$2 AND c.item_id=ordered.item_id`,[user,f.subject]);
  const expected=(await pool.query('SELECT item_id FROM study.learner_cards WHERE user_id=$1 AND subject_id=$2 ORDER BY due,item_id LIMIT 10',[user,f.subject])).rows.map(r=>r.item_id);
  const review:any=await service.createSession(user,{subject_id:f.subject,mode:'review'});expect(review.question_count).toBe(10);expect(new Set(review.slots.map((s:any)=>s.item_id)).size).toBe(10);expect(review.slots.map((s:any)=>s.item_id)).toEqual(expected);
 });
 pgTest('compact stored ACK hydrates identical immutable explanation after a published correction',async()=>{
  const f=await fixture();const s:any=await service.createSession(user,{subject_id:f.subject,topic_revision_id:f.topic,mode:'practice'});const slot=s.slots[0];const offline:any=await service.createSession(user,{subject_id:f.subject,topic_revision_id:f.topic,mode:'practice'});expect(offline.slots[0].item_id).toBe(slot.item_id);
  const event={event_id:randomUUID(),session_id:s.id,slot_id:slot.id,answer:true,client_answered_at:'2000-01-01T00:00:00Z'};
  const ack:any=await service.submit(user,event);const stored=(await pool.query('SELECT ack FROM study.learner_attempts WHERE event_id=$1',[event.event_id])).rows[0].ack;
  expect(stored).not.toHaveProperty('explanation');expect(Buffer.byteLength(JSON.stringify(stored))).toBeLessThan(Buffer.byteLength(JSON.stringify(ack))-2000);
  const m=await editor.prepare(f.key,f.subject,'Controlled correction','Preserve original acknowledgement') as Manifest;const e=await editor.prepareRevision(f.key,slot.revision_id) as Manifest['contents'][number];
  e.placements=(await pool.query('SELECT a.placements FROM study.subject_heads h CROSS JOIN LATERAL study.resolve_adoptions(h.release_id) a WHERE h.subject_id=$1 AND a.item_id=$2',[f.subject,slot.item_id])).rows[0].placements;
  e.payload={...e.payload,correct_boolean:false,explanation:'Corrected answer key and explanation; original history remains preserved.'};m.contents=[e];await publish(f.key,m);
  expect(await service.submit(user,event)).toEqual(ack);const recovered:any=await service.session(user,s.id);expect(recovered.slots[0].ack).toEqual(ack);expect(recovered.slots[0].current_evidence_valid).toBe(false);
  const history:any=await service.history(user,f.subject);expect(history.items[0]).toMatchObject({...ack,evidence_valid:false});expect(history.items[0].explanation).toBe(ack.explanation);
  expect((await pool.query('SELECT ack FROM study.learner_attempts WHERE event_id=$1',[event.event_id])).rows[0].ack).toEqual(stored);
  const stale:any=await service.submit(user,{...event,event_id:randomUUID(),session_id:offline.id,slot_id:offline.slots[0].id});expect(stale).toMatchObject({correct:true,correct_answer:true,stale_evidence:true,review_due:null});expect(stale.explanation).toBe(ack.explanation);
  expect((await service.progress(user,f.subject) as any).topics.find((t:any)=>t.topic_revision_id===f.topic).valid_attempts).toBe(0);
 });
 pgTest('history rejects cursor overflow as a client error without querying PostgreSQL',async()=>{
  const f=await fixture();observations.length=0;await expect(service.history(user,f.subject,7,'9223372036854775808')).rejects.toThrow('INVALID_REQUEST');expect(observations).toHaveLength(0);
 });
 pgTest('session quota has an indexed attempt-by-session path instead of a mandatory global scan',async()=>{
  const f=await fixture();observations.length=0;await service.createSession(user,{subject_id:f.subject,topic_revision_id:f.topic,mode:'practice'});
  const quota=observations.find(o=>o.sql.includes('question_count'));expect(quota).toBeDefined();const c=await pool.connect();
  try{await c.query('BEGIN READ ONLY');await c.query('SET LOCAL enable_seqscan=off');const result=await c.query('EXPLAIN(FORMAT JSON) '+quota!.sql,quota!.params);
   const nodes:any[]=[];const visit=(n:any)=>{nodes.push(n);for(const child of n.Plans??[])visit(child);};visit(result.rows[0]['QUERY PLAN'][0].Plan);
   expect(nodes.some(n=>n['Index Name']&&String(n['Index Cond']??'').includes('session_id'))).toBe(true);
  }finally{await c.query('ROLLBACK');c.release();}
 });
 pgTest('every durable learner ledger rejects mutation, while cards remain reconstructable projections',async()=>{
  const f=await fixture();const s:any=await service.createSession(user,{subject_id:f.subject,topic_revision_id:f.topic,mode:'practice'});const ack:any=await respond(s,s.slots[0],false);await service.feedback(user,ack.event_id,{classification:'memory'});
  const d:any=await service.download(user,f.subject,f.topic);const readEvent={event_id:randomUUID(),subject_id:f.subject,item_id:d.theories[0].item_id,revision_id:d.theories[0].revision_id,client_read_at:new Date().toISOString()};await service.theoryRead(user,readEvent);
  for(const [table,where,id,column] of [['learner_sessions','id',s.id,'mode'],['learner_slots','id',s.slots[0].id,'position'],['learner_attempts','id',ack.attempt_id,'correct'],['learner_feedback','attempt_id',ack.attempt_id,'classification'],['learner_theory_reads','event_id',readEvent.event_id,'client_read_at']]){
   await expect(pool.query(`UPDATE study.${table} SET ${column}=${column} WHERE ${where}=$1`,[id])).rejects.toThrow('IMMUTABLE');await expect(pool.query(`DELETE FROM study.${table} WHERE ${where}=$1`,[id])).rejects.toThrow('IMMUTABLE');
  }
  for(const role of ['anon','authenticated'])for(const table of ['learner_sessions','learner_slots','learner_attempts','learner_feedback','learner_theory_reads','learner_cards'])expect((await pool.query('SELECT has_table_privilege($1,$2,\'SELECT\') allowed',[role,'study.'+table])).rows[0].allowed).toBe(false);
 });
});
