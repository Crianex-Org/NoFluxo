// Stage/preview only. No provider-validation or publication call is reachable here.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const root = process.env.STUDY_WORKTREE || path.resolve(__dirname,'../..');
const dir = process.argv[2] || path.join(root,'supabase/study-content/cgu-infra-20261013');
const { Client } = require(root + '/backend/node_modules/@modelcontextprotocol/sdk/dist/cjs/client/index.js');
const { StdioClientTransport } = require(root + '/backend/node_modules/@modelcontextprotocol/sdk/dist/cjs/client/stdio.js');
const cfg = JSON.parse(fs.readFileSync(root + '/docs/nofluxo-dos-estudos/MCP-STDIO.example.json')).mcpServers['nofluxo-studies-local'];
const allowed = new Set(['studies_inventory', 'studies_stage_batch', 'studies_replace_batch', 'studies_preview_batch', 'studies_recover_batch']);
const hash = b => crypto.createHash('sha256').update(b).digest('hex');
const json = p => JSON.parse(fs.readFileSync(p));
const save = (p, v) => fs.writeFileSync(p, JSON.stringify(v, null, 2) + '\n');
function canonical(v) { if (Array.isArray(v)) return '['+v.map(canonical).join(',')+']'; if(v!==null && typeof v==='object')return '{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonical(v[k])).join(',')+'}';return JSON.stringify(v); }
function approved(entry, manifest, rawManifest) {
  if (!rawManifest || hash(rawManifest)!==entry.manifest_sha256) throw Error('MANIFEST_DIGEST_MISMATCH');
  const keys = new Set(entry.topic_keys);
  if(keys.size!==entry.topic_keys.length || manifest.contents.some(x=>!keys.has(x.generation_metadata?.syllabus_key)))throw Error('MANIFEST_TOPIC_SET_MISMATCH');
  if(manifest.contents.length!==entry.question_count+entry.theory_count || manifest.contents.filter(x=>x.kind==='question').length!==entry.question_count || manifest.contents.filter(x=>x.kind==='theory').length!==entry.theory_count)throw Error('MANIFEST_CONTENT_COUNT_MISMATCH');
  for (const key of entry.topic_keys) {
    const author = fs.readdirSync(dir).filter(n => /^author-\d+$/.test(n)).map(n => path.join(dir,n,key+'.json')).find(p => fs.existsSync(p));
    if (!author) throw Error('AUTHOR_FILE_MISSING:'+key);
    const raw = fs.readFileSync(author), draft=JSON.parse(raw), review=json(dir+'/sol-reviews/'+key+'.json');
    if(review.overall!=='pass'||review.model!=='gpt-6.1-sol'||review.reviewed_file_sha256!==hash(raw)||review.question_records.length!==draft.questions.length||review.question_records.some((q,i)=>q.index!==i+1||q.decision!=='pass'||q.independent_answer!==draft.questions[i].payload.correct_option_id)) throw Error('SOL_REVIEW_NOT_CURRENT:'+key);
    const items=manifest.contents.filter(x=>x.generation_metadata.syllabus_key===key);
    if(items.some(x=>x.generation_metadata.agent_review.status!=='pass'||x.generation_metadata.author_file_sha256!==hash(raw)))throw Error('MANIFEST_REVIEW_NOT_CURRENT:'+key);
    if(items.filter(x=>x.kind==='theory').length!==1)throw Error('MANIFEST_THEORY_COUNT:'+key);
    const questions=items.filter(x=>x.kind==='question');
    if(questions.length!==draft.questions.length)throw Error('MANIFEST_QUESTION_COUNT:'+key);
    questions.forEach((item,i)=>{const expected={...draft.questions[i].payload};if(expected.format==='CE'){expected.correct_boolean=expected.correct_option_id==='C';delete expected.correct_option_id;delete expected.distractor_explanations;}if(canonical(expected)!==canonical(item.payload))throw Error('QUESTION_TRANSFORM_MISMATCH:'+key+':'+i);});
    if(canonical(items.find(x=>x.kind==='theory').payload)!==canonical(draft.theory))throw Error('THEORY_TRANSFORM_MISMATCH:'+key);
  }
}
(async()=>{
  const t = new StdioClientTransport({...cfg,env:{...process.env,...cfg.env},stderr:'pipe'});
  const c = new Client({name:'cgu-staging-only',version:'1.0.0'});
  try {
    await c.connect(t);
    async function call(name,args){if(!allowed.has(name))throw Error('CALL_NOT_AUTHORIZED');const r=await c.callTool({name,arguments:args});if(r.isError)throw Error(name+':'+r.content[0].text);return JSON.parse(r.content[0].text);}
    const context=json(dir+'/context.json'), index=json(dir+'/batch-index.json');
    const registryPath=dir+'/staged-registry.json'; let registry=fs.existsSync(registryPath)?json(registryPath):{};
    if(!Object.keys(registry).length&&fs.existsSync(dir+'/stage-results.json'))for(const r of json(dir+'/stage-results.json'))registry[r.topic_keys.join('|')]={...r};
    fs.mkdirSync(dir+'/previews',{recursive:true});
    const before=await call('studies_inventory',{subject_id:context.subject.id,scope:'adopted',limit:100});
    if(before.release_id!==context.before.release_id)throw Error('CGU_HEAD_CHANGED');
    const results=[];
    for(const entry of index){
      const rawManifest=fs.readFileSync(dir+'/manifests/'+entry.file);const manifest=JSON.parse(rawManifest);approved(entry,manifest,rawManifest);
      const group=entry.topic_keys.join('|'); let batch, prior=registry[group];
      if(prior){batch=await call('studies_recover_batch',{batch_id:prior.batch_id});if(canonical(batch.manifest)!==canonical(manifest))batch=await call('studies_replace_batch',{batch_id:batch.id,expected_version:batch.version,manifest});}
      else batch=await call('studies_stage_batch',{manifest,idempotency_key:entry.idempotency_key});
      registry[group]={...entry,batch_id:batch.id,version:batch.version,idempotency_key:prior?.idempotency_key||entry.idempotency_key};save(registryPath,registry);
      const preview=await call('studies_preview_batch',{batch_id:batch.id});const recovered=await call('studies_recover_batch',{batch_id:batch.id});
      const expectedRevisions=new Set(manifest.contents.map(x=>x.revision_id));
      const changed=preview.content.filter(x=>expectedRevisions.has(x.revision_id));
      const changedIds=new Set(changed.map(x=>x.revision_id));const previewIds=new Set(preview.changed_revision_ids);
      if(expectedRevisions.size!==manifest.contents.length||changed.length!==expectedRevisions.size||changedIds.size!==changed.length||previewIds.size!==preview.changed_revision_ids.length||previewIds.size!==expectedRevisions.size||[...expectedRevisions].some(id=>!changedIds.has(id)||!previewIds.has(id))||changed.some(x=>x.validation_mode!=='pending_batch'))throw Error('PREVIEW_CHANGED_SET_MISMATCH');
      const changedGrounding=changed.every(x=>x.sources?.length>0&&x.sources.every(s=>s.checksum_kind==='excerpt_utf8_sha256'&&typeof s.excerpt==='string'&&hash(Buffer.from(s.excerpt,'utf8'))===s.checksum));
      if(!changedGrounding)throw Error('NEW_CONTENT_GROUNDING_FAILED');
      if(recovered.status!=='staged'||recovered.receipt_id!==null||recovered.validation_jobs.length)throw Error('UNEXPECTED_VALIDATION_OR_PUBLICATION');
      save(dir+'/previews/'+batch.id+'.json',{batch:{id:batch.id,status:batch.status,version:batch.version,manifest_hash:batch.manifest_hash},topic_keys:entry.topic_keys,preview});
      results.push({...registry[group],status:recovered.status,receipt_id:recovered.receipt_id,validation_jobs:recovered.validation_jobs,preview_grounding:preview.grounding,changed_content_grounding:changedGrounding,changed_revisions:preview.changed_revision_ids.length});save(dir+'/stage-results.json',results);
      console.log(JSON.stringify({batch:results.length,topics:entry.topic_keys,id:batch.id,version:batch.version,changed_revisions:preview.changed_revision_ids.length}));
    }
    const after=await call('studies_inventory',{subject_id:context.subject.id,scope:'adopted',limit:100});if(before.total!==after.total||before.release_id!==after.release_id)throw Error('PUBLISHED_STATE_CHANGED');
    const summary={date:'2026-10-13',environment:'local',project_id:'nofluxo-studies-local-20261012',subject_id:context.subject.id,expected_release_id:before.release_id,staged_batches:results.length,staged_topics:results.flatMap(x=>x.topic_keys).length,staged_questions:results.reduce((a,x)=>a+x.question_count,0),staged_theories:results.reduce((a,x)=>a+x.theory_count,0),published_before:{release_id:before.release_id,total:before.total},published_after:{release_id:after.release_id,total:after.total},claude_api_validation:'pending_at_user_request',provider_calls:0,publication_calls:0,external_api_spend_usd:0,agent_review_model:'gpt-6.1-sol',results};save(dir+'/STAGING-VERIFICATION.json',summary);
    console.log(JSON.stringify({completed:true,batches:summary.staged_batches,questions:summary.staged_questions,published_unchanged:true}));
  } finally {await c.close();}
})().catch(e=>{console.error(e.message);process.exitCode=1;});
