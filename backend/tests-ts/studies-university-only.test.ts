import {randomUUID} from 'node:crypto';
import {Pool} from 'pg';
import {LearnerService} from '../src/services/studies/learner';
import {StudyCommunity} from '../src/services/studies/community';
import {LOCAL_STUDY_TARGET,StudyRuntimeTarget,subjectKindGate} from '../src/services/studies/runtime-target';
import {PRODUCTION_STUDY_TARGET} from '../src/services/studies/production';
import {createCommunityFixture,localAdminUrl,testPool} from './helpers/study-community-fixture';

// Project Agave offers only university subjects (plans/2026-11-19_project-agave-somente-faculdade.md, Etapa B).
// A concurso subject with a published head must be unreachable by learners through every entry point, even by UUID.
test('production target is university-only and the gate is a no-op elsewhere',()=>{
 expect(PRODUCTION_STUDY_TARGET.universityOnly).toBe(true);
 expect(subjectKindGate(PRODUCTION_STUDY_TARGET)).toBe(" AND s.kind='university'");
 expect(subjectKindGate(LOCAL_STUDY_TARGET)).toBe('');
});

const integration=process.env.STUDY_INTEGRATION==='1'?describe:describe.skip;
const UNIVERSITY_ONLY:StudyRuntimeTarget={...LOCAL_STUDY_TARGET,universityOnly:true};

integration('university-only learner surface (local PostgreSQL)',()=>{
 let pool:Pool,admin:Pool;const timeout=120000;
 let gated:LearnerService,open:LearnerService,community:StudyCommunity;
 async function learnerId(){const id=randomUUID();await admin.query('INSERT INTO auth.users(id) VALUES($1)',[id]);return id;}
 beforeAll(()=>{pool=testPool();admin=new Pool({connectionString:localAdminUrl(),max:2});
  gated=new LearnerService(pool,false,true,UNIVERSITY_ONLY);open=new LearnerService(pool,false,true);community=new StudyCommunity(pool,false,true,UNIVERSITY_ONLY);});
 afterAll(async()=>{await pool.end();await admin.end();});

 test('concurso subject with a published head: not listed and NOT_FOUND on every per-subject route',async()=>{
  const {subject,topic}=await createCommunityFixture(pool);
  expect((await pool.query('SELECT kind FROM study.subjects WHERE id=$1',[subject])).rows[0].kind).toBe('concurso');
  const u=await learnerId();
  // Control: without the flag the same subject is served, so the refusals below come from the kind gate.
  const dl:any=await open.download(u,subject,topic);const item=dl.theories[0].item_id;
  expect(((await gated.subjects(u)) as any).subjects.map((s:any)=>s.id)).not.toContain(subject);
  const refused=async(p:Promise<unknown>)=>expect(p).rejects.toMatchObject({code:'NOT_FOUND'});
  await refused(gated.tree(u,subject));
  await refused(gated.download(u,subject,topic));
  await refused(gated.topicStatistics(u,subject,{item_id:item}));
  await refused(gated.progress(u,subject));
  await refused(gated.reviews(u,subject));
  await refused(gated.history(u,subject));
  await refused(gated.createSession(u,{subject_id:subject,topic_revision_id:topic,mode:'practice'}));
  await refused(community.comments(u,subject,item));
 },timeout);

 test('university subject with a published head stays visible and readable',async()=>{
  const {subject,topic}=await createCommunityFixture(pool);
  await admin.query("UPDATE study.subjects SET kind='university' WHERE id=$1",[subject]);
  const u=await learnerId();
  expect(((await gated.subjects(u)) as any).subjects.map((s:any)=>s.id)).toContain(subject);
  const dl:any=await gated.download(u,subject,topic);
  expect(dl.theories.length).toBeGreaterThan(0);
  await expect(gated.tree(u,subject)).resolves.toBeTruthy();
 },timeout);
});
