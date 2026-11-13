// Dedicated enrolled-local learner entry. Never initializes the hosted Supabase wrapper.
import dotenv from 'dotenv';
import path from 'node:path';
import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import { rateLimit } from 'express-rate-limit';
import { localPool } from './services/studies/database';
import { requireCondition } from './services/studies/contracts';
import { LearnerService } from './services/studies/learner';
import { createLearnerAuthenticator, createLearnerRouter } from './services/studies/learner-router';
import { StudyCommunity } from './services/studies/community';
import { createCommunityRouter, createCommunityStatusRouter } from './services/studies/community-router';
import { createModerationAlert, startModerationHousekeeping } from './services/studies/moderation-alert';
import { StudyTelemetry } from './services/studies/telemetry';
import { createTelemetryRouter } from './services/studies/telemetry-router';
import { buildCorsOptions } from './config/cors';
import { createStudyAdminRouter } from './services/studies/admin-router';
import { localAdminEditorial } from './services/studies/admin-config';
/** Only the two local API ports are valid: 58430 (primary checkout) and 58433 (study worktree). */
export function learnerPort(env:Record<string,string|undefined>):number {
 const raw=env.STUDY_LEARNER_PORT??'58430';const port=/^[0-9]{1,5}$/.test(raw)?Number(raw):NaN;
 requireCondition(port===58430||port===58433,'LOCAL_LEARNER_PORT_REQUIRED');return port;
}
export async function runStudyHttp():Promise<void> {
 dotenv.config({path:process.env.STUDY_LEARNER_ENV_FILE??path.resolve(__dirname,'../../.env.study-learner'),quiet:true});
 const pool=localPool(process.env.STUDY_DATABASE_URL??'');
 const learner=new LearnerService(pool,process.env.STUDY_ALLOW_DEVELOPMENT_CONTENT==='true');
 const authenticate=createLearnerAuthenticator(process.env.STUDY_SUPABASE_URL??'',process.env.STUDY_SUPABASE_ANON_KEY??'');
 const app=express();app.disable('x-powered-by');app.use(helmet());app.use(cors(buildCorsOptions()));
 app.use(rateLimit({windowMs:60000,limit:120,standardHeaders:'draft-8',legacyHeaders:false}));
 if(process.env.STUDY_ADMIN_ENABLED==='true'){const admin=localAdminEditorial(pool);
  app.use('/studies/admin',createStudyAdminRouter(pool,admin.service,admin.key,authenticate));}
 app.use(express.json({limit:'128kb'}));
 const telemetry=new StudyTelemetry(pool);
 const alert=createModerationAlert(process.env);alert.warnIfDisabled();
 const community=new StudyCommunity(pool,process.env.STUDY_ALLOW_DEVELOPMENT_CONTENT==='true',false,undefined,alert);
 // One authentication (and one rate-limit count) per request; routers below carry no auth of their own.
 app.use('/studies',authenticate);
 app.use('/studies/telemetry',createTelemetryRouter(telemetry));
 app.use('/studies',createCommunityStatusRouter(true));
 app.use('/studies',createCommunityRouter(community));
 app.use('/studies',createLearnerRouter(learner));
 app.use((error:unknown,_req:express.Request,res:express.Response,_next:express.NextFunction)=>{res.status(error instanceof SyntaxError?400:413).json({error:'INVALID_REQUEST'});});
 const port=learnerPort(process.env);
 const c=await pool.connect();try{const {verifyTarget}=await import('./services/studies/database');await verifyTarget(c);}finally{c.release();}
 await telemetry.prune();
 const hasHousekeeping=(await pool.query("SELECT to_regprocedure('study.comment_moderation_housekeeping()') IS NOT NULL AS present")).rows[0].present===true;
 const housekeeping=hasHousekeeping?startModerationHousekeeping(community,alert):null;
 const retention=setInterval(()=>{void telemetry.prune().catch(()=>process.stderr.write('Study telemetry retention deferred.\n'));},86400000);retention.unref();
 const server=app.listen(port,'127.0.0.1',()=>process.stdout.write(`Study learner local API ready on 127.0.0.1:${port}.\n`));
 const close=()=>{clearInterval(retention);housekeeping?.stop();server.close(()=>{void pool.end();});};process.once('SIGINT',close);process.once('SIGTERM',close);
}
if(require.main===module)void runStudyHttp().catch(()=>{process.stderr.write('Study learner local startup failed; verify private local configuration.\n');process.exitCode=1;});
