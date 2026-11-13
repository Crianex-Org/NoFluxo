import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { AgentReviewValidator, ReviewProfile } from '../src/services/studies/agent-review';
import { digest, parseManifest, sha } from '../src/services/studies/contracts';

const MODEL='claude-opus-5-5';
const claudeProfile:ReviewProfile={kind:'claude-code-subagent',provider:'claude-code-subagent',model:MODEL};
const clone=(v:any)=>JSON.parse(JSON.stringify(v));

describe('Claude Code subagent review profile (schema v3)',()=>{
 let temp:string,packet:any,manifest:any,registry:any,validator:AgentReviewValidator;
 const write=(name:string,value:unknown)=>{const text=typeof value==='string'?value:JSON.stringify(value);fs.mkdirSync(path.dirname(path.join(temp,name)),{recursive:true});fs.writeFileSync(path.join(temp,name),text);return text;};
 const entry=()=>registry.manifests[0];
 const flush=()=>write('review-registry.json',registry);
 // Rewrites raw/report files and keeps the registry hashes consistent with them.
 const rebuild=(opts:{raw?:(r:any)=>void;report?:(r:any)=>void}={})=>{
  const e=entry();
  const raw={self_reported_model:MODEL,packet_hash:e.packet_hash,manifest_hash:e.manifest_hash,
   revision_outcomes:e.revision_outcomes.map((r:any)=>({revision_id:r.revision_id,decision:r.decision,reviewed_packet_content_hash:r.reviewed_packet_content_hash}))};
  opts.raw?.(raw);e.raw_output_sha256=sha(write(e.raw_output_file,raw));
  const report:any={packet_hash:e.packet_hash,manifest_hash:e.manifest_hash,reviewer:clone(e.reviewer),outcome:'pass',blocking_issues_remaining:0,
   totals:{read_and_reviewed:2},revision_outcomes:e.revision_outcomes.map((r:any)=>({revision_id:r.revision_id,outcome:'pass'})),topic_outcomes:[]};
  opts.report?.(report);e.review_sha256=sha(write(e.review_file,report));flush();
 };
 beforeEach(()=>{
  temp=fs.mkdtempSync(path.join(os.tmpdir(),'study-claude-review-test-'));
  const node=randomUUID(),topicRevision=randomUUID(),sourceId=randomUUID(),sourceRevision=randomUUID();
  const excerpt='Texto literal de exemplo sobre solicitação, solução e isolamento.';
  const contents=[0,1].map(i=>({id:randomUUID(),revision_id:randomUUID(),kind:'theory',origin:'ai_generated',expected_library_revision_id:null,
   payload:{summary:'Resumo '+i,body_markdown:'Corpo '+i+'\n\n## Regras, condições e exceções\n- solicitação e solução [F1, art. 1]'},family_id:null,
   author_label:'claude-code-subagent enrichment of item-'+i+' (author claude-sonnet-5-5)',
   generation_metadata:{prior_revision:{revision_id:randomUUID(),generation_metadata_sha256:'a'.repeat(64),legacy:{model:'gpt-6.1-sol'}},
    source_enrichment:{run:'test',author:{validator:'claude-code-subagent',model_self_reported:'claude-sonnet-5-5',author_output_sha256:'b'.repeat(64)}},
    authoring_run:'test',original_material:true,official_question_reproduction:false},
   alignments:[{topic_revision_id:topicRevision,role:'primary',objective_keys:['o1']}],
   sources:[{source_revision_id:sourceRevision,locator:'art. 1'}],placements:[{node_id:node,purpose:'theory'}]}));
  manifest=parseManifest({subject_id:randomUUID(),expected_release_id:randomUUID(),release_id:randomUUID(),title:'t',rationale:'r',topics:[],
   nodes:[{id:node,parent_id:null,title:'Nó',position:0,topic_revision_id:topicRevision}],
   sources:[{id:sourceId,revision_id:sourceRevision,key:'cgu-src-test-1',title:'Lei',kind:'law',excerpt,locator:'art. 1',rights_notes:'dominio publico'}],
   contents,adoptions:[]});
  const manifestHash=digest(manifest);
  packet={policy:'study-editorial-v1',batch_id:randomUUID(),batch_version:1,manifest_hash:manifestHash,subject_id:manifest.subject_id,
   expected_release_id:manifest.expected_release_id,release_id:manifest.release_id,topics:[],nodes:manifest.nodes,adoptions:[],
   content:manifest.contents.map((c:any)=>({revision_id:c.revision_id,item_id:c.id,kind:c.kind,payload:c.payload,family_id:null,author_label:c.author_label,
    generation_metadata:c.generation_metadata,origin:c.origin,alignments:[],sources:[{revision_id:sourceRevision,content_locator:'art. 1',excerpt,checksum:sha(excerpt),checksum_kind:'excerpt_utf8_sha256'}]})),
   changed_revision_ids:manifest.contents.map((c:any)=>c.revision_id).sort(),validation_revision_ids:manifest.contents.map((c:any)=>c.revision_id).sort(),
   new_topic_revision_ids:[],coverage:[],grounding:true,carried_validation:[]};
  write('manifest.json',manifest);write('rubric/theory-source-rubric-v1.md','# Rubrica\n');
  const reviewer={validator:'claude-code-subagent',model_requested:'opus',model_self_reported:MODEL,agent_type:'study-theory-source-reviewer',
   rubric_version:'theory-source-rubric-v1',rubric_file:'rubric/theory-source-rubric-v1.md',rubric_sha256:sha('# Rubrica\n')};
  registry={schema_version:3,overall:'pass',evidence_class:'independent_agent_review_not_API_semantic_receipt',manifests:[{
   file:'manifest.json',manifest_hash:manifestHash,packet_hash:digest(packet),subject_id:manifest.subject_id,expected_release_id:manifest.expected_release_id,release_id:manifest.release_id,
   batch_id:packet.batch_id,batch_version:1,reviewer,raw_output_file:'review-raw/batch-01.r1.json',raw_output_sha256:'',review_file:'review-files/batch-01.json',review_sha256:'',
   revision_outcomes:packet.content.map((c:any)=>({revision_id:c.revision_id,decision:'pass',answer:null,reviewed_packet_content_hash:digest(c),reason:'Regras fiéis ao excerto citado.'})),
   topic_outcomes:[]}]};
  rebuild();
  validator=new AgentReviewValidator(temp,temp+'/review-registry.json',claudeProfile);
 });
 afterEach(()=>fs.rmSync(temp,{recursive:true,force:true}));
 const run=async(p:any=packet)=>(await validator.validate(p)) as any;
 const expectFail=async(code:string,p:any=packet)=>{const r=await run(p);expect(r.result).toEqual({decision:'fail',items:[],topics:[],reason:'ARTIFACT_MISMATCH:'+code});expect(r.costMicrousd).toBe(0);};

 test('identity: provider/model are the Claude profile; Sol default unchanged',()=>{
  expect(validator.provider).toBe('claude-code-subagent');expect(validator.model).toBe(MODEL);expect(validator.mode).toBe('local_review');
  const sol=new AgentReviewValidator(temp,temp+'/x.json');
  expect(sol.provider).toBe('offline-agent-artifact');expect(sol.model).toBe('gpt-6.1-sol');
 });
 test('valid v3 artifact passes; no reason mentions Sol; Portuguese words and renamed author_output_sha256 are fine',async()=>{
  const r=await run();
  expect(r.result.decision).toBe('pass');expect(r.result.items).toHaveLength(2);
  expect(r.result.items.every((i:any)=>i.decision==='pass'&&i.answer===null)).toBe(true);
  expect(JSON.stringify(r.result)).not.toMatch(/\bSol\b|gpt-6\.1-sol/);
  expect(r.result.reason).toContain(MODEL);expect(r.result.reason).toContain('not Claude API semantic validation');
  expect(packet.content[0].payload.body_markdown).toContain('solicitação');
 });
 test('Sol string inside prior_revision only is allowed (hash reference of history)',async()=>{
  expect(JSON.stringify(packet.content[0].generation_metadata.prior_revision)).toContain('gpt-6.1-sol');
  expect((await run()).result.decision).toBe('pass');
 });
 test.each<[string,string,()=>void]>([
  ['model at registry top level','REVIEW_PROFILE_MISMATCH',()=>{registry.model=MODEL;flush();}],
  ['Sol registry (schema v2 + model)','REVIEW_PROFILE_MISMATCH',()=>{registry.schema_version=2;registry.model='gpt-6.1-sol';flush();}],
  ['duplicate manifest entry','REVIEW_MANIFEST_AMBIGUOUS',()=>{registry.manifests.push(clone(entry()));flush();}],
  ['unknown manifest','REVIEW_MANIFEST_NOT_APPROVED',()=>{entry().manifest_hash='0'.repeat(64);flush();}],
  ['legacy entry without packet_hash','REVIEW_PACKET_HASH_REQUIRED',()=>{delete entry().packet_hash;flush();}],
  ['reviewer Sol model','REVIEW_PROFILE_MISMATCH',()=>{entry().reviewer.model_self_reported='gpt-6.1-sol';flush();}],
  ['reviewer validator Sol','REVIEW_PROFILE_MISMATCH',()=>{entry().reviewer.validator='gpt-6.1-sol';flush();}],
  ['self-reported model differs from env','REVIEW_PROFILE_MISMATCH',()=>{entry().reviewer.model_self_reported='claude-sonnet-5-5';flush();}],
  ['rubric hash mismatch','REVIEW_RUBRIC_MISMATCH',()=>{entry().reviewer.rubric_sha256='0'.repeat(64);flush();}],
  ['raw hash mismatch','REVIEW_RAW_MISMATCH',()=>{entry().raw_output_sha256='0'.repeat(64);flush();}],
  ['raw output decision differs','REVIEW_RAW_MISMATCH',()=>rebuild({raw:r=>{r.revision_outcomes[0].decision='fail';}})],
  ['raw output content digest differs','REVIEW_RAW_MISMATCH',()=>rebuild({raw:r=>{r.revision_outcomes[1].reviewed_packet_content_hash='0'.repeat(64);}})],
  ['raw output other packet','REVIEW_RAW_MISMATCH',()=>rebuild({raw:r=>{r.packet_hash='0'.repeat(64);}})],
  ['raw self-reported model differs','REVIEW_PROFILE_MISMATCH',()=>rebuild({raw:r=>{r.self_reported_model='claude-haiku-5';}})],
  ['raw model is Sol','REVIEW_PROFILE_MISMATCH',()=>rebuild({raw:r=>{r.model='gpt-6.1-sol';}})],
  ['report bound to another packet','REVIEW_REPORT_REUSED',()=>rebuild({report:r=>{r.packet_hash='0'.repeat(64);}})],
  ['report bound to another manifest','REVIEW_REPORT_REUSED',()=>rebuild({report:r=>{r.manifest_hash='0'.repeat(64);}})],
  ['report reviewer differs','REVIEW_PROFILE_MISMATCH',()=>rebuild({report:r=>{r.reviewer.agent_type='other';}})],
  ['report model is Sol','REVIEW_PROFILE_MISMATCH',()=>rebuild({report:r=>{r.model='gpt-6.1-sol';}})],
  ['review file missing (I/O)','REVIEW_FILE_UNREADABLE',()=>fs.rmSync(path.join(temp,'review-files/batch-01.json'))],
  ['raw file missing (I/O)','REVIEW_FILE_UNREADABLE',()=>fs.rmSync(path.join(temp,'review-raw/batch-01.r1.json'))],
  ['review file invalid JSON','REVIEW_JSON_INVALID',()=>{entry().review_sha256=sha(write('review-files/batch-01.json','{nope'));flush();}],
  ['theory outcome with answer','REVIEW_ANSWER_CHANGED',()=>{entry().revision_outcomes[0].answer={correct_option_id:'A'};rebuild();}],
 ])('rejects %s without throwing',async(_n,code,mutate)=>{mutate();await expectFail(code);});
 test.each<[string,(c:any)=>void]>([
  ['author_label starting with Sol',c=>{c.author_label='Sol autor independente CGU 1';}],
  ['author_label containing gpt-6.1-sol',c=>{c.author_label='x gpt-6.1-sol y';}],
  ['active agent_review key',c=>{c.generation_metadata.agent_review={model:'x'};}],
  ['active author_file_sha256 key',c=>{c.generation_metadata.author_file_sha256='a'.repeat(64);}],
  ['active historical_agent_review key',c=>{c.generation_metadata.historical_agent_review={};}],
  ['active acceptance_campaign key',c=>{c.generation_metadata.acceptance_campaign='x';}],
  ['active Sol model string',c=>{c.generation_metadata.source_enrichment.author.model_self_reported='gpt-6.1-sol';}],
 ])('rejects target with %s',async(_n,mutate)=>{
  // Mutate packet content and the manifest entry coherently so only the provenance rule can trip.
  const c=manifest.contents[0],pc=packet.content[0];mutate(c);mutate(pc);
  write('manifest.json',manifest);
  packet.manifest_hash=digest(manifest);entry().manifest_hash=packet.manifest_hash;
  entry().revision_outcomes[0].reviewed_packet_content_hash=digest(pc);entry().packet_hash=digest(packet);
  rebuild();
  await expectFail('REVIEW_PROFILE_MISMATCH');
 });
 test('packet changed after review is not approved',async()=>{const p=clone(packet);p.content[0].payload.summary+=' alterado';await expectFail('REVIEW_PACKET_NOT_APPROVED',p);});
 test('Sol process refuses a v3 registry; Claude process refuses a Sol registry',async()=>{
  const sol=new AgentReviewValidator(temp,temp+'/review-registry.json');
  await expect(sol.validate(packet)).rejects.toThrow('REVIEW_PLAN_NOT_APPROVED');
  registry.schema_version=2;registry.model='gpt-6.1-sol';flush();
  await expectFail('REVIEW_PROFILE_MISMATCH');
 });
});

describe('MCP review profile configuration fails closed',()=>{
 const keys=['STUDY_ENV_FILE','STUDY_EDITORIAL_KEY','STUDY_VALIDATOR','STUDY_ALLOW_LOCAL_REVIEW','STUDY_ALLOW_LOCAL_TEST','STUDY_REVIEW_PROFILE','STUDY_REVIEW_MODEL','STUDY_REVIEW_APPROVAL','STUDY_AUTHOR_ROOT'];
 test.each<[string,Record<string,string>,string]>([
  ['unknown profile',{STUDY_VALIDATOR:'local_review',STUDY_ALLOW_LOCAL_REVIEW:'true',STUDY_REVIEW_PROFILE:'other'},'UNKNOWN_REVIEW_PROFILE'],
  ['profile with claude validator',{STUDY_VALIDATOR:'claude',STUDY_REVIEW_PROFILE:'claude-code-subagent',STUDY_REVIEW_MODEL:MODEL},'REVIEW_PROFILE_REQUIRES_LOCAL_REVIEW'],
  ['model alone with claude validator',{STUDY_VALIDATOR:'claude',STUDY_REVIEW_MODEL:MODEL},'REVIEW_PROFILE_REQUIRES_LOCAL_REVIEW'],
  ['sol-legacy profile with local_test validator',{STUDY_VALIDATOR:'local_test',STUDY_ALLOW_LOCAL_TEST:'true',STUDY_REVIEW_PROFILE:'sol-legacy'},'REVIEW_PROFILE_REQUIRES_LOCAL_REVIEW'],
  ['claude profile without model',{STUDY_VALIDATOR:'local_review',STUDY_ALLOW_LOCAL_REVIEW:'true',STUDY_REVIEW_PROFILE:'claude-code-subagent'},'REVIEW_MODEL_REQUIRED'],
  ['claude profile with gpt model',{STUDY_VALIDATOR:'local_review',STUDY_ALLOW_LOCAL_REVIEW:'true',STUDY_REVIEW_PROFILE:'claude-code-subagent',STUDY_REVIEW_MODEL:'gpt-6.1-sol'},'REVIEW_MODEL_REQUIRED'],
  ['claude profile with unknown model',{STUDY_VALIDATOR:'local_review',STUDY_ALLOW_LOCAL_REVIEW:'true',STUDY_REVIEW_PROFILE:'claude-code-subagent',STUDY_REVIEW_MODEL:'unknown'},'REVIEW_MODEL_REQUIRED'],
 ])('refuses start: %s',async(_n,env,code)=>{
  const {runMcp}=await import('../src/studies-mcp');
  const previous=Object.fromEntries(keys.map(k=>[k,process.env[k]]));
  try{
   for(const k of keys)delete process.env[k];
   process.env.STUDY_ENV_FILE='/private/tmp/study-intentionally-missing-test.env';process.env.STUDY_EDITORIAL_KEY='test-token-'.repeat(4);
   Object.assign(process.env,env);
   await expect(runMcp()).rejects.toThrow(code);
  }finally{for(const k of keys)if(previous[k]===undefined)delete process.env[k];else process.env[k]=previous[k];}
 });
});
