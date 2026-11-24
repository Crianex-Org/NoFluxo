import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { AgentReviewValidator } from '../src/services/studies/agent-review';
import { digest, parseManifest, sha } from '../src/services/studies/contracts';
import { EditorialService } from '../src/services/studies/editorial';
import { localPool } from '../src/services/studies/database';

const root=path.resolve(__dirname,'../..');
const source=root+'/supabase/study-content/cgu-infra-20261013';
const clone=(v:any)=>JSON.parse(JSON.stringify(v));
const read=(p:string)=>JSON.parse(fs.readFileSync(p,'utf8'));
// O conteúdo de estudos (supabase/study-content) fica fora do repositório público; sem ele a suíte é pulada.
(fs.existsSync(source)?describe:describe.skip)('offline independent agent review replay',()=>{
 let temp:string,packet:any,validator:AgentReviewValidator;
 beforeEach(()=>{
  temp=fs.mkdtempSync(path.join(os.tmpdir(),'study-agent-review-test-'));
  const index=read(source+'/batch-index.json')[0];
  const manifest=parseManifest(read(source+'/manifests/'+index.file));
  const registry=read(source+'/staged-registry.json')[index.topic_keys.join('|')];
  packet=read(source+'/previews/'+registry.batch_id+'.json').preview;
  packet.validation_revision_ids=manifest.contents.map(c=>c.revision_id).sort();
  packet.content=packet.content.filter((c:any)=>packet.validation_revision_ids.includes(c.revision_id));
  for(const entry of manifest.contents){if(entry.kind==='question')entry.generation_metadata.source_question_ordinal=manifest.contents.filter(c=>c.kind==='question'&&c.generation_metadata.syllabus_key===entry.generation_metadata.syllabus_key).findIndex(c=>c.id===entry.id)+1;packet.content.find((c:any)=>c.revision_id===entry.revision_id).generation_metadata=entry.generation_metadata;}
  packet.manifest_hash=digest(manifest);
  fs.writeFileSync(temp+'/manifest.json',JSON.stringify(manifest));
  const authors=index.topic_keys.map((key:string)=>{const dir=fs.readdirSync(source).find(n=>/^author-\d+$/.test(n)&&fs.existsSync(source+'/'+n+'/'+key+'.json'))!;return {key,author_file:dir+'/'+key+'.json',author_sha256:sha(fs.readFileSync(source+'/'+dir+'/'+key+'.json','utf8')),review_sha256:sha(fs.readFileSync(source+'/sol-reviews/'+key+'.json','utf8'))};});
  // Synthetic approval fixture tests adapter behavior; never written into the development plan.
  fs.writeFileSync(temp+'/approval.json',JSON.stringify({model:'gpt-6.1-sol',overall:'pass',evidence_class:'independent_agent_review_not_API_semantic_receipt',authors,manifests:[{file:'manifest.json',manifest_hash:packet.manifest_hash,subject_id:manifest.subject_id,expected_release_id:manifest.expected_release_id,release_id:manifest.release_id}]}));
  validator=new AgentReviewValidator(source,temp+'/approval.json');
 });
 afterEach(()=>fs.rmSync(temp,{recursive:true,force:true}));
 test('replays60 independently solved questions and3 theories with zero provider cost',async()=>{
  const result=await validator.validate(packet) as any;
  expect(result.costMicrousd).toBe(0);expect(result.result.items).toHaveLength(63);
  expect(result.result.items.every((q:any)=>q.decision==='pass')).toBe(true);
  expect(validator.mode).toBe('local_review');
 });
 test.each(['alignment','source','placement','node','topic','payload','target','missing-target','source-bytes','metadata'])('rejects changed %s while manifest hash remains unchanged',async(kind)=>{
  const p=clone(packet),c=p.content[0];
  if(kind==='alignment')c.alignments[0].objective_keys=['unreviewed'];
  if(kind==='source')c.sources[0].content_locator+=' tampered';
  if(kind==='placement')p.adoptions.find((a:any)=>a.item_id===c.item_id).placements[0].purpose='tampered';
  if(kind==='node')p.nodes[0].title+=' tampered';
  if(kind==='topic')p.topics.find((t:any)=>p.new_topic_revision_ids.includes(t.id)).scope+=' tampered';
  if(kind==='payload')c.payload.explanation+=' tampered';
  if(kind==='target')p.validation_revision_ids[0]=p.validation_revision_ids[1];
  if(kind==='missing-target')p.validation_revision_ids.pop();
  if(kind==='source-bytes')c.sources[0].excerpt+=' tampered';
  if(kind==='metadata')c.generation_metadata.author_file_sha256='0'.repeat(64);
  await expect(validator.validate(p)).rejects.toThrow();
 });
 test('requires separately approved manifest and dev-mode opt-in',async()=>{
  packet.manifest_hash='0'.repeat(64);await expect(validator.validate(packet)).rejects.toThrow('REVIEW_MANIFEST_NOT_APPROVED');
  const pool=localPool('postgres://test:test@127.0.0.1:58422/postgres');
  expect(()=>new EditorialService(pool,'s'.repeat(48),validator)).toThrow('LOCAL_REVIEW_VALIDATOR_DISABLED');await pool.end();
 });
});

describe('MCP validator configuration fails closed',()=>{
 test.each(['local_review','local_test','unknown'])('rejects %s without silently selecting Claude',async(mode)=>{
  const {runMcp}=await import('../src/studies-mcp');
  const keys=['STUDY_ENV_FILE','STUDY_EDITORIAL_KEY','STUDY_VALIDATOR','STUDY_ALLOW_LOCAL_REVIEW','STUDY_ALLOW_LOCAL_TEST','STUDY_REVIEW_PROFILE','STUDY_REVIEW_MODEL','STUDY_REVIEW_APPROVAL'];
  const previous=Object.fromEntries(keys.map(k=>[k,process.env[k]]));
  try{process.env.STUDY_ENV_FILE='/private/tmp/study-intentionally-missing-test.env';process.env.STUDY_EDITORIAL_KEY='test-token-'.repeat(4);process.env.STUDY_VALIDATOR=mode;process.env.STUDY_ALLOW_LOCAL_REVIEW='false';process.env.STUDY_ALLOW_LOCAL_TEST='false';await expect(runMcp()).rejects.toThrow(mode==='unknown'?'UNKNOWN_VALIDATOR':mode==='local_review'?'LOCAL_REVIEW_VALIDATOR_DISABLED':'LOCAL_TEST_VALIDATOR_DISABLED');}
  finally{for(const k of keys)if(previous[k]===undefined)delete process.env[k];else process.env[k]=previous[k];}
 });
});
