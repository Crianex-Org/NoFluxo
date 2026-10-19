/** Offline acceptance-oracle/guard tests. No sockets, DB, Auth or providers. */
import fs from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {assertConfig,assertHead,assertImmutable,controlledAnswer,confined,loadCandidate,privateOutput,project,repeatedSlots,runAcceptance,selectTargets,SUBJECT,PRESERVED_TOPIC,REVISED_THEORY_REVISION} from '../../scripts/studies/verify_cgu_acceptance';
import {digest,sha} from '../src/services/studies/contracts';

const topic=randomUUID(),item=randomUUID();
const q={item_id:item,kind:'question',evidence_hash:'old',assesses:[topic],teaches:[]};
const theory={item_id:'theory',kind:'theory',evidence_hash:'theory-old',assesses:[],teaches:[topic]};
function attempts(count=10):any[]{return Array.from({length:count},(_,i)=>({event_id:randomUUID(),accepted_seq:String(90071992547409930n+BigInt(i)),correct:i<8,stale_at_accept:false,item_id:item,evidence_hash:'old',assesses:[topic],session_id:'repeat-'+i,session_topic:topic,mode:'practice'}));}
const env={STUDY_SUPABASE_URL:'http://127.0.0.1:58421',STUDY_LEARNER_PORT:'58430',STUDY_ALLOW_DEVELOPMENT_CONTENT:'true',STUDY_TEST_B_USER_ID:randomUUID(),STUDY_TEST_B_EMAIL:'qa-b@studies.local.invalid',STUDY_TEST_B_PASSWORD:'synthetic-test-password',STUDY_SUPABASE_ANON_KEY:'a'.repeat(48)};

describe('CGU learner acceptance independent oracle and immutable receipts',()=>{
 test('8 of last10 repeat attempts grants mastery without claiming full practice or diagnostic',()=>{
  const p=project(topic,[q,theory],attempts(),[]);expect(p).toEqual({valid_attempts:10,last10_correct:8,mastered:true,practice_completed:false,known:false,learned:true,theory_read:false});
 });
 test('uses server bigint ordering and current last10, not original8 successes',()=>{
  const rows=attempts();rows.push({...rows[0],event_id:randomUUID(),accepted_seq:'90071992547409940',correct:false});expect(project(topic,[q],rows,[])).toMatchObject({valid_attempts:11,last10_correct:7,mastered:false});
 });
 test('payload evidence replacement invalidates current learning but does not mutate input ledger',()=>{
  const rows=attempts(),before=digest(rows);const p=project(topic,[{...q,evidence_hash:'new'}],rows,[]);expect(p).toMatchObject({valid_attempts:0,last10_correct:0,mastered:false});expect(digest(rows)).toBe(before);
 });
 test('revision ID and metadata changes alone preserve evidence and original theory reading',()=>{
  const p=project(topic,[{...q,revision_id:'new-metadata-revision'},theory],attempts(),[{item_id:'theory',evidence_hash:'theory-old'}]);expect(p).toMatchObject({mastered:true,theory_read:true});
  expect(project(topic,[q,{...theory,evidence_hash:'theory-new'}],attempts(),[{item_id:'theory',evidence_hash:'theory-old'}]).theory_read).toBe(false);
 });
 test('stale-at-accept and other-topic rows never grant current progress',()=>{
  expect(project(topic,[q],attempts().map(a=>({...a,stale_at_accept:true})),[]).valid_attempts).toBe(0);
  expect(project(topic,[q],attempts().map(a=>({...a,assesses:[randomUUID()]})),[]).valid_attempts).toBe(0);
 });
 test('practice10 with low accuracy remains completed separately from mastery',()=>{
  const rows=attempts().map(a=>({...a,session_id:'full',correct:false}));expect(project(topic,[q],rows,[])).toMatchObject({practice_completed:true,known:false,mastered:false,learned:true});
 });
 test('diagnostic10/8 is known while completed exam attempts cannot complete practice',()=>{
  const rows=attempts().map(a=>({...a,mode:'diagnostic',session_id:'diagnostic'}));expect(project(topic,[q],rows,[])).toMatchObject({known:true,practice_completed:false});
  expect(project(topic,[q],rows.map(a=>({...a,mode:'exam',session_topic:null})),[])).toMatchObject({known:false,practice_completed:false,mastered:true});
 });
 test('immutable row/slot/read/card hashes reject any before/after modification',()=>{
  const before={attempts:[{event_id:'event',row_hash:'row',slot_hash:'slot'}],reads:[],cards:[]};expect(()=>assertImmutable(before,structuredClone(before))).not.toThrow();expect(()=>assertImmutable(before,{...before,attempts:[{event_id:'event',row_hash:'changed',slot_hash:'slot'}]})).toThrow('IMMUTABLE_LEARNER_EVIDENCE_CHANGED');
 });
 test('repeat plan pins one eligible item across10 precreated sessions',()=>{
  const sessions=Array.from({length:10},(_,i)=>({id:'s'+i,slots:Array.from({length:10},(_,j)=>({id:`slot-${i}-${j}`,item_id:'q'+j}))}));const slots=repeatedSlots(sessions,['q4']);expect(slots).toHaveLength(10);expect(new Set(slots.map(s=>s.item_id))).toEqual(new Set(['q4']));expect(new Set(slots.map(s=>s.id)).size).toBe(10);
  expect(()=>repeatedSlots(sessions.slice(1),['q4'])).toThrow('TEN_PINNED_SESSIONS_REQUIRED');expect(()=>repeatedSlots(sessions,['missing'])).toThrow('PRESERVED_ITEM_NOT_IN_SESSION_WINDOW');sessions[9].slots[4].item_id='different';expect(()=>repeatedSlots(sessions,['q4'])).toThrow('REPEATED_ITEM_NOT_PINNED');
 });
 test('controlled CE answers preserve boolean meaning and reject string coercion',()=>{
  expect(controlledAnswer({format:'CE',correct_boolean:false},true)).toBe(false);
  expect(controlledAnswer({format:'CE',correct_boolean:false},false)).toBe(true);
  expect(()=>controlledAnswer({format:'CE',correct_boolean:'false'},true)).toThrow('INVALID_CONTROLLED_ANSWER');
 });
 test.each(['ABCD','ABCDE'])('controlled %s correct and wrong answers are actual distinct options',format=>{
  const ids=format.split(''),correctId=ids[ids.length-1];
  const payload={format,correct_option_id:correctId,options:ids.map(id=>({id}))};
  const before=digest(payload);
  expect(controlledAnswer(payload,true)).toBe(correctId);
  const wrong=controlledAnswer(payload,false);
  expect(ids).toContain(wrong);
  expect(wrong).not.toBe(correctId);
  expect(digest(payload)).toBe(before);
 });
 test('unknown formats, absent correct keys and missing wrong alternatives fail closed',()=>{
  for(const correct of [true,false]){
   expect(()=>controlledAnswer({format:'ABCDEF',correct_option_id:'A',options:[{id:'A'},{id:'B'}]},correct)).toThrow('INVALID_CONTROLLED_ANSWER');
   expect(()=>controlledAnswer({format:'ABCDE',correct_option_id:'Z',options:[{id:'A'},{id:'B'}]},correct)).toThrow('INVALID_CONTROLLED_ANSWER');
  }
  expect(()=>controlledAnswer({format:'ABCDE',correct_option_id:'E',options:[{id:'E'}]},false)).toThrow('INVALID_CONTROLLED_ANSWER');
 });
});

// verify_cgu_acceptance only accepts private outputs under macOS /private/tmp (local QA tool), so these gates run only on macOS.
(process.platform==='darwin'?describe:describe.skip)('CGU learner acceptance fail-closed local/candidate gates',()=>{
 let folder:string;
 beforeEach(()=>{folder=fs.mkdtempSync('/private/tmp/nofluxo-learning-acceptance-test-');});
 afterEach(()=>{fs.rmSync(folder,{recursive:true,force:true});});
 function candidate(){
  const baseline=randomUUID(),release=randomUUID(),node=randomUUID(),old=randomUUID();
  const manifest={subject_id:SUBJECT,expected_release_id:baseline,release_id:release,title:'Synthetic acceptance test',rationale:'Offline only',nodes:[{id:node,parent_id:null,title:'Topic',position:0,topic_revision_id:topic}],sources:[],contents:[{id:randomUUID(),revision_id:randomUUID(),kind:'question',origin:'human_authored',expected_library_revision_id:old,payload:{format:'CE',stem:'Synthetic',correct_boolean:true},family_id:randomUUID(),author_label:'test',generation_metadata:{},alignments:[{topic_revision_id:topic,role:'assesses',objective_keys:[]}],sources:[{source_revision_id:randomUUID(),locator:'Synthetic'}],placements:[{node_id:node,purpose:'guided'}]}],topics:[],adoptions:[]};
  const raw=JSON.stringify(manifest);fs.writeFileSync(path.join(folder,'one.json'),raw);const index={schema:'local-cgu-acceptance-candidate-v1',subject_id:SUBJECT,expected_adoption_count:4096,expected_release_id:baseline,batches:[{name:'one',file:'one.json',sha256:sha(raw)}]};fs.writeFileSync(path.join(folder,'batch-index.json'),JSON.stringify(index));return {index,manifest,baseline,release};
 }
 test('local QA guard rejects hosted URLs, ports, guests and missing synthetic fields',()=>{
  expect(()=>assertConfig(env)).not.toThrow();for(const patch of [{STUDY_SUPABASE_URL:'https://hosted.supabase.co'},{STUDY_SUPABASE_URL:'http://127.0.0.1:58421/auth'},{STUDY_LEARNER_PORT:'3000'},{STUDY_ALLOW_DEVELOPMENT_CONTENT:'false'},{STUDY_TEST_B_USER_ID:'guest'},{STUDY_TEST_B_EMAIL:'real@example.com'},{STUDY_TEST_B_PASSWORD:''}])expect(()=>assertConfig({...env,...patch})).toThrow();
 });
 test('prepare and verify require exact release head',()=>{expect(()=>assertHead('same','same')).not.toThrow();expect(()=>assertHead('intermediate','final')).toThrow('EXPECTED_RELEASE_CHANGED');});
 test('candidate binds baseline/final releases and exact manifest bytes',()=>{
  const f=candidate(),loaded=loadCandidate(folder);expect(loaded.baseline_release).toBe(f.baseline);expect(loaded.final_release).toBe(f.release);expect(loaded.contents).toHaveLength(1);fs.appendFileSync(path.join(folder,'one.json'),' ');expect(()=>loadCandidate(folder)).toThrow('FROZEN_MANIFEST_CHANGED');
 });
 test('candidate path traversal and symlinks cannot select external manifests',()=>{
  candidate();expect(()=>confined(folder,'../'+path.basename(folder)+'/one.json')).not.toThrow();fs.symlinkSync(path.join(folder,'one.json'),path.join(folder,'link.json'));expect(()=>confined(folder,'link.json')).toThrow('CONFINED_CANDIDATE_FILE_REQUIRED');expect(()=>confined(folder,'/etc/passwd')).toThrow('CONFINED_CANDIDATE_FILE_REQUIRED');expect(()=>confined(folder,'../../../../etc/passwd')).toThrow('CONFINED_CANDIDATE_FILE_REQUIRED');
 });
 test('wrong subject, new item and duplicate candidate targets are rejected',()=>{
  const f=candidate();f.index.subject_id=randomUUID();fs.writeFileSync(path.join(folder,'batch-index.json'),JSON.stringify(f.index));expect(()=>loadCandidate(folder)).toThrow('FROZEN_CANDIDATE_REQUIRED');f.index.subject_id=SUBJECT;f.index.batches.push(f.index.batches[0]);fs.writeFileSync(path.join(folder,'batch-index.json'),JSON.stringify(f.index));expect(()=>loadCandidate(folder)).toThrow('REPLACEMENT_CANDIDATE_REQUIRED');
 });
 test('new private output refuses existing paths and repository paths',()=>{
  const output=path.join(fs.realpathSync(folder),'new.json');expect(()=>privateOutput(output)).not.toThrow();fs.writeFileSync(output,'{}');expect(()=>privateOutput(output)).toThrow('NEW_PRIVATE_OUTPUT_REQUIRED');expect(()=>privateOutput(path.resolve('should-not-be-created.json'))).toThrow('NEW_PRIVATE_OUTPUT_REQUIRED');
 });
 test('missing explicit prepare flag fails before config, network or database',async()=>{
  const fetchSpy=jest.spyOn(global,'fetch');await expect(runAcceptance(['prepare','--candidate',folder,'--output',path.join(folder,'no.json')])).rejects.toThrow('EXPLICIT_PREPARE_OR_VERIFY_REQUIRED');expect(fetchSpy).not.toHaveBeenCalled();fetchSpy.mockRestore();expect(fs.existsSync(path.join(folder,'no.json'))).toBe(false);
 });
 test('selection requires fully revised20 and mixed13/7 fingerprints, rather than counts alone',()=>{
  const revisedTopic=randomUUID(),changedTheory='8a6d2db7-1111-4111-8111-111111111111';const roster:any[]=[{item_id:changedTheory,revision_id:REVISED_THEORY_REVISION,kind:'theory',teaches:[revisedTopic],assesses:[],evidence_hash:'old-theory'},{item_id:'kept-theory',kind:'theory',teaches:[PRESERVED_TOPIC],assesses:[],evidence_hash:'kept-theory'}];const predicted=new Map<string,any>([[changedTheory,{evidence_hash:'new-theory'}]]);
  for(let i=0;i<20;i++){const id='revised-'+i;roster.push({item_id:id,kind:'question',assesses:[revisedTopic],payload_hash:'old',evidence_hash:'old'});predicted.set(id,{payload_hash:'new',evidence_hash:'new'});roster.push({item_id:'mixed-'+i,kind:'question',assesses:[PRESERVED_TOPIC],payload_hash:'old',evidence_hash:'old'});if(i<7)predicted.set('mixed-'+i,{payload_hash:'new',evidence_hash:'new'});}
  const targets=selectTargets(roster,predicted);expect(targets.map(t=>t.role)).toEqual(['revised','preserved']);expect(targets[1].eligible).toHaveLength(13);roster[0].revision_id=randomUUID();expect(()=>selectTargets(roster,predicted)).toThrow('EXACT_REVISED_THEORY_REQUIRED');roster[0].revision_id=REVISED_THEORY_REVISION;predicted.set('mixed-19',{payload_hash:'old',evidence_hash:'alignment-change'});expect(()=>selectTargets(roster,predicted)).toThrow('EXPECTED_MIXED_TOPIC_13_PRESERVED_7_CHANGED');
 });
});
