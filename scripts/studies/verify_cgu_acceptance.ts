/** Explicit two-phase LOCAL learner acceptance. No automatic execution on import.
 * prepare --candidate <frozen-dir> --output /private/tmp/<new-file>.json --execute-local-learning
 * verify  --candidate <same-dir> --baseline <prepared-file> --output /private/tmp/<new-file>.json
 * QA-B API writes only during prepare; PostgreSQL transactions are READ ONLY.
 * Never logs credentials, JWTs, answer keys, question text or private response bodies.
 */
import fs from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import dotenv from '../../backend/node_modules/dotenv';
import {localPool,verifyTarget} from '../../backend/src/services/studies/database';
import {digest,sha,parseManifest,Manifest,requireCondition,uuid,EditorialError} from '../../backend/src/services/studies/contracts';
export const SUBJECT='0794dbc3-08d1-54f7-9c0c-3bd18a56a519';
export const REVISED_THEORY_REVISION='8a6d2db7-e011-566b-b5cb-016f8c747c37';
export const PRESERVED_TOPIC='55b732c6-1bb4-530b-ab7a-4099f2d7b285';
const root=path.resolve(__dirname,'../..'),auth='http://127.0.0.1:58421',api='http://127.0.0.1:58430/studies';
type Pool=ReturnType<typeof localPool>;
type Row=Record<string,any>;
export type Candidate={index_hash:string;baseline_release:string;final_release:string;contents:Manifest['contents'];};
function check(value:unknown,code:string):asserts value {requireCondition(value,code);}
function readJson(file:string):any {return JSON.parse(fs.readFileSync(file,'utf8'));}
export function confined(base:string,name:string):string {
 check(typeof name==='string'&&name.length>0&&!path.isAbsolute(name),'CONFINED_CANDIDATE_FILE_REQUIRED');
 const file=path.resolve(base,name),relative=path.relative(fs.realpathSync(base),fs.realpathSync(file)),s=fs.lstatSync(file);
 check(relative!==''&&relative!=='..'&&!relative.startsWith('..'+path.sep)&&!path.isAbsolute(relative)&&s.isFile()&&!s.isSymbolicLink(),'CONFINED_CANDIDATE_FILE_REQUIRED');return file;
}
export function loadCandidate(directory:string):Candidate {
 const indexFile=confined(directory,'batch-index.json'),raw=fs.readFileSync(indexFile,'utf8'),index=JSON.parse(raw);
 check(index.schema==='local-cgu-acceptance-candidate-v1'&&index.subject_id===SUBJECT&&index.expected_adoption_count===4096&&uuid.safeParse(index.expected_release_id).success&&Array.isArray(index.batches)&&index.batches.length>0,'FROZEN_CANDIDATE_REQUIRED');
 const items=new Set<string>(),revisions=new Set<string>(),releases=new Set<string>();let last='';const contents:Manifest['contents']=[];
 for(const batch of index.batches){
  const text=fs.readFileSync(confined(directory,batch.file),'utf8');check(sha(text)===batch.sha256,'FROZEN_MANIFEST_CHANGED');const m=parseManifest(JSON.parse(text));
  check(m.subject_id===SUBJECT&&m.expected_release_id===index.expected_release_id&&m.topics.length===0&&!m.taxonomy_extension&&m.adoptions.length===0&&!releases.has(m.release_id)&&m.release_id!==index.expected_release_id,'REPLACEMENT_CANDIDATE_REQUIRED');
  releases.add(m.release_id);last=m.release_id;
  for(const c of m.contents){check(!items.has(c.id)&&!revisions.has(c.revision_id)&&!!c.expected_library_revision_id,'DUPLICATE_OR_NEW_CANDIDATE_ITEM');items.add(c.id);revisions.add(c.revision_id);contents.push(c);}
 }
 check(contents.length>0,'NONEMPTY_REPLACEMENT_CANDIDATE_REQUIRED');
 return {index_hash:sha(raw),baseline_release:index.expected_release_id,final_release:last,contents};
}
export function assertHead(actual:string,expected:string):void {check(actual===expected,'EXPECTED_RELEASE_CHANGED');}
export function assertConfig(env:Record<string,string>):void {
 check(env.STUDY_SUPABASE_URL===auth&&env.STUDY_LEARNER_PORT==='58430'&&env.STUDY_ALLOW_DEVELOPMENT_CONTENT==='true','EXACT_LOCAL_HTTP_TARGET_REQUIRED');
 check(uuid.safeParse(env.STUDY_TEST_B_USER_ID).success&&env.STUDY_TEST_B_EMAIL?.endsWith('@studies.local.invalid')&&!!env.STUDY_TEST_B_PASSWORD&&env.STUDY_SUPABASE_ANON_KEY?.length>30,'SYNTHETIC_QA_B_REQUIRED');
}
export function privateOutput(file:string):void {
 const resolved=path.resolve(file);check(resolved.startsWith('/private/tmp/')&&resolved.endsWith('.json')&&!fs.existsSync(resolved),'NEW_PRIVATE_OUTPUT_REQUIRED');
 const parent=fs.realpathSync(path.dirname(resolved));check(parent==='/private/tmp'||parent.startsWith('/private/tmp/'),'PRIVATE_OUTPUT_PARENT_REQUIRED');
 const repository=fs.realpathSync(root);check(parent!==repository&&!parent.startsWith(repository+path.sep),'NEW_PRIVATE_OUTPUT_REQUIRED');
}
function save(file:string,data:unknown,create=false):void {
 const text=JSON.stringify(data,null,2)+'\n';
 if(create){fs.writeFileSync(file,text,{flag:'wx',mode:0o600});return;}
 const temp=file+'.'+randomUUID()+'.tmp';fs.writeFileSync(temp,text,{flag:'wx',mode:0o600});fs.renameSync(temp,file);
}
async function readDb<T>(pool:Pool,action:(c:any)=>Promise<T>):Promise<T> {
 const c=await pool.connect();try{await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');await verifyTarget(c);const value=await action(c);await c.query('COMMIT');return value;}catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
}
const rosterSql=`SELECT r.item_id,r.id revision_id,r.kind,r.payload,r.payload_hash,a.placements,
 ARRAY(SELECT x.topic_revision_id FROM study.content_alignments x WHERE x.content_revision_id=r.id AND x.role='assesses') assesses,
 ARRAY(SELECT x.topic_revision_id FROM study.content_alignments x WHERE x.content_revision_id=r.id AND x.role='teaches') teaches,
 study.hash_json(jsonb_build_object('payload_hash',r.payload_hash,'placements',a.placements,'alignments',
 (SELECT jsonb_agg(jsonb_build_object('topic_revision_id',x.topic_revision_id,'contract_hash',t.contract_hash,'role',x.role,'objectives',x.objective_keys) ORDER BY x.topic_revision_id,x.role)
 FROM study.content_alignments x JOIN study.topic_revisions t ON t.id=x.topic_revision_id WHERE x.content_revision_id=r.id))) evidence_hash
 FROM study.resolve_adoptions($1) a JOIN study.content_revisions r ON r.id=a.revision_id JOIN study.editorial_publication_modes pm ON pm.revision_id=r.id
 WHERE r.status='published' AND pm.mode IN('local_review','semantic') ORDER BY r.item_id`;
async function current(pool:Pool):Promise<{release:string;roster:Row[]}> {
 return readDb(pool,async c=>{const h=(await c.query('SELECT s.slug,s.context,h.release_id FROM study.subjects s JOIN study.subject_heads h ON h.subject_id=s.id WHERE s.id=$1',[SUBJECT])).rows[0];check(h?.slug.startsWith('cgu-infra-dev-')&&h.context.local_development_dataset===true,'ENROLLED_DEVELOPMENT_SUBJECT_REQUIRED');const rows=(await c.query(rosterSql,[h.release_id])).rows;check(rows.length===4096&&rows.filter((r:Row)=>r.kind==='question').length===3900,'EXPECTED_LOCAL_BANK_REQUIRED');return {release:h.release_id,roster:rows};});
}
async function predictions(pool:Pool,candidate:Candidate,roster:Row[]):Promise<Map<string,Row>> {
 const base=new Map(roster.map(r=>[r.item_id,r]));for(const c of candidate.contents)check(base.get(c.id)?.revision_id===c.expected_library_revision_id,'CANDIDATE_BASE_REVISION_CHANGED');
 return readDb(pool,async c=>{const rows=(await c.query(`SELECT x.id item_id,x.revision_id,study.hash_json(x.payload) payload_hash,
 study.hash_json(jsonb_build_object('payload_hash',study.hash_json(x.payload),'placements',x.placements,'alignments',
 (SELECT jsonb_agg(jsonb_build_object('topic_revision_id',a->>'topic_revision_id','contract_hash',t.contract_hash,'role',a->>'role','objectives',a->'objective_keys') ORDER BY a->>'topic_revision_id',a->>'role')
 FROM jsonb_array_elements(x.alignments) a JOIN study.topic_revisions t ON t.id=(a->>'topic_revision_id')::uuid))) evidence_hash
 FROM jsonb_to_recordset($1::jsonb) x(id uuid,revision_id uuid,payload jsonb,placements jsonb,alignments jsonb)`,[JSON.stringify(candidate.contents)])).rows;
 check(rows.length===candidate.contents.length,'CANDIDATE_PREDICTIONS_REQUIRED');return new Map(rows.map((r:Row)=>[r.item_id,r]));});
}
export function selectTargets(roster:Row[],predicted:Map<string,Row>):Row[] {
 const changedTheory=roster.filter(r=>r.kind==='theory'&&r.revision_id===REVISED_THEORY_REVISION&&predicted.has(r.item_id)&&predicted.get(r.item_id)!.evidence_hash!==r.evidence_hash);
 check(changedTheory.length===1,'EXACT_REVISED_THEORY_REQUIRED');
 const changedTopics=changedTheory[0].teaches.filter((topic:string)=>{const q=roster.filter(r=>r.kind==='question'&&r.assesses.includes(topic));return roster.filter(r=>r.kind==='theory'&&r.teaches.includes(topic)).length===1&&q.length===20&&q.every(r=>predicted.get(r.item_id)?.payload_hash!==undefined&&predicted.get(r.item_id)!.payload_hash!==r.payload_hash);});
 check(changedTopics.length===1&&changedTopics[0]!==PRESERVED_TOPIC,'FULLY_PAYLOAD_REVISED_TOPIC_REQUIRED');
 const mixed=roster.filter(r=>r.kind==='question'&&r.assesses.includes(PRESERVED_TOPIC));
 const kept=mixed.filter(r=>(predicted.get(r.item_id)?.evidence_hash??r.evidence_hash)===r.evidence_hash);
 check(mixed.length===20&&kept.length===13&&mixed.filter(r=>(predicted.get(r.item_id)?.payload_hash??r.payload_hash)!==r.payload_hash).length===7,'EXPECTED_MIXED_TOPIC_13_PRESERVED_7_CHANGED');
 check(!mixed.some(r=>r.assesses.includes(changedTopics[0])),'ACCEPTANCE_TOPICS_MUST_BE_DISJOINT');
 const unchangedTheories=roster.filter(r=>r.kind==='theory'&&r.teaches.includes(PRESERVED_TOPIC)&&(predicted.get(r.item_id)?.evidence_hash??r.evidence_hash)===r.evidence_hash);
 check(unchangedTheories.length>0,'PRESERVED_THEORY_REQUIRED');
 return [{role:'revised',topic:changedTopics[0],theory:changedTheory[0].item_id,eligible:roster.filter(r=>r.kind==='question'&&r.assesses.includes(changedTopics[0])).map(r=>r.item_id)},
 {role:'preserved',topic:PRESERVED_TOPIC,theory:unchangedTheories[0].item_id,eligible:kept.sort((a,b)=>Number(predicted.has(b.item_id))-Number(predicted.has(a.item_id))).map(r=>r.item_id)}];
}
/** Independent aggregation of accepted ledger rows, including finalized exam choices.
 * Input includes accepted_seq as a string to avoid JS precision loss. */
export function project(topic:string,roster:Row[],ledger:Row[],reads:Row[]):Row {
 const byItem=new Map(roster.map(r=>[r.item_id,r]));
 const valid=ledger.filter(a=>!a.stale_at_accept&&byItem.get(a.item_id)?.evidence_hash===a.evidence_hash&&a.assesses.includes(topic)).sort((a,b)=>BigInt(a.accepted_seq)>BigInt(b.accepted_seq)?-1:BigInt(a.accepted_seq)<BigInt(b.accepted_seq)?1:0);
 const last=valid.slice(0,10),sessions=new Map<string,Row[]>();for(const a of valid){if(a.session_topic!==topic||!['practice','diagnostic'].includes(a.mode))continue;const rows=sessions.get(a.session_id)??[];rows.push(a);sessions.set(a.session_id,rows);}
 const completed=[...sessions.values()].filter(rows=>rows.length===10),practice_completed=completed.some(rows=>rows[0].mode==='practice'),known=completed.some(rows=>rows[0].mode==='diagnostic'&&rows.filter(r=>r.correct).length>=8),last10_correct=last.filter(a=>a.correct).length,mastered=last.length===10&&last10_correct>=8;
 return {valid_attempts:valid.length,last10_correct,mastered,practice_completed,known,learned:practice_completed||known||mastered,theory_read:reads.some(r=>byItem.get(r.item_id)?.kind==='theory'&&byItem.get(r.item_id)!.teaches.includes(topic)&&byItem.get(r.item_id)!.evidence_hash===r.evidence_hash)};
}
async function ledger(pool:Pool,user:string):Promise<{attempts:Row[];reads:Row[]}> {
 return readDb(pool,async c=>({attempts:(await c.query(`SELECT a.event_id,a.accepted_seq::text,a.correct,a.stale_at_accept,l.item_id,l.evidence_hash,s.id session_id,s.mode,s.topic_revision_id session_topic,
 coalesce(l.assessed_topics,ARRAY(SELECT x.topic_revision_id FROM study.content_alignments x WHERE x.content_revision_id=l.revision_id AND x.role='assesses')) assesses
 FROM study.learner_attempts a JOIN study.learner_slots l ON l.id=a.slot_id JOIN study.learner_sessions s ON s.id=a.session_id WHERE a.user_id=$1 AND s.subject_id=$2
 UNION ALL SELECT a.event_id,a.accepted_seq::text,a.correct,false,sl.item_id,sl.evidence_hash,es.id,'exam',NULL::uuid,
 ARRAY(SELECT x.topic_revision_id FROM study.content_alignments x WHERE x.content_revision_id=sl.revision_id AND x.role='assesses') FROM study.exam_answers a JOIN study.exam_slots sl ON sl.id=a.slot_id JOIN study.exam_sessions es ON es.id=sl.session_id
 WHERE a.user_id=$1 AND es.subject_id=$2 AND a.answer<>'null'::jsonb AND (es.finished_at IS NOT NULL OR es.deadline<=clock_timestamp())
 AND NOT EXISTS(SELECT 1 FROM study.exam_answers newer WHERE newer.slot_id=a.slot_id AND newer.accepted_seq>a.accepted_seq)`,[user,SUBJECT])).rows,
 reads:(await c.query('SELECT event_id,item_id,revision_id,evidence_hash FROM study.learner_theory_reads WHERE user_id=$1 AND subject_id=$2',[user,SUBJECT])).rows}));
}
async function fingerprints(pool:Pool,user:string,events:string[],readEvents:string[],items:string[]):Promise<Row> {
 return readDb(pool,async c=>({attempts:(await c.query(`SELECT a.id,a.event_id,a.session_id,a.slot_id,a.accepted_seq::text,a.correct,a.stale_at_accept,l.item_id,l.revision_id,l.evidence_hash,
 study.hash_json(to_jsonb(a)) row_hash,study.hash_json(to_jsonb(l)) slot_hash FROM study.learner_attempts a JOIN study.learner_slots l ON l.id=a.slot_id WHERE a.user_id=$1 AND a.event_id=ANY($2::uuid[]) ORDER BY a.event_id`,[user,events])).rows,
 reads:(await c.query('SELECT event_id,item_id,revision_id,evidence_hash,study.hash_json(to_jsonb(r)) row_hash FROM study.learner_theory_reads r WHERE user_id=$1 AND event_id=ANY($2::uuid[]) ORDER BY event_id',[user,readEvents])).rows,
 cards:(await c.query('SELECT item_id,evidence_hash,scheduler_version,card->>\'reps\' reps,study.hash_json(to_jsonb(c)) row_hash FROM study.learner_cards c WHERE user_id=$1 AND subject_id=$2 AND item_id=ANY($3::uuid[]) ORDER BY item_id',[user,SUBJECT,items])).rows}));
}
export function assertImmutable(before:Row,after:Row):void {check(digest(before)===digest(after),'IMMUTABLE_LEARNER_EVIDENCE_CHANGED');}
export function controlledAnswer(payload:Row,correct:boolean):boolean|string {
 if(payload.format==='CE'){check(typeof payload.correct_boolean==='boolean','INVALID_CONTROLLED_ANSWER');return correct?payload.correct_boolean:!payload.correct_boolean;}
 check(['ABCD','ABCDE'].includes(payload.format)&&Array.isArray(payload.options),'INVALID_CONTROLLED_ANSWER');
 check(typeof payload.correct_option_id==='string'&&payload.options.some((o:Row)=>o.id===payload.correct_option_id),'INVALID_CONTROLLED_ANSWER');
 const answer=correct?payload.correct_option_id:payload.options.find((o:Row)=>o.id!==payload.correct_option_id)?.id;
 check(typeof answer==='string'&&payload.options.some((o:Row)=>o.id===answer),'INVALID_CONTROLLED_ANSWER');return answer;
}
export function repeatedSlots(sessions:Row[],eligible:string[]):Row[] {
 check(sessions.length===10&&sessions.every(s=>Array.isArray(s.slots)&&s.slots.length===10),'TEN_PINNED_SESSIONS_REQUIRED');
 const item=eligible.find(id=>sessions[0].slots.some((s:Row)=>s.item_id===id));check(item,'PRESERVED_ITEM_NOT_IN_SESSION_WINDOW');
 const slots=sessions.map(s=>s.slots.find((x:Row)=>x.item_id===item));check(slots.every(Boolean),'REPEATED_ITEM_NOT_PINNED');return slots;
}
export async function runAcceptance(args:string[]):Promise<void> {
 const action=args[0],options=new Map<string,string>();for(let i=1;i<args.length;i++){const key=args[i];check(['--candidate','--output','--baseline','--execute-local-learning'].includes(key)&&!options.has(key),'INVALID_ARGUMENTS');if(key==='--execute-local-learning')options.set(key,'true');else{check(!!args[i+1]&&!args[i+1].startsWith('--'),'INVALID_ARGUMENTS');options.set(key,args[++i]);}}
 check(['prepare','verify'].includes(action)&&options.has('--candidate')&&options.has('--output')&&(action==='prepare'?options.has('--execute-local-learning')&&!options.has('--baseline'):options.has('--baseline')&&!options.has('--execute-local-learning')),'EXPLICIT_PREPARE_OR_VERIFY_REQUIRED');
 const candidate=loadCandidate(path.resolve(options.get('--candidate')!)),output=path.resolve(options.get('--output')!);privateOutput(output);
 const config=path.join(root,'.env.study-learner'),st=fs.lstatSync(config);check(st.isFile()&&!st.isSymbolicLink()&&st.nlink===1&&st.uid===process.getuid?.()&&(st.mode&0o777)===0o600,'PRIVATE_LOCAL_CONFIG_REQUIRED');const env=dotenv.parse(fs.readFileSync(config));assertConfig(env);
 const pool=localPool(env.STUDY_DATABASE_URL);let jwt='',lastRequest=0;let artifact:Row;
 async function request(method:string,url:string,body?:unknown):Promise<any>{const pause=550-(Date.now()-lastRequest);if(pause>0)await new Promise(r=>setTimeout(r,pause));lastRequest=Date.now();const r=await fetch(url,{method,redirect:'error',signal:AbortSignal.timeout(15000),headers:{'Content-Type':'application/json',...(url.startsWith(auth)?{apikey:env.STUDY_SUPABASE_ANON_KEY}: {Authorization:'Bearer '+jwt})},...(body===undefined?{}:{body:JSON.stringify(body)})});check(r.ok,'LOCAL_HTTP_REQUEST_FAILED');if(url.startsWith(api))check(r.headers.get('cache-control')?.includes('no-store'),'PRIVATE_NO_STORE_REQUIRED');return r.status===204?null:r.json();}
 async function logout(){if(!jwt)return;try{const r=await fetch(auth+'/auth/v1/logout?scope=local',{method:'POST',redirect:'error',signal:AbortSignal.timeout(8000),headers:{apikey:env.STUDY_SUPABASE_ANON_KEY,Authorization:'Bearer '+jwt}});check(r.status===204,'QA_SESSION_LOGOUT_FAILED');}finally{jwt='';}}
 async function historyHashes(events:string[]):Promise<Row[]>{const found=new Map<string,Row>();let before='';for(let page=0;page<20&&found.size<events.length;page++){const h=await request('GET',api+'/subjects/'+SUBJECT+'/history?limit=100'+(before?'&before='+before:''));for(const item of h.items){if(!events.includes(item.event_id))continue;const {evidence_valid,...immutable}=item;found.set(item.event_id,{event_id:item.event_id,immutable_hash:digest(immutable),evidence_valid});}if(!h.next_before)break;before=h.next_before;}check(found.size===events.length,'SEEDED_HISTORY_EVENTS_MISSING');return [...found.values()].sort((a,b)=>a.event_id.localeCompare(b.event_id));}
 async function independentProgress(state:{release:string;roster:Row[]},targets:Row[]):Promise<Row>{const l=await ledger(pool,env.STUDY_TEST_B_USER_ID),p=await request('GET',api+'/subjects/'+SUBJECT+'/progress');assertHead(p.release_id,state.release);const result:Row={};for(const target of targets){const expected=project(target.topic,state.roster,l.attempts,l.reads),actual=p.topics.find((t:Row)=>t.topic_revision_id===target.topic);check(!!actual&&Object.entries(expected).every(([k,v])=>actual[k]===v),'API_PROJECTION_DIFFERS_FROM_INDEPENDENT_LEDGER');result[target.role]=expected;}return result;}
 try{
  let state=await current(pool);
  let baseline:Row={};
  if(action==='prepare')assertHead(state.release,candidate.baseline_release);else{const file=path.resolve(options.get('--baseline')!),s=fs.lstatSync(file);check(s.isFile()&&!s.isSymbolicLink()&&s.nlink===1&&s.uid===process.getuid?.()&&(s.mode&0o777)===0o600,'PRIVATE_PREPARED_BASELINE_REQUIRED');baseline=readJson(file);check(baseline.schema==='local-cgu-learning-acceptance-v1'&&baseline.status==='prepared'&&baseline.candidate_index_hash===candidate.index_hash&&baseline.baseline_release===candidate.baseline_release&&baseline.final_release===candidate.final_release&&baseline.owner_hash===digest(env.STUDY_TEST_B_USER_ID),'PREPARED_BASELINE_CHANGED');assertHead(state.release,candidate.final_release);}
  const predicted=action==='prepare'?await predictions(pool,candidate,state.roster):new Map<string,Row>();
  const targets=action==='prepare'?selectTargets(state.roster,predicted):baseline!.targets;
  if(action==='prepare')await readDb(pool,async c=>{const n=(await c.query(`SELECT count(*)::int n FROM study.learner_sessions s WHERE user_id=$1 AND created_at>now()-interval '30 days' AND (SELECT count(*) FROM study.learner_attempts a WHERE a.session_id=s.id)<s.question_count`,[env.STUDY_TEST_B_USER_ID])).rows[0].n;check(n+24<=50,'INSUFFICIENT_OPEN_SESSION_ROOM');});
  const login=await request('POST',auth+'/auth/v1/token?grant_type=password',{email:env.STUDY_TEST_B_EMAIL,password:env.STUDY_TEST_B_PASSWORD});jwt=login.access_token;check(typeof jwt==='string'&&login.user?.id===env.STUDY_TEST_B_USER_ID&&!login.user.is_anonymous&&login.user.email===env.STUDY_TEST_B_EMAIL,'EXACT_SYNTHETIC_QA_B_REQUIRED');
  if(action==='prepare'){
   artifact={schema:'local-cgu-learning-acceptance-v1',status:'preparing',candidate_index_hash:candidate.index_hash,baseline_release:candidate.baseline_release,final_release:candidate.final_release,owner_hash:digest(env.STUDY_TEST_B_USER_ID),targets,events:[],read_events:[],session_ids:[],repeated_items:[],mutation_scope:'QA-B learner API only; DB READ ONLY; no answer keys persisted',roster_before:state.roster.map(r=>({item_id:r.item_id,revision_id:r.revision_id,payload_hash:r.payload_hash,evidence_hash:r.evidence_hash})),expected_after:state.roster.map(r=>({item_id:r.item_id,revision_id:predicted.get(r.item_id)?.revision_id??r.revision_id,evidence_hash:predicted.get(r.item_id)?.evidence_hash??r.evidence_hash}))};save(output,artifact,true);
   const byItem=new Map(state.roster.map(r=>[r.item_id,r]));
   async function session(topic:string):Promise<Row>{check(artifact.session_ids.length<24,'SESSION_BOUND_EXCEEDED');const s=await request('POST',api+'/sessions',{subject_id:SUBJECT,topic_revision_id:topic,mode:'practice'});assertHead(s.release_id,candidate.baseline_release);check(s.slots.length===10,'PRACTICE_TEN_REQUIRED');artifact.session_ids.push(s.id);save(output,artifact);return s;}
   async function answer(s:Row,slot:Row,correct:boolean){const event=randomUUID();artifact.events.push(event);save(output,artifact);const r=byItem.get(slot.item_id);check(!!r&&r.revision_id===slot.revision_id,'BASELINE_SLOT_REVISION_CHANGED');const body={event_id:event,session_id:s.id,slot_id:slot.id,answer:controlledAnswer(r.payload,correct),client_answered_at:new Date().toISOString()};const ack=await request('POST',api+'/attempts',body);check(ack.event_id===event&&ack.correct===correct&&!ack.stale_evidence&&typeof ack.review_due==='string','CONTROLLED_ATTEMPT_ACK_REQUIRED');}
   for(const target of targets){
    for(let round=0;round<2;round++){const s=await session(target.topic);for(const slot of s.slots)await answer(s,slot,true);}
    const sessions:Row[]=[];for(let i=0;i<10;i++)sessions.push(await session(target.topic));const slots=repeatedSlots(sessions,target.eligible);
    const repeated=byItem.get(slots[0].item_id)!;const next=predicted.get(repeated.item_id);artifact.repeated_items.push({role:target.role,item_id:repeated.item_id,baseline_revision_id:repeated.revision_id,expected_revision_id:next?.revision_id??repeated.revision_id,evidence_class:next?.evidence_hash===repeated.evidence_hash?'metadata_only_preserved':!next?'unchanged':'payload_revised'});save(output,artifact);
    for(let i=0;i<10;i++)await answer(sessions[i],slots[i],i<8);
    const theory=byItem.get(target.theory)!;const event=randomUUID();artifact.read_events.push(event);save(output,artifact);const ack=await request('POST',api+'/theory-reads',{event_id:event,subject_id:SUBJECT,item_id:theory.item_id,revision_id:theory.revision_id,client_read_at:new Date().toISOString()});check(ack.event_id===event&&ack.accepted===true,'THEORY_READ_ACK_REQUIRED');
   }
   state=await current(pool);assertHead(state.release,candidate.baseline_release);artifact.projections=await independentProgress(state,targets);for(const t of targets)check(artifact.projections[t.role].mastered===true&&artifact.projections[t.role].last10_correct===8&&artifact.projections[t.role].theory_read===true,'PREPARED_EIGHT_OF_TEN_MASTERY_REQUIRED');
   artifact.fingerprints=await fingerprints(pool,env.STUDY_TEST_B_USER_ID,artifact.events,artifact.read_events,artifact.repeated_items.map((x:Row)=>x.item_id));check(artifact.events.length===60&&artifact.fingerprints.attempts.length===60&&artifact.fingerprints.reads.length===2&&artifact.fingerprints.cards.length===2,'EXACT_SEEDED_EVIDENCE_REQUIRED');check(artifact.fingerprints.cards.every((r:Row)=>r.scheduler_version==='ts-fsrs@5.4.2'&&Number(r.reps)>=10),'PERSISTED_FSRS_REPEAT_TRANSITIONS_REQUIRED');
   artifact.history=await historyHashes(artifact.events);check(artifact.history.every((r:Row)=>r.evidence_valid),'BASELINE_EVIDENCE_MUST_BE_VALID');artifact.status='prepared';artifact.prepared_at=new Date().toISOString();await logout();save(output,artifact);
  }else{
   const expected=new Map<string,Row>(baseline!.expected_after.map((r:Row)=>[r.item_id,r]));check(state.roster.length===expected.size&&state.roster.every(r=>expected.get(r.item_id)?.revision_id===r.revision_id&&expected.get(r.item_id)?.evidence_hash===r.evidence_hash),'FINAL_CONTENT_FINGERPRINT_CHANGED');
   const now=await fingerprints(pool,env.STUDY_TEST_B_USER_ID,baseline!.events,baseline!.read_events,baseline!.repeated_items.map((r:Row)=>r.item_id));assertImmutable(baseline!.fingerprints,now);
   const history=await historyHashes(baseline!.events);assertImmutable(baseline!.history.map(({evidence_valid,...r}:Row)=>r),history.map(({evidence_valid,...r}:Row)=>r));
   const projections=await independentProgress(state,targets),revised=targets.find((t:Row)=>t.role==='revised'),kept=targets.find((t:Row)=>t.role==='preserved');
   check(projections.revised.mastered===false&&projections.preserved.mastered===true&&projections.preserved.last10_correct===8&&projections.revised.theory_read===false&&projections.preserved.theory_read===true,'REVISION_INVALIDATION_AND_PRESERVED_MASTERY_REQUIRED');
   const revisedIds=new Set(now.attempts.filter((r:Row)=>baseline!.roster_before.find((b:Row)=>b.item_id===r.item_id)&&baseline!.targets.find((t:Row)=>t.role==='revised').eligible.includes(r.item_id)).map((r:Row)=>r.event_id));check(revisedIds.size===30&&history.filter(r=>revisedIds.has(r.event_id)).every(r=>!r.evidence_valid),'REVISED_HISTORY_MUST_REMAIN_BUT_INVALIDATE');
   const keptItem=baseline!.repeated_items.find((r:Row)=>r.role==='preserved').item_id;check(now.attempts.filter((r:Row)=>r.item_id===keptItem).every((r:Row)=>history.find(h=>h.event_id===r.event_id)?.evidence_valid),'PRESERVED_REPEATS_MUST_REMAIN_VALID');
   const currentByItem=new Map(state.roster.map(r=>[r.item_id,r]));const changedRead=now.reads.find((r:Row)=>r.item_id===revised.theory),keptRead=now.reads.find((r:Row)=>r.item_id===kept.theory);check(!!changedRead&&currentByItem.get(changedRead.item_id)?.evidence_hash!==changedRead.evidence_hash&&!!keptRead&&currentByItem.get(keptRead.item_id)?.evidence_hash===keptRead.evidence_hash,'THEORY_READ_INVALIDATION_AND_PRESERVATION_REQUIRED');
   const reviews=await request('GET',api+'/subjects/'+SUBJECT+'/reviews');check(reviews.items.some((r:Row)=>r.item_id===baseline!.repeated_items.find((x:Row)=>x.role==='revised').item_id&&r.stale_evidence===true),'REVISED_FSRS_CARD_MUST_BE_STALE_DUE');
   await logout();artifact={schema:'local-cgu-learning-verification-v1',result:'pass',verified_at:new Date().toISOString(),candidate_index_hash:candidate.index_hash,baseline_release:candidate.baseline_release,final_release:candidate.final_release,owner:'synthetic-QA-B',event_ids:baseline!.events,read_event_ids:baseline!.read_events,session_ids:baseline!.session_ids,repeated_items:baseline!.repeated_items,projections_before:baseline!.projections,projections_after:projections,immutable_fingerprints:now,history,limits:['Known synthetic QA answers obtained by READ ONLY PostgreSQL; not persisted','API learner acceptance only, no native UI or provider semantic-validation claim','No publication, hosted state, provider or editorial write performed']};save(output,artifact,true);
  }
  console.log(JSON.stringify({result:'pass',phase:action,evidence:output,subject_id:SUBJECT,release_id:state.release}));
 }finally{try{await logout();}finally{jwt='';await pool.end();}}
}
if(require.main===module)void runAcceptance(process.argv.slice(2)).catch((error:unknown)=>{console.error(JSON.stringify({result:'failed',code:error instanceof EditorialError?error.code:'LOCAL_CGU_LEARNING_ACCEPTANCE_FAILED',note:'No automatic retry. Preserve any private preparing artifact and inspect exact local session/event IDs; private errors omitted.'}));process.exitCode=1;});
