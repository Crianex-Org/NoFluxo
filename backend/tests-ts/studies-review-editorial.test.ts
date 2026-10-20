import fs from 'node:fs';
import path from 'node:path';
import { randomBytes, randomUUID } from 'node:crypto';
import dotenv from 'dotenv';
import { localPool, transaction, verifyTarget } from '../src/services/studies/database';
import { sha } from '../src/services/studies/contracts';
import { EditorialService } from '../src/services/studies/editorial';
import { LocalTestValidator, Validator } from '../src/services/studies/validator';

const integration=process.env.STUDY_INTEGRATION==='1'?describe:describe.skip;
integration('adversarial editorial and historical-storage regressions',()=>{
 let pool:ReturnType<typeof localPool>;
 beforeAll(()=>{const env=dotenv.parse(fs.readFileSync(path.resolve(__dirname,'../../.env.local')));pool=localPool(env.STUDY_DATABASE_URL);});
 afterAll(async()=>pool.end());
 test('unknown delivery blocks repeated validator dispatch until explicit reconciliation',async()=>{
  const subject=randomUUID(),rel=randomUUID(),node=randomUUID(),token='review_test_'+randomBytes(32).toString('base64url');
  await transaction(pool,async c=>{
   const topic=(await c.query("SELECT id FROM study.topic_revisions WHERE status='published' ORDER BY id LIMIT 1")).rows[0].id;
   await c.query("INSERT INTO study.subjects(id,slug,title,kind,context) VALUES($1,$2,'Review unknown-delivery fixture','concurso','{\"test_fixture\":true}')",[subject,'review-editorial-'+subject]);
   await c.query("INSERT INTO study.curriculum_releases(id,subject_id,revision_no,title) VALUES($1,$2,1,'Synthetic baseline')",[rel,subject]);
   await c.query("INSERT INTO study.curriculum_nodes(release_id,id,title,topic_revision_id) VALUES($1,$2,'Synthetic topic',$3)",[rel,node,topic]);
   await c.query('SELECT study.publish_curriculum_release($1)',[rel]);
   await c.query('INSERT INTO study.subject_heads(subject_id,release_id) VALUES($1,$2)',[subject,rel]);
   await c.query("INSERT INTO study.editorial_keys(secret_hash,label,subject_ids,capabilities,expires_at) VALUES($1,'adversarial-editorial-test',ARRAY[$2::uuid],ARRAY['read','stage','validate','publish'],now()+interval '1 hour')",[sha(token),subject]);
  });
  let dispatched=0;
  const validator:Validator={provider:'local-test',model:'structural-fixture-v1',mode:'local_test',reserveMicrousd:()=>0,
   validate:async()=>{dispatched++;throw new Error('Synthetic unknown transport outcome');}};
  const service=new EditorialService(pool,'adversarial-cursor-secret-'.repeat(2),validator,true);
  try{
   const manifest=await service.prepare(token,subject,'Synthetic next release','Unknown-delivery regression');
   const b=await service.stage(token,manifest,'review-unknown-'+randomUUID()) as any;
   await expect(service.validate(token,b.id)).rejects.toThrow('VALIDATOR_UNAVAILABLE_RESERVATION_HELD');
   expect((await service.recover(token,b.id) as any).validation_jobs[0].status).toBe('unknown');
   await expect(service.validate(token,b.id)).rejects.toThrow('VALIDATION_OUTCOME_UNKNOWN');
   expect(dispatched).toBe(1);
   // A deliberate, audited operator reconciliation is the only path that enables a new job.
   await pool.query("UPDATE study.validation_jobs SET status='settled',actual_microusd=0,reconciliation_notes='Synthetic stopped worker; no provider request',finished_at=now() WHERE batch_id=$1 AND status='unknown'",[b.id]);
   const ready=new EditorialService(pool,'adversarial-cursor-secret-'.repeat(2),new LocalTestValidator(),true);
   expect((await ready.validate(token,b.id) as any).decision).toBe('pass');
  }finally{await pool.query('UPDATE study.editorial_keys SET revoked_at=now() WHERE secret_hash=$1',[sha(token)]);}
 });
 test('signed taxonomy pagination discovers501siblings, pins release and rejects wrong key, parent and tampering',async()=>{
  const c=await pool.connect(),release=randomUUID(),parent=randomUUID(),otherParent=randomUUID(),token='review_taxonomy_'+randomBytes(32).toString('base64url'),otherToken='review_taxonomy_other_'+randomBytes(32).toString('base64url');
  try{
   await c.query('BEGIN');await verifyTarget(c);await c.query("SET LOCAL study.environment='local'");
   const subject=(await c.query('SELECT subject_id FROM study.subject_heads ORDER BY subject_id LIMIT 1')).rows[0].subject_id;
   await c.query("INSERT INTO study.editorial_keys(secret_hash,label,subject_ids,capabilities,expires_at) VALUES($1,'adversarial-editorial-taxonomy-test',ARRAY[$2::uuid],ARRAY['read'],now()+interval '1 hour')",[sha(token),subject]);
   await c.query("INSERT INTO study.editorial_keys(secret_hash,label,subject_ids,capabilities,expires_at) VALUES($1,'adversarial-editorial-taxonomy-other',ARRAY[$2::uuid],ARRAY['read'],now()+interval '1 hour')",[sha(otherToken),subject]);
   await c.query("INSERT INTO study.taxonomy_releases(id,revision_no,title) SELECT $1,coalesce(max(revision_no),0)+1,'Synthetic wide taxonomy' FROM study.taxonomy_releases",[release]);
   await c.query("INSERT INTO study.taxonomy_nodes(release_id,id,parent_id,slug,title,position) VALUES($1,$2,NULL,'review-root','Synthetic root',0)",[release,parent]);
   await c.query("INSERT INTO study.taxonomy_nodes(release_id,id,parent_id,slug,title,position) VALUES($1,$2,NULL,'review-other-root','Synthetic other root',1)",[release,otherParent]);
   await c.query("INSERT INTO study.taxonomy_nodes(release_id,id,parent_id,slug,title,position) SELECT $1,gen_random_uuid(),$2,'review-child-'||i,'Synthetic child '||i,i/2 FROM generate_series(1,501) i",[release,parent]);
   await c.query('SELECT study.publish_taxonomy_release($1)',[release]);
   // Run real service SQL on this fixture connection, with service transactions nested as savepoints.
   // The outer rollback preserves the global default taxonomy, catalog clock and original rows.
   const nested={query:async(sql:string,params?:any[])=>{
    if(sql.startsWith('BEGIN'))return c.query('SAVEPOINT review_taxonomy_read');
    if(sql==='COMMIT')return c.query('RELEASE SAVEPOINT review_taxonomy_read');
    if(sql==='ROLLBACK')return c.query('ROLLBACK TO SAVEPOINT review_taxonomy_read');
    return c.query(sql,params);
   },release:()=>{}};
   const fixturePool={connect:async()=>nested} as any;
   const service=new EditorialService(fixturePool,'adversarial-cursor-secret-'.repeat(2),new LocalTestValidator(),true);
   const first=await service.taxonomy(token,undefined,parent) as any;
   expect(first.release.id).toBe(release);expect(first.nodes).toHaveLength(500);expect(first.next_cursor).toEqual(expect.any(String));
   const newer=randomUUID();
   await c.query("INSERT INTO study.taxonomy_releases(id,revision_no,title) SELECT $1,max(revision_no)+1,'Synthetic next taxonomy' FROM study.taxonomy_releases",[newer]);
   await c.query("INSERT INTO study.taxonomy_nodes(release_id,id,parent_id,slug,title,position) VALUES($1,$2,NULL,'next-root','Synthetic next root',0)",[newer,parent]);
   await c.query('SELECT study.publish_taxonomy_release($1)',[newer]);
   const last=await service.taxonomy(token,undefined,parent,first.next_cursor,1) as any;
   expect(last.release.id).toBe(release);expect(last.nodes).toHaveLength(1);expect(last.next_cursor).toBeNull();
   const observed=[...first.nodes,...last.nodes].map((n:any)=>n.id);
   const expected=(await c.query('SELECT id FROM study.taxonomy_nodes WHERE release_id=$1 AND parent_id=$2 ORDER BY position,id',[release,parent])).rows.map(n=>n.id);
   expect(observed).toEqual(expected);expect(new Set(observed).size).toBe(501);
   expect((await service.taxonomy(token,release,parent,first.next_cursor,1) as any).nodes).toEqual(last.nodes);
   await expect(service.taxonomy(otherToken,undefined,parent,first.next_cursor)).rejects.toThrow('CURSOR_SCOPE_MISMATCH');
   await expect(service.taxonomy(token,undefined,otherParent,first.next_cursor)).rejects.toThrow('CURSOR_SCOPE_MISMATCH');
   await expect(service.taxonomy(token,newer,parent,first.next_cursor)).rejects.toThrow('CURSOR_SCOPE_MISMATCH');
   await expect(service.taxonomy(token,undefined,parent,'A'+first.next_cursor.slice(1))).rejects.toThrow('INVALID_CURSOR');
   const realNow=Date.now(),clock=jest.spyOn(Date,'now').mockReturnValue(realNow+16*60*1000);
   try{await expect(service.taxonomy(token,undefined,parent,first.next_cursor)).rejects.toThrow('CURSOR_SCOPE_MISMATCH');}
   finally{clock.mockRestore();}
   await c.query('UPDATE study.editorial_keys SET revoked_at=now() WHERE secret_hash=$1',[sha(token)]);
   await expect(service.taxonomy(token,undefined,parent,first.next_cursor)).rejects.toThrow('FORBIDDEN');
  }finally{await c.query('ROLLBACK');c.release();}
 });
 test('unseeded pre-shared historical release cannot mutate through the legacy fallback',async()=>{
  const c=await pool.connect();
  try{
   await c.query('BEGIN');await verifyTarget(c);await c.query("SET LOCAL study.environment='local'");
   const fixture=(await c.query(`SELECT r.id revision_id,a.topic_revision_id FROM study.content_revisions r
    JOIN study.content_alignments a ON a.content_revision_id=r.id WHERE r.status='published' AND r.kind='question' AND a.role='assesses' ORDER BY r.id LIMIT 1`)).rows[0];
   const subject=randomUUID(),old=randomUUID(),head=randomUUID(),node=randomUUID();
   await c.query("INSERT INTO study.subjects(id,slug,title,kind,context) VALUES($1,$2,'Pre-shared historical fixture','concurso','{\"test_fixture\":true}')",[subject,'review-legacy-'+subject]);
   for(const [index,release] of [old,head].entries()){
    await c.query("INSERT INTO study.curriculum_releases(id,subject_id,revision_no,title) VALUES($1,$2,$3,'Synthetic historical release')",[release,subject,index+1]);
    await c.query("INSERT INTO study.curriculum_nodes(release_id,id,title,topic_revision_id) VALUES($1,$2,'Synthetic topic',$3)",[release,node,fixture.topic_revision_id]);
    await c.query('SELECT study.publish_curriculum_release($1)',[release]);
    if(index===0){
     await c.query('INSERT INTO study.subject_heads(subject_id,release_id) VALUES($1,$2)',[subject,old]);
     await c.query('SELECT study.adopt_content($1,$2,$3,$4,NULL)',[old,fixture.revision_id,JSON.stringify([{node_id:node,purpose:'guided'}]),'Pre-migration adoption']);
    }
   }
   await c.query('UPDATE study.subject_heads SET release_id=$2 WHERE subject_id=$1',[subject,head]);
   await c.query('SELECT study.seed_adoption_epoch($1)',[head]);
   expect((await c.query('SELECT count(*)::int n FROM study.release_adoption_epochs WHERE release_id=$1',[old])).rows[0].n).toBe(0);
   await expect(c.query('SELECT study.adopt_content($1,$2,$3,$4,$5)',[old,fixture.revision_id,JSON.stringify([{node_id:node,purpose:'review'}]),'Attempt historical rewrite',fixture.revision_id])).rejects.toThrow('HISTORICAL_ADOPTION_IMMUTABLE');
  }finally{await c.query('ROLLBACK');c.release();}
 });
});
