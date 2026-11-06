import { Router, RequestHandler } from 'express';
import { createClient } from '@supabase/supabase-js';
import { EditorialError, requireCondition, uuid } from './contracts';
import { LearnerService } from './learner';

export function createLearnerAuthenticator(url:string,anonKey:string):RequestHandler {
 let parsed:URL;try{parsed=new URL(url);}catch{throw new EditorialError('LOCAL_AUTH_REQUIRED');}
 requireCondition(parsed.protocol==='http:'&&['127.0.0.1','localhost'].includes(parsed.hostname)&&parsed.port==='58421'
  && parsed.pathname==='/'&&!parsed.search&&!parsed.hash&&!parsed.username&&!parsed.password,'LOCAL_AUTH_REQUIRED');
 requireCondition(anonKey.length>30,'LOCAL_AUTH_KEY_REQUIRED');
 return authenticator(url,anonKey);
}
export function createProductionLearnerAuthenticator(url:string,anonKey:string):RequestHandler {
 requireCondition(url==='https://lijmhbstgdinsukovyfl.supabase.co','PRODUCTION_AUTH_PROJECT_REQUIRED');
 requireCondition(anonKey.length>30,'PRODUCTION_AUTH_KEY_REQUIRED');
 return authenticator(url,anonKey);
}
function authenticator(url:string,anonKey:string):RequestHandler {
 const client=createClient(url,anonKey,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},
  global:{fetch:(input,init)=>fetch(input,{...init,signal:AbortSignal.timeout(8000),redirect:'error'})}});
 return async(req,res,next)=>{
  const match=/^Bearer ([^\s]{1,8192})$/.exec(req.header('Authorization')??'');
  if(!match){res.status(401).json({error:'LOGIN_REQUIRED'});return;}
  try{const {data,error}=await client.auth.getUser(match[1]);
   if(error&&(error.name==='AuthRetryableFetchError'||error.status===0||error.status===429||(error.status??0)>=500)){res.status(503).json({error:'AUTH_UNAVAILABLE'});return;}
   if(error||!data.user||data.user.is_anonymous||!uuid.safeParse(data.user.id).success){res.status(401).json({error:'LOGIN_REQUIRED'});return;}
   res.locals.studyUserId=data.user.id;next();
  }catch{res.status(503).json({error:'AUTH_UNAVAILABLE'});}
 };
}
/** Authentication is mounted once by the app (`app.use('/studies',auth)`); the parameter exists only for stand-alone use. */
export function createLearnerRouter(service:LearnerService,authenticate?:RequestHandler,log?:(message:string)=>void):Router {
 const router=Router();if(authenticate)router.use(authenticate);
 const statuses:Record<string,number>={LOGIN_REQUIRED:401,INVALID_REQUEST:400,INVALID_ANSWER:400,NOT_FOUND:404,
  EVENT_CONFLICT:409,SLOT_ALREADY_ANSWERED:409,INSUFFICIENT_DIAGNOSTIC_QUESTIONS:409,NO_LEARNED_TOPICS:409,
  NO_DUE_REVIEWS:409,CONTENT_NOT_AVAILABLE:409,TOO_MANY_OPEN_SESSIONS:429,STALE_THEORY:409,FEEDBACK_REQUIRES_MISTAKE:409};
 function route(method:'get'|'post',path:string,action:(user:string,req:any)=>Promise<object>):void {
  router[method](path,async(req,res)=>{
   if(log){
    const started=performance.now();
    const received:number=res.locals.studyReceivedAt??started;
    res.once('finish',()=>{
     const duration=Math.round(performance.now()-received);
     if(duration>=750||res.statusCode>=500)log(JSON.stringify({event:'study_request',method,route:path,
      status:res.statusCode,duration_ms:duration,handler_ms:Math.round(performance.now()-started)}));
    });
   }
   try{res.set('Cache-Control','private, no-store');res.json(await action(res.locals.studyUserId,req));}
   catch(e){const code=e instanceof EditorialError?e.code:'STUDY_OPERATION_FAILED';res.status(statuses[code]??503).json({error:code});}
  });
 }
 route('get','/activity',u=>service.activity(u));
 route('get','/subjects',u=>service.subjects(u));
 route('get','/subjects/:id/tree',(u,r)=>service.tree(u,r.params.id));
 route('get','/subjects/:id/topic-statistics',(u,r)=>service.topicStatistics(u,r.params.id,r.query));
 route('get','/subjects/:id/topics/:topicRevisionId/download',(u,r)=>service.download(u,r.params.id,r.params.topicRevisionId,r.query.view,r.query.item));
 route('post','/sessions',(u,r)=>service.createSession(u,r.body));
 route('get','/sessions/:id',(u,r)=>service.session(u,r.params.id));
 route('post','/attempts',(u,r)=>service.submit(u,r.body));
 route('post','/attempts/:eventId/feedback',(u,r)=>service.feedback(u,r.params.eventId,r.body));
 route('get','/subjects/:id/progress',(u,r)=>service.progress(u,r.params.id));
 route('get','/review-counts',u=>service.reviewCounts(u));
 route('get','/subjects/:id/reviews',(u,r)=>service.reviews(u,r.params.id));
 route('get','/subjects/:id/history',(u,r)=>service.history(u,r.params.id,r.query.limit===undefined?100:Number(r.query.limit),r.query.before,r.query.view,r.query.slot));
 route('post','/theory-reads',(u,r)=>service.theoryRead(u,r.body));
 return router;
}
