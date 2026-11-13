/** Owner-authorized LOCAL CGU activation, with independent Sol approval before each publish.
 * No provider calls, hosted target, bypass receipt or modification of authored material.
 */
import fs from 'node:fs';
import path from 'node:path';
import {randomBytes} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import dotenv from '../../backend/node_modules/dotenv';
import {localPool,transaction} from '../../backend/src/services/studies/database';
import {EditorialService} from '../../backend/src/services/studies/editorial';
import {AgentReviewValidator} from '../../backend/src/services/studies/agent-review';
import {digest,sha,parseManifest,Manifest,requireCondition} from '../../backend/src/services/studies/contracts';
const root=path.resolve(__dirname,'../..'),subject='0794dbc3-08d1-54f7-9c0c-3bd18a56a519';
const folder=path.join(root,'supabase/study-content/cgu-activation-20261014');
const full=path.join(root,'supabase/study-content/cgu-full-objective-20261013');
const completion=path.join(root,'supabase/study-content/cgu-infra-completion-20261013');
const runtime='/private/tmp/nofluxo-cgu-activation-20261014';
const env=dotenv.parse(fs.readFileSync(path.join(root,'.env.study-development')));
const pool=localPool(env.STUDY_DATABASE_URL),privateKeyFile=path.join(root,'.env.study-activation');
const registry=path.join(folder,'review-registry.json');
const read=(p:string)=>JSON.parse(fs.readFileSync(p,'utf8'));
const write=(p:string,v:unknown)=>{fs.mkdirSync(path.dirname(p),{recursive:true});fs.writeFileSync(p,JSON.stringify(v,null,2)+'\n');};
const temporaryCaps=['read','stage','validate','publish','load_development','shared_write'];
const keyData=()=>{const st=fs.lstatSync(privateKeyFile);requireCondition(st.isFile()&&!st.isSymbolicLink()&&st.nlink===1&&st.uid===process.getuid?.()&&(st.mode&0o777)===0o600,'PRIVATE_KEY_FILE_REQUIRED');const k=dotenv.parse(fs.readFileSync(privateKeyFile));requireCondition(Object.keys(k).length===2&&k.STUDY_ACTIVATION_KEY?.startsWith('study_activation_')&&k.STUDY_ACTIVATION_KEY_ID,'INVALID_PRIVATE_KEY_FILE');return k;};
async function verifyTemporaryKey(active=true){const k=keyData();return transaction(pool,async c=>{const row=(await c.query('SELECT id,subject_ids,capabilities,expires_at,revoked_at,created_at FROM study.editorial_keys WHERE id=$1 AND secret_hash=$2',[k.STUDY_ACTIVATION_KEY_ID,sha(k.STUDY_ACTIVATION_KEY)])).rows[0];requireCondition(row&&digest(row.subject_ids)===digest([subject])&&digest([...row.capabilities].sort())===digest([...temporaryCaps].sort())&&new Date(row.expires_at).getTime()-new Date(row.created_at).getTime()<=3601000,'TEMPORARY_KEY_SCOPE_MISMATCH');if(active)requireCondition(!row.revoked_at&&new Date(row.expires_at).getTime()>Date.now(),'TEMPORARY_KEY_INACTIVE');return row;});}

const service=()=>new EditorialService(pool,env.STUDY_CURSOR_SECRET,new AgentReviewValidator(env.STUDY_AUTHOR_ROOT,registry),false,true);
const token=(code:string)=>code==='01'?keyData().STUDY_ACTIVATION_KEY:env.STUDY_EDITORIAL_KEY;
const tables=['taxonomy_releases','taxonomy_nodes','topics','topic_revisions','content_items','content_revisions','library_bindings','adoption_versions','curriculum_releases','curriculum_nodes','editorial_outbox','sources','source_revisions','topic_classifications','question_families','content_alignments','content_sources','catalog_publications','editorial_publication_modes','validation_receipts','editorial_item_owners','release_adoption_epochs','adoption_epochs','adoptions','adoption_placements','editorial_receipts','validation_jobs','validation_budget','subject_heads'];
async function snapshot(){return transaction(pool,async c=>{
 const s=(await c.query("SELECT s.id,s.slug,s.context,h.release_id FROM study.subjects s JOIN study.subject_heads h ON h.subject_id=s.id WHERE s.id=$1",[subject])).rows[0];
 requireCondition(s?.slug.startsWith('cgu-infra-dev-')&&s.context.local_development_dataset===true,'DEVELOPMENT_SUBJECT_REQUIRED');
 const nodes=(await c.query('SELECT id,parent_id,title,position,topic_revision_id FROM study.curriculum_nodes WHERE release_id=$1 ORDER BY position,id',[s.release_id])).rows;
 const adoptions=(await c.query('SELECT item_id,revision_id,placements FROM study.resolve_adoptions($1) ORDER BY item_id',[s.release_id])).rows;
 const counts:any={};for(const t of tables)counts[t]=(await c.query('SELECT count(*)::int n FROM study.'+t)).rows[0].n;
 const taxonomy=(await c.query("SELECT id,revision_no FROM study.taxonomy_releases WHERE status='published' ORDER BY revision_no DESC LIMIT 1")).rows[0];
 const taxonomy_nodes=(await c.query('SELECT id,parent_id,slug,title,position FROM study.taxonomy_nodes WHERE release_id=$1 ORDER BY position,id',[taxonomy.id])).rows;
 const clock=(await c.query('SELECT committed_seq FROM study.catalog_clock WHERE singleton')).rows[0].committed_seq;
 const capabilities=(await c.query('SELECT capabilities FROM study.editorial_keys WHERE secret_hash=$1',[sha(env.STUDY_EDITORIAL_KEY)])).rows[0].capabilities;
 requireCondition(!capabilities.includes('shared_write'),'DEVELOPMENT_KEY_MUST_REMAIN_UNCHANGED');
 return {subject_id:subject,release_id:s.release_id,nodes,adoptions,adoptions_hash:digest(adoptions),taxonomy,taxonomy_nodes,counts,clock,development_key_capabilities:capabilities};
});}
async function ensureTaxonomyKey(){
 execFileSync('/usr/bin/git',['-c','core.fsmonitor=false','check-ignore','-q','.env.study-activation'],{cwd:root});
 if(fs.existsSync(privateKeyFile)){await verifyTemporaryKey();return;}
 const secret='study_activation_'+randomBytes(32).toString('base64url');
 const row=await transaction(pool,async c=>(await c.query("INSERT INTO study.editorial_keys(secret_hash,label,subject_ids,capabilities,expires_at) VALUES($1,'Owner approved local CGU taxonomy activation20261014',ARRAY[$2::uuid],ARRAY['read','stage','validate','publish','load_development','shared_write'],now()+interval '1 hour') RETURNING id,subject_ids,capabilities,expires_at",[sha(secret),subject])).rows[0]);
 fs.writeFileSync(privateKeyFile,'STUDY_ACTIVATION_KEY='+secret+'\nSTUDY_ACTIVATION_KEY_ID='+row.id+'\n',{mode:0o600,flag:'wx'});fs.chmodSync(privateKeyFile,0o600);await verifyTemporaryKey();
 write(path.join(folder,'taxonomy-key-created.json'),row);
}
async function revokeTaxonomyKey(){
 if(!fs.existsSync(privateKeyFile))return;
 await verifyTemporaryKey(false);const k=keyData();const row=await transaction(pool,async c=>(await c.query('UPDATE study.editorial_keys SET revoked_at=coalesce(revoked_at,clock_timestamp()) WHERE id=$1 AND secret_hash=$2 RETURNING id,subject_ids,capabilities,expires_at,revoked_at',[k.STUDY_ACTIVATION_KEY_ID,sha(k.STUDY_ACTIVATION_KEY)])).rows[0]);
 requireCondition(row?.revoked_at,'ACTIVATION_KEY_REVOCATION_REQUIRED');
 let denied=false;try{await service().subjects(k.STUDY_ACTIVATION_KEY);}catch(e:any){denied=e.code==='FORBIDDEN';}requireCondition(denied,'REVOKED_KEY_STILL_USABLE');
 write(path.join(folder,'taxonomy-key-revoked.json'),{...row,authenticated_read_rejected:true});
}
async function prepare(code:string){
 const dest=path.join(folder,'batch-'+code);requireCondition(!fs.existsSync(path.join(dest,'published.json')),'BATCH_ALREADY_PUBLISHED');
 if(code==='01')await ensureTaxonomyKey();
 const before=await snapshot();const index=Number(code);
 if(index===0)requireCondition(before.release_id==='2fba176e-19e2-5b3e-ab60-e213b88f2a60','INITIAL_HEAD_CHANGED');
 else requireCondition(read(path.join(folder,'batch-'+String(index-1).padStart(2,'0'),'published.json')).release_id===before.release_id,'SEQUENTIAL_HEAD_REQUIRED');
 const prior=code==='00'?completion:full;
 const name=code==='00'?'manifest.json':'manifests/candidate-'+code+'.json';
 const original=parseManifest(read(path.join(prior,name)));
 const m:Manifest=structuredClone(original);m.expected_release_id=before.release_id;
 const own=new Set(m.topics.map(t=>t.revision_id));const oldNodes=new Map(before.nodes.map(n=>[n.id,n]));
 m.nodes=m.nodes.map(n=>{const old=oldNodes.get(n.id);if(!old)return n;requireCondition(digest({...n,topic_revision_id:null})===digest({...old,topic_revision_id:null}),'CARRIED_NODE_SHAPE_CHANGED');if(own.has(n.topic_revision_id!)){requireCondition(old.topic_revision_id===null,'NEW_TOPIC_NODE_ALREADY_BOUND');return n;}return {...old};});
 requireCondition(before.nodes.every(n=>m.nodes.some(x=>x.id===n.id)),'CARRIED_NODE_REMOVED');
 if(code!=='00'&&code!=='01'){requireCondition(m.taxonomy_extension?.release_id===before.taxonomy.id,'PUBLISHED_TAXONOMY_REQUIRED');delete m.taxonomy_extension;}
 if(code==='01')requireCondition(m.taxonomy_extension?.expected_release_id===before.taxonomy.id,'TAXONOMY_HEAD_CHANGED');
 requireCondition(digest(m.contents)===digest(original.contents)&&digest(m.sources)===digest(original.sources)&&digest(m.topics)===digest(original.topics),'AUTHORED_MATERIAL_CHANGED');
 const e=service(),batch:any=await e.stage(token(code),m,'cgu-authorized-activation-20261014-'+code);
 const packet:any=await e.preview(token(code),batch.id),after=await snapshot();
 requireCondition(digest(before)===digest(after),'PREVIEW_SIDE_EFFECT');
 const targets=new Set(packet.changed_revision_ids),carried=packet.adoptions.filter((a:any)=>!targets.has(a.revision_id));
 requireCondition(carried.length===before.adoptions.length&&digest(carried)===before.adoptions_hash,'CARRIED_ADOPTIONS_CHANGED');
 requireCondition(packet.changed_revision_ids.length===m.contents.length&&packet.validation_revision_ids.length===m.contents.length,'UNEXPECTED_REVALIDATION_TARGET');
 const packetPath=path.join(runtime,'batch-'+code+'-full-packet.json');write(packetPath,packet);
 write(path.join(dest,'manifest.json'),m);write(path.join(dest,'baseline.json'),before);
 write(path.join(dest,'packet-summary.json'),{...packet,content:packet.content.filter((c:any)=>targets.has(c.revision_id)),carried_validation:undefined,adoptions:packet.adoptions.filter((a:any)=>targets.has(a.revision_id)),full_packet_path:packetPath,full_packet_hash:digest(packet),carried_adoption_count:carried.length,carried_adoptions_hash:digest(carried)});
 write(path.join(dest,'delta-proof.json'),{local_only:true,current_head:before.release_id,batch_id:batch.id,batch_version:batch.version,manifest_hash:digest(m),packet_hash:digest(packet),original_manifest_path:path.join(prior,name),original_manifest_hash:digest(original),prior_approval_path:path.join(prior,'final-approval.json'),prior_approval_sha256:sha(fs.readFileSync(path.join(prior,'final-approval.json'),'utf8')),original_material_unchanged:true,original_contents_hash:digest(original.contents),original_sources_hash:digest(original.sources),original_topics_hash:digest(original.topics),preview_snapshot_before_hash:digest(before),preview_snapshot_after_hash:digest(after),preview_rolled_back:true,carried_adoptions_preserved:true,target_content_hashes:packet.content.filter((c:any)=>targets.has(c.revision_id)).map((c:any)=>({revision_id:c.revision_id,hash:digest(c)})),questions:m.contents.filter(c=>c.kind==='question').length,theories:m.contents.filter(c=>c.kind==='theory').length});
 console.log(JSON.stringify({prepared:code,batch_id:batch.id,targets:m.contents.length,carried:carried.length,new_topics:m.topics.length,full_packet_path:packetPath}));
}
async function publish(code:string){
 try{
 if(code==='01')await verifyTemporaryKey();
 const dest=path.join(folder,'batch-'+code),proof=read(path.join(dest,'delta-proof.json'));
 const report=path.join(dest,'review.json'),entry=read(path.join(dest,'approval-entry.json'));
 requireCondition(entry.manifest_hash===proof.manifest_hash&&entry.packet_hash===proof.packet_hash&&entry.review_sha256===sha(fs.readFileSync(report,'utf8')),'INDEPENDENT_REVIEW_REQUIRED');
 const before=await snapshot();requireCondition(before.release_id===proof.current_head,'REVIEWED_HEAD_CHANGED');
 const old=read(registry);entry.file=path.relative(folder,path.join(dest,'manifest.json'));entry.review_file=path.relative(folder,report);
 old.manifests=[...old.manifests.filter((x:any)=>x.manifest_hash!==entry.manifest_hash),entry];write(registry,old);

  const e=service(),validation:any=await e.validate(token(code),proof.batch_id);requireCondition(validation.decision==='pass','VALIDATION_FAILED');write(path.join(dest,'validation.json'),validation);
  const result:any=await e.publish(token(code),proof.batch_id,proof.batch_version);try{if(code==='01')await revokeTaxonomyKey();}finally{write(path.join(dest,'published.json'),result);}
  const after=await snapshot();requireCondition(after.release_id===result.release_id&&after.adoptions.length===before.adoptions.length+proof.questions+proof.theories,'PUBLICATION_COUNT_MISMATCH');
  write(path.join(dest,'post-publication.json'),after);console.log(JSON.stringify({published:code,adoptions:after.adoptions.length,release_id:result.release_id,mode:result.mode}));
 }finally{if(code==='01')await revokeTaxonomyKey();}
}
async function main(){const [action,code]=process.argv.slice(2);fs.mkdirSync(folder,{recursive:true});requireCondition(read(path.join(folder,'AUTHORIZATION.json')).scope==='local_cgu_activation_only','OWNER_AUTHORIZATION_REQUIRED');if(action==='prepare'||action==='publish'){requireCondition(typeof code==='string'&&/^(0[0-9]|1[0-9]|2[0-4])$/.test(code),'INVALID_BATCH_CODE');if(action==='prepare')await prepare(code);else await publish(code);}else if(action==='snapshot')write(path.join(folder,'final-state.json'),await snapshot());else if(action==='cleanup')await revokeTaxonomyKey();else requireCondition(false,'INVALID_ACTION');}
void main().catch(async(e:any)=>{if(process.argv[2]==='prepare'&&process.argv[3]==='01')await revokeTaxonomyKey().catch(()=>{});console.error(JSON.stringify({code:e.code??'ACTIVATION_FAILED',message:e.message,constraint:e.constraint}));process.exitCode=1;}).finally(()=>pool.end());
