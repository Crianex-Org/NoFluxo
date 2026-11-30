import {PoolClient} from 'pg';
import {verifyTarget} from './database';
export interface StudyRuntimeTarget {
 universityReviews?:boolean;
 /** Explicit, sealed maintainer preview; never accepts local_review in production. */
 maintainerPreviews?:boolean;
 /** Only the enrolled local database sets `study.environment='local'` (editorial triggers). */
 local?:boolean;
 /** Learners reach only `kind='university'` subjects: catalog, every per-subject route and comments.
  * Production always sets it (Project Agave is university-only since 2026-11-19); concurso content stays
  * archived and reachable only by local editorial tooling. */
 universityOnly?:boolean;
 verify(client:PoolClient,user?:string):Promise<void>;
 lockCatalog(client:PoolClient):Promise<void>;
 pruneTelemetry?(client:PoolClient):Promise<void>;
}
/** SQL predicate (with leading AND) that restricts subject alias `s` to university subjects when required. */
export function subjectKindGate(target:StudyRuntimeTarget,alias='s'):string{return target.universityOnly?` AND ${alias}.kind='university'`:'';}
export const LOCAL_STUDY_TARGET:StudyRuntimeTarget={
 local:true,
 verify:verifyTarget,
 async lockCatalog(c){await c.query('SELECT committed_seq FROM study.catalog_clock WHERE singleton FOR SHARE');},
};
