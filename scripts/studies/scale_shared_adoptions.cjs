// Authorized local-only synthetic release benchmark. Every synthetic row is rolled back.
const fs=require('fs'),path=require('path');const {performance}=require('perf_hooks');
const root=path.resolve(__dirname,'../..');require(root+'/backend/node_modules/tsx/dist/cjs/index.cjs');
const dotenv=require(root+'/backend/node_modules/dotenv');const {localPool,verifyTarget}=require(root+'/backend/src/services/studies/database.ts');
const env=dotenv.parse(fs.readFileSync(root+'/.env.local'));const pool=localPool(env.STUDY_DATABASE_URL);
const assert=(v,msg)=>{if(!v)throw Error(msg);};
(async()=>{const c=await pool.connect();const originalQuery=c.query.bind(c);
// pg's prepared protocol accepts one command; interpolate only safely quoted literals for fixed multi-command fixtures.
const literal=v=>v===null?'NULL':Array.isArray(v)?"'{"+v.map(x=>'"'+String(x).replaceAll('\\','\\\\').replaceAll('"','\\"')+'"').join(',')+"}'":"'"+String(v).replaceAll("'","''")+"'";
c.query=(sql,values)=>values&&sql.split(';').filter(x=>x.trim()).length>1?originalQuery(sql.replace(/\$(\d+)/g,(_,i)=>literal(values[Number(i)-1]))):originalQuery(sql,values);
let report;try{await c.query('BEGIN');await verifyTarget(c);await c.query("SET LOCAL statement_timeout='180s'; SET LOCAL study.environment='local'");
const started=performance.now();const topic=(await c.query(`SELECT a.topic_revision_id,array_agg(r.id ORDER BY r.id) revisions FROM study.content_alignments a JOIN study.content_revisions r ON r.id=a.content_revision_id WHERE r.status='published' AND r.kind='question' AND a.role='assesses' GROUP BY a.topic_revision_id HAVING count(*)>=20 ORDER BY count(*) LIMIT 1`)).rows[0];assert(topic,'TWENTY_QUESTION_TOPIC_REQUIRED');
await c.query(`CREATE TEMP TABLE scale_subjects AS SELECT i,gen_random_uuid() id,gen_random_uuid() rel1,gen_random_uuid() rel2 FROM generate_series(1,1000) i;
CREATE TEMP TABLE scale_nodes AS SELECT i,gen_random_uuid() id FROM generate_series(1,256) i;
CREATE TEMP TABLE scale_revisions AS SELECT id revision_id,item_id FROM study.content_revisions WHERE id=ANY($1::uuid[]) ORDER BY id LIMIT 20`,[topic.revisions]);
await c.query(`INSERT INTO study.subjects(id,slug,title,kind,context) SELECT id,'scale-rollback-'||id,'Synthetic storage fixture','concurso','{"test_fixture":true}' FROM scale_subjects;
INSERT INTO study.curriculum_releases(id,subject_id,revision_no,title) SELECT rel1,id,1,'Synthetic baseline' FROM scale_subjects;
INSERT INTO study.curriculum_nodes(release_id,id,parent_id,title,position,topic_revision_id)
 SELECT s.rel1,n.id,p.id,'Synthetic depth '||n.i,n.i,CASE WHEN n.i=8 THEN $1::uuid END FROM scale_subjects s CROSS JOIN scale_nodes n LEFT JOIN scale_nodes p ON p.i=n.i-1 WHERE n.i<=8 OR s.i=1 ORDER BY s.i,n.i;
SELECT study.publish_curriculum_release(rel1) FROM scale_subjects;
INSERT INTO study.subject_heads SELECT id,rel1 FROM scale_subjects;
INSERT INTO study.adoptions(subject_id,curriculum_release_id,item_id,revision_id,rationale,valid_from_seq)
 SELECT s.id,s.rel1,r.item_id,r.revision_id,'Synthetic fixture baseline',(SELECT committed_seq FROM study.catalog_clock) FROM scale_subjects s CROSS JOIN scale_revisions r;
INSERT INTO study.adoption_placements(adoption_id,release_id,node_id,purpose) SELECT a.id,a.curriculum_release_id,(SELECT id FROM scale_nodes WHERE i=8),'guided' FROM study.adoptions a JOIN scale_subjects s ON s.rel1=a.curriculum_release_id;
SELECT study.seed_adoption_epoch(rel1) FROM scale_subjects;
INSERT INTO study.curriculum_releases(id,subject_id,revision_no,title) SELECT rel2,id,2,'Synthetic sparse refinement' FROM scale_subjects;
INSERT INTO study.curriculum_nodes(release_id,id,parent_id,title,position,topic_revision_id) SELECT s.rel2,n.id,n.parent_id,n.title,n.position,n.topic_revision_id FROM scale_subjects s JOIN study.curriculum_nodes n ON n.release_id=s.rel1 ORDER BY s.i,n.position;
SELECT study.publish_curriculum_release(rel2) FROM scale_subjects;
SELECT study.initialize_adoption_release(rel2,rel1) FROM scale_subjects;
SELECT study.adopt_content(s.rel2,r.revision_id,jsonb_build_array(jsonb_build_object('node_id',(SELECT id FROM scale_nodes WHERE i=8),'purpose','review')),'Synthetic refinement',r.revision_id) FROM scale_subjects s CROSS JOIN (SELECT * FROM scale_revisions ORDER BY item_id LIMIT 1) r;
SELECT study.finalize_adoption_release(rel2) FROM scale_subjects;
UPDATE study.subject_heads h SET release_id=s.rel2 FROM scale_subjects s WHERE h.subject_id=s.id;`,[topic.topic_revision_id]);
const counts=(await c.query(`SELECT (SELECT count(*) FROM scale_subjects)::int subjects,(SELECT count(*) FROM study.adoption_versions v JOIN scale_subjects s ON s.id=v.subject_id)::int shared_versions,
(SELECT count(*) FROM scale_subjects s CROSS JOIN LATERAL study.resolve_adoptions(s.rel1) a)::int old_items,
(SELECT count(*) FROM scale_subjects s CROSS JOIN LATERAL study.resolve_adoptions(s.rel2) a)::int new_items,
(SELECT count(*) FROM study.adoptions a JOIN scale_subjects s ON s.rel2=a.curriculum_release_id)::int copied_legacy_rows`)).rows[0];assert(counts.subjects===1000&&counts.shared_versions===21000&&counts.old_items===20000&&counts.new_items===20000&&counts.copied_legacy_rows===0,'ACTUAL_SHARED_STATE_MISMATCH');
const s=(await c.query('SELECT * FROM scale_subjects WHERE i=1')).rows[0];let prior=s.rel2;
for(let no=3;no<=12;no++){const r=(await c.query('SELECT gen_random_uuid() id')).rows[0].id;await c.query(`INSERT INTO study.curriculum_releases(id,subject_id,revision_no,title) VALUES($1,$2,$3,'Repeated sparse refinement');
INSERT INTO study.curriculum_nodes(release_id,id,parent_id,title,position,topic_revision_id) SELECT $1,id,parent_id,title,position,topic_revision_id FROM study.curriculum_nodes WHERE release_id=$4 ORDER BY position;
SELECT study.publish_curriculum_release($1);SELECT study.initialize_adoption_release($1,$4);
SELECT study.adopt_content($1,revision_id,jsonb_build_array(jsonb_build_object('node_id',(SELECT id FROM scale_nodes WHERE i=8),'purpose',$5::text)),'Repeated fixture',revision_id) FROM scale_revisions ORDER BY item_id LIMIT 1;
SELECT study.finalize_adoption_release($1); UPDATE study.subject_heads SET release_id=$1 WHERE subject_id=$2`,[r,s.id,no,prior,no%2?'guided':'review']);prior=r;}
const actualVersions=(await c.query('SELECT count(*)::int n FROM study.adoption_versions WHERE subject_id=$1',[s.id])).rows[0].n;assert(actualVersions===31,'REPEATED_CHANGE_VERSION_COUNT');
const depth=(await c.query(`WITH RECURSIVE nodes AS (SELECT id,1 d FROM study.curriculum_nodes WHERE release_id=$1 AND parent_id IS NULL UNION ALL SELECT n.id,p.d+1 FROM study.curriculum_nodes n JOIN nodes p ON p.id=n.parent_id WHERE release_id=$1) SELECT max(d)::int depth FROM nodes`,[prior])).rows[0].depth;assert(depth===256,'DEEP_TREE_MISMATCH');
const samples=[];for(let i=0;i<15;i++){const t=performance.now();const q=(await c.query('SELECT count(*)::int n FROM study.resolve_adoptions($1)',[prior])).rows[0];assert(q.n===20,'REPEATED_RELEASE_INVENTORY');samples.push(performance.now()-t);}samples.sort((a,b)=>a-b);
// Physical comparison isolates membership representation. Same columns/checks/indexes, no FK/triggers/ACL copies.
await c.query(`CREATE TEMP TABLE scale_old_adoptions (LIKE study.adoptions INCLUDING ALL);CREATE TEMP TABLE scale_old_placements (LIKE study.adoption_placements INCLUDING ALL);
CREATE TEMP TABLE scale_new_versions (LIKE study.adoption_versions INCLUDING ALL);CREATE TEMP TABLE scale_new_epochs (LIKE study.adoption_epochs INCLUDING ALL);CREATE TEMP TABLE scale_new_release_epochs (LIKE study.release_adoption_epochs INCLUDING ALL);
CREATE TEMP TABLE scale_release_matrix AS SELECT s.id subject_id,s.rel1 epoch_id,n release_no,gen_random_uuid() release_id FROM scale_subjects s CROSS JOIN generate_series(1,12) n;
INSERT INTO scale_old_adoptions(subject_id,curriculum_release_id,item_id,revision_id,rationale,valid_from_seq)
 SELECT m.subject_id,m.release_id,r.item_id,r.revision_id,'Synthetic fixture',(SELECT committed_seq FROM study.catalog_clock) FROM scale_release_matrix m CROSS JOIN scale_revisions r;
INSERT INTO scale_old_placements SELECT a.id,a.curriculum_release_id,(SELECT id FROM scale_nodes WHERE i=8),CASE WHEN r.item_id=(SELECT item_id FROM scale_revisions ORDER BY item_id LIMIT 1) AND m.release_no%2=0 THEN 'review' ELSE 'guided' END FROM scale_old_adoptions a JOIN scale_release_matrix m ON m.release_id=a.curriculum_release_id JOIN scale_revisions r ON r.item_id=a.item_id;
INSERT INTO scale_new_epochs SELECT rel1,id,12 FROM scale_subjects;
INSERT INTO scale_new_release_epochs SELECT release_id,subject_id,epoch_id,release_no FROM scale_release_matrix;
INSERT INTO scale_new_versions(epoch_id,subject_id,source_release_id,from_release_no,to_release_no,item_id,revision_id,rationale,placements,valid_from_seq)
 SELECT m.epoch_id,m.subject_id,m.release_id,m.release_no,CASE WHEN r.item_id=(SELECT item_id FROM scale_revisions ORDER BY item_id LIMIT 1) AND m.release_no<12 THEN m.release_no+1 END,r.item_id,r.revision_id,'Synthetic fixture',jsonb_build_array(jsonb_build_object('node_id',(SELECT id FROM scale_nodes WHERE i=8),'purpose',CASE WHEN m.release_no%2=0 THEN 'review' ELSE 'guided' END)),(SELECT committed_seq FROM study.catalog_clock) FROM scale_release_matrix m CROSS JOIN scale_revisions r WHERE m.release_no=1 OR r.item_id=(SELECT item_id FROM scale_revisions ORDER BY item_id LIMIT 1);
ANALYZE scale_old_adoptions;ANALYZE scale_old_placements;ANALYZE scale_new_versions;ANALYZE scale_new_epochs;ANALYZE scale_new_release_epochs;`);
const physical=(await c.query(`SELECT 'legacy_full_snapshot' layout,pg_total_relation_size('scale_old_adoptions')+pg_total_relation_size('scale_old_placements') bytes,(SELECT count(*) FROM scale_old_adoptions)::int memberships UNION ALL SELECT 'shared_versions',pg_total_relation_size('scale_new_versions')+pg_total_relation_size('scale_new_epochs')+pg_total_relation_size('scale_new_release_epochs'),(SELECT count(*) FROM scale_new_versions)::int`)).rows.map(x=>({...x,bytes:Number(x.bytes)}));
assert(physical[0].memberships===240000&&physical[1].memberships===31000,'PHYSICAL_COHORT_COUNT');
const whole=(await c.query('SELECT count(*)::int n FROM scale_subjects s CROSS JOIN LATERAL study.resolve_adoptions(s.rel2) a')).rows[0].n;assert(whole===20000,'THOUSAND_SUBJECT_FINAL_INVENTORY');
report={environment:'local',project:'nofluxo-studies-local-20261012',synthetic_rows_rolled_back:true,actual_helper_execution:{...counts,repeated_refinement_release_count:12,repeated_subject_versions:actualVersions,deepest_tree:depth,current_questions_per_subject:20,query_samples:15,count_query_median_ms:samples[7],count_query_p95_ms:samples[14],elapsed_ms:performance.now()-started},membership_physical_comparison:{subjects:1000,questions_per_subject:20,releases_per_subject:12,one_item_changed_per_release: true,relations:physical,bytes_reduction_factor:physical[0].bytes/physical[1].bytes},limitations:['This is a rollback-only synthetic membership benchmark using existing editorial question references, not new production content or learner data.','Physical temporary clones retain column/check/index definitions but exclude FKs/triggers/RLS/ACL; raw allocated pages before VACUUM, not hosted billing.','Core content, historical legacy tables, editorial manifests/receipts, catalog/audit and nodes excluded from membership comparison.','Curriculum nodes still use full snapshots; this change targets adoption and placement amplification only.','1000 subject baselines and one real sparse transition per subject; 12 real releases and depth256 on one subject. Physical 12-release-per-subject scenario constructed separately.','Query timings are direct warm-process local SQL count roundtrips, not real MCP, concurrency, cold cache or production SLA.']};
await c.query('ROLLBACK');fs.writeFileSync(root+'/docs/nofluxo-dos-estudos/SHARED-ADOPTIONS-SCALE.json',JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report));
}catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}})().catch(e=>{console.error(e.message);process.exitCode=1;}).finally(()=>pool.end());
