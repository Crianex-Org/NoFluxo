import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import dotenv from 'dotenv';
import { localPool, transaction } from '../src/services/studies/database';
import { EditorialService } from '../src/services/studies/editorial';
import { AgentReviewValidator } from '../src/services/studies/agent-review';
import { sha } from '../src/services/studies/contracts';
import { ValidationPacket, Validator } from '../src/services/studies/validator';
const root=path.resolve(__dirname,'../..');
// O conteúdo de estudos (supabase/study-content) fica fora do repositório público; sem ele a suíte é pulada.
const integration=process.env.STUDY_INTEGRATION==='1'&&fs.existsSync(root+'/supabase/study-content/cgu-infra-20261013')&&fs.existsSync(root+'/supabase/study-content/cgu-infra-development-20261013')?describe:describe.skip;
integration('local development provenance guards on PostgreSQL',()=>{
 let pool:ReturnType<typeof localPool>,service:EditorialService,validator:AgentReviewValidator,original:any,token:string;
 const read=(p:string)=>JSON.parse(fs.readFileSync(p,'utf8'));
 const source=root+'/supabase/study-content/cgu-infra-20261013';
 const output=root+'/supabase/study-content/cgu-infra-development-20261013';
 const packet=()=>({subject_id:original.subject.id,validation_revision_ids:[],grounding:true,carried_validation:[]} as unknown as ValidationPacket);
 beforeAll(()=>{
  const env=dotenv.parse(fs.readFileSync(root+'/.env.local'));pool=localPool(env.STUDY_DATABASE_URL);token=env.STUDY_EDITORIAL_KEY;original=read(source+'/context.json');
  validator=new AgentReviewValidator(source,output+'/review-approval.json');service=new EditorialService(pool,'g'.repeat(48),validator,false,true);
 });
 afterAll(async()=>pool.end());
 test('ordinary CGU key lacks development-load capability; no artifact dispatch',async()=>{
  jest.spyOn(service,'preview').mockResolvedValue(packet());const dispatch=jest.spyOn(validator,'validate');
  await expect(service.validate(token,randomUUID())).rejects.toThrow('FORBIDDEN');expect(dispatch).not.toHaveBeenCalled();jest.restoreAllMocks();
 });
 test('even a specially scoped key cannot replay reviews into an ordinary subject',async()=>{
  const extra='study_guard_'+randomUUID()+randomUUID();const key=(await pool.query("INSERT INTO study.editorial_keys(secret_hash,label,subject_ids,capabilities,expires_at) VALUES($1,'development-guard-test',ARRAY[$2::uuid],ARRAY['validate','load_development'],now()+interval '1 hour') RETURNING id",[sha(extra),original.subject.id])).rows[0].id;
  try{jest.spyOn(service,'preview').mockResolvedValue(packet());await expect(service.validate(extra,randomUUID())).rejects.toThrow('DEVELOPMENT_SUBJECT_REQUIRED');}
  finally{jest.restoreAllMocks();await pool.query('UPDATE study.editorial_keys SET revoked_at=now() WHERE id=$1',[key]);}
 });
 test('database rejects local_review receipts on original non-development batches',async()=>{
  // Build the batch inside this transaction: a clean CI database has no historical staged batches.
  await expect(transaction(pool,async c=>{
   const key=(await c.query('SELECT id FROM study.editorial_keys WHERE secret_hash=$1',[sha(token)])).rows[0].id;
   const batch=(await c.query("INSERT INTO study.editorial_batches(key_id,subject_id,idempotency_key,manifest,manifest_hash) VALUES($1,$2,$3,'{}',$4) RETURNING id",[key,original.subject.id,randomUUID(),'0'.repeat(64)])).rows[0].id;
   return c.query("INSERT INTO study.editorial_receipts(batch_id,batch_version,packet_hash,provider,model,policy_version,mode,decision,results,expires_at) VALUES($1,1,$2,'offline-agent-artifact','gpt-6.1-sol','study-editorial-v1','local_review','pass','{}',now()+interval '1 hour')",[batch,'0'.repeat(64)]);
  })).rejects.toThrow('DEVELOPMENT_REVIEW_ONLY');
 });
 test('semantic validation rejects carried local_review data before provider reservation or dispatch',async()=>{
  const semantic:Validator={provider:'test-no-dispatch',model:'semantic-test',mode:'semantic',reserveMicrousd:jest.fn(()=>0),validate:jest.fn(async()=>({result:{},costMicrousd:0}))};
  const s=new EditorialService(pool,'z'.repeat(48),semantic);jest.spyOn(s,'preview').mockResolvedValue({...packet(),carried_validation:[{validation_mode:'local_review'}]});
  await expect(s.validate(token,randomUUID())).rejects.toThrow('UNVALIDATED_CARRIED_CONTENT');expect(semantic.reserveMicrousd).not.toHaveBeenCalled();expect(semantic.validate).not.toHaveBeenCalled();
 });
});
