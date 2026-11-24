const fs=require('fs'),path=require('path'),crypto=require('crypto');
const repo=path.resolve(__dirname,'../..');
const {Client}=require(path.join(repo,'backend/node_modules/pg'));
const {parseManifest,orderedNodes,sha}=require(path.join(repo,'backend/dist/services/studies/contracts'));
const packetRoot=path.join(repo,'supabase/study-content/calculo1-unidade1-20261017');
const folder=path.join(packetRoot,'production/review-packets');fs.mkdirSync(folder,{recursive:true});
const read=p=>JSON.parse(fs.readFileSync(p,'utf8'));
const drafts=['manifest.draft.json','manifest.part-02.draft.json'].map(n=>parseManifest(read(path.join(packetRoot,n))));
const m={...drafts[0],release_id:drafts[1].release_id,contents:drafts.flatMap(b=>b.contents),title:'Cálculo 1 — Unidade 1: Funções'};
const own=new Set(m.topics.map(t=>t.revision_id));m.nodes=m.nodes.filter(n=>!n.topic_revision_id||own.has(n.topic_revision_id));
const action=process.argv[2];if(!['prepare','publish'].includes(action))throw new Error('prepare or publish required');
const url=process.env.CALCULO_DATABASE_URL;if(!url)throw new Error('CALCULO_DATABASE_URL_REQUIRED');
const parsed=new URL(url);if(!['postgresql:','postgres:'].includes(parsed.protocol)||parsed.search||parsed.hash||!parsed.password)throw new Error('UNSAFE_DATABASE_URL_OPTIONS');const production=process.env.CALCULO_PRODUCTION==='true';
if(production){if(parsed.hostname!=='aws-0-sa-east-1.pooler.supabase.com'||parsed.port!=='5432'||parsed.pathname!=='/postgres'||decodeURIComponent(parsed.username)!=='postgres.lijmhbstgdinsukovyfl')throw new Error('PRODUCTION_TARGET_MISMATCH');}
else if(parsed.hostname!=='127.0.0.1'||parsed.port!=='58443'||parsed.pathname!=='/study_scratch_calculo_prod')throw new Error('SCRATCH_TARGET_REQUIRED');
const client=new Client({connectionString:url,ssl:production?{rejectUnauthorized:true,ca:fs.readFileSync(path.join(repo,'backend/certs/supabase-prod-ca-2021.crt'),'utf8')}:false,statement_timeout:30000});
const reports=()=>m.topics.map((t,i)=>read(path.join(folder,`topic-${String(i+1).padStart(2,'0')}.review.json`)));
async function artifact(file){const body=fs.readFileSync(file,'utf8'),hash=sha(body);await client.query('INSERT INTO study.university_review_artifacts(sha256,path,body) VALUES($1,$2,$3) ON CONFLICT(sha256) DO NOTHING',[hash,path.basename(file),body]);return hash;}
async function base(){
 if((await client.query('SELECT count(*)::int n FROM study.subjects')).rows[0].n!==0)throw new Error('FRESH_STUDY_CATALOG_REQUIRED');
 await client.query("INSERT INTO study.subjects(id,slug,title,kind,context) VALUES($1,'calculo-1','Cálculo 1','university',$2)",[m.subject_id,JSON.stringify({display_title:'Cálculo 1',catalog_code:'MAT0025',published_scope:'unit-01',provenance_notice:'Material didático original; revisão independente de matemática universitária. Não é material oficial de prova.'})]);
 const tax=m.topics[0].taxonomy_release_id,cat=m.topics[0].category_id;
 await client.query("INSERT INTO study.taxonomy_releases(id,revision_no,title) VALUES($1,1,'Universidade — Matemática')",[tax]);
 await client.query("INSERT INTO study.taxonomy_nodes(release_id,id,parent_id,slug,title,position) VALUES($1,$2,NULL,'matematica','Matemática',0)",[tax,cat]);
 await client.query('SELECT study.publish_taxonomy_release($1)',[tax]);
 for(const s of m.sources){
  await client.query('INSERT INTO study.sources(id,source_key,title,url,kind) VALUES($1,$2,$3,$4,$5)',[s.id,s.key,s.title,s.url??null,s.kind]);
  await client.query("INSERT INTO study.source_revisions(id,source_id,revision_no,checksum,checksum_kind,locator,excerpt,rights_notes,reference_date) VALUES($1,$2,1,$3,'excerpt_utf8_sha256',$4,$5,$6,$7)",[s.revision_id,s.id,sha(s.excerpt),s.locator,s.excerpt,s.rights_notes,s.reference_date??null]);
  await client.query('SELECT study.publish_source_revision($1)',[s.revision_id]);
 }
 for(const t of m.topics){
  await client.query('INSERT INTO study.topics(id,slug,aliases) VALUES($1,$2,$3)',[t.id,t.slug,t.aliases]);
  await client.query('INSERT INTO study.topic_revisions(id,topic_id,revision_no,title,scope,objectives,exclusions,depth,normative_context) VALUES($1,$2,1,$3,$4,$5,$6,$7,$8)',[t.revision_id,t.id,t.title,t.scope,JSON.stringify(t.objectives),JSON.stringify(t.exclusions),t.depth,JSON.stringify(t.normative_context)]);
  await client.query('SELECT study.publish_topic_revision($1)',[t.revision_id]);await client.query('SELECT study.classify_topic($1,$2,$3,$4)',[tax,cat,t.revision_id,'Primeira unidade universitária de Cálculo 1']);
 }
 await client.query('INSERT INTO study.curriculum_releases(id,subject_id,revision_no,title) VALUES($1,$2,1,$3)',[m.release_id,m.subject_id,m.title]);
 for(const n of orderedNodes(m.nodes))await client.query('INSERT INTO study.curriculum_nodes(release_id,id,parent_id,title,position,topic_revision_id) VALUES($1,$2,$3,$4,$5,$6)',[m.release_id,n.id,n.parent_id,n.title,n.position,n.topic_revision_id]);
 await client.query('SELECT study.publish_curriculum_release($1)',[m.release_id]);await client.query('INSERT INTO study.subject_heads(subject_id,release_id) VALUES($1,$2)',[m.subject_id,m.release_id]);await client.query('SELECT study.seed_adoption_epoch($1)',[m.release_id]);
 for(const x of m.contents){
  await client.query('INSERT INTO study.content_items(id,kind,origin) VALUES($1,$2,$3)',[x.id,x.kind,x.origin]);
  await client.query('INSERT INTO study.editorial_item_owners(item_id,subject_id) VALUES($1,$2)',[x.id,m.subject_id]);
  if(x.family_id)await client.query('INSERT INTO study.question_families(id,label,rationale) VALUES($1,$2,$3) ON CONFLICT(id) DO NOTHING',[x.family_id,x.family_label,'Exercício universitário original']);
  await client.query('INSERT INTO study.content_revisions(id,item_id,kind,revision_no,payload,family_id,author_label,generation_metadata) VALUES($1,$2,$3,1,$4,$5,$6,$7)',[x.revision_id,x.id,x.kind,JSON.stringify(x.payload),x.family_id,x.author_label,JSON.stringify(x.generation_metadata)]);
  for(const a of x.alignments)await client.query('INSERT INTO study.content_alignments(content_revision_id,topic_revision_id,role,objective_keys) VALUES($1,$2,$3,$4)',[x.revision_id,a.topic_revision_id,a.role,a.objective_keys]);
  for(const s of x.sources)await client.query('INSERT INTO study.content_sources(content_revision_id,source_revision_id,locator) VALUES($1,$2,$3)',[x.revision_id,s.source_revision_id,s.locator]);
 }
 return (await client.query('SELECT study.university_mapping_manifest($1) mapping',[m.release_id])).rows[0].mapping;
}
async function main(){await client.connect();try{
 await client.query('BEGIN');await client.query("SET LOCAL lock_timeout='3s'");
 const identity=(await client.query('SELECT current_user,session_user')).rows[0];if(identity.current_user!=='postgres'||identity.session_user!=='postgres')throw new Error('POSTGRES_REQUIRED');
 const prior=(await client.query('SELECT release_id,release_hash,bundle_sha256 FROM study.university_publications WHERE subject_id=$1',[m.subject_id])).rows[0];
 if(prior){const expected=sha(JSON.stringify({manifest_sha256:sha(JSON.stringify(m)),mapping:read(path.join(folder,'topic-01.packet.json')).mapping,hashes:m.topics.map((_,i)=>sha(fs.readFileSync(path.join(folder,`topic-${String(i+1).padStart(2,'0')}.packet.json`),'utf8'))),reviews:m.topics.map((_,i)=>sha(fs.readFileSync(path.join(folder,`topic-${String(i+1).padStart(2,'0')}.review.json`),'utf8')))}));const head=(await client.query('SELECT release_id FROM study.subject_heads WHERE subject_id=$1',[m.subject_id])).rows[0];if(head?.release_id!==m.release_id||prior.release_id!==m.release_id||prior.bundle_sha256!==expected)throw new Error('EXISTING_PUBLICATION_DIFFERS');if(!((await client.query('SELECT study.university_release_is_reviewed($1) ok',[prior.release_id])).rows[0].ok))throw new Error('PUBLISHED_RELEASE_CHANGED');console.log({status:'already_published',...prior});await client.query('ROLLBACK');return;}
 const mapping=await base();const hashes=[];
 for(let i=0;i<6;i++){
  const topic=m.topics[i],content=[];
  for(const c of m.contents.filter(c=>c.alignments.some(a=>a.topic_revision_id===topic.revision_id))){const proof=(await client.query('SELECT study.content_review_hash($1) hash,study.content_review_manifest($1) doc',[c.revision_id])).rows[0];content.push({...c,review_hash:proof.hash,review_doc:proof.doc});}
  const packet={profile:'universidade-matematica-v1',stage:'production-mapping-final-reread',mapping,topic,content,sources:m.sources};
  const file=path.join(folder,`topic-${String(i+1).padStart(2,'0')}.packet.json`),body=JSON.stringify(packet,null,2)+'\n';
  if(action==='prepare')fs.writeFileSync(file,body);else if(fs.readFileSync(file,'utf8')!==body)throw new Error('REVIEW_PACKET_CHANGED');hashes.push(sha(body));
 }
 if(action==='prepare'){await client.query('ROLLBACK');console.log(JSON.stringify({status:'prepared_rolled_back',questions:180,theories:6,nodes:m.nodes.length,packets:hashes}));return;}
 const proof=reports();for(let i=0;i<6;i++){if(proof[i].packet_sha256!==hashes[i]||proof[i].profile!=='universidade-matematica-v1'||proof[i].stage!=='production-mapping-final-reread'||proof[i].items.length!==31||proof[i].unresolved?.length)throw new Error('INDEPENDENT_PRODUCTION_REVIEW_REQUIRED');await artifact(path.join(folder,`topic-${String(i+1).padStart(2,'0')}.packet.json`));}
 const unitHash=await artifact(path.join(packetRoot,'unit-01.json'));
 for(let i=0;i<6;i++){
  const n=String(i+1).padStart(2,'0');const reportHash=await artifact(path.join(folder,`topic-${n}.review.json`));const bank=await artifact(path.join(packetRoot,`topic-${n}.questions.json`));const final=await artifact(path.join(packetRoot,`reviews/unit1/topic${n}-final-review.json`));const blind=await artifact(path.join(packetRoot,`reviews/unit1/topic${n}-blind-review.json`));
  for(const c of m.contents.filter(c=>c.alignments.some(a=>a.topic_revision_id===m.topics[i].revision_id))){
   const receipt=(await client.query('SELECT study.record_university_validation($1,$2,$3,$4,$5) receipt',[c.revision_id,reportHash,c.kind==='question'?bank:unitHash,c.kind==='question'?final:null,c.kind==='question'?blind:null])).rows[0].receipt;
   await client.query('SELECT study.publish_content_revision($1,$2,NULL,$3)',[c.revision_id,receipt,'calculo1-prod-unit1:'+c.revision_id]);
   await client.query("INSERT INTO study.editorial_publication_modes(revision_id,mode,validation_receipt_id,university_release_id) VALUES($1,'university_review',$2,$3)",[c.revision_id,receipt,m.release_id]);
   await client.query('SELECT study.adopt_content($1,$2,$3,$4,NULL)',[m.release_id,c.revision_id,JSON.stringify(c.placements),'Primeira unidade universitária revisada']);
  }
 }
 const bundleHash=sha(JSON.stringify({manifest_sha256:sha(JSON.stringify(m)),mapping,hashes,reviews:m.topics.map((_,i)=>sha(fs.readFileSync(path.join(folder,`topic-${String(i+1).padStart(2,'0')}.review.json`),'utf8')))}));const seal=(await client.query('SELECT study.seal_university_release($1,$2,$3) hash',[m.release_id,bundleHash,JSON.stringify({profile:'universidade-matematica-v1',provider:'independent-codex-subagents',paid_api:false,cgu_campaign_claimed:false,packet_sha256:hashes})])).rows[0].hash;
 await client.query('COMMIT');console.log(JSON.stringify({status:'published',subject_id:m.subject_id,release_id:m.release_id,questions:180,theories:6,nodes:m.nodes.length,release_hash:seal,bundle_sha256:bundleHash,production}));
 }catch(e){await client.query('ROLLBACK');throw e;}finally{await client.end();}}
main().catch(e=>{console.error(JSON.stringify({error:e.code||e.name,message:e.message,constraint:e.constraint}));process.exitCode=1;});
