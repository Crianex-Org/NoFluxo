import {PoolClient} from 'pg';
import {verifyTarget} from './database';
export interface StudyRuntimeTarget {
 universityReviews?:boolean;
 /** Explicit, sealed maintainer preview; never accepts local_review in production. */
 maintainerPreviews?:boolean;
 /** Only the enrolled local database sets `study.environment='local'` (editorial triggers). */
 local?:boolean;
 verify(client:PoolClient,user?:string):Promise<void>;
 lockCatalog(client:PoolClient):Promise<void>;
 pruneTelemetry?(client:PoolClient):Promise<void>;
}
export const LOCAL_STUDY_TARGET:StudyRuntimeTarget={
 local:true,
 verify:verifyTarget,
 async lockCatalog(c){await c.query('SELECT committed_seq FROM study.catalog_clock WHERE singleton FOR SHARE');},
};
