import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import dotenv from 'dotenv';
import { PoolClient } from 'pg';
import { localPool, verifyTarget } from '../src/services/studies/database';
const integration=process.env.STUDY_INTEGRATION==='1'?describe:describe.skip;
integration('shared adoption histories on real local PostgreSQL',()=>{
 let pool:ReturnType<typeof localPool>,c:PoolClient,subject:string,rel:string,node:string,topic:string,revisions:string[],seq:string;
 beforeAll(()=>{const env=dotenv.parse(fs.readFileSync(path.resolve(__dirname,'../../.env.local')));pool=localPool(env.STUDY_DATABASE_URL);});
 afterAll(async()=>pool.end());
 beforeEach(async()=>{
  c=await pool.connect();await c.query('BEGIN');await verifyTarget(c);await c.query("SET LOCAL study.environment='local'");
  const t=(await c.query(`SELECT a.topic_revision_id,array_agg(r.id ORDER BY r.id) AS revisions FROM study.content_alignments a
   JOIN study.content_revisions r ON r.id=a.content_revision_id WHERE r.status='published' AND r.kind='question' AND a.role='assesses'
   GROUP BY a.topic_revision_id HAVING count(*)>=2 ORDER BY count(*) LIMIT 1`)).rows[0];topic=t.topic_revision_id;revisions=t.revisions.slice(0,2);
  subject=randomUUID();rel=randomUUID();node=randomUUID();
  await c.query("INSERT INTO study.subjects(id,slug,title,kind,context) VALUES($1,$2,'Shared-state synthetic test','concurso','{\"test_fixture\":true}')",[subject,'shared-test-'+subject]);
  await c.query("INSERT INTO study.curriculum_releases(id,subject_id,revision_no,title) VALUES($1,$2,1,'Baseline')",[rel,subject]);
  await c.query("INSERT INTO study.curriculum_nodes(release_id,id,title,topic_revision_id) VALUES($1,$2,'Topic',$3)",[rel,node,topic]);
  await c.query('SELECT study.publish_curriculum_release($1)',[rel]);await c.query('INSERT INTO study.subject_heads VALUES($1,$2)',[subject,rel]);
  for(const r of revisions)await c.query('SELECT study.adopt_content($1,$2,$3,$4,NULL)',[rel,r,JSON.stringify([{node_id:node,purpose:'guided'}]),'Baseline']);
  seq=(await c.query('SELECT committed_seq FROM study.catalog_clock')).rows[0].committed_seq;
 });
 afterEach(async()=>{await c.query('ROLLBACK');c.release();});
 const rows=async(release=rel,s?:string)=>(await c.query('SELECT * FROM study.resolve_adoptions($1,$2) ORDER BY item_id',[release,s??null])).rows;
 async function next(old=rel,number=2,topicOverride=topic){const n=randomUUID();await c.query("INSERT INTO study.curriculum_releases(id,subject_id,revision_no,title) VALUES($1,$2,$3,'Next')",[n,subject,number]);
  await c.query("INSERT INTO study.curriculum_nodes(release_id,id,title,topic_revision_id) VALUES($1,$2,'Topic',$3)",[n,node,topicOverride]);await c.query('SELECT study.publish_curriculum_release($1)',[n]);
  await c.query('SELECT study.initialize_adoption_release($1,$2)',[n,old]);return n;}
 test('baseline resolver reproduces legacy ids, placements and snapshot counts exactly',async()=>{
  const before=await rows();await c.query('SELECT study.seed_adoption_epoch($1)',[rel]);expect(await rows()).toEqual(before);
  await c.query('SELECT study.seed_adoption_epoch($1)',[rel]);expect(await rows(rel,seq)).toEqual(before);
  expect((await c.query('SELECT count(*)::int n FROM study.adoption_versions WHERE subject_id=$1',[subject])).rows[0].n).toBe(2);
 });
 test('unchanged releases share IDs and insert zero adoption/placement versions',async()=>{
  const n=await next(),old=await rows();await c.query('SELECT study.finalize_adoption_release($1)',[n]);
  expect((await rows(n)).map(a=>a.id)).toEqual(old.map(a=>a.id));expect((await c.query('SELECT count(*)::int n FROM study.adoption_versions WHERE subject_id=$1',[subject])).rows[0].n).toBe(2);
  expect((await c.query('SELECT count(*)::int n FROM study.adoptions WHERE curriculum_release_id=$1',[n])).rows[0].n).toBe(0);
 });
 test('a placement change creates one version and leaves the old release unchanged at later catalog time',async()=>{
  const n=await next(),before=await rows(),a=before[0];await c.query('SELECT study.adopt_content($1,$2,$3,$4,$5)',[n,a.revision_id,JSON.stringify([{node_id:node,purpose:'review'}]),'Change',a.revision_id]);
  expect(await rows()).toEqual(before);expect((await rows(n)).find(x=>x.item_id===a.item_id).placements).toEqual([{node_id:node,purpose:'review'}]);
  expect((await c.query('SELECT count(*)::int n FROM study.adoption_versions WHERE subject_id=$1',[subject])).rows[0].n).toBe(3);
 });
 test('same-release changes preserve cursor/catalog-sequence snapshots',async()=>{
  await c.query('SELECT study.seed_adoption_epoch($1)',[rel]);const before=await rows(),a=before[0];
  await c.query('SELECT study.adopt_content($1,$2,$3,$4,$5)',[rel,a.revision_id,JSON.stringify([{node_id:node,purpose:'review'}]),'Change',a.revision_id]);
  expect((await rows(rel,seq)).map(({valid_to_seq:_validTo,...x})=>x)).toEqual(before.map(({valid_to_seq:_validTo,...x})=>x));expect((await rows()).find(x=>x.item_id===a.item_id).placements[0].purpose).toBe('review');
 });
 test('identical repeated adoption returns the same ID and does not advance catalog or append history',async()=>{
  await c.query('SELECT study.seed_adoption_epoch($1)',[rel]);const a=(await rows())[0];
  const id=(await c.query('SELECT study.adopt_content($1,$2,$3,$4,$5) id',[rel,a.revision_id,JSON.stringify([...a.placements,...a.placements]),'Same',a.revision_id])).rows[0].id;
  expect(id).toBe(a.id);expect((await c.query('SELECT committed_seq FROM study.catalog_clock')).rows[0].committed_seq).toBe(seq);
 });
 test('wrong adoption CAS rejects changes',async()=>{const n=await next(),a=(await rows())[0];await expect(c.query('SELECT study.adopt_content($1,$2,$3,$4,NULL)',[n,a.revision_id,JSON.stringify(a.placements),'Wrong expectation'])).rejects.toThrow('ADOPTION_HEAD_CONFLICT');});
 test('old shared releases cannot be modified after a newer release exists',async()=>{await next();const a=(await rows())[0];await expect(c.query('SELECT study.adopt_content($1,$2,$3,$4,$5)',[rel,a.revision_id,JSON.stringify(a.placements),'Historical mutation',a.revision_id])).rejects.toThrow('HISTORICAL_ADOPTION_IMMUTABLE');});
 test('a stale predecessor cannot initialize another candidate',async()=>{await next();await expect(next(rel,3)).rejects.toThrow('SUBJECT_HEAD_CONFLICT');});
 test('preview savepoint rolls back routing, range closure and adoption insertion',async()=>{await c.query('SELECT study.seed_adoption_epoch($1)',[rel]);const before=await rows();await c.query('SAVEPOINT preview');const n=await next(),a=before[0];
  await c.query('SELECT study.adopt_content($1,$2,$3,$4,$5)',[n,a.revision_id,JSON.stringify([{node_id:node,purpose:'review'}]),'Preview',a.revision_id]);await c.query('ROLLBACK TO SAVEPOINT preview');
  expect(await rows()).toEqual(before);expect((await c.query('SELECT count(*)::int n FROM study.release_adoption_epochs WHERE release_id=$1',[n])).rows[0].n).toBe(0);
 });
 test('carried content cannot bypass a changed topic contract at finalization',async()=>{const other=(await c.query("SELECT id FROM study.topic_revisions WHERE status='published' AND id<>$1 LIMIT 1",[topic])).rows[0].id;const n=await next(rel,2,other);await expect(c.query('SELECT study.finalize_adoption_release($1)',[n])).rejects.toThrow('ADOPTION_TOPIC_REVISION_MISMATCH');});
 test('immutable question identity, revision and placement state rejects direct update',async()=>{await c.query('SELECT study.seed_adoption_epoch($1)',[rel]);await expect(c.query("UPDATE study.adoption_versions SET rationale='tampered' WHERE subject_id=$1",[subject])).rejects.toThrow('SHARED_ADOPTION_IMMUTABLE');});
 test('epoch routing cannot be deleted or rewritten',async()=>{await c.query('SELECT study.seed_adoption_epoch($1)',[rel]);await expect(c.query('DELETE FROM study.release_adoption_epochs WHERE release_id=$1',[rel])).rejects.toThrow('SHARED_ADOPTION_IMMUTABLE');});
 test('anonymous and authenticated roles cannot read shared state or call resolver',async()=>{
  for(const role of ['anon','authenticated']){
   expect((await c.query("SELECT has_table_privilege($1,'study.adoption_versions','SELECT') AS allowed",[role])).rows[0].allowed).toBe(false);
   expect((await c.query("SELECT has_function_privilege($1,'study.resolve_adoptions(uuid,bigint)','EXECUTE') AS allowed",[role])).rows[0].allowed).toBe(false);
  }
 });
 test('catalog snapshot validation rejects negative sequences',async()=>{await expect(c.query('SELECT * FROM study.resolve_adoptions($1,-1)',[rel])).rejects.toThrow('INVALID_CATALOG_SNAPSHOT');});
});
