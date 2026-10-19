'use strict';
// Local database rehearsal only. Learner attempts below belong to two throwaway users.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {target,SUBJECT,BASE,packageData,paths,bundleHash,sha,frozenInputs}=require('./publish_calculo1_course.cjs');
const repo=path.resolve(__dirname,'../..'),url='postgresql://postgres:postgres@127.0.0.1:58443/study_scratch_calculo_course';target(url,false);
const {Client,Pool}=require(path.join(repo,'backend/node_modules/pg'));
const {LearnerService}=require(path.join(repo,'backend/dist/services/studies/learner'));
const {PRODUCTION_STUDY_TARGET}=require(path.join(repo,'backend/dist/services/studies/production'));
const stateFile='/private/tmp/calculo1-course-runtime-baseline.json';
async function main(action=process.argv[2]){
 assert.ok(['seed','verify'].includes(action),'seed or verify required');const admin=new Client({connectionString:url});let pool;await admin.connect();let checks=0,answered=0,diagnosticSessions=0,diagnosticAnswers=0;
 const ok=(value,label)=>{assert.ok(value,label);checks++;};
 try{
 assert.match((await admin.query('SHOW server_version')).rows[0].server_version,/^15\.8/);
 await admin.query("ALTER ROLE study_learner LOGIN PASSWORD 'prototype-only'");await admin.query("INSERT INTO study.production_runtime(singleton,project_ref,enabled) VALUES(true,'lijmhbstgdinsukovyfl',true) ON CONFLICT(singleton) DO UPDATE SET enabled=true");
 pool=new Pool({connectionString:url.replace('://postgres:postgres@','://study_learner:prototype-only@')});const service=new LearnerService(pool,false,false,PRODUCTION_STUDY_TARGET);
 if(action==='seed'){
 assert.equal((await admin.query('SELECT release_id FROM study.subject_heads WHERE subject_id=$1',[SUBJECT])).rows[0].release_id,BASE);assert.equal(fs.existsSync(stateFile),false,'existing baseline requires review or verify before another seed');
 const users=[crypto.randomUUID(),crypto.randomUUID()];await admin.query('INSERT INTO auth.users(id) VALUES($1),($2)',users);const topic=(await admin.query('SELECT topic_revision_id FROM study.curriculum_nodes WHERE release_id=$1 AND topic_revision_id IS NOT NULL ORDER BY id LIMIT 1',[BASE])).rows[0].topic_revision_id;
 const session=await service.createSession(users[0],{subject_id:SUBJECT,topic_revision_id:topic,mode:'practice'}),slot=session.slots[0],payload=(await admin.query('SELECT payload FROM study.content_revisions WHERE id=$1',[slot.revision_id])).rows[0].payload;
 const input={event_id:crypto.randomUUID(),session_id:session.id,slot_id:slot.id,answer:payload.correct_option_id,client_answered_at:new Date().toISOString()},ack=await service.submit(users[0],input);
 fs.writeFileSync(stateFile,JSON.stringify({users,topic,session,input,ack},null,2),{mode:0o600,flag:'wx'});return {status:'baseline_seeded',production:false,old_answer_preserved_for_after_publication:true};
 }
 const state=JSON.parse(fs.readFileSync(stateFile,'utf8')),[user,other]=state.users;
 const data=packageData(),packetHashes=data.index.banks.map(b=>sha(fs.readFileSync(paths(data,b).packet))),mappingReportHashes=data.index.banks.map(b=>sha(fs.readFileSync(paths(data,b).report))),finalInputs=Object.fromEntries(data.index.banks.flatMap(b=>[paths(data,b).packet,paths(data,b).report]).map(file=>[path.relative(data.root,file),sha(fs.readFileSync(file))]));frozenInputs(data,finalInputs);
 const publication=(await admin.query('SELECT release_id,bundle_sha256,release_hash FROM study.university_course_publications WHERE release_id=$1',[data.m.release_id])).rows[0];assert.ok(publication,'actual package has a course publication receipt');assert.equal(publication.bundle_sha256,bundleHash(data,packetHashes));
 assert.equal((await admin.query('SELECT release_id FROM study.subject_heads WHERE subject_id=$1',[SUBJECT])).rows[0].release_id,data.m.release_id);assert.notEqual(data.m.release_id,BASE);
 ok((await service.subjects(user)).subjects.some(s=>s.id===SUBJECT),'scoped runtime exposes published course');const tree=await service.tree(user,SUBJECT),topics=tree.nodes.filter(n=>n.topic_revision_id);
 ok(topics.length===34&&topics.every(n=>n.questions===30&&n.theories===1),'all34topics have30questions+1theory');ok(tree.optional_preparation?.topic_revision_ids.length===4,'exact optionalpreparation metadata reaches learner');
 assert.deepEqual(await service.submit(user,state.input),state.ack);checks++;ok((await service.history(user,SUBJECT,100)).items.some(i=>i.item_id===state.session.slots[0].item_id&&i.explanation===state.ack.explanation),'original learner answer/history remains available');
 // A pre-existing session retains its original item/revision and exact feedback.
 const oldslot=state.session.slots[1],oldpayload=(await admin.query('SELECT payload FROM study.content_revisions WHERE id=$1',[oldslot.revision_id])).rows[0].payload;
 if(!state.continue_input){state.continue_input={event_id:crypto.randomUUID(),session_id:state.session.id,slot_id:oldslot.id,answer:oldpayload.correct_option_id,client_answered_at:new Date().toISOString()};fs.writeFileSync(stateFile,JSON.stringify(state,null,2),{mode:0o600});}
 const oldack=await service.submit(user,state.continue_input);ok(oldack.correct&&oldack.stale_evidence===false&&oldack.explanation===oldpayload.explanation,'old session can continue without stale evidence');
 for(const topic of topics){const download=await service.download(user,SUBJECT,topic.topic_revision_id);ok(download.questions.length===30&&download.theories.length===1,'complete topic download');ok(!JSON.stringify(download.questions).includes('correct_option_id')&&!JSON.stringify(download.questions).includes('explanation'),'question download contains no answer spoilers');
 const mode=tree.optional_preparation.topic_revision_ids.includes(topic.topic_revision_id)?'diagnostic':'practice';const session=await service.createSession(user,{subject_id:SUBJECT,topic_revision_id:topic.topic_revision_id,mode});ok(session.slots.length===10,'complete practice/diagnostic session');await assert.rejects(()=>service.session(other,session.id),/NOT_FOUND/);checks++;
 for(const slot of session.slots){const payload=(await admin.query('SELECT payload FROM study.content_revisions WHERE id=$1',[slot.revision_id])).rows[0].payload,input={event_id:crypto.randomUUID(),session_id:session.id,slot_id:slot.id,answer:payload.correct_option_id,client_answered_at:new Date().toISOString()},ack=await service.submit(user,input);assert.equal(ack.correct,true);assert.equal(ack.explanation,payload.explanation);assert.deepEqual(await service.submit(user,input),ack);answered++;}
 if(mode==='diagnostic'){diagnosticSessions++;diagnosticAnswers+=session.slots.length;}
 process.stdout.write(JSON.stringify({status:'topic_verified',topic_revision_id:topic.topic_revision_id,answered})+'\n');
 }
 ok((await service.history(other,SUBJECT,100)).items.length===0,'learner isolation remains enforced');ok((await admin.query('SELECT study.university_release_is_reviewed($1) old,study.university_release_is_reviewed($2) full',[BASE,tree.release_id])).rows.every(r=>r.old&&r.full),'original and complete release proofs remain valid');
 assert.equal(answered,340);assert.equal(diagnosticSessions,4);assert.equal(diagnosticAnswers,40);
 frozenInputs(data,finalInputs);assert.equal((await admin.query('SELECT release_id FROM study.subject_heads WHERE subject_id=$1',[SUBJECT])).rows[0].release_id,data.m.release_id);
 const report={status:'passed',production:false,release_id:data.m.release_id,bundle_sha256:publication.bundle_sha256,release_hash:publication.release_hash,source_hashes:data.source_hashes,packet_sha256:packetHashes,mapping_report_sha256:mappingReportHashes,checks,topics:34,questions_available:1020,theories_available:34,answers_with_exact_explanations_and_retries:answered,diagnostic_topics:diagnosticSessions,diagnostic_answers_verified:diagnosticAnswers,original_session_and_history_preserved:true,scoped_role:'study_learner'};
 const sessionIds=(await admin.query('SELECT id FROM study.learner_sessions WHERE user_id=ANY($1::uuid[])',[state.users])).rows.map(row=>row.id);
 await admin.query('DELETE FROM auth.users WHERE id=ANY($1::uuid[])',[state.users]);
 for(const table of ['learner_sessions','learner_attempts','learner_feedback','learner_cards','learner_theory_reads','telemetry_devices','telemetry_daily'])assert.equal((await admin.query(`SELECT count(*)::int n FROM study.${table} WHERE user_id=ANY($1::uuid[])`,[state.users])).rows[0].n,0,'test-user cleanup '+table);
 assert.equal((await admin.query('SELECT count(*)::int n FROM study.learner_slots WHERE session_id=ANY($1::uuid[])',[sessionIds])).rows[0].n,0);assert.equal((await admin.query('SELECT count(*)::int n FROM auth.users WHERE id=ANY($1::uuid[])',[state.users])).rows[0].n,0);assert.equal((await admin.query('SELECT count(*)::int n FROM study.content_revisions')).rows[0].n,1054);
 report.cleanup_verified=true;report.test_users_removed=2;fs.unlinkSync(stateFile);return report;
 }finally{if(pool)await pool.end();await admin.end();}
}
if(require.main===module)main().then(r=>console.log(JSON.stringify(r))).catch(e=>{console.error({error:e.message});process.exitCode=1;});
