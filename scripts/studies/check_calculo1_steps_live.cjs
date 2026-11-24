'use strict';
process.umask(0o077);
const C=require('./calculo1_steps_live_common.cjs'),cp=require('node:child_process');
const {fs,path,crypto,assert,read,save,request}=C;
const SUBJECT='44815c19-4568-5fee-93fb-29c85b9129d7';
const TAG='calculo-correct-steps-live-20261019',PREFIX='calculo-steps-qa-';
const FIXTURE=C.DIR+'/auth-fixture.private.json';
const PUBLIC_FKS=[['users','auth_id'],['ticket_audit_log','actor_id'],['tickets','assigned_to'],['tickets','created_by'],['admins','auth_id'],['admins','created_by'],['ai_pricing','updated_by'],['system_settings','updated_by'],['chat_sessions','user_id']];
const STUDY_TABLES=['learner_sessions','learner_attempts','learner_feedback','learner_cards','learner_theory_reads','telemetry_devices','telemetry_daily'];
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
function argument(name){const n=process.argv.indexOf(name);return n<0?undefined:process.argv[n+1];}
function fixtureOwned(f){
 assert(f&&f.tag===TAG&&/^[a-f0-9-]{36}$/.test(f.nonce)&&Array.isArray(f.users)&&f.users.length<=2,'UNRECOGNIZED_FIXTURE');
 assert(new Set(f.users.filter(u=>u.id).map(u=>u.id)).size===f.users.filter(u=>u.id).length&&new Set(f.users.map(u=>u.suffix)).size===f.users.length,'DUPLICATE_FIXTURE_USERS');
 for(const u of f.users)assert((u.id===null||/^[a-f0-9-]{36}$/.test(u.id))&&typeof u.create_started==='boolean'&&['a','b'].includes(u.suffix)&&u.email===PREFIX+f.nonce+'-'+u.suffix+'@example.invalid','FIXTURE_OWNERSHIP_GUARD');
 return f;
}
function noSpoilers(value){
 if(!value||typeof value!=='object')return;
 for(const [k,v] of Object.entries(value)){
  assert(!['correct_option_id','correct_answer','explanation','distractor_explanations','answer','ack'].includes(k),'PREANSWER_SPOILER');
  noSpoilers(v);
 }
}
function expectedDistractors(p){
 assert(p.format==='ABCDE'&&Array.isArray(p.options)&&p.options.length===5,'EXPECTED_ABCDE_SAMPLE');
 const ids=p.options.map(o=>o.id);assert.deepEqual(ids,['A','B','C','D','E'],'EXPECTED_FIVE_OPTION_IDS');
 const entries=p.options.filter(o=>o.id!==p.correct_option_id).map(o=>{
  const text=p.distractor_explanations?.[o.id];assert(typeof text==='string'&&text.trim().length>0,'MISSING_PUBLISHED_REFUTATION');return[o.id,text];
 });
 assert.equal(entries.length,4,'FOUR_WRONG_OPTION_EXPLANATIONS_REQUIRED');return Object.fromEntries(entries);
}
function checkFeedback(ack,p){
 assert.equal(ack.explanation,p.explanation,'WORKED_EXPLANATION_NOT_EXACT');
 assert.equal(ack.correct_answer,p.correct_option_id,'ANSWER_KEY_NOT_EXACT');
 assert.deepEqual(ack.distractor_explanations,expectedDistractors(p),'WRONG_OPTION_EXPLANATIONS_NOT_EXACT');
 assert(!Object.hasOwn(ack.distractor_explanations,p.correct_option_id),'CORRECT_OPTION_IN_DISTRACTOR_MAP');
}
function safeReason(e){return /^[A-Z0-9_]+$/.test(e.message||'')?e.message:(e.code||e.name||'PRIVATE_SMOKE_FAILED');}
function bindResolvedIdentities(f,rows){
 fixtureOwned(f);
 assert(rows.every(r=>f.users.some(u=>u.email===r.email)),'AUTH_LOOKUP_SCOPE_CHANGED');
 for(const u of f.users){
  const matching=rows.filter(r=>r.email===u.email);assert(matching.length<=1,'AMBIGUOUS_SYNTHETIC_IDENTITY');
  if(matching.length){
   const row=matching[0];assert(row.raw_user_meta_data?.synthetic_verification===TAG&&row.raw_user_meta_data.fixture_nonce===f.nonce,'AUTH_LOOKUP_OWNERSHIP_GUARD');
   assert(!u.id||u.id===row.id,'AUTH_RESOLVED_ID_MISMATCH');u.id=row.id;
  }else if(u.create_started&&!u.id){
   // An outstanding create might still commit later. Absence in one read cannot prove it failed.
   throw Error('UNCERTAIN_AUTH_CREATE_RETAIN_FIXTURE');
  }
 }
 return f;
}
async function createFixture(){
 assert(!fs.existsSync(FIXTURE),'EXISTING_FIXTURE_REQUIRES_EXPLICIT_CLEANUP');
 const nonce=crypto.randomUUID(),f={tag:TAG,nonce,created_at:new Date().toISOString(),users:['a','b'].map(suffix=>({id:null,email:PREFIX+nonce+'-'+suffix+'@example.invalid',password:crypto.randomBytes(30).toString('base64url'),suffix,create_started:false}))};
 // Persist every planned identity before the first request; errors/timeouts remain attributable.
 save(FIXTURE,f);const admin=await C.admin();
 for(const u of f.users){
  u.create_started=true;save(FIXTURE,f);
  const result=await admin.auth.admin.createUser({email:u.email,password:u.password,email_confirm:true,user_metadata:{synthetic_verification:TAG,fixture_nonce:f.nonce}});
  assert(!result.error&&result.data.user?.id,'SYNTHETIC_AUTH_CREATE_FAILED');
  u.id=result.data.user.id;save(FIXTURE,f);
 }
 return f;
}
async function cleanup(){
 if(!fs.existsSync(FIXTURE))return {status:'not_created',users:0};
 const f=fixtureOwned(read(FIXTURE));
 // Exact planned email lookup only; never enumerate or inspect unrelated Auth users.
 const rows=await C.database(async db=>(await db.query('SELECT id,email,raw_user_meta_data FROM auth.users WHERE email=ANY($1::text[])',[f.users.map(u=>u.email)])).rows);
 bindResolvedIdentities(f,rows);save(FIXTURE,f);const admin=await C.admin();
 for(const u of f.users.filter(u=>u.id)){
  const got=await admin.auth.admin.getUserById(u.id);
  if(got.error?.status===404)continue;
  assert(!got.error&&got.data.user?.email===u.email&&got.data.user.user_metadata.synthetic_verification===TAG&&got.data.user.user_metadata.fixture_nonce===f.nonce,'AUTH_DELETE_OWNERSHIP_GUARD');
  const deleted=await admin.auth.admin.deleteUser(u.id);assert(!deleted.error,'OWNED_AUTH_DELETE_FAILED');
 }
 const counts=await C.database(async db=>{
  const ids=f.users.filter(u=>u.id).map(u=>u.id),remaining={};
  const auth=await db.query('SELECT count(*)::int n FROM auth.users WHERE id=ANY($1::uuid[])',[ids]);assert.equal(auth.rows[0].n,0,'SYNTHETIC_AUTH_REMAINS');
  for(const table of STUDY_TABLES){const q=await db.query('SELECT count(*)::int n FROM study."'+table+'" WHERE user_id=ANY($1::uuid[])',[ids]);remaining['study.'+table]=q.rows[0].n;assert.equal(q.rows[0].n,0,'SYNTHETIC_STUDY_ROW_REMAINS');}
  for(const [table,column] of PUBLIC_FKS){const q=await db.query('SELECT count(*)::int n FROM public."'+table+'" WHERE "'+column+'"=ANY($1::uuid[])',[ids]);remaining['public.'+table+'.'+column]=q.rows[0].n;assert.equal(q.rows[0].n,0,'SYNTHETIC_PUBLIC_ROW_REMAINS');}
  return remaining;
 });
 const result={status:'passed',observed_at:new Date().toISOString(),tag:TAG,fixture_nonce:f.nonce,users_deleted:f.users.filter(u=>u.id).length,remaining_scoped_rows:counts,read_only_verification:true};save('cleanup-receipt.json',result);fs.unlinkSync(FIXTURE);return result;
}
async function main(){
 const RELEASE=C.expected().index.release_id;
 assert(process.argv.includes('--execute-after-reviewed-deploy'),'EXPLICIT_REVIEWED_DEPLOY_REQUIRED');
 const commit=argument('--expected-commit'),releaseDir=argument('--release-dir');assert(/^[a-f0-9]{40}$/.test(commit||''),'EXACT_REVIEWED_COMMIT_REQUIRED');
 assert(releaseDir==='/private/tmp/nofluxo-calculo-all-steps-20261019','EXACT_REVIEWED_CHECKOUT_REQUIRED');
 const git=(...args)=>cp.execFileSync('git',args,{cwd:releaseDir,encoding:'utf8'}).trim();
 const assertSource=()=>{assert.equal(git('rev-parse','HEAD'),commit,'REVIEWED_HEAD_CHANGED');assert.equal(git('status','--porcelain','--untracked-files=no'),'','REVIEWED_TRACKED_SOURCE_DIRTY');};
 assertSource();assert(!fs.existsSync(FIXTURE),'EXISTING_FIXTURE_REQUIRES_EXPLICIT_CLEANUP');assert(!fs.existsSync(C.DIR+'/smoke-receipt.json'),'RECEIPT_EXISTS_USE_FRESH_RUN_DIRECTORY');
 const local=C.expected();assert.equal(local.map.size,1020,'PUBLISHED_SOURCE_COUNT_REQUIRED');
 assert.equal(local.index.expected_release_id,'e2118501-0e6e-5f98-9954-4181e812170f','EXPECTED_PARENT_REQUIRED');
 const pinnedPaths=['backend/src/services/studies/learner.ts','backend/src/services/studies/learner-router.ts','k8s.studies-api.Dockerfile'];
 const sourceHashes=Object.fromEntries(pinnedPaths.map(p=>[p,sha(path.join(releaseDir,p))]));
 const manifestPaths=['banks.index.json',...local.index.topics.map(t=>'banks/'+t.file)];
 const manifestHashes=Object.fromEntries(manifestPaths.map(p=>[p,sha(path.join(local.folder,p))]));
 let result={status:'running',production:true,api:C.BASE,commit,release_id:RELEASE,observed_at:new Date().toISOString(),source_hashes:sourceHashes,manifest_hashes:manifestHashes},failure;
 try{
  const health=await request('/health');assert.equal(health.status,'ok','HEALTH_NOT_OK');assert.equal(health.service,'nofluxo-studies','WRONG_API_SERVICE');assert.equal(health.project,C.REF,'WRONG_API_PROJECT');assert.equal(health.commit,commit,'EXPECTED_COMMIT_NOT_SERVING');
  await request('/studies/subjects',undefined,undefined,401);await request('/studies/subjects','invalid-explanation-smoke-token',undefined,401);
  const f=await createFixture(),tokens=await Promise.all(f.users.map(C.login)),[a,b]=tokens;
  const tree=await request('/studies/subjects/'+SUBJECT+'/tree',a);assert.equal(tree.release_id,RELEASE,'COURSE_HEAD_CHANGED');const topics=tree.nodes.filter(n=>n.topic_revision_id);assert.equal(topics.length,34,'COURSE_TOPIC_COUNT_CHANGED');
  const publicRevisions=new Set();
  const expectedByTopic=new Map(local.index.topics.map(t=>{const bank=read(local.folder+'/banks/'+t.file);return[bank.topic_revision_id,new Set(bank.questions.map(q=>q.revision_id))];}));
  assert.deepEqual(new Set(topics.map(t=>t.topic_revision_id)),new Set(expectedByTopic.keys()),'EXACT_TOPIC_SET_REQUIRED');
  let publicCount=0;for(const t of topics){
   const dl=await request('/studies/subjects/'+SUBJECT+'/topics/'+t.topic_revision_id+'/download',a);assert.equal(dl.release_id,RELEASE,'DOWNLOAD_RELEASE_CHANGED');assert.equal(dl.questions.length,30,'TOPIC_QUESTION_COUNT_CHANGED');
   assert.deepEqual(new Set(dl.questions.map(q=>q.revision_id)),expectedByTopic.get(t.topic_revision_id),'EXACT_TOPIC_REVISIONS_REQUIRED');
   for(const q of dl.questions){assert(!publicRevisions.has(q.revision_id),'DUPLICATE_PUBLIC_REVISION');publicRevisions.add(q.revision_id);noSpoilers(q);const known=local.map.get(q.revision_id);assert(known?.kind==='question','UNKNOWN_PUBLISHED_QUESTION');assert.equal(q.stem,known.payload.stem,'PUBLIC_STEM_CHANGED');assert.deepEqual(q.options,known.payload.options,'PUBLIC_OPTIONS_CHANGED');publicCount++;}
  }assert.equal(publicCount,1020,'PUBLIC_QUESTION_COUNT_CHANGED');assert.deepEqual(publicRevisions,new Set(local.map.keys()),'EXACT_ALL_PUBLIC_REVISIONS_REQUIRED');
  let answersAccepted=0;
  for (const topicNode of topics) {
  const topic=topicNode.topic_revision_id,session=await request('/studies/sessions',a,{subject_id:SUBJECT,topic_revision_id:topic,mode:'practice'});assert.equal(session.slots.length,10,'PRACTICE_SESSION_SIZE_CHANGED');
  for(const slot of session.slots){noSpoilers(slot.question);assert.equal(slot.ack,null,'NEW_SLOT_ALREADY_ANSWERED');assert.equal(slot.answer,null,'NEW_SLOT_HAS_ANSWER');}
  let denied=await request('/studies/sessions/'+session.id,b,undefined,404);assert.equal(denied.error,'NOT_FOUND','FOREIGN_SESSION_DENIAL_CHANGED');
  const attempts=[];
  for(const [n,slot] of session.slots.slice(0,2).entries()){
   const published=local.map.get(slot.revision_id);assert(published?.kind==='question','UNKNOWN_SLOT_REVISION');const p=published.payload;
   const answer=n===0?p.options.find(o=>o.id!==p.correct_option_id).id:p.correct_option_id;
   const body={event_id:crypto.randomUUID(),session_id:session.id,slot_id:slot.id,answer,client_answered_at:new Date().toISOString()};
   const ack=await request('/studies/attempts',a,body);assert.equal(ack.correct,n===1,'GRADING_CHANGED');checkFeedback(ack,p);assert.equal(ack.stale_evidence,false,'UNEXPECTED_STALE_EVIDENCE');
   assert.deepEqual(await request('/studies/attempts',a,body),ack,'IDEMPOTENT_ACK_CHANGED');
   denied=await request('/studies/attempts',b,body,404);assert.equal(denied.error,'NOT_FOUND','FOREIGN_EVENT_DENIAL_CHANGED');
   attempts.push({slot,p,answer,body,ack});
  }
  const recovered=await request('/studies/sessions/'+session.id,a);
  for(const {slot,answer,ack}of attempts){const got=recovered.slots.find(s=>s.id===slot.id);assert(got,'RECOVERY_SLOT_MISSING');noSpoilers(got.question);assert.equal(got.answer,answer,'RECOVERED_SELECTION_MISMATCH');assert.deepEqual(got.ack,ack,'RECOVERED_ACK_MISMATCH');}
  for(const slot of recovered.slots.slice(2)){assert.equal(slot.answer,null,'UNANSWERED_SELECTION_LEAK');assert.equal(slot.ack,null,'UNANSWERED_ACK_LEAK');noSpoilers(slot.question);}
  answersAccepted+=attempts.length;
  const history=[];let before;
  do{const page=await request('/studies/subjects/'+SUBJECT+'/history?limit=100'+(before?'&before='+encodeURIComponent(before):''),a);history.push(...page.items);assert(page.next_before!==before||page.next_before===null,'HISTORY_PAGINATION_STUCK');before=page.next_before;}while(before);
  assert.equal(history.length,answersAccepted,'HISTORY_COUNT_MISMATCH');assert.equal(new Set(history.map(h=>h.event_id)).size,answersAccepted,'HISTORY_DUPLICATE');
  for(const known of attempts){const h=history.find(x=>x.event_id===known.body.event_id);assert(h,'MISSING_HISTORY_EVENT');checkFeedback(h,known.p);noSpoilers(h.question);assert.equal(h.question.revision_id,known.slot.revision_id,'HISTORY_IMMUTABLE_REVISION_CHANGED');assert.equal(h.question.stem,known.p.stem,'HISTORY_STEM_CHANGED');assert.deepEqual(h.question.options,known.p.options,'HISTORY_OPTIONS_CHANGED');assert.equal(h.answer,known.answer,'HISTORY_SELECTION_MISMATCH');}
  }
  assert.equal((await request('/studies/subjects/'+SUBJECT+'/history',b)).items.length,0,'FOREIGN_HISTORY_LEAK');
  const freshTree=await request('/studies/subjects/'+SUBJECT+'/tree',a);assert.equal(freshTree.release_id,RELEASE,'COURSE_HEAD_CHANGED_DURING_SMOKE');assertSource();
  for(const [p,h]of Object.entries(manifestHashes))assert.equal(sha(path.join(local.folder,p)),h,'MANIFEST_CHANGED_DURING_SMOKE');
  result={...result,status:'passed',finished_at:new Date().toISOString(),public_questions_checked:publicCount,topics:34,sessions_created:34,answers_accepted:answersAccepted,correct_answers:34,wrong_answers:34,wrong_option_explanations_exact_per_answer:4,retry_exact:true,recovery_selection_and_ack_exact:true,history_items_exact:answersAccepted,history_paginated:true,preanswer_spoilers:false,cross_account_denial_status:404,cross_account_denial_code:'NOT_FOUND',cross_account_history_isolated:true};
 }catch(e){failure=e;result={...result,status:'failed',error_code:e.code||e.name,reason:safeReason(e)};}
 finally{
  try{result.cleanup=await cleanup();}catch(e){failure=failure||e;result={...result,status:'failed',cleanup:{status:'failed',reason:safeReason(e),private_fixture_retained:fs.existsSync(FIXTURE)}};}
  save('smoke-receipt.json',result);
 }
 console.log(JSON.stringify({status:result.status,commit,release_id:RELEASE,public_questions_checked:result.public_questions_checked,answers_accepted:result.answers_accepted,cleanup_status:result.cleanup.status,reason:result.reason}));
 if(failure)process.exitCode=1;
}
if(require.main===module){if(process.argv.includes('--cleanup-owned-fixture-only')){assert(process.argv.includes('--execute-after-reviewed-deploy'),'EXPLICIT_CLEANUP_REQUIRED');cleanup().then(r=>console.log(JSON.stringify({status:r.status,users_deleted:r.users_deleted}))).catch(e=>{console.error(JSON.stringify({status:'failed',reason:safeReason(e)}));process.exitCode=1;});}else main().catch(e=>{console.error(JSON.stringify({status:'failed',reason:safeReason(e)}));process.exitCode=1;});}
module.exports={fixtureOwned,bindResolvedIdentities,noSpoilers,expectedDistractors,checkFeedback};
