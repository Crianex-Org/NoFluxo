import { Router } from 'express';
import { EditorialError } from './contracts';
import { StudyTelemetry } from './telemetry';
/** Mount only after the learner's JWT middleware sets studyUserId. */
export function createTelemetryRouter(service:StudyTelemetry):Router {
 const router=Router();
 router.post('/batches',async(req,res)=>{
  if(typeof res.locals.studyUserId!=='string') {res.status(401).json({error:'UNAUTHORIZED'});return;}
  try {res.set('Cache-Control','private, no-store');res.json(await service.accept(res.locals.studyUserId,req.body));}
  catch(e) {
   const code=e instanceof EditorialError?e.code:'TELEMETRY_UNAVAILABLE';
   res.status(code.includes('CONFLICT')||code.includes('GAP')||code.includes('LIMIT')||code.includes('RETIRED')?409:code.startsWith('INVALID')||code==='DUPLICATE_METRIC'?400:503).json({error:code});
  }
 });
 router.get('/devices',async(_req,res)=>{try{res.set('Cache-Control','private, no-store').json(await service.devices(res.locals.studyUserId));}catch{res.status(503).json({error:'TELEMETRY_UNAVAILABLE'});}});
 router.post('/devices/:id/retire',async(req,res)=>{try{res.json(await service.retire(res.locals.studyUserId,req.params.id));}catch(e){const code=e instanceof EditorialError?e.code:'TELEMETRY_UNAVAILABLE';res.status(code==='NOT_FOUND'?404:code==='INVALID_REQUEST'?400:503).json({error:code});}});
 return router;
}
