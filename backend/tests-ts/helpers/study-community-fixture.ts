import fs from 'node:fs';import path from 'node:path';import dotenv from 'dotenv';import {randomUUID,randomBytes} from 'node:crypto';import {Pool} from 'pg';
import {transaction,localPool} from '../../src/services/studies/database';import {Manifest,sha} from '../../src/services/studies/contracts';import {EditorialService} from '../../src/services/studies/editorial';import {LocalTestValidator,Validator} from '../../src/services/studies/validator';
/** Local enrolled database only (127.0.0.1:58422). STUDY_DATABASE_URL, then the private env file when present, then the Supabase CLI default. */
export function localDatabaseUrl():string{
 if(process.env.STUDY_DATABASE_URL)return process.env.STUDY_DATABASE_URL;
 const file=path.resolve(__dirname,'../../../.env.study-learner');
 if(fs.existsSync(file)){const env=dotenv.parse(fs.readFileSync(file));if(env.STUDY_DATABASE_URL)return env.STUDY_DATABASE_URL;}
 return 'postgresql://postgres:postgres@127.0.0.1:58422/postgres';
}
/** Same host/port/database as the local URL, but as `supabase_admin` (needed for SET ROLE study_learner; the role has no LOGIN here). Never altered permanently. */
export function localAdminUrl():string{const u=new URL(localDatabaseUrl());u.username='supabase_admin';return u.toString();}
const fixtureValidator:Validator={provider:'controlled-fixture',model:'synthetic-only',mode:'semantic',reserveMicrousd:()=>0,validate:p=>new LocalTestValidator().validate(p)};
/** Synthetic published bank (20 questions + 1 theory) on a fresh test subject; mirrors studies-community.test.ts. */
export async function createCommunityFixture(pool:Pool):Promise<{subject:string;topic:string}>{
 const editor=new EditorialService(pool,randomBytes(48).toString('base64url'),fixtureValidator);const subject=randomUUID(),node=randomUUID();let topic='';
 await transaction(pool,async c=>{
  const t=(await c.query("SELECT r.id,r.objectives FROM study.topic_revisions r JOIN study.topics t ON t.id=r.topic_id WHERE t.slug='modelos-servico-nuvem' AND r.status='published' ORDER BY r.revision_no DESC LIMIT 1")).rows[0];
  if(!t)throw Error('SYNTHETIC_BASELINE_REQUIRED');topic=t.id;const release=randomUUID();
  await c.query(`INSERT INTO study.subjects(id,slug,title,kind,context) VALUES($1,$2,'Controlled community regression','concurso','{"test_fixture":true}')`,[subject,'community-fixture-'+subject]);
  await c.query("INSERT INTO study.curriculum_releases(id,subject_id,revision_no,title) VALUES($1,$2,1,'Controlled empty baseline')",[release,subject]);
  await c.query("INSERT INTO study.curriculum_nodes(release_id,id,title,topic_revision_id) VALUES($1,$2,'Controlled cloud',$3)",[release,node,topic]);
  await c.query('SELECT study.publish_curriculum_release($1)',[release]);await c.query('INSERT INTO study.subject_heads VALUES($1,$2)',[subject,release]);
 });
 const key='study_fixture_'+randomBytes(32).toString('base64url');
 await pool.query("INSERT INTO study.editorial_keys(secret_hash,label,subject_ids,capabilities,expires_at) VALUES($1,'Controlled community fixture',ARRAY[$2::uuid],ARRAY['read','read_library','stage','validate','publish','shared_write'],now()+interval '1 hour')",[sha(key),subject]);
 const m=await editor.prepare(key,subject,'Controlled synthetic bank','Local automated test only, no real provider validation.') as Manifest;
 const objective=(await pool.query('SELECT objectives FROM study.topic_revisions WHERE id=$1',[topic])).rows[0].objectives[0].key;
 const source={id:randomUUID(),revision_id:randomUUID(),key:'community-source-'+randomUUID(),title:'Controlled definition',kind:'author_reference' as const,excerpt:'Synthetic test definition: SaaS supplies a managed application. No real publication or provider quality claim.',locator:'Controlled fixture definition',rights_notes:'Synthetic original test fixture'};
 m.sources=[source];
 for(let i=0;i<20;i++)m.contents.push({id:randomUUID(),revision_id:randomUUID(),kind:'question',origin:'human_authored',expected_library_revision_id:null,family_id:randomUUID(),family_label:'Controlled family '+i,author_label:'test only',generation_metadata:{test_fixture:true},payload:{format:'CE',stem:'Synthetic question '+i+': SaaS supplies a managed application.',correct_boolean:true,explanation:'Controlled definition only.',difficulty:1,difficulty_rationale:'Controlled fixture.'},alignments:[{topic_revision_id:topic,role:'primary',objective_keys:[]},{topic_revision_id:topic,role:'assesses',objective_keys:[objective]}],sources:[{source_revision_id:source.revision_id,locator:source.locator}],placements:[{node_id:node,purpose:'guided'}]});
 m.contents.push({id:randomUUID(),revision_id:randomUUID(),kind:'theory',origin:'human_authored',expected_library_revision_id:null,family_id:null,author_label:'test only',generation_metadata:{test_fixture:true},payload:{summary:'Controlled SaaS',body_markdown:'Synthetic: SaaS supplies a managed application.'},alignments:[{topic_revision_id:topic,role:'teaches',objective_keys:[objective]}],sources:[{source_revision_id:source.revision_id,locator:source.locator}],placements:[{node_id:node,purpose:'theory'}]});
 const batch:any=await editor.stage(key,m,'community-fixture-'+randomUUID());await editor.validate(key,batch.id);await editor.publish(key,batch.id,1);
 return {subject,topic};
}

/** The enrolled local database (localPool enforces 127.0.0.1:58422). A loopback throwaway clone may be used with STUDY_SCRATCH_TEST=1. */
export function testPool(url:string=localDatabaseUrl()):Pool{
 const u=new URL(url);
 if(process.env.STUDY_SCRATCH_TEST==='1'&&['127.0.0.1','localhost'].includes(u.hostname)&&u.port!=='58422')return new Pool({connectionString:url,max:4,ssl:false,statement_timeout:30000,application_name:'nofluxo-study-scratch-test'});
 return localPool(url);
}
