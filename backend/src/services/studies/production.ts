import {Pool} from 'pg';
import {requireCondition,uuid} from './contracts';
import {StudyRuntimeTarget} from './runtime-target';
export const PRODUCTION_PROJECT='lijmhbstgdinsukovyfl';
export const PRODUCTION_API_HOST='no-fluxo-api-estudos.crianex.com';
export const PRODUCTION_DATABASE_ROLE='study_learner';
export function productionPool(connectionString:string,ca:string):Pool {
 let u:URL;try{u=new URL(connectionString);}catch{throw new Error('PRODUCTION_DATABASE_URL_REQUIRED');}
 requireCondition(['postgres:','postgresql:'].includes(u.protocol)&&u.port==='5432'&&u.pathname==='/postgres'&&!u.search&&!u.hash&&!!u.password&&
 ((u.hostname===`db.${PRODUCTION_PROJECT}.supabase.co`&&decodeURIComponent(u.username)===PRODUCTION_DATABASE_ROLE)||
 (/^aws-\d+-[a-z0-9-]+\.pooler\.supabase\.com$/.test(u.hostname)&&decodeURIComponent(u.username)===`${PRODUCTION_DATABASE_ROLE}.${PRODUCTION_PROJECT}`)), 'SCOPED_PRODUCTION_DATABASE_REQUIRED');
 requireCondition(ca.includes('-----BEGIN CERTIFICATE-----'),'PRODUCTION_DATABASE_CA_REQUIRED');
 return new Pool({connectionString,max:4,ssl:{ca,rejectUnauthorized:true},connectionTimeoutMillis:10000,
 statement_timeout:30000,idle_in_transaction_session_timeout:30000,application_name:'nofluxo-studies-learner'});
}
/** Public 0027 functions the learner role may execute; `study._comment_moderator()` stays private (EXECUTE revoked from everyone). */
export const PRODUCTION_COMMENT_FUNCTIONS=['study.comment_report(uuid,uuid,uuid,text)','study.comment_delete_own(uuid)','study.comment_moderation_queue(text)','study.comment_moderate(uuid,text)','study.comment_suspend_author(uuid,text)','study.comment_active_suspensions()','study.comment_lift_suspension(uuid)','study.comment_moderation_housekeeping()'] as const;
/**
 * EXECUTE allowlist for verify(): schema-qualified names resolved with to_regprocedure, so an absent function (database still at 0026)
 * is simply skipped (a NULL inside `<> ALL` would disable the check) and the search_path of the session is irrelevant.
 */
export const PRODUCTION_EXECUTABLE_FUNCTIONS:string[]=['study.hash_json(jsonb)','study.learning_payload_hash(uuid)','study.resolve_adoptions(uuid,bigint)','study.learner_catalog_lock()','study.prune_learner_telemetry()','study.university_release_is_reviewed(uuid)','study.topic_usage_statistics(uuid,uuid,uuid[])',...PRODUCTION_COMMENT_FUNCTIONS];
export async function previewObjectsPresent(pool:Pool):Promise<boolean>{
 const r=await pool.query("SELECT to_regclass('study.maintainer_previews') IS NOT NULL AND to_regclass('study.maintainer_preview_access') IS NOT NULL AS present");
 return r.rows[0]?.present===true;
}
/** True when migration 0027 is present (tables and every public function); the comments feature degrades to off otherwise. */
export const COMMENT_OBJECTS_SQL=`SELECT to_regclass('study.comment_blocks') IS NOT NULL AND to_regclass('study.comment_block_actions') IS NOT NULL AND to_regclass('study.comment_suspensions') IS NOT NULL AND to_regclass('study.community_terms_acceptances') IS NOT NULL AND NOT EXISTS(SELECT 1 FROM unnest($1::text[]) f WHERE to_regprocedure(f) IS NULL) AS present`;
export async function commentObjectsPresent(pool:Pool):Promise<boolean>{try{return (await pool.query(COMMENT_OBJECTS_SQL,[PRODUCTION_COMMENT_FUNCTIONS as unknown as string[]])).rows[0]?.present===true;}catch{return false;}}
export const PRODUCTION_STUDY_TARGET:StudyRuntimeTarget={
 universityReviews:true,
 universityOnly:true,
 async verify(c,user){
 const r=(await c.query(`SELECT current_user AS role,r.project_ref,
 has_table_privilege(current_user,'study.editorial_publication_modes','INSERT') AS editorial_write,
 has_table_privilege(current_user,'study.catalog_clock','UPDATE') AS catalog_write,
 (SELECT rolsuper OR rolbypassrls OR rolcreaterole FROM pg_roles WHERE rolname=current_user) AS privileged,
 has_function_privilege(current_user,'study.record_local_validation(uuid)','EXECUTE') AS can_validate,
 EXISTS(SELECT 1 FROM pg_auth_members WHERE member=current_user::regrole) AS member_of_role,
 EXISTS(SELECT 1 FROM pg_class t JOIN pg_namespace n ON n.oid=t.relnamespace WHERE n.nspname='study' AND t.relkind IN('r','p') AND has_table_privilege(current_user,t.oid,'SELECT,INSERT,UPDATE,DELETE') AND (NOT t.relrowsecurity OR t.relowner=current_user::regrole)) AS unsafe_table,
 EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='study' AND has_function_privilege(current_user,p.oid,'EXECUTE') AND p.oid NOT IN(SELECT f FROM(SELECT to_regprocedure(x)::oid f FROM unnest($1::text[]) x) allowed WHERE f IS NOT NULL)) AS extra_function
 FROM study.production_runtime r WHERE r.singleton AND r.enabled`,[PRODUCTION_EXECUTABLE_FUNCTIONS])).rows[0];
 requireCondition(r?.role===PRODUCTION_DATABASE_ROLE&&r.project_ref===PRODUCTION_PROJECT&&!r.editorial_write&&!r.catalog_write&&!r.privileged&&!r.can_validate&&!r.member_of_role&&!r.unsafe_table&&!r.extra_function,'UNENROLLED_PRODUCTION_DATABASE');
 if(user!==undefined)requireCondition(uuid.safeParse(user).success,'LOGIN_REQUIRED');
 await c.query("SELECT set_config('app.study_user',$1,true)",[user??'']);
 },
 async lockCatalog(c){await c.query('SELECT study.learner_catalog_lock()');},
 async pruneTelemetry(c){await c.query('SELECT study.prune_learner_telemetry()');},
};
