import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomBytes, randomUUID } from 'node:crypto';
import dotenv from 'dotenv';
import { digest, Manifest, parseManifest, sha } from '../src/services/studies/contracts';
import { AgentReviewValidator } from '../src/services/studies/agent-review';
import { EditorialService } from '../src/services/studies/editorial';
import { localPool, verifyTarget } from '../src/services/studies/database';
import { StudySearch } from '../src/services/studies/search';
import { LocalTestValidator, ValidationPacket } from '../src/services/studies/validator';

const copy = <T>(value:T):T => JSON.parse(JSON.stringify(value));
const cursorSecret = 'synthetic-taxonomy-review-cursor-'.repeat(2);
const integration = process.env.STUDY_INTEGRATION === '1' ? describe : describe.skip;

/** Entirely authored fixture: no real CGU packet, reviewer report or token is loaded. */
function offlineFixture() {
 const category=randomUUID(),taxonomy=randomUUID(),topic=randomUUID(),revision=randomUUID();
 const manifest=parseManifest({subject_id:randomUUID(),expected_release_id:randomUUID(),release_id:randomUUID(),
  title:'Synthetic topic candidate',rationale:'Controlled review-adapter regression only',
  taxonomy_extension:{expected_release_id:randomUUID(),release_id:taxonomy,title:'Synthetic appended taxonomy',
   nodes:[{id:category,parent_id:null,slug:'synthetic-category',title:'Synthetic category',position:0}]},
  topics:[{id:topic,revision_id:revision,slug:'synthetic-topic-'+topic,title:'Synthetic title',scope:'Controlled scope',
   depth:'Controlled depth',aliases:[],objectives:[{key:'recognize',description:'Recognize controlled fixture'}],
   exclusions:[],normative_context:[],taxonomy_release_id:taxonomy,category_id:category}],
  nodes:[{id:randomUUID(),parent_id:null,title:'Synthetic node',position:0,topic_revision_id:revision}],
  sources:[],contents:[],adoptions:[]});
 const observed={id:revision,topic_id:topic,title:'Synthetic title',scope:'Controlled scope',depth:'Controlled depth',
  objectives:manifest.topics[0].objectives,exclusions:[],normative_context:[],
  classifications:[{taxonomy_release_id:taxonomy,category_id:category,rationale:manifest.rationale}]};
 const packet:ValidationPacket={policy:'study-editorial-v1',batch_id:randomUUID(),batch_version:1,
  manifest_hash:digest(manifest),subject_id:manifest.subject_id,expected_release_id:manifest.expected_release_id,
  release_id:manifest.release_id,topics:[observed],content:[],nodes:manifest.nodes,adoptions:[],
  changed_revision_ids:[],validation_revision_ids:[],new_topic_revision_ids:[revision],coverage:[],grounding:true,carried_validation:[]};
 const report:any={model:'gpt-6.1-sol',blocking_issues_remaining:0,totals:{read_and_reviewed:0},outcome:'pass',
  revision_outcomes:[],topic_outcomes:[{revision_id:revision,outcome:'pass'}],
  taxonomy_extension_hash:digest(manifest.taxonomy_extension),taxonomy_decision:'pass'};
 const entry:any={file:'manifest.json',manifest_hash:packet.manifest_hash,packet_hash:digest(packet),
  subject_id:packet.subject_id,expected_release_id:packet.expected_release_id,release_id:packet.release_id,
  review_file:'report.json',revision_outcomes:[],
  topic_outcomes:[{revision_id:revision,decision:'pass',reviewed_packet_topic_hash:digest(observed),reason:'Synthetic fixture only'}],
  taxonomy_extension_hash:report.taxonomy_extension_hash,taxonomy_decision:'pass'};
 return {manifest,packet,report,entry};
}

describe('offline taxonomy extension and topic approval pins',()=>{
 let temp:string;
 beforeEach(()=>{temp=fs.mkdtempSync(path.join(os.tmpdir(),'study-taxonomy-candidate-'));});
 afterEach(()=>fs.rmSync(temp,{recursive:true,force:true}));
 function validator(f:ReturnType<typeof offlineFixture>,legacy=false) {
  fs.writeFileSync(path.join(temp,'manifest.json'),JSON.stringify(f.manifest));
  const reportRaw=JSON.stringify(f.report);fs.writeFileSync(path.join(temp,'report.json'),reportRaw);
  const entry={...f.entry,review_sha256:sha(reportRaw)};
  if(legacy)delete entry.packet_hash;
  fs.writeFileSync(path.join(temp,'approval.json'),JSON.stringify({model:'gpt-6.1-sol',overall:'pass',
   evidence_class:'independent_agent_review_not_API_semantic_receipt',authors:[],manifests:[entry]}));
  return new AgentReviewValidator(temp,path.join(temp,'approval.json'));
 }
 test('exact controlled v2 packet approves its new topic and taxonomy with zero provider cost',async()=>{
  const f=offlineFixture(),v=validator(f),result:any=await v.validate(f.packet);
  expect(result.costMicrousd).toBe(0);expect(v.mode).toBe('local_review');
  expect(result.result.topics).toEqual([{revision_id:f.manifest.topics[0].revision_id,decision:'pass',reason:'Synthetic fixture only'}]);
 });
 test.each(['scope','classification','parent','subject','new-topic-set','adoption'])('packet %s change cannot reuse exact approval',async change=>{
  const f=offlineFixture(),v=validator(f),p=copy(f.packet);
  if(change==='scope')p.topics[0].scope='Changed contract';
  if(change==='classification')p.topics[0].classifications[0].category_id=randomUUID();
  if(change==='parent')p.nodes[0].parent_id=randomUUID();
  if(change==='subject')p.subject_id=randomUUID();
  if(change==='new-topic-set')p.new_topic_revision_ids=[];
  if(change==='adoption')p.adoptions=[{item_id:randomUUID(),revision_id:randomUUID(),placements:[]}];
  await expect(v.validate(p)).rejects.toThrow('REVIEW_PACKET_NOT_APPROVED');
 });
 test.each(['missing-topic','duplicate-topic','topic-hash','report-topic','taxonomy-hash','report-taxonomy'])('rejects unapproved %s even with a refreshed report file pin',async change=>{
  const f=offlineFixture();
  if(change==='missing-topic')f.entry.topic_outcomes=[];
  if(change==='duplicate-topic')f.entry.topic_outcomes.push(copy(f.entry.topic_outcomes[0]));
  if(change==='topic-hash')f.entry.topic_outcomes[0].reviewed_packet_topic_hash='0'.repeat(64);
  if(change==='report-topic')f.report.topic_outcomes[0].outcome='fail';
  if(change==='taxonomy-hash')f.entry.taxonomy_extension_hash='0'.repeat(64);
  if(change==='report-taxonomy')f.report.taxonomy_decision='fail';
  await expect(validator(f).validate(f.packet)).rejects.toThrow(/^REVIEW_/);
 });
 test('tampering report bytes after approval invalidates its pin',async()=>{
  const f=offlineFixture(),v=validator(f);
  fs.appendFileSync(path.join(temp,'report.json'),' ');
  await expect(v.validate(f.packet)).rejects.toThrow('REVIEW_ARTIFACT_CHANGED');
 });
 test('legacy approvals without a complete packet cannot authorize new taxonomy',async()=>{
  const f=offlineFixture();delete f.entry.taxonomy_extension_hash;delete f.entry.taxonomy_decision;
  await expect(validator(f,true).validate(f.packet)).rejects.toThrow(/^REVIEW_/);
 });
 test('duplicate extension IDs are rejected rather than silently collapsed by ancestor ordering',()=>{
  const f=offlineFixture(),m=copy(f.manifest),node=m.taxonomy_extension!.nodes[0];
  m.taxonomy_extension!.nodes.push({...node,slug:'second-unmaterialized-node',title:'Conflicting proposed node'});
  expect(()=>parseManifest(m)).toThrow();
 });
 test('offline replay requires explicit service local_review opt-in',()=>{
  const f=offlineFixture(),v=validator(f);
  expect(()=>new EditorialService({} as any,cursorSecret,v,false,false)).toThrow('LOCAL_REVIEW_VALIDATOR_DISABLED');
  expect(()=>new EditorialService({} as any,cursorSecret,v,false,true)).not.toThrow();
 });
 test('unknown extension fields cannot become an authority override',()=>{
  const f=offlineFixture();
  expect(()=>parseManifest({...f.manifest,taxonomy_extension:{...f.manifest.taxonomy_extension,shared_write:true}})).toThrow('INVALID_MANIFEST');
 });
});

/** Every SQL mutation occurs below one outer BEGIN, always rolled back.
 * Service BEGIN/COMMIT become savepoints; even a successful publish remains synthetic and transient.
 */
async function withFixture(action:(f:any)=>Promise<void>) {
 const env=dotenv.parse(fs.readFileSync(path.resolve(__dirname,'../../.env.local')));
 const pool=localPool(env.STUDY_DATABASE_URL),c=await pool.connect();
 let before:any;
 try {
  before=(await c.query(`SELECT committed_seq::text seq,
   (SELECT jsonb_agg(to_jsonb(r) ORDER BY r.id) FROM study.taxonomy_releases r) releases,
   (SELECT jsonb_agg(to_jsonb(n) ORDER BY n.release_id,n.id) FROM study.taxonomy_nodes n) nodes,
   (SELECT jsonb_agg(to_jsonb(h) ORDER BY h.subject_id) FROM study.subject_heads h) heads
   FROM study.catalog_clock WHERE singleton`)).rows[0];
  await c.query('BEGIN');await verifyTarget(c);await c.query("SET LOCAL study.environment='local'");
  const nested={query:async(sql:string,params?:any[])=>{
   if(sql.startsWith('BEGIN'))return c.query('SAVEPOINT taxonomy_service');
   if(sql==='COMMIT')return c.query('RELEASE SAVEPOINT taxonomy_service');
   if(sql==='ROLLBACK')return c.query('ROLLBACK TO SAVEPOINT taxonomy_service');
   return c.query(sql,params);
  },release:()=>{}};
  const fixturePool={connect:async()=>nested} as any;
  const service=new EditorialService(fixturePool,cursorSecret,new LocalTestValidator(),true);
  const taxonomy=randomUUID(),math=randomUUID(),computation=randomUUID(),subject=randomUUID(),base=randomUUID();
  await c.query("INSERT INTO study.taxonomy_releases(id,revision_no,title) SELECT $1,coalesce(max(revision_no),0)+1,'Controlled original17 taxonomy' FROM study.taxonomy_releases",[taxonomy]);
  const originalNodes=[{id:math,parent_id:null,slug:'fixture-math',title:'Matemática',position:0},
   {id:computation,parent_id:null,slug:'fixture-computing',title:'Computação',position:1},
   ...Array.from({length:15},(_,i)=>({id:randomUUID(),parent_id:i<8?math:computation,slug:'fixture-child-'+i,title:'Original child '+i,position:i}))];
  for(const n of originalNodes)await c.query('INSERT INTO study.taxonomy_nodes(release_id,id,parent_id,slug,title,position) VALUES($1,$2,$3,$4,$5,$6)',[taxonomy,n.id,n.parent_id,n.slug,n.title,n.position]);
  await c.query('SELECT study.publish_taxonomy_release($1)',[taxonomy]);
  await c.query("INSERT INTO study.subjects(id,slug,title,kind,context) VALUES($1,$2,'Controlled candidate subject','concurso','{\"test_fixture\":true,\"local_development_dataset\":true}')",[subject,'cgu-infra-dev-review-taxonomy-'+subject]);
  await c.query("INSERT INTO study.curriculum_releases(id,subject_id,revision_no,title) VALUES($1,$2,1,'Controlled baseline')",[base,subject]);
  const oldTopics=[] as any[],oldContents=[] as any[];
  for(const [index,category]of [originalNodes[2].id,originalNodes[10].id].entries()){
   const id=randomUUID(),revision=randomUUID(),node=randomUUID();
   await c.query("INSERT INTO study.topics(id,slug) VALUES($1,$2)",[id,'controlled-old-'+id]);
   await c.query("INSERT INTO study.topic_revisions(id,topic_id,revision_no,title,scope,objectives,exclusions,depth,normative_context) VALUES($1,$2,1,$3,'Controlled only','[{\"key\":\"recognize\",\"description\":\"Recognize fixture\"}]','[]','Synthetic','[]')",[revision,id,'fixtureuniquetaxonomy '+(index?'Computação':'Matemática')]);
   await c.query('SELECT study.publish_topic_revision($1)',[revision]);
   await c.query('SELECT study.classify_topic($1,$2,$3,$4)',[taxonomy,category,revision,'Controlled original classification']);
   await c.query("INSERT INTO study.curriculum_nodes(release_id,id,title,topic_revision_id,position) VALUES($1,$2,$3,$4,$5)",[base,node,'Controlled topic '+index,revision,index]);
   oldTopics.push({id,revision,node,category});
  }
  await c.query('SELECT study.publish_curriculum_release($1)',[base]);
  await c.query('INSERT INTO study.subject_heads(subject_id,release_id) VALUES($1,$2)',[subject,base]);
  const excerpt='Controlled synthetic source for taxonomy membership tests only.',source=randomUUID(),sourceRevision=randomUUID();
  await c.query("INSERT INTO study.sources(id,source_key,title,kind) VALUES($1,$2,'Controlled fixture source','author_reference')",[source,'controlled-taxonomy-'+source]);
  await c.query("INSERT INTO study.source_revisions(id,source_id,revision_no,checksum,checksum_kind,excerpt,locator,rights_notes) VALUES($1,$2,1,$3,'excerpt_utf8_sha256',$4,'Synthetic paragraph','Original test fixture')",[sourceRevision,source,sha(excerpt),excerpt]);
  await c.query('SELECT study.publish_source_revision($1)',[sourceRevision]);
  for(const t of oldTopics){
   const item=randomUUID(),revision=randomUUID(),payload={summary:'fixtureuniquetaxonomy original',body_markdown:'Controlled theory, not learner content.'};
   await c.query("INSERT INTO study.content_items(id,kind,origin) VALUES($1,'theory','human_authored')",[item]);
   await c.query("INSERT INTO study.content_revisions(id,item_id,kind,revision_no,payload,family_id,author_label) VALUES($1,$2,'theory',1,$3,NULL,'controlled-test')",[revision,item,payload]);
   await c.query("INSERT INTO study.content_alignments(content_revision_id,topic_revision_id,role,objective_keys) VALUES($1,$2,'teaches',ARRAY['recognize'])",[revision,t.revision]);
   await c.query('INSERT INTO study.content_sources(content_revision_id,source_revision_id,locator) VALUES($1,$2,$3)',[revision,sourceRevision,'Synthetic paragraph']);
   const receipt=(await c.query('SELECT study.record_local_validation($1) id',[revision])).rows[0].id;
   await c.query('SELECT study.publish_content_revision($1,$2,NULL,$3)',[revision,receipt,'controlled-taxonomy-'+revision]);
   await c.query('SELECT study.adopt_content($1,$2,$3,$4,NULL)',[base,revision,JSON.stringify([{node_id:t.node,purpose:'theory'}]),'Controlled membership']);
   await c.query("INSERT INTO study.search_documents(kind,revision_id,document,text_hash) VALUES('theory',$1,$2,$3) ON CONFLICT DO NOTHING",[revision,payload.summary,sha(payload.summary)]);
   oldContents.push({item,revision});
  }
  const key=async(caps:string[],allowed=subject)=>{const token='taxonomy_test_'+randomBytes(32).toString('base64url');await c.query("INSERT INTO study.editorial_keys(secret_hash,label,subject_ids,capabilities,expires_at) VALUES($1,'controlled-taxonomy-regression',ARRAY[$2::uuid],$3,now()+interval '1 hour')",[sha(token),allowed,caps]);return token;};
  const token=await key(['read','stage','validate','publish','load_development']);
  const shared=await key(['read','read_library','stage','validate','publish','shared_write']);
  const readOnly=await key(['read']),wrong=await key(['read','stage'],randomUUID());
  const candidate=await service.prepare(token,subject,'Controlled appended candidate','Synthetic taxonomy extension regression') as Manifest;
  candidate.taxonomy_extension={expected_release_id:taxonomy,release_id:randomUUID(),title:'Controlled appended18 taxonomy',
   nodes:[{id:randomUUID(),parent_id:math,slug:'fixture-new-math',title:'New controlled math category',position:99}]};
  const newTopic=randomUUID(),newRevision=randomUUID(),newNode=randomUUID();
  candidate.topics.push({id:newTopic,revision_id:newRevision,slug:'controlled-new-'+newTopic,title:'fixtureuniquetaxonomy new Mathematics',scope:'Controlled scope',depth:'Synthetic',aliases:[],objectives:[{key:'recognize',description:'Recognize fixture'}],exclusions:[],normative_context:[],taxonomy_release_id:candidate.taxonomy_extension.release_id,category_id:candidate.taxonomy_extension.nodes[0].id});
  candidate.nodes.push({id:newNode,parent_id:null,title:'New controlled math topic',position:99,topic_revision_id:newRevision});
  candidate.contents.push({id:randomUUID(),revision_id:randomUUID(),kind:'theory',origin:'human_authored',expected_library_revision_id:null,payload:{summary:'fixtureuniquetaxonomy new',body_markdown:'Controlled new theory, not learner material.'},family_id:null,author_label:'controlled-test',generation_metadata:{test_fixture:true},alignments:[{topic_revision_id:newRevision,role:'teaches',objective_keys:['recognize']}],sources:[{source_revision_id:sourceRevision,locator:'Synthetic paragraph'}],placements:[{node_id:newNode,purpose:'theory'}]});
  await action({c,service,fixturePool,key,token,shared,readOnly,wrong,subject,base,taxonomy,math,computation,originalNodes,oldTopics,oldContents,candidate});
 } finally {
  try{await c.query('ROLLBACK');
   if(before){const after=(await c.query(`SELECT committed_seq::text seq,
    (SELECT jsonb_agg(to_jsonb(r) ORDER BY r.id) FROM study.taxonomy_releases r) releases,
    (SELECT jsonb_agg(to_jsonb(n) ORDER BY n.release_id,n.id) FROM study.taxonomy_nodes n) nodes,
    (SELECT jsonb_agg(to_jsonb(h) ORDER BY h.subject_id) FROM study.subject_heads h) heads
    FROM study.catalog_clock WHERE singleton`)).rows[0];expect(after).toEqual(before);}
  }finally{c.release();await pool.end();}
 }
}

integration('rolled-back taxonomy candidate controls and cross-version reads',()=>{
 test('scoped stage/preview work without shared_write, but publication stops before materialization',async()=>withFixture(async f=>{
  await expect(f.service.stage(f.readOnly,f.candidate,'read-only')).rejects.toThrow('FORBIDDEN');
  await expect(f.service.stage(f.wrong,f.candidate,'wrong-subject')).rejects.toThrow('FORBIDDEN');
  const b:any=await f.service.stage(f.token,f.candidate,'controlled-stage');
  const before=(await f.c.query('SELECT committed_seq FROM study.catalog_clock WHERE singleton')).rows[0];
  const packet=await f.service.preview(f.token,b.id);
  expect(packet.new_topic_revision_ids).toEqual([f.candidate.topics[0].revision_id]);
  expect(packet.topics.find((t:any)=>t.id===packet.new_topic_revision_ids[0]).classifications).toEqual(expect.arrayContaining([expect.objectContaining({taxonomy_release_id:f.candidate.taxonomy_extension.release_id,category_id:f.candidate.taxonomy_extension.nodes[0].id})]));
  expect((await f.c.query('SELECT committed_seq FROM study.catalog_clock WHERE singleton')).rows[0]).toEqual(before);
  expect((await f.c.query('SELECT 1 FROM study.taxonomy_releases WHERE id=$1',[f.candidate.taxonomy_extension.release_id])).rowCount).toBe(0);
  expect((await f.service.validate(f.token,b.id)).decision).toBe('pass');
  await expect(f.service.publish(f.token,b.id,b.version)).rejects.toThrow('SHARED_WRITE_REQUIRED');
  expect((await f.c.query('SELECT release_id FROM study.subject_heads WHERE subject_id=$1',[f.subject])).rows[0].release_id).toBe(f.base);
  expect((await f.c.query('SELECT 1 FROM study.taxonomy_releases WHERE id=$1',[f.candidate.taxonomy_extension.release_id])).rowCount).toBe(0);
 }));
 test.each(['cycle','orphan','existing-id','existing-slug','duplicate-slug','stale-taxonomy-head','same-taxonomy-release','stale-subject-head'])('hostile %s cannot materialize any partial taxonomy',async kind=>withFixture(async f=>{
  const m=copy(f.candidate) as Manifest,t=m.taxonomy_extension!,first=t.nodes[0];let error:string|RegExp=/./;
  if(kind==='cycle'){const other={...first,id:randomUUID(),slug:'fixture-cycle-other',parent_id:first.id};first.parent_id=other.id;t.nodes.push(other);error='TREE_CYCLE';}
  if(kind==='orphan'){first.parent_id=randomUUID();error='TREE_ORPHAN';}
  if(kind==='existing-id'){first.id=f.math;error='TAXONOMY_EXTENSION_COLLISION';}
  if(kind==='existing-slug'){first.slug=f.originalNodes[0].slug;error='TAXONOMY_EXTENSION_COLLISION';}
  if(kind==='duplicate-slug')t.nodes.push({...first,id:randomUUID()});
  if(kind==='stale-taxonomy-head'){t.expected_release_id=randomUUID();error='TAXONOMY_HEAD_CONFLICT';}
  if(kind==='same-taxonomy-release'){t.release_id=f.taxonomy;error='NEW_TAXONOMY_RELEASE_REQUIRED';}
  if(kind==='stale-subject-head'){m.expected_release_id=randomUUID();error='SUBJECT_HEAD_CONFLICT';}
  if(kind==='stale-subject-head')await expect(f.service.stage(f.shared,m,'hostile-'+kind)).rejects.toThrow(error);
  else{const b:any=await f.service.stage(f.shared,m,'hostile-'+kind);await expect(f.service.preview(f.shared,b.id)).rejects.toThrow(error);}
  expect((await f.c.query('SELECT count(*)::int n FROM study.taxonomy_nodes WHERE release_id=$1',[f.taxonomy])).rows[0].n).toBe(17);
  if(t.release_id!==f.taxonomy)expect((await f.c.query('SELECT 1 FROM study.taxonomy_releases WHERE id=$1',[t.release_id])).rowCount).toBe(0);
 }));
 test('separate shared authority can transiently append while preserving17nodes/classifications and cross-version mathematics/computing membership',async()=>withFixture(async f=>{
  const classifications=(await f.c.query('SELECT * FROM study.topic_classifications WHERE topic_revision_id=ANY($1::uuid[]) ORDER BY id',[f.oldTopics.map((t:any)=>t.revision)])).rows;
  const b:any=await f.service.stage(f.shared,f.candidate,'shared-controlled');
  expect((await f.service.validate(f.shared,b.id)).decision).toBe('pass');
  const published=await f.service.publish(f.shared,b.id,b.version);expect(published.release_id).toBe(f.candidate.release_id);
  const oldRows=(await f.c.query('SELECT id,parent_id,slug,title,position FROM study.taxonomy_nodes WHERE release_id=$1 ORDER BY id',[f.taxonomy])).rows;
  const copied=(await f.c.query('SELECT id,parent_id,slug,title,position FROM study.taxonomy_nodes WHERE release_id=$1 AND id=ANY($2::uuid[]) ORDER BY id',[f.candidate.taxonomy_extension.release_id,f.originalNodes.map((n:any)=>n.id)])).rows;
  expect(copied).toEqual(oldRows);expect(copied).toHaveLength(17);
  expect((await f.c.query('SELECT * FROM study.topic_classifications WHERE topic_revision_id=ANY($1::uuid[]) ORDER BY id',[f.oldTopics.map((t:any)=>t.revision)])).rows).toEqual(classifications);
  const search=new StudySearch(f.fixturePool);
  for(const scope of ['adopted','library'] as const){
   const math:any=await search.search(f.shared,{subject_id:f.subject,scope,query:'fixtureuniquetaxonomy',taxonomy_release_id:f.candidate.taxonomy_extension.release_id,category_id:f.math,limit:50});
   const ids=math.items.map((i:any)=>i.revision_id);
   expect(ids).toEqual(expect.arrayContaining([f.oldTopics[0].revision,f.oldContents[0].revision,f.candidate.topics[0].revision_id,f.candidate.contents[0].revision_id]));
   expect(ids).not.toContain(f.oldTopics[1].revision);expect(ids).not.toContain(f.oldContents[1].revision);
   const computing:any=await search.search(f.shared,{subject_id:f.subject,scope,query:'fixtureuniquetaxonomy',taxonomy_release_id:f.candidate.taxonomy_extension.release_id,category_id:f.computation,limit:50});
   expect(computing.items.map((i:any)=>i.revision_id)).toEqual(expect.arrayContaining([f.oldTopics[1].revision,f.oldContents[1].revision]));
   const inventory:any=await f.service.inventory(f.shared,{subject_id:f.subject,scope,kind:'theory',taxonomy_release_id:f.candidate.taxonomy_extension.release_id,category_id:f.math});
   expect(inventory.items.map((i:any)=>i.revision_id)).toEqual(expect.arrayContaining([f.oldContents[0].revision,f.candidate.contents[0].revision_id]));
   expect(inventory.items.map((i:any)=>i.revision_id)).not.toContain(f.oldContents[1].revision);
  }
  await expect(search.search(f.token,{subject_id:f.subject,scope:'library',query:'fixtureuniquetaxonomy'})).rejects.toThrow('FORBIDDEN');
  await expect(search.search(f.wrong,{subject_id:f.subject,query:'fixtureuniquetaxonomy'})).rejects.toThrow('FORBIDDEN');
 }));
});
