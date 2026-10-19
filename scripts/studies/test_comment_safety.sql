-- Comment-safety tests (migration 0027: guard, report/queue/suspension functions, Auth erasure, study_learner policies).
-- SCRATCH DATABASES ONLY (name study_scratch_*): it refuses elsewhere. Everything runs in ONE transaction that is rolled back.
-- Needs a database that carries the whole chain (the generated bundle) and a role that may GRANT study_learner to itself
-- (postgres on the Supabase image, as in scratch_checks.sh / rehearse_pg15.sh). Two-connection races are NOT covered here:
-- they belong to the backend integration test (STUDY_INTEGRATION=1).
--   psql -X -v ON_ERROR_STOP=1 "$SCRATCH_URL" -f scripts/studies/test_comment_safety.sql
\set ON_ERROR_STOP on
\pset pager off
SELECT (current_database() LIKE 'study\_scratch\_%') AS scratch_ok \gset
\if :scratch_ok
\else
\echo 'REFUSED: test_comment_safety.sql runs only in a scratch database (database not named study_scratch_*).'
SELECT (CASE WHEN false THEN '0' ELSE 'TEST_REQUIRES_SCRATCH_DATABASE' END)::int;
\endif

BEGIN;
CREATE FUNCTION pg_temp.assert(p_ok boolean, p_label text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF p_ok IS DISTINCT FROM true THEN RAISE EXCEPTION 'ASSERTION FAILED: %', p_label; END IF;
  RAISE NOTICE 'PASS: %', p_label;
END $$;
CREATE FUNCTION pg_temp.expect_error(p_sql text, p_message text, p_state text DEFAULT NULL) RETURNS void LANGUAGE plpgsql AS $$
DECLARE caught boolean := false; actual_message text; actual_state text;
BEGIN
  BEGIN
    EXECUTE p_sql;
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS actual_message = MESSAGE_TEXT, actual_state = RETURNED_SQLSTATE;
    IF position(p_message IN actual_message) = 0 OR (p_state IS NOT NULL AND actual_state <> p_state) THEN
      RAISE EXCEPTION 'Wrong failure for [%]: expected [%/%] got [%/%]', p_sql, p_message, p_state, actual_message, actual_state;
    END IF;
    caught := true;
  END;
  IF NOT caught THEN RAISE EXCEPTION 'Expected rejection [%]: %', p_message, p_sql; END IF;
  RAISE NOTICE 'PASS rejection: %', p_message;
END $$;
CREATE FUNCTION pg_temp.as_user(p_user text) RETURNS text LANGUAGE sql AS $$ SELECT set_config('app.study_user', p_user, true) $$;
-- one comment of the fixed subject/item/revision
CREATE FUNCTION pg_temp.mk(p_id uuid, p_user uuid, p_status text DEFAULT 'visible', p_parent uuid DEFAULT NULL) RETURNS uuid LANGUAGE sql AS $$
  INSERT INTO study.comments(id, user_id, subject_id, item_id, revision_id, parent_id, body, status, request_hash)
  VALUES (p_id, p_user, '50000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001',
          '20000000-0000-4000-8000-000000000001', p_parent, 'body ' || p_id, p_status, 'h' || p_id)
  RETURNING id $$;
-- reports against the fixed subject/item
CREATE FUNCTION pg_temp.rep(p_comment text, p_user text, p_reason text) RETURNS jsonb LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('app.study_user', p_user, true);
  RETURN study.comment_report(p_comment::uuid, '50000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', p_reason);
END $$;
CREATE FUNCTION pg_temp.affected(p_sql text) RETURNS bigint LANGUAGE plpgsql AS $$
DECLARE n bigint;
BEGIN
  EXECUTE p_sql;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $$;
CREATE FUNCTION pg_temp.st(p_comment text) RETURNS text LANGUAGE sql AS $$ SELECT status FROM study.comments WHERE id = p_comment::uuid $$;
CREATE FUNCTION pg_temp.qitem(p_comment text, p_state text DEFAULT 'pending') RETURNS jsonb LANGUAGE sql AS $$
  SELECT j FROM jsonb_array_elements(study.comment_moderation_queue(p_state)->'items') j WHERE j->>'id' = p_comment $$;

-- Fixtures -----------------------------------------------------------------------------------------------------
-- users: A..F authors/readers, M moderator (superadmin), N admin (not superadmin), R1..R6 reporters, L lifts suspensions
INSERT INTO auth.users(id) VALUES
 ('a0000000-0000-4000-8000-000000000001'), ('a0000000-0000-4000-8000-000000000002'), ('a0000000-0000-4000-8000-000000000003'),
 ('a0000000-0000-4000-8000-000000000004'), ('a0000000-0000-4000-8000-000000000005'), ('a0000000-0000-4000-8000-000000000006'),
 ('a0000000-0000-4000-8000-00000000000d'), ('a0000000-0000-4000-8000-00000000000e'), ('a0000000-0000-4000-8000-00000000000f'),
 ('b0000000-0000-4000-8000-000000000001'), ('b0000000-0000-4000-8000-000000000002'), ('b0000000-0000-4000-8000-000000000003'),
 ('b0000000-0000-4000-8000-000000000004'), ('b0000000-0000-4000-8000-000000000005'), ('b0000000-0000-4000-8000-000000000006'),
 ('b0000000-0000-4000-8000-000000000007'), ('b0000000-0000-4000-8000-000000000008'), ('b0000000-0000-4000-8000-000000000009');
-- A=a..01 B=a..02 C=a..03 M=a..04 N=a..05 L=a..06 D(suspended author)=a..0d EA(erased)=a..0e F=a..0f
-- R1..R6=b..01..06, PA=b..07 PB=b..08 G=b..09
INSERT INTO public.admins(auth_id, role) VALUES ('a0000000-0000-4000-8000-000000000004', 'superadmin'),
 ('a0000000-0000-4000-8000-000000000005', 'admin'), ('a0000000-0000-4000-8000-000000000006', 'superadmin');
INSERT INTO study.subjects(id, slug, title, kind) VALUES ('50000000-0000-4000-8000-000000000001', 'cs-test', 'CS test', 'university');
INSERT INTO study.content_items(id, kind, origin) VALUES ('10000000-0000-4000-8000-000000000001', 'theory', 'human_authored');
INSERT INTO study.content_revisions(id, item_id, kind, revision_no, payload, author_label)
 VALUES ('20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 'theory', 1, '{}', 'test');

-- 0. structure, privileges, chain -----------------------------------------------------------------------------
SELECT pg_temp.assert((study_ops.verify_chain('full')->>'status') = 'ok', 'verify_chain(full) ok with the 0027 objects');
SELECT pg_temp.assert((SELECT bool_and(c.relrowsecurity) FROM pg_class c WHERE c.oid IN (
  'study.comment_blocks'::regclass, 'study.comment_block_actions'::regclass, 'study.comment_suspensions'::regclass,
  'study.community_terms_acceptances'::regclass)), 'RLS enabled on the 4 new tables');
SELECT pg_temp.assert(NOT EXISTS (SELECT 1 FROM unnest(ARRAY['comment_blocks', 'comment_block_actions', 'comment_suspensions', 'community_terms_acceptances']) t
  CROSS JOIN unnest(ARRAY['public', 'anon', 'authenticated', 'service_role']) r
  WHERE has_table_privilege(r, 'study.' || t, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')),
  'new tables: no privilege for PUBLIC/anon/authenticated/service_role');
SELECT pg_temp.assert(NOT EXISTS (SELECT 1 FROM pg_proc p CROSS JOIN unnest(ARRAY['public', 'anon', 'authenticated', 'service_role']) r
  WHERE p.pronamespace = 'study'::regnamespace AND (p.proname LIKE 'comment\_%' OR p.proname LIKE '\_comment\_%')
    AND has_function_privilege(r, p.oid, 'EXECUTE')), 'comment functions: not executable by PUBLIC/anon/authenticated/service_role');
SELECT pg_temp.assert((SELECT count(*) = 8 FROM pg_proc p WHERE p.pronamespace = 'study'::regnamespace AND p.proname LIKE 'comment\_%'
    AND has_function_privilege('study_learner', p.oid, 'EXECUTE')), 'study_learner executes exactly the 8 public comment functions');
SELECT pg_temp.assert(NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'study'::regnamespace
    AND p.proname IN ('_comment_moderator', '_comment_queue', '_comment_update_guard', 'erase_learner_on_auth_delete', '_learner_ledger_immutable')
    AND has_function_privilege('study_learner', p.oid, 'EXECUTE')), 'study_learner cannot execute the private helpers, the guard or the erasure trigger function');
SELECT pg_temp.assert(NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'study'::regnamespace
    AND (p.proname LIKE 'comment\_%' OR p.proname LIKE '\_comment\_%' OR p.proname = 'erase_learner_on_auth_delete')
    AND (NOT p.prosecdef OR p.proconfig IS DISTINCT FROM ARRAY['search_path=""'] OR pg_get_userbyid(p.proowner) <> 'postgres')),
  'comment functions and the erasure trigger: SECURITY DEFINER, search_path="" , owner postgres');
SELECT pg_temp.assert(EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'study_learner' AND NOT rolbypassrls AND NOT rolsuper), 'study_learner has no BYPASSRLS');
-- CI assert: a new study table with a NO ACTION foreign key to auth.users must be handled by the erasure code. From 0029 on the body
-- lives in study._erase_learner and the refusals in study._erase_refusal (the trigger function only delegates), so the source searched
-- is the UNION of the three bodies (addendum v2 row 6); content_revisions / admin_actions appear only in the refusal function.
SELECT pg_temp.assert(NOT EXISTS (SELECT 1 FROM pg_constraint c,
    (SELECT string_agg(p.prosrc, E'\n') AS src FROM pg_proc p WHERE p.oid IN (to_regprocedure('study.erase_learner_on_auth_delete()'),
      to_regprocedure('study._erase_learner(uuid)'), to_regprocedure('study._erase_refusal(uuid)'))) u
  WHERE c.contype = 'f' AND c.confrelid = 'auth.users'::regclass AND c.connamespace = 'study'::regnamespace AND c.confdeltype <> 'c'
    AND position(replace(c.conrelid::regclass::text, 'study.', '') IN u.src) = 0),
  'every study table with a NO ACTION FK to auth.users appears in the erasure code (trigger + _erase_learner + _erase_refusal; telemetry_* cascade)');

-- 1. guard (as the owner: the trigger must hold even for postgres) ----------------------------------------------
SELECT pg_temp.mk('c0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001');
SELECT pg_temp.mk('c0000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000002', 'visible', 'c0000000-0000-4000-8000-000000000001');
SELECT pg_temp.expect_error($$DELETE FROM study.comments WHERE id = 'c0000000-0000-4000-8000-000000000001'$$, 'IMMUTABLE: comments', '55000');
SELECT pg_temp.expect_error($$UPDATE study.comments SET user_id = 'a0000000-0000-4000-8000-000000000002' WHERE id = 'c0000000-0000-4000-8000-000000000001'$$, 'IMMUTABLE', '55000');
SELECT pg_temp.expect_error($$UPDATE study.comments SET parent_id = 'c0000000-0000-4000-8000-000000000001' WHERE id = 'c0000000-0000-4000-8000-000000000001'$$, 'IMMUTABLE', '55000');
SELECT pg_temp.expect_error($$UPDATE study.comments SET parent_id = NULL WHERE id = 'c0000000-0000-4000-8000-000000000002'$$, 'IMMUTABLE', '55000');
SELECT pg_temp.expect_error($$UPDATE study.comments SET body = 'edited' WHERE id = 'c0000000-0000-4000-8000-000000000001'$$, 'IMMUTABLE', '55000');
SELECT pg_temp.expect_error($$UPDATE study.comments SET spoiler = NOT spoiler WHERE id = 'c0000000-0000-4000-8000-000000000001'$$, 'IMMUTABLE', '55000');
SELECT pg_temp.expect_error($$UPDATE study.comments SET status = 'deleted_by_author', deleted_at = now(), body = 'x', request_hash = 'deleted' WHERE id = 'c0000000-0000-4000-8000-000000000001'$$, 'IMMUTABLE', '55000');
SELECT pg_temp.expect_error($$UPDATE study.comments SET status = 'deleted_by_author', deleted_at = now(), body = '[removido pelo autor]', request_hash = 'h' WHERE id = 'c0000000-0000-4000-8000-000000000001'$$, 'IMMUTABLE', '55000');
SELECT pg_temp.expect_error($$UPDATE study.comments SET status = 'deleted_by_author', body = '[removido pelo autor]', request_hash = 'deleted' WHERE id = 'c0000000-0000-4000-8000-000000000001'$$, 'IMMUTABLE', '55000');
UPDATE study.comments SET status = 'hidden' WHERE id = 'c0000000-0000-4000-8000-000000000001';
UPDATE study.comments SET status = 'visible' WHERE id = 'c0000000-0000-4000-8000-000000000001';
SELECT pg_temp.assert(pg_temp.st('c0000000-0000-4000-8000-000000000001') = 'visible', 'status changes are allowed (visible/hidden/held)');
UPDATE study.comments SET status = 'deleted_by_author', deleted_at = now(), body = '[removido pelo autor]', request_hash = 'deleted' WHERE id = 'c0000000-0000-4000-8000-000000000001';
SELECT pg_temp.expect_error($$UPDATE study.comments SET status = 'visible', deleted_at = NULL WHERE id = 'c0000000-0000-4000-8000-000000000001'$$, 'IMMUTABLE', '55000');
SELECT pg_temp.expect_error($$UPDATE study.comments SET body = 'back' WHERE id = 'c0000000-0000-4000-8000-000000000001'$$, 'IMMUTABLE', '55000');
SELECT pg_temp.assert(pg_temp.st('c0000000-0000-4000-8000-000000000001') = 'deleted_by_author', 'deleted_by_author is final');
-- the erasure branches never open without the marker of the right user and the right transaction
INSERT INTO study_private.user_erasure(xact, user_id) VALUES (txid_current() + 1, 'a0000000-0000-4000-8000-000000000002');
INSERT INTO study_private.user_erasure(xact, user_id) VALUES (txid_current(), 'a0000000-0000-4000-8000-000000000003');
SELECT pg_temp.expect_error($$DELETE FROM study.comments WHERE id = 'c0000000-0000-4000-8000-000000000002'$$, 'IMMUTABLE', '55000');
SELECT pg_temp.expect_error($$UPDATE study.comments SET parent_id = NULL WHERE id = 'c0000000-0000-4000-8000-000000000002'$$, 'IMMUTABLE', '55000');
DELETE FROM study_private.user_erasure WHERE user_id = 'a0000000-0000-4000-8000-000000000003';
INSERT INTO study_private.user_erasure(xact, user_id) VALUES (txid_current(), 'a0000000-0000-4000-8000-000000000001');
SELECT pg_temp.expect_error($$UPDATE study.comments SET parent_id = NULL, body = 'edited' WHERE id = 'c0000000-0000-4000-8000-000000000002'$$, 'IMMUTABLE', '55000');
UPDATE study.comments SET parent_id = NULL WHERE id = 'c0000000-0000-4000-8000-000000000002';
SELECT pg_temp.assert((SELECT parent_id IS NULL FROM study.comments WHERE id = 'c0000000-0000-4000-8000-000000000002'), 'parent_id -> NULL passes only under the marker of the parent owner');
DELETE FROM study.comments WHERE id = 'c0000000-0000-4000-8000-000000000001';
SELECT pg_temp.assert(NOT EXISTS (SELECT 1 FROM study.comments WHERE id = 'c0000000-0000-4000-8000-000000000001'), 'DELETE passes only under the marker of the comment owner (even deleted_by_author rows)');
DELETE FROM study_private.user_erasure WHERE xact = txid_current() OR xact = txid_current() + 1;

-- 2. delete_own ---------------------------------------------------------------------------------------------
SELECT pg_temp.mk('c0000000-0000-4000-8000-000000000010', 'a0000000-0000-4000-8000-000000000001');
SELECT pg_temp.as_user('a0000000-0000-4000-8000-000000000002');
SELECT pg_temp.expect_error($$SELECT study.comment_delete_own('c0000000-0000-4000-8000-000000000010')$$, 'NOT_FOUND', 'P0001');
SELECT pg_temp.expect_error($$SELECT study.comment_delete_own('c0000000-0000-4000-8000-0000000000ff')$$, 'NOT_FOUND', 'P0001');
SELECT pg_temp.as_user('');
SELECT pg_temp.expect_error($$SELECT study.comment_delete_own('c0000000-0000-4000-8000-000000000010')$$, 'LOGIN_REQUIRED', 'P0001');
SELECT pg_temp.as_user('a0000000-0000-4000-8000-000000000001');
SELECT pg_temp.assert(study.comment_delete_own('c0000000-0000-4000-8000-000000000010') = '{"accepted": true, "replayed": false}'::jsonb, 'delete_own accepts the author');
SELECT pg_temp.assert((SELECT status = 'deleted_by_author' AND body = '[removido pelo autor]' AND request_hash = 'deleted' AND deleted_at IS NOT NULL
  FROM study.comments WHERE id = 'c0000000-0000-4000-8000-000000000010'), 'sentinels written');
SELECT pg_temp.assert((SELECT count(*) = 1 FROM study.comment_moderations WHERE comment_id = 'c0000000-0000-4000-8000-000000000010'
  AND source = 'author' AND actor_id = 'a0000000-0000-4000-8000-000000000001' AND status = 'deleted_by_author'), 'moderation row source=author');
SELECT pg_temp.assert(study.comment_delete_own('c0000000-0000-4000-8000-000000000010') = '{"accepted": true, "replayed": true}'::jsonb, 'delete_own is idempotent');
SELECT pg_temp.assert((SELECT count(*) = 1 FROM study.comment_moderations WHERE comment_id = 'c0000000-0000-4000-8000-000000000010'), 'replay writes no second row');
SELECT pg_temp.as_user('a0000000-0000-4000-8000-000000000004');
SELECT pg_temp.expect_error($$SELECT study.comment_moderate('c0000000-0000-4000-8000-000000000010', 'hidden')$$, 'COMMENT_ALREADY_DELETED', 'P0001');
SELECT pg_temp.expect_error($$SELECT study.comment_moderate('c0000000-0000-4000-8000-0000000000ff', 'hidden')$$, 'NOT_FOUND', 'P0001');
SELECT pg_temp.expect_error($$SELECT study.comment_moderate('c0000000-0000-4000-8000-000000000010', 'held')$$, 'INVALID_REQUEST', 'P0001');
SELECT pg_temp.as_user('a0000000-0000-4000-8000-000000000005');
SELECT pg_temp.expect_error($$SELECT study.comment_moderate('c0000000-0000-4000-8000-000000000010', 'hidden')$$, 'SUPERADMIN_REQUIRED', 'P0001');
SELECT pg_temp.as_user('');
SELECT pg_temp.expect_error($$SELECT study.comment_moderate('c0000000-0000-4000-8000-000000000010', 'hidden')$$, 'LOGIN_REQUIRED', 'P0001');

-- 3. report -> held (single connection) ------------------------------------------------------------------------------
-- author A: c20 (3 mixed serious), c21 (1 abuse), c22 (factual/spoiler only), c23 (legacy self-report), c24 (suspended reporter), c25 (decision reset)
SELECT pg_temp.mk(('c0000000-0000-4000-8000-0000000000' || n)::uuid, 'a0000000-0000-4000-8000-000000000001') FROM unnest(ARRAY['20', '21', '22', '23', '24', '25', '26']) n;
SELECT pg_temp.as_user('a0000000-0000-4000-8000-000000000001');
SELECT pg_temp.expect_error($$SELECT study.comment_report('c0000000-0000-4000-8000-000000000020', '50000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 'abuse')$$, 'INVALID_OWN_COMMENT_TARGET', 'P0001');
SELECT pg_temp.as_user('b0000000-0000-4000-8000-000000000001');
SELECT pg_temp.expect_error($$SELECT study.comment_report('c0000000-0000-4000-8000-000000000020', '50000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 'bad')$$, 'INVALID_REQUEST', 'P0001');
SELECT pg_temp.expect_error($$SELECT study.comment_report('c0000000-0000-4000-8000-000000000020', '50000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-0000000000aa', 'abuse')$$, 'NOT_FOUND', 'P0001');
SELECT pg_temp.expect_error($$SELECT study.comment_report('c0000000-0000-4000-8000-0000000000fe', '50000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 'abuse')$$, 'NOT_FOUND', 'P0001');
SELECT pg_temp.as_user('');
SELECT pg_temp.expect_error($$SELECT study.comment_report('c0000000-0000-4000-8000-000000000020', '50000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 'abuse')$$, 'LOGIN_REQUIRED', 'P0001');
-- c20: 3 serious reports, upgrade-only reasons
SELECT pg_temp.assert((pg_temp.rep('c0000000-0000-4000-8000-000000000020', 'b0000000-0000-4000-8000-000000000001', 'spoiler')) = '{"held_now": false, "alert": false, "pending": 1, "held": 0}'::jsonb, 'spoiler report: not held, pending for review');
SELECT pg_temp.rep('c0000000-0000-4000-8000-000000000020', 'b0000000-0000-4000-8000-000000000001', 'spam');
SELECT pg_temp.assert((SELECT reason FROM study.comment_reports WHERE comment_id = 'c0000000-0000-4000-8000-000000000020' AND user_id = 'b0000000-0000-4000-8000-000000000001') = 'spam', 'reason upgraded spoiler -> spam');
SELECT pg_temp.rep('c0000000-0000-4000-8000-000000000020', 'b0000000-0000-4000-8000-000000000001', 'spoiler');
SELECT pg_temp.assert((SELECT reason FROM study.comment_reports WHERE comment_id = 'c0000000-0000-4000-8000-000000000020' AND user_id = 'b0000000-0000-4000-8000-000000000001') = 'spam', 'reason never downgrades');
SELECT pg_temp.assert(NOT (pg_temp.rep('c0000000-0000-4000-8000-000000000020', 'b0000000-0000-4000-8000-000000000002', 'other')->>'held_now')::boolean AND pg_temp.st('c0000000-0000-4000-8000-000000000020') = 'visible', '2 serious reports: still visible');
SELECT pg_temp.assert((pg_temp.rep('c0000000-0000-4000-8000-000000000020', 'b0000000-0000-4000-8000-000000000003', 'spam')->>'held_now')::boolean AND pg_temp.st('c0000000-0000-4000-8000-000000000020') = 'held', '3rd serious report holds the comment (held_now)');
SELECT pg_temp.assert((SELECT count(*) = 1 FROM study.comment_moderations WHERE comment_id = 'c0000000-0000-4000-8000-000000000020' AND source = 'auto_reports' AND actor_id IS NULL AND status = 'held'), 'exactly one auto_reports row');
SELECT pg_temp.expect_error($$SELECT pg_temp.rep('c0000000-0000-4000-8000-000000000020', 'b0000000-0000-4000-8000-000000000004', 'abuse')$$, 'NOT_FOUND', 'P0001');
-- c21: one abuse holds at once, with alert and counts
SELECT pg_temp.assert((pg_temp.rep('c0000000-0000-4000-8000-000000000021', 'b0000000-0000-4000-8000-000000000001', 'abuse')) = '{"held_now": true, "alert": true, "pending": 2, "held": 2}'::jsonb, 'abuse holds at once; alert + pending/held counts');
-- c22: spoiler/factual never hold
SELECT pg_temp.rep('c0000000-0000-4000-8000-000000000022', u, r) FROM (VALUES ('b0000000-0000-4000-8000-000000000001', 'spoiler'), ('b0000000-0000-4000-8000-000000000002', 'factual'),
  ('b0000000-0000-4000-8000-000000000003', 'spoiler'), ('b0000000-0000-4000-8000-000000000004', 'factual')) v(u, r);
SELECT pg_temp.assert(pg_temp.st('c0000000-0000-4000-8000-000000000022') = 'visible', 'spoiler/factual reports never hold');
-- c23: a legacy self-report (abuse) of the author does not count
INSERT INTO study.comment_reports(comment_id, user_id, reason) VALUES ('c0000000-0000-4000-8000-000000000023', 'a0000000-0000-4000-8000-000000000001', 'abuse');
SELECT pg_temp.rep('c0000000-0000-4000-8000-000000000023', 'b0000000-0000-4000-8000-000000000001', 'spam');
SELECT pg_temp.assert(pg_temp.st('c0000000-0000-4000-8000-000000000023') = 'visible', 'author self-report is excluded from the count');
-- c24: a suspended reporter is recorded but never counts
SELECT pg_temp.mk('c0000000-0000-4000-8000-0000000000d1', 'b0000000-0000-4000-8000-000000000005');
SELECT pg_temp.as_user('a0000000-0000-4000-8000-000000000004');
SELECT pg_temp.assert((study.comment_suspend_author('c0000000-0000-4000-8000-0000000000d1', 'test suspension')->>'hidden')::int = 1, 'suspension hides the target comment');
SELECT pg_temp.assert(NOT (pg_temp.rep('c0000000-0000-4000-8000-000000000024', 'b0000000-0000-4000-8000-000000000005', 'abuse')->>'alert')::boolean
  AND pg_temp.st('c0000000-0000-4000-8000-000000000024') = 'visible', 'suspended reporter: recorded, no hold, no alert');
SELECT pg_temp.assert((SELECT count(*) = 1 FROM study.comment_reports WHERE comment_id = 'c0000000-0000-4000-8000-000000000024' AND user_id = 'b0000000-0000-4000-8000-000000000005'), 'suspended reporter report is stored');
SELECT pg_temp.rep('c0000000-0000-4000-8000-000000000024', 'b0000000-0000-4000-8000-000000000001', 'spam');
SELECT pg_temp.assert(pg_temp.st('c0000000-0000-4000-8000-000000000024') = 'visible', 'suspended reporter does not add to N');
-- c25: after a human decision old reports stop counting, a new abuse holds again
SELECT pg_temp.rep('c0000000-0000-4000-8000-000000000025', 'b0000000-0000-4000-8000-000000000001', 'abuse');
SELECT pg_temp.as_user('a0000000-0000-4000-8000-000000000004');
SELECT study.comment_moderate('c0000000-0000-4000-8000-000000000025', 'visible');
SELECT pg_temp.assert(pg_temp.st('c0000000-0000-4000-8000-000000000025') = 'visible' AND (SELECT count(*) = 1 FROM study.comment_moderations
  WHERE comment_id = 'c0000000-0000-4000-8000-000000000025' AND source = 'moderator' AND actor_id = 'a0000000-0000-4000-8000-000000000004'), 'moderator keeps it visible (source=moderator)');
SELECT pg_temp.assert(pg_temp.qitem('c0000000-0000-4000-8000-000000000025') IS NULL, 'a decided item leaves the pending queue');
SELECT pg_temp.rep('c0000000-0000-4000-8000-000000000025', 'b0000000-0000-4000-8000-000000000002', 'spam');
SELECT pg_temp.assert(pg_temp.st('c0000000-0000-4000-8000-000000000025') = 'visible', 'old abuse before the decision does not re-hold');
SELECT pg_temp.assert((pg_temp.rep('c0000000-0000-4000-8000-000000000025', 'b0000000-0000-4000-8000-000000000003', 'abuse')->>'held_now')::boolean AND pg_temp.st('c0000000-0000-4000-8000-000000000025') = 'held', 'a new abuse holds again');
SELECT pg_temp.assert((SELECT count(*) = 2 FROM study.comment_moderations WHERE comment_id = 'c0000000-0000-4000-8000-000000000025' AND source = 'auto_reports'), 'second hold writes its own auto_reports row');

-- 4. queue ----------------------------------------------------------------------------------------------------------
SELECT pg_temp.as_user('a0000000-0000-4000-8000-000000000004');
SELECT pg_temp.assert((SELECT j->'reasons' = '{"spoiler": 0, "factual": 0, "abuse": 0, "spam": 2, "other": 1}'::jsonb AND j->>'status' = 'held' AND (j->>'age_hours') IS NOT NULL
  FROM (SELECT pg_temp.qitem('c0000000-0000-4000-8000-000000000020') j) s), 'queue item: held, reasons by kind, age');
SELECT pg_temp.assert(study.comment_moderation_queue('pending')->'items'->0->>'status' = 'held', 'held items come first');
SELECT pg_temp.assert(pg_temp.qitem('c0000000-0000-4000-8000-000000000022')->'reasons' = '{"spoiler": 2, "factual": 2, "abuse": 0, "spam": 0, "other": 0}'::jsonb
  AND pg_temp.qitem('c0000000-0000-4000-8000-000000000022')->>'status' = 'visible', 'a visible item with only spoiler/factual reports is pending');
SELECT pg_temp.assert((pg_temp.qitem('c0000000-0000-4000-8000-000000000023')->'reasons'->>'abuse') = '0', 'author self-report is not counted in the queue');
SELECT pg_temp.assert((pg_temp.qitem('c0000000-0000-4000-8000-000000000024')->>'reporters_suspended') = '1', 'reporters_suspended counts suspended reporters');
INSERT INTO study.comment_reports(comment_id, user_id, reason) VALUES ('c0000000-0000-4000-8000-000000000010', 'b0000000-0000-4000-8000-000000000001', 'spam');
SELECT pg_temp.assert(pg_temp.qitem('c0000000-0000-4000-8000-000000000010', 'all') IS NULL AND pg_temp.qitem('c0000000-0000-4000-8000-000000000010') IS NULL, 'deleted_by_author never appears');
-- a block with source_comment_id is a pending signal, until a human decides
SELECT pg_temp.mk('c0000000-0000-4000-8000-000000000030', 'a0000000-0000-4000-8000-000000000002');
INSERT INTO study.comment_blocks(blocker_id, blocked_id, source_comment_id) VALUES ('b0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000002', 'c0000000-0000-4000-8000-000000000030');
SELECT pg_temp.assert((pg_temp.qitem('c0000000-0000-4000-8000-000000000030')->>'blocks') = '1' AND pg_temp.qitem('c0000000-0000-4000-8000-000000000030')->>'status' = 'visible', 'a block is a pending signal (blocks=1)');
SELECT study.comment_moderate('c0000000-0000-4000-8000-000000000030', 'visible');
SELECT pg_temp.assert(pg_temp.qitem('c0000000-0000-4000-8000-000000000030') IS NULL AND (pg_temp.qitem('c0000000-0000-4000-8000-000000000030', 'all')->>'blocks') = '0'
  AND pg_temp.qitem('c0000000-0000-4000-8000-000000000030', 'all')->>'oldest_pending_at' IS NULL, 'decision clears the block signal; state=all keeps the reviewed item');
SELECT pg_temp.assert((study.comment_moderation_queue('pending')->>'pending')::int = (SELECT count(*) FROM jsonb_array_elements(study.comment_moderation_queue('pending')->'items'))
  AND (study.comment_moderation_queue('pending')->>'held')::int = 3, 'pending/held totals');
SELECT pg_temp.expect_error($$SELECT study.comment_moderation_queue('nope')$$, 'INVALID_REQUEST', 'P0001');
SELECT pg_temp.as_user('a0000000-0000-4000-8000-000000000005');
SELECT pg_temp.expect_error($$SELECT study.comment_moderation_queue('pending')$$, 'SUPERADMIN_REQUIRED', 'P0001');

-- 5. suspension --------------------------------------------------------------------------------------------------------
SELECT pg_temp.mk('c0000000-0000-4000-8000-0000000000d2', 'a0000000-0000-4000-8000-00000000000d');
SELECT pg_temp.mk('c0000000-0000-4000-8000-0000000000d3', 'a0000000-0000-4000-8000-00000000000d', 'held');
SELECT pg_temp.mk('c0000000-0000-4000-8000-0000000000d4', 'a0000000-0000-4000-8000-00000000000d', 'hidden');
SELECT pg_temp.as_user('a0000000-0000-4000-8000-000000000005');
SELECT pg_temp.expect_error($$SELECT study.comment_suspend_author('c0000000-0000-4000-8000-0000000000d2', 'x')$$, 'SUPERADMIN_REQUIRED', 'P0001');
SELECT pg_temp.as_user('a0000000-0000-4000-8000-000000000004');
SELECT pg_temp.expect_error($$SELECT study.comment_suspend_author('c0000000-0000-4000-8000-0000000000d2', '')$$, 'INVALID_REQUEST', 'P0001');
SELECT pg_temp.expect_error($$SELECT study.comment_suspend_author('c0000000-0000-4000-8000-0000000000d2', repeat('x', 501))$$, 'INVALID_REQUEST', 'P0001');
SELECT pg_temp.expect_error($$SELECT study.comment_suspend_author('c0000000-0000-4000-8000-0000000000ff', 'x')$$, 'NOT_FOUND', 'P0001');
CREATE TEMP TABLE sus AS SELECT study.comment_suspend_author('c0000000-0000-4000-8000-0000000000d2', 'spam waves') AS r;
SELECT pg_temp.assert((SELECT (r->>'hidden')::int = 2 AND (r->>'accepted')::boolean FROM sus), 'suspend hides visible+held (hidden=2), not already hidden');
SELECT pg_temp.assert((SELECT count(*) = 2 FROM study.comment_moderations WHERE source = 'suspension' AND actor_id = 'a0000000-0000-4000-8000-000000000004'
  AND comment_id IN ('c0000000-0000-4000-8000-0000000000d2', 'c0000000-0000-4000-8000-0000000000d3')), 'one suspension moderation row per hidden comment');
SELECT pg_temp.assert(pg_temp.st('c0000000-0000-4000-8000-0000000000d2') = 'hidden' AND pg_temp.st('c0000000-0000-4000-8000-0000000000d3') = 'hidden', 'target comments are hidden');
SELECT pg_temp.expect_error($$SELECT study.comment_suspend_author('c0000000-0000-4000-8000-0000000000d4', 'again')$$, 'SUSPENSION_ALREADY_ACTIVE', 'P0001');
SELECT pg_temp.assert((SELECT bool_and(NOT (j ? 'user_id') AND j ? 'source_comment_id' AND j ? 'reason' AND j ? 'created_at') AND count(*) = 2
  FROM jsonb_array_elements(study.comment_active_suspensions()->'items') j), 'active suspensions listed (2) without user identity');
SELECT pg_temp.as_user('a0000000-0000-4000-8000-000000000006');
SELECT pg_temp.assert(study.comment_lift_suspension((SELECT (r->>'id')::uuid FROM sus)) = '{"accepted": true}'::jsonb, 'lift');
SELECT pg_temp.expect_error($$SELECT study.comment_lift_suspension((SELECT (r->>'id')::uuid FROM sus))$$, 'NOT_FOUND', 'P0001');
SELECT pg_temp.assert(pg_temp.st('c0000000-0000-4000-8000-0000000000d2') = 'hidden', 'comments do not come back by themselves');
SELECT pg_temp.assert((SELECT count(*) = 1 FROM jsonb_array_elements(study.comment_active_suspensions()->'items')), 'lifted suspension leaves the active list');

-- 6. housekeeping ---------------------------------------------------------------------------------------------------------
SELECT pg_temp.as_user('');
INSERT INTO study.comment_block_actions(user_id, day, actions) VALUES ('b0000000-0000-4000-8000-000000000001', (now() AT TIME ZONE 'America/Sao_Paulo')::date - 5, 3),
  ('b0000000-0000-4000-8000-000000000002', (now() AT TIME ZONE 'America/Sao_Paulo')::date - 1, 1), ('b0000000-0000-4000-8000-000000000003', (now() AT TIME ZONE 'America/Sao_Paulo')::date, 1);
UPDATE study.comment_reports SET created_at = now() - interval '13 hours' WHERE comment_id = 'c0000000-0000-4000-8000-000000000022' AND user_id = 'b0000000-0000-4000-8000-000000000001';
CREATE TEMP TABLE hk AS SELECT study.comment_moderation_housekeeping() AS r;
SELECT pg_temp.assert((SELECT (r->>'ran')::boolean AND (r->>'purged')::int = 1 AND (r->>'pending_over_12h')::int >= 1 AND (r->>'oldest_hours')::numeric >= 13 FROM hk), 'housekeeping: purges days before yesterday, counts pending > 12 h, needs no user');
SELECT pg_temp.assert((SELECT count(*) = 2 FROM study.comment_block_actions WHERE user_id IN ('b0000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000003')), 'yesterday and today survive the purge');
SELECT pg_temp.assert(NOT (study.comment_moderation_housekeeping()->'oldest_hours') = 'null'::jsonb, 'oldest_hours reported');

-- 7. erasure through DELETE FROM auth.users (addendum v2.1 section 2.5, SQL6 assertions) ----------------------------------------
-- EA = erased user. Replies of F under EA comments are kept with parent_id NULL.
SELECT pg_temp.mk('c0000000-0000-4000-8000-0000000000e1', 'a0000000-0000-4000-8000-00000000000e');
SELECT pg_temp.mk('c0000000-0000-4000-8000-0000000000e2', 'a0000000-0000-4000-8000-00000000000e');
SELECT pg_temp.mk('c0000000-0000-4000-8000-0000000000e3', 'a0000000-0000-4000-8000-00000000000e');
SELECT pg_temp.mk('c0000000-0000-4000-8000-0000000000e4', 'a0000000-0000-4000-8000-00000000000e', 'visible', 'c0000000-0000-4000-8000-0000000000e3');
SELECT pg_temp.mk('c0000000-0000-4000-8000-0000000000e5', 'a0000000-0000-4000-8000-00000000000e');
SELECT pg_temp.mk('c0000000-0000-4000-8000-0000000000f1', 'a0000000-0000-4000-8000-00000000000f');
SELECT pg_temp.mk('c0000000-0000-4000-8000-0000000000f2', 'a0000000-0000-4000-8000-00000000000f', 'visible', 'c0000000-0000-4000-8000-0000000000e3');
SELECT pg_temp.as_user('a0000000-0000-4000-8000-00000000000e');
SELECT study.comment_delete_own('c0000000-0000-4000-8000-0000000000e2');
SELECT pg_temp.rep('c0000000-0000-4000-8000-0000000000f1', 'a0000000-0000-4000-8000-00000000000e', 'spoiler');
SELECT pg_temp.rep('c0000000-0000-4000-8000-0000000000e1', 'a0000000-0000-4000-8000-00000000000f', 'spoiler');
SELECT pg_temp.rep('c0000000-0000-4000-8000-0000000000e5', 'a0000000-0000-4000-8000-00000000000f', 'abuse');
SELECT pg_temp.assert(pg_temp.st('c0000000-0000-4000-8000-0000000000e5') = 'held', 'setup: e5 is held and reported');
INSERT INTO study.comment_likes(comment_id, user_id) VALUES ('c0000000-0000-4000-8000-0000000000e1', 'a0000000-0000-4000-8000-00000000000f'),
  ('c0000000-0000-4000-8000-0000000000f1', 'a0000000-0000-4000-8000-00000000000e'), ('c0000000-0000-4000-8000-0000000000f1', 'a0000000-0000-4000-8000-00000000000f');
INSERT INTO study.comment_blocks(blocker_id, blocked_id, source_comment_id) VALUES
  ('a0000000-0000-4000-8000-00000000000e', 'a0000000-0000-4000-8000-00000000000f', 'c0000000-0000-4000-8000-0000000000f1'),
  ('a0000000-0000-4000-8000-00000000000f', 'a0000000-0000-4000-8000-00000000000e', 'c0000000-0000-4000-8000-0000000000e1'),
  ('a0000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-00000000000e', 'c0000000-0000-4000-8000-0000000000e1'),
  ('a0000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-00000000000f', 'c0000000-0000-4000-8000-0000000000e3');
INSERT INTO study.comment_block_actions(user_id, day, actions) VALUES ('a0000000-0000-4000-8000-00000000000e', current_date, 2), ('a0000000-0000-4000-8000-00000000000f', current_date, 1);
INSERT INTO study.community_terms_acceptances(user_id, version) VALUES ('a0000000-0000-4000-8000-00000000000e', 'v1'), ('a0000000-0000-4000-8000-00000000000f', 'v1');
-- a suspension OF EA (hidden comments) and one OF F whose source is a comment of EA
INSERT INTO study.comment_suspensions(user_id, actor_id, source_comment_id, reason) VALUES
  ('a0000000-0000-4000-8000-00000000000e', 'a0000000-0000-4000-8000-000000000004', 'c0000000-0000-4000-8000-0000000000e1', 'r'),
  ('a0000000-0000-4000-8000-00000000000f', 'a0000000-0000-4000-8000-000000000004', 'c0000000-0000-4000-8000-0000000000e3', 'r');
INSERT INTO study.comment_moderations(comment_id, actor_id, status, source) VALUES
  ('c0000000-0000-4000-8000-0000000000e1', 'a0000000-0000-4000-8000-000000000004', 'visible', 'moderator'),
  ('c0000000-0000-4000-8000-0000000000f1', 'a0000000-0000-4000-8000-000000000004', 'visible', 'moderator');
-- (a moderator with decisions is refused, and so is anybody with admin_actions or editorial revisions)
SELECT pg_temp.expect_error($$DELETE FROM auth.users WHERE id = 'a0000000-0000-4000-8000-000000000004'$$, 'MODERATOR_ERASURE_REQUIRES_MAINTAINER');
INSERT INTO study.comment_suspensions(user_id, actor_id, source_comment_id, reason, lifted_at, lifted_by) VALUES
  ('b0000000-0000-4000-8000-000000000006', 'a0000000-0000-4000-8000-000000000004', NULL, 'r', now(), 'a0000000-0000-4000-8000-000000000006');
SELECT pg_temp.expect_error($$DELETE FROM auth.users WHERE id = 'a0000000-0000-4000-8000-000000000006'$$, 'MODERATOR_ERASURE_REQUIRES_MAINTAINER');
INSERT INTO study.admin_actions(actor_id, action) VALUES ('b0000000-0000-4000-8000-000000000007', 'prepare');
SELECT pg_temp.expect_error($$DELETE FROM auth.users WHERE id = 'b0000000-0000-4000-8000-000000000007'$$, 'EDITORIAL_AUTHOR_ERASURE_REQUIRES_MAINTAINER');
DELETE FROM study.admin_actions WHERE actor_id = 'b0000000-0000-4000-8000-000000000007';
INSERT INTO study.content_revisions(item_id, kind, revision_no, payload, author_label, created_by)
 VALUES ('10000000-0000-4000-8000-000000000001', 'theory', 2, '{}', 'test', 'b0000000-0000-4000-8000-000000000003');
SELECT pg_temp.expect_error($$DELETE FROM auth.users WHERE id = 'b0000000-0000-4000-8000-000000000003'$$, 'EDITORIAL_AUTHOR_ERASURE_REQUIRES_MAINTAINER');
SELECT pg_temp.assert((SELECT count(*) = 4 FROM auth.users WHERE id IN ('a0000000-0000-4000-8000-000000000004', 'a0000000-0000-4000-8000-000000000006', 'b0000000-0000-4000-8000-000000000007', 'b0000000-0000-4000-8000-000000000003')), 'refused erasures left the users in place');
-- the erasure itself
DELETE FROM auth.users WHERE id = 'a0000000-0000-4000-8000-00000000000e';
SELECT pg_temp.assert(NOT EXISTS (SELECT 1 FROM auth.users WHERE id = 'a0000000-0000-4000-8000-00000000000e'), 'DELETE FROM auth.users succeeds for a user with comments, reports, holds, blocks, counter, terms and a suspension');
SELECT pg_temp.assert(NOT EXISTS (SELECT 1 FROM study.comments WHERE user_id = 'a0000000-0000-4000-8000-00000000000e'), 'EA comments are gone (even deleted_by_author and held)');
SELECT pg_temp.assert((SELECT count(*) = 0 FROM study.comment_blocks WHERE blocker_id = 'a0000000-0000-4000-8000-00000000000e' OR blocked_id = 'a0000000-0000-4000-8000-00000000000e'),
  'blocks by and against EA are gone (including C -> EA)');
SELECT pg_temp.assert((SELECT count(*) = 0 FROM study.comment_block_actions WHERE user_id = 'a0000000-0000-4000-8000-00000000000e')
  AND (SELECT count(*) = 0 FROM study.community_terms_acceptances WHERE user_id = 'a0000000-0000-4000-8000-00000000000e')
  AND (SELECT count(*) = 0 FROM study.comment_suspensions WHERE user_id = 'a0000000-0000-4000-8000-00000000000e'), 'EA counter, terms acceptance and suspension are gone');
SELECT pg_temp.assert(NOT EXISTS (SELECT 1 FROM study.comment_likes WHERE user_id = 'a0000000-0000-4000-8000-00000000000e' OR comment_id IN (SELECT id FROM study.comments WHERE user_id = 'a0000000-0000-4000-8000-00000000000e'))
  AND NOT EXISTS (SELECT 1 FROM study.comment_reports WHERE user_id = 'a0000000-0000-4000-8000-00000000000e'), 'EA likes/reports, and the likes/reports of others on EA comments, are gone');
SELECT pg_temp.assert(NOT EXISTS (SELECT 1 FROM study.comment_moderations WHERE comment_id = 'c0000000-0000-4000-8000-0000000000e1' OR comment_id = 'c0000000-0000-4000-8000-0000000000e5'
  OR comment_id = 'c0000000-0000-4000-8000-0000000000e2'), 'moderation rows on EA comments are gone (decisions, auto_reports, author)');
SELECT pg_temp.assert((SELECT count(*) = 1 FROM study.comment_moderations WHERE comment_id = 'c0000000-0000-4000-8000-0000000000f1' AND source = 'moderator'), 'the moderator decision on an F comment survives');
SELECT pg_temp.assert((SELECT parent_id IS NULL FROM study.comments WHERE id = 'c0000000-0000-4000-8000-0000000000f2'), 'the reply of F stays, with parent_id NULL');
SELECT pg_temp.assert(EXISTS (SELECT 1 FROM study.comments WHERE id = 'c0000000-0000-4000-8000-0000000000f1' AND status = 'visible')
  AND (SELECT count(*) = 1 FROM study.comment_likes WHERE comment_id = 'c0000000-0000-4000-8000-0000000000f1' AND user_id = 'a0000000-0000-4000-8000-00000000000f'), 'F comment and F like on it survive');
SELECT pg_temp.assert((SELECT count(*) = 1 FROM study.comment_blocks WHERE blocker_id = 'a0000000-0000-4000-8000-000000000003' AND blocked_id = 'a0000000-0000-4000-8000-00000000000f' AND source_comment_id IS NULL),
  'C -> F block survives with source_comment_id NULL (its source was an EA comment)');
SELECT pg_temp.assert((SELECT count(*) = 1 FROM study.comment_suspensions WHERE user_id = 'a0000000-0000-4000-8000-00000000000f' AND source_comment_id IS NULL AND lifted_at IS NULL), 'F suspension survives with source_comment_id NULL');
SELECT pg_temp.assert((SELECT count(*) = 1 FROM study.comment_block_actions WHERE user_id = 'a0000000-0000-4000-8000-00000000000f')
  AND (SELECT count(*) = 1 FROM study.community_terms_acceptances WHERE user_id = 'a0000000-0000-4000-8000-00000000000f'), 'F counter and terms survive');
SELECT pg_temp.assert(NOT EXISTS (SELECT 1 FROM study_private.user_erasure), 'the trigger removed its own erasure marker');
-- a marker owned by the caller (an erasure RPC) is neither duplicated nor deleted by the trigger
SELECT pg_temp.mk('c0000000-0000-4000-8000-0000000000a9', 'b0000000-0000-4000-8000-000000000009');
INSERT INTO study_private.user_erasure(xact, user_id) VALUES (txid_current(), 'b0000000-0000-4000-8000-000000000009');
DELETE FROM auth.users WHERE id = 'b0000000-0000-4000-8000-000000000009';
SELECT pg_temp.assert(NOT EXISTS (SELECT 1 FROM auth.users WHERE id = 'b0000000-0000-4000-8000-000000000009') AND EXISTS (SELECT 1 FROM study_private.user_erasure
  WHERE xact = txid_current() AND user_id = 'b0000000-0000-4000-8000-000000000009'), 'caller-owned marker: no 23505 and the trigger leaves it in place');
DELETE FROM study_private.user_erasure WHERE user_id = 'b0000000-0000-4000-8000-000000000009';

-- 8. study_learner policy matrix (the production role; app.study_user as the only identity) ---------------------------------------------
-- PA = b..07, PB = b..08. Postgres cannot SET ROLE study_learner by default: this transaction grants itself membership (rolled back).
GRANT study_learner TO postgres;
SELECT pg_temp.mk('c0000000-0000-4000-8000-000000000a01', 'b0000000-0000-4000-8000-000000000007');
SELECT pg_temp.mk('c0000000-0000-4000-8000-000000000a02', 'b0000000-0000-4000-8000-000000000007', 'held');
SELECT pg_temp.mk('c0000000-0000-4000-8000-000000000b01', 'b0000000-0000-4000-8000-000000000008');
SELECT pg_temp.mk('c0000000-0000-4000-8000-000000000b02', 'b0000000-0000-4000-8000-000000000008', 'hidden');
SELECT pg_temp.mk('c0000000-0000-4000-8000-000000000b03', 'b0000000-0000-4000-8000-000000000008', 'held');
INSERT INTO study.comment_likes(comment_id, user_id) VALUES ('c0000000-0000-4000-8000-000000000b01', 'b0000000-0000-4000-8000-000000000008'),
  ('c0000000-0000-4000-8000-000000000b02', 'b0000000-0000-4000-8000-000000000008'), ('c0000000-0000-4000-8000-000000000b01', 'b0000000-0000-4000-8000-000000000007');
INSERT INTO study.comment_reports(comment_id, user_id, reason) VALUES ('c0000000-0000-4000-8000-000000000b01', 'b0000000-0000-4000-8000-000000000007', 'spoiler'),
  ('c0000000-0000-4000-8000-000000000a01', 'b0000000-0000-4000-8000-000000000008', 'spoiler');
INSERT INTO study.comment_blocks(blocker_id, blocked_id) VALUES ('b0000000-0000-4000-8000-000000000007', 'b0000000-0000-4000-8000-000000000008'),
  ('b0000000-0000-4000-8000-000000000008', 'b0000000-0000-4000-8000-000000000007');
INSERT INTO study.comment_block_actions(user_id, day, actions) VALUES ('b0000000-0000-4000-8000-000000000007', current_date, 1), ('b0000000-0000-4000-8000-000000000008', current_date, 1);
INSERT INTO study.community_terms_acceptances(user_id, version) VALUES ('b0000000-0000-4000-8000-000000000007', 'v1'), ('b0000000-0000-4000-8000-000000000008', 'v1');
INSERT INTO study.comment_suspensions(user_id, actor_id, reason) VALUES ('b0000000-0000-4000-8000-000000000007', 'a0000000-0000-4000-8000-000000000004', 'r'),
  ('b0000000-0000-4000-8000-000000000008', 'a0000000-0000-4000-8000-000000000004', 'r');
SET LOCAL ROLE study_learner;
SELECT pg_temp.as_user('');
SELECT pg_temp.assert((SELECT count(*) = 0 FROM study.comments WHERE id IN ('c0000000-0000-4000-8000-000000000a02', 'c0000000-0000-4000-8000-000000000b02', 'c0000000-0000-4000-8000-000000000b03')),
  'no app user: hidden/held rows are invisible');
SELECT pg_temp.assert((SELECT count(*) = 0 FROM study.comment_blocks) AND (SELECT count(*) = 0 FROM study.comment_reports) AND (SELECT count(*) = 0 FROM study.comment_suspensions)
  AND (SELECT count(*) = 0 FROM study.comment_block_actions) AND (SELECT count(*) = 0 FROM study.community_terms_acceptances), 'no app user: owner-scoped tables are empty');
SELECT pg_temp.as_user('b0000000-0000-4000-8000-000000000007');
SELECT pg_temp.assert((SELECT count(*) = 3 FROM study.comments WHERE id IN ('c0000000-0000-4000-8000-000000000a01', 'c0000000-0000-4000-8000-000000000a02', 'c0000000-0000-4000-8000-000000000b01'))
  AND (SELECT count(*) = 0 FROM study.comments WHERE id IN ('c0000000-0000-4000-8000-000000000b02', 'c0000000-0000-4000-8000-000000000b03')), 'PA sees visible comments and its own held one, not hidden/held of others');
SELECT pg_temp.assert((SELECT count(*) FROM study.comment_likes WHERE comment_id IN ('c0000000-0000-4000-8000-000000000b01', 'c0000000-0000-4000-8000-000000000b02')) = 2, 'likes: own + likes on visible comments; none on hidden comments of others');
SELECT pg_temp.assert((SELECT count(*) = 1 FROM study.comment_reports) AND (SELECT count(*) = 1 FROM study.comment_blocks) AND (SELECT count(*) = 1 FROM study.comment_block_actions)
  AND (SELECT count(*) = 1 FROM study.community_terms_acceptances) AND (SELECT count(*) = 1 FROM study.comment_suspensions), 'owner-scoped SELECT: only PA rows');
SELECT pg_temp.expect_error($$SELECT count(*) FROM study.comment_moderations$$, 'permission denied', '42501');
SELECT pg_temp.expect_error($$UPDATE study.comments SET status = 'visible' WHERE id = 'c0000000-0000-4000-8000-000000000a01'$$, 'permission denied', '42501');
SELECT pg_temp.expect_error($$DELETE FROM study.comments WHERE id = 'c0000000-0000-4000-8000-000000000a01'$$, 'permission denied', '42501');
SELECT pg_temp.expect_error($$INSERT INTO study.comment_reports(comment_id, user_id, reason) VALUES ('c0000000-0000-4000-8000-000000000b01', 'b0000000-0000-4000-8000-000000000007', 'abuse')$$, 'permission denied', '42501');
SELECT pg_temp.expect_error($$UPDATE study.comment_reports SET reason = 'spam'$$, 'permission denied', '42501');
SELECT pg_temp.expect_error($$INSERT INTO study.comment_suspensions(user_id, actor_id, reason) VALUES ('b0000000-0000-4000-8000-000000000007', 'b0000000-0000-4000-8000-000000000007', 'r')$$, 'permission denied', '42501');
SELECT pg_temp.expect_error($$UPDATE study.comment_blocks SET blocked_id = blocked_id$$, 'permission denied', '42501');
SELECT pg_temp.expect_error($$UPDATE study.community_terms_acceptances SET version = 'v2'$$, 'permission denied', '42501');
SELECT pg_temp.expect_error($$SELECT study._comment_moderator()$$, 'permission denied', '42501');
SELECT pg_temp.expect_error($$SELECT count(*) FROM study._comment_queue()$$, 'permission denied', '42501');
-- writes
INSERT INTO study.comments(id, user_id, subject_id, item_id, revision_id, body, request_hash)
  VALUES ('c0000000-0000-4000-8000-000000000a03', 'b0000000-0000-4000-8000-000000000007', '50000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', 'mine', 'hx');
SELECT pg_temp.expect_error($$INSERT INTO study.comments(id, user_id, subject_id, item_id, revision_id, body, request_hash) VALUES ('c0000000-0000-4000-8000-000000000a04', 'b0000000-0000-4000-8000-000000000008', '50000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', 'x', 'hy')$$, 'row-level security', '42501');
SELECT pg_temp.expect_error($$INSERT INTO study.comments(id, user_id, subject_id, item_id, revision_id, body, request_hash, status) VALUES ('c0000000-0000-4000-8000-000000000a05', 'b0000000-0000-4000-8000-000000000007', '50000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', 'x', 'hz', 'held')$$, 'row-level security', '42501');
SELECT pg_temp.expect_error($$INSERT INTO study.comments(id, user_id, subject_id, item_id, revision_id, body, request_hash) VALUES ('c0000000-0000-4000-8000-000000000a03', 'b0000000-0000-4000-8000-000000000007', '50000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', 'again', 'hx')$$, 'comments_pkey', '23505');
INSERT INTO study.comment_likes(comment_id, user_id) VALUES ('c0000000-0000-4000-8000-000000000a01', 'b0000000-0000-4000-8000-000000000007');
SELECT pg_temp.expect_error($$INSERT INTO study.comment_likes(comment_id, user_id) VALUES ('c0000000-0000-4000-8000-000000000a03', 'b0000000-0000-4000-8000-000000000008')$$, 'row-level security', '42501');
SELECT pg_temp.assert(pg_temp.affected($q$DELETE FROM study.comment_likes WHERE comment_id = 'c0000000-0000-4000-8000-000000000b01'$q$) = 1, 'PA deletes only its own like (the like of PB stays)');
INSERT INTO study.comment_blocks(blocker_id, blocked_id) VALUES ('b0000000-0000-4000-8000-000000000007', 'a0000000-0000-4000-8000-000000000003');
SELECT pg_temp.expect_error($$INSERT INTO study.comment_blocks(blocker_id, blocked_id) VALUES ('b0000000-0000-4000-8000-000000000008', 'a0000000-0000-4000-8000-000000000003')$$, 'row-level security', '42501');
SELECT pg_temp.assert(pg_temp.affected($q$DELETE FROM study.comment_blocks WHERE true$q$) = 2, 'PA deletes only its own blocks');
SELECT pg_temp.assert(pg_temp.affected($q$UPDATE study.comment_block_actions SET actions = actions + 1 WHERE true$q$) = 1, 'PA updates only its own counter row');
SELECT pg_temp.expect_error($$INSERT INTO study.comment_block_actions(user_id, day, actions) VALUES ('b0000000-0000-4000-8000-000000000008', current_date - 3, 1)$$, 'row-level security', '42501');
INSERT INTO study.community_terms_acceptances(user_id, version) VALUES ('b0000000-0000-4000-8000-000000000007', 'v1') ON CONFLICT DO NOTHING;
INSERT INTO study.community_terms_acceptances(user_id, version) VALUES ('b0000000-0000-4000-8000-000000000007', 'v2');
SELECT pg_temp.expect_error($$INSERT INTO study.community_terms_acceptances(user_id, version) VALUES ('b0000000-0000-4000-8000-000000000008', 'v2')$$, 'row-level security', '42501');
-- functions
SELECT pg_temp.assert(NOT (study.comment_report('c0000000-0000-4000-8000-000000000b01', '50000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 'spam')->>'held_now')::boolean, 'comment_report runs as study_learner');
SELECT pg_temp.assert(study.comment_delete_own('c0000000-0000-4000-8000-000000000a03') = '{"accepted": true, "replayed": false}'::jsonb, 'comment_delete_own runs as study_learner (comments has no UPDATE grant)');
SELECT pg_temp.expect_error($$SELECT study.comment_moderation_queue('pending')$$, 'SUPERADMIN_REQUIRED', 'P0001');
SELECT pg_temp.expect_error($$SELECT study.comment_active_suspensions()$$, 'SUPERADMIN_REQUIRED', 'P0001');
SELECT pg_temp.as_user('a0000000-0000-4000-8000-000000000004');
SELECT pg_temp.assert(jsonb_typeof(study.comment_moderation_queue('pending')->'items') = 'array', 'a superadmin reads the queue through the function (study_learner cannot read public.admins)');
SELECT pg_temp.assert(study.comment_moderate('c0000000-0000-4000-8000-000000000b01', 'hidden') = '{"accepted": true}'::jsonb, 'comment_moderate runs as study_learner');
SELECT pg_temp.as_user('');
SELECT pg_temp.assert((study.comment_moderation_housekeeping()->>'ran')::boolean, 'housekeeping runs as study_learner without app.study_user');
SELECT pg_temp.expect_error($$SELECT study.comment_delete_own('c0000000-0000-4000-8000-000000000a01')$$, 'LOGIN_REQUIRED', 'P0001');
RESET ROLE;
-- the other client roles cannot even call them
DO $$ BEGIN
  IF pg_has_role(current_user, 'service_role', 'member') AND pg_has_role(current_user, 'anon', 'member') AND pg_has_role(current_user, 'authenticated', 'member') THEN
    PERFORM pg_temp.as_user('a0000000-0000-4000-8000-000000000004');
    SET LOCAL ROLE service_role;
    PERFORM pg_temp.expect_error($q$SELECT study.comment_moderation_housekeeping()$q$, 'permission denied', '42501');
    SET LOCAL ROLE anon;
    PERFORM pg_temp.expect_error($q$SELECT study.comment_moderation_queue('pending')$q$, 'permission denied', '42501');
    SET LOCAL ROLE authenticated;
    PERFORM pg_temp.expect_error($q$SELECT study.comment_report('c0000000-0000-4000-8000-000000000b01', '50000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 'spam')$q$, 'permission denied', '42501');
    RESET ROLE;
  ELSE
    RAISE NOTICE 'SKIP: SET ROLE service_role/anon/authenticated (membership missing); privileges were checked in section 0';
  END IF;
END $$;
RESET ROLE;
REVOKE study_learner FROM postgres;

ROLLBACK;
\echo 'test_comment_safety.sql: ALL PASSED'
