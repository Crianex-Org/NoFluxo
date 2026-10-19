-- rev3 seed: rev2 small seed (A,B,MOD) + heavy user H + 3 background users. replica mode skips FK/trigger checks on insert.
\set ON_ERROR_STOP on
BEGIN;
SET session_replication_role = replica;
INSERT INTO auth.users(id,email) VALUES ('dddddddd-0000-4000-8000-000000000004','h@x'),
 ('eeeeeeee-0000-4000-8000-000000000005','o1@x'),('eeeeeeee-0000-4000-8000-000000000006','o2@x'),('eeeeeeee-0000-4000-8000-000000000007','o3@x');
CREATE TEMP TABLE hu AS SELECT u::uuid AS uid, n FROM (VALUES ('dddddddd-0000-4000-8000-000000000004',10000),
 ('eeeeeeee-0000-4000-8000-000000000005',3000),('eeeeeeee-0000-4000-8000-000000000006',3000),('eeeeeeee-0000-4000-8000-000000000007',3000)) v(u,n);
CREATE TEMP TABLE ses AS SELECT hu.uid, gen_random_uuid() sid FROM hu, generate_series(1,hu.n);
INSERT INTO study.learner_sessions(id,user_id,subject_id,release_id,mode) SELECT sid,uid,'00000000-0000-4000-8000-0000000000aa','00000000-0000-4000-8000-0000000000bb','general' FROM ses;
CREATE TEMP TABLE sl AS SELECT ses.uid, ses.sid, p, gen_random_uuid() slid FROM ses, generate_series(0,9) p;
INSERT INTO study.learner_slots(id,session_id,position,item_id,revision_id,topic_revision_id,evidence_hash)
 SELECT slid,sid,p,gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),repeat('a',64) FROM sl;
CREATE TEMP TABLE att AS SELECT uid, sid, slid, gen_random_uuid() aid FROM sl;
INSERT INTO study.learner_attempts(id,event_id,user_id,session_id,slot_id,request_hash,answer,client_answered_at,correct,stale_at_accept,ack)
 SELECT aid,gen_random_uuid(),uid,sid,slid,repeat('a',64),'{"x":1}',now(),true,false,'{}' FROM att;
INSERT INTO study.learner_feedback(attempt_id,user_id,classification) SELECT aid,uid,'misread' FROM att WHERE random() < 0.2;
INSERT INTO study.learner_cards(user_id,subject_id,item_id,evidence_hash,card,parameters,scheduler_version,due,last_attempt_id)
 SELECT DISTINCT ON (uid, k) uid,'00000000-0000-4000-8000-0000000000aa',gen_random_uuid(),repeat('a',64),'{}','{}','ts-fsrs@5.4.2',now(),aid
 FROM (SELECT uid, aid, row_number() over (partition by uid) k FROM att) z WHERE k <= 3700;
INSERT INTO study.learner_theory_reads(event_id,user_id,subject_id,item_id,revision_id,evidence_hash,request_hash,client_read_at)
 SELECT gen_random_uuid(),uid,gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),repeat('a',64),repeat('a',64),now() FROM hu, generate_series(1,5000);
-- exams for H: 100 sessions x 20 slots, 1 answer per slot, 25% with feedback, some supersedes chains
CREATE TEMP TABLE es AS SELECT 'dddddddd-0000-4000-8000-000000000004'::uuid uid, gen_random_uuid() eid FROM generate_series(1,100);
INSERT INTO study.exam_sessions(id,user_id,subject_id,release_id,question_count,deadline,request_hash,preset) SELECT eid,uid,gen_random_uuid(),gen_random_uuid(),20,now()+interval '1h',repeat('a',64),'infra_training_v1' FROM es;
CREATE TEMP TABLE esl AS SELECT es.uid, eid, p, gen_random_uuid() slid, gen_random_uuid() ev FROM es, generate_series(0,19) p;
INSERT INTO study.exam_slots(id,session_id,item_id,revision_id,position) SELECT slid,eid,gen_random_uuid(),gen_random_uuid(),p FROM esl;
INSERT INTO study.exam_answers(event_id,user_id,session_id,slot_id,answer,correct,request_hash) SELECT ev,uid,eid,slid,'{}',true,repeat('a',64) FROM esl;
INSERT INTO study.exam_answers(event_id,user_id,session_id,slot_id,answer,correct,request_hash,supersedes_event_id)
 SELECT gen_random_uuid(),uid,eid,slid,'{}',false,repeat('b',64),ev FROM esl WHERE p < 2;
INSERT INTO study.exam_feedback(event_id,user_id,classification) SELECT ev,uid,'misread' FROM esl WHERE p % 4 = 0;
-- comments: 10k by H, B replies to 100 of them, likes/reports by others
CREATE TEMP TABLE hc AS SELECT gen_random_uuid() cid, g FROM generate_series(1,10000) g;
INSERT INTO study.comments(id,user_id,subject_id,item_id,revision_id,body,request_hash,status)
 SELECT cid,'dddddddd-0000-4000-8000-000000000004',gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),'h'||g,'h','visible' FROM hc;
INSERT INTO study.comments(id,user_id,subject_id,item_id,revision_id,parent_id,body,request_hash,status)
 SELECT gen_random_uuid(),'bbbbbbbb-0000-4000-8000-000000000002',gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),cid,'r','h','visible' FROM hc WHERE g <= 100;
INSERT INTO study.comment_likes SELECT cid, u FROM hc, (VALUES ('eeeeeeee-0000-4000-8000-000000000005'::uuid),('eeeeeeee-0000-4000-8000-000000000006'::uuid)) v(u) WHERE g <= 2500;
INSERT INTO study.comment_reports(comment_id,user_id,reason) SELECT cid,'eeeeeeee-0000-4000-8000-000000000005','spam' FROM hc WHERE g <= 500;
INSERT INTO study.comment_block_actions VALUES ('dddddddd-0000-4000-8000-000000000004',current_date,3);
INSERT INTO study.telemetry_devices(user_id,device_id,last_sequence,last_hash) VALUES ('dddddddd-0000-4000-8000-000000000004',gen_random_uuid(),1,repeat('a',64));
SET session_replication_role = origin;
COMMIT;
ANALYZE;
