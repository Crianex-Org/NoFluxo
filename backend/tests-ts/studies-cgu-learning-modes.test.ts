/** Offline oracles/guards only. No real HTTP, Auth, PostgreSQL, providers or devices. */
import {randomUUID} from 'node:crypto';
import {fsrs,createEmptyCard,Rating} from 'ts-fsrs';
import {assertLearningProof,assertPublicSession,assertDiagnosticRows,assertGeneralEligibility,assertProgressDelta,assertFsrsAdvance,assertReviewEligibility,assertReplayUnchanged,parseOptions,runModes,progressReceipt,FINAL_RELEASE} from '../../scripts/studies/verify_cgu_learning_modes';
import {SUBJECT,Candidate} from '../../scripts/studies/verify_cgu_acceptance';
import {SCHEDULER_PARAMETERS} from '../src/services/studies/learner';
const clone=<T>(value:T):T=>JSON.parse(JSON.stringify(value));
function session(mode='diagnostic',count=10):any{return {id:'session',mode,subject_id:SUBJECT,release_id:FINAL_RELEASE,question_count:count,slots:Array.from({length:count},(_,i)=>({id:'slot'+i,item_id:'item'+i,revision_id:'revision'+i,current_evidence_valid:true,ack:null,question:{format:'CE',stem:'Synthetic offline fixture'}}))};}
function proof():any{return {schema:'local-cgu-learning-verification-v1',result:'pass',candidate_index_hash:'frozen',baseline_release:'baseline',final_release:FINAL_RELEASE,event_ids:Array.from({length:60},()=>randomUUID()),read_event_ids:[randomUUID(),randomUUID()],projections_before:{revised:{mastered:true},preserved:{mastered:true}},projections_after:{revised:{mastered:false},preserved:{mastered:true}}};}
const candidate:Candidate={index_hash:'frozen',baseline_release:'baseline',final_release:FINAL_RELEASE,contents:[]};
const options=['--execute-local-modes','--expected-release='+FINAL_RELEASE,'--learning-verification','/private/tmp/after.json','--output','/private/tmp/modes-new.json'];

describe('current-bank learning modes fail-closed authorization and public contracts',()=>{
 test('requires explicit final release, execution flag, prior verification and new output',()=>{
  expect(parseOptions(options)['--expected-release']).toBe(FINAL_RELEASE);
  for(const args of [options.slice(1),options.filter(x=>!x.startsWith('--expected-release')),['--execute-local-modes','--expected-release=intermediate','--learning-verification','a','--output','b'],[...options,'--execute-local-modes'],[...options,'--unknown']])expect(()=>parseOptions(args)).toThrow();
 });
 test('missing execution flag fails before network or file/config access',async()=>{const fetchSpy=jest.spyOn(global,'fetch');await expect(runModes([])).rejects.toThrow('EXPLICIT_FINAL_LOCAL_MODES_REQUIRED');expect(fetchSpy).not.toHaveBeenCalled();fetchSpy.mockRestore();});
 test('passed before/after proof must match frozen candidate and actual mastery transition',()=>{
  expect(()=>assertLearningProof(proof(),candidate)).not.toThrow();for(const mutate of [(p:any)=>p.result='failed',(p:any)=>p.candidate_index_hash='other',(p:any)=>p.final_release='intermediate',(p:any)=>p.projections_after.revised.mastered=true,(p:any)=>p.projections_after.preserved.mastered=false,(p:any)=>p.event_ids[0]=p.event_ids[1]]){const p=proof();mutate(p);expect(()=>assertLearningProof(p,candidate)).toThrow();}
 });
 test('diagnostic/general exactly10; review bounded1..10; stale slots and spoilers are rejected',()=>{
  expect(()=>assertPublicSession(session(),'diagnostic')).not.toThrow();expect(()=>assertPublicSession(session('general'),'general')).not.toThrow();expect(()=>assertPublicSession(session('review',1),'review')).not.toThrow();
  for(const [mode,n]of [['diagnostic',9],['general',11],['review',0],['review',11]] as [string,number][])expect(()=>assertPublicSession(session(mode,n),mode)).toThrow('BOUNDED_MODE_COUNT_REQUIRED');
  const stale=session();stale.slots[0].current_evidence_valid=false;expect(()=>assertPublicSession(stale,'diagnostic')).toThrow('DISTINCT_CURRENT_UNANSWERED_SLOTS_REQUIRED');const spoiler=session();spoiler.slots[0].question.correct_boolean=true;expect(()=>assertPublicSession(spoiler,'diagnostic')).toThrow('PUBLIC_SESSION_CONTAINS_PRIVATE_FIELDS');
 });
 test('saved progress receipts contain metrics and IDs but no content text or answer keys',()=>{const receipt=progressReceipt({topic_revision_id:'topic',valid_attempts:10,title:'private content title',stem:'private stem',correct_answer:'A',explanation:'private explanation',known:true});expect(receipt).toMatchObject({topic_revision_id:'topic',valid_attempts:10,known:true});for(const field of ['title','stem','correct_answer','explanation'])expect(receipt).not.toHaveProperty(field);});
 test('diagnostic requires10 unique items and families, not only10slots',()=>{
  const rows=Array.from({length:10},(_,i)=>({item_id:'q'+i,family_id:'family'+i}));expect(()=>assertDiagnosticRows(rows)).not.toThrow();rows[9].family_id=rows[0].family_id;expect(()=>assertDiagnosticRows(rows)).toThrow('TEN_DISTINCT_DIAGNOSTIC_FAMILIES_REQUIRED');rows[9].family_id='family9';rows[9].item_id=rows[0].item_id;expect(()=>assertDiagnosticRows(rows)).toThrow('TEN_DISTINCT_DIAGNOSTIC_FAMILIES_REQUIRED');
 });
 test('general questions must assess a genuinely learned current topic',()=>{const rows=Array.from({length:10},()=>({assesses:['learned','secondary']}));expect(()=>assertGeneralEligibility(rows,new Set(['learned']))).not.toThrow();expect(()=>assertGeneralEligibility(rows,new Set(['unknown']))).toThrow('GENERAL_REQUIRES_LEARNED_TOPICS');});
});

describe('completed mode projection and idempotent FSRS oracles',()=>{
 function projections(){const before={release_id:FINAL_RELEASE,topics:[{topic_revision_id:'topic',valid_attempts:0,known:false,learned:false,mastered:false,last10_correct:0,practice_completed:false}]};const after=clone(before);Object.assign(after.topics[0],{valid_attempts:10,known:true,learned:true,mastered:true,last10_correct:8});const rows=Array.from({length:10},()=>({assesses:['topic']}));return {before,after,rows};}
 test('complete diagnostic10/8 causes known/learned/mastered without claiming practice',()=>{const {before,after,rows}=projections();expect(()=>assertProgressDelta(before,after,rows,'diagnostic','topic')).not.toThrow();after.topics[0].last10_correct=7;expect(()=>assertProgressDelta(before,after,rows,'diagnostic','topic')).toThrow('DIAGNOSTIC_TEN_EIGHT_KNOWN_TRANSITION_REQUIRED');});
 test('general/review add only actual slots and preserve diagnostic/practice flags',()=>{const {before,after,rows}=projections();after.topics[0].known=false;for(const mode of ['general','review'])expect(()=>assertProgressDelta(before,after,rows,mode,'topic')).not.toThrow();after.topics[0].practice_completed=true;expect(()=>assertProgressDelta(before,after,rows,'review','topic')).toThrow('GENERAL_REVIEW_CANNOT_COMPLETE_DIAGNOSTIC_OR_PRACTICE');after.topics[0].practice_completed=false;after.topics[0].valid_attempts=11;expect(()=>assertProgressDelta(before,after,rows,'general','topic')).toThrow('MODE_VALID_ATTEMPT_DELTA_REQUIRED');});
 function cards(compatible:boolean){const firstDate=new Date('2026-10-15T12:00:00.000Z'),now=new Date('2026-10-15T12:05:00.000Z'),scheduler=fsrs(SCHEDULER_PARAMETERS);const old=clone(scheduler.next(createEmptyCard(firstDate),firstDate,Rating.Again).card);const before={evidence_hash:compatible?'current':'stale',card:old};const reference=clone(scheduler.next(compatible?old:createEmptyCard(now),now,Rating.Good).card);const ack={attempt_id:'attempt',correct:true,accepted_at:now.toISOString(),review_due:reference.due};const after={evidence_hash:'current',card:reference,parameters:clone(SCHEDULER_PARAMETERS),scheduler_version:'ts-fsrs@5.4.2',last_attempt_id:'attempt',due:reference.due};return {before,after,ack,slot:{evidence_hash:'current'}};}
 test.each([false,true])('FSRS persists exact schedule and correct reset/increment when prior compatible=%s',compatible=>{const {before,after,ack,slot}=cards(compatible);expect(()=>assertFsrsAdvance(before,after,slot,ack)).not.toThrow();const wrong=clone(after);wrong.card.reps++;expect(()=>assertFsrsAdvance(before,wrong,slot,ack)).toThrow('FSRS_REPS_AND_DUE_TRANSITION_REQUIRED');});
 test('FSRS due, parameters, last attempt and full card roundtrip are independently checked',()=>{const {before,after,ack,slot}=cards(true);const due=clone(after);due.due=new Date('2026-10-15T12:06:00Z');expect(()=>assertFsrsAdvance(before,due,slot,ack)).toThrow('FSRS_REPS_AND_DUE_TRANSITION_REQUIRED');const parameters=clone(after);parameters.parameters.enable_fuzz=true;expect(()=>assertFsrsAdvance(before,parameters,slot,ack)).toThrow('FSRS_CURRENT_VERSION_PARAMETERS_REQUIRED');const changed=clone(after);changed.card.stability+=0.1;expect(()=>assertFsrsAdvance(before,changed,slot,ack)).toThrow('FSRS_PERSISTED_CARD_ROUNDTRIP_REQUIRED');});
 test('same-event retry must preserve exact ACK,1row,card and progress',()=>{const state={event_count:1,attempt_hash:'immutable',card_hash:'one-transition',progress_hash:'once'},ack={event_id:'same',attempt_id:'attempt',accepted_seq:'42'};expect(()=>assertReplayUnchanged(state,clone(state),ack,clone(ack))).not.toThrow();for(const patch of [{event_count:2},{card_hash:'twice'},{progress_hash:'counted-twice'},{attempt_hash:'changed'}])expect(()=>assertReplayUnchanged(state,{...state,...patch},ack,ack)).toThrow('RETRY_MUST_NOT_ADVANCE_ATTEMPT_FSRS_OR_PROGRESS');expect(()=>assertReplayUnchanged(state,state,ack,{...ack,accepted_seq:'43'})).toThrow('RETRY_MUST_NOT_ADVANCE_ATTEMPT_FSRS_OR_PROGRESS');});
});


describe('review eligibility separates elapsed schedule from stale-evidence reset',()=>{
 const slot={item_id:'item',revision_id:'current-revision',evidence_hash:'current'};
 function persisted(stale=false,due='2026-10-15T12:04:59.000Z'):any{return {item_id:'item',evidence_hash:stale?'old':'current',due,observed_at:'2026-10-15T12:05:00.000Z'};}
 function server(stale=false,due='2026-10-15T12:04:59.000Z'):any{return {item_id:'item',revision_id:'current-revision',stale_evidence:stale,due};}
 test('compatible persisted due<=DB observation is current-evidence elapsed-time coverage',()=>{
  for(const due of ['2026-10-15T12:04:59.000Z','2026-10-15T12:05:00.000Z'])expect(assertReviewEligibility(persisted(false,due),slot,server(false,due))).toMatchObject({kind:'current_evidence_time_due',prior_due:due,observed_at:'2026-10-15T12:05:00.000Z',server_stale_evidence:false});
 });
 test('future compatible card is not time-due even if included in server list',()=>{expect(()=>assertReviewEligibility(persisted(false,'2026-10-15T12:06:00.000Z'),slot,server(false,'2026-10-15T12:06:00.000Z'))).toThrow('CURRENT_REVIEW_NOT_TIME_DUE');});
 test('stale future card is valid reset eligibility but never elapsed-time coverage',()=>{
  const result=assertReviewEligibility(persisted(true,'2026-11-15T12:00:00.000Z'),slot,server(true,'2026-10-15T12:05:00.000Z'));
  expect(result).toMatchObject({kind:'stale_evidence_reset_due',stored_evidence_hash:'old',current_evidence_hash:'current',prior_due:'2026-11-15T12:00:00.000Z',server_stale_evidence:true});
 });
 test('missing/malformed persisted card, hash or DB timestamps cannot establish eligibility',()=>{
  for(const card of [null,{}, {...persisted(),item_id:'other'}, {...persisted(),evidence_hash:''}, {...persisted(),due:null}, {...persisted(),due:'invalid'}, {...persisted(),observed_at:undefined}, {...persisted(),observed_at:'invalid'}])expect(()=>assertReviewEligibility(card,slot,server())).toThrow('PERSISTED_REVIEW_ELIGIBILITY_REQUIRED');
 });
 test('API membership must match exact current revision and persisted stale marker',()=>{
  for(const api of [undefined,{...server(),item_id:'other'},{...server(),revision_id:'old-revision'},{...server(),stale_evidence:true},{...server(),stale_evidence:undefined}])expect(()=>assertReviewEligibility(persisted(),slot,api)).toThrow('SERVER_REVIEW_EVIDENCE_DISAGREES');
  expect(()=>assertReviewEligibility(persisted(),slot,server(false,'2026-10-15T12:04:58.000Z'))).toThrow('SERVER_REVIEW_DUE_DIFFERS');
 });
});
