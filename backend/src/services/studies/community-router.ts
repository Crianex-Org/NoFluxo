import {Router,RequestHandler} from 'express';import {StudyCommunity,COMMUNITY_TERMS_VERSION} from './community';import {EditorialError} from './contracts';
/** Explicit statuses win over the regexes below, which would answer 503 for several of these codes. */
export const COMMUNITY_ERROR_STATUS:Record<string,number>={LOGIN_REQUIRED:401,COMMENT_SUSPENDED:403,SUPERADMIN_REQUIRED:403,COMMENTS_DISABLED:404,NOT_FOUND:404,BLOCK_LIMIT_REACHED:409,BLOCK_QUOTA_REACHED:409,SUSPENSION_ALREADY_ACTIVE:409,COMMENT_BUSY:503};
export function communityStatus(code:string):number{return COMMUNITY_ERROR_STATUS[code]??(/INVALID/.test(code)?400:/RATE_LIMIT|TOO_MANY/.test(code)?429:['FEEDBACK_REQUIRES_MISTAKE','EXAM_NOT_FINISHED'].includes(code)||/REQUIRED|CONFLICT|DEADLINE|ALREADY|INSUFFICIENT/.test(code)?409:503);}
/** Authentication is mounted once by the app (`app.use('/studies',auth)`); a router takes `authenticate` only for stand-alone use in tests. */
function routes(authenticate:RequestHandler|undefined,define:(route:(method:'get'|'post',path:string,action:(user:string,q:any)=>Promise<any>)=>void)=>void){const r=Router();if(authenticate)r.use(authenticate);
 define((method,path,action)=>{r[method](path,async(q,res)=>{try{res.set('Cache-Control','private, no-store').json(await action(res.locals.studyUserId,q));}catch(e){const code=e instanceof EditorialError?e.code:'COMMUNITY_OPERATION_FAILED';res.status(communityStatus(code)).json({error:code});}});});return r;}
/** Comments, blocking, rules acceptance and moderation: the part production mounts behind STUDY_COMMENTS_ENABLED. */
export function createCommentsRouter(service:StudyCommunity,authenticate?:RequestHandler){return routes(authenticate,route=>{
 const path='/subjects/:subject/content/:item/comments';
 route('get',path,(u,q)=>service.comments(u,q.params.subject,q.params.item,q.query.before as any,q.query.reveal==='true'));route('post',path,(u,q)=>service.comment(u,q.params.subject,q.params.item,q.body));
 route('post',path+'/:id/like',(u,q)=>service.react(u,q.params.subject,q.params.item,q.params.id,q.body));route('post',path+'/:id/report',(u,q)=>service.react(u,q.params.subject,q.params.item,q.params.id,q.body,true));route('post',path+'/:id/block',(u,q)=>service.block(u,q.params.subject,q.params.item,q.params.id));
 route('post','/comments/:id/delete',(u,q)=>service.deleteOwn(u,q.params.id));
 route('get','/community/blocks',(u,q)=>service.blocks(u,q.query.reveal==='true'));route('post','/community/blocks/:id/unblock',(u,q)=>service.unblock(u,q.params.id));
 route('get','/community/terms',u=>service.terms(u));route('post','/community/terms',(u,q)=>service.acceptTerms(u,q.body));
 route('get','/moderation/reports',(u,q)=>service.reports(u,q.query.state===undefined?'pending':q.query.state as any));route('get','/moderation/suspensions',u=>service.suspensions(u));route('post','/moderation/suspensions/:id/lift',(u,q)=>service.lift(u,q.params.id));
 route('post','/moderation/:id/suspend-author',(u,q)=>service.suspend(u,q.params.id,q.body));route('post','/moderation/:id',(u,q)=>service.moderate(u,q.params.id,q.body?.status));
 });}
/** Objective exams (local only; production keeps them unmounted). */
export function createExamsRouter(service:StudyCommunity,authenticate?:RequestHandler){return routes(authenticate,route=>{
 route('get','/subjects/:subject/exam-blueprint',(u,q)=>service.examCoverage(u,q.params.subject));route('post','/exams',(u,q)=>service.createExam(u,q.body));route('get','/exams/:id',(u,q)=>service.exam(u,q.params.id));route('post','/exams/:id/answers',(u,q)=>service.answerExam(u,q.params.id,q.body));route('post','/exams/:id/answers/:event/feedback',(u,q)=>service.feedbackExam(u,q.params.id,q.params.event,q.body));route('post','/exams/:id/finish',(u,q)=>service.finishExam(u,q.params.id));
 });}
/** Everything the local runtime serves. */
export function createCommunityRouter(service:StudyCommunity,authenticate?:RequestHandler){const r=Router();if(authenticate)r.use(authenticate);r.use(createCommentsRouter(service));r.use(createExamsRouter(service));return r;}
/** Always-mounted flag read by the app to hide the comments UI: `{comments, rules_version}`. */
export function createCommunityStatusRouter(comments:boolean){const r=Router();r.get('/community/status',(_q,res)=>{res.set('Cache-Control','private, no-store').json({comments,rules_version:COMMUNITY_TERMS_VERSION});});return r;}
/** Paths owned by createCommentsRouter, answered 404 COMMENTS_DISABLED when the feature is off. */
export const COMMENT_PATHS=/^\/(subjects\/[^/]+\/content\/[^/]+\/comments(\/|$)|comments\/|community\/(?!status$)|moderation\/)/;
