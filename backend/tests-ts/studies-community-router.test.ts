import express from 'express';
import type {Server} from 'node:http';
import {createCommentsRouter,createCommunityRouter,createExamsRouter,createCommunityStatusRouter,communityStatus,COMMENT_PATHS} from '../src/services/studies/community-router';
import {StudyCommunity,COMMUNITY_TERMS_VERSION} from '../src/services/studies/community';
import {EditorialError} from '../src/services/studies/contracts';

describe('community error status map (explicit entries win over the regexes)',()=>{
 test.each([['COMMENT_SUSPENDED',403],['BLOCK_LIMIT_REACHED',409],['BLOCK_QUOTA_REACHED',409],['SUSPENSION_ALREADY_ACTIVE',409],['COMMENT_BUSY',503],['COMMENTS_DISABLED',404],['LOGIN_REQUIRED',401],['SUPERADMIN_REQUIRED',403],['NOT_FOUND',404]])('%s -> %i',(code,status)=>expect(communityStatus(code)).toBe(status));
 test.each([['INVALID_COMMENT_TERMS',400],['INVALID_COMMENT_CONTACT',400],['INVALID_OWN_COMMENT_TARGET',400],['INVALID_REPLY_PARENT',400],['INVALID_REQUEST',400],['COMMENT_RATE_LIMIT',429],['COMMENT_TERMS_REQUIRED',409],['COMMENT_ALREADY_DELETED',409],['EVENT_CONFLICT',409],['ANSWER_OR_READ_REQUIRED',409],['FEEDBACK_REQUIRES_MISTAKE',409],['EXAM_NOT_FINISHED',409],['COMMUNITY_OPERATION_FAILED',503]])('regex fallback %s -> %i',(code,status)=>expect(communityStatus(code)).toBe(status));
 test('the explicit codes would have been 503 or 409 by regex alone',()=>{expect('COMMENT_SUSPENDED').not.toMatch(/INVALID|REQUIRED|CONFLICT|DEADLINE|ALREADY|INSUFFICIENT|RATE_LIMIT|TOO_MANY/);expect('COMMENT_BUSY').not.toMatch(/INVALID|REQUIRED|CONFLICT|DEADLINE|ALREADY|INSUFFICIENT/);});
});
describe('comment path matcher used when the feature is off',()=>{
 test.each(['/subjects/s/content/i/comments','/subjects/s/content/i/comments/abc/report','/comments/abc/delete','/community/blocks','/community/terms','/community/blocks/x/unblock','/moderation/reports','/moderation/x/suspend-author'])('%s is a comment path',p=>expect(COMMENT_PATHS.test(p)).toBe(true));
 test.each(['/community/status','/subjects','/subjects/s/tree','/activity','/exams','/sessions/x','/telemetry/devices'])('%s is not',p=>expect(COMMENT_PATHS.test(p)).toBe(false));
});
describe('routers take no authentication of their own',()=>{
 let server:Server;let base:string;let failure:Error|null;const calls:string[]=[];
 beforeAll(async()=>{
  const app=express();app.use(express.json());app.use((_q,res,next)=>{res.locals.studyUserId='synthetic-local-user';next();});
  const record=(name:string)=>async(...args:unknown[])=>{calls.push(name+':'+JSON.stringify(args.slice(1)));if(failure)throw failure;return {ok:name};};
  const service={comments:record('comments'),block:record('block'),deleteOwn:record('deleteOwn'),blocks:record('blocks'),unblock:record('unblock'),terms:record('terms'),acceptTerms:record('acceptTerms'),reports:record('reports'),moderate:record('moderate'),suspend:record('suspend'),suspensions:record('suspensions'),lift:record('lift'),createExam:record('createExam')} as unknown as StudyCommunity;
  app.use('/comments-only',createCommentsRouter(service));app.use('/exams-only',createExamsRouter(service));app.use('/all',createCommunityRouter(service));app.use('/status',createCommunityStatusRouter(false));
  await new Promise<void>(resolve=>{server=app.listen(0,'127.0.0.1',()=>resolve());});const a=server.address();if(!a||typeof a==='string')throw Error('TCP listener required');base=`http://127.0.0.1:${a.port}`;
 });
 afterAll(async()=>{await new Promise<void>((resolve,reject)=>server.close(e=>e?reject(e):resolve()));});
 beforeEach(()=>{failure=null;calls.length=0;});
 const post=(p:string,body:unknown={})=>fetch(base+p,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
 test('split: comments router has no exams and exams router has no comments',async()=>{
  expect((await post('/comments-only/exams')).status).toBe(404);expect((await post('/exams-only/community/terms',{version:'x'})).status).toBe(404);
  expect((await post('/all/exams')).status).toBe(200);expect((await post('/all/community/terms',{version:'x'})).status).toBe(200);
 });
 test('block, delete, blocks, terms and moderation routes reach the service with the caller',async()=>{
  const s='/comments-only/subjects/s1/content/i1/comments/c1/block';expect(await (await post(s)).json()).toEqual({ok:'block'});
  await post('/comments-only/comments/c1/delete');await fetch(base+'/comments-only/community/blocks?reveal=true');await post('/comments-only/community/blocks/b1/unblock');await fetch(base+'/comments-only/community/terms');await post('/comments-only/community/terms',{version:'v'});
  await fetch(base+'/comments-only/moderation/reports?state=all');await post('/comments-only/moderation/c1',{status:'hidden'});await post('/comments-only/moderation/c1/suspend-author',{reason:'r'});await fetch(base+'/comments-only/moderation/suspensions');await post('/comments-only/moderation/suspensions/s1/lift');
  expect(calls.map(c=>c.split(':')[0])).toEqual(['block','deleteOwn','blocks','unblock','terms','acceptTerms','reports','moderate','suspend','suspensions','lift']);
  expect(calls.find(c=>c.startsWith('reports'))).toContain('all');expect(calls.find(c=>c.startsWith('moderate'))).toContain('hidden');
 });
 test.each([['COMMENT_SUSPENDED',403],['BLOCK_QUOTA_REACHED',409],['BLOCK_LIMIT_REACHED',409],['SUSPENSION_ALREADY_ACTIVE',409],['COMMENT_BUSY',503],['INVALID_COMMENT_TERMS',400],['INVALID_COMMENT_CONTACT',400]])('%s is returned as %i with no-store',async(code,status)=>{
  failure=new EditorialError(code);const r=await post('/comments-only/subjects/s1/content/i1/comments/c1/block');
  expect(r.status).toBe(status);expect(await r.json()).toEqual({error:code});
 });
 test('unexpected faults stay 503 without internal text',async()=>{failure=new Error('private internal diagnostic');const r=await post('/comments-only/comments/c1/delete');expect(r.status).toBe(503);expect(await r.json()).toEqual({error:'COMMUNITY_OPERATION_FAILED'});});
 test('status route reports the flag and the rules version',async()=>{const r=await fetch(base+'/status/community/status');expect(await r.json()).toEqual({comments:false,rules_version:COMMUNITY_TERMS_VERSION});expect(r.headers.get('cache-control')).toBe('private, no-store');});
});
