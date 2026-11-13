import express from 'express';
import type {Server} from 'node:http';
import {createCommunityRouter} from '../src/services/studies/community-router';
import {StudyCommunity} from '../src/services/studies/community';
import {EditorialError} from '../src/services/studies/contracts';

describe('exam feedback HTTP preconditions',()=>{
 let server:Server;let base:string;let failure:Error;
 beforeAll(async()=>{
  const app=express();app.use(express.json());
  const service={feedbackExam:async()=>{throw failure;}} as unknown as StudyCommunity;
  app.use('/studies',createCommunityRouter(service,(_req,res,next)=>{res.locals.studyUserId='synthetic-local-user';next();}));
  await new Promise<void>(resolve=>{server=app.listen(0,'127.0.0.1',()=>resolve());});
  const address=server.address();if(!address||typeof address==='string')throw Error('TCP listener required');base=`http://127.0.0.1:${address.port}`;
 });
 afterAll(async()=>{await new Promise<void>((resolve,reject)=>server.close(e=>e?reject(e):resolve()));});
 test.each(['FEEDBACK_REQUIRES_MISTAKE','EXAM_NOT_FINISHED'])('%s is an explicit409 precondition, not a retriable server failure',async code=>{
  failure=new EditorialError(code);
  const response=await fetch(base+'/studies/exams/synthetic/answers/synthetic/feedback',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({classification:'memory'})});
  expect(response.status).toBe(409);expect(await response.json()).toEqual({error:code});
  expect(response.headers.get('cache-control')).toBe('private, no-store');
 });
 test('unexpected faults remain503 without disclosing internal error text',async()=>{
  failure=new Error('private internal diagnostic');
  const response=await fetch(base+'/studies/exams/synthetic/answers/synthetic/feedback',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({classification:'memory'})});
  expect(response.status).toBe(503);expect(await response.json()).toEqual({error:'COMMUNITY_OPERATION_FAILED'});
 });
});
