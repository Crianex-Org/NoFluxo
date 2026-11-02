/** Explicitly scoped CGU preview importer. Never manufactures review evidence.
 * Draft staging and small publication batches keep catalog locks short. The
 * course remains invisible until the final atomic mode/seal transaction.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import dotenv from '../../backend/node_modules/dotenv';
import {Pool} from '../../backend/node_modules/pg';
import {CGU_PREVIEW_SUBJECT,PREVIEW_NOTICE} from './export_cgu_preview';

const {scopeCguTaxonomy}=require('./cgu_preview_taxonomy.cjs');

const RELEASE='98c43134-66fc-5b0c-bcaf-d913dfea0201';
const SNAPSHOT='55355b05600835b0615d78b04788802780611325899fe30f5362adf92aa5ea86';
type Row=Record<string,any>;
const arg=(name:string,optional=false)=>{const i=process.argv.indexOf(name);if(i<0){if(optional)return undefined;throw Error('ARGUMENT_REQUIRED:'+name);}return process.argv[i+1];};
const assert=(value:unknown,message:string)=>{if(!value)throw Error(message);};

export async function importPreview(pool:Pool,document:Row,expectedSeal?:string){
 const s=scopeCguTaxonomy(document.snapshot);const release=RELEASE;const timings:Row[]=[];
 assert(document.format==='nofluxo-maintainer-preview-v1'&&document.validation_status==='pending'&&s.subject.id===CGU_PREVIEW_SUBJECT&&s.release.id===release,'SOURCE_TARGET_MISMATCH');
 assert(document.counts.questions===3900&&document.counts.theories===196&&s.revisions.length===4096&&s.adoptions.length===4096,'SOURCE_COUNTS_MISMATCH');
 const c=await pool.connect();
 const tx=async<T>(name:string,action:()=>Promise<T>)=>{
  const at=Date.now();await c.query('BEGIN');
  try{await c.query("SET LOCAL lock_timeout='3s'; SET LOCAL statement_timeout='120s'");
   const value=await action();await c.query('COMMIT');timings.push({phase:name,ms:Date.now()-at});return value;
  }catch(e){await c.query('ROLLBACK');throw e;}
 };
 // Only this internal fixed schema/table/column allowlist produces SQL identifiers.
 const put=async(table:string,columns:string[],keys:string[],rows:Row[])=>{
  if(!rows.length)return;
  assert(/^[a-z_][a-z0-9_]*$/.test(table)&&columns.every(x=>/^[a-z_][a-z0-9_]*$/.test(x)),'INVALID_IDENTIFIER');
  const docs=rows.map(r=>Object.fromEntries(columns.map(k=>[k,r[k]??null])));
  const body=JSON.stringify(docs),names=columns.map(x=>'"'+x+'"').join(',');
  const join=keys.map(k=>`t."${k}"=x."${k}"`).join(' AND ');
  const mismatch=columns.map(k=>`to_jsonb(t."${k}") IS DISTINCT FROM to_jsonb(x."${k}")`).join(' OR ');
  // Existing immutable dependencies may be shared with Cálculo, but must match
  // every imported field exactly. Never UPDATE a conflicting row.
  const before=await c.query(`SELECT count(*)::int n FROM jsonb_populate_recordset(NULL::study.${table},$1::jsonb) x JOIN study.${table} t ON ${join} WHERE ${mismatch}`,[body]);
  assert(before.rows[0].n===0,'EXISTING_ROW_DIFFERS:'+table);
  await c.query(`INSERT INTO study.${table}(${names}) SELECT ${columns.map(k=>`x."${k}"`).join(',')} FROM jsonb_populate_recordset(NULL::study.${table},$1::jsonb) x WHERE NOT EXISTS(SELECT 1 FROM study.${table} t WHERE ${join}) ON CONFLICT DO NOTHING`,[body]);
  const after=await c.query(`SELECT count(*)::int n FROM jsonb_populate_recordset(NULL::study.${table},$1::jsonb) x LEFT JOIN study.${table} t ON ${join} WHERE t."${keys[0]}" IS NULL OR ${mismatch}`,[body]);
  assert(after.rows[0].n===0,'INSERT_OR_COLLISION_FAILED:'+table);
 };
 const batches=async(name:string,rows:Row[],action:(batch:Row[])=>Promise<void>)=>{
  for(let i=0;i<rows.length;i+=32)await tx(name,()=>action(rows.slice(i,i+32)));
  console.log(JSON.stringify({phase:name,items:rows.length}));
 };
 try{
  const existing=(await c.query('SELECT snapshot_sha256,release_hash,enabled FROM study.maintainer_previews WHERE release_id=$1',[release])).rows[0];
  if(existing?.release_hash){
   assert(existing.snapshot_sha256===SNAPSHOT&&(!expectedSeal||existing.release_hash===expectedSeal),'EXISTING_PREVIEW_DIFFERS');
   const fresh=(await c.query('SELECT study.university_release_hash($1) h',[release])).rows[0].h;
   assert(fresh===existing.release_hash,'EXISTING_PREVIEW_SEAL_CHANGED');
   return {status:'already_imported',enabled:existing.enabled,release_hash:fresh,snapshot_sha256:SNAPSHOT};
  }
  const title='CGU · Infraestrutura de TI — Prévia';
  const context={...s.subject.context,local_development_dataset:false,display_title:title,
   publication_status:'maintainer_preview',validation_status:'pending',preview_notice:PREVIEW_NOTICE,source_snapshot_sha256:SNAPSHOT};
  await tx('stage_dependencies',async()=>{
   await put('sources',['id','source_key','title','url','kind'],['id'],s.sources);
   await put('source_revisions',['id','source_id','revision_no','checksum','checksum_kind','locator','reference_date','excerpt','rights_notes'],['id'],s.source_revisions);
   await put('topics',['id','slug','aliases'],['id'],s.topics);
   await put('topic_revisions',['id','topic_id','revision_no','title','language','scope','objectives','exclusions','depth','normative_context'],['id'],s.topic_revisions);
   await put('taxonomy_releases',['id','revision_no','title'],['id'],s.taxonomy_releases);
   await put('taxonomy_nodes',['release_id','id','parent_id','slug','title','position'],['release_id','id'],s.taxonomy_nodes);
   await put('question_families',['id','label','rationale'],['id'],s.families);
   await put('subjects',['id','slug','title','kind','context'],['id'],[{id:CGU_PREVIEW_SUBJECT,slug:'cgu-infra-ti-preview',title,kind:'concurso',context}]);
   await put('curriculum_releases',['id','subject_id','revision_no','title','source_revision_id'],['id'],[{...s.release,subject_id:CGU_PREVIEW_SUBJECT,title}]);
   await put('curriculum_nodes',['release_id','id','parent_id','title','position','topic_revision_id'],['release_id','id'],s.nodes.map((x:Row)=>({...x,release_id:release})));
   await put('curriculum_prerequisites',['release_id','node_id','required_node_id','rationale'],['release_id','node_id','required_node_id'],s.prerequisites.map((x:Row)=>({...x,release_id:release})));
   await put('maintainer_previews',['release_id','subject_id','snapshot_sha256','approval_text','disclosure','approved_revision_ids'],['release_id'],[{
    release_id:release,subject_id:CGU_PREVIEW_SUBJECT,snapshot_sha256:SNAPSHOT,approval_text:document.approval,
    disclosure:PREVIEW_NOTICE,approved_revision_ids:s.revisions.map((r:Row)=>r.id).sort(),
   }]);
  });
  await batches('stage_content',s.revisions,async batch=>{
   await put('content_items',['id','kind','origin','source_identity'],['id'],batch.map(r=>({id:r.item_id,kind:r.kind,origin:r.origin,source_identity:r.source_identity})));
   await put('content_revisions',['id','item_id','kind','revision_no','payload','family_id','author_label','generation_metadata'],['id'],batch);
   await put('content_alignments',['content_revision_id','topic_revision_id','role','objective_keys'],['content_revision_id','topic_revision_id','role'],batch.flatMap(r=>r.alignments.map((a:Row)=>({...a,content_revision_id:r.id}))));
   await put('content_sources',['content_revision_id','source_revision_id','locator'],['content_revision_id','source_revision_id','locator'],batch.flatMap(r=>r.sources.map((a:Row)=>({...a,content_revision_id:r.id}))));
  });
  await tx('verify_source_hashes',async()=>{
   const count=(await c.query(`SELECT count(*)::int n FROM jsonb_to_recordset($1::jsonb) x(id uuid,payload_hash text)
    JOIN study.content_revisions r ON r.id=x.id WHERE r.payload_hash<>x.payload_hash`,[JSON.stringify(s.revisions.map((r:Row)=>({id:r.id,payload_hash:r.payload_hash})))])).rows[0].n;
   assert(count===0,'PAYLOAD_HASH_CHANGED');
   const contracts=(await c.query(`SELECT count(*)::int n FROM jsonb_to_recordset($1::jsonb) x(id uuid,contract_hash text)
    JOIN study.topic_revisions r ON r.id=x.id WHERE r.contract_hash<>x.contract_hash`,[JSON.stringify(s.topic_revisions.map((r:Row)=>({id:r.id,contract_hash:r.contract_hash})))])).rows[0].n;
   assert(contracts===0,'TOPIC_CONTRACT_CHANGED');
  });
  for(const [name,rows,fn] of [['publish_sources',s.source_revisions,'publish_source_revision'],['publish_topics',s.topic_revisions,'publish_topic_revision'],['publish_taxonomy',s.taxonomy_releases,'publish_taxonomy_release']] as [string,Row[],string][]){
   await batches(name,rows,async batch=>{await c.query(`SELECT study.${fn}(x) FROM unnest($1::uuid[]) x`,[batch.map(r=>r.id)]);});
  }
  await batches('classify_topics',s.classifications,async batch=>{
   for(const r of batch)await c.query('SELECT study.classify_topic($1,$2,$3,$4)',[r.taxonomy_release_id,r.category_id,r.topic_revision_id,r.rationale]);
  });
  await tx('publish_curriculum',async()=>{
   await c.query('SELECT study.publish_curriculum_release($1)',[release]);
   await c.query(`INSERT INTO study.subject_heads(subject_id,release_id) VALUES($1,$2) ON CONFLICT(subject_id) DO NOTHING`,[CGU_PREVIEW_SUBJECT,release]);
   const h=(await c.query('SELECT release_id FROM study.subject_heads WHERE subject_id=$1',[CGU_PREVIEW_SUBJECT])).rows[0];assert(h.release_id===release,'SUBJECT_HEAD_CHANGED');
   await c.query('SELECT study.seed_adoption_epoch($1)',[release]);
  });
  await batches('structural_checks',s.revisions,async batch=>{
   await c.query('SELECT study.record_maintainer_preview_validation(x,$2) FROM unnest($1::uuid[]) x',[batch.map(r=>r.id),release]);
  });
  await batches('publish_content',s.revisions,async batch=>{
   for(const r of batch){
    const current=(await c.query(`SELECT r.status,b.revision_id head FROM study.content_revisions r LEFT JOIN study.library_bindings b ON b.item_id=r.item_id AND b.valid_to_seq IS NULL WHERE r.id=$1`,[r.id])).rows[0];
    if(current.status==='published'){assert(current.head===r.id,'LIBRARY_HEAD_CHANGED');continue;}
    const receipt=(await c.query('SELECT id FROM study.validation_receipts WHERE content_revision_id=$1 AND preview_release_id=$2',[r.id,release])).rows[0];
    await c.query('SELECT study.publish_content_revision($1,$2,NULL,$3)',[r.id,receipt.id,'maintainer-preview:'+SNAPSHOT+':'+r.id]);
   }
  });
  await batches('adopt_content',s.adoptions,async batch=>{
   for(const a of batch){
    const old=(await c.query('SELECT revision_id FROM study.resolve_adoptions($1) WHERE item_id=$2',[release,a.item_id])).rows[0];
    if(old){assert(old.revision_id===a.revision_id,'ADOPTION_HEAD_CHANGED');continue;}
    await c.query('SELECT study.adopt_content($1,$2,$3::jsonb,$4,NULL)',[release,a.revision_id,JSON.stringify(a.placements),a.rationale]);
   }
  });
  const seal=await tx('seal_preview',async()=>{
   await c.query(`INSERT INTO study.editorial_publication_modes(revision_id,mode,validation_receipt_id,preview_release_id)
    SELECT content_revision_id,'maintainer_preview',id,preview_release_id FROM study.validation_receipts WHERE preview_release_id=$1
    ON CONFLICT(revision_id) DO NOTHING`,[release]);
   const h=(await c.query('SELECT study.seal_maintainer_preview($1) h',[release])).rows[0].h;
   assert(!expectedSeal||h===expectedSeal,'REHEARSAL_SEAL_DIFFERS');return h;
  });
  return {status:'imported',subject_id:CGU_PREVIEW_SUBJECT,release_id:release,snapshot_sha256:SNAPSHOT,release_hash:seal,
   validation_status:'pending',questions:3900,theories:196,timings,max_transaction_ms:Math.max(...timings.map(t=>t.ms))};
 }finally{c.release();}
}

async function main(){
 const source=path.resolve(arg('--source')!);const bytes=fs.readFileSync(source);
 assert(crypto.createHash('sha256').update(bytes).digest('hex')===SNAPSHOT,'SNAPSHOT_HASH_MISMATCH');
 const document=JSON.parse(bytes.toString('utf8'));
 const env=dotenv.parse(fs.readFileSync(arg('--env-file')!));const production=process.argv.includes('--production');
 const url=new URL(env[production?'PROD_DIRECT_URL':'STUDY_DATABASE_URL']);
 const expectedSeal=arg('--expected-seal',true);
 if(production){
  assert(process.argv.includes('--confirm-cgu-preview')&&!!expectedSeal,'EXPLICIT_PRODUCTION_CONFIRMATION_AND_REHEARSAL_REQUIRED');
  assert(url.pathname==='/postgres'&&(url.hostname==='db.lijmhbstgdinsukovyfl.supabase.co'||url.username==='postgres.lijmhbstgdinsukovyfl'),'PRODUCTION_PROJECT_MISMATCH');
 }else assert(['localhost','127.0.0.1'].includes(url.hostname)&&/^\/study_scratch_cgu_preview_[a-z0-9_]+$/.test(url.pathname),'SCRATCH_DATABASE_REQUIRED');
 const pool=new Pool({connectionString:url.toString(),max:1,connectionTimeoutMillis:10000,
  ssl:production?{ca:fs.readFileSync(path.resolve(__dirname,'../../backend/certs/supabase-prod-ca-2021.crt'),'utf8'),rejectUnauthorized:true}:undefined});
 try{
  const identity=(await pool.query('SELECT current_database() db,current_user role')).rows[0];
  assert(identity.role==='postgres','POSTGRES_OWNER_REQUIRED');
  if(production)assert((await pool.query("SELECT project_ref FROM study.production_runtime WHERE singleton AND enabled")).rows[0]?.project_ref==='lijmhbstgdinsukovyfl','PRODUCTION_ENROLLMENT_REQUIRED');
  const result=await importPreview(pool,document,expectedSeal);
  const receipt=arg('--receipt');fs.writeFileSync(receipt!,JSON.stringify({...result,production,checked_at_utc:new Date().toISOString()},null,2)+'\n',{mode:0o600});
  console.log(JSON.stringify({...result,timings:undefined}));
 }finally{await pool.end();}
}
if(require.main===module)main().catch(e=>{console.error(JSON.stringify({error:e.code||e.message}));process.exitCode=1;});
