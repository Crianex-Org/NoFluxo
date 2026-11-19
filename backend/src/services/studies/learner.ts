import { randomUUID } from 'node:crypto';
import {pastExamOccurrence} from './past-exam-occurrence';
import { optionalPreparation } from './optional-preparation';
import { Pool, PoolClient } from 'pg';
import { z } from 'zod';
import { createEmptyCard, fsrs, generatorParameters, Rating } from 'ts-fsrs';
import { digest, requireCondition, uuid } from './contracts';
import {LOCAL_STUDY_TARGET,StudyRuntimeTarget,subjectKindGate} from './runtime-target';

export const SCHEDULER_VERSION='ts-fsrs@5.4.2';
export const SCHEDULER_PARAMETERS=generatorParameters({request_retention:0.9,maximum_interval:36500,enable_fuzz:false,
 enable_short_term:true,learning_steps:['1m','10m'],relearning_steps:['10m']});
const scheduler=fsrs(SCHEDULER_PARAMETERS);
const date=z.string().datetime({offset:true});
export const sessionInput=z.object({subject_id:uuid,topic_revision_id:uuid.optional(),mode:z.enum(['practice','diagnostic','general','review'])}).strict();
export const attemptInput=z.object({event_id:uuid,session_id:uuid,slot_id:uuid,answer:z.union([z.boolean(),z.string().min(1).max(1)]),client_answered_at:date}).strict();
export const theoryReadInput=z.object({event_id:uuid,subject_id:uuid,item_id:uuid,revision_id:uuid,client_read_at:date}).strict();
export const feedbackInput=z.object({classification:z.enum(['content_gap','misread','calculation','memory','uncertain'])}).strict();
type EquivalenceState={present:boolean;executable:boolean};
async function equivalenceState(c:PoolClient):Promise<EquivalenceState|undefined>{
 return (await c.query(`SELECT f IS NOT NULL AS present,coalesce(has_function_privilege(current_user,f,'EXECUTE'),false) AS executable
  FROM(SELECT to_regprocedure('study.learning_payload_hash(uuid)')::oid f) probe`)).rows[0];
}
function checkEquivalence(state:EquivalenceState|undefined,subject:{id:string;release_id:string}):boolean {
 if(!state?.present){
  requireCondition(subject.id!=='44815c19-4568-5fee-93fb-29c85b9129d7'||subject.release_id==='e2118501-0e6e-5f98-9954-4181e812170f','LEARNING_EQUIVALENCE_REQUIRED');
  return false;
 }
 requireCondition(state.executable===true,'LEARNING_EQUIVALENCE_EXECUTE_REQUIRED');return true;
}
/** Rolling bridge: deploy the API before 0030. Once Cálculo leaves its reviewed base,
 * absence of the equivalence helper must fail closed instead of resetting evidence. */
export async function correctSolutionEquivalenceAvailable(c:PoolClient,subject:{id:string;release_id:string}):Promise<boolean> {
 return checkEquivalence(await equivalenceState(c),subject);
}
// Keep the batch review count and every individual roster on the same evidence contract.
function evidenceSql(equivalent:boolean):string {
 return `study.hash_json(jsonb_build_object('payload_hash',${equivalent?'study.learning_payload_hash(r.id)':'r.payload_hash'},'placements',a.placements,
     'alignments',(SELECT jsonb_agg(jsonb_build_object('topic_revision_id',x.topic_revision_id,'contract_hash',t.contract_hash,
      'role',x.role,'objectives',x.objective_keys) ORDER BY x.topic_revision_id,x.role) FROM study.content_alignments x
      JOIN study.topic_revisions t ON t.id=x.topic_revision_id WHERE x.content_revision_id=r.id)))`;
}
export type QuestionRow={item_id:string;revision_id:string;kind:string;payload:any;topic_revision_id:string;assessed_topics:string[];teaches_topics:string[];evidence_hash:string;placements:any[]};
export function publicQuestion(q:QuestionRow):object {
 return {item_id:q.item_id,revision_id:q.revision_id,format:q.payload.format,stem:q.payload.stem,difficulty:q.payload.difficulty,
  ...(q.payload.format==='CE'?{}:{options:q.payload.options.map((o:any)=>({id:o.id,text:o.text}))})};
}
export function gradeAnswer(payload:any,answer:unknown):boolean {
 if(payload.format==='CE') { requireCondition(typeof answer==='boolean','INVALID_ANSWER'); return answer===payload.correct_boolean; }
 requireCondition(typeof answer==='string' && payload.options.some((o:any)=>o.id===answer),'INVALID_ANSWER');
 return answer===payload.correct_option_id;
}
export const XP_V1={rules:'xp-v1',timezone:'America/Sao_Paulo',days:42} as const;
const dayNumber=(d:string):number=>Math.floor(Date.parse(d+'T00:00:00Z')/86400000);
const dayString=(n:number):string=>new Date(n*86400000).toISOString().slice(0,10);
/** Single source of the streak rule. `current` runs through today, or through yesterday while today is still inactive. */
export function streakFrom(activeDays:string[],today:string):{current:number;longest:number;today_active:boolean} {
 const set=[...new Set(activeDays)].map(dayNumber).sort((a,b)=>a-b);const t=dayNumber(today);let longest=0,run=0;
 for(const [i,n] of set.entries()){run=i>0&&n===set[i-1]+1?run+1:1;longest=Math.max(longest,run);}
 const has=new Set(set);const todayActive=has.has(t);let current=0;
 for(let n=todayActive?t:t-1;has.has(n);n--)current++;
 return {current,longest,today_active:todayActive};
}
/** Only the backend sees editorial payloads. Every method verifies the enrolled local target. */
export class LearnerService {
 constructor(public readonly pool:Pool,private readonly allowDevelopment=false,private readonly allowSyntheticFixtures=false,private readonly target:StudyRuntimeTarget=LOCAL_STUDY_TARGET) {}
 private async run<T>(user:string,action:(c:PoolClient)=>Promise<T>,scope:'learner'|'catalog'='learner'):Promise<T> {
  requireCondition(uuid.safeParse(user).success,'LOGIN_REQUIRED');
  const c=await this.pool.connect();
  try {
   await c.query("BEGIN; SET LOCAL lock_timeout='5s'");
   await this.target.verify(c,user);
   // A catalog read has no learner state to synchronize with background writes.
   if(scope==='learner'){
    // READ COMMITTED sees a preceding retry's committed ACK after the user lock.
    await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,714007))',[user]);
   }
   // Every editorial publication advances this row before committing: keep grading and current evidence coherent.
   await this.target.lockCatalog(c);
   const result=await action(c);await c.query('COMMIT');return result;
  } catch(e) {await c.query('ROLLBACK');throw e;} finally {c.release();}
 }
 private async context(c:PoolClient,subject:string):Promise<any> {
  requireCondition(uuid.safeParse(subject).success,'INVALID_REQUEST');
  const s=(await c.query(`SELECT s.id,s.slug,coalesce(s.context->>'display_title',s.title) AS title,s.title AS canonical_title,s.kind,s.context,h.release_id FROM study.subjects s
   JOIN study.subject_heads h ON h.subject_id=s.id WHERE s.id=$1${subjectKindGate(this.target)}`,[subject])).rows[0];
  requireCondition(s&&(!s.context.test_fixture||this.allowSyntheticFixtures),'NOT_FOUND');return s;
 }
 private eligibleRosterSql(release:string,localReview:string,universityGate=`(SELECT study.university_release_is_reviewed(${release}))`):string {
  return `r.status='published' AND (m.mode IN('semantic','agent_semantic')${this.target.universityReviews?` OR (m.mode='university_review' AND ${universityGate})`:''}${this.target.maintainerPreviews?` OR (m.mode='maintainer_preview' AND m.preview_release_id=${release} AND (SELECT EXISTS(SELECT 1 FROM study.maintainer_preview_access WHERE release_id=${release})))`:''} OR (${localReview} AND m.mode='local_review'))`;
 }
 private adoptedContentSql():string {
  return `FROM study.resolve_adoptions($1::uuid) a
   JOIN study.content_revisions r ON r.id=a.revision_id
   JOIN study.editorial_publication_modes m ON m.revision_id=r.id
   WHERE ${this.eligibleRosterSql('$1::uuid','$2::boolean')}`;
 }
 private localReview(s:any):boolean {
  return this.allowDevelopment && s.slug.startsWith('cgu-infra-dev-') && s.context.local_development_dataset===true;
 }
 // Outline counts need membership only; progress needs evidence, neither needs editorial payloads.
 // For progress, test question activity once per subject rather than scanning the ledger
 // to enumerate answered items: the aggregation below already reads that history.
 private async roster(c:PoolClient,s:any,projection:'full'|'evidence'|'outline'='full',scope:{
  items?:string[]; topic?:string; kind?:'question'|'theory'; learnerScope?:{user:string;source:'progress'|'cards'};
 }={}):Promise<QuestionRow[]> {
  const localReview=this.localReview(s);
  const equivalent=await correctSolutionEquivalenceAvailable(c,s);
  return (await c.query(`SELECT r.item_id,r.id AS revision_id,r.kind,${projection==='full'?'r.payload':'NULL::jsonb AS payload'},a.placements,
    coalesce((SELECT x.topic_revision_id FROM study.content_alignments x WHERE x.content_revision_id=r.id AND x.role='primary'),
      (SELECT x.topic_revision_id FROM study.content_alignments x WHERE x.content_revision_id=r.id AND x.role='teaches' ORDER BY x.topic_revision_id LIMIT 1)) AS topic_revision_id,
    ARRAY(SELECT x.topic_revision_id FROM study.content_alignments x WHERE x.content_revision_id=r.id AND x.role='assesses' ORDER BY x.topic_revision_id) AS assessed_topics,
    ARRAY(SELECT x.topic_revision_id FROM study.content_alignments x WHERE x.content_revision_id=r.id AND x.role='teaches' ORDER BY x.topic_revision_id) AS teaches_topics,
    ${projection==='outline'?'NULL::text':evidenceSql(equivalent)} AS evidence_hash
   ${this.adoptedContentSql()}
   AND ($3::uuid[] IS NULL OR r.item_id=ANY($3))
   AND ($4::uuid IS NULL OR EXISTS(
     SELECT 1 FROM study.content_alignments x WHERE x.content_revision_id=r.id AND x.topic_revision_id=$4
       AND x.role=CASE WHEN r.kind='question' THEN 'assesses' ELSE 'teaches' END))
   AND ($5::text IS NULL OR r.kind::text=$5)
   ${scope.learnerScope?.source==='progress'?`AND CASE WHEN r.kind='question' THEN
    (EXISTS(SELECT 1 FROM study.learner_sessions ls JOIN study.learner_attempts at ON at.session_id=ls.id
      WHERE ls.user_id=$6 AND ls.subject_id=$7 AND at.user_id=$6 AND NOT at.stale_at_accept)
     OR EXISTS(SELECT 1 FROM study.exam_sessions es JOIN study.exam_answers ea ON ea.session_id=es.id
      WHERE es.user_id=$6 AND es.subject_id=$7 AND ea.user_id=$6))
    ELSE EXISTS(SELECT 1 FROM study.learner_theory_reads tr WHERE tr.user_id=$6 AND tr.subject_id=$7 AND tr.item_id=r.item_id)
    END`:
    scope.learnerScope?.source==='cards'?`AND EXISTS(SELECT 1 FROM study.learner_cards lc
     WHERE lc.user_id=$6 AND lc.subject_id=$7 AND lc.item_id=r.item_id)`:''}
   ORDER BY r.item_id`,[s.release_id,localReview,scope.items??null,scope.topic??null,scope.kind??null,
    ...(scope.learnerScope?[scope.learnerScope.user,s.id]:[])])).rows;
 }
 // Find a qualifying mode without loading revision payloads. Where optional
 // gates exist, reuse the mode rows and evaluate the university gate once.
 private catalogVisibilitySql():string {
  const approved=`m.mode IN('semantic','agent_semantic') OR
   ($1::boolean AND s.slug LIKE 'cgu-infra-dev-%' AND s.context @> '{"local_development_dataset":true}'::jsonb AND m.mode='local_review')`;
  const modes=`FROM study.resolve_adoptions(h.release_id) a
   JOIN study.editorial_publication_modes m ON m.revision_id=a.revision_id`;
  const fixtureGate=`($2::boolean OR NOT (s.context @> '{"test_fixture":true}'::jsonb))${subjectKindGate(this.target)}`;
  if(!this.target.universityReviews&&!this.target.maintainerPreviews){
   return `${fixtureGate} AND EXISTS(SELECT 1 ${modes} WHERE ${approved})`;
  }
  return `${fixtureGate} AND (
   WITH adopted_modes AS MATERIALIZED(
    SELECT m.mode${this.target.maintainerPreviews?',m.preview_release_id':''} ${modes}
   )
   SELECT CASE
    WHEN EXISTS(SELECT 1 FROM adopted_modes m WHERE ${approved}) THEN true
    ${this.target.maintainerPreviews?`WHEN EXISTS(SELECT 1 FROM adopted_modes m
     WHERE m.mode='maintainer_preview' AND m.preview_release_id=h.release_id)
     AND EXISTS(SELECT 1 FROM study.maintainer_preview_access WHERE release_id=h.release_id) THEN true`:''}
    ${this.target.universityReviews?`WHEN EXISTS(SELECT 1 FROM adopted_modes m WHERE m.mode='university_review')
     THEN study.university_release_is_reviewed(h.release_id)`:''}
    ELSE false END)`;
 }
 private async visibleSubjects(c:PoolClient,reviewUser?:string):Promise<any[]> {
  return (await c.query(`SELECT s.id,s.slug,coalesce(s.context->>'display_title',s.title) AS title,s.kind
   ${reviewUser?`,s.context,h.release_id,EXISTS(SELECT 1 FROM study.learner_cards lc WHERE lc.user_id=$3 AND lc.subject_id=s.id) AS has_cards`:''}
   FROM study.subjects s JOIN study.subject_heads h ON h.subject_id=s.id
   WHERE ${this.catalogVisibilitySql()}
   ORDER BY title,s.id`,[this.allowDevelopment,this.allowSyntheticFixtures,...(reviewUser?[reviewUser]:[])])).rows;
 }
 async subjects(user:string):Promise<object> {
  return this.run(user,async c=>({subjects:await this.visibleSubjects(c)}),'catalog');
 }
 async tree(user:string,subject:string):Promise<object> {return this.run(user,async c=>{
  const s=await this.context(c,subject);const roster=await this.roster(c,s,'outline');requireCondition(roster.length,'CONTENT_NOT_AVAILABLE');
  const nodes=(await c.query(`SELECT n.id,n.parent_id,n.title,n.position,n.topic_revision_id FROM study.curriculum_nodes n
   WHERE n.release_id=$1 ORDER BY n.position,n.title,n.id`,[s.release_id])).rows;
  const prerequisites=(await c.query('SELECT node_id,required_node_id,rationale FROM study.curriculum_prerequisites WHERE release_id=$1',[s.release_id])).rows;
  const historical=s.kind==='concurso'?await pastExamOccurrence(c,s.release_id,nodes):undefined;
  return {subject:{id:s.id,title:s.title,slug:s.slug,kind:s.kind},release_id:s.release_id,
   ...(historical?{past_exams:historical}:{}),
   ...(s.context.publication_status==='maintainer_preview'?{content_notice:s.context.preview_notice,validation_status:'pending'}:{}),
   optional_preparation:optionalPreparation(s.context,nodes),nodes:nodes.map(n=>{const questions=roster.filter(q=>q.kind==='question'&&q.assessed_topics.includes(n.topic_revision_id)).length;const theories=roster.filter(q=>q.kind==='theory'&&q.teaches_topics.includes(n.topic_revision_id)).length;return {...n,title:n.parent_id===null&&n.title===s.canonical_title?s.title:n.title,questions,theories,needs_more_questions:n.topic_revision_id!==null&&questions<20};}),prerequisites};
 },'catalog');}
 async topicStatistics(user:string,subject:string,input:unknown):Promise<object>{return this.run(user,async c=>{
  const parsed=z.object({node_id:uuid.optional(),item_id:uuid.optional()}).strict().refine(x=>!!x.node_id!==!!x.item_id).safeParse(input);
  requireCondition(parsed.success,'INVALID_REQUEST');const request=parsed.data!;
  const s=await this.context(c,subject);
  const question=request.item_id?(await this.roster(c,s,'outline',{items:[request.item_id],kind:'question'}))[0]:undefined;
  if(!question){
   if(!request.item_id)await correctSolutionEquivalenceAvailable(c,s);
   const {rowCount}=await c.query(`SELECT 1 ${this.adoptedContentSql()} LIMIT 1`,[s.release_id,this.localReview(s)]);
   requireCondition(rowCount,'CONTENT_NOT_AVAILABLE');
   requireCondition(!request.item_id,'NOT_FOUND');
  }
  const nodes=(await c.query('SELECT id,parent_id,topic_revision_id,title FROM study.curriculum_nodes WHERE release_id=$1',[s.release_id])).rows;
  const topics=new Set<string>();const selectedNodes=new Set<string>();
  if(request.node_id){
   requireCondition(nodes.some(n=>n.id===request.node_id),'NOT_FOUND');const stack=[request.node_id];
   while(stack.length){const id=stack.pop()!;if(selectedNodes.has(id))continue;selectedNodes.add(id);const n=nodes.find(n=>n.id===id);
    if(n?.topic_revision_id)topics.add(n.topic_revision_id);stack.push(...nodes.filter(n=>n.parent_id===id).map(n=>n.id));}
  }else{
   requireCondition(question,'NOT_FOUND');
   question.assessed_topics.forEach(t=>topics.add(t));nodes.filter(n=>topics.has(n.topic_revision_id)).forEach(n=>selectedNodes.add(n.id));
  }
  const stats=(await c.query('SELECT study.topic_usage_statistics($1,$2,$3::uuid[]) AS data',[subject,s.release_id,[...topics]])).rows[0].data;
  const historical=s.kind==='concurso'?await pastExamOccurrence(c,s.release_id,[{id:'selection',parent_id:null,topic_revision_id:null},
   ...nodes.map(n=>selectedNodes.has(n.id)?{...n,parent_id:'selection'}:n)]):undefined;
  return {subject:{id:s.id,title:s.title,kind:s.kind},release_id:s.release_id,
   topics:[...new Map(nodes.filter(n=>topics.has(n.topic_revision_id)).map(n=>[n.topic_revision_id,{id:n.topic_revision_id,title:n.title,node_id:n.id}])).values()],
   app_usage:{period_days:90,minimum_learners:5,minimum_answers:20,metric:'accepted_practice_answers',
    overall:stats.find((r:any)=>r.topic===null),topics:stats.filter((r:any)=>r.topic!==null)},
   ...(historical?{past_exams:historical,selection_node_id:'selection'}:{})};
 });}
 async download(user:string,subject:string,topic:string,view?:unknown,item?:unknown):Promise<object> {return this.run(user,async c=>{
  const s=await this.context(c,subject);requireCondition(uuid.safeParse(topic).success,'INVALID_REQUEST');
  const t=(await c.query(`SELECT r.id,r.title,r.scope,r.objectives FROM study.curriculum_nodes n JOIN study.topic_revisions r ON r.id=n.topic_revision_id
    WHERE n.release_id=$1 AND r.id=$2 LIMIT 1`,[s.release_id,topic])).rows[0];requireCondition(t,'NOT_FOUND');
  if(view==='summary'||view==='lesson'){
   if(view==='lesson')requireCondition(uuid.safeParse(item).success,'INVALID_REQUEST');
   // Preserve the rolling evidence/permission guard used by the full roster.
   await correctSolutionEquivalenceAvailable(c,s);
   const adopted=`${this.adoptedContentSql()}
    AND EXISTS(SELECT 1 FROM study.content_alignments x
     WHERE x.content_revision_id=r.id AND x.topic_revision_id=$3::uuid
     AND x.role=CASE WHEN r.kind='question' THEN 'assesses' ELSE 'teaches' END)`;
   const params=[s.release_id,this.localReview(s),topic];
   const metadata={subject_id:subject,release_id:s.release_id,topic:t};
   if(view==='lesson'){
    const {rows}=await c.query(`SELECT r.item_id,r.id AS revision_id,
     r.payload->'summary' AS summary,r.payload->'body_markdown' AS body_markdown
     ${adopted} AND r.kind='theory' AND r.item_id=$4::uuid ORDER BY r.item_id`,[...params,item]);
    return {...metadata,theories:rows};
   }
   const {rows:[summary]}=await c.query(`SELECT count(*) FILTER(WHERE r.kind='question')::int AS question_count,
    coalesce(jsonb_agg(jsonb_build_object('item_id',r.item_id,'revision_id',r.id,'summary',r.payload->>'summary')
     ORDER BY r.item_id) FILTER(WHERE r.kind='theory'),'[]'::jsonb) AS theories ${adopted}`,params);
   return {...metadata,...summary};
  }
  const content=await this.roster(c,s,'full',{topic});
  return {subject_id:subject,release_id:s.release_id,topic:t,theories:content.filter(q=>q.kind==='theory').map(q=>({item_id:q.item_id,revision_id:q.revision_id,summary:q.payload.summary,body_markdown:q.payload.body_markdown})),
   questions:content.filter(q=>q.kind==='question').map(publicQuestion),downloaded_at:new Date().toISOString()};
 },'catalog');}
 private async projection(c:PoolClient,user:string,s:any,roster:QuestionRow[]):Promise<any[]> {
  const current=roster.filter(q=>q.kind==='question').map(q=>({item_id:q.item_id,evidence_hash:q.evidence_hash}));
  // Aggregate the immutable ledger in PostgreSQL. Transfer one row/topic, never the full history.
  const rows=(await c.query(`WITH current AS(SELECT * FROM jsonb_to_recordset($3::jsonb) AS x(item_id uuid,evidence_hash text)),valid AS MATERIALIZED(
   SELECT a.session_id,a.correct,a.accepted_seq,l.topic_revision_id,s.mode,s.topic_revision_id session_topic_revision_id,
    coalesce(l.assessed_topics,ARRAY(SELECT x.topic_revision_id FROM study.content_alignments x WHERE x.content_revision_id=l.revision_id AND x.role='assesses')) assessed_topics
   FROM study.learner_attempts a JOIN study.learner_slots l ON l.id=a.slot_id JOIN study.learner_sessions s ON s.id=a.session_id JOIN current q ON q.item_id=l.item_id AND q.evidence_hash=l.evidence_hash
   WHERE a.user_id=$1 AND s.subject_id=$2 AND NOT a.stale_at_accept
 UNION ALL SELECT a.session_id,a.correct,a.accepted_seq,NULL::uuid,'exam'::text,NULL::uuid,ARRAY(SELECT x.topic_revision_id FROM study.content_alignments x WHERE x.content_revision_id=sl.revision_id AND x.role='assesses') FROM study.exam_answers a JOIN study.exam_slots sl ON sl.id=a.slot_id JOIN study.exam_sessions es ON es.id=a.session_id JOIN current q ON q.item_id=sl.item_id AND q.evidence_hash=sl.evidence_hash WHERE a.user_id=$1 AND es.subject_id=$2 AND a.answer<>'null'::jsonb AND NOT EXISTS(SELECT 1 FROM study.exam_answers newer WHERE newer.slot_id=a.slot_id AND newer.accepted_seq>a.accepted_seq) AND (es.finished_at IS NOT NULL OR es.deadline<=clock_timestamp())),expanded AS MATERIALIZED(SELECT v.*,unnest(assessed_topics) topic FROM valid v),ranked AS(SELECT *,row_number() OVER(PARTITION BY topic ORDER BY accepted_seq DESC) recent FROM expanded),stats AS(SELECT topic,count(*)::int valid_attempts,count(*) FILTER(WHERE recent<=10 AND correct)::int last10_correct,count(*) FILTER(WHERE recent<=10)::int window_size FROM ranked GROUP BY topic),completed AS(SELECT session_id,topic,mode,count(*) FILTER(WHERE correct)::int correct FROM expanded WHERE session_topic_revision_id=topic AND mode IN('practice','diagnostic') GROUP BY session_id,topic,mode HAVING count(*)=10),flags AS(SELECT topic,bool_or(mode='practice') practice_completed,bool_or(mode='diagnostic' AND correct>=8) known FROM completed GROUP BY topic)
   SELECT DISTINCT n.topic_revision_id,t.title,coalesce(stats.valid_attempts,0) valid_attempts,coalesce(stats.last10_correct,0) last10_correct,coalesce(flags.practice_completed,false) practice_completed,coalesce(flags.known,false) known,(coalesce(flags.practice_completed OR flags.known,false) OR coalesce(stats.window_size=10 AND stats.last10_correct>=8,false)) learned,coalesce(stats.window_size=10 AND stats.last10_correct>=8,false) mastered
   FROM study.curriculum_nodes n JOIN study.topic_revisions t ON t.id=n.topic_revision_id LEFT JOIN stats ON stats.topic=n.topic_revision_id LEFT JOIN flags ON flags.topic=n.topic_revision_id WHERE n.release_id=$4 ORDER BY t.title,n.topic_revision_id`,[user,s.id,JSON.stringify(current),s.release_id])).rows;
  const reads=(await c.query('SELECT DISTINCT item_id,evidence_hash FROM study.learner_theory_reads WHERE user_id=$1 AND subject_id=$2',[user,s.id])).rows;
  return rows.map(t=>({...t,theory_read:roster.some(q=>q.kind==='theory'&&q.teaches_topics.includes(t.topic_revision_id)&&reads.some(r=>r.item_id===q.item_id&&r.evidence_hash===q.evidence_hash))}));
 }
 async progress(user:string,subject:string):Promise<object> {return this.run(user,async c=>{const s=await this.context(c,subject);const roster=await this.roster(c,s,'evidence',{learnerScope:{source:'progress',user}});return {subject_id:subject,release_id:s.release_id,topics:await this.projection(c,user,s,roster)};});}
 private async dueCards(c:PoolClient,user:string,subject:string,roster:QuestionRow[]):Promise<any[]> {
  const current=new Map(roster.filter(q=>q.kind==='question').map(q=>[q.item_id,q]));
  const now=new Date();const cards=(await c.query('SELECT * FROM study.learner_cards WHERE user_id=$1 AND subject_id=$2 ORDER BY due,item_id',[user,subject])).rows;
  return cards.filter(card=>current.has(card.item_id)).map(card=>({...card,current:current.get(card.item_id),stale_evidence:card.evidence_hash!==current.get(card.item_id)!.evidence_hash}))
   .filter(card=>card.stale_evidence||new Date(card.due)<=now);
 }
 async reviews(user:string,subject:string):Promise<object> {return this.run(user,async c=>{const s=await this.context(c,subject);return {items:(await this.dueCards(c,user,subject,await this.roster(c,s,'full',{kind:'question',learnerScope:{source:'cards',user}}))).map(card=>({...publicQuestion(card.current),due:card.stale_evidence?new Date().toISOString():card.due,stale_evidence:card.stale_evidence}))};});}
 async reviewCounts(user:string):Promise<object> {return this.run(user,async c=>{
  const subjects=await this.visibleSubjects(c,user);
  const counts:Record<string,number>=Object.fromEntries(subjects.map(s=>[s.id,0]));
  const withCards=subjects.filter(s=>s.has_cards);
  if(!withCards.length)return {counts};
  const state=await equivalenceState(c);
  for(const s of withCards){
   requireCondition(!s.context.test_fixture||this.allowSyntheticFixtures,'NOT_FOUND');
   checkEquivalence(state,s);
  }
  // Count only current adoptions belonging to this learner. Due cards need no hash
  // comparison; future cards are due only when their current evidence has changed.
  const {rows}=await c.query(`WITH candidates AS MATERIALIZED(
   SELECT s.*,a.placements,a.revision_id,lc.due,lc.evidence_hash
   FROM unnest($2::uuid[],$3::uuid[],$4::boolean[]) AS s(subject_id,release_id,local_review)
   CROSS JOIN LATERAL study.resolve_adoptions(s.release_id) a
   JOIN study.learner_cards lc ON lc.user_id=$1 AND lc.subject_id=s.subject_id AND lc.item_id=a.item_id
  )${this.target.universityReviews?`, reviewed AS MATERIALIZED(
   SELECT release_id,study.university_release_is_reviewed(release_id) AS allowed
   FROM (SELECT DISTINCT a.release_id FROM candidates a JOIN study.editorial_publication_modes m
    ON m.revision_id=a.revision_id WHERE m.mode='university_review') releases
  )`:''}
   SELECT a.subject_id,count(*)::int AS due FROM candidates a
   JOIN study.content_revisions r ON r.id=a.revision_id
   JOIN study.editorial_publication_modes m ON m.revision_id=r.id
   ${this.target.universityReviews?'LEFT JOIN reviewed ur ON ur.release_id=a.release_id':''}
   WHERE ${this.eligibleRosterSql('a.release_id','a.local_review','ur.allowed')} AND r.kind='question'
   AND CASE WHEN a.due<=$5 THEN true ELSE a.evidence_hash IS DISTINCT FROM ${evidenceSql(state?.present===true)} END
   GROUP BY a.subject_id`,[user,withCards.map(s=>s.id),withCards.map(s=>s.release_id),withCards.map(s=>this.localReview(s)),new Date()]);
  for(const row of rows)counts[row.subject_id]=row.due;
  return {counts};
 });}
 private publicAck(ack:any,explanation:string,payload?:any):any {
  const feedback=Object.prototype.hasOwnProperty.call(ack,'explanation')?ack:{...ack,explanation};
  if(payload===undefined)return feedback;
  // Hydrate only after an accepted answer, from that slot's immutable revision.
  // Never expose arbitrary editorial metadata or synthetic keys as option feedback.
  const allowed=payload.format==='ABCDE'?['A','B','C','D','E']:payload.format==='ABCD'?['A','B','C','D']:[];
  const distractors=payload.distractor_explanations;
  const entries=Array.isArray(payload.options)&&distractors&&typeof distractors==='object'&&!Array.isArray(distractors)
   ?payload.options.filter((o:any)=>o&&allowed.includes(o.id)&&o.id!==payload.correct_option_id&&
     Object.prototype.hasOwnProperty.call(distractors,o.id)&&typeof distractors[o.id]==='string'&&distractors[o.id].trim().length>0)
     .map((o:any)=>[o.id,distractors[o.id]]) : [];
  return {...feedback,distractor_explanations:Object.fromEntries(entries)};
 }
 private async getSession(c:PoolClient,user:string,id:string,createdRoster?:QuestionRow[]):Promise<any> {
  const s=(await c.query('SELECT id,subject_id,release_id,topic_revision_id,mode,created_at,question_count FROM study.learner_sessions WHERE id=$1 AND user_id=$2',[id,user])).rows[0];requireCondition(s,'NOT_FOUND');
  const rows=(await c.query(`SELECT l.id,l.position,l.item_id,l.revision_id,l.evidence_hash,r.payload,a.ack,a.answer FROM study.learner_slots l
   JOIN study.content_revisions r ON r.id=l.revision_id LEFT JOIN study.learner_attempts a ON a.slot_id=l.id
   WHERE l.session_id=$1 ORDER BY l.position`,[id])).rows;
  const current=new Map((createdRoster??await this.roster(c,await this.context(c,s.subject_id),'evidence',{
   items:rows.map(q=>q.item_id),
  })).map(q=>[q.item_id,q.evidence_hash]));
  return {...s,slots:rows.map(q=>({id:q.id,position:q.position,item_id:q.item_id,revision_id:q.revision_id,question:publicQuestion(q),answer:q.ack?q.answer:null,ack:q.ack?this.publicAck(q.ack,q.payload.explanation,q.payload):null,current_evidence_valid:current.get(q.item_id)===q.evidence_hash&&!q.ack?.stale_evidence}))};
 }
 async session(user:string,id:string):Promise<object> {requireCondition(uuid.safeParse(id).success,'INVALID_REQUEST');return this.run(user,c=>this.getSession(c,user,id));}
 async createSession(user:string,input:unknown):Promise<object> {
  const parsed=sessionInput.safeParse(input);requireCondition(parsed.success,'INVALID_REQUEST');const p=parsed.data;
  requireCondition((p.mode==='practice'||p.mode==='diagnostic')===Boolean(p.topic_revision_id),'INVALID_REQUEST');
  return this.run(user,async c=>{
   const s=await this.context(c,p.subject_id);
   let questions=await this.roster(c,s,'evidence',{kind:'question',topic:p.topic_revision_id,
    ...(p.mode==='review'?{learnerScope:{source:'cards',user} as const}:{})});
   if(p.mode==='general') {const topics=await this.projection(c,user,s,questions);const learned=new Set(topics.filter(t=>t.learned).map(t=>t.topic_revision_id));questions=questions.filter(q=>q.assessed_topics.some(t=>learned.has(t)));requireCondition(questions.length,'NO_LEARNED_TOPICS');}
   if(p.mode==='review') {const due=await this.dueCards(c,user,s.id,questions);questions=due.map(card=>card.current);requireCondition(questions.length,'NO_DUE_REVIEWS');}
   requireCondition(questions.length,'CONTENT_NOT_AVAILABLE');
   if(p.mode==='diagnostic')requireCondition(questions.length>=10,'INSUFFICIENT_DIAGNOSTIC_QUESTIONS');
   const active=(await c.query(`SELECT count(*)::int AS n FROM study.learner_sessions s WHERE s.user_id=$1 AND s.created_at>now()-interval '30 days' AND
    (SELECT count(*) FROM study.learner_attempts a WHERE a.session_id=s.id)<s.question_count`,[user])).rows[0].n;
   requireCondition(active<50,'TOO_MANY_OPEN_SESSIONS');
   // Rotate by existing accepted answers: repeated practice sessions cover the bank before cycling.
   const count=p.mode==='review'?0:(await c.query('SELECT count(*)::int AS n FROM study.learner_attempts a JOIN study.learner_sessions s ON s.id=a.session_id WHERE a.user_id=$1 AND s.subject_id=$2',[user,s.id])).rows[0].n;
   const questionCount=p.mode==='review'?Math.min(10,questions.length):10;
   const chosen=Array.from({length:questionCount},(_,i)=>questions[(count+i)%questions.length]);const id=randomUUID();
   await c.query('INSERT INTO study.learner_sessions(id,user_id,subject_id,release_id,topic_revision_id,mode,question_count) VALUES($1,$2,$3,$4,$5,$6,$7)',[id,user,s.id,s.release_id,p.topic_revision_id??null,p.mode,questionCount]);
   await c.query(`INSERT INTO study.learner_slots(id,session_id,position,item_id,revision_id,topic_revision_id,evidence_hash,assessed_topics)
    SELECT x.id,$1,x.position,x.item_id,x.revision_id,x.topic_revision_id,x.evidence_hash,x.assessed_topics
    FROM jsonb_to_recordset($2::jsonb) AS x(id uuid,position int,item_id uuid,revision_id uuid,topic_revision_id uuid,evidence_hash text,assessed_topics uuid[])`,
    [id,JSON.stringify(chosen.map((q,position)=>({id:randomUUID(),position,item_id:q.item_id,revision_id:q.revision_id,
     topic_revision_id:q.topic_revision_id,evidence_hash:q.evidence_hash,assessed_topics:q.assessed_topics})))]);
   // This transaction still holds the catalog lock from selection. Reuse the
   // chosen evidence, fetching payloads only for the slots we actually created.
   return {...await this.getSession(c,user,id,chosen),warning:questions.length<20?'NEEDS_MORE_QUESTIONS':null};
  });
 }
 async submit(user:string,input:unknown):Promise<object> {
  const parsed=attemptInput.safeParse(input);requireCondition(parsed.success,'INVALID_REQUEST');const p=parsed.data;const hash=digest(p);
  return this.run(user,async c=>{
   const previous=(await c.query(`SELECT a.user_id,a.request_hash,a.ack,r.payload FROM study.learner_attempts a JOIN study.learner_slots l ON l.id=a.slot_id JOIN study.content_revisions r ON r.id=l.revision_id WHERE a.event_id=$1`,[p.event_id])).rows[0];
   if(previous){requireCondition(previous.user_id===user,'NOT_FOUND');requireCondition(previous.request_hash===hash,'EVENT_CONFLICT');return this.publicAck(previous.ack,previous.payload.explanation,previous.payload);}
   const slot=(await c.query(`SELECT l.*,s.subject_id,r.payload FROM study.learner_slots l JOIN study.learner_sessions s ON s.id=l.session_id
    JOIN study.content_revisions r ON r.id=l.revision_id WHERE l.id=$1 AND l.session_id=$2 AND s.user_id=$3`,[p.slot_id,p.session_id,user])).rows[0];requireCondition(slot,'NOT_FOUND');
   requireCondition(!(await c.query('SELECT 1 FROM study.learner_attempts WHERE slot_id=$1',[p.slot_id])).rowCount,'SLOT_ALREADY_ANSWERED');
   const correct=gradeAnswer(slot.payload,p.answer);const s=await this.context(c,slot.subject_id);const [current]=await this.roster(c,s,'evidence',{items:[slot.item_id]});
   const stale=!current||current.evidence_hash!==slot.evidence_hash;const now=new Date();const attempt=randomUUID();let nextCard:any=null;
   if(!stale) {
    const old=(await c.query('SELECT card,evidence_hash FROM study.learner_cards WHERE user_id=$1 AND subject_id=$2 AND item_id=$3',[user,s.id,slot.item_id])).rows[0];
    nextCard=scheduler.next(old?.evidence_hash===current.evidence_hash?old.card:createEmptyCard(now),now,correct?Rating.Good:Rating.Again).card;
   }
   const a=(await c.query("SELECT nextval('study.learner_attempts_accepted_seq_seq') AS accepted_seq,clock_timestamp() AS accepted_at")).rows[0];
   const ack={event_id:p.event_id,attempt_id:attempt,correct,correct_answer:slot.payload.format==='CE'?slot.payload.correct_boolean:slot.payload.correct_option_id,
    stale_evidence:stale,accepted_seq:String(a.accepted_seq),accepted_at:a.accepted_at.toISOString(),review_due:nextCard?.due.toISOString()??null};
   await c.query(`INSERT INTO study.learner_attempts(id,event_id,user_id,session_id,slot_id,request_hash,answer,client_answered_at,correct,stale_at_accept,ack,accepted_seq,accepted_at)
    OVERRIDING SYSTEM VALUE VALUES($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9,$10,$11,$12,$13)`,
    [attempt,p.event_id,user,p.session_id,p.slot_id,hash,JSON.stringify(p.answer),p.client_answered_at,correct,stale,ack,a.accepted_seq,a.accepted_at]);
   if(nextCard)await c.query(`INSERT INTO study.learner_cards(user_id,subject_id,item_id,evidence_hash,card,parameters,scheduler_version,due,last_attempt_id)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT(user_id,subject_id,item_id) DO UPDATE SET evidence_hash=excluded.evidence_hash,
    card=excluded.card,parameters=excluded.parameters,scheduler_version=excluded.scheduler_version,due=excluded.due,last_attempt_id=excluded.last_attempt_id`,[user,s.id,slot.item_id,current!.evidence_hash,nextCard,SCHEDULER_PARAMETERS,SCHEDULER_VERSION,nextCard.due,attempt]);
   return this.publicAck(ack,slot.payload.explanation,slot.payload);
  });
 }
 async history(user:string,subject:string,limit=100,before?:string,view?:unknown,slot?:unknown):Promise<object> {
  requireCondition(Number.isInteger(limit)&&limit>=1&&limit<=100&&(before===undefined||
   (typeof before==='string'&&/^[0-9]{1,19}$/.test(before)&&BigInt(before)<=9223372036854775807n))&&
   (slot===undefined||uuid.safeParse(slot).success),'INVALID_REQUEST');
  return this.run(user,async c=>{
   const s=await this.context(c,subject);
   if(view==='accuracy'){
    // Keep the device's day boundaries and the existing 100-attempt sample.
    const items=(await c.query(`SELECT a.correct,a.client_answered_at FROM study.learner_attempts a
     JOIN study.learner_sessions s ON s.id=a.session_id
     WHERE a.user_id=$1 AND s.subject_id=$2 ORDER BY a.accepted_seq DESC LIMIT 100`,[user,subject])).rows;
    return {items};
   }
   if(view==='list'){
    const items=(await c.query(`SELECT a.slot_id,a.correct,a.accepted_at,a.accepted_seq,
     left(regexp_replace(left(r.payload->>'stem',2048),'data:image/png;base64,[A-Za-z0-9+/=]+','[figura]','g'),240) AS preview
     FROM study.learner_attempts a JOIN study.learner_sessions s ON s.id=a.session_id
     JOIN study.learner_slots l ON l.id=a.slot_id JOIN study.content_revisions r ON r.id=l.revision_id
     WHERE a.user_id=$1 AND s.subject_id=$2 AND ($3::bigint IS NULL OR a.accepted_seq<$3::bigint)
     ORDER BY a.accepted_seq DESC LIMIT $4`,[user,subject,before??null,limit])).rows;
    return {items,next_before:items.length===limit?String(items[items.length-1].accepted_seq):null};
   }
   // Bound the ledger in SQL before reading JSON payloads, never materialize the account's full ACK history.
   const attempts=(await c.query(`SELECT a.session_id,a.slot_id,a.ack,a.answer,a.client_answered_at,a.accepted_seq,a.stale_at_accept,
     l.item_id,l.revision_id,l.topic_revision_id,l.evidence_hash,r.payload
    FROM study.learner_attempts a JOIN study.learner_slots l ON l.id=a.slot_id
    JOIN study.learner_sessions s ON s.id=a.session_id JOIN study.content_revisions r ON r.id=l.revision_id
    WHERE a.user_id=$1 AND s.subject_id=$2 AND ($3::bigint IS NULL OR a.accepted_seq<$3::bigint)
     AND ($5::uuid IS NULL OR a.slot_id=$5)
    ORDER BY a.accepted_seq DESC LIMIT $4`,[user,subject,before??null,limit,slot??null])).rows;
   const current=new Map((await this.roster(c,s,'evidence',{kind:'question',items:attempts.map(a=>a.item_id)})).map(q=>[q.item_id,q.evidence_hash]));
   return {items:attempts.map(a=>({...this.publicAck(a.ack,a.payload.explanation,a.payload),question:publicQuestion(a),session_id:a.session_id,slot_id:a.slot_id,item_id:a.item_id,
    topic_revision_id:a.topic_revision_id,answer:a.answer,client_answered_at:a.client_answered_at,
    evidence_valid:!a.stale_at_accept&&current.get(a.item_id)===a.evidence_hash})),
    next_before:attempts.length===limit?String(attempts[attempts.length-1].accepted_seq):null};
  });
 }
 async feedback(user:string,event:string,input:unknown):Promise<object> {
  const parsed=feedbackInput.safeParse(input);requireCondition(uuid.safeParse(event).success&&parsed.success,'INVALID_REQUEST');const p=parsed.data;
  return this.run(user,async c=>{const a=(await c.query('SELECT id,correct FROM study.learner_attempts WHERE event_id=$1 AND user_id=$2',[event,user])).rows[0];requireCondition(a,'NOT_FOUND');requireCondition(!a.correct,'FEEDBACK_REQUIRES_MISTAKE');
   const old=(await c.query('SELECT classification FROM study.learner_feedback WHERE attempt_id=$1',[a.id])).rows[0];
   if(old)requireCondition(old.classification===p.classification,'EVENT_CONFLICT');else await c.query('INSERT INTO study.learner_feedback(attempt_id,user_id,classification) VALUES($1,$2,$3)',[a.id,user,p.classification]);
   return {event_id:event,classification:p.classification};});
 }
 async theoryRead(user:string,input:unknown):Promise<object> {
  const parsed=theoryReadInput.safeParse(input);requireCondition(parsed.success,'INVALID_REQUEST');const p=parsed.data;const hash=digest(p);
  return this.run(user,async c=>{const old=(await c.query('SELECT user_id,request_hash FROM study.learner_theory_reads WHERE event_id=$1',[p.event_id])).rows[0];
   if(old){requireCondition(old.user_id===user,'NOT_FOUND');requireCondition(old.request_hash===hash,'EVENT_CONFLICT');return {event_id:p.event_id,accepted:true};}
   const s=await this.context(c,p.subject_id);const q=(await this.roster(c,s,'evidence',{kind:'theory',items:[p.item_id]})).find(row=>row.revision_id===p.revision_id);requireCondition(q,'STALE_THEORY');
   await c.query(`INSERT INTO study.learner_theory_reads(event_id,user_id,subject_id,item_id,revision_id,evidence_hash,request_hash,client_read_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8)`,[p.event_id,user,p.subject_id,p.item_id,p.revision_id,q.evidence_hash,hash,p.client_read_at]);return {event_id:p.event_id,accepted:true};});
 }

 async activity(user:string):Promise<object> {return this.run(user,async c=>{
  // One statement; event sources live in separate CTEs and are only UNION ALLed (never joined) so XP cannot multiply.
  const r=(await c.query(`WITH vis AS(SELECT s.id FROM study.subjects s JOIN study.subject_heads h ON h.subject_id=s.id
    WHERE ${this.catalogVisibilitySql()}),
   att AS(SELECT a.session_id,a.correct,ss.question_count,
     (LEAST(a.accepted_at,GREATEST(a.client_answered_at,ss.created_at,a.accepted_at-interval '36 hours')) AT TIME ZONE 'America/Sao_Paulo')::date AS day
    FROM study.learner_attempts a JOIN study.learner_sessions ss ON ss.id=a.session_id WHERE a.user_id=$3 AND ss.user_id=$3 AND ss.subject_id IN(SELECT id FROM vis)),
   sess AS(SELECT session_id,question_count,count(*)::int AS n,count(*) FILTER(WHERE correct)::int AS c,max(day) AS day FROM att GROUP BY session_id,question_count HAVING count(*)=question_count),
   reads AS(SELECT (r.accepted_at AT TIME ZONE 'America/Sao_Paulo')::date AS day,row_number() OVER(PARTITION BY r.item_id ORDER BY r.accepted_at,r.event_id) AS rn
    FROM study.learner_theory_reads r WHERE r.user_id=$3 AND r.subject_id IN(SELECT id FROM vis)),
   exam AS(SELECT (x.accepted_at AT TIME ZONE 'America/Sao_Paulo')::date AS day FROM study.exam_answers x JOIN study.exam_sessions es ON es.id=x.session_id
    WHERE x.user_id=$3 AND es.user_id=$3 AND es.subject_id IN(SELECT id FROM vis) AND x.answer<>'null'::jsonb),
   events(day,xp,active) AS(
    SELECT day,CASE WHEN correct THEN 10 ELSE 0 END,true FROM att
    UNION ALL SELECT day,(CASE WHEN c>=5 THEN 20 ELSE 0 END)+(CASE WHEN c=n AND question_count>=5 THEN 10 ELSE 0 END),false FROM sess
    UNION ALL SELECT day,CASE WHEN rn=1 THEN 15 ELSE 0 END,true FROM reads
    UNION ALL SELECT day,0,true FROM exam),
   daily AS(SELECT day,sum(xp)::int AS xp,bool_or(active) AS active FROM events GROUP BY day),
   clock AS(SELECT (clock_timestamp() AT TIME ZONE 'America/Sao_Paulo')::date AS today)
   SELECT to_char(clock.today,'YYYY-MM-DD') AS today,
    coalesce((SELECT sum(xp) FROM daily),0)::int AS total,
    coalesce((SELECT xp FROM daily WHERE day=clock.today),0)::int AS today_xp,
    coalesce((SELECT jsonb_object_agg(to_char(day,'YYYY-MM-DD'),xp) FROM daily WHERE day>clock.today-$4::int),'{}'::jsonb) AS window_xp,
    coalesce((SELECT array_agg(to_char(day,'YYYY-MM-DD') ORDER BY day) FROM daily WHERE active),'{}'::text[]) AS active_days,
    (SELECT count(*) FROM att)::int AS answered,(SELECT count(*) FROM att WHERE correct)::int AS correct,
    (SELECT count(*) FROM reads WHERE rn=1)::int AS theory_reads,(SELECT count(*) FROM sess)::int AS sessions_completed,
    (SELECT count(*) FROM sess WHERE c=n AND question_count>=5)::int AS perfect_sessions
   FROM clock`,[this.allowDevelopment,this.allowSyntheticFixtures,user,XP_V1.days])).rows[0];
  const base=dayNumber(r.today);const days=Array.from({length:XP_V1.days},(_,i)=>{const day=dayString(base-XP_V1.days+1+i);return {day,xp:r.window_xp[day]??0,active:r.active_days.includes(day)};});
  return {rules:XP_V1.rules,timezone:XP_V1.timezone,today:r.today,xp:{total:r.total,today:r.today_xp},streak:streakFrom(r.active_days,r.today),days,
   counts:{answered:r.answered,correct:r.correct,theory_reads:r.theory_reads,sessions_completed:r.sessions_completed,perfect_sessions:r.perfect_sessions}};
 });}
}
