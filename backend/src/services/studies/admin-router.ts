import {editorialErrorCode} from './errors';
import { Router, RequestHandler, json } from 'express';
import { Pool } from 'pg';
import { z } from 'zod';
import { randomUUID } from 'node:crypto';
import { EditorialService } from './editorial';
import { EditorialError, requireCondition, uuid, sha } from './contracts';
import { transaction } from './database';

export async function requireStudySuperadmin(pool:Pool,user:string):Promise<void> {
 requireCondition(uuid.safeParse(user).success,'LOGIN_REQUIRED');
 await transaction(pool,async c=>{
  requireCondition((await c.query("SELECT 1 FROM public.admins WHERE auth_id=$1 AND role='superadmin'",[user])).rowCount,'SUPERADMIN_REQUIRED');
 });
}
export function createStudyAdminRouter(pool:Pool,editorial:EditorialService,key:string,authenticate:RequestHandler):Router {
 const router=Router();router.use(authenticate);router.use((_req,res,next)=>{res.set('Cache-Control','private, no-store');next();});
 router.use(async(_req,res,next)=>{try{await requireStudySuperadmin(pool,res.locals.studyUserId);next();}
  catch(e){const code=e instanceof EditorialError?e.code:'ADMIN_AUTH_UNAVAILABLE';res.status(code==='SUPERADMIN_REQUIRED'?403:503).json({error:code});}});
 router.use(json({limit:'2mb'}));
 const id=(value:unknown)=>{const p=uuid.safeParse(value);requireCondition(p.success,'INVALID_REQUEST');return p.data;};
 const parse=<T>(schema:z.ZodType<T>,value:unknown):T=>{const p=schema.safeParse(value);requireCondition(p.success,'INVALID_REQUEST');return p.data;};
 function route(method:'get'|'post',path:string,action:(req:any)=>Promise<unknown>,audit?:string):void {
  router[method](path,async(req,res)=>{try{
   // Record the admitted operation before mutation; failed audit cannot hide a commit.
   if(audit)await transaction(pool,c=>c.query('INSERT INTO study.admin_actions(actor_id,action,batch_id) VALUES($1,$2,$3)',[res.locals.studyUserId,audit,req.params.id===undefined?null:id(req.params.id)]).then(()=>{}));
   const result=await action(req);
   res.set('Cache-Control','private, no-store').json(result);
  }catch(e){const code=editorialErrorCode(e);
   const status=code==='FORBIDDEN'||code==='SUPERADMIN_REQUIRED'?403:code==='NOT_FOUND'?404:
    /CONFLICT|STALE|UNKNOWN/.test(code)?409:/INVALID|REQUIRED|UNSAFE|DUPLICATE|CYCLE|ORPHAN/.test(code)?400:503;
   res.status(status).json({error:code});}});
 }
 // Moderation lives in the community router (/studies/moderation/*), with a single error mapping.
 route('get','/subjects',()=>editorial.subjects(key));
 route('get','/subjects/:id/tree',q=>editorial.tree(key,id(q.params.id)));
 route('get','/taxonomy',q=>editorial.taxonomy(key,q.query.release_id===undefined?undefined:id(q.query.release_id),q.query.parent_id===undefined?undefined:id(q.query.parent_id),q.query.cursor===undefined?undefined:String(q.query.cursor)));
 route('get','/topics',q=>editorial.topics(key,String(q.query.query??''),50));
 route('get','/subjects/:id/inventory',q=>editorial.inventory(key,parse(z.object({subject_id:uuid,scope:z.literal('adopted'),kind:z.enum(['question','theory']).optional(),topic_revision_id:uuid.optional(),limit:z.number().int().min(1).max(100),cursor:z.string().max(4096).optional(),query:z.string().max(200).optional()}),{...q.query,subject_id:q.params.id,scope:'adopted',limit:50})));
 route('get','/revisions/:id',q=>editorial.content(key,id(q.params.id)));
 route('get','/subjects/:id/coverage',async q=>{
  const tree:any=await editorial.tree(key,id(q.params.id));
  return transaction(pool,async c=>({release_id:tree.release.id,nodes:(await c.query(`WITH counts AS (
   SELECT (p->>'node_id')::uuid AS node_id,count(DISTINCT a.item_id) FILTER(WHERE r.kind='question')::int AS questions,
    count(DISTINCT a.item_id) FILTER(WHERE r.kind='theory')::int AS theories
   FROM study.resolve_adoptions($1) a JOIN study.content_revisions r ON r.id=a.revision_id
   CROSS JOIN LATERAL jsonb_array_elements(a.placements) p GROUP BY 1)
   SELECT n.id,n.parent_id,n.title,n.topic_revision_id,t.objectives,coalesce(c.questions,0) AS questions,coalesce(c.theories,0) AS theories,
    CASE WHEN n.topic_revision_id IS NOT NULL THEN greatest(0,20-coalesce(c.questions,0)) ELSE 0 END AS deficit
   FROM study.curriculum_nodes n LEFT JOIN study.topic_revisions t ON t.id=n.topic_revision_id LEFT JOIN counts c ON c.node_id=n.id WHERE n.release_id=$1 ORDER BY n.position,n.id`,[tree.release.id])).rows}));
 });
 route('get','/subjects/:id/statistics',async q=>{
  const tree:any=await editorial.tree(key,id(q.params.id));return transaction(pool,async c=>({items:(await c.query(`WITH current AS MATERIALIZED(SELECT r.id,r.item_id,r.payload FROM study.resolve_adoptions($1) a JOIN study.content_revisions r ON r.id=a.revision_id WHERE r.kind='question'),stats AS(SELECT sl.item_id,sl.revision_id,count(*)::int attempts,count(*) FILTER(WHERE a.correct)::int correct,count(DISTINCT a.user_id)::int learners,count(*) FILTER(WHERE f.classification='calculation')::int calculation_errors,count(*) FILTER(WHERE f.classification='content_gap')::int content_gaps,count(*) FILTER(WHERE f.classification='misread')::int misreads FROM study.learner_attempts a JOIN study.learner_sessions s ON s.id=a.session_id JOIN study.learner_slots sl ON sl.id=a.slot_id LEFT JOIN study.learner_feedback f ON f.attempt_id=a.id WHERE s.subject_id=$2 GROUP BY sl.item_id,sl.revision_id)
 SELECT r.item_id,r.id revision_id,left(r.payload->>'stem',300) stem,(r.payload->>'difficulty')::int initial_difficulty,coalesce(s.attempts,0) current_revision_attempts,coalesce(s.correct,0) correct,CASE WHEN s.attempts>0 THEN round(s.correct::numeric/s.attempts,4) ELSE NULL END observed_accuracy,coalesce(s.learners,0) learners,coalesce(s.calculation_errors,0) calculation_errors,coalesce(s.content_gaps,0) content_gaps,coalesce(s.misreads,0) misreads,(SELECT coalesce(sum(h.attempts),0)::int FROM stats h WHERE h.item_id=r.item_id) historical_attempts
 FROM current r LEFT JOIN stats s ON s.item_id=r.item_id AND s.revision_id=r.id WHERE ($3::uuid IS NULL OR r.item_id>$3) ORDER BY r.item_id LIMIT 201`,[tree.release.id,q.params.id,q.query.after===undefined?null:id(q.query.after)])).rows}));
 });
 route('get','/metrics',async q=>{
  const subjects:any=await editorial.subjects(key);const ids=subjects.map((s:any)=>s.id);
  const days=parse(z.coerce.number().int().min(1).max(180),q.query.days??30);
  const user=q.query.user_id===undefined?null:id(q.query.user_id);
  return transaction(pool,async c=>({
   learner:(await c.query(`SELECT count(*)::int AS attempts,count(DISTINCT a.user_id)::int AS active_users,
    count(*) FILTER(WHERE a.correct)::int AS correct FROM study.learner_attempts a JOIN study.learner_sessions s ON s.id=a.session_id
    WHERE s.subject_id=ANY($1::uuid[]) AND a.accepted_at>=now()-make_interval(days=>$2) AND ($3::uuid IS NULL OR a.user_id=$3)`,[ids,days,user])).rows[0],
   sections:(await c.query(`SELECT day,section,code,sum(count)::bigint AS count,sum(total_duration_ms)::bigint AS duration_ms
    FROM study.telemetry_daily WHERE day>=current_date-$1::int AND ($2::uuid IS NULL OR user_id=$2)
    GROUP BY day,section,code ORDER BY day DESC,section,code LIMIT 1000`,[days,user])).rows,
   validation:(await c.query(`SELECT j.status,count(*)::int AS jobs,coalesce(sum(reserved_microusd),0)::bigint AS reserved_microusd
    FROM study.validation_jobs j JOIN study.editorial_batches b ON b.id=j.batch_id WHERE b.subject_id=ANY($1::uuid[]) GROUP BY j.status`,[ids])).rows,
   users:(await c.query(`SELECT a.user_id,count(*)::int AS attempts,count(*) FILTER(WHERE a.correct)::int AS correct
    FROM study.learner_attempts a JOIN study.learner_sessions s ON s.id=a.session_id
    WHERE s.subject_id=ANY($1::uuid[]) AND a.accepted_at>=now()-make_interval(days=>$2)
    GROUP BY a.user_id ORDER BY count(*) DESC,a.user_id LIMIT 100`,[ids,days])).rows,
   simulados:(await c.query(`SELECT count(*)::int sessions,count(*) FILTER(WHERE finished_at IS NOT NULL OR deadline<=now())::int finished FROM study.exam_sessions WHERE subject_id=ANY($1::uuid[]) AND created_at>=now()-make_interval(days=>$2) AND ($3::uuid IS NULL OR user_id=$3)`,[ids,days,user])).rows[0],
   installations:{status:'integration_pending',count:null},rankings:{status:'phase_2',items:[]},days,
  }));
 });
 route('get','/subjects/:id/sources',async q=>{
  const tree:any=await editorial.tree(key,id(q.params.id));
  return transaction(pool,async c=>(await c.query(`SELECT DISTINCT s.id,s.kind,s.source_key AS key,r.id AS revision_id,s.title,s.url,r.locator,r.rights_notes,r.excerpt
    FROM study.resolve_adoptions($1) a JOIN study.content_sources cs ON cs.content_revision_id=a.revision_id
    JOIN study.source_revisions r ON r.id=cs.source_revision_id JOIN study.sources s ON s.id=r.source_id
    ORDER BY s.title,r.id LIMIT 200`,[tree.release.id])).rows);
 });
 route('get','/batches',async()=>{
  const subjects:any=await editorial.subjects(key);return transaction(pool,async c=>(await c.query(`SELECT id,subject_id,status,version,receipt_id,created_at FROM study.editorial_batches WHERE key_id=(SELECT id FROM study.editorial_keys WHERE secret_hash=$1) AND subject_id=ANY($2::uuid[]) ORDER BY created_at DESC LIMIT 100`,[sha(key),subjects.map((s:any)=>s.id)])).rows);
 });
 route('post','/ids',async q=>({ids:Array.from({length:parse(z.number().int().min(1).max(200),q.body.count)},()=>randomUUID())}));
 route('post','/batches/prepare',q=>{const p=parse(z.object({subject_id:uuid,title:z.string().min(1).max(500),rationale:z.string().min(1).max(10000)}).strict(),q.body);return editorial.prepare(key,p.subject_id,p.title,p.rationale);},'prepare');
 route('post','/batches',q=>{const p=parse(z.object({manifest:z.unknown(),idempotency_key:z.string().min(1).max(200)}).strict(),q.body);return editorial.stage(key,p.manifest,p.idempotency_key);},'stage');
 route('get','/batches/:id',q=>editorial.recover(key,id(q.params.id)));
 route('post','/batches/:id/replace',q=>{const p=parse(z.object({manifest:z.unknown(),expected_version:z.number().int().positive()}).strict(),q.body);return editorial.replace(key,id(q.params.id),p.expected_version,p.manifest);},'replace');
 route('post','/batches/:id/preview',q=>editorial.preview(key,id(q.params.id)));
 route('post','/batches/:id/validate',q=>editorial.validate(key,id(q.params.id)),'validate');
 route('post','/batches/:id/publish',q=>{const p=parse(z.object({expected_version:z.number().int().positive()}).strict(),q.body);return editorial.publish(key,id(q.params.id),p.expected_version);},'publish');
 return router;
}
