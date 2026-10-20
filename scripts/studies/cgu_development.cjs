// Local development dataset orchestration. Provider API requests are never made by this driver.
const fs=require('fs'),path=require('path'),crypto=require('crypto');
const root=path.resolve(__dirname,'../..');
require(root+'/backend/node_modules/tsx/dist/cjs/index.cjs');
const {parseManifest,digest}=require(root+'/backend/src/services/studies/contracts.ts');
const {Client}=require(root+'/backend/node_modules/@modelcontextprotocol/sdk/dist/cjs/client/index.js');
const {StdioClientTransport}=require(root+'/backend/node_modules/@modelcontextprotocol/sdk/dist/cjs/client/stdio.js');
const source=path.join(root,'supabase/study-content/cgu-infra-20261013');
const output=path.join(root,'supabase/study-content/cgu-infra-development-20261013');
const read=p=>JSON.parse(fs.readFileSync(p,'utf8'));
const save=(p,v)=>fs.writeFileSync(p,JSON.stringify(v,null,2)+'\n');
const hash=b=>crypto.createHash('sha256').update(b).digest('hex');
function uid(s){const h=crypto.createHash('sha1').update('nofluxo-cgu-development-20261013:'+s).digest();h[6]=(h[6]&15)|80;h[8]=(h[8]&63)|128;const a=h.subarray(0,16).toString('hex');return `${a.slice(0,8)}-${a.slice(8,12)}-${a.slice(12,16)}-${a.slice(16,20)}-${a.slice(20)}`;}
function assert(v,msg){if(!v)throw Error(msg);}
function plan(){
 fs.mkdirSync(output,{recursive:true});fs.mkdirSync(output+'/manifests',{recursive:true});
 const cat=read(source+'/catalogue.json'),index=read(source+'/batch-index.json');
 const context=read(source+'/context.json');
 const authors=cat.topics.map(t=>{const a=fs.readdirSync(source).filter(n=>/^author-\d+$/.test(n)).find(n=>fs.existsSync(source+'/'+n+'/'+t.key+'.json'));const raw=fs.readFileSync(source+'/'+a+'/'+t.key+'.json'),reviewRaw=fs.readFileSync(source+'/sol-reviews/'+t.key+'.json');const review=JSON.parse(reviewRaw);assert(review.overall==='pass'&&review.reviewed_file_sha256===hash(raw)&&(review.theory_decision?.decision==='pass'||(typeof review.theory_decision==='string'&&/^pass(?:$|:)/.test(review.theory_decision))),'UNREVIEWED_AUTHOR');return {key:t.key,author_file:a+'/'+t.key+'.json',author_sha256:hash(raw),review_sha256:hash(reviewRaw)};});
 const subject=uid('subject'),baseline=uid('baseline');let head=baseline;const mappings={};
 const map=id=>mappings[id]??(mappings[id]=uid(id));
 const nodes=cat.nodes.map(n=>({...n,id:map(n.id),parent_id:n.parent_id?map(n.parent_id):null,topic_revision_id:null}));
 const files=[];
 for(let i=0;i<index.length;i++){
  const original=read(source+'/manifests/'+index[i].file);assert(hash(fs.readFileSync(source+'/manifests/'+index[i].file))===index[i].manifest_sha256,'SOURCE_MANIFEST_CHANGED');
  const local=JSON.parse(JSON.stringify(original));local.subject_id=subject;local.expected_release_id=head;local.release_id=uid('release:'+i);local.title='CGU Infra local development '+(i+1);local.rationale='Isolated measurement dataset; offline Sol artifact replay, Claude API pending. Source original IDs retained as metadata. Cumulative batch '+(i+1);
  local.topics=original.topics.map(t=>({...t,id:map(t.id),revision_id:map(t.revision_id),slug:'dev-20261013-'+t.slug}));
  for(const k of index[i].topic_keys){const t=cat.topics.find(x=>x.key===k);if(t.reuse_existing){const author=read(source+'/'+authors.find(a=>a.key===k).author_file);local.topics.push({id:map(t.topic_id),revision_id:map(t.topic_revision_id),slug:'dev-20261013-cgu-infra-'+k,title:t.title,...author.contract,objectives:t.existing_objectives,taxonomy_release_id:context.base.topics?.[0]?.taxonomy_release_id||original.topics[0]?.taxonomy_release_id||context.tax.release.id,category_id:original.topics[0]?.category_id||context.tax.nodes.find(n=>n.title==='Computação').id});}nodes.find(n=>n.id===map(t.node_id)).topic_revision_id=map(t.topic_revision_id);}
  local.nodes=JSON.parse(JSON.stringify(nodes));local.sources=original.sources.map(s=>({...s,id:map(s.id),revision_id:map(s.revision_id),key:'dev-20261013-'+s.key}));
  const ordinals={};local.contents=original.contents.map(x=>{const k=x.generation_metadata.syllabus_key;const ordinal=x.kind==='question'?(ordinals[k]=(ordinals[k]||0)+1):null;return {...x,id:map(x.id),revision_id:map(x.revision_id),family_id:x.family_id?map(x.family_id):null,generation_metadata:{...x.generation_metadata,development_dataset:true,source_item_id:x.id,source_revision_id:x.revision_id,...(ordinal?{source_question_ordinal:ordinal}:{})},alignments:x.alignments.map(a=>({...a,topic_revision_id:map(a.topic_revision_id)})),sources:x.sources.map(s=>({...s,source_revision_id:map(s.source_revision_id)})),placements:x.placements.map(p=>({...p,node_id:map(p.node_id)}))};});local.adoptions=[];
  const parsed=parseManifest(local),file=`manifests/batch-${String(i+1).padStart(2,'0')}.json`;save(output+'/'+file,parsed);files.push({file,manifest_hash:digest(parsed),subject_id:subject,expected_release_id:head,release_id:parsed.release_id,topic_keys:index[i].topic_keys,idempotency_key:'dev-cgu-20261013-'+(i+1)});head=local.release_id;
 }
 save(output+'/plan.json',{subject_id:subject,slug:'cgu-infra-dev-20261013',baseline_release_id:baseline,baseline_node:nodes.find(n=>n.parent_id===null),original_subject_id:context.subject.id,original_release_id:context.before.release_id,expected_final_release_id:head,topic_count:98,question_count:1960,theory_count:98,mappings,manifests:files});
 save(output+'/review-request.json',{model:'gpt-6.1-sol',evidence_class:'independent_agent_review_not_API_semantic_receipt',overall:'pending',authors,manifests:files});
 console.log(JSON.stringify({prepared_batches:files.length,topics:98,questions:1960,theories:98,output}));
}
async function connect(reviewApprovalFile){
 const envFile=path.join(root,'.env.study-development');
 const t=new StdioClientTransport({command:process.execPath,args:[root+'/backend/node_modules/tsx/dist/cli.mjs',root+'/backend/src/studies-mcp.ts'],env:{...process.env,STUDY_ENV_FILE:envFile,...(reviewApprovalFile?{STUDY_REVIEW_APPROVAL:reviewApprovalFile}:{})},stderr:'pipe'});const c=new Client({name:'cgu-development-driver',version:'1.0.0'});await c.connect(t);
 const allowed=new Set(['studies_subjects','studies_tree','studies_inventory','studies_content','studies_prepare_revision','studies_stage_batch','studies_preview_batch','studies_validate_batch','studies_publish_batch','studies_recover_batch']);
 async function call(name,args){assert(allowed.has(name),'UNAUTHORIZED_TOOL');const r=await c.callTool({name,arguments:args});if(r.isError)throw Error(name+':'+r.content[0].text);return JSON.parse(r.content[0].text);}
 return {c,call};
}
async function load(){
 const p=read(output+'/plan.json');const approval=read(output+'/review-approval.json');assert(approval.overall==='pass','SOL_PLAN_APPROVAL_REQUIRED');
 const {c,call}=await connect();const registryPath=output+'/loaded-registry.json';const registry=fs.existsSync(registryPath)?read(registryPath):[];
 try{for(let i=0;i<p.manifests.length;i++){
  const e=p.manifests[i],m=read(output+'/'+e.file);assert(digest(parseManifest(m))===e.manifest_hash,'PLAN_MANIFEST_CHANGED');
  let b=registry[i]?await call('studies_recover_batch',{batch_id:registry[i].batch_id}):await call('studies_stage_batch',{manifest:m,idempotency_key:e.idempotency_key});
  assert(b.manifest_hash===e.manifest_hash,'STORED_MANIFEST_CHANGED');
  registry[i]={ordinal:i+1,batch_id:b.id,version:b.version,manifest_hash:b.manifest_hash};save(registryPath,registry);
  let result;
  if(b.status==='published')result=b.result;
  else{const preview=await call('studies_preview_batch',{batch_id:b.id});assert(preview.grounding,'NEW_DATASET_GROUNDING_FAILED');save(output+'/preview-'+String(i+1).padStart(2,'0')+'.json',preview);const receipt=await call('studies_validate_batch',{batch_id:b.id});assert(receipt.decision==='pass'&&receipt.mode==='local_review','REVIEW_REPLAY_FAILED');result=await call('studies_publish_batch',{batch_id:b.id,expected_version:b.version});}
  assert(result.mode==='local_review'&&result.release_id===e.release_id,'DEVELOPMENT_RESULT_MISMATCH');
  const inventory=await call('studies_inventory',{subject_id:p.subject_id,scope:'adopted',release_id:e.release_id,limit:1});const expected=Math.min((i+1)*63,2058);assert(inventory.total===expected,'CUMULATIVE_CONTENT_LOST');registry[i]={...registry[i],release_id:result.release_id,cumulative_items:expected,mode:result.mode};save(registryPath,registry);
  console.log(JSON.stringify({loaded:i+1,cumulative_items:expected,mode:result.mode}));
 }
 const inventory=await call('studies_inventory',{subject_id:p.subject_id,scope:'adopted',limit:100});assert(inventory.total===2058,'FINAL_INVENTORY_MISMATCH');save(output+'/LOAD-RESULTS.json',{environment:'local',subject_id:p.subject_id,release_id:p.expected_final_release_id,mode:'local_review',questions:1960,theories:98,items:inventory.total,batches:registry.length,provider_api_calls:0,claude_api_validation:'pending',registry});
 }finally{await c.close();}
}
if(require.main===module){const action=process.argv[2];if(action==='plan')plan();else if(action==='load')load().catch(e=>{console.error(e.message);process.exitCode=1;});else console.error('Use plan or load');}
module.exports={root,source,output,read,save,uid,connect,assert};
