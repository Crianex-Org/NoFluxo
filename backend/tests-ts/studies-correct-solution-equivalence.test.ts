import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import type {Pool,PoolClient} from 'pg';
import {correctSolutionEquivalenceAvailable,LearnerService} from '../src/services/studies/learner';
import {StudyCommunity} from '../src/services/studies/community';
import {LOCAL_STUDY_TARGET} from '../src/services/studies/runtime-target';

const SUBJECT='44815c19-4568-5fee-93fb-29c85b9129d7';
const BASE='e2118501-0e6e-5f98-9954-4181e812170f';
const subject=(id=SUBJECT,release_id=BASE)=>({id,release_id,slug:'calculo-1',context:{}});
function probe(present:boolean,executable=present){return {query:async()=>({rows:[{present,executable}]})} as unknown as PoolClient;}

describe('correct-solution rolling API bridge',()=>{
 test('before 0030, original Cálculo base and unrelated subjects retain the legacy hash',async()=>{
  expect(await correctSolutionEquivalenceAvailable(probe(false),subject())).toBe(false);
  expect(await correctSolutionEquivalenceAvailable(probe(false),subject(randomUUID(),randomUUID()))).toBe(false);
 });
 test('after Cálculo head advances, missing helper fails closed rather than resetting cards',async()=>{
  await expect(correctSolutionEquivalenceAvailable(probe(false),subject(SUBJECT,randomUUID()))).rejects.toThrow('LEARNING_EQUIVALENCE_REQUIRED');
 });
 test('a present helper without EXECUTE fails closed, even on the old release',async()=>{
  await expect(correctSolutionEquivalenceAvailable(probe(true,false),subject())).rejects.toThrow('LEARNING_EQUIVALENCE_EXECUTE_REQUIRED');
 });
 test('a granted helper is used on old and new releases',async()=>{
  expect(await correctSolutionEquivalenceAvailable(probe(true),subject())).toBe(true);
  expect(await correctSolutionEquivalenceAvailable(probe(true),subject(SUBJECT,randomUUID()))).toBe(true);
 });
});

const IDS={user:randomUUID(),otherUser:randomUUID(),subject:SUBJECT,otherSubject:randomUUID(),item:randomUUID(),otherItem:randomUUID(),old:randomUUID(),next:randomUUID(),changed:randomUUID(),clone:randomUUID(),release:randomUUID(),slot:randomUUID(),session:randomUUID(),topic:randomUUID(),theory:randomUUID()};
async function rosterSql(present:boolean,projection:'full'|'evidence'|'outline'='full',universityReviews=false,maintainerPreviews=false,scope?:{
 items?:string[];topic?:string;kind?:'question'|'theory';
}){

 const queries:{sql:string;params?:unknown[]}[]=[];
 const c={query:async(sql:string,params?:unknown[])=>{queries.push({sql,params});return {rows:sql.includes('AS executable')?[{present,executable:present}]:[]};}} as unknown as PoolClient;
 await (new LearnerService({} as Pool,false,false,{...LOCAL_STUDY_TARGET,universityReviews,maintainerPreviews}) as any).roster(c,subject(),projection,scope);return queries.at(-1)!;
}
async function gateSql(kind='question',present=true,revision=IDS.next){
 const queries:{sql:string;params?:unknown[]}[]=[];
 const c={query:async(sql:string,params?:unknown[])=>{
  queries.push({sql,params});
  if(sql.includes('AS executable'))return {rows:[{present,executable:present}]};
  if(sql.includes('FROM study.subjects s JOIN'))return {rows:[subject()]};
  if(sql.includes('study.resolve_adoptions'))return {rows:[{id:revision,item_id:IDS.item,kind,payload_hash:revision===IDS.next?'new-hash':revision===IDS.changed?'changed-hash':'original-hash'}]};
  return {rows:[{}],rowCount:1};
 }} as unknown as PoolClient;
 await (new StudyCommunity({} as Pool) as any).commentsGate(c,IDS.user,SUBJECT,IDS.item);
 return queries.at(-1)!;
}

// Execute the actual SQL emitted by both services and the actual migration helper in
// PostgreSQL WASM. The review_gate boolean is an explicit eligibility stub; full
// production gate/hash equivalence is covered by the migration rehearsal.
function runSql(jobs:{setup?:string;sql:string;params?:unknown[]}[]){
 const migration=readFileSync(path.resolve(__dirname,'../../supabase/migrations/202610120030_study_correct_solution_revisions.sql'),'utf8');
 const helper=migration.match(/CREATE FUNCTION study\.learning_payload_hash\(p_revision uuid\)[\s\S]*?\$\$;/)?.[0];
 if(!helper)throw Error('MIGRATION_HELPER_REQUIRED');
 const schema=`CREATE SCHEMA study;
 CREATE TABLE study.content_revisions(id uuid PRIMARY KEY,item_id uuid,kind text,payload jsonb,payload_hash text,status text);
 CREATE TABLE study.correct_solution_revisions(revision_id uuid,base_release_id uuid,original_payload_hash text);
 CREATE TABLE study.correct_solution_publications(release_id uuid,base_release_id uuid);
 CREATE TABLE study.editorial_publication_modes(revision_id uuid,university_release_id uuid,mode text,preview_release_id uuid);
 CREATE TABLE study.preview_fixture(release_id uuid,enabled boolean,sealed boolean);
 CREATE VIEW study.maintainer_preview_access AS SELECT release_id FROM study.preview_fixture WHERE enabled AND sealed;
 CREATE TABLE study.subjects(id uuid,slug text,title text,kind text,context jsonb);
 CREATE TABLE study.subject_heads(subject_id uuid,release_id uuid);
 INSERT INTO study.subjects VALUES('${SUBJECT}','calculo-1','Cálculo 1','university','{}');
 INSERT INTO study.subject_heads VALUES('${SUBJECT}','${BASE}');
 CREATE TABLE study.topic_revisions(id uuid PRIMARY KEY,contract_hash text);
 CREATE TABLE study.content_alignments(content_revision_id uuid,topic_revision_id uuid,role text,objective_keys jsonb);
 CREATE TABLE study.adoptions(release_id uuid,item_id uuid,revision_id uuid,placements jsonb);
 CREATE FUNCTION study.resolve_adoptions(uuid) RETURNS TABLE(item_id uuid,revision_id uuid,placements jsonb) LANGUAGE sql AS $$SELECT item_id,revision_id,placements FROM study.adoptions WHERE release_id=$1$$;
 CREATE FUNCTION study.hash_json(jsonb) RETURNS text LANGUAGE sql AS $$SELECT md5($1::text)$$;
 CREATE TABLE study.review_gate(accepted boolean); INSERT INTO study.review_gate VALUES(true);
 CREATE FUNCTION study.university_release_is_reviewed(uuid) RETURNS boolean LANGUAGE sql AS $$SELECT accepted FROM study.review_gate$$;
 CREATE TABLE study.learner_sessions(id uuid,subject_id uuid);
 CREATE TABLE study.learner_slots(id uuid,session_id uuid,item_id uuid,revision_id uuid);
 CREATE TABLE study.learner_attempts(user_id uuid,slot_id uuid,session_id uuid);
 CREATE TABLE study.learner_theory_reads(user_id uuid,subject_id uuid,revision_id uuid);
 CREATE TABLE study.exam_sessions(id uuid,subject_id uuid,finished_at timestamptz,deadline timestamptz);
 CREATE TABLE study.exam_slots(id uuid,session_id uuid,item_id uuid,revision_id uuid);
 CREATE TABLE study.exam_answers(user_id uuid,slot_id uuid,answer jsonb,accepted_seq bigint,session_id uuid);
 INSERT INTO study.content_revisions VALUES
 ('${IDS.old}','${IDS.item}','question','{"explanation":"original"}','original-hash','published'),
 ('${IDS.next}','${IDS.item}','question','{"explanation":"steps"}','new-hash','published'),
 ('${IDS.changed}','${IDS.item}','question','{"explanation":"changed question"}','changed-hash','published'),
 ('${IDS.clone}','${IDS.item}','question','{"explanation":"original"}','original-hash','published');
 INSERT INTO study.correct_solution_revisions VALUES('${IDS.next}','${BASE}','original-hash');
 INSERT INTO study.correct_solution_publications VALUES('${IDS.release}','${BASE}');
 INSERT INTO study.editorial_publication_modes(revision_id,university_release_id,mode) VALUES('${IDS.old}','${BASE}','semantic'),('${IDS.next}','${IDS.release}','semantic'),('${IDS.changed}','${IDS.release}','semantic');
 INSERT INTO study.topic_revisions VALUES('${IDS.topic}','contract-v1');
 INSERT INTO study.content_alignments SELECT id,'${IDS.topic}','assesses','["objective"]' FROM study.content_revisions;
 INSERT INTO study.adoptions VALUES('${BASE}','${IDS.item}','${IDS.old}','[{"node_id":"node","purpose":"guided"}]');
 INSERT INTO study.learner_sessions VALUES('${IDS.session}','${SUBJECT}');
 INSERT INTO study.learner_slots VALUES('${IDS.slot}','${IDS.session}','${IDS.item}','${IDS.old}');
 INSERT INTO study.learner_attempts VALUES('${IDS.user}','${IDS.slot}','${IDS.session}');
 INSERT INTO study.learner_theory_reads VALUES('${IDS.user}','${SUBJECT}','${IDS.old}');`;
 const runner=`import {PGlite} from '@electric-sql/pglite';let data='';for await(const chunk of process.stdin)data+=chunk;const input=JSON.parse(data);const db=new PGlite();await db.exec(input.schema);await db.exec(input.helper);const results=[];for(const job of input.jobs){await db.exec('BEGIN');try{if(job.setup)await db.exec(job.setup);results.push((await db.query(job.sql,job.params)).rows);}finally{await db.exec('ROLLBACK');}}await db.close();process.stdout.write(JSON.stringify(results));`;
 const result=spawnSync(process.execPath,['--input-type=module','-e',runner],{cwd:path.resolve(__dirname,'..'),input:JSON.stringify({schema,helper,jobs}),encoding:'utf8',timeout:60000,maxBuffer:1024*1024});
 if(result.status!==0)throw Error(result.stderr||result.error?.message||'POSTGRES_FIXTURE_FAILED');return JSON.parse(result.stdout);
}

describe('actual API evidence and comment SQL against PostgreSQL',()=>{
 test('light course projections preserve membership, counts and evidence while retaining the university review gate',async()=>{
  const full=await rosterSql(true,'full',true),evidence=await rosterSql(true,'evidence',true),outline=await rosterSql(true,'outline',true);
  const mixedContent=`INSERT INTO study.content_revisions VALUES('${IDS.theory}','${IDS.otherItem}','theory','{"summary":"theory","body_markdown":"unchanged"}','theory-hash','published');
   INSERT INTO study.content_alignments VALUES('${IDS.theory}','${IDS.topic}','teaches','["objective"]');
   INSERT INTO study.editorial_publication_modes(revision_id,university_release_id,mode) VALUES('${IDS.theory}','${BASE}','semantic');
   INSERT INTO study.adoptions VALUES('${BASE}','${IDS.otherItem}','${IDS.theory}','[{"node_id":"theory-node","purpose":"guided"}]');
   INSERT INTO study.topic_revisions VALUES('${IDS.otherSubject}','second-contract');
   INSERT INTO study.content_alignments VALUES('${IDS.old}','${IDS.otherSubject}','assesses','["second-objective"]');`;
  const byItem=await rosterSql(true,'evidence',true,false,{items:[IDS.item]});
  const byTopic=await rosterSql(true,'full',true,false,{topic:IDS.otherSubject});
  const theoryOnly=await rosterSql(true,'full',true,false,{topic:IDS.topic,kind:'theory'});
  const empty=await rosterSql(true,'evidence',true,false,{items:[]});
  const publishedUniversity="UPDATE study.editorial_publication_modes SET mode='university_review';";
  const rows=runSql([...[full,evidence,outline].map(q=>({...q,setup:mixedContent})),...[full,evidence,outline].map(q=>({...q,setup:mixedContent+publishedUniversity})),
   ...[full,evidence,outline].map(q=>({...q,setup:mixedContent+publishedUniversity+'UPDATE study.review_gate SET accepted=false;'}))]);
  const scoped=runSql([byItem,byTopic,theoryOnly,empty].map(q=>({...q,setup:mixedContent})));
  expect(scoped[0]).toEqual(rows[1].filter((r:any)=>r.item_id===IDS.item));
  expect(scoped[1]).toEqual(rows[0].filter((r:any)=>r.kind==='question'));
  expect(scoped[2]).toEqual(rows[0].filter((r:any)=>r.kind==='theory'));
  expect(scoped[3]).toEqual([]);
  expect(rows[0]).toHaveLength(2);expect(rows[0].find((r:any)=>r.kind==='theory').teaches_topics).toEqual([IDS.topic]);
  expect(rows[0].find((r:any)=>r.kind==='question').assessed_topics).toEqual([IDS.topic,IDS.otherSubject].sort());
  const without=(r:any,keys:string[])=>Object.fromEntries(Object.entries(r).filter(([k])=>!keys.includes(k)));
  expect(rows[1]).toEqual(rows[0].map((r:any)=>({...r,payload:null})));
  expect(rows[2]).toEqual(rows[0].map((r:any)=>({...r,payload:null,evidence_hash:null})));
  for(let n=0;n<3;n++)expect(rows[n+3]).toEqual(rows[n]);
  expect(rows.slice(6)).toEqual([[],[],[]]);
  expect(rows[0].map((r:any)=>without(r,['payload','evidence_hash']))).toEqual(rows[2].map((r:any)=>without(r,['payload','evidence_hash'])));
  expect(outline.sql).not.toContain("study.hash_json(jsonb_build_object('payload_hash'");
 },60000);

 test('compact history is bounded and detail remains scoped to the owning learner',async()=>{
  async function historySql(user:string,view?:string,before?:string,slot?:string){
   const queries:{sql:string;params?:unknown[]}[]=[];
   const c={query:async(sql:string,params?:unknown[])=>{
    queries.push({sql,params});
    return {rows:sql.includes('FROM study.subjects s')?[subject()]:[]};
   },release:()=>undefined} as unknown as PoolClient;
   const pool={connect:async()=>c} as unknown as Pool;
   const target={...LOCAL_STUDY_TARGET,verify:async()=>undefined,lockCatalog:async()=>undefined};
   await new LearnerService(pool,false,false,target).history(user,SUBJECT,1,before,view,slot);
   return queries.find(query=>query.sql.includes('FROM study.learner_attempts a'))!;
  }
  const setup=`ALTER TABLE study.learner_slots ADD COLUMN evidence_hash text, ADD COLUMN topic_revision_id uuid;
   ALTER TABLE study.learner_attempts ADD COLUMN ack jsonb DEFAULT '{"explanation":"Private correction"}',
    ADD COLUMN answer jsonb DEFAULT 'true', ADD COLUMN client_answered_at timestamptz DEFAULT now(),
    ADD COLUMN accepted_seq bigint DEFAULT 1, ADD COLUMN accepted_at timestamptz DEFAULT now(),
    ADD COLUMN correct boolean DEFAULT true, ADD COLUMN stale_at_accept boolean DEFAULT false;
   UPDATE study.content_revisions SET payload=payload||'{"stem":"Question data:image/png;base64,ABCD=="}'::jsonb;`;
  const queries=await Promise.all([
   historySql(IDS.user,'list'),historySql(IDS.user,'list','1'),
   historySql(IDS.user,'accuracy'),historySql(IDS.user,undefined,undefined,IDS.slot),
   historySql(IDS.otherUser,undefined,undefined,IDS.slot),
  ]);
  const [list,older,accuracy,detail,other]=runSql(queries.map(q=>({...q,setup})));
  expect(list[0]).toMatchObject({slot_id:IDS.slot,preview:'Question [figura]',correct:true});
  expect(list[0]).not.toHaveProperty('ack');
  expect(older).toEqual([]);
  expect(Object.keys(accuracy[0]).sort()).toEqual(['client_answered_at','correct']);
  expect(detail[0].ack.explanation).toBe('Private correction');
  expect(other).toEqual([]);
 },60000);

 test('sealed explanation update preserves evidence, while placements/contracts/other payload changes invalidate it',async()=>{
  const legacy=await rosterSql(false),updated=await rosterSql(true);
  const current=`UPDATE study.adoptions SET revision_id='${IDS.next}';`;
  const rows=runSql([
   legacy,updated,{...updated,setup:current},
   {...updated,setup:`UPDATE study.adoptions SET revision_id='${IDS.changed}';`},
   {...updated,setup:current+`UPDATE study.adoptions SET placements='[{"node_id":"other","purpose":"guided"}]';`},
   {...updated,setup:current+"UPDATE study.topic_revisions SET contract_hash='contract-v2';"},
   {...updated,setup:current+'DELETE FROM study.correct_solution_publications;'},
  ]);
  const hashes=rows.map((r:any[])=>r[0].evidence_hash);expect(hashes[1]).toBe(hashes[0]);expect(hashes[2]).toBe(hashes[0]);
  for(const i of [3,4,5,6])expect(hashes[i]).not.toBe(hashes[0]);
 },60000);
 test('only sealed correct-solution replacement inherits same-user/same-subject/same-item answer eligibility',async()=>{
  const gate=await gateSql(),changed=await gateSql('question',true,IDS.changed),clone=await gateSql('question',true,IDS.clone);
  const rows=runSql([
   gate,changed,clone,
   {...gate,params:[IDS.otherUser,...gate.params!.slice(1)]},
   {...gate,params:[IDS.user,IDS.otherSubject,...gate.params!.slice(2)]},
   {...gate,setup:`UPDATE study.learner_slots SET item_id='${IDS.otherItem}';`},
   {...gate,setup:'DELETE FROM study.correct_solution_publications;'},
  ]);
  expect(rows[0]).toHaveLength(1);for(const r of rows.slice(1))expect(r).toHaveLength(0);
 },60000);
 test('theory eligibility and pre-migration question eligibility retain exact revision semantics',async()=>{
  const theoryNew=await gateSql('theory',true),theoryExact=await gateSql('theory',true,IDS.old),legacy=await gateSql('question',false),exact=await gateSql('question',false,IDS.old);
  const rows=runSql([theoryNew,theoryExact,legacy,exact]);expect(rows.map((r:any[])=>r.length)).toEqual([0,1,0,1]);
 },60000);
 test('exam answer gate excludes incomplete/unanswered/superseded evidence',async()=>{
  const gate=await gateSql();
  const fixture=`DELETE FROM study.learner_attempts;INSERT INTO study.exam_sessions VALUES('${IDS.session}','${SUBJECT}',now(),now()+interval '1 hour');INSERT INTO study.exam_slots VALUES('${IDS.slot}','${IDS.session}','${IDS.item}','${IDS.old}');INSERT INTO study.exam_answers VALUES('${IDS.user}','${IDS.slot}','"A"',1,'${IDS.session}');`;
  const rows=runSql([
   {...gate,setup:fixture},
   {...gate,setup:fixture+'UPDATE study.exam_sessions SET finished_at=NULL;'},
   {...gate,setup:fixture+"UPDATE study.exam_answers SET answer='null';"},
   {...gate,setup:fixture+`INSERT INTO study.exam_answers VALUES('${IDS.user}','${IDS.slot}','null',2,'${IDS.session}');`},
  ]);expect(rows[0]).toHaveLength(1);for(const r of rows.slice(1))expect(r).toHaveLength(0);
 },60000);
});


async function previewQueries(maintainerPreviews:boolean,universityReviews=false){
 const queries:{sql:string;params?:unknown[]}[]=[];
 const c={query:async(sql:string,params?:unknown[])=>{
  queries.push({sql,params});
  if(sql.includes('FROM study.subjects s JOIN'))return {rows:[subject()]};
  if(sql.includes('study.resolve_adoptions'))return {rows:[{id:IDS.old,item_id:IDS.item,kind:'question'}]};
  return {rows:[],rowCount:0};
 },release:()=>undefined} as unknown as PoolClient;
 const target={...LOCAL_STUDY_TARGET,maintainerPreviews,universityReviews,verify:async()=>undefined,lockCatalog:async()=>undefined};
 const pool={connect:async()=>c} as unknown as Pool;
 await new LearnerService(pool,false,false,target).subjects(IDS.user);
 const catalog=queries.find(q=>q.sql.includes('ORDER BY title,s.id'))!;
 await (new StudyCommunity(pool,false,false,target) as any).content(c,SUBJECT,IDS.item);
 const community=queries.at(-1)!;
 const roster=await rosterSql(false,'full',false,maintainerPreviews);
 return [catalog,roster,community];
}

describe('actual SQL for scoped maintainer-preview gates',()=>{
 test('catalog checks a rejected university release once even with several adopted revisions',async()=>{
  const [catalog]=await previewQueries(false,true);
  const setup=`
   UPDATE study.editorial_publication_modes SET mode='university_review';
   INSERT INTO study.adoptions VALUES('${BASE}','${IDS.otherItem}','${IDS.changed}','[]');
   CREATE SEQUENCE study.gate_calls;
   CREATE OR REPLACE FUNCTION study.university_release_is_reviewed(uuid) RETURNS boolean LANGUAGE plpgsql AS $$
   BEGIN
    IF nextval('study.gate_calls')>1 THEN RAISE EXCEPTION 'gate checked again'; END IF;
    RETURN false;
   END $$;`;
  expect(runSql([{...catalog,setup}])[0]).toEqual([]);
  expect(runSql([{...catalog,setup:"UPDATE study.editorial_publication_modes SET mode='university_review';"}])[0]).toHaveLength(1);
 },60000);
 test('catalog, learning and community admit only an enabled sealed preview bound to the current release',async()=>{
  const on=await previewQueries(true),off=await previewQueries(false);
  const preview=`UPDATE study.editorial_publication_modes SET mode='maintainer_preview',preview_release_id='${BASE}';INSERT INTO study.preview_fixture VALUES('${BASE}',true,true);`;
  const cases=[
   {queries:on,setup:preview,expected:1},
   {queries:off,setup:preview+'DROP VIEW study.maintainer_preview_access;',expected:0},
   {queries:on,setup:preview+'UPDATE study.preview_fixture SET enabled=false;',expected:0},
   {queries:on,setup:preview+'UPDATE study.preview_fixture SET sealed=false;',expected:0},
   {queries:on,setup:preview+`UPDATE study.editorial_publication_modes SET preview_release_id='${IDS.release}';`,expected:0},
   {queries:on,setup:preview+`UPDATE study.preview_fixture SET release_id='${IDS.release}';`,expected:0},
   {queries:on,setup:preview+"UPDATE study.editorial_publication_modes SET mode='local_review';",expected:0},
   {queries:off,setup:'DROP VIEW study.maintainer_preview_access;',expected:1},
  ];
  const rows=runSql(cases.flatMap(x=>x.queries.map(q=>({...q,setup:x.setup}))));
  cases.forEach((x,i)=>expect(rows.slice(i*3,i*3+3).map((r:any[])=>r.length)).toEqual([x.expected,x.expected,x.expected]));
 },60000);
});
