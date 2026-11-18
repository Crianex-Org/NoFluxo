/** Owner-coordinated LOCAL HTTP learning modes only. Importing performs no I/O.
 * --execute-local-modes --expected-release=<final UUID> --learning-verification <private-after-proof>
 * --output <NEW /private/tmp/file.json> [--candidate <frozen-directory>]
 * Exactly three learner sessions, at most30 distinct attempts, one explicit same-event retry.
 * Auth JWT/controlled keys stay in memory; PostgreSQL transactions are READ ONLY.
 */
import fs from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import dotenv from '../../backend/node_modules/dotenv';
import {fsrs,createEmptyCard,Rating} from '../../backend/node_modules/ts-fsrs';
import {localPool,verifyTarget} from '../../backend/src/services/studies/database';
import {digest,requireCondition,EditorialError} from '../../backend/src/services/studies/contracts';
import {SCHEDULER_PARAMETERS} from '../../backend/src/services/studies/learner';
import {assertConfig,assertHead,privateOutput,controlledAnswer,loadCandidate,Candidate,SUBJECT,REVISED_THEORY_REVISION} from './verify_cgu_acceptance';
type Row=Record<string,any>;
type Pool=ReturnType<typeof localPool>;
export const FINAL_RELEASE='846d5609-2aa8-56a9-aec5-36db88d0fcdd';
const root=path.resolve(__dirname,'../..'),AUTH='http://127.0.0.1:58421',API='http://127.0.0.1:58430/studies';
function check(ok:unknown,code:string):asserts ok {requireCondition(ok,code);}
export function parseOptions(args:string[]):Record<string,string> {
 const options:Record<string,string>={};for(let i=0;i<args.length;i++){const [name,...tail]=args[i].split('=');check(['--execute-local-modes','--expected-release','--learning-verification','--output','--candidate'].includes(name)&&options[name]===undefined,'INVALID_MODES_ARGUMENTS');if(name==='--execute-local-modes'){check(tail.length===0,'INVALID_MODES_ARGUMENTS');options[name]='true';}else{const value=tail.length?tail.join('='):args[++i];check(typeof value==='string'&&value.length>0&&!value.startsWith('--'),'INVALID_MODES_ARGUMENTS');options[name]=value;}}
 check(options['--execute-local-modes']==='true'&&options['--expected-release']===FINAL_RELEASE&&!!options['--learning-verification']&&!!options['--output'],'EXPLICIT_FINAL_LOCAL_MODES_REQUIRED');return options;
}
export function assertLearningProof(proof:Row,candidate:Candidate):void {
 check(proof.schema==='local-cgu-learning-verification-v1'&&proof.result==='pass'&&proof.candidate_index_hash===candidate.index_hash&&proof.final_release===FINAL_RELEASE&&proof.baseline_release===candidate.baseline_release&&candidate.final_release===FINAL_RELEASE,'PASSED_BEFORE_AFTER_VERIFICATION_REQUIRED');
 check(proof.event_ids?.length===60&&new Set(proof.event_ids).size===60&&proof.read_event_ids?.length===2&&proof.projections_before?.revised?.mastered===true&&proof.projections_before?.preserved?.mastered===true&&proof.projections_after?.revised?.mastered===false&&proof.projections_after?.preserved?.mastered===true,'BEFORE_AFTER_EVIDENCE_CONTRACT_REQUIRED');
}
function privateJson(file:string):Row {
 const s=fs.lstatSync(file);check(s.isFile()&&!s.isSymbolicLink()&&s.nlink===1&&s.uid===process.getuid?.()&&(s.mode&0o777)===0o600,'PRIVATE_OWNER_FILE_REQUIRED');return JSON.parse(fs.readFileSync(file,'utf8'));
}
function save(file:string,value:unknown,create=false):void {const text=JSON.stringify(value,null,2)+'\n';if(create){fs.writeFileSync(file,text,{flag:'wx',mode:0o600});return;}const temp=file+'.'+randomUUID()+'.tmp';fs.writeFileSync(temp,text,{flag:'wx',mode:0o600});fs.renameSync(temp,file);}
async function select<T>(pool:Pool,fn:(c:any)=>Promise<T>):Promise<T>{const c=await pool.connect();try{await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');await verifyTarget(c);const v=await fn(c);await c.query('COMMIT');return v;}catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}}
export function assertPublicSession(session:Row,mode:string):void {
 check(session.mode===mode&&session.subject_id===SUBJECT&&session.release_id===FINAL_RELEASE&&typeof session.id==='string'&&Array.isArray(session.slots),'FINAL_PUBLIC_SESSION_REQUIRED');const n=session.slots.length;
 check(session.question_count===n&&(mode==='review'?n>=1&&n<=10:n===10),'BOUNDED_MODE_COUNT_REQUIRED');
 check(new Set(session.slots.map((s:Row)=>s.id)).size===n&&new Set(session.slots.map((s:Row)=>s.item_id)).size===n&&session.slots.every((s:Row)=>s.current_evidence_valid===true&&s.ack===null),'DISTINCT_CURRENT_UNANSWERED_SLOTS_REQUIRED');
 const forbidden=new Set(['correct_answer','correct_boolean','correct_option_id','correct','explanation','distractor_explanations','generation_metadata','source_excerpt']);
 function walk(value:any):void {if(!value||typeof value!=='object')return;for(const [k,v]of Object.entries(value)){check(!forbidden.has(k),'PUBLIC_SESSION_CONTAINS_PRIVATE_FIELDS');walk(v);}}
 walk(session);
}
export function assertDiagnosticRows(rows:Row[]):void {check(rows.length===10&&new Set(rows.map(r=>r.item_id)).size===10&&rows.every(r=>typeof r.family_id==='string')&&new Set(rows.map(r=>r.family_id)).size===10,'TEN_DISTINCT_DIAGNOSTIC_FAMILIES_REQUIRED');}
export function assertGeneralEligibility(rows:Row[],learned:Set<string>):void {check(rows.length===10&&rows.every(r=>r.assesses.some((topic:string)=>learned.has(topic))),'GENERAL_REQUIRES_LEARNED_TOPICS');}
export function assertProgressDelta(before:Row,after:Row,rows:Row[],mode:string,topic:string):void {
 assertHead(before.release_id,FINAL_RELEASE);assertHead(after.release_id,FINAL_RELEASE);check(Array.isArray(before.topics)&&Array.isArray(after.topics)&&digest(before.topics.map((t:Row)=>t.topic_revision_id).sort())===digest(after.topics.map((t:Row)=>t.topic_revision_id).sort()),'COMPLETE_PROGRESS_TOPIC_SET_REQUIRED');const additions=new Map<string,number>();for(const row of rows)for(const t of new Set<string>(row.assesses))additions.set(t,(additions.get(t)??0)+1);
 for(const t of after.topics){const old=before.topics.find((x:Row)=>x.topic_revision_id===t.topic_revision_id);check(!!old&&t.valid_attempts===old.valid_attempts+(additions.get(t.topic_revision_id)??0),'MODE_VALID_ATTEMPT_DELTA_REQUIRED');if(mode!=='diagnostic')check(t.known===old.known&&t.practice_completed===old.practice_completed,'GENERAL_REVIEW_CANNOT_COMPLETE_DIAGNOSTIC_OR_PRACTICE');}
 if(mode==='diagnostic'){const t=after.topics.find((x:Row)=>x.topic_revision_id===topic),old=before.topics.find((x:Row)=>x.topic_revision_id===topic);check(!!t&&!!old&&!old.known&&t.known===true&&t.learned===true&&t.mastered===true&&t.last10_correct===8&&t.practice_completed===old.practice_completed,'DIAGNOSTIC_TEN_EIGHT_KNOWN_TRANSITION_REQUIRED');}
}
/** Server membership alone also includes stale-evidence reset cards. Keep
 * elapsed-time eligibility distinct and use the READ ONLY DB observation clock. */
export function assertReviewEligibility(card:Row|null,slot:Row,server:Row|undefined):Row {
 check(!!card&&typeof card.item_id==='string'&&card.item_id===slot.item_id&&typeof card.evidence_hash==='string'&&card.evidence_hash.length>0&&typeof slot.evidence_hash==='string'&&slot.evidence_hash.length>0,'PERSISTED_REVIEW_ELIGIBILITY_REQUIRED');
 const timestamp=(value:unknown)=>((typeof value==='string'&&value.length>0)||value instanceof Date)?new Date(value as string|Date).getTime():NaN;
 const due=timestamp(card.due),observed=timestamp(card.observed_at);
 check(Number.isFinite(due)&&Number.isFinite(observed),'PERSISTED_REVIEW_ELIGIBILITY_REQUIRED');
 const stale=card.evidence_hash!==slot.evidence_hash;
 check(!!server&&server.item_id===slot.item_id&&server.revision_id===slot.revision_id&&typeof server.stale_evidence==='boolean'&&server.stale_evidence===stale,'SERVER_REVIEW_EVIDENCE_DISAGREES');
 if(!stale){check(due<=observed,'CURRENT_REVIEW_NOT_TIME_DUE');check(timestamp(server.due)===due,'SERVER_REVIEW_DUE_DIFFERS');}
 return {kind:stale?'stale_evidence_reset_due':'current_evidence_time_due',observed_at:new Date(observed).toISOString(),prior_due:new Date(due).toISOString(),stored_evidence_hash:card.evidence_hash,current_evidence_hash:slot.evidence_hash,server_stale_evidence:server.stale_evidence};
}
export function assertFsrsAdvance(before:Row|null,after:Row,slot:Row,ack:Row):void {
 check(!!after&&after.scheduler_version==='ts-fsrs@5.4.2'&&digest(after.parameters)===digest(SCHEDULER_PARAMETERS)&&after.evidence_hash===slot.evidence_hash&&after.last_attempt_id===ack.attempt_id,'FSRS_CURRENT_VERSION_PARAMETERS_REQUIRED');
 const compatible=before?.evidence_hash===slot.evidence_hash,expectedReps=compatible?Number(before!.card.reps)+1:1;
 check(after.card.reps===expectedReps&&new Date(after.due).toISOString()===ack.review_due&&new Date(ack.review_due).getTime()>new Date(ack.accepted_at).getTime(),'FSRS_REPS_AND_DUE_TRANSITION_REQUIRED');
 const now=new Date(after.card.last_review);check(Number.isFinite(now.getTime()),'FSRS_LAST_REVIEW_REQUIRED');
 const previous=compatible?structuredClone(before!.card):createEmptyCard(now);
 const reference=fsrs(after.parameters).next(previous,now,ack.correct?Rating.Good:Rating.Again).card;
 check(digest(JSON.parse(JSON.stringify(reference)))===digest(after.card),'FSRS_PERSISTED_CARD_ROUNDTRIP_REQUIRED');
}
export function progressReceipt(topic:Row|undefined):Row|null {if(!topic)return null;return Object.fromEntries(['topic_revision_id','valid_attempts','last10_correct','practice_completed','known','learned','mastered','theory_read'].map(key=>[key,topic[key]]));}
export function assertReplayUnchanged(before:Row,after:Row,ack:Row,replay:Row):void {check(digest(ack)===digest(replay)&&before.event_count===1&&after.event_count===1&&digest(before)===digest(after),'RETRY_MUST_NOT_ADVANCE_ATTEMPT_FSRS_OR_PROGRESS');}
export async function runModes(args:string[]):Promise<void> {
 const options=parseOptions(args),candidate=loadCandidate(path.resolve(options['--candidate']??path.join(root,'supabase/study-content/cgu-acceptance-20261015/candidate'))),output=path.resolve(options['--output']);privateOutput(output);const proof=privateJson(path.resolve(options['--learning-verification']));assertLearningProof(proof,candidate);
 const config=path.join(root,'.env.study-learner'),s=fs.lstatSync(config);check(s.isFile()&&!s.isSymbolicLink()&&s.nlink===1&&s.uid===process.getuid?.()&&(s.mode&0o777)===0o600,'PRIVATE_LOCAL_CONFIG_REQUIRED');const env=dotenv.parse(fs.readFileSync(config));assertConfig(env);const pool=localPool(env.STUDY_DATABASE_URL);let jwt='',lastRequest=0;let journal:Row;
 async function request(method:string,url:string,body?:unknown,deadlineAt?:number):Promise<Row>{const delay=550-(Date.now()-lastRequest);if(delay>0)await new Promise(r=>setTimeout(r,delay));lastRequest=Date.now();const timeout=deadlineAt===undefined?15000:Math.min(15000,deadlineAt-Date.now());check(timeout>0,'NO_NATURALLY_DUE_REVIEW_WITHIN_BOUND');const r=await fetch(url,{method,redirect:'error',signal:AbortSignal.timeout(timeout),headers:{'Content-Type':'application/json',...(url.startsWith(AUTH)?{apikey:env.STUDY_SUPABASE_ANON_KEY}:{Authorization:'Bearer '+jwt})},...(body===undefined?{}:{body:JSON.stringify(body)})});check(r.ok,'LOCAL_MODES_HTTP_FAILED');if(url.startsWith(API))check(r.headers.get('cache-control')?.includes('no-store'),'PRIVATE_NO_STORE_REQUIRED');if(r.status===204)return {};const decoded:unknown=await r.json();check(decoded!==null&&typeof decoded==='object'&&!Array.isArray(decoded),'LOCAL_MODES_RESPONSE_OBJECT_REQUIRED');return decoded as Row;}
 async function logout(){if(!jwt)return;try{const r=await fetch(AUTH+'/auth/v1/logout?scope=local',{method:'POST',redirect:'error',signal:AbortSignal.timeout(8000),headers:{apikey:env.STUDY_SUPABASE_ANON_KEY,Authorization:'Bearer '+jwt}});check(r.status===204,'QA_MODES_LOGOUT_REQUIRED');}finally{jwt='';}}
 async function guardHead(){await select(pool,async c=>{const h=(await c.query('SELECT s.slug,s.context,h.release_id FROM study.subjects s JOIN study.subject_heads h ON h.subject_id=s.id WHERE s.id=$1',[SUBJECT])).rows[0];check(h?.slug.startsWith('cgu-infra-dev-')&&h.context.local_development_dataset===true,'ENROLLED_CGU_SUBJECT_REQUIRED');assertHead(h.release_id,FINAL_RELEASE);});}
 async function progress(){const p=await request('GET',API+'/subjects/'+SUBJECT+'/progress');assertHead(p.release_id,FINAL_RELEASE);return p;}
 async function card(item:string):Promise<Row|null>{return select(pool,async c=>(await c.query('SELECT item_id,evidence_hash,card,parameters,scheduler_version,due,last_attempt_id,clock_timestamp() observed_at,study.hash_json(to_jsonb(c)) row_hash FROM study.learner_cards c WHERE user_id=$1 AND subject_id=$2 AND item_id=$3',[env.STUDY_TEST_B_USER_ID,SUBJECT,item])).rows[0]??null);}
 async function replaySnapshot(event:string,item:string):Promise<Row>{const p=await progress();return select(pool,async c=>{const a=(await c.query('SELECT count(*)::int n,study.hash_json(coalesce(jsonb_agg(to_jsonb(a) ORDER BY id),\'[]\'::jsonb)) hash FROM study.learner_attempts a WHERE user_id=$1 AND event_id=$2',[env.STUDY_TEST_B_USER_ID,event])).rows[0];const ca=(await c.query('SELECT study.hash_json(to_jsonb(c)) hash FROM study.learner_cards c WHERE user_id=$1 AND subject_id=$2 AND item_id=$3',[env.STUDY_TEST_B_USER_ID,SUBJECT,item])).rows[0];return {event_count:a.n,attempt_hash:a.hash,card_hash:ca?.hash,progress_hash:digest(p)};});}
 try{
  await guardHead();
  const theory=candidate.contents.filter(c=>c.kind==='theory'&&c.expected_library_revision_id===REVISED_THEORY_REVISION);check(theory.length===1,'EXACT_REVISED_THEORY_STABLE_ITEM_REQUIRED');
  const topic=await select(pool,async c=>{const rows=(await c.query(`SELECT x.topic_revision_id FROM study.resolve_adoptions($1) a JOIN study.content_revisions r ON r.id=a.revision_id JOIN study.content_alignments x ON x.content_revision_id=r.id WHERE a.item_id=$2 AND r.kind='theory' AND x.role='teaches'`,[FINAL_RELEASE,theory[0].id])).rows;check(rows.length===1,'EXACT_REVISED_TOPIC_REQUIRED');const t=rows[0].topic_revision_id;const n=(await c.query(`SELECT count(*)::int n FROM study.resolve_adoptions($1) a JOIN study.content_revisions r ON r.id=a.revision_id JOIN study.content_alignments x ON x.content_revision_id=r.id WHERE r.kind='question' AND x.role='assesses' AND x.topic_revision_id=$2`,[FINAL_RELEASE,t])).rows[0].n;check(n===20,'REVISED_TOPIC_TWENTY_REQUIRED');const open=(await c.query(`SELECT count(*)::int n FROM study.learner_sessions s WHERE user_id=$1 AND created_at>now()-interval '30 days' AND (SELECT count(*) FROM study.learner_attempts a WHERE a.session_id=s.id)<s.question_count`,[env.STUDY_TEST_B_USER_ID])).rows[0].n;check(open+3<=50,'ROOM_FOR_THREE_SESSIONS_REQUIRED');return t;});
  const login=await request('POST',AUTH+'/auth/v1/token?grant_type=password',{email:env.STUDY_TEST_B_EMAIL,password:env.STUDY_TEST_B_PASSWORD});jwt=login.access_token;check(typeof jwt==='string'&&login.user?.id===env.STUDY_TEST_B_USER_ID&&login.user.email===env.STUDY_TEST_B_EMAIL&&!login.user.is_anonymous,'EXACT_QA_B_IDENTITY_REQUIRED');
  journal={schema:'local-cgu-learning-modes-v1',status:'running',subject_id:SUBJECT,release_id:FINAL_RELEASE,candidate_index_hash:candidate.index_hash,learning_verification_hash:digest(proof),identity:'synthetic-QA-B',topic_revision_id:topic,sessions:[],event_ids:[],modes:[],retry_checks:[],review_eligibility:[],review_eligibility_counts:{current_evidence_time_due:0,stale_evidence_reset_due:0},time_due_coverage:false,limits:['API writes only; DB READ ONLY','At most3sessions/30distinctattempts and one exact-event retry','No keys/text/credentials/JWT saved; no native/provider/hosted claim']};save(output,journal,true);
  for(const mode of ['diagnostic','general','review']){
   await guardHead();const before=await progress();let due:Row[]=[];
   if(mode==='review'){const deadline=Date.now()+60000;for(let poll=0;poll<5;poll++){if(Date.now()>=deadline)break;due=(await request('GET',API+'/subjects/'+SUBJECT+'/reviews',undefined,deadline)).items;if(due.length)break;const remaining=deadline-Date.now();if(remaining<=0||poll===4)break;await new Promise(r=>setTimeout(r,Math.min(15000,remaining)));}check(due.length>0,'NO_NATURALLY_DUE_REVIEW_WITHIN_BOUND');}
   if(mode==='diagnostic')check(before.topics.find((t:Row)=>t.topic_revision_id===topic)?.known===false,'DIAGNOSTIC_NOT_YET_KNOWN_REQUIRED');
   check(journal.sessions.length<3,'THREE_SESSION_BOUND_REQUIRED');journal.next_mode=mode;save(output,journal);
   const session=await request('POST',API+'/sessions',{subject_id:SUBJECT,mode,...(mode==='diagnostic'?{topic_revision_id:topic}:{})});journal.sessions.push({id:session.id,mode});save(output,journal);assertPublicSession(session,mode);
   const rows:Row[]=await select(pool,async c=>(await c.query(`SELECT l.id,l.item_id,l.revision_id,l.evidence_hash,r.family_id,r.payload,ARRAY(SELECT x.topic_revision_id FROM study.content_alignments x WHERE x.content_revision_id=r.id AND x.role='assesses') assesses FROM study.learner_slots l JOIN study.learner_sessions s ON s.id=l.session_id JOIN study.content_revisions r ON r.id=l.revision_id WHERE s.id=$1 AND s.user_id=$2 AND s.subject_id=$3 ORDER BY l.position`,[session.id,env.STUDY_TEST_B_USER_ID,SUBJECT])).rows);
   check(rows.length===session.slots.length&&rows.every((r,i)=>r.id===session.slots[i].id&&r.revision_id===session.slots[i].revision_id),'PINNED_CURRENT_SESSION_ROWS_REQUIRED');
   if(mode==='diagnostic')assertDiagnosticRows(rows);if(mode==='general')assertGeneralEligibility(rows,new Set(before.topics.filter((t:Row)=>t.learned).map((t:Row)=>t.topic_revision_id)));if(mode==='review')check(rows.every(r=>due.some(d=>d.item_id===r.item_id)),'REVIEW_REQUIRES_NATURALLY_DUE_ITEMS');
   const records:Row[]=[];
   for(const [i,row] of rows.entries()){
    check(journal.event_ids.length<30,'THIRTY_ATTEMPT_BOUND_REQUIRED');const event=randomUUID(),previous=mode==='review'?await card(row.item_id):null;const eligibility=mode==='review'?assertReviewEligibility(previous,row,due.find(d=>d.item_id===row.item_id)):null;if(eligibility){journal.review_eligibility.push({item_id:row.item_id,revision_id:row.revision_id,...eligibility});journal.review_eligibility_counts[eligibility.kind]++;journal.time_due_coverage=journal.review_eligibility_counts.current_evidence_time_due>0;}const body={event_id:event,session_id:session.id,slot_id:row.id,answer:controlledAnswer(row.payload,mode==='diagnostic'?i<8:true),client_answered_at:new Date().toISOString()};journal.event_ids.push(event);save(output,journal);
    const ack=await request('POST',API+'/attempts',body);check(ack.event_id===event&&ack.correct===(mode==='diagnostic'?i<8:true)&&ack.stale_evidence===false,'GRADED_CURRENT_ACK_REQUIRED');
    let fsrsProof:Row|undefined;if(mode==='review'){const after=await card(row.item_id);check(!!after,'PERSISTED_REVIEW_CARD_REQUIRED');assertFsrsAdvance(previous,after,row,ack);fsrsProof={eligibility,before_hash:previous?.row_hash??null,after_hash:after.row_hash,reps_before:previous?.card.reps??0,reps_after:after.card.reps,evidence_reset:previous?.evidence_hash!==row.evidence_hash,due:new Date(after.due).toISOString()};if(i===0){const first=await replaySnapshot(event,row.item_id),replay=await request('POST',API+'/attempts',body),second=await replaySnapshot(event,row.item_id);assertReplayUnchanged(first,second,ack,replay);journal.retry_checks.push({event_id:event,...second});}}
    records.push({event_id:event,slot_id:row.id,attempt_id:ack.attempt_id,item_id:row.item_id,revision_id:row.revision_id,correct:ack.correct,accepted_seq:ack.accepted_seq,review_due:ack.review_due,...(fsrsProof?{fsrs:fsrsProof}:{})});
   }
   const completed=await request('GET',API+'/sessions/'+session.id);check(completed.id===session.id&&completed.release_id===FINAL_RELEASE&&completed.mode===mode&&completed.slots.length===rows.length&&completed.slots.every((slot:Row)=>slot.ack?.event_id===records.find(r=>r.slot_id===slot.id)?.event_id&&slot.ack?.event_id!==undefined),'MODE_SESSION_ALL_SLOTS_GRADED_REQUIRED');const after=await progress();assertProgressDelta(before,after,rows,mode,topic);
   journal.modes.push({mode,session_id:session.id,question_count:rows.length,correct:records.filter(r=>r.correct).length,records,topic_before:progressReceipt(before.topics.find((t:Row)=>t.topic_revision_id===topic)),topic_after:progressReceipt(after.topics.find((t:Row)=>t.topic_revision_id===topic))});save(output,journal);
  }
  const counts=await select(pool,async c=>(await c.query('SELECT count(*)::int n,count(DISTINCT event_id)::int distinct_events FROM study.learner_attempts WHERE user_id=$1 AND event_id=ANY($2::uuid[])',[env.STUDY_TEST_B_USER_ID,journal.event_ids])).rows[0]);check(journal.sessions.length===3&&journal.retry_checks.length===1&&counts.n===journal.event_ids.length&&counts.distinct_events===journal.event_ids.length,'EXACT_BOUNDED_LEDGER_COUNTS_REQUIRED');await guardHead();await logout();if(!journal.time_due_coverage)journal.limits.push('Review coverage exercised stale-evidence resets only; no elapsed-time current-evidence card was observed.');journal.status='complete';journal.result='pass';journal.completed_at=new Date().toISOString();save(output,journal);console.log(JSON.stringify({result:'pass',evidence:output,sessions:3,distinct_attempts:counts.n,release_id:FINAL_RELEASE}));
 }finally{try{await logout();}finally{jwt='';await pool.end();}}
}
if(require.main===module)void runModes(process.argv.slice(2)).catch((error:unknown)=>{console.error(JSON.stringify({result:'failed',code:error instanceof EditorialError?error.code:'LOCAL_CGU_MODES_FAILED',note:'Do not auto-retry; preserve the private running journal and inspect exact local event/session IDs. No private response details emitted.'}));process.exitCode=1;});
