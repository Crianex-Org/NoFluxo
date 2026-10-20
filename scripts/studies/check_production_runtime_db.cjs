// Isolated PG15.8 test ONLY: 127.0.0.1:58443/study_scratch_calculo_prod.
// Requires the complete migration chain, reviewed Cálculo publication, and backend build.
const assert=require('node:assert/strict'),crypto=require('crypto'),fs=require('fs');
const path=require('node:path'); const repo=path.resolve(__dirname,'../..');
const {Client,Pool}=require(path.join(repo,'backend/node_modules/pg'));const {LearnerService}=require(path.join(repo,'backend/dist/services/studies/learner'));const {StudyTelemetry}=require(path.join(repo,'backend/dist/services/studies/telemetry'));const {PRODUCTION_STUDY_TARGET}=require(path.join(repo,'backend/dist/services/studies/production'));const {StudyCommunity,COMMUNITY_TERMS_VERSION}=require(path.join(repo,'backend/dist/services/studies/community'));
const admin=new Client({connectionString:'postgresql://postgres:postgres@127.0.0.1:58443/study_scratch_calculo_prod'});
const pool=new Pool({connectionString:'postgresql://study_learner:prototype-only@127.0.0.1:58443/study_scratch_calculo_prod'});
const userA=crypto.randomUUID(),userB=crypto.randomUUID();let checks=0;function ok(condition,label){assert.ok(condition,label);checks++;console.log('PASS',label)};
(async()=>{try{await admin.connect();await admin.query("ALTER ROLE study_learner LOGIN PASSWORD 'prototype-only'");await admin.query("INSERT INTO study.production_runtime(singleton,project_ref,enabled) VALUES(true,'lijmhbstgdinsukovyfl',true) ON CONFLICT(singleton) DO UPDATE SET enabled=true");await admin.query('INSERT INTO auth.users(id) VALUES($1),($2)',[userA,userB]);
const service=new LearnerService(pool,false,false,PRODUCTION_STUDY_TARGET);const telemetry=new StudyTelemetry(pool,PRODUCTION_STUDY_TARGET);
const subjects=await service.subjects(userA);ok(subjects.subjects.length===1&&subjects.subjects[0].kind==='university','scoped role reads Cálculo university catalog');const subject=subjects.subjects[0].id;const tree=await service.tree(userA,subject);const topics=tree.nodes.filter(n=>n.topic_revision_id);ok(tree.nodes.length===8&&topics.length===6&&topics.every(t=>t.questions===30&&t.theories===1),'all six topics have30questions+1theory');
let answered=0;for(const topic of topics){const dl=await service.download(userA,subject,topic.topic_revision_id);ok(dl.questions.length===30&&dl.theories.length===1&&!JSON.stringify(dl.questions).includes('correct_option_id')&&!JSON.stringify(dl.questions).includes('explanation'),'download omits spoilers '+topic.title);
await service.theoryRead(userA,{event_id:crypto.randomUUID(),subject_id:subject,item_id:dl.theories[0].item_id,revision_id:dl.theories[0].revision_id,client_read_at:new Date().toISOString()});
const session=await service.createSession(userA,{subject_id:subject,topic_revision_id:topic.topic_revision_id,mode:'practice'});ok(session.slots.length===10,'practice creates10slots');
await assert.rejects(()=>service.session(userB,session.id),/NOT_FOUND/);checks++;
for(const slot of session.slots){const c=(await admin.query('SELECT payload FROM study.content_revisions WHERE id=$1',[slot.revision_id])).rows[0].payload;const input={event_id:crypto.randomUUID(),session_id:session.id,slot_id:slot.id,answer:c.correct_option_id,client_answered_at:new Date().toISOString()};const ack=await service.submit(userA,input);assert.equal(ack.explanation,c.explanation);assert.equal(ack.correct,true);assert.deepEqual(await service.submit(userA,input),ack);answered++;}
}
ok(answered===60,'60 accepted answers carry exact explanations and idempotent ACKs');const history=await service.history(userA,subject,100);ok(history.items.length===60&&history.items.every(i=>i.explanation?.length),'history retains worked feedback');ok((await service.history(userB,subject,100)).items.length===0,'second user sees no other history');
await telemetry.accept(userA,{device_id:crypto.randomUUID(),sequence:1,day:new Date().toISOString().slice(0,10),platform:'ios',app_version:'prototype',samples:[{section:'practice',code:'open',count:1,total_duration_ms:10,max_duration_ms:10}],dropped_count:0});ok((await telemetry.devices(userA)).items.length===1,'production telemetry accepts own device');await telemetry.prune();ok(true,'retention helper runs without broad runtime delete');
// ── Comments (adendo v2 SQL1/N1, v2.1 N6). Runs at whichever migration level the scratch is at (0026 or 0027) and records it
// in its OWN result file with its OWN counter; the shared `checks` counter and the original result file are untouched. Run the script once per level.
const commentChecks=[];function cok(condition,label){assert.ok(condition,label);console.log('PASS (comments)',label);commentChecks.push(label);}
const level=(await admin.query("SELECT to_regclass('study.comment_blocks') IS NOT NULL AS has0027")).rows[0].has0027?'0027':'0026';
{const probe=await pool.connect();try{await probe.query('BEGIN');await PRODUCTION_STUDY_TARGET.verify(probe,userA);await probe.query('SET LOCAL search_path=study,public');await PRODUCTION_STUDY_TARGET.verify(probe,userA);await probe.query('ROLLBACK');}catch(e){await probe.query('ROLLBACK').catch(()=>{});throw e;}finally{probe.release();}}
cok(true,'verify() passes at '+level+' with the default and with search_path=study,public (allowlist is independent of search_path and of absent functions)');
if(level==='0027'){
 const events=[];const community=new StudyCommunity(pool,false,false,PRODUCTION_STUDY_TARGET,{notify:e=>events.push(e)});
 const theory=(await service.download(userA,subject,topics[0].topic_revision_id)).theories[0];const item=theory.item_id;
 cok((await community.comments(userA,subject,item)).terms_required===true,'university_review item gates on the rules acceptance under the production target');
 await community.acceptTerms(userA,{version:COMMUNITY_TERMS_VERSION});await community.acceptTerms(userB,{version:COMMUNITY_TERMS_VERSION});
 await assert.rejects(()=>community.comments(userB,subject,item),/ANSWER_OR_READ_REQUIRED/);commentChecks.push('comments stay gated by reading/answering');
 const posted=await community.comment(userA,subject,item,{event_id:crypto.randomUUID(),body:'Comentário de verificação da API de produção.'});cok(posted.accepted===true,'study_learner can comment on a Cálculo 1 university_review item');
 await service.theoryRead(userB,{event_id:crypto.randomUUID(),subject_id:subject,item_id:item,revision_id:theory.revision_id,client_read_at:new Date().toISOString()});
 cok((await community.comments(userB,subject,item,undefined,true)).items.some(c=>c.id===posted.id),'a second reader sees the visible comment through RLS');
 await community.react(userB,subject,item,posted.id,{liked:true});cok((await community.comments(userA,subject,item)).items.find(c=>c.id===posted.id).likes===1,'likes work with owner policies');
 await community.block(userB,subject,item,posted.id);cok(!(await community.comments(userB,subject,item)).items.some(c=>c.id===posted.id),'block hides the author for the blocker only');
 await community.unblock(userB,(await community.blocks(userB))[0].id);
 await community.react(userB,subject,item,posted.id,{reason:'factual'},true);cok(events.length===0,'a non-serious report does not alert');
 await assert.rejects(()=>pool.query("UPDATE study.comments SET status='visible' WHERE id=$1",[posted.id]));commentChecks.push('study_learner cannot UPDATE comments');
 await assert.rejects(()=>community.reports(userA,'pending'),/SUPERADMIN_REQUIRED/);commentChecks.push('moderation without superadmin is refused');
 cok((await community.housekeeping()).ran===true,'housekeeping runs under study_learner with no app user');
 cok((await community.deleteOwn(userA,posted.id)).accepted===true,'author deletes through study.comment_delete_own');
 await admin.query('CREATE FUNCTION study.zz_extra_probe() RETURNS int LANGUAGE sql AS $$SELECT 1$$');await admin.query('GRANT EXECUTE ON FUNCTION study.zz_extra_probe() TO study_learner');
 try{const c=await pool.connect();try{await c.query('BEGIN');await assert.rejects(()=>PRODUCTION_STUDY_TARGET.verify(c,userA),/UNENROLLED_PRODUCTION_DATABASE/);await c.query('ROLLBACK');}finally{c.release();}}finally{await admin.query('DROP FUNCTION study.zz_extra_probe()');}
 commentChecks.push('an extra EXECUTE grant to study_learner is still refused by verify()');
}else{commentChecks.push('0027 not applied: comment runtime checks skipped (verify() at 0026 proven above)');}
fs.writeFileSync(path.join(repo,'supabase/study-content/calculo1-unidade1-20261017/production/runtime-test-comments-result.json'),JSON.stringify({status:'passed',migration_level:level,checks:commentChecks.length,items:commentChecks,real_database_role:'study_learner',production:false},null,2));
for(const sql of ['UPDATE study.catalog_clock SET committed_seq=committed_seq+1','DELETE FROM study.content_revisions','INSERT INTO study_private.user_erasure VALUES(txid_current(),\''+userB+'\')',"SELECT study.record_local_validation('00000000-0000-0000-0000-000000000000')"]){await assert.rejects(()=>pool.query(sql));checks++;}
await admin.query('BEGIN');await admin.query("SET LOCAL study.environment='local'");await assert.rejects(()=>admin.query('DELETE FROM study.learner_attempts WHERE user_id=$1',[userA]),/IMMUTABLE/);await admin.query('ROLLBACK');checks++;
await admin.query('DELETE FROM auth.users WHERE id=$1',[userA]);for(const t of ['learner_sessions','learner_attempts','learner_feedback','learner_cards','learner_theory_reads','telemetry_devices','telemetry_daily'])assert.equal((await admin.query(`SELECT count(*)::int n FROM study.${t} WHERE user_id=$1`,[userA])).rows[0].n,0);ok(true,'Auth deletion clears learner history/cards/slots/telemetry without disabling catalog guards');ok((await admin.query('SELECT count(*)::int n FROM study.content_revisions')).rows[0].n===186,'Auth deletion preserves all186published content revisions');
// A private erasure grant cannot be faked with a GUC and is gone after deletion.
ok((await admin.query('SELECT count(*)::int n FROM study_private.user_erasure')).rows[0].n===0,'erasure marker does not survive deletion');
await admin.query('DELETE FROM auth.users WHERE id=$1',[userB]);fs.writeFileSync(path.join(repo,'supabase/study-content/calculo1-unidade1-20261017/production/runtime-test-result.json'),JSON.stringify({status:'passed',checks,accepted_answers:answered,explanations_verified:answered,real_database_role:'study_learner',production:false},null,2));console.log({status:'passed',checks,answered});
}catch(e){console.error(e);process.exitCode=1;}finally{await pool.end();await admin.end();}})();
