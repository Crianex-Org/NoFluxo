import fs from 'node:fs';import path from 'node:path';import dotenv from 'dotenv';import {randomUUID} from 'node:crypto';import type {Pool} from 'pg';
import {StudySearch,PROFILE} from '../src/services/studies/search';import {localPool,verifyTarget} from '../src/services/studies/database';import {sha} from '../src/services/studies/contracts';
// Usa o banco de desenvolvimento da CGU (.env.study-development, criado por setup_cgu_development.py a partir
// do conteúdo local, fora do Git); sem ele, como no CI, a suíte é pulada.
const integration=process.env.STUDY_INTEGRATION==='1'&&fs.existsSync(path.resolve(__dirname,'../../.env.study-development'))?describe:describe.skip;
const vector=Array.from({length:512},(_,i)=>i===0?1:0);
integration('subject-scoped incremental indexing',()=>{
 let pool:Pool;
 beforeAll(()=>{const env=dotenv.parse(fs.readFileSync(path.resolve(__dirname,'../../.env.study-development')));pool=localPool(env.STUDY_DATABASE_URL);});afterAll(async()=>pool.end());
 async function fixture(action:(x:any)=>Promise<void>){const c=await pool.connect();try{await c.query('BEGIN');await verifyTarget(c);await c.query("SET LOCAL study.environment='local'");
 const nested={query:(sql:string,args?:any[])=>c.query(sql.startsWith('BEGIN')?'SAVEPOINT index_scope':sql==='COMMIT'?'RELEASE SAVEPOINT index_scope':sql==='ROLLBACK'?'ROLLBACK TO SAVEPOINT index_scope':sql,args),release:()=>{}};
 const scoped={connect:async()=>nested} as any;const subjects=[];
 for(let i=0;i<2;i++){const subject=randomUUID(),release=randomUUID(),topic=randomUUID(),revision=randomUUID();
 await c.query("INSERT INTO study.subjects(id,slug,title,kind) VALUES($1,$2,'Synthetic index fixture','concurso')",[subject,'index-fixture-'+subject]);await c.query("INSERT INTO study.topics(id,slug) VALUES($1,$2)",[topic,'index-topic-'+topic]);
 await c.query("INSERT INTO study.topic_revisions(id,topic_id,revision_no,title,scope,objectives,exclusions,depth,normative_context) VALUES($1,$2,1,$3,'Synthetic scope','[{\"key\":\"identify\",\"description\":\"Identify fixture\"}]','[]','Synthetic','[]')",[revision,topic,'Unique index '+revision]);await c.query('SELECT study.publish_topic_revision($1)',[revision]);
 await c.query("INSERT INTO study.curriculum_releases(id,subject_id,revision_no,title) VALUES($1,$2,1,'Synthetic index release')",[release,subject]);await c.query("INSERT INTO study.curriculum_nodes(release_id,id,title,topic_revision_id) VALUES($1,$2,'Synthetic leaf',$3)",[release,randomUUID(),revision]);await c.query('SELECT study.publish_curriculum_release($1)',[release]);await c.query('INSERT INTO study.subject_heads(subject_id,release_id) VALUES($1,$2)',[subject,release]);subjects.push({subject,revision});}
 const token='scoped-fixture-'+randomUUID();await c.query("INSERT INTO study.editorial_keys(secret_hash,label,subject_ids,capabilities,expires_at) VALUES($1,'Synthetic fixture',ARRAY[$2::uuid],ARRAY['read'],now()+interval '1 hour')",[sha(token),subjects[0].subject]);await action({c,scoped,subjects,token});
 }finally{await c.query('ROLLBACK');c.release();}}
 test('only authorized current subject documents reach provider; repeat is cached and unrelated jobs stay pending',async()=>fixture(async({c,scoped,subjects,token})=>{const calls:string[][]=[];const search=new StudySearch(scoped,{embed:async()=>({vector,tokens:10}),embedBatch:async input=>{calls.push(input);return{vectors:input.map(()=>vector),tokens:10};}});
 const own=(await c.query('SELECT document,text_hash FROM study.search_documents WHERE revision_id=$1',[subjects[0].revision])).rows[0];const foreign=(await c.query('SELECT document,text_hash FROM study.search_documents WHERE revision_id=$1',[subjects[1].revision])).rows[0];
 expect(await search.indexSubject(token,subjects[0].subject,100)).toMatchObject({indexed:1});expect(calls).toEqual([[own.document]]);expect(await search.indexSubject(token,subjects[0].subject,100)).toMatchObject({indexed:0});expect(calls).toHaveLength(1);
 expect((await c.query('SELECT status FROM study.search_jobs WHERE profile_id=$1 AND text_hash=$2',[PROFILE,foreign.text_hash])).rows[0].status).toBe('pending');
 }));
 test('wrong subject and revoked key cannot call provider',async()=>fixture(async({c,scoped,subjects,token})=>{let calls=0;const search=new StudySearch(scoped,{embed:async()=>({vector,tokens:10}),embedBatch:async input=>{calls++;return{vectors:input.map(()=>vector),tokens:10};}});await expect(search.indexSubject(token,subjects[1].subject,10)).rejects.toThrow('FORBIDDEN');await c.query('UPDATE study.editorial_keys SET revoked_at=now() WHERE secret_hash=$1',[sha(token)]);await expect(search.indexSubject(token,subjects[0].subject,10)).rejects.toThrow('FORBIDDEN');expect(calls).toBe(0);}));
});
