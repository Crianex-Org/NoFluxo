'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),crypto=require('node:crypto'),path=require('node:path'),fs=require('node:fs');
const publisher=require('./publish_calculo1_course.cjs');
const local='postgresql://postgres:postgres@127.0.0.1:58443/study_scratch_calculo_course';
const prod='postgresql://postgres.lijmhbstgdinsukovyfl:example@aws-0-sa-east-1.pooler.supabase.com:5432/postgres';
test('publication targets are an exact allowlist',()=>{publisher.target(local,false);publisher.target(prod,true);for(const [url,production] of [[prod,false],[local,true],[local.replace('study_scratch_calculo_course','postgres'),false],[local.replace('127.0.0.1','localhost'),false],[local.replace('58443','5432'),false],[prod.replace('lijmhbstgdinsukovyfl','anotherproject'),true],[prod.replace('5432','6543'),true],[prod+'?sslmode=no-verify',true],[prod.replace(':example@','@'),true],[prod.replace('aws-0-sa-east-1','aws-1-us-east-1'),true]])assert.throws(()=>publisher.target(url,production));});
const sqlEnabled=process.env.CALCULO_SQL_TEST==='true';
test('PG15.8 course review guards, baseline preservation and permissions',{skip:!sqlEnabled},async t=>{
 const {Client}=require(path.resolve(__dirname,'../../backend/node_modules/pg'));const client=new Client({connectionString:local});await client.connect();
 async function txn(fn){await client.query('BEGIN');try{return await fn();}finally{await client.query('ROLLBACK');}}
 async function store(value){const body=JSON.stringify(value),hash=publisher.sha(body);await client.query('INSERT INTO study.university_review_artifacts(sha256,path,body) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',[hash,'SYNTHETIC-LOCAL-GUARD-TEST.json',body]);return hash;}
 async function fixture(mutate=()=>{}){
  const old=(await client.query("SELECT c.*,i.origin FROM study.resolve_adoptions($1) a JOIN study.content_revisions c ON c.id=a.revision_id JOIN study.content_items i ON i.id=c.item_id WHERE c.kind='question' ORDER BY c.id LIMIT 1",[publisher.BASE])).rows[0];
  const revision=crypto.randomUUID(),item=crypto.randomUUID();await client.query('INSERT INTO study.content_items(id,kind,origin) VALUES($1,$2,$3)',[item,old.kind,old.origin]);await client.query('INSERT INTO study.editorial_item_owners(item_id,subject_id) VALUES($1,$2)',[item,publisher.SUBJECT]);await client.query('INSERT INTO study.content_revisions(id,item_id,kind,revision_no,payload,family_id,author_label,generation_metadata) VALUES($1,$2,$3,1,$4,$5,$6,$7)',[revision,item,old.kind,JSON.stringify(old.payload),old.family_id,old.author_label,JSON.stringify(old.generation_metadata)]);await client.query('INSERT INTO study.content_alignments SELECT $1,topic_revision_id,role,objective_keys FROM study.content_alignments WHERE content_revision_id=$2',[revision,old.id]);await client.query('INSERT INTO study.content_sources SELECT $1,source_revision_id,locator FROM study.content_sources WHERE content_revision_id=$2',[revision,old.id]);
  const proof=(await client.query('SELECT study.content_review_hash($1) hash,study.content_review_manifest($1) doc',[revision])).rows[0];
  const questions=Array.from({length:30},(_,i)=>({key:'LOCAL-'+i,revision_id:i===0?revision:crypto.randomUUID(),payload:old.payload}));
  const raw={topic_key:'local-fixture',theory:{title:'Synthetic guard fixture'},questions:structuredClone(questions)};
  const bank={topic_key:raw.topic_key,questions:structuredClone(questions)};
  const projection={topic_key:raw.topic_key,questions:questions.map(q=>({key:q.key,stem:q.payload.stem,options:q.payload.options}))};
  const blind={topic_key:raw.topic_key,questions:questions.map(q=>({key:q.key,derived_answer:q.payload.correct_option_id,unique:true,reasoning:'Synthetic local guard fixture, not a mathematical review.'})),unresolved:[]};
  const final={topic_key:raw.topic_key,theory_ok:true,questions:questions.map(q=>({key:q.key,explanation_ok:true,distractors_ok:true,issues:[]})),unresolved:[]};
  const entry={revision_id:revision,review_hash:proof.hash,review_doc:proof.doc,placements:[]};
  const packet={mapping:{subject_id:publisher.SUBJECT,release_id:crypto.randomUUID()},content:[entry]};
  const report={profile:'universidade-matematica-v1',stage:'production-mapping-final-reread',unresolved:[],items:Array.from({length:31},(_,i)=>({revision_id:i===0?revision:crypto.randomUUID(),decision:'pass',issues:[],mapping_ok:true,explanation_ok:true,distractors_ok:true,review_hash:proof.hash}))};
  const data={revision,bank,raw,projection,blind,final,packet,report};mutate(data);
  const projectionHash=await store(projection);blind.input_sha256=projectionHash;const blindHash=await store(blind);final.blind_sha256=blindHash;const rawHash=await store(raw);final.bank_sha256=rawHash;const finalHash=await store(final),bankHash=await store(bank),packetHash=await store(packet);report.packet_sha256=packetHash;const reportHash=await store(report);
  return [revision,reportHash,bankHash,rawHash,finalHash,blindHash,projectionHash];
 }
 try{
  assert.match((await client.query('SHOW server_version')).rows[0].server_version,/^15\.8/);
  await t.test('original published seal is valid and contextual reconstruction is byte-equivalent',()=>txn(async()=>{const r=(await client.query('SELECT context FROM study.subjects WHERE id=$1',[publisher.SUBJECT])).rows[0];const before=(await client.query('SELECT study.university_release_hash($1) h,study.university_release_is_reviewed($1) ok',[publisher.BASE])).rows[0];assert.equal(before.ok,true);await client.query("UPDATE study.subjects SET context=context||'{\"published_scope\":\"full-course\"}'::jsonb WHERE id=$1",[publisher.SUBJECT]);const after=(await client.query('SELECT study.university_release_hash_with_context($1,$2) h,study.university_release_is_reviewed($1) ok',[publisher.BASE,r.context])).rows[0];assert.equal(after.h,before.h);assert.equal(after.ok,false);}));
  await t.test('well-formed synthetic evidence reaches a bound receipt, then rolls back',()=>txn(async()=>{const args=await fixture();const r=await client.query('SELECT study.record_university_course_validation($1,$2,$3,$4,$5,$6,$7) receipt',args);assert.ok(r.rows[0].receipt);}));
  for(const [label,mutate] of [
   ['changed source proof in the final packet',d=>{d.packet.content[0].review_doc.sources=[{source_revision_id:crypto.randomUUID(),checksum:'bad',locator:'changed'}];}],
   ['changed raw question payload',d=>{d.raw.questions[0].payload={...d.raw.questions[0].payload,explanation:'changed'};}],
   ['changed blind projection despite rebinding hashes',d=>{d.projection.questions[0].stem+=' altered';}],
   ['wrong blind answer',d=>{d.blind.questions[0].derived_answer=d.bank.questions[0].payload.correct_option_id==='A'?'B':'A';}],
   ['nonunique blind answer',d=>{d.blind.questions[0].unique=false;}],
   ['failed final explanation',d=>{d.final.questions[0].explanation_ok=false;}],
   ['missing final question array',d=>{delete d.final.questions;}],
   ['missing blind question array',d=>{delete d.blind.questions;}],
   ['open review issue',d=>{d.report.unresolved=['Open issue'];}],
   ['failed production mapping check',d=>{d.report.items[0].mapping_ok=false;}],
   ['duplicate production review identity',d=>{d.report.items[30].revision_id=d.report.items[0].revision_id;}],
  ])await t.test('rejects '+label,()=>txn(async()=>{const args=await fixture(mutate);await assert.rejects(()=>client.query('SELECT study.record_university_course_validation($1,$2,$3,$4,$5,$6,$7)',args));}));
  await t.test('course seal rejects the original release as a new complete course',()=>txn(async()=>{const ctx=(await client.query('SELECT context FROM study.subjects WHERE id=$1',[publisher.SUBJECT])).rows[0].context;await assert.rejects(()=>client.query('SELECT study.seal_university_course_release($1,$1,$2,$3,$4)',[publisher.BASE,ctx,'0'.repeat(64),{}]),/COURSE_EXPECTED_HEAD_REQUIRED/);}));
  for(const role of ['study_learner','service_role'])await t.test(role+' cannot invoke course publishing or inspect review artifacts',async()=>{const scoped=new Client({connectionString:local.replace('://postgres:', '://supabase_admin:')});await scoped.connect();try{await scoped.query('BEGIN');await scoped.query('SET LOCAL ROLE '+role);for(const sql of ['SELECT * FROM study.university_course_publications','SELECT study.seal_university_course_release(NULL,NULL,NULL,NULL,NULL)','SELECT study.record_university_course_validation(NULL,NULL,NULL,NULL,NULL,NULL,NULL)']){await scoped.query('SAVEPOINT negative');await assert.rejects(()=>scoped.query(sql),/permission denied/);await scoped.query('ROLLBACK TO SAVEPOINT negative');}}finally{await scoped.query('ROLLBACK');await scoped.end();}});
  await t.test('learner execute allowlist is unchanged',async()=>{const rows=(await client.query("SELECT p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='study' AND has_function_privilege('study_learner',p.oid,'EXECUTE') ORDER BY p.proname")).rows;assert.deepEqual(rows.map(r=>r.proname),['hash_json','learner_catalog_lock','prune_learner_telemetry','resolve_adoptions','university_release_is_reviewed']);});
  await t.test('complete synthetic 868-item expansion seals atomically and rejects later adoption drift',()=>txn(async()=>{
   const repo=path.resolve(__dirname,'../..'),root=path.join(repo,'supabase/study-content/calculo1-curso-20261019');
   const blueprint=JSON.parse(fs.readFileSync(path.join(root,'course-blueprint.json'),'utf8'));
   const oldroot=path.join(repo,'supabase/study-content/calculo1-unidade1-20261017'),old=JSON.parse(fs.readFileSync(path.join(oldroot,'manifest.draft.json'),'utf8'));
   const oldquestion=old.contents.find(c=>c.kind==='question'),oldtheory=old.contents.find(c=>c.kind==='theory'),category=old.topics[0];
   const nodes=(await client.query('SELECT id,parent_id,title,position,topic_revision_id FROM study.curriculum_nodes WHERE release_id=$1',[publisher.BASE])).rows;
   for(const n of nodes)if(n.parent_id===blueprint.root_node_id)n.position=1;
   const topics=[],contents=[],batches=[];
   for(const unit of blueprint.units){nodes.push({id:unit.node_id,parent_id:blueprint.root_node_id,title:unit.title,position:unit.position,topic_revision_id:null});for(const t of unit.topics){
    nodes.push({id:t.node_id,parent_id:unit.node_id,title:t.title,position:t.position,topic_revision_id:t.revision_id});
    topics.push({...t,slug:'local-fixture-'+t.key,aliases:[],exclusions:[],depth:'Synthetic local structural fixture',normative_context:[],taxonomy_release_id:category.taxonomy_release_id,category_id:category.category_id});
    const local=[];for(let n=0;n<31;n++){const c=structuredClone(n===0?oldtheory:oldquestion);c.id=crypto.randomUUID();c.revision_id=crypto.randomUUID();c.generation_metadata={synthetic_local_guard_fixture:true};c.alignments=[...(n===0?[]:[{topic_revision_id:t.revision_id,role:'primary',objective_keys:[]}]),{topic_revision_id:t.revision_id,role:n===0?'teaches':'assesses',objective_keys:['compreender']}];c.placements=[{node_id:t.node_id,purpose:n===0?'theory':'general'}];contents.push(c);local.push(c);}batches.push({topic:t,contents:local});
   }}
   const inherited=(await client.query('SELECT item_id FROM study.resolve_adoptions($1)',[publisher.BASE])).rows.map(r=>r.item_id);
   const data={m:{release_id:crypto.randomUUID(),title:'SYNTHETIC LOCAL COURSE GUARD FIXTURE',nodes,topics,contents,sources:[]},composition:{inherited_content_ids:inherited,subject_context:blueprint.subject_context}};
   const learnerTables=(await client.query("SELECT tablename FROM pg_tables WHERE schemaname='study' AND (tablename LIKE 'learner_%' OR tablename LIKE 'telemetry_%' OR tablename IN('exam_sessions','exam_answers','exam_slots')) ORDER BY tablename")).rows.map(r=>r.tablename);async function learnerFingerprint(){const value={};for(const table of learnerTables){assert.match(table,/^[a-z_]+$/);const rows=(await client.query(`SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t)::text),'[]'::jsonb) state FROM study.${table} t`)).rows[0].state;value[table]=publisher.sha(JSON.stringify(rows));}return value;}const learnerBefore=await learnerFingerprint();
   const state=await publisher.base(client,data);
   for(const batch of batches){
    const bank={topic_key:batch.topic.key,questions:batch.contents.filter(c=>c.kind==='question').map((c,i)=>({key:'LOCAL-'+i,revision_id:c.revision_id,payload:c.payload}))};
    const raw={topic_key:bank.topic_key,theory:batch.contents[0].payload,questions:structuredClone(bank.questions)};
    const projection={topic_key:bank.topic_key,questions:bank.questions.map(q=>({key:q.key,stem:q.payload.stem,options:q.payload.options}))},projectionHash=await store(projection);
    const blind={topic_key:bank.topic_key,input_sha256:projectionHash,questions:bank.questions.map(q=>({key:q.key,derived_answer:q.payload.correct_option_id,unique:true})),unresolved:[]},blindHash=await store(blind),rawHash=await store(raw),bankHash=await store(bank);
    const final={topic_key:bank.topic_key,bank_sha256:rawHash,blind_sha256:blindHash,theory_ok:true,questions:bank.questions.map(q=>({key:q.key,explanation_ok:true,distractors_ok:true,issues:[]})),unresolved:[]},finalHash=await store(final);
    const packet={mapping:state.mapping,subject_context:state.context,content:[]};for(const c of batch.contents){const proof=(await client.query('SELECT study.content_review_hash($1) hash,study.content_review_manifest($1) doc',[c.revision_id])).rows[0];packet.content.push({...c,review_hash:proof.hash,review_doc:proof.doc});}
    const packetHash=await store(packet),report={profile:'universidade-matematica-v1',stage:'production-mapping-final-reread',packet_sha256:packetHash,unresolved:[],items:packet.content.map(c=>({revision_id:c.revision_id,decision:'pass',issues:[],mapping_ok:true,explanation_ok:true,distractors_ok:true,review_hash:c.review_hash}))},reportHash=await store(report);
    for(const c of batch.contents){const receipt=(await client.query('SELECT study.record_university_course_validation($1,$2,$3,$4,$5,$6,$7) r',[c.revision_id,reportHash,bankHash,rawHash,finalHash,blindHash,projectionHash])).rows[0].r;await client.query('SELECT study.publish_content_revision($1,$2,NULL,$3)',[c.revision_id,receipt,'SYNTHETIC-LOCAL-TEST:'+c.revision_id]);await client.query("INSERT INTO study.editorial_publication_modes(revision_id,mode,validation_receipt_id,university_release_id) VALUES($1,'university_review',$2,$3)",[c.revision_id,receipt,data.m.release_id]);await client.query('SELECT study.adopt_content($1,$2,$3,$4,NULL)',[data.m.release_id,c.revision_id,JSON.stringify(c.placements),'SYNTHETIC LOCAL GUARD TEST']);}
   }
   const sealArgs=[data.m.release_id,publisher.BASE,JSON.stringify(state.base_context),'0'.repeat(64),{synthetic_local_guard_test:true,not_a_mathematical_review:true}];
   const firstNewQuestion=contents.find(c=>c.kind==='question');await client.query('SAVEPOINT mapping_negative');await client.query('SELECT study.adopt_content($1,$2,$3,$4,$2)',[data.m.release_id,firstNewQuestion.revision_id,JSON.stringify([{node_id:firstNewQuestion.placements[0].node_id,purpose:'review'}]),'Synthetic preseal placement drift']);await assert.rejects(()=>client.query('SELECT study.seal_university_course_release($1,$2,$3,$4,$5)',sealArgs),/COURSE_REVIEW_MAPPING_CHANGED/);await client.query('ROLLBACK TO SAVEPOINT mapping_negative');
   await client.query('SAVEPOINT context_negative');await client.query("UPDATE study.subjects SET context=jsonb_set(context,'{optional_preparation,test_note}', '\"changed after packet review\"'::jsonb) WHERE id=$1",[publisher.SUBJECT]);await assert.rejects(()=>client.query('SELECT study.seal_university_course_release($1,$2,$3,$4,$5)',sealArgs),/COURSE_REVIEW_MAPPING_CHANGED/);await client.query('ROLLBACK TO SAVEPOINT context_negative');
   await client.query('SELECT study.seal_university_course_release($1,$2,$3,$4,$5)',sealArgs);
   await client.query('UPDATE study.subject_heads SET release_id=$1 WHERE subject_id=$2 AND release_id=$3',[data.m.release_id,publisher.SUBJECT,publisher.BASE]);
   assert.deepEqual((await client.query('SELECT study.university_release_is_reviewed($1) full,study.university_release_is_reviewed($2) original',[data.m.release_id,publisher.BASE])).rows[0],{full:true,original:true});
   assert.equal((await client.query('SELECT count(*)::int n FROM study.resolve_adoptions($1)',[data.m.release_id])).rows[0].n,1054);
   assert.deepEqual(await learnerFingerprint(),learnerBefore,'catalog publication must not change any learner/exam/telemetry table');
   const timings=[];for(let i=0;i<5;i++){const start=performance.now();assert.equal((await client.query('SELECT study.university_release_is_reviewed($1) ok',[data.m.release_id])).rows[0].ok,true);timings.push(Math.round(performance.now()-start));}console.log(JSON.stringify({synthetic_local_seal_performance_ms:timings,content_revisions:1054,not_production:true}));
   const c=contents.find(c=>c.kind==='question');await client.query('SELECT study.adopt_content($1,$2,$3,$4,$2)',[data.m.release_id,c.revision_id,JSON.stringify([{node_id:c.placements[0].node_id,purpose:'review'}]),'Synthetic drift test']);
   assert.equal((await client.query('SELECT study.university_release_is_reviewed($1) ok',[data.m.release_id])).rows[0].ok,false);
  }));
  assert.equal((await client.query('SELECT count(*)::int n FROM study.content_revisions')).rows[0].n,186);
 }finally{await client.end();}
});
