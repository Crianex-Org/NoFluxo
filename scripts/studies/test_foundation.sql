-- Run as the local migration owner after loading the reviewed starter fixtures.
-- Every extra row/publication is rolled back. Failures stop psql immediately.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL study.environment = 'local';
CREATE FUNCTION pg_temp.assert(p_ok boolean,p_label text) RETURNS void
LANGUAGE plpgsql AS $$ BEGIN
 IF p_ok IS DISTINCT FROM true THEN RAISE EXCEPTION 'ASSERTION FAILED: %',p_label; END IF;
 RAISE NOTICE 'PASS: %',p_label;
END $$;
CREATE FUNCTION pg_temp.expect_error(p_sql text,p_message text,p_state text DEFAULT NULL) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE caught boolean:=false; actual_message text; actual_state text;
BEGIN
 BEGIN
  EXECUTE p_sql;
 EXCEPTION WHEN OTHERS THEN
  GET STACKED DIAGNOSTICS actual_message=MESSAGE_TEXT,actual_state=RETURNED_SQLSTATE;
  IF position(p_message IN actual_message)=0 OR (p_state IS NOT NULL AND actual_state<>p_state) THEN
   RAISE EXCEPTION 'Wrong failure for [%]: % (%)',p_sql,actual_message,actual_state;
  END IF;
  caught:=true;
 END;
 IF NOT caught THEN RAISE EXCEPTION 'Expected rejection [%]: %',p_message,p_sql; END IF;
 RAISE NOTICE 'PASS rejection: %',p_message;
END $$;
CREATE TEMP TABLE test_context(k text PRIMARY KEY,v text NOT NULL);
GRANT SELECT ON test_context TO PUBLIC;
INSERT INTO test_context VALUES ('seed_seq',(SELECT committed_seq::text FROM study.catalog_clock));
INSERT INTO test_context
 SELECT 'euler_topic',r.id::text FROM study.topic_revisions r JOIN study.topics t ON t.id=r.topic_id
 WHERE t.slug='teorema-euler-modular' AND r.status='published' ORDER BY revision_no DESC LIMIT 1;
INSERT INTO test_context
 SELECT 'euler_question',r.id::text FROM study.content_revisions r JOIN study.library_bindings b ON b.revision_id=r.id
 JOIN study.content_alignments a ON a.content_revision_id=r.id AND a.role='assesses'
 WHERE a.topic_revision_id=(SELECT v::uuid FROM test_context WHERE k='euler_topic') AND r.kind='question'
 AND b.valid_to_seq IS NULL ORDER BY r.item_id LIMIT 1;
INSERT INTO test_context
 SELECT 'taxonomy',r.id::text FROM study.taxonomy_releases r WHERE status='published' ORDER BY revision_no DESC LIMIT 1;
INSERT INTO test_context
 SELECT 'math_node',n.id::text FROM study.taxonomy_nodes n
 WHERE n.release_id=(SELECT v::uuid FROM test_context WHERE k='taxonomy') AND n.title='Matemática' LIMIT 1;
INSERT INTO test_context
 SELECT 'euler_node',n.id::text FROM study.taxonomy_nodes n
 JOIN study.topic_classifications c ON c.taxonomy_release_id=n.release_id AND c.category_id=n.id
 WHERE c.topic_revision_id=(SELECT v::uuid FROM test_context WHERE k='euler_topic') AND c.valid_to_seq IS NULL LIMIT 1;
SELECT pg_temp.assert((SELECT count(*)=6 FROM test_context),'required seed context resolved');
SELECT pg_temp.assert((SELECT count(*)=100 FROM study.library_bindings b JOIN study.content_revisions r ON r.id=b.revision_id
 WHERE b.valid_to_seq IS NULL AND r.kind='question'),'seed contains exactly 100 currently published question identities');
DO $$ DECLARE r record; BEGIN
 FOR r IN SELECT * FROM study.current_topic_coverage WHERE eligible_questions>0 LOOP
  PERFORM pg_temp.assert(r.eligible_questions=20 AND r.question_deficit=0,'twenty questions / no deficit: '||r.title);
  PERFORM pg_temp.assert(r.theory_sections=1 AND r.distinct_families>0,'theory and family coverage: '||r.title);
 END LOOP;
 PERFORM pg_temp.assert((SELECT count(*)=5 FROM study.current_topic_coverage WHERE eligible_questions>0),'five covered assessed topics');
END $$;
SELECT pg_temp.assert((SELECT count(*)=20 FROM study.list_topic_content(
 (SELECT v::uuid FROM test_context WHERE k='euler_topic'),(SELECT v::bigint FROM test_context WHERE k='seed_seq'))),'Euler exact topic inventory = 20');
SELECT pg_temp.assert((SELECT count(*)=80 AND count(DISTINCT item_id)=80 FROM study.list_category_content(
 (SELECT v::uuid FROM test_context WHERE k='taxonomy'),(SELECT v::uuid FROM test_context WHERE k='math_node'),
 (SELECT v::bigint FROM test_context WHERE k='seed_seq'))),'Matemática descendants include four topics / 80 unique questions');
SELECT pg_temp.assert((SELECT count(*)=20 FROM study.list_category_content(
 (SELECT v::uuid FROM test_context WHERE k='taxonomy'),(SELECT v::uuid FROM test_context WHERE k='euler_node'),
 (SELECT v::bigint FROM test_context WHERE k='seed_seq'))),'deep Euler taxonomy branch = 20');
SELECT pg_temp.assert((SELECT count(*)=0 FROM study.list_category_content(
 (SELECT v::uuid FROM test_context WHERE k='taxonomy'),(SELECT v::uuid FROM test_context WHERE k='math_node'),
 (SELECT v::bigint FROM test_context WHERE k='seed_seq'),false)),'direct root category differs from descendant inventory');
SELECT pg_temp.assert((WITH RECURSIVE ancestors AS (
 SELECT id,parent_id,1 AS depth FROM study.taxonomy_nodes WHERE id=(SELECT v::uuid FROM test_context WHERE k='euler_node')
 AND release_id=(SELECT v::uuid FROM test_context WHERE k='taxonomy')
 UNION ALL SELECT n.id,n.parent_id,a.depth+1 FROM study.taxonomy_nodes n JOIN ancestors a ON n.id=a.parent_id
 WHERE n.release_id=(SELECT v::uuid FROM test_context WHERE k='taxonomy')) SELECT max(depth)>=5 FROM ancestors),'Euler has at least five hierarchy levels');
SELECT pg_temp.expect_error(format('SELECT * FROM study.list_topic_content(%L::uuid,%s)',
 (SELECT v FROM test_context WHERE k='euler_topic'),(SELECT committed_seq+1 FROM study.catalog_clock)), 'INVALID_CATALOG_SNAPSHOT');
SELECT pg_temp.expect_error(format('SELECT * FROM study.list_topic_content(%L::uuid,-1)',
 (SELECT v FROM test_context WHERE k='euler_topic')),'INVALID_CATALOG_SNAPSHOT');
SELECT pg_temp.expect_error(format('UPDATE study.content_revisions SET payload=payload||%L::jsonb WHERE id=%L::uuid',
 '{"explanation":"edited"}',(SELECT v FROM test_context WHERE k='euler_question')),'IMMUTABLE_PUBLISHED','55000');
SELECT pg_temp.expect_error(format('DELETE FROM study.content_alignments WHERE content_revision_id=%L::uuid',
 (SELECT v FROM test_context WHERE k='euler_question')),'DEPENDENCIES_SEALED','55000');
SELECT pg_temp.expect_error(format('UPDATE study.topic_revisions SET scope=scope||%L WHERE id=%L::uuid',
 ' changed',(SELECT v FROM test_context WHERE k='euler_topic')),'IMMUTABLE_PUBLISHED','55000');
SELECT pg_temp.expect_error(format('UPDATE study.taxonomy_nodes SET title=title||%L WHERE release_id=%L::uuid',
 ' changed',(SELECT v FROM test_context WHERE k='taxonomy')),'TREE_SEALED','55000');
SELECT pg_temp.expect_error('UPDATE study.curriculum_nodes SET title=title||'' changed'' WHERE release_id=(SELECT id FROM study.curriculum_releases WHERE status=''published'' LIMIT 1)', 'TREE_SEALED','55000');
SELECT pg_temp.expect_error(format('DELETE FROM study.content_sources WHERE content_revision_id=%L::uuid',
 (SELECT v FROM test_context WHERE k='euler_question')),'DEPENDENCIES_SEALED','55000');

-- Draft copies use a real seed envelope/dependencies, changing only the tested field.
CREATE FUNCTION pg_temp.clone_question(p_patch jsonb DEFAULT '{}',p_new_item boolean DEFAULT false) RETURNS uuid
LANGUAGE plpgsql AS $$ DECLARE old study.content_revisions%ROWTYPE; new_id uuid; item uuid; rev integer; BEGIN
 SELECT * INTO STRICT old FROM study.content_revisions WHERE id=(SELECT v::uuid FROM test_context WHERE k='euler_question');
 item:=old.item_id;
 IF p_new_item THEN INSERT INTO study.content_items(kind,origin) VALUES('question','ai_generated') RETURNING id INTO item; END IF;
 SELECT coalesce(max(revision_no),0)+1 INTO rev FROM study.content_revisions WHERE item_id=item;
 INSERT INTO study.content_revisions(item_id,kind,revision_no,payload,family_id,author_label,generation_metadata)
 VALUES(item,'question',rev,old.payload||p_patch,old.family_id,'rollback regression fixture','{"purpose":"test-only"}') RETURNING id INTO new_id;
 INSERT INTO study.content_alignments SELECT new_id,topic_revision_id,role,objective_keys FROM study.content_alignments WHERE content_revision_id=old.id;
 INSERT INTO study.content_sources SELECT new_id,source_revision_id,locator FROM study.content_sources WHERE content_revision_id=old.id;
 RETURN new_id;
END $$;
INSERT INTO test_context VALUES('bad_format',pg_temp.clone_question('{"format":"ESSAY"}')::text);
SELECT pg_temp.expect_error(format('SELECT study.record_local_validation(%L::uuid)',(SELECT v FROM test_context WHERE k='bad_format')),'UNSUPPORTED_QUESTION_FORMAT','23514');
INSERT INTO test_context VALUES('bad_objective',pg_temp.clone_question()::text);
UPDATE study.content_alignments SET objective_keys=ARRAY['nonexistent-objective'] WHERE content_revision_id=(SELECT v::uuid FROM test_context WHERE k='bad_objective') AND role='assesses';
SELECT pg_temp.expect_error(format('SELECT study.record_local_validation(%L::uuid)',(SELECT v FROM test_context WHERE k='bad_objective')),'OBJECTIVE_NOT_IN_TOPIC_CONTRACT','23514');
INSERT INTO test_context VALUES('bad_difficulty',pg_temp.clone_question('{"difficulty":6}')::text);
SELECT pg_temp.expect_error(format('SELECT study.validate_content(%L::uuid)',(SELECT v FROM test_context WHERE k='bad_difficulty')),'INVALID_QUESTION_ENVELOPE','23514');
INSERT INTO test_context VALUES('bad_mc_count',pg_temp.clone_question('{"format":"ABCD","options":[{"id":"a","text":"one"},{"id":"b","text":"two"}],"correct_option_id":"a","distractor_explanations":{"b":"wrong"}}')::text);
UPDATE study.content_revisions SET payload=payload-'correct_boolean' WHERE id=(SELECT v::uuid FROM test_context WHERE k='bad_mc_count');
SELECT pg_temp.expect_error(format('SELECT study.validate_content(%L::uuid)',(SELECT v FROM test_context WHERE k='bad_mc_count')),'INVALID_MC_OPTIONS','23514');
INSERT INTO test_context VALUES('duplicate_option_ids',pg_temp.clone_question('{"format":"ABCD","options":[{"id":"a","text":"one"},{"id":"a","text":"two"},{"id":"c","text":"three"},{"id":"d","text":"four"}],"correct_option_id":"a","distractor_explanations":{"c":"wrong c","d":"wrong d"}}')::text);
UPDATE study.content_revisions SET payload=payload-'correct_boolean' WHERE id=(SELECT v::uuid FROM test_context WHERE k='duplicate_option_ids');
SELECT pg_temp.expect_error(format('SELECT study.validate_content(%L::uuid)',(SELECT v FROM test_context WHERE k='duplicate_option_ids')),'INVALID_OPTION_ID_OR_TEXT','23514');
INSERT INTO test_context VALUES('ce_two_keys',pg_temp.clone_question('{"format":"CE","options":[],"correct_boolean":true,"correct_option_id":"a"}')::text);
SELECT pg_temp.expect_error(format('SELECT study.validate_content(%L::uuid)',(SELECT v FROM test_context WHERE k='ce_two_keys')),'INVALID_CE_KEY','23514');
INSERT INTO test_context VALUES('empty_assesses',pg_temp.clone_question()::text);
UPDATE study.content_alignments SET objective_keys='{}' WHERE content_revision_id=(SELECT v::uuid FROM test_context WHERE k='empty_assesses') AND role='assesses';
SELECT pg_temp.expect_error(format('SELECT study.validate_content(%L::uuid)',(SELECT v FROM test_context WHERE k='empty_assesses')),'ASSESSMENT_OBJECTIVES_REQUIRED','23514');
INSERT INTO test_context VALUES('missing_family',pg_temp.clone_question()::text);
UPDATE study.content_revisions SET family_id=NULL WHERE id=(SELECT v::uuid FROM test_context WHERE k='missing_family');
SELECT pg_temp.expect_error(format('SELECT study.validate_content(%L::uuid)',(SELECT v FROM test_context WHERE k='missing_family')),'QUESTION_FAMILY_REQUIRED','23514');
INSERT INTO test_context VALUES('stale_revision',pg_temp.clone_question()::text);
INSERT INTO test_context VALUES('stale_receipt',study.record_local_validation((SELECT v::uuid FROM test_context WHERE k='stale_revision'))::text);
UPDATE study.content_revisions SET payload=payload||'{"explanation":"Changed after validation: requires a fresh receipt."}' WHERE id=(SELECT v::uuid FROM test_context WHERE k='stale_revision');
SELECT pg_temp.expect_error(format('SELECT study.publish_content_revision(%L::uuid,%L::uuid,%L::uuid,%L)',
 (SELECT v FROM test_context WHERE k='stale_revision'),(SELECT v FROM test_context WHERE k='stale_receipt'),
 (SELECT v FROM test_context WHERE k='euler_question'),'test-stale-receipt'),'VALIDATION_RECEIPT_STALE');
SELECT pg_temp.expect_error(format('UPDATE study.validation_receipts SET dependency_hash=%L WHERE id=%L::uuid',
 'forged',(SELECT v FROM test_context WHERE k='stale_receipt')),'IMMUTABLE','55000');

-- A new version preserves old inventories, and cannot silently override a changed head.
INSERT INTO test_context VALUES('revision2',pg_temp.clone_question('{"explanation":"Regression revision: same tested concept and answer; wording clarified."}')::text);
INSERT INTO test_context VALUES('receipt2',study.record_local_validation((SELECT v::uuid FROM test_context WHERE k='revision2'))::text);
SELECT pg_temp.expect_error(format('SELECT study.publish_content_revision(%L::uuid,%L::uuid,NULL,%L)',
 (SELECT v FROM test_context WHERE k='revision2'),(SELECT v FROM test_context WHERE k='receipt2'),'test-cas-wrong-head'),'LIBRARY_HEAD_CONFLICT','40001');
INSERT INTO test_context VALUES('revision2_seq',study.publish_content_revision(
 (SELECT v::uuid FROM test_context WHERE k='revision2'),(SELECT v::uuid FROM test_context WHERE k='receipt2'),
 (SELECT v::uuid FROM test_context WHERE k='euler_question'),'test-revision2-publish')::text);
SELECT pg_temp.assert(study.publish_content_revision(
 (SELECT v::uuid FROM test_context WHERE k='revision2'),(SELECT v::uuid FROM test_context WHERE k='receipt2'),
 (SELECT v::uuid FROM test_context WHERE k='euler_question'),'test-revision2-publish')=(SELECT v::bigint FROM test_context WHERE k='revision2_seq'),'identical idempotent retry returns original publication');
SELECT pg_temp.assert((SELECT committed_seq=(SELECT v::bigint FROM test_context WHERE k='revision2_seq') FROM study.catalog_clock),'idempotent retry does not advance publication clock');
SELECT pg_temp.expect_error(format('SELECT study.publish_content_revision(%L::uuid,%L::uuid,NULL,%L)',
 (SELECT v FROM test_context WHERE k='revision2'),(SELECT v FROM test_context WHERE k='receipt2'),'test-revision2-publish'),'IDEMPOTENCY_CONFLICT');
SELECT pg_temp.assert(EXISTS(SELECT 1 FROM study.list_topic_content(
 (SELECT v::uuid FROM test_context WHERE k='euler_topic'),(SELECT v::bigint FROM test_context WHERE k='seed_seq'))
 WHERE revision_id=(SELECT v::uuid FROM test_context WHERE k='euler_question')),'old snapshot still exposes original revision');
SELECT pg_temp.assert(EXISTS(SELECT 1 FROM study.list_topic_content(
 (SELECT v::uuid FROM test_context WHERE k='euler_topic'),(SELECT v::bigint FROM test_context WHERE k='revision2_seq'))
 WHERE revision_id=(SELECT v::uuid FROM test_context WHERE k='revision2')),'new snapshot exposes replacement revision');
SELECT pg_temp.assert((SELECT count(*)=20 FROM study.list_topic_content(
 (SELECT v::uuid FROM test_context WHERE k='euler_topic'),(SELECT committed_seq FROM study.catalog_clock))),'new revision does not inflate stable question count');
SELECT pg_temp.assert(EXISTS(SELECT 1 FROM study.adoptions WHERE revision_id=(SELECT v::uuid FROM test_context WHERE k='euler_question') AND valid_to_seq IS NULL),'library revision does not silently upgrade subject adoption');

-- Grouping/root placements must not bypass exact curriculum-topic scope.
DO $$ DECLARE cloud_release uuid; cloud_root uuid; euler_release uuid; euler_root uuid; adoption uuid; BEGIN
 SELECT r.id INTO cloud_release FROM study.curriculum_releases r JOIN study.subjects s ON s.id=r.subject_id
 WHERE s.slug='cgu-infra' AND r.status='published' ORDER BY r.revision_no DESC LIMIT 1;
 SELECT id INTO cloud_root FROM study.curriculum_nodes WHERE release_id=cloud_release AND parent_id IS NULL AND topic_revision_id IS NULL LIMIT 1;
 SELECT r.id INTO euler_release FROM study.curriculum_releases r JOIN study.subjects s ON s.id=r.subject_id
 WHERE s.slug='matematica-discreta-demo' AND r.status='published' ORDER BY r.revision_no DESC LIMIT 1;
 SELECT id INTO euler_root FROM study.curriculum_nodes WHERE release_id=euler_release AND parent_id IS NULL AND topic_revision_id IS NULL LIMIT 1;
 PERFORM pg_temp.assert(cloud_root IS NOT NULL AND euler_root IS NOT NULL,'both grouping roots resolved for adoption scope regression');
 PERFORM pg_temp.expect_error(format('SELECT study.adopt_content(%L::uuid,%L::uuid,%L::jsonb,%L,NULL)',
  cloud_release,(SELECT v FROM test_context WHERE k='revision2'),jsonb_build_array(jsonb_build_object('node_id',cloud_root,'purpose','general')),
  'Unrelated Euler content cannot enter the cloud curriculum through its root.'),'ADOPTION_CONTENT_OUTSIDE_CURRICULUM','23514');
 adoption:=study.adopt_content(euler_release,(SELECT v::uuid FROM test_context WHERE k='revision2'),
  jsonb_build_array(jsonb_build_object('node_id',euler_root,'purpose','general')),
  'Relevant Euler content may appear in general practice at its own curriculum root.',
  (SELECT v::uuid FROM test_context WHERE k='euler_question'));
 PERFORM pg_temp.assert(EXISTS(SELECT 1 FROM study.adoptions WHERE id=adoption AND revision_id=(SELECT v::uuid FROM test_context WHERE k='revision2') AND valid_to_seq IS NULL),
  'valid general root adoption upgrades only the explicitly selected subject binding');
 PERFORM pg_temp.assert(EXISTS(SELECT 1 FROM study.adoption_placements WHERE adoption_id=adoption AND node_id=euler_root AND purpose='general'),
  'valid general practice placement can target a grouping root');
END $$;

-- Extra prerequisite relationship must not classify a cloud question as mathematics.
INSERT INTO test_context VALUES('cloud_revision',(
 SELECT r.id::text FROM study.content_revisions r JOIN study.library_bindings b ON b.revision_id=r.id
 JOIN study.content_alignments a ON a.content_revision_id=r.id AND a.role='assesses'
 JOIN study.topic_revisions tr ON tr.id=a.topic_revision_id JOIN study.topics t ON t.id=tr.topic_id
 WHERE t.slug='modelos-servico-nuvem' AND r.kind='question' AND b.valid_to_seq IS NULL ORDER BY r.item_id LIMIT 1));
DO $$ DECLARE old study.content_revisions%ROWTYPE; new_id uuid; receipt uuid; rev integer; BEGIN
 SELECT * INTO STRICT old FROM study.content_revisions WHERE id=(SELECT v::uuid FROM test_context WHERE k='cloud_revision');
 SELECT max(revision_no)+1 INTO rev FROM study.content_revisions WHERE item_id=old.item_id;
 INSERT INTO study.content_revisions(item_id,kind,revision_no,payload,family_id,author_label)
 VALUES(old.item_id,'question',rev,old.payload,old.family_id,'rollback requires-only regression') RETURNING id INTO new_id;
 INSERT INTO study.content_alignments SELECT new_id,topic_revision_id,role,objective_keys FROM study.content_alignments WHERE content_revision_id=old.id;
 INSERT INTO study.content_alignments VALUES(new_id,(SELECT v::uuid FROM test_context WHERE k='euler_topic'),'requires','{}');
 INSERT INTO study.content_sources SELECT new_id,source_revision_id,locator FROM study.content_sources WHERE content_revision_id=old.id;
 receipt:=study.record_local_validation(new_id);
 PERFORM study.publish_content_revision(new_id,receipt,old.id,'test-requires-only-cloud');
 INSERT INTO test_context VALUES('cloud_requires_revision',new_id::text);
END $$;
SELECT pg_temp.assert((SELECT count(*)=80 FROM study.list_category_content(
 (SELECT v::uuid FROM test_context WHERE k='taxonomy'),(SELECT v::uuid FROM test_context WHERE k='math_node'),
 (SELECT committed_seq FROM study.catalog_clock))),'requires-only mathematics link does not enter assessed category inventory');
SELECT pg_temp.assert((SELECT count(*)=20 FROM study.list_topic_content((SELECT v::uuid FROM test_context WHERE k='euler_topic'),
 (SELECT committed_seq FROM study.catalog_clock))),'requires-only link does not satisfy twenty-question assessed coverage');
SELECT pg_temp.assert((SELECT count(*)=1 FROM study.list_topic_content((SELECT v::uuid FROM test_context WHERE k='euler_topic'),
 (SELECT committed_seq FROM study.catalog_clock),'question','requires') WHERE revision_id=(SELECT v::uuid FROM test_context WHERE k='cloud_requires_revision')),'requires role remains independently inspectable');

-- The same topic classified into two Math branches still has only twenty items.
DO $$ DECLARE extra uuid; BEGIN
 SELECT id INTO extra FROM study.taxonomy_nodes WHERE release_id=(SELECT v::uuid FROM test_context WHERE k='taxonomy')
 AND title='Cálculo' LIMIT 1;
 PERFORM pg_temp.assert(extra IS NOT NULL,'second Math descendant available for dedup regression');
 PERFORM study.classify_topic((SELECT v::uuid FROM test_context WHERE k='taxonomy'),extra,
  (SELECT v::uuid FROM test_context WHERE k='euler_topic'),'Regression-only secondary membership; rolled back.');
 PERFORM pg_temp.assert((SELECT count(*)=80 AND count(DISTINCT item_id)=80 FROM study.list_category_content(
  (SELECT v::uuid FROM test_context WHERE k='taxonomy'),(SELECT v::uuid FROM test_context WHERE k='math_node'),
  (SELECT committed_seq FROM study.catalog_clock))),'multiple descendant classifications do not duplicate Math questions');
END $$;

-- Cycles are tested on drafts, so failure does not conflate cycle and seal checks.
DO $$ DECLARE rel uuid; root uuid; child uuid; BEGIN
 INSERT INTO study.taxonomy_releases(revision_no,title) SELECT max(revision_no)+1,'test draft taxonomy' FROM study.taxonomy_releases RETURNING id INTO rel;
 INSERT INTO study.taxonomy_nodes(release_id,slug,title) VALUES(rel,'test-root','root') RETURNING id INTO root;
 INSERT INTO study.taxonomy_nodes(release_id,parent_id,slug,title) VALUES(rel,root,'test-child','child') RETURNING id INTO child;
 PERFORM pg_temp.expect_error(format('UPDATE study.taxonomy_nodes SET parent_id=%L::uuid WHERE release_id=%L::uuid AND id=%L::uuid',child,rel,root),'TREE_CYCLE','23514');
 PERFORM pg_temp.expect_error(format('UPDATE study.taxonomy_nodes SET parent_id=%L::uuid WHERE release_id=%L::uuid AND id=%L::uuid',gen_random_uuid(),rel,child),'violates foreign key constraint','23503');
END $$;
DO $$ DECLARE rel uuid; root uuid; child uuid; subj uuid; BEGIN
 SELECT id INTO subj FROM study.subjects ORDER BY id LIMIT 1;
 INSERT INTO study.curriculum_releases(subject_id,revision_no,title) SELECT subj,coalesce(max(revision_no),0)+1,'test draft curriculum' FROM study.curriculum_releases WHERE subject_id=subj RETURNING id INTO rel;
 INSERT INTO study.curriculum_nodes(release_id,title) VALUES(rel,'root') RETURNING id INTO root;
 INSERT INTO study.curriculum_nodes(release_id,parent_id,title) VALUES(rel,root,'child') RETURNING id INTO child;
 PERFORM pg_temp.expect_error(format('UPDATE study.curriculum_nodes SET parent_id=%L::uuid WHERE release_id=%L::uuid AND id=%L::uuid',child,rel,root),'TREE_CYCLE','23514');
 INSERT INTO study.curriculum_prerequisites VALUES(rel,child,root,'test requirement');
 PERFORM pg_temp.expect_error(format('INSERT INTO study.curriculum_prerequisites VALUES(%L::uuid,%L::uuid,%L::uuid,%L)',rel,root,child,'cycle'),'TREE_CYCLE','23514');
END $$;

-- One statement can forward-reference another inserted row. Test the cycle,
-- not a missing parent, and retain a separate legitimate root in each release.
DO $$ DECLARE rel uuid; root uuid:=gen_random_uuid(); a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); BEGIN
 INSERT INTO study.taxonomy_releases(revision_no,title) SELECT max(revision_no)+1,'multirow cycle taxonomy' FROM study.taxonomy_releases RETURNING id INTO rel;
 PERFORM pg_temp.expect_error(format('INSERT INTO study.taxonomy_nodes(release_id,id,parent_id,slug,title) VALUES(%L::uuid,%L::uuid,NULL,%L,%L),(%L::uuid,%L::uuid,%L::uuid,%L,%L),(%L::uuid,%L::uuid,%L::uuid,%L,%L)',
  rel,root,'forward-root','root',rel,a,b,'forward-a','A',rel,b,a,'forward-b','B'),'TREE_CYCLE','23514');
END $$;
DO $$ DECLARE rel uuid; subj uuid; root uuid:=gen_random_uuid(); a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); BEGIN
 SELECT id INTO subj FROM study.subjects ORDER BY id LIMIT 1;
 INSERT INTO study.curriculum_releases(subject_id,revision_no,title) SELECT subj,coalesce(max(revision_no),0)+1,'multirow cycle curriculum' FROM study.curriculum_releases WHERE subject_id=subj RETURNING id INTO rel;
 PERFORM pg_temp.expect_error(format('INSERT INTO study.curriculum_nodes(release_id,id,parent_id,title) VALUES(%L::uuid,%L::uuid,NULL,%L),(%L::uuid,%L::uuid,%L::uuid,%L),(%L::uuid,%L::uuid,%L::uuid,%L)',
  rel,root,'root',rel,a,b,'A',rel,b,a,'B'),'TREE_CYCLE','23514');
END $$;

-- Exercise real role execution, not only has_*_privilege metadata.
SET LOCAL ROLE anon;
SELECT pg_temp.expect_error('SELECT count(*) FROM study.content_revisions','permission denied','42501');
SELECT pg_temp.expect_error('SELECT * FROM study.list_topic_content(gen_random_uuid(),0)','permission denied','42501');
RESET ROLE;
SET LOCAL ROLE authenticated;
SELECT pg_temp.expect_error('SELECT count(*) FROM study.content_revisions','permission denied','42501');
SELECT pg_temp.expect_error('SELECT study.publish_topic_revision(gen_random_uuid())','permission denied','42501');
RESET ROLE;
SET LOCAL ROLE service_role;
SELECT pg_temp.assert((SELECT count(*)=100 FROM study.library_bindings b JOIN study.content_revisions r ON r.id=b.revision_id
 WHERE b.valid_to_seq IS NULL AND r.kind='question'),'service role can read backend inventory');
SELECT pg_temp.expect_error(format('UPDATE study.content_revisions SET status=%L WHERE id=%L::uuid',
 'published',(SELECT v FROM test_context WHERE k='bad_format')),'permission denied','42501');
SELECT pg_temp.expect_error('UPDATE study.catalog_clock SET committed_seq=999999','permission denied','42501');
SELECT pg_temp.expect_error(format('UPDATE study.content_revisions SET payload=payload||%L::jsonb WHERE id=%L::uuid',
 '{"explanation":"attempted mutation"}',(SELECT v FROM test_context WHERE k='revision2')),'IMMUTABLE_PUBLISHED','55000');
-- Successful staging uses the real backend role. A deliberate subtransaction
-- rollback preserves the seed count while retaining evidence that all grants work.
DO $$ DECLARE template study.content_revisions%ROWTYPE; item uuid; revision uuid; receipt uuid; seq bigint; BEGIN
 BEGIN
  SELECT * INTO STRICT template FROM study.content_revisions WHERE id=(SELECT v::uuid FROM test_context WHERE k='euler_question');
  INSERT INTO study.content_items(kind,origin) VALUES('question','ai_generated') RETURNING id INTO item;
  INSERT INTO study.content_revisions(item_id,kind,revision_no,payload,family_id,author_label,generation_metadata)
  VALUES(item,'question',1,template.payload,template.family_id,'service ACL regression','{"purpose":"rollback-only"}') RETURNING id INTO revision;
  INSERT INTO study.content_alignments SELECT revision,topic_revision_id,role,objective_keys FROM study.content_alignments WHERE content_revision_id=template.id;
  INSERT INTO study.content_sources SELECT revision,source_revision_id,locator FROM study.content_sources WHERE content_revision_id=template.id;
  receipt:=study.record_local_validation(revision);
  seq:=study.publish_content_revision(revision,receipt,NULL,'service-role-stage-publish-test');
  PERFORM pg_temp.assert(EXISTS(SELECT 1 FROM study.library_bindings WHERE item_id=item AND revision_id=revision AND valid_from_seq=seq AND valid_to_seq IS NULL),'service role stages, validates and publishes a question through authorized functions');
  PERFORM pg_temp.assert(EXISTS(SELECT 1 FROM study.validation_receipts WHERE id=receipt AND structural_status='passed' AND semantic_status='not_run'),'service publication records truthful structural-only receipt');
  PERFORM pg_temp.assert((SELECT payload_hash=study.hash_json(payload) FROM study.content_revisions WHERE id=revision),'service draft insert evaluates generated hash under real function grants');
  RAISE EXCEPTION 'ROLLBACK_SUCCESSFUL_ACL_TEST' USING ERRCODE='P7777';
 EXCEPTION WHEN SQLSTATE 'P7777' THEN NULL;
 END;
END $$;
RESET ROLE;
SELECT pg_temp.assert((SELECT count(*)=100 FROM study.library_bindings b JOIN study.content_revisions r ON r.id=b.revision_id
 WHERE b.valid_to_seq IS NULL AND r.kind='question'),'all regression mutations preserve unique current question count');
ROLLBACK;
\echo 'Foundation regression checks passed; transactional fixtures/publications rolled back.'
