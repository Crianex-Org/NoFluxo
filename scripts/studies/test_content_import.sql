-- Importer tests (plan 2026-10-15 section 8.1). SCRATCH DATABASES ONLY: it refuses unless the database is named
-- study_scratch_* AND study_ops.scratch_marker exists (created by rehearse_*.sh / CI, never by the apply bundle) and it
-- replaces study._cgu_subject_id()/_cgu_blueprint_hash() with synthetic values via CREATE OR REPLACE.
-- Everything runs in ONE transaction that is rolled back; the bundle is synthetic (never CGU content).
--   psql -X -v ON_ERROR_STOP=1 "$SCRATCH_URL" -f scripts/studies/test_content_import.sql
\set ON_ERROR_STOP on
\pset pager off
SELECT (to_regclass('study_ops.scratch_marker') IS NOT NULL AND current_database() LIKE 'study\_scratch\_%') AS scratch_ok \gset
\if :scratch_ok
\else
\echo 'REFUSED: test_content_import.sql runs only in a scratch database (database not named study_scratch_* or study_ops.scratch_marker missing).'
SELECT (CASE WHEN false THEN '0' ELSE 'TEST_REQUIRES_SCRATCH_MARKER' END)::int;
\endif

BEGIN;
CREATE FUNCTION pg_temp.assert(p_ok boolean,p_label text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
 IF p_ok IS DISTINCT FROM true THEN RAISE EXCEPTION 'ASSERTION FAILED: %',p_label; END IF;
 RAISE NOTICE 'PASS: %',p_label;
END $$;
CREATE FUNCTION pg_temp.expect_error(p_sql text,p_message text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE caught boolean:=false; actual text;
BEGIN
 BEGIN
  EXECUTE p_sql;
 EXCEPTION WHEN OTHERS THEN
  GET STACKED DIAGNOSTICS actual=MESSAGE_TEXT;
  IF position(p_message IN actual)=0 THEN RAISE EXCEPTION 'Wrong failure for [%]: expected [%] got [%]',p_sql,p_message,actual; END IF;
  caught:=true;
 END;
 IF NOT caught THEN RAISE EXCEPTION 'Expected rejection [%]: %',p_message,p_sql; END IF;
 RAISE NOTICE 'PASS rejection: %',p_message;
END $$;
CREATE FUNCTION pg_temp.run_import(p_mode text) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE m jsonb; s text;
BEGIN
 SELECT manifest,sha INTO m,s FROM synthetic_manifest;
 RETURN study.import_content_bundle(s,m,p_mode);
END $$;
CREATE FUNCTION pg_temp.stg_merge(p_entity text,p_ordinal int,p_patch jsonb) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
 UPDATE study_bundle_staging SET doc=doc||p_patch WHERE entity=p_entity AND ordinal=p_ordinal;
 IF NOT FOUND THEN RAISE EXCEPTION 'stg_merge: no staging row %/%',p_entity,p_ordinal; END IF;
END $$;

-- 1. chain verification with the REAL constants (marker table hidden for this check only) ---------------------
SAVEPOINT chain;
DROP TABLE study_ops.scratch_marker;
SELECT pg_temp.assert((study_ops.verify_chain('full')->>'status')='ok','verify_chain(full) passes with the real CGU constants');
ROLLBACK TO chain;
SELECT pg_temp.assert((study_ops.verify_chain('full')->>'scratch')='true','scratch marker is recognized by verify_chain');

-- 1b. verify_chain detects drift (each change is rolled back)
SAVEPOINT chain;
CREATE FUNCTION study._zz_exposed() RETURNS int LANGUAGE sql AS 'select 1';
SELECT pg_temp.expect_error($$SELECT study_ops.verify_chain('full')$$,'function_executable:public:study._zz_exposed');
SELECT pg_temp.assert((study_ops.verify_chain('pre_hardening')->>'status')='ok','pre_hardening skips the study function check (study_ops only)');
ROLLBACK TO chain;
SAVEPOINT chain;
CREATE FUNCTION study._zz_anon() RETURNS int LANGUAGE sql AS 'select 1';
REVOKE EXECUTE ON FUNCTION study._zz_anon() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION study._zz_anon() TO anon;
SELECT pg_temp.expect_error($$SELECT study_ops.verify_chain('full')$$,'function_executable:anon:study._zz_anon');
ROLLBACK TO chain;
SAVEPOINT chain;
GRANT EXECUTE ON FUNCTION study.import_content_bundle(text,jsonb,text) TO service_role;
SELECT pg_temp.expect_error($$SELECT study_ops.verify_chain('full')$$,'function_executable:service_role:study.import_content_bundle(text,jsonb,text)');
ROLLBACK TO chain;
SAVEPOINT chain;
GRANT EXECUTE ON FUNCTION study.verify_content_import(text) TO service_role;
SELECT pg_temp.expect_error($$SELECT study_ops.verify_chain('full')$$,'function_executable:service_role:study.verify_content_import(text)');
ROLLBACK TO chain;
SAVEPOINT chain;
GRANT EXECUTE ON FUNCTION study.record_agent_validation(uuid,uuid) TO service_role;
SELECT pg_temp.expect_error($$SELECT study_ops.verify_chain('full')$$,'function_executable:service_role:study.record_agent_validation(uuid,uuid)');
ROLLBACK TO chain;
SELECT pg_temp.assert((study_ops.verify_chain('full')->>'status')='ok','verify_chain(full) sees the importer, verifier and receipt writer as not executable by service_role');
SAVEPOINT chain;
ALTER TABLE study.comments DISABLE ROW LEVEL SECURITY;
SELECT pg_temp.expect_error($$SELECT study_ops.verify_chain('full')$$,'rls_disabled:comments');
SELECT pg_temp.expect_error($$SELECT study_ops.verify_chain('pre_hardening')$$,'rls_disabled:comments');
ROLLBACK TO chain;
SAVEPOINT chain;
ALTER TABLE study.adoption_versions DISABLE ROW LEVEL SECURITY;
SELECT pg_temp.expect_error($$SELECT study_ops.verify_chain('full')$$,'rls_disabled:adoption_versions');
SELECT pg_temp.assert((study_ops.verify_chain('pre_hardening')->>'status')='ok','pre_hardening exempts exactly the three 0006 tables');
ROLLBACK TO chain;
SAVEPOINT chain;
CREATE OR REPLACE FUNCTION study.adopt_content(p_release_id uuid,p_revision_id uuid,p_placements jsonb,p_rationale text,p_expected_revision_id uuid DEFAULT NULL) RETURNS uuid
 LANGUAGE sql SECURITY DEFINER SET search_path='' AS 'select null::uuid';
SELECT pg_temp.expect_error($$SELECT study_ops.verify_chain('full')$$,'adopt_content_body');
ROLLBACK TO chain;
SAVEPOINT chain;
ALTER TABLE study.telemetry_daily DROP CONSTRAINT telemetry_daily_section_check;
ALTER TABLE study.telemetry_daily ADD CONSTRAINT telemetry_daily_section_check CHECK (section IN ('auth','history'));
SELECT pg_temp.expect_error($$SELECT study_ops.verify_chain('full')$$,'telemetry_daily_section_check');
ROLLBACK TO chain;
SAVEPOINT chain;
UPDATE study_ops.baseline SET vector_schema='extensions';
SELECT pg_temp.expect_error($$SELECT study_ops.verify_chain('full')$$,'vector_schema_moved');
ROLLBACK TO chain;
SAVEPOINT chain;
UPDATE study_ops.baseline SET vector_schema=NULL;
SELECT pg_temp.expect_error($$SELECT study_ops.verify_chain('full')$$,'vector_baseline_missing_or_stale');
ROLLBACK TO chain;

-- 2. pure builders --------------------------------------------------------------------------------------------
SELECT pg_temp.assert(study.bundle_projection('subject','{"id":"00000000-0000-0000-0000-000000000001","slug":"s","title":"t","kind":"concurso","context":{"a":1,"bundle_sha256":"x"},"extra":1}'::jsonb)
  = '{"id":"00000000-0000-0000-0000-000000000001","slug":"s","title":"t","kind":"concurso","context":{"a":1}}'::jsonb,'subject projection drops context.bundle_sha256 and unknown columns');
SELECT pg_temp.assert(NOT (study.bundle_projection('curriculum_release','{"id":"00000000-0000-0000-0000-000000000001","title":"t","source_revision_id":null,"revision_no":1,"status":"published","subject_id":"00000000-0000-0000-0000-000000000002"}'::jsonb) ? 'revision_no'),
  'curriculum_release projection drops revision_no/status/subject_id');
SELECT pg_temp.assert(study.bundle_projection('source','{"id":"00000000-0000-0000-0000-000000000001","source_key":"k","title":"t","kind":"law"}'::jsonb)->'url'='null'::jsonb,'missing nullable field projects as JSON null');
SELECT pg_temp.expect_error($$SELECT study.bundle_projection('nope','{}'::jsonb)$$,'BUNDLE_UNKNOWN_ENTITY');
SELECT pg_temp.expect_error($$SELECT study.content_review_doc('{}'::jsonb,'question',NULL,'ai_generated',NULL,'a','{}'::jsonb,'[{"topic_revision_id":"x","contract_hash":"h","role":"primary","objective_keys":[],"extra":1}]'::jsonb,'[]'::jsonb)$$,'STUDY_REVIEW_DOC_SHAPE');
SELECT pg_temp.expect_error($$SELECT study.content_review_doc('{}'::jsonb,'question',NULL,'ai_generated',NULL,'a','{}'::jsonb,'[]'::jsonb,'[{"source_revision_id":"x","checksum":"c","locator":"l","valid_from_seq":1}]'::jsonb)$$,'STUDY_REVIEW_DOC_SHAPE');
SELECT pg_temp.assert(
  study.content_review_doc('{"stem":"s"}'::jsonb,'question',NULL,'ai_generated',NULL,'a','{}'::jsonb,
    '[{"topic_revision_id":"b","contract_hash":"h","role":"primary","objective_keys":["k"]},{"topic_revision_id":"a","contract_hash":"h","role":"assesses","objective_keys":["k"]}]'::jsonb,
    '[{"source_revision_id":"z","checksum":"c","locator":"l"},{"source_revision_id":"a","checksum":"c","locator":"l"}]'::jsonb)
  = study.content_review_doc('{"stem":"s"}'::jsonb,'question',NULL,'ai_generated',NULL,'a','{}'::jsonb,
    '[{"topic_revision_id":"a","contract_hash":"h","role":"assesses","objective_keys":["k"]},{"topic_revision_id":"b","contract_hash":"h","role":"primary","objective_keys":["k"]}]'::jsonb,
    '[{"source_revision_id":"a","checksum":"c","locator":"l"},{"source_revision_id":"z","checksum":"c","locator":"l"}]'::jsonb),
  'content_review_doc orders alignments and sources deterministically');
SELECT pg_temp.assert(study._uuid_v5('6ba7b811-9dad-11d1-80b4-00c04fd430c8','https://nofluxo.crianex.com/study/cgu-prod-review-20261015')
  = study._uuid_v5('6ba7b811-9dad-11d1-80b4-00c04fd430c8','https://nofluxo.crianex.com/study/cgu-prod-review-20261015'),'uuid v5 is deterministic');
SELECT pg_temp.assert(study._uuid_v5('6ba7b811-9dad-11d1-80b4-00c04fd430c8','www.example.org')='abe19220-c90c-5288-b33a-58772250d428','uuid v5 matches the Python uuid5 reference value (url namespace, www.example.org)');

-- 3. synthetic bundle ------------------------------------------------------------------------------------------
\ir ci/synthetic_staging.sql
-- 3a. Placeholder runs are refused by their OWN fields, whatever the manifest says. This runs BEFORE the synthetic constants are
--     pinned, so verify_chain sees the real CGU constants exactly as in production. Each case strips the manifest flags
--     (bundle_kind / unvalidated_dry), edits the staged review_run and recomputes the manifest sha; without the marker the
--     importer refuses, with it the same bundle gets past that gate (and stops later, at the pinned CGU blueprint).
SAVEPOINT s;
UPDATE synthetic_manifest SET manifest=manifest-'bundle_kind'-'unvalidated_dry';
SELECT pg_temp.stg_merge('review_run',1,'{"model_resolved":"none"}');
SELECT pg_temp.syn_rebuild();
SAVEPOINT m;
DROP TABLE study_ops.scratch_marker;
SELECT pg_temp.expect_error($$SELECT pg_temp.run_import('dry_run')$$,'STUDY_IMPORT_UNVALIDATED_BUNDLE_REFUSED (review_run)');
ROLLBACK TO m;
SELECT pg_temp.expect_error($$SELECT pg_temp.run_import('dry_run')$$,'BUNDLE_BLUEPRINT_HASH_MISMATCH');
ROLLBACK TO s;
SAVEPOINT s;
UPDATE synthetic_manifest SET manifest=manifest-'bundle_kind'-'unvalidated_dry';
SELECT pg_temp.stg_merge('review_run',1,'{"rubric_version":"UNVALIDATED-DRY-REHEARSAL"}');
SELECT pg_temp.syn_rebuild();
DROP TABLE study_ops.scratch_marker;
SELECT pg_temp.expect_error($$SELECT pg_temp.run_import('dry_run')$$,'STUDY_IMPORT_UNVALIDATED_BUNDLE_REFUSED (review_run)');
ROLLBACK TO s;
SAVEPOINT s;
UPDATE synthetic_manifest SET manifest=manifest-'bundle_kind'-'unvalidated_dry';
SELECT pg_temp.stg_merge('review_run',1,'{"summary":{"unvalidated_dry":true}}');
SELECT pg_temp.syn_rebuild();
DROP TABLE study_ops.scratch_marker;
SELECT pg_temp.expect_error($$SELECT pg_temp.run_import('dry_run')$$,'STUDY_IMPORT_UNVALIDATED_BUNDLE_REFUSED (review_run)');
ROLLBACK TO s;
SELECT pg_temp.syn_pin();
SELECT pg_temp.assert((SELECT count(*)=20 FROM (SELECT DISTINCT entity FROM study_bundle_staging) x),'synthetic bundle covers all 20 entities');
SELECT pg_temp.assert((SELECT count(*)=0 FROM study.content_imports),'no import exists yet');

-- 3b. synthetic / unvalidated bundles are refused without the scratch marker; verify_chain skips the helper
--     literals ONLY with the marker (both branches)
SAVEPOINT s;
DROP TABLE study_ops.scratch_marker;
SELECT pg_temp.expect_error($$SELECT pg_temp.run_import('dry_run')$$,'STUDY_IMPORT_UNVALIDATED_BUNDLE_REFUSED');
SELECT pg_temp.expect_error($$SELECT study_ops.verify_chain('full')$$,'cgu_subject_id');
ROLLBACK TO s;
SAVEPOINT s;
UPDATE synthetic_manifest SET manifest=(manifest-'bundle_kind')||'{"unvalidated_dry":true}'::jsonb;
SELECT pg_temp.syn_rebuild();
DROP TABLE study_ops.scratch_marker;
SELECT pg_temp.expect_error($$SELECT pg_temp.run_import('dry_run')$$,'STUDY_IMPORT_UNVALIDATED_BUNDLE_REFUSED');
ROLLBACK TO s;
SAVEPOINT s;
UPDATE synthetic_manifest SET manifest=(manifest-'bundle_kind')||'{"bundle_kind":"UNVALIDATED_DRY_NOT_FOR_PRODUCTION"}'::jsonb;
SELECT pg_temp.syn_rebuild();
DROP TABLE study_ops.scratch_marker;
SELECT pg_temp.expect_error($$SELECT pg_temp.run_import('dry_run')$$,'STUDY_IMPORT_UNVALIDATED_BUNDLE_REFUSED');
ROLLBACK TO s;
SELECT pg_temp.assert((study_ops.verify_chain('full')->>'status')='ok','with the marker, verify_chain tolerates the synthetic helper constants');
SAVEPOINT s;
DROP TABLE study_ops.scratch_marker;
SELECT pg_temp.expect_error($$SELECT study_ops.verify_chain('full')$$,'cgu_blueprint_hash');
ROLLBACK TO s;

-- 4. step-0 refusals ----------------------------------------------------------------------------------------------
SELECT pg_temp.expect_error($$SELECT pg_temp.run_import('maybe')$$,'STUDY_IMPORT_INVALID_MODE');
SAVEPOINT s;
SELECT set_config('study.environment','local',true);
SELECT pg_temp.expect_error($$SELECT pg_temp.run_import('dry_run')$$,'STUDY_IMPORT_ENVIRONMENT_MUST_BE_UNSET');
ROLLBACK TO s;
SAVEPOINT s;
INSERT INTO study.editorial_runtime(singleton,environment,project_id) VALUES(true,'local','nofluxo-studies-local-20261012');
SELECT pg_temp.expect_error($$SELECT pg_temp.run_import('dry_run')$$,'STUDY_IMPORT_REFUSED_LOCAL_RUNTIME');
ROLLBACK TO s;
SELECT pg_temp.expect_error($$SELECT study.import_content_bundle(repeat('0',64),(SELECT manifest FROM synthetic_manifest),'dry_run')$$,'STUDY_IMPORT_MANIFEST_HASH_MISMATCH');
SAVEPOINT s;
DROP TABLE pg_temp.study_bundle_staging;
SELECT pg_temp.expect_error($$SELECT pg_temp.run_import('dry_run')$$,'STUDY_IMPORT_STAGING_MISSING');
ROLLBACK TO s;

-- 5. staging tampering and bundle-shape refusals --------------------------------------------------------------------------
SAVEPOINT s;
SELECT pg_temp.stg_merge('content_revision',1,'{"payload":{"stem":"tampered","format":"CE"}}');
SELECT pg_temp.expect_error($$SELECT pg_temp.run_import('dry_run')$$,'BUNDLE_STAGING_MISMATCH content_revision');
ROLLBACK TO s;
SAVEPOINT s;
INSERT INTO study_bundle_staging VALUES('mystery',1,'{}');
SELECT pg_temp.expect_error($$SELECT pg_temp.run_import('dry_run')$$,'BUNDLE_UNKNOWN_ENTITY mystery');
ROLLBACK TO s;
SAVEPOINT s;
SELECT pg_temp.stg_merge('source',1,'{"surprise":true}');
SELECT pg_temp.expect_error($$SELECT pg_temp.run_import('dry_run')$$,'BUNDLE_UNKNOWN_FIELD source surprise');
ROLLBACK TO s;
SAVEPOINT s;
SELECT pg_temp.stg_merge('curriculum_release',1,'{"revision_no":2}');
SELECT pg_temp.syn_rebuild();
SELECT pg_temp.expect_error($$SELECT pg_temp.run_import('dry_run')$$,'BUNDLE_RELEASE_REVISION_NO_MUST_BE_1');
ROLLBACK TO s;
SAVEPOINT s;
SELECT pg_temp.stg_merge('subject',1,'{"id":"11111111-1111-1111-1111-111111111111"}');
SELECT pg_temp.syn_rebuild();
SELECT pg_temp.expect_error($$SELECT pg_temp.run_import('dry_run')$$,'BUNDLE_SUBJECT_NOT_PINNED_CGU');
ROLLBACK TO s;
SAVEPOINT s;
UPDATE synthetic_manifest SET manifest=jsonb_set(manifest,'{blueprint,duration_seconds}','7200');
SELECT pg_temp.syn_rebuild();
SELECT pg_temp.expect_error($$SELECT pg_temp.run_import('dry_run')$$,'BUNDLE_BLUEPRINT_HASH_MISMATCH');
ROLLBACK TO s;
SAVEPOINT s;
UPDATE synthetic_manifest SET manifest=jsonb_set(manifest,'{blueprint,groups,0,count}','7');
SELECT pg_temp.syn_rebuild(); SELECT pg_temp.syn_pin();
SELECT pg_temp.expect_error($$SELECT pg_temp.run_import('dry_run')$$,'BUNDLE_COVERAGE_GATE_FAILED');
ROLLBACK TO s;
SAVEPOINT s;
DELETE FROM study_bundle_staging WHERE entity='vector' AND ordinal=1;
SELECT pg_temp.syn_rebuild();
SELECT pg_temp.expect_error($$SELECT pg_temp.run_import('dry_run')$$,'BUNDLE_VECTOR_MISSING');
ROLLBACK TO s;
SAVEPOINT s;
INSERT INTO study_bundle_staging SELECT 'vector',2000,jsonb_build_object('text_hash',repeat('f',64),'embedding_text',doc->>'embedding_text') FROM study_bundle_staging WHERE entity='vector' AND ordinal=1;
SELECT pg_temp.syn_rebuild();
SELECT pg_temp.expect_error($$SELECT pg_temp.run_import('dry_run')$$,'BUNDLE_PROJECTION_MISMATCH vector');
ROLLBACK TO s;
SAVEPOINT s;
SELECT pg_temp.stg_merge('review_run',1,'{"fixed_items":0}');
SELECT pg_temp.syn_rebuild();
SELECT pg_temp.expect_error($$SELECT pg_temp.run_import('dry_run')$$,'BUNDLE_RUN_COUNTS_MISMATCH');
ROLLBACK TO s;
SAVEPOINT s;
SELECT pg_temp.stg_merge('verdict',1,jsonb_build_object('review_hash',repeat('0',64)));
SELECT pg_temp.syn_rebuild();
SELECT pg_temp.expect_error($$SELECT pg_temp.run_import('dry_run')$$,'AGENT_VERDICT_STALE');
ROLLBACK TO s;
SAVEPOINT s;
SELECT pg_temp.stg_merge('verdict',(SELECT ordinal FROM study_bundle_staging WHERE entity='verdict' AND doc->>'lineage'='replacement' LIMIT 1),'{"human_key_review":"not_required"}');
SELECT pg_temp.syn_rebuild();
SELECT pg_temp.expect_error($$SELECT pg_temp.run_import('dry_run')$$,'agent_verdict_replacement_human');
ROLLBACK TO s;
SAVEPOINT s;
SELECT pg_temp.stg_merge('review_run',1,'{"human_rule_version":"key-review-v2"}');
SELECT pg_temp.syn_rebuild();
SELECT pg_temp.expect_error($$SELECT pg_temp.run_import('dry_run')$$,'agent_review_runs_human_rule_version_check');
ROLLBACK TO s;
SAVEPOINT s;
SELECT pg_temp.stg_merge('review_run',1,'{"canary_recall":0.5}');
SELECT pg_temp.syn_rebuild();
SELECT pg_temp.expect_error($$SELECT pg_temp.run_import('dry_run')$$,'agent_review_runs_canary_recall_check');
ROLLBACK TO s;
SAVEPOINT s;
SELECT pg_temp.stg_merge('review_run',1,'{"agents_used":151,"agents_cap":151}');
SELECT pg_temp.syn_rebuild();
SELECT pg_temp.expect_error($$SELECT pg_temp.run_import('dry_run')$$,'agent_runs_agents_override');
ROLLBACK TO s;
SAVEPOINT s;
SELECT pg_temp.stg_merge('review_run',1,'{"audit_key_disagreements":6}');
SELECT pg_temp.syn_rebuild();
SELECT pg_temp.expect_error($$SELECT pg_temp.run_import('dry_run')$$,'agent_runs_audit_gate');
ROLLBACK TO s;
SAVEPOINT s;
SELECT pg_temp.stg_merge('review_run',1,'{"human_sample_size":50}');
SELECT pg_temp.syn_rebuild();
SELECT pg_temp.expect_error($$SELECT pg_temp.run_import('dry_run')$$,'agent_review_runs_human_sample_size_check');
ROLLBACK TO s;
SAVEPOINT s;
SELECT pg_temp.stg_merge('review_run',1,'{"unresolved_items":1}');
SELECT pg_temp.syn_rebuild();
SELECT pg_temp.expect_error($$SELECT pg_temp.run_import('dry_run')$$,'agent_review_runs_unresolved_items_check');
ROLLBACK TO s;
SELECT pg_temp.assert((SELECT count(*)=0 FROM study.content_imports) AND (SELECT count(*)=0 FROM study.subjects WHERE id=(SELECT v FROM synthetic_ids WHERE k='subject')),'refusals persisted nothing');

-- 6. dry run: completes the whole import, reports, and rolls back ----------------------------------------------------------------
SELECT committed_seq AS seq0 FROM study.catalog_clock \gset
SELECT set_config('study.environment','',true) AS _env \gset
SELECT pg_temp.expect_error($$SELECT pg_temp.run_import('dry_run')$$,'STUDY_IMPORT_DRY_RUN_COMPLETE');
SELECT pg_temp.assert((SELECT committed_seq=:seq0 FROM study.catalog_clock) AND (SELECT count(*)=0 FROM study.content_imports)
  AND (SELECT count(*)=0 FROM study.content_revisions WHERE author_label='claude-code-subagent')
  AND (SELECT count(*)=0 FROM study.search_vectors),'dry run leaves zero rows and the clock untouched (empty study.environment is accepted)');

-- 7. apply with shifted sequence numbers -----------------------------------------------------------------------------------------------
SELECT study._advance_clock('test.shift',gen_random_uuid()) FROM generate_series(1,37);
SELECT pg_temp.run_import('apply')->>'status' AS status \gset
SELECT pg_temp.assert(:'status'='imported','apply imports the synthetic bundle');
SELECT sha AS bsha FROM synthetic_manifest \gset
SELECT pg_temp.assert((study.verify_content_import(:'bsha')->>'status')='ok' AND (study.verify_content_import(:'bsha')->>'head_moved')='false','verify_content_import ok');
SELECT pg_temp.assert(pg_temp.run_import('apply')->>'status'='already_imported','re-import is a no-op (already_imported)');
SELECT pg_temp.assert(pg_temp.run_import('dry_run')->>'status'='already_imported','dry run of an imported bundle is also already_imported');
SELECT pg_temp.assert((SELECT count(*)=14 FROM study.editorial_publication_modes WHERE mode='agent_semantic' AND import_id IS NOT NULL AND batch_id IS NULL)
  AND (SELECT count(*)=0 FROM study.editorial_publication_modes WHERE mode<>'agent_semantic'),'every revision published in agent_semantic mode, none in local modes');
SELECT pg_temp.assert((SELECT count(*)=14 FROM study.validation_receipts WHERE validation_mode='agent_semantic' AND validator='claude-code-subagent' AND verdict_id IS NOT NULL)
  AND (SELECT count(*)=14 FROM study.content_revisions WHERE status='published' AND created_by IS NULL),'receipts and published revisions with created_by NULL');
SELECT pg_temp.assert((SELECT count(*)=14 FROM study.agent_review_verdicts v WHERE v.review_hash=study.content_review_hash(v.content_revision_id)),
  'review_hash computed from staging (pure builder) equals the hash from database rows after the clock was shifted by 37');
SELECT pg_temp.assert((SELECT count(*)=14 FROM study.resolve_adoptions((SELECT v FROM synthetic_ids WHERE k='release'))),'14 adoptions resolve');
SELECT pg_temp.assert((SELECT revision_no=1 AND status='published' FROM study.curriculum_releases WHERE id=(SELECT v FROM synthetic_ids WHERE k='release')),'release published with revision_no 1');
SELECT pg_temp.assert((SELECT (context->>'bundle_sha256')=:'bsha' AND context->>'provenance'='content_bundle' FROM study.subjects WHERE id=(SELECT v FROM synthetic_ids WHERE k='subject')),'subject context carries bundle_sha256');
SELECT pg_temp.assert((SELECT count(*)=0 FROM study.search_jobs WHERE status='pending' AND input_type='document')
  AND (SELECT count(*)=16 FROM study.search_jobs WHERE status='settled' AND actual_microusd=0),'search jobs settled at zero cost, none pending');
DO $$ DECLARE n int; BEGIN
  EXECUTE (SELECT format('SELECT count(*) FROM study.search_vectors v JOIN study_bundle_staging s ON s.entity=''vector'' AND s.doc->>''text_hash''=v.text_hash WHERE v.embedding OPERATOR(%I.=) (s.doc->>''embedding_text'')::%I.%I(512)',n.nspname,n.nspname,t.typname)
    FROM pg_attribute a JOIN pg_type t ON t.oid=a.atttypid JOIN pg_namespace n ON n.oid=t.typnamespace WHERE a.attrelid='study.search_vectors'::regclass AND a.attname='embedding') INTO n;
  IF n<>16 THEN RAISE EXCEPTION 'vector values differ (% equal of 16)',n; END IF;
  IF NOT EXISTS(SELECT 1 FROM study_bundle_staging WHERE entity='vector' AND doc->>'embedding_text' ~ 'e[-+][0-9]') THEN RAISE EXCEPTION 'synthetic vectors have no exponent notation'; END IF;
  RAISE NOTICE 'PASS: 16 vectors equal by value, exponent notation included';
END $$;
SELECT pg_temp.assert((study.evaluate_official_coverage((SELECT v FROM synthetic_ids WHERE k='release'),ARRAY['agent_semantic'],(SELECT manifest->'blueprint' FROM synthetic_manifest))->>'available')='true','official coverage SQL twin available for agent_semantic');
SELECT pg_temp.assert((study.evaluate_official_coverage((SELECT v FROM synthetic_ids WHERE k='release'),ARRAY['semantic'],(SELECT manifest->'blueprint' FROM synthetic_manifest))->>'available')='false','official coverage ignores other publication modes');
SELECT pg_temp.assert((study_ops.verify_chain('full')->>'status')='ok','verify_chain(full) still ok after the import');

-- 8. later publications do not disturb verification (windowed projections) -------------------------------------------------------------------
UPDATE study.topic_classifications SET valid_to_seq=study._advance_clock('test.later',gen_random_uuid())
  WHERE topic_revision_id=(SELECT v FROM synthetic_ids WHERE k='topic_rev_A') AND valid_to_seq IS NULL;
SELECT pg_temp.assert((study.verify_content_import(:'bsha')->>'status')='ok','verify_content_import ok after a later classification change');

-- 9. conflicts: same UUIDs / natural keys with another sha ---------------------------------------------------------------------------------------
SAVEPOINT s;
SELECT pg_temp.stg_merge('subject',1,'{"title":"another title"}');
SELECT pg_temp.syn_rebuild();
SELECT pg_temp.expect_error($$SELECT pg_temp.run_import('apply')$$,'STUDY_IMPORT_CONFLICT_UUID');
ROLLBACK TO s;
SAVEPOINT s;
\set syn_ns 00000000-0000-0000-0000-00000000beef
\ir ci/synthetic_staging.sql
SELECT pg_temp.syn_pin();
SELECT pg_temp.stg_merge('topic',1,jsonb_build_object('slug',(SELECT slug FROM study.topics ORDER BY slug LIMIT 1)));
SELECT pg_temp.syn_rebuild();
SELECT pg_temp.expect_error($$SELECT pg_temp.run_import('apply')$$,'STUDY_IMPORT_CONFLICT_NATURAL_KEY topics.slug');
ROLLBACK TO s;
SAVEPOINT s;
\ir ci/synthetic_staging.sql
SELECT pg_temp.syn_pin();
SELECT pg_temp.stg_merge('source',1,jsonb_build_object('source_key',(SELECT source_key FROM study.sources ORDER BY source_key LIMIT 1)));
SELECT pg_temp.syn_rebuild();
SELECT pg_temp.expect_error($$SELECT pg_temp.run_import('apply')$$,'STUDY_IMPORT_CONFLICT_NATURAL_KEY sources.source_key');
ROLLBACK TO s;
SAVEPOINT s;
\ir ci/synthetic_staging.sql
SELECT pg_temp.syn_pin();
SELECT pg_temp.stg_merge('subject',1,jsonb_build_object('slug',(SELECT slug FROM study.subjects WHERE slug LIKE 'cgu-synthetic-%' ORDER BY slug LIMIT 1)));
SELECT pg_temp.syn_rebuild();
SELECT pg_temp.expect_error($$SELECT pg_temp.run_import('apply')$$,'STUDY_IMPORT_CONFLICT_NATURAL_KEY subjects.slug');
ROLLBACK TO s;

-- 10. receipts, publication modes, privileges --------------------------------------------------------------------------------------------------------------
SELECT pg_temp.expect_error($$SELECT study.record_agent_validation(
   (SELECT content_revision_id FROM study.agent_review_verdicts ORDER BY content_revision_id LIMIT 1),
   (SELECT id FROM study.agent_review_verdicts ORDER BY content_revision_id DESC LIMIT 1))$$,'AGENT_VERDICT_REVISION_MISMATCH');
SELECT pg_temp.expect_error($$INSERT INTO study.editorial_publication_modes(revision_id,mode,import_id,validation_receipt_id)
   SELECT content_revision_id,'agent_semantic',NULL,NULL FROM study.agent_review_verdicts LIMIT 1$$,'AGENT_SEMANTIC_PUBLICATION_REQUIRES_IMPORT_AND_RECEIPT');
SELECT pg_temp.expect_error($$INSERT INTO study.editorial_publication_modes(revision_id,mode,import_id,validation_receipt_id)
   SELECT content_revision_id,'local_review',NULL,NULL FROM study.agent_review_verdicts LIMIT 1$$,'DEVELOPMENT_REVIEW_ONLY');
SELECT pg_temp.expect_error($$INSERT INTO study.validation_receipts(content_revision_id,dependency_hash,validation_mode,structural_status,semantic_status,results)
   SELECT content_revision_id,'x','agent_semantic','passed','passed','{}'::jsonb FROM study.agent_review_verdicts LIMIT 1$$,'validation_receipts_mode_shape');
SELECT pg_temp.expect_error($$UPDATE study.agent_review_runs SET agents_used=1$$,'IMMUTABLE');
SELECT pg_temp.expect_error($$DELETE FROM study.content_imports$$,'IMMUTABLE');
SELECT pg_temp.expect_error($$UPDATE study.content_import_reports SET final_seq=0$$,'IMMUTABLE');
SELECT pg_temp.assert((SELECT count(*)=0 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname IN ('study','study_ops')
   AND (has_function_privilege('public',p.oid,'EXECUTE') OR has_function_privilege('anon',p.oid,'EXECUTE') OR has_function_privilege('authenticated',p.oid,'EXECUTE'))),
   'no function of study/study_ops is executable by PUBLIC, anon or authenticated');
SELECT pg_temp.assert((SELECT count(*)=0 FROM pg_proc p WHERE p.pronamespace='study'::regnamespace AND p.proname IN ('import_content_bundle','verify_content_import','record_agent_validation')
   AND has_function_privilege('service_role',p.oid,'EXECUTE')),'importer, verifier and receipt writer are not executable by service_role');
SELECT pg_temp.assert((SELECT count(*)=0 FROM pg_class c WHERE c.relnamespace='study'::regnamespace AND c.relkind='r' AND NOT c.relrowsecurity),'RLS enabled on every study table (new ones included)');
SELECT pg_temp.assert((SELECT count(*)=0 FROM information_schema.role_table_grants WHERE table_schema='study' AND table_name IN ('agent_review_runs','agent_review_verdicts','content_imports','content_import_reports','adoption_epochs','release_adoption_epochs','adoption_versions') AND grantee IN ('anon','authenticated','PUBLIC')),'no client grants on the new or hardened tables');
-- The NO ACTION foreign keys to auth.users stay (BLOCKER-PROD-STUDY-01 is resolved by 0026/0027/0029: the erasure runs under the study_private.user_erasure marker).
SELECT pg_temp.assert((SELECT count(*)>=14 FROM pg_constraint c WHERE c.contype='f' AND c.confrelid='auth.users'::regclass AND c.connamespace='study'::regnamespace AND c.confdeltype='a'),
  'FKs NO ACTION mantidas: study tables keep NO ACTION foreign keys to auth.users; erasure goes through the user_erasure marker (0026/0029)');
SELECT pg_temp.assert(NOT EXISTS(SELECT 1 FROM pg_trigger WHERE tgrelid='study.agent_review_runs'::regclass AND NOT tgisinternal AND tgname='nothing'),'trigger catalog readable');
SELECT pg_temp.assert((SELECT count(*)=1 FROM pg_constraint WHERE conrelid='study.validation_receipts'::regclass AND conname='validation_receipts_mode_shape')
  AND (SELECT count(*)=0 FROM pg_constraint WHERE conrelid='study.validation_receipts'::regclass AND conname IN('validation_receipts_validation_mode_check','validation_receipts_structural_status_check','validation_receipts_semantic_status_check')),
  'receipt constraints were replaced by name');

ROLLBACK;
\echo 'test_content_import.sql: ALL PASSED'
