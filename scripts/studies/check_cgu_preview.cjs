/** Destructive fixture checks are refused outside a loopback CGU scratch DB. */
const fs=require('node:fs'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const dotenv=require('../../backend/node_modules/dotenv'),{Pool}=require('../../backend/node_modules/pg');
const {createProductionStudyApp}=require('../../backend/dist/studies-production-http.js');
const {PRODUCTION_EXECUTABLE_FUNCTIONS}=require('../../backend/dist/services/studies/production.js');

const arg=n=>process.argv[process.argv.indexOf(n)+1];
const env=dotenv.parse(fs.readFileSync(arg('--env-file'))),u=new URL(env.STUDY_DATABASE_URL);
assert(['127.0.0.1','localhost'].includes(u.hostname)&&/^\/study_scratch_cgu_preview_[a-z0-9_]+$/.test(u.pathname),'SCRATCH_ONLY');
const root=new Pool({connectionString:u.toString(),max:3});
const asAdmin=new URL(u);asAdmin.username='supabase_admin';const rolePool=new Pool({connectionString:asAdmin.toString(),max:2});
const SUBJECT='0794dbc3-08d1-54f7-9c0c-3bd18a56a519',RELEASE='98c43134-66fc-5b0c-bcaf-d913dfea0201';
const A=crypto.randomUUID(),B=crypto.randomUUID();
async function main(){
 const c=await root.connect();let checks=0;let server;
 const refuses=async(sql,params,pattern)=>{
  await c.query('SAVEPOINT guard_test');let error;
  try{await c.query(sql,params);}catch(e){error=e;}
  await c.query('ROLLBACK TO guard_test');assert(error,'Expected refusal');assert.match(error.message,pattern);checks++;
 };
 try{
  await c.query(`INSERT INTO study.production_runtime(singleton,project_ref,enabled) VALUES(true,'lijmhbstgdinsukovyfl',true)
   ON CONFLICT(singleton) DO UPDATE SET project_ref=excluded.project_ref,enabled=true`);
  await c.query('INSERT INTO auth.users(id) VALUES($1),($2) ON CONFLICT DO NOTHING',[A,B]);
  const before=(await c.query('SELECT release_hash FROM study.maintainer_previews WHERE release_id=$1',[RELEASE])).rows[0].release_hash;
  const rights=(await c.query(`SELECT has_table_privilege('study_learner','study.maintainer_preview_access','SELECT') read_projection,
   has_table_privilege('study_learner','study.maintainer_previews','SELECT') read_approval,
   has_function_privilege('study_learner','study.record_maintainer_preview_validation(uuid,uuid)','EXECUTE') write_receipt,
   has_function_privilege('service_role','study.seal_maintainer_preview(uuid)','EXECUTE') seal,
   has_function_privilege('study_learner','study.maintainer_preview_is_enabled(uuid)','EXECUTE') extra_execute`)).rows[0];
  assert.deepEqual(rights,{read_projection:true,read_approval:false,write_receipt:false,seal:false,extra_execute:false});checks++;
  assert.equal(PRODUCTION_EXECUTABLE_FUNCTIONS.length,14);checks++;
  const modes=(await c.query(`SELECT m.mode,r.semantic_status,count(*)::int n FROM study.editorial_publication_modes m
   JOIN study.validation_receipts r ON r.id=m.validation_receipt_id WHERE m.preview_release_id=$1 GROUP BY 1,2`,[RELEASE])).rows;
  assert.deepEqual(modes,[{mode:'maintainer_preview',semantic_status:'not_run',n:4096}]);checks++;
  const example=(await c.query('SELECT a.*,r.payload FROM study.resolve_adoptions($1) a JOIN study.content_revisions r ON r.id=a.revision_id LIMIT 1',[RELEASE])).rows[0];
  await c.query('BEGIN');
  await refuses("UPDATE study.subjects SET title=title||' changed' WHERE id=$1",[SUBJECT],/PREVIEW_SUBJECT_SEALED/);
  await refuses("UPDATE study.content_revisions SET payload=payload||'{\"changed\":true}'::jsonb WHERE id=$1",[example.revision_id],/SEALED|PUBLISHED|IMMUTABLE/);
  await refuses('UPDATE study.adoption_versions SET valid_to_seq=(SELECT committed_seq FROM study.catalog_clock WHERE singleton) WHERE id=$1',[example.id],/PREVIEW_ADOPTIONS_SEALED/);
  await refuses("UPDATE study.maintainer_previews SET approval_text='different' WHERE release_id=$1",[RELEASE],/PREVIEW_APPROVAL_IMMUTABLE/);
  await refuses(`INSERT INTO study.editorial_publication_modes(revision_id,mode,validation_receipt_id,preview_release_id)
   SELECT content_revision_id,'maintainer_preview',id,$2 FROM study.validation_receipts WHERE content_revision_id=$1 AND preview_release_id=$3`,
   [example.revision_id,crypto.randomUUID(),RELEASE],/PREVIEW_REQUIRES_SCOPED_STRUCTURAL_RECEIPT/);
  await c.query('SELECT study.disable_maintainer_preview($1,$2)',[RELEASE,'Scratch rollback verification']);
  assert.equal((await c.query('SELECT count(*)::int n FROM study.maintainer_preview_access WHERE release_id=$1',[RELEASE])).rows[0].n,0);checks++;
  await c.query('ROLLBACK');
  assert.equal((await c.query('SELECT release_hash FROM study.maintainer_previews WHERE release_id=$1',[RELEASE])).rows[0].release_hash,before);checks++;

  // Exercise HTTP + exact production RLS verifier against the scratch DB. Only
  // the external JWT provider is replaced by two explicit fixture identities.
  const learnerPool={query:(...args)=>root.query(...args),connect:async()=>{
   const real=await rolePool.connect();return {release:()=>real.release(),query:async(sql,params)=>{
    let result;try{result=await real.query(sql,params);}catch(e){console.error('SCRATCH_QUERY_FAILED',e.code,sql.slice(0,180));throw e;}
    if(/^BEGIN(?: READ ONLY)?$/.test(sql)){try{await real.query('SET LOCAL ROLE study_learner');}catch(e){console.error('SCRATCH_ROLE_FAILED',e.code,e.message);throw e;}}return result;
   }};
  }};
  const appEnv={NODE_ENV:'production',STUDY_SUPABASE_URL:'https://lijmhbstgdinsukovyfl.supabase.co',STUDY_SUPABASE_ANON_KEY:'x'.repeat(40)};
  const {app}=createProductionStudyApp(learnerPool,appEnv,{previewObjects:true,baseAuth:(req,res,next)=>{
   const token=req.header('Authorization');if(!['Bearer fixture-a','Bearer fixture-b'].includes(token)){res.status(401).json({error:'LOGIN_REQUIRED'});return;}
   res.locals.studyUserId=token.endsWith('a')?A:B;next();
  }});
  server=await new Promise(resolve=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s));});
  const base='http://127.0.0.1:'+server.address().port;
  const request=async(path,body,who='a')=>{
   const started=Date.now();const response=await fetch(base+path,{method:body?'POST':'GET',headers:{Authorization:'Bearer fixture-'+who,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined});
   const data=await response.json();return {status:response.status,data,ms:Date.now()-started};
  };
  assert.equal((await fetch(base+'/studies/subjects')).status,401);checks++;
  const subjects=await request('/studies/subjects');assert.equal(subjects.status,200,JSON.stringify(subjects.data));assert(subjects.data.subjects.some(s=>s.id===SUBJECT&&s.title.includes('Prévia')));checks++;
  const tree=await request('/studies/subjects/'+SUBJECT+'/tree');assert.equal(tree.status,200);assert.equal(tree.data.validation_status,'pending');assert(tree.data.content_notice.includes('antes da conclusão'));checks++;
  const topic=tree.data.nodes.find(n=>n.topic_revision_id&&n.questions>=20);assert(topic);checks++;
  const session=await request('/studies/sessions',{subject_id:SUBJECT,topic_revision_id:topic.topic_revision_id,mode:'practice'});
  assert.equal(session.status,200);assert.equal(session.data.slots.length,10);assert.equal(JSON.stringify(session.data).includes('correct_boolean'),false);checks++;
  const slot=session.data.slots[0];const payload=(await c.query('SELECT payload FROM study.content_revisions WHERE id=$1',[slot.revision_id])).rows[0].payload;
  const answer=payload.format==='CE'?payload.correct_boolean:payload.correct_option_id;
  const attempt=await request('/studies/attempts',{event_id:crypto.randomUUID(),session_id:session.data.id,slot_id:slot.id,answer,client_answered_at:new Date().toISOString()});
  assert.equal(attempt.status,200);assert.equal(attempt.data.correct,true);assert.equal(attempt.data.stale_evidence,false);checks++;
  assert.equal((await request('/studies/sessions/'+session.data.id,undefined,'b')).status,404);checks++;
  const progress=await request('/studies/subjects/'+SUBJECT+'/progress');assert.equal(progress.status,200);checks++;
  const activity=await request('/studies/activity');assert.equal(activity.status,200);assert.equal(activity.data.counts.answered,1);checks++;
  const result={checks,rights,modes,release_hash:before,http:{subjects_ms:subjects.ms,tree_ms:tree.ms,session_ms:session.ms,attempt_ms:attempt.ms},production:false};
  fs.writeFileSync(arg('--receipt'),JSON.stringify(result,null,2)+'\n',{mode:0o600});console.log(JSON.stringify(result));
 }finally{if(server)await new Promise(r=>server.close(r));c.release();await root.end();await rolePool.end();}
}
main().catch(e=>{console.error(e.code==='ERR_ASSERTION'?e.stack:(e.code||e.stack));process.exitCode=1;});
