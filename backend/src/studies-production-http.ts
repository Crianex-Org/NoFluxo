import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import {rateLimit} from 'express-rate-limit';
import {Pool} from 'pg';
import {requireCondition} from './services/studies/contracts';
import {LearnerService} from './services/studies/learner';
import {createLearnerRouter,createProductionLearnerAuthenticator} from './services/studies/learner-router';
import {StudyTelemetry} from './services/studies/telemetry';
import {createTelemetryRouter} from './services/studies/telemetry-router';
import {productionPool,PRODUCTION_PROJECT,PRODUCTION_STUDY_TARGET,commentObjectsPresent,previewObjectsPresent} from './services/studies/production';
import {StudyCommunity} from './services/studies/community';
import {createCommentsRouter,createCommunityStatusRouter,COMMENT_PATHS} from './services/studies/community-router';
import {createModerationAlert,parseChatIds,startModerationHousekeeping,TelegramModerationAlert} from './services/studies/moderation-alert';
export type CommentsMode={enabled:boolean;alerts:boolean;degraded?:string};
/** Comments need the flag, a working alert channel (no comment without an alert, D5) and the 0027 objects; otherwise the API degrades to off instead of failing study/telemetry. */
export function resolveCommentsMode(env:NodeJS.ProcessEnv,objectsPresent:boolean):CommentsMode{
 const alerts=!!(env.TELEGRAM_BOT_TOKEN?.trim()&&parseChatIds(env.TELEGRAM_CHAT_IDS).valid.length>0);
 if(env.STUDY_COMMENTS_ENABLED!=='true')return {enabled:false,alerts};
 if(!alerts)return {enabled:false,alerts,degraded:'telegram_not_configured'};
 if(!objectsPresent)return {enabled:false,alerts,degraded:'comment_objects_missing'};
 return {enabled:true,alerts};
}
export type ProductionDeps={baseAuth?:express.RequestHandler;commentObjects?:boolean;previewObjects?:boolean;alert?:TelegramModerationAlert;log?:(message:string)=>void};
export function createProductionStudyApp(pool:Pool,env:NodeJS.ProcessEnv=process.env,deps:ProductionDeps={}){
 requireCondition(env.NODE_ENV==='production'&&env.STUDY_ALLOW_DEVELOPMENT_CONTENT!=='true'&&env.STUDY_ADMIN_ENABLED!=='true','PRODUCTION_LEARNER_CONFIGURATION_REQUIRED');
 const target={...PRODUCTION_STUDY_TARGET,maintainerPreviews:deps.previewObjects===true};
 const baseAuth=deps.baseAuth??createProductionLearnerAuthenticator(env.STUDY_SUPABASE_URL??'',env.STUDY_SUPABASE_ANON_KEY??'');
 const log=deps.log??(m=>void process.stderr.write(m+'\n'));const comments=resolveCommentsMode(env,deps.commentObjects??false);
 if(comments.degraded)log(`COMMENTS DISABLED (degraded): STUDY_COMMENTS_ENABLED=true but ${comments.degraded}. Study and telemetry keep serving.`);
 const alert=deps.alert??createModerationAlert(env);alert.warnInvalidChatIds();const community=new StudyCommunity(pool,false,false,target,alert);
 const app=express();app.disable('x-powered-by');app.use(helmet());
 app.use(cors({origin:['https://no-fluxo.crianex.com'],methods:['GET','POST','OPTIONS'],allowedHeaders:['Authorization','Content-Type']}));
 const outerLimit=rateLimit({windowMs:60000,limit:600,standardHeaders:'draft-8',legacyHeaders:false});
 app.use((req,res,next)=>req.path==='/health'?next():outerLimit(req,res,next));
 const userLimit=rateLimit({windowMs:60000,limit:120,standardHeaders:'draft-8',legacyHeaders:false,keyGenerator:(_req,res)=>String(res.locals.studyUserId)});
 const auth:express.RequestHandler=(req,res,next)=>baseAuth(req,res,error=>error?next(error):userLimit(req,res,next));
 const telemetry=new StudyTelemetry(pool,PRODUCTION_STUDY_TARGET);
 app.get('/health',async(_req,res)=>{let c;try{c=await pool.connect();await c.query('BEGIN READ ONLY');await PRODUCTION_STUDY_TARGET.verify(c);await c.query('ROLLBACK');
 res.set('Cache-Control','no-store').json({status:'ok',service:'nofluxo-studies',project:PRODUCTION_PROJECT,commit:env.GIT_COMMIT??'unknown',features:['study','telemetry',...(comments.enabled?['comments']:[]),...(target.maintainerPreviews?['maintainer_preview']:[])],moderation_alerts:comments.alerts,...(comments.degraded?{comments_degraded:comments.degraded}:{})});
 }catch{if(c)await c.query('ROLLBACK').catch(()=>{});res.status(503).json({status:'unavailable'});}finally{c?.release();}});
 // Authentication and per-user rate limiting run once for everything under /studies; routers carry no auth of their own.
 app.use('/studies',(_req,res,next)=>{res.locals.studyReceivedAt=performance.now();next();});
 app.use(express.json({limit:'128kb'}));app.use('/studies',auth);
 app.use('/studies/telemetry',createTelemetryRouter(telemetry));
 app.use('/studies',createCommunityStatusRouter(comments.enabled));
 if(comments.enabled)app.use('/studies',createCommentsRouter(community));
 else app.use('/studies',(req,res,next)=>COMMENT_PATHS.test(req.path)?void res.status(404).json({error:'COMMENTS_DISABLED'}):next());
 app.use('/studies',createLearnerRouter(new LearnerService(pool,false,false,target),undefined,log));
 // Simulados (exams), editorial and admin endpoints remain unmounted in production.
 app.use((_req,res)=>res.status(404).json({error:'NOT_FOUND'}));
 app.use((error:unknown,_req:express.Request,res:express.Response,_next:express.NextFunction)=>res.status(error instanceof SyntaxError?400:413).json({error:'INVALID_REQUEST'}));
 return {app,telemetry,comments,community,alert};
}
export async function runProductionStudyHttp(){
 const ca=fs.readFileSync(process.env.STUDY_DATABASE_CA_FILE??path.resolve(__dirname,'../certs/supabase-prod-ca-2021.crt'),'utf8');
 const pool=productionPool(process.env.STUDY_DATABASE_URL??'',ca);
 try{const c=await pool.connect();try{await c.query('BEGIN');await PRODUCTION_STUDY_TARGET.verify(c);await c.query('COMMIT');}catch(e){await c.query('ROLLBACK').catch(()=>{});throw e;}finally{c.release();}}catch(e){await pool.end();throw e;}
 // Objects are probed once at boot; applying 0027 and flipping STUDY_COMMENTS_ENABLED happen in that order, then the pod restarts.
 const {app,telemetry,comments,community,alert}=createProductionStudyApp(pool,process.env,{previewObjects:await previewObjectsPresent(pool),commentObjects:process.env.STUDY_COMMENTS_ENABLED==='true'?await commentObjectsPresent(pool):false});
 alert.warnIfDisabled();
 await telemetry.prune();const timer=setInterval(()=>void telemetry.prune().catch(()=>process.stderr.write('Study telemetry retention deferred.\n')),86400000);timer.unref();
 const housekeeping=comments.enabled?startModerationHousekeeping(community,alert):null;
 const server=app.listen(3326,'0.0.0.0',()=>process.stdout.write('Production studies API listening on port3326.\n'));
 const close=()=>{clearInterval(timer);housekeeping?.stop();server.close(()=>void pool.end());};process.once('SIGINT',close);process.once('SIGTERM',close);
}
if(require.main===module)void runProductionStudyHttp().catch(()=>{process.stderr.write('Production studies API startup failed; verify scoped configuration.\n');process.exitCode=1;});
