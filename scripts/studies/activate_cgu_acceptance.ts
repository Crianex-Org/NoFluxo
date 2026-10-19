/** Owner-authorized replacement activation through the existing editorial service only.
 * Syntax (from repository root): backend/node_modules/.bin/tsx scripts/studies/activate_cgu_acceptance.ts prepare 1
 * Actions: prepare <1-based batch>, publish <1-based batch>, snapshot. No provider calls.
 * prepare stages a new batch and rolls its candidate preview back; snapshot performs SELECTs only.
 * publish requires a fresh, exact independent Sol packet review; local_review is NOT semantic API validation.
 * Requires learner/admin API58430 isolated for prepare/publish; never stops or restarts it itself.
 */
import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import {randomUUID} from 'node:crypto';
import dotenv from '../../backend/node_modules/dotenv';
import {localPool,verifyTarget} from '../../backend/src/services/studies/database';
import {EditorialService} from '../../backend/src/services/studies/editorial';
import {AgentReviewValidator} from '../../backend/src/services/studies/agent-review';
import {digest,sha,parseManifest,Manifest,requireCondition} from '../../backend/src/services/studies/contracts';
import {adoptionDigest,AcceptanceAdoption,acceptanceAdoptions,acceptanceContentDigest,assertAcceptanceChainHead,assertAcceptancePreview,assertFrozenAcceptanceManifest,isReusableAcceptanceReceipt,acceptanceTableFingerprintSql,ACCEPTANCE_LEARNING_TABLES} from '../../backend/src/services/studies/acceptance-contracts';
import {ValidationPacket} from '../../backend/src/services/studies/validator';

const root=path.resolve(__dirname,'../..');
const folder=path.join(root,'supabase/study-content/cgu-acceptance-20261015');
const candidate=path.join(folder,'candidate');
const runtime='/private/tmp/nofluxo-cgu-acceptance-20261015';
const subject='0794dbc3-08d1-54f7-9c0c-3bd18a56a519';
const registryPath=path.join(folder,'review-registry.json');
type Pool=ReturnType<typeof localPool>;
const read=(file:string):any=>JSON.parse(fs.readFileSync(file,'utf8'));
function write(file:string,value:unknown):void {
  fs.mkdirSync(path.dirname(file),{recursive:true,mode:0o700});
  const temporary=file+'.'+randomUUID()+'.tmp';
  fs.writeFileSync(temporary,JSON.stringify(value,null,2)+'\n',{flag:'wx',mode:0o600});
  fs.renameSync(temporary,file);
}
function confined(base:string,name:string):string {
  requireCondition(typeof name==='string' && name.length>0 && !path.isAbsolute(name),'CONFINED_ARTIFACT_REQUIRED');
  const file=path.resolve(base,name),real=fs.realpathSync(file),relative=path.relative(fs.realpathSync(base),real);
  requireCondition(relative!=='' && relative!=='..' && !relative.startsWith('..'+path.sep)
    && !path.isAbsolute(relative) && fs.lstatSync(file).isFile() && !fs.lstatSync(file).isSymbolicLink(),'CONFINED_ARTIFACT_REQUIRED');
  return file;
}
function privateEnvironment():Record<string,string> {
  const file=path.join(root,'.env.study-development'),s=fs.lstatSync(file);
  requireCondition(s.isFile()&&!s.isSymbolicLink()&&s.nlink===1&&s.uid===process.getuid?.()&&(s.mode&0o777)===0o600,'PRIVATE_LOCAL_CONFIG_REQUIRED');
  return dotenv.parse(fs.readFileSync(file));
}
function privateRuntime():void {
  fs.mkdirSync(runtime,{recursive:true,mode:0o700});const s=fs.lstatSync(runtime);
  requireCondition(s.isDirectory()&&!s.isSymbolicLink()&&s.uid===process.getuid?.()&&(s.mode&0o777)===0o700,'PRIVATE_RUNTIME_REQUIRED');
}
function frozenSourceHash(source:any):string {
  return digest({id:source.id,revision_id:source.revision_id,key:source.key,title:source.title,url:source.url??null,
    kind:source.kind,checksum_kind:source.checksum_kind??'excerpt_utf8_sha256',checksum:source.checksum??sha(source.excerpt),excerpt:source.excerpt,
    locator:source.locator,rights_notes:source.rights_notes,reference_date:source.reference_date??null});
}
type Plan={expected_release_id:string;expected_adoption_count:number;batches:{name:string;file:string;sha256:string}[]};
function loadCandidate():{plan:Plan;manifests:Manifest[];indexSha:string} {
  const indexFile=confined(candidate,'batch-index.json'),raw=fs.readFileSync(indexFile,'utf8'),plan=JSON.parse(raw);
  const indexSha=sha(raw),authorization=read(path.join(folder,'AUTHORIZATION.json'));
  requireCondition(authorization.scope==='local_cgu_acceptance_only'&&authorization.candidate_index_sha256===indexSha,'OWNER_CANDIDATE_AUTHORIZATION_REQUIRED');
  requireCondition(plan.schema==='local-cgu-acceptance-candidate-v1'&&plan.subject_id===subject
    && plan.expected_adoption_count===4096&&Array.isArray(plan.batches)&&plan.batches.length>0,'FROZEN_INDEX_REQUIRED');
  const final=read(confined(candidate,'FINAL-APPROVAL.json'));
  requireCondition(final.model==='gpt-6.1-sol'&&final.overall==='pass'&&final.blocking_issues_remaining===0
    && final.evidence_class==='independent_agent_review_not_API_semantic_receipt'
    && final.candidate_index_sha256===indexSha&&Array.isArray(final.manifests)&&final.manifests.length===plan.batches.length,'FINAL_CANDIDATE_REVIEW_REQUIRED');
  const itemIds=new Set<string>(),revisionIds=new Set<string>(),releaseIds=new Set<string>(),names=new Set<string>(),sourceIds=new Set<string>(),sourceRevisions=new Set<string>();
  const manifests=plan.batches.map((entry:any)=>{
    requireCondition(typeof entry.name==='string'&&/^[a-z0-9][a-z0-9-]{0,120}$/.test(entry.name)&&!names.has(entry.name),'DUPLICATE_BATCH_NAME');names.add(entry.name);
    const rawManifest=fs.readFileSync(confined(candidate,entry.file),'utf8');
    requireCondition(sha(rawManifest)===entry.sha256,'FROZEN_MANIFEST_FILE_CHANGED');
    const manifest=parseManifest(JSON.parse(rawManifest));assertFrozenAcceptanceManifest(manifest,manifest);
    requireCondition(manifest.subject_id===subject&&manifest.expected_release_id===plan.expected_release_id&&!releaseIds.has(manifest.release_id),'FROZEN_MANIFEST_IDENTITY_CHANGED');releaseIds.add(manifest.release_id);
    const approvals=final.manifests.filter((a:any)=>a.file===entry.file);
    requireCondition(approvals.length===1&&approvals[0].sha256===entry.sha256&&approvals[0].manifest_hash===digest(manifest),'FINAL_MANIFEST_NOT_APPROVED');
    for(const content of manifest.contents){
      requireCondition(!itemIds.has(content.id)&&!revisionIds.has(content.revision_id),'DUPLICATE_CANDIDATE_TARGET');
      itemIds.add(content.id);revisionIds.add(content.revision_id);
    }
    for(const source of manifest.sources){
      requireCondition(!sourceIds.has(source.id)&&!sourceRevisions.has(source.revision_id),'DUPLICATE_NEW_CANDIDATE_SOURCE');
      sourceIds.add(source.id);sourceRevisions.add(source.revision_id);
    }
    return manifest;
  });
  requireCondition(!releaseIds.has(plan.expected_release_id),'CANDIDATE_RELEASE_COLLISION');
  requireCondition(manifests.every((m:Manifest)=>digest(m.nodes)===digest(manifests[0].nodes)),'CANDIDATE_NODE_SETS_DIFFER');
  return {plan,manifests,indexSha};
}
async function requireApiIsolation():Promise<void> {
  const isolated=await new Promise<boolean>((resolve,reject)=>{
    const socket=net.connect({host:'127.0.0.1',port:58430});
    socket.setTimeout(2000);socket.once('connect',()=>{socket.destroy();resolve(false);});
    socket.once('error',(e:NodeJS.ErrnoException)=>{socket.destroy();if(e.code==='ECONNREFUSED')resolve(true);else reject(new Error('API_ISOLATION_UNKNOWN'));});
    socket.once('timeout',()=>{socket.destroy();reject(new Error('API_ISOLATION_UNKNOWN'));});
  });
  requireCondition(isolated,'LOCAL_LEARNER_API_MUST_BE_ISOLATED');
}
type Snapshot={fingerprint_version:string;learner_scope:string;release_id:string;nodes:any[];adoptions:AcceptanceAdoption[];contents:any[];sources:{revision_id:string;hash:string}[];topic_hash:string;catalog_shape_hash:string;other_heads_hash:string;key_hash:string;learner_hash:string;publication_state:unknown};
async function snapshot(pool:Pool,token:string):Promise<Snapshot> {
  const c=await pool.connect();
  let phase='enrollment',phaseStarted=Date.now();
  const mark=(value:string)=>{phase=value;phaseStarted=Date.now();};
  try{
    await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');await verifyTarget(c);
    mark('subject-context');
    const context=(await c.query('SELECT s.slug,s.context,h.release_id FROM study.subjects s JOIN study.subject_heads h ON h.subject_id=s.id WHERE s.id=$1',[subject])).rows[0];
    requireCondition(context?.slug.startsWith('cgu-infra-dev-')&&context.context.local_development_dataset===true,'DEVELOPMENT_SUBJECT_REQUIRED');
    mark('key-authority');const key=(await c.query('SELECT id,subject_ids,capabilities,revoked_at,expires_at FROM study.editorial_keys WHERE secret_hash=$1',[sha(token)])).rows[0];
    requireCondition(key&&!key.revoked_at&&new Date(key.expires_at).getTime()>Date.now()&&key.subject_ids.includes(subject)
      && ['read','stage','validate','publish','load_development'].every(cap=>key.capabilities.includes(cap))&&!key.capabilities.includes('shared_write'),'REGULAR_DEVELOPMENT_KEY_REQUIRED');
    const head=context.release_id;
    mark('curriculum-nodes');const nodes=(await c.query('SELECT id,parent_id,title,position,topic_revision_id FROM study.curriculum_nodes WHERE release_id=$1 ORDER BY position,id',[head])).rows;
    mark('adoptions');const adoptions=(await c.query('SELECT item_id,revision_id,placements FROM study.resolve_adoptions($1) ORDER BY item_id',[head])).rows;
    mark('content-roster');const rows=(await c.query(`SELECT r.item_id,r.id revision_id,r.kind,r.payload,r.family_id,r.author_label,r.generation_metadata,i.origin,i.source_identity,
      b.revision_id library_revision_id,pm.mode,
      (SELECT jsonb_agg(jsonb_build_object('topic_revision_id',x.topic_revision_id,'role',x.role,'objective_keys',x.objective_keys) ORDER BY x.topic_revision_id,x.role) FROM study.content_alignments x WHERE x.content_revision_id=r.id) alignments,
      (SELECT jsonb_agg(jsonb_build_object('source_revision_id',x.source_revision_id,'locator',x.locator) ORDER BY x.source_revision_id,x.locator) FROM study.content_sources x WHERE x.content_revision_id=r.id) sources,
      study.hash_json(jsonb_build_object('payload_hash',r.payload_hash,'placements',a.placements,'alignments',
        (SELECT jsonb_agg(jsonb_build_object('topic_revision_id',x.topic_revision_id,'contract_hash',t.contract_hash,'role',x.role,'objectives',x.objective_keys) ORDER BY x.topic_revision_id,x.role)
         FROM study.content_alignments x JOIN study.topic_revisions t ON t.id=x.topic_revision_id WHERE x.content_revision_id=r.id))) evidence_hash
      FROM study.resolve_adoptions($1) a JOIN study.content_revisions r ON r.id=a.revision_id JOIN study.content_items i ON i.id=r.item_id
      JOIN study.library_bindings b ON b.item_id=r.item_id AND b.valid_to_seq IS NULL
      LEFT JOIN study.editorial_publication_modes pm ON pm.revision_id=r.id ORDER BY r.item_id`,[head])).rows;
    mark('content-digests');const contents=rows.map(x=>({item_id:x.item_id,revision_id:x.revision_id,kind:x.kind,family_id:x.family_id,origin:x.origin,
      source_identity:x.source_identity,library_revision_id:x.library_revision_id,mode:x.mode,content_hash:acceptanceContentDigest(x),
      payload_hash:digest(x.payload),alignment_hash:digest(x.alignments.map((a:any)=>digest(a)).sort()),evidence_hash:x.evidence_hash}));
    requireCondition(contents.length===adoptions.length&&contents.every(x=>x.mode==='local_review'||x.mode==='semantic'),'VALIDATED_BASELINE_REQUIRED');
    mark('topic-contracts');const topics=(await c.query(`SELECT t.id,t.contract_hash FROM study.topic_revisions t WHERE t.id IN(SELECT topic_revision_id FROM study.curriculum_nodes WHERE release_id=$1) ORDER BY t.id`,[head])).rows;
    mark('other-subject-heads');const heads=(await c.query('SELECT subject_id,release_id FROM study.subject_heads WHERE subject_id<>$1 ORDER BY subject_id',[subject])).rows;
    mark('other-subject-content');const otherContent=(await c.query(`SELECT h.subject_id,a.item_id,a.revision_id,a.placements,study.content_manifest(a.revision_id) manifest
      FROM study.subject_heads h CROSS JOIN LATERAL study.resolve_adoptions(h.release_id) a
      WHERE h.subject_id<>$1 ORDER BY h.subject_id,a.item_id`,[subject])).rows;
    mark('source-catalog');const sourceRows=(await c.query(`SELECT s.id,r.id revision_id,s.source_key key,s.title,s.url,s.kind,r.excerpt,r.checksum,r.checksum_kind,r.locator,r.rights_notes,
      to_char(r.reference_date,'YYYY-MM-DD') reference_date FROM study.sources s JOIN study.source_revisions r ON r.source_id=s.id WHERE r.status='published' ORDER BY r.id`)).rows;
    requireCondition(sourceRows.every(s=>s.checksum_kind!=='excerpt_utf8_sha256'||(typeof s.excerpt==='string'&&s.checksum===sha(s.excerpt))),'PUBLISHED_SOURCE_CHECKSUM_CHANGED');
    const sources=sourceRows.map(s=>({revision_id:s.revision_id,hash:frozenSourceHash(s)}));
    const shape=[];
    for(const table of ['taxonomy_releases','taxonomy_nodes','topic_classifications','question_families']){
      mark('catalog-fingerprint:'+table);shape.push({table,...(await c.query(acceptanceTableFingerprintSql(table))).rows[0]});
    }
    const tableCounts=[];
    for(const table of ['content_items','content_revisions','library_bindings','adoption_versions','curriculum_releases','curriculum_nodes','editorial_outbox','sources','source_revisions','content_alignments','content_sources','catalog_publications','editorial_publication_modes','validation_receipts','editorial_item_owners','release_adoption_epochs','adoption_epochs','adoptions','adoption_placements','subject_heads']){
      mark('published-count:'+table);tableCounts.push({table,n:(await c.query(`SELECT count(*)::int n FROM study.${table}`)).rows[0].n});
    }
    mark('catalog-clock');const clock=(await c.query('SELECT committed_seq FROM study.catalog_clock WHERE singleton')).rows[0].committed_seq;
    // Each batch checks ALL fields/rows belonging to this subject, across all users.
    // Full-global history audits run at baseline and final completion boundaries.
    const history=[];
    for(const table of ACCEPTANCE_LEARNING_TABLES){
      mark('subject-history:'+table);const result=(await c.query(acceptanceTableFingerprintSql(table,'subject'),[subject])).rows[0];history.push({table,...result});
    }
    mark('snapshot-digests');const result={fingerprint_version:'study-full-row-hash-v1',learner_scope:'subject',release_id:head,nodes,adoptions,contents,sources,topic_hash:digest(topics),catalog_shape_hash:digest(shape),other_heads_hash:digest({heads,otherContent}),key_hash:digest({...key,expires_at:new Date(key.expires_at).toISOString()}),learner_hash:digest(history),publication_state:{clock,tableCounts}};
    await c.query('COMMIT');return result;
  }catch(e:any){e.snapshot_phase=phase;e.snapshot_phase_ms=Date.now()-phaseStarted;await c.query('ROLLBACK');throw e;}finally{c.release();}
}
async function globalLearningAudit(pool:Pool):Promise<any>{
  const c=await pool.connect();let phase='global-history:enrollment',started=Date.now();
  try{
    await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');await verifyTarget(c);const tables=[];
    for(const table of ACCEPTANCE_LEARNING_TABLES){
      phase='global-history:'+table;started=Date.now();tables.push({table,...(await c.query(acceptanceTableFingerprintSql(table))).rows[0]});
    }
    await c.query('COMMIT');return {schema:'acceptance-global-learning-v1',scope:'global',tables,hash:digest(tables)};
  }catch(e:any){e.snapshot_phase=phase;e.snapshot_phase_ms=Date.now()-started;await c.query('ROLLBACK');throw e;}finally{c.release();}
}
async function currentReceipt(pool:Pool,batch:string):Promise<any>{
  const c=await pool.connect();
  try{
    await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');await verifyTarget(c);
    const row=(await c.query(`SELECT r.*,b.receipt_id current_receipt_id,b.version current_batch_version
      FROM study.editorial_batches b LEFT JOIN study.editorial_receipts r ON r.id=b.receipt_id WHERE b.id=$1`,[batch])).rows[0];
    await c.query('COMMIT');return row;
  }catch(error){await c.query('ROLLBACK');throw error;}finally{c.release();}
}
function nodeDigest(nodes:any[]):string{return digest(nodes.map(digest).sort());}
function assertPreserved(before:Snapshot,after:Snapshot):void {
  requireCondition(before.fingerprint_version==='study-full-row-hash-v1'&&after.fingerprint_version===before.fingerprint_version
    &&before.learner_scope==='subject'&&after.learner_scope==='subject','SNAPSHOT_FINGERPRINT_SCHEMA_CHANGED');
  requireCondition(nodeDigest(before.nodes)===nodeDigest(after.nodes)&&before.topic_hash===after.topic_hash&&before.catalog_shape_hash===after.catalog_shape_hash,'TREE_CONTRACT_CHANGED');
  requireCondition(before.other_heads_hash===after.other_heads_hash&&before.key_hash===after.key_hash&&before.learner_hash===after.learner_hash,'UNRELATED_STATE_CHANGED');
}
function assertReplacementState(before:Snapshot,after:Snapshot,manifest:Manifest):void {
  assertPreserved(before,after);assertAcceptanceChainHead(after.release_id,manifest.release_id);
  requireCondition(adoptionDigest(after.adoptions)===adoptionDigest(acceptanceAdoptions(before.adoptions,manifest)),'POST_PUBLICATION_ADOPTIONS_CHANGED');
  const targets=new Map(manifest.contents.map(x=>[x.id,x]));
  requireCondition(after.contents.length===before.contents.length,'POST_PUBLICATION_TOTAL_CHANGED');
  const sources=[...before.sources,...manifest.sources.map(s=>({revision_id:s.revision_id,hash:frozenSourceHash(s)}))];
  requireCondition(digest(sources.map(digest).sort())===digest(after.sources.map(digest).sort()),'SOURCE_CATALOG_CHANGED');
  for(const content of after.contents){
    const prior=before.contents.find(x=>x.item_id===content.item_id),target=targets.get(content.item_id);
    requireCondition(prior,'UNEXPECTED_ITEM');
    if(!target){requireCondition(digest(content)===digest(prior),'CARRIED_CONTENT_CHANGED');continue;}
    requireCondition(content.revision_id===target.revision_id&&content.library_revision_id===target.revision_id
      &&content.mode==='local_review'&&content.content_hash===acceptanceContentDigest(target),'PUBLISHED_TARGET_CHANGED');
    const payloadChanged=prior.payload_hash!==content.payload_hash;
    requireCondition(content.alignment_hash===prior.alignment_hash,'ALIGNMENTS_CHANGED');
    requireCondition((prior.evidence_hash!==content.evidence_hash)===payloadChanged,'LEARNING_EVIDENCE_IMPACT_CHANGED');
  }
}
function assertFrozenBaseline(state:Snapshot,manifest:Manifest):void {
  requireCondition(nodeDigest(state.nodes)===nodeDigest(manifest.nodes),'FROZEN_NODES_CHANGED');
  for(const content of manifest.contents){
    const old=state.contents.find(x=>x.item_id===content.id);
    requireCondition(old&&old.revision_id===content.expected_library_revision_id&&old.library_revision_id===content.expected_library_revision_id
      &&old.family_id===content.family_id&&old.kind===content.kind&&old.origin===content.origin
      &&(old.source_identity??null)===(content.source_identity??null),'FROZEN_ITEM_IDENTITY_CHANGED');
    requireCondition(!state.contents.some(x=>x.revision_id===content.revision_id),'REVISION_ALREADY_CURRENT');
    requireCondition(old.alignment_hash===digest(content.alignments.map(digest).sort()),'FROZEN_ALIGNMENTS_CHANGED');
  }
}
function assertPriorChain(state:Snapshot,baseline:Snapshot,manifests:Manifest[],index:number):void {
  assertPreserved(baseline,state);
  let expected=baseline.adoptions;
  const fingerprints=new Map(baseline.contents.map(x=>[x.item_id,x.content_hash]));
  const sources=[...baseline.sources];
  for(let i=0;i<index;i++){
    const committed=read(path.join(folder,'batch-'+String(i+1).padStart(3,'0'),'published.json'));
    requireCondition(committed.release_id===manifests[i].release_id&&committed.subject_id===subject&&committed.mode==='local_review','PRIOR_PUBLICATION_REQUIRED');
    expected=acceptanceAdoptions(expected,manifests[i]);
    for(const content of manifests[i].contents)fingerprints.set(content.id,acceptanceContentDigest(content));
    sources.push(...manifests[i].sources.map(s=>({revision_id:s.revision_id,hash:frozenSourceHash(s)})));
  }
  assertAcceptanceChainHead(state.release_id,index?manifests[index-1].release_id:baseline.release_id);
  requireCondition(adoptionDigest(state.adoptions)===adoptionDigest(expected)&&state.contents.every(x=>fingerprints.get(x.item_id)===x.content_hash),'PRIOR_CHAIN_STATE_CHANGED');
  requireCondition(digest(sources.map(digest).sort())===digest(state.sources.map(digest).sort()),'PRIOR_CHAIN_SOURCES_CHANGED');
}
async function finalGlobalBoundary(pool:Pool,baseline:any,indexSha:string,release:string):Promise<void>{
  await requireApiIsolation();
  const current=await globalLearningAudit(pool),expected=baseline.globalAudit;await requireApiIsolation();
  const pass=expected?.schema==='acceptance-global-learning-v1'&&expected.scope==='global'
    &&expected.hash===digest(expected.tables)&&current.hash===expected.hash;
  const report={schema:'acceptance-global-learning-boundary-v1',candidate_index_sha256:indexSha,release_id:release,
    result:pass?'pass':'fail',baseline_global_hash:expected?.hash,current,scope:'Every row/column of every guarded learning table across all subjects/users'};
  const file=path.join(folder,'global-audits','final-'+randomUUID()+'.json');write(file,report);
  write(path.join(folder,'final-global-learning-audit.json'),{...report,evidence_file:path.relative(folder,file)});
  requireCondition(pass,'GLOBAL_LEARNING_BOUNDARY_CHANGED_KEEP_API_ISOLATED');
}
async function main():Promise<void>{
  const [action,argument,...extra]=process.argv.slice(2);
  requireCondition(extra.length===0&&((action==='snapshot'&&argument===undefined)||((action==='prepare'||action==='publish')&&/^\d+$/.test(argument??''))),'USAGE_PREPARE_OR_PUBLISH_ONE_BASED_INDEX_OR_SNAPSHOT');
  const {plan,manifests,indexSha}=loadCandidate();
  const index=Number(argument)-1;
  if(action!=='snapshot')requireCondition(Number.isSafeInteger(index)&&index>=0&&index<manifests.length,'INVALID_BATCH_INDEX');
  const env=privateEnvironment(),pool=localPool(env.STUDY_DATABASE_URL);
  const service=()=>new EditorialService(pool,env.STUDY_CURSOR_SECRET,new AgentReviewValidator(env.STUDY_AUTHOR_ROOT,registryPath),false,true);
  try{
    if(action==='snapshot'){
      const state=await snapshot(pool,env.STUDY_EDITORIAL_KEY),file=path.join(folder,'snapshots',new Date().toISOString().replace(/[:.]/g,'-')+'.json');
      write(file,{candidate_index_sha256:indexSha,state});console.log(JSON.stringify({action:'snapshot',file,release_id:state.release_id,adoptions:state.adoptions.length}));return;
    }
    await requireApiIsolation();
    privateRuntime();
    const directory=path.join(folder,'batch-'+String(index+1).padStart(3,'0'));
    const baselineFile=path.join(folder,'baseline.json');
    const state=await snapshot(pool,env.STUDY_EDITORIAL_KEY);
    requireCondition(state.adoptions.length===plan.expected_adoption_count,'EXPECTED_ADOPTION_COUNT_CHANGED');
    if(!fs.existsSync(baselineFile)){
      requireCondition(action==='prepare'&&index===0,'FIRST_PREPARE_BASELINE_REQUIRED');
      assertAcceptanceChainHead(state.release_id,plan.expected_release_id);
      const globalAudit=await globalLearningAudit(pool);await requireApiIsolation();
      requireCondition(digest(state)===digest(await snapshot(pool,env.STUDY_EDITORIAL_KEY)),'BASELINE_CHANGED_DURING_GLOBAL_AUDIT');
      write(baselineFile,{schema:'local-cgu-acceptance-baseline-v2',candidate_index_sha256:indexSha,state,globalAudit});
    }
    const baseline=read(baselineFile);requireCondition(baseline.schema==='local-cgu-acceptance-baseline-v2'
      &&baseline.candidate_index_sha256===indexSha&&baseline.state?.release_id===plan.expected_release_id
      &&baseline.globalAudit?.schema==='acceptance-global-learning-v1'&&baseline.globalAudit.scope==='global'
      &&baseline.globalAudit.hash===digest(baseline.globalAudit.tables),'BASELINE_CANDIDATE_CHANGED');
    if(action==='prepare'){
      requireCondition(!fs.existsSync(path.join(directory,'published.json')),'BATCH_ALREADY_PUBLISHED');
      assertPriorChain(state,baseline.state,manifests,index);
      const manifest=structuredClone(manifests[index]);manifest.expected_release_id=state.release_id;
      assertFrozenAcceptanceManifest(manifests[index],manifest);assertFrozenBaseline(state,manifest);
      const batch:any=await service().stage(env.STUDY_EDITORIAL_KEY,manifest,'cgu-acceptance-20261015:'+digest(manifest));
      requireCondition(batch.status!=='published','BATCH_ALREADY_PUBLISHED');
      const packet=await service().preview(env.STUDY_EDITORIAL_KEY,batch.id),after=await snapshot(pool,env.STUDY_EDITORIAL_KEY);
      requireCondition(digest(state)===digest(after),'PREVIEW_PUBLISHED_STATE_CHANGED');
      assertAcceptancePreview(state.adoptions,manifest,packet);
      const packetFile=path.join(runtime,'batch-'+String(index+1).padStart(3,'0')+'-full-packet.json');write(packetFile,packet);
      write(path.join(directory,'manifest.json'),manifest);write(path.join(directory,'baseline.json'),state);
      write(path.join(directory,'packet-summary.json'),{...packet,carried_validation:undefined,adoptions:packet.adoptions.filter(x=>manifest.contents.some(c=>c.id===x.item_id)),full_packet_path:packetFile,full_packet_hash:digest(packet),carried_count:packet.carried_validation.length});
      write(path.join(directory,'delta-proof.json'),{schema:'local-cgu-acceptance-delta-v1',candidate_index_sha256:indexSha,index:index+1,batch_id:batch.id,batch_version:batch.version,
        manifest_hash:digest(manifest),packet_hash:digest(packet),current_head:state.release_id,packet_file:packetFile,before_hash:digest(state),after_hash:digest(after),
        target_content_hashes:packet.content.map(x=>({revision_id:x.revision_id,hash:digest(x)})),preview_rolled_back:true,expected_adoption_count:plan.expected_adoption_count});
      console.log(JSON.stringify({prepared:index+1,batch_id:batch.id,targets:manifest.contents.length,packet_file:packetFile}));return;
    }
    const proof=read(path.join(directory,'delta-proof.json')),manifest=parseManifest(read(path.join(directory,'manifest.json')));
    assertFrozenAcceptanceManifest(manifests[index],manifest);
    requireCondition(proof.candidate_index_sha256===indexSha&&proof.index===index+1&&proof.manifest_hash===digest(manifest),'PREPARED_CANDIDATE_CHANGED');
    const recovered:any=await service().recover(env.STUDY_EDITORIAL_KEY,proof.batch_id);
    requireCondition(recovered.manifest_hash===proof.manifest_hash&&recovered.version===proof.batch_version,'PREPARED_BATCH_CHANGED');
    if(recovered.status==='published'){
      assertReplacementState(read(path.join(directory,'baseline.json')),state,manifest);
      requireCondition(recovered.result?.release_id===manifest.release_id&&recovered.result.mode==='local_review','RECOVERY_RESULT_CHANGED');
      write(path.join(directory,'published.json'),recovered.result);write(path.join(directory,'post-publication.json'),state);
      if(index===manifests.length-1)await finalGlobalBoundary(pool,baseline,indexSha,manifest.release_id);
      console.log(JSON.stringify({recovered:index+1,release_id:manifest.release_id}));return;
    }
    assertPriorChain(state,baseline.state,manifests,index);assertAcceptanceChainHead(state.release_id,proof.current_head);
    requireCondition(digest(state)===proof.before_hash,'REVIEWED_BASELINE_CHANGED');
    requireCondition(proof.packet_file===path.join(runtime,'batch-'+String(index+1).padStart(3,'0')+'-full-packet.json'),'PRIVATE_PACKET_CHANGED');
    const packet:ValidationPacket=read(proof.packet_file);
    requireCondition(digest(packet)===proof.packet_hash,'PRIVATE_PACKET_CHANGED');
    assertAcceptancePreview(state.adoptions,manifest,packet);
    const reportFile=confined(directory,'review.json'),reportRaw=fs.readFileSync(reportFile,'utf8'),report=JSON.parse(reportRaw);
    const entry=read(confined(directory,'approval-entry.json'));
    requireCondition(report.model==='gpt-6.1-sol'&&report.packet_hash===proof.packet_hash&&report.blocking_issues_remaining===0
      &&entry.manifest_hash===proof.manifest_hash&&entry.packet_hash===proof.packet_hash&&entry.review_sha256===sha(reportRaw)
      &&entry.subject_id===subject&&entry.expected_release_id===state.release_id&&entry.release_id===manifest.release_id,'FRESH_INDEPENDENT_PACKET_REVIEW_REQUIRED');
    const registry=fs.existsSync(registryPath)?read(registryPath):{model:'gpt-6.1-sol',overall:'pass',evidence_class:'independent_agent_review_not_API_semantic_receipt',manifests:[]};
    requireCondition(registry.model==='gpt-6.1-sol'&&registry.overall==='pass'&&registry.evidence_class==='independent_agent_review_not_API_semantic_receipt'&&Array.isArray(registry.manifests),'INVALID_REVIEW_REGISTRY');
    entry.file=path.relative(folder,path.join(directory,'manifest.json'));entry.review_file=path.relative(folder,reportFile);
    registry.manifests=[...registry.manifests.filter((x:any)=>x.manifest_hash!==entry.manifest_hash),entry];write(registryPath,registry);
    // Preflight exact artifact replay before creating a validation job; this never creates approval.
    await new AgentReviewValidator(env.STUDY_AUTHOR_ROOT,registryPath).validate(packet);
    requireCondition(!recovered.validation_jobs.some((j:any)=>j.status==='unknown'||j.status==='inflight'),'UNRESOLVED_VALIDATION_JOB');
    const receipt=await currentReceipt(pool,proof.batch_id);
    requireCondition(receipt&&receipt.current_batch_version===proof.batch_version&&receipt.current_receipt_id===recovered.receipt_id,'PREPARED_RECEIPT_CHANGED');
    const reusable=recovered.status==='validated'&&isReusableAcceptanceReceipt(receipt,{receipt_id:recovered.receipt_id,batch_id:proof.batch_id,batch_version:proof.batch_version,packet_hash:proof.packet_hash});
    // A validated batch can have an expired24h receipt. Refresh only after the exact
    // fresh offline review preflight above and with no unknown/inflight job; never
    // alter a receipt or weaken publish's independent expiry/hash/provider checks.
    if(!reusable){
      const validation:any=await service().validate(env.STUDY_EDITORIAL_KEY,proof.batch_id);
      requireCondition(validation.decision==='pass'&&validation.mode==='local_review'&&validation.provider==='offline-agent-artifact'&&validation.model==='gpt-6.1-sol','LOCAL_REVIEW_VALIDATION_REQUIRED');
      write(path.join(directory,'validation.json'),validation);
    }
    await requireApiIsolation();
    let result:any;
    try{result=await service().publish(env.STUDY_EDITORIAL_KEY,proof.batch_id,proof.batch_version);}
    catch(error){const outcome:any=await service().recover(env.STUDY_EDITORIAL_KEY,proof.batch_id);if(outcome.status!=='published')throw error;result=outcome.result;}
    const after=await snapshot(pool,env.STUDY_EDITORIAL_KEY);assertReplacementState(state,after,manifest);
    requireCondition(result.subject_id===subject&&result.release_id===manifest.release_id&&result.mode==='local_review'
      &&digest([...result.revision_ids].sort())===digest(manifest.contents.map(x=>x.revision_id).sort()),'PUBLICATION_RESULT_CHANGED');
    write(path.join(directory,'published.json'),result);write(path.join(directory,'post-publication.json'),after);
    if(index===manifests.length-1)await finalGlobalBoundary(pool,baseline,indexSha,manifest.release_id);
    console.log(JSON.stringify({published:index+1,release_id:result.release_id,adoptions:after.adoptions.length,mode:result.mode}));
  }finally{await pool.end();}
}
void main().catch((error:any)=>{console.error(JSON.stringify({result:'failed',code:error.code??'ACCEPTANCE_ACTIVATION_FAILED',phase:error.snapshot_phase,phase_elapsed_ms:error.snapshot_phase_ms,note:'No automatic publication retry. Preserve isolated local API and inspect/recover the exact batch.'}));process.exitCode=1;});
