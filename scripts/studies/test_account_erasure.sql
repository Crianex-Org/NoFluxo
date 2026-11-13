-- Account-erasure tests (migration 0029: _erase_refusal, _erase_learner, apagar_dados_da_conta, apagar_lote_de_estudo,
-- erase_learner_on_auth_delete delegation, authorship transfer, indexes). Plans: plans/2026-10-18_exclusao-de-conta-autoatendimento.md
-- (v3.1, section 8.2) and plans/2026-10-19_exclusao-conta-adendo-producao.md (v2.1; the addendum wins).
-- SCRATCH DATABASES ONLY (name study_scratch_*): it refuses elsewhere. Everything runs in ONE transaction that is rolled back.
-- Needs a database that carries the whole chain (the generated bundle) and a role that may GRANT service_role / study_learner to
-- itself (postgres on the Supabase image). The two-connection race (a like during the erasure) is in ci/scratch_checks.sh.
--   psql -X -v ON_ERROR_STOP=1 "$SCRATCH_URL" -f scripts/studies/test_account_erasure.sql
\set ON_ERROR_STOP on
\pset pager off
SELECT (current_database() LIKE 'study\_scratch\_%') AS scratch_ok \gset
\if :scratch_ok
\else
\echo 'REFUSED: test_account_erasure.sql runs only in a scratch database (database not named study_scratch_*).'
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
-- rows affected by a statement (INSERT/UPDATE/DELETE) given as text
CREATE FUNCTION pg_temp.affected(p_sql text) RETURNS bigint LANGUAGE plpgsql AS $$
DECLARE c bigint;
BEGIN EXECUTE p_sql; GET DIAGNOSTICS c = ROW_COUNT; RETURN c; END $$;
-- row counts of everything a user owns, per table, with the same predicates as the erasure
CREATE FUNCTION pg_temp.owned(u uuid) RETURNS jsonb LANGUAGE sql AS $$
  SELECT jsonb_build_object(
    'learner_cards', (SELECT count(*) FROM study.learner_cards WHERE user_id = u),
    'learner_feedback', (SELECT count(*) FROM study.learner_feedback WHERE user_id = u),
    'learner_attempts', (SELECT count(*) FROM study.learner_attempts WHERE user_id = u),
    'learner_slots', (SELECT count(*) FROM study.learner_slots WHERE session_id IN (SELECT id FROM study.learner_sessions WHERE user_id = u)),
    'learner_sessions', (SELECT count(*) FROM study.learner_sessions WHERE user_id = u),
    'learner_theory_reads', (SELECT count(*) FROM study.learner_theory_reads WHERE user_id = u),
    'exam_feedback', (SELECT count(*) FROM study.exam_feedback WHERE user_id = u),
    'exam_answers', (SELECT count(*) FROM study.exam_answers WHERE user_id = u),
    'exam_slots', (SELECT count(*) FROM study.exam_slots WHERE session_id IN (SELECT id FROM study.exam_sessions WHERE user_id = u)),
    'exam_sessions', (SELECT count(*) FROM study.exam_sessions WHERE user_id = u),
    'comment_blocks', (SELECT count(*) FROM study.comment_blocks WHERE blocker_id = u OR blocked_id = u),
    'comment_block_actions', (SELECT count(*) FROM study.comment_block_actions WHERE user_id = u),
    'community_terms_acceptances', (SELECT count(*) FROM study.community_terms_acceptances WHERE user_id = u),
    'comment_suspensions', (SELECT count(*) FROM study.comment_suspensions WHERE user_id = u),
    'comment_likes', (SELECT count(*) FROM study.comment_likes WHERE user_id = u OR comment_id IN (SELECT id FROM study.comments WHERE user_id = u)),
    'comment_reports', (SELECT count(*) FROM study.comment_reports WHERE user_id = u OR comment_id IN (SELECT id FROM study.comments WHERE user_id = u)),
    'comment_moderations', (SELECT count(*) FROM study.comment_moderations WHERE comment_id IN (SELECT id FROM study.comments WHERE user_id = u)
                              OR (actor_id = u AND source = 'author')),
    'comment_replies_detached', (SELECT count(*) FROM study.comments c WHERE c.user_id <> u AND c.parent_id IN (SELECT id FROM study.comments WHERE user_id = u)),
    'comments', (SELECT count(*) FROM study.comments WHERE user_id = u),
    'telemetry_devices', (SELECT count(*) FROM study.telemetry_devices WHERE user_id = u),
    'telemetry_daily', (SELECT count(*) FROM study.telemetry_daily WHERE user_id = u),
    'telemetry_loss_daily', (SELECT count(*) FROM study.telemetry_loss_daily WHERE user_id = u)) $$;
-- the sum of the table counts: every user-owned table of study (the batches cover the first ten keys)
CREATE FUNCTION pg_temp.total(j jsonb) RETURNS bigint LANGUAGE sql AS $$ SELECT coalesce(sum(value::bigint), 0) FROM jsonb_each_text(j) $$;
CREATE FUNCTION pg_temp.owned_batch(u uuid) RETURNS jsonb LANGUAGE sql AS $$
  SELECT pg_temp.owned(u) - ARRAY['comment_blocks', 'comment_block_actions', 'community_terms_acceptances', 'comment_suspensions',
    'comment_likes', 'comment_reports', 'comment_moderations', 'comment_replies_detached', 'comments',
    'telemetry_devices', 'telemetry_daily', 'telemetry_loss_daily'] $$;

-- Fixtures ------------------------------------------------------------------------------------------------------
-- LA erased by the RPC body, LB survivor, LC blocker, MD ex-moderator, ED editorial author (draft), AD admin_actions actor,
-- PB author of a PUBLISHED revision, SE sentinel, LZ erased through DELETE FROM auth.users, LL heavy learner (batches)
INSERT INTO auth.users(id, email, raw_app_meta_data) VALUES
 ('e0000000-0000-4000-8000-000000000001', 'la@x', NULL), ('e0000000-0000-4000-8000-000000000002', 'lb@x', NULL),
 ('e0000000-0000-4000-8000-000000000003', 'lc@x', NULL), ('e0000000-0000-4000-8000-000000000004', 'md@x', NULL),
 ('e0000000-0000-4000-8000-000000000005', 'ed@x', NULL), ('e0000000-0000-4000-8000-000000000006', 'ad@x', NULL),
 ('e0000000-0000-4000-8000-000000000007', 'pb@x', NULL),
 ('e0000000-0000-4000-8000-000000000008', 'se@x', '{"nofluxo_sentinela": "editorial"}'),
 ('e0000000-0000-4000-8000-000000000009', 'lz@x', NULL), ('e0000000-0000-4000-8000-00000000000a', 'll@x', NULL),
 ('e0000000-0000-4000-8000-00000000000b', 'ns@x', '{"nofluxo_sentinela": "other"}');
INSERT INTO study.subjects(id, slug, title, kind) VALUES ('e5000000-0000-4000-8000-000000000001', 'er-test', 'ER test', 'university');
INSERT INTO study.content_items(id, kind, origin) VALUES ('e1000000-0000-4000-8000-000000000001', 'theory', 'human_authored');
INSERT INTO study.content_revisions(id, item_id, kind, revision_no, payload, author_label)
 VALUES ('e2000000-0000-4000-8000-000000000001', 'e1000000-0000-4000-8000-000000000001', 'theory', 1, '{}', 'test');
-- ED: a DRAFT revision by an editorial author; PB: a PUBLISHED one (inserted with triggers off: the draft-insert guard forbids it)
INSERT INTO study.content_revisions(id, item_id, kind, revision_no, payload, author_label, created_by)
 VALUES ('e2000000-0000-4000-8000-000000000002', 'e1000000-0000-4000-8000-000000000001', 'theory', 2, '{"stem": "draft"}', 'test', 'e0000000-0000-4000-8000-000000000005');
SET LOCAL session_replication_role = replica;
INSERT INTO study.catalog_publications(seq, operation, entity_id) VALUES (900000001, 'test', 'e1000000-0000-4000-8000-000000000001');
INSERT INTO study.content_revisions(id, item_id, kind, revision_no, payload, author_label, created_by, status, published_seq)
 VALUES ('e2000000-0000-4000-8000-000000000003', 'e1000000-0000-4000-8000-000000000001', 'theory', 3, '{"stem": "published"}', 'test',
         'e0000000-0000-4000-8000-000000000007', 'published', 900000001);
SET LOCAL session_replication_role = origin;

-- seeds the learner/exam/telemetry tables of one user (FK and trigger checks off for the seed only)
CREATE FUNCTION pg_temp.seed_learner(u uuid, n_sess int, n_cards int, with_exam boolean) RETURNS void LANGUAGE plpgsql AS $$
DECLARE subj constant uuid := 'e5000000-0000-4000-8000-000000000001'; rel constant uuid := 'e6000000-0000-4000-8000-000000000001';
BEGIN
  EXECUTE 'SET LOCAL session_replication_role = replica';
  INSERT INTO study.learner_sessions(id, user_id, subject_id, release_id, mode)
    SELECT md5(u::text || 's' || i)::uuid, u, subj, rel, 'general' FROM generate_series(1, n_sess) i;
  INSERT INTO study.learner_slots(id, session_id, position, item_id, revision_id, topic_revision_id, evidence_hash)
    SELECT md5(u::text || 'l' || i || '-' || p)::uuid, md5(u::text || 's' || i)::uuid, p, gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), repeat('a', 64)
      FROM generate_series(1, n_sess) i, generate_series(0, 9) p;
  INSERT INTO study.learner_attempts(id, event_id, user_id, session_id, slot_id, request_hash, answer, client_answered_at, correct, stale_at_accept, ack)
    SELECT md5(u::text || 'a' || i || '-' || p)::uuid, md5(u::text || 'e' || i || '-' || p)::uuid, u, md5(u::text || 's' || i)::uuid,
           md5(u::text || 'l' || i || '-' || p)::uuid, repeat('a', 64), '{}', now(), true, false, '{}'
      FROM generate_series(1, n_sess) i, generate_series(0, 9) p;
  INSERT INTO study.learner_cards(user_id, subject_id, item_id, evidence_hash, card, parameters, scheduler_version, due, last_attempt_id)
    SELECT u, subj, gen_random_uuid(), repeat('a', 64), '{}', '{}', 'ts-fsrs@5.4.2', now(), md5(u::text || 'a' || (1 + (k % n_sess)) || '-0')::uuid
      FROM generate_series(1, n_cards) k;
  INSERT INTO study.learner_feedback(attempt_id, user_id, classification)
    SELECT md5(u::text || 'a' || i || '-' || p)::uuid, u, 'misread' FROM generate_series(1, n_sess) i, generate_series(0, 9, 2) p;
  INSERT INTO study.learner_theory_reads(event_id, user_id, subject_id, item_id, revision_id, evidence_hash, request_hash, client_read_at)
    SELECT md5(u::text || 't' || i)::uuid, u, subj, gen_random_uuid(), gen_random_uuid(), repeat('a', 64), repeat('a', 64), now() FROM generate_series(1, n_sess) i;
  IF with_exam THEN
    INSERT INTO study.exam_sessions(id, user_id, subject_id, release_id, question_count, deadline, request_hash, preset)
      VALUES (md5(u::text || 'x')::uuid, u, subj, rel, 3, now() + interval '1 hour', repeat('a', 64), 'infra_training_v1');
    INSERT INTO study.exam_slots(id, session_id, item_id, revision_id, position)
      SELECT md5(u::text || 'xs' || p)::uuid, md5(u::text || 'x')::uuid, gen_random_uuid(), gen_random_uuid(), p FROM generate_series(1, 3) p;
    INSERT INTO study.exam_answers(event_id, user_id, session_id, slot_id, answer, correct, request_hash)
      SELECT md5(u::text || 'xa' || p)::uuid, u, md5(u::text || 'x')::uuid, md5(u::text || 'xs' || p)::uuid, '{}', true, repeat('a', 64) FROM generate_series(1, 3) p;
    INSERT INTO study.exam_answers(event_id, user_id, session_id, slot_id, answer, correct, request_hash, supersedes_event_id)
      VALUES (md5(u::text || 'xa-new')::uuid, u, md5(u::text || 'x')::uuid, md5(u::text || 'xs1')::uuid, '{}', false, repeat('b', 64), md5(u::text || 'xa1')::uuid);
    INSERT INTO study.exam_feedback(event_id, user_id, classification)
      VALUES (md5(u::text || 'xa2')::uuid, u, 'misread'), (md5(u::text || 'xa-new')::uuid, u, 'memory');
  END IF;
  INSERT INTO study.telemetry_devices(user_id, device_id, last_sequence, last_hash)
    SELECT u, gen_random_uuid(), 1, repeat('a', 64) FROM generate_series(1, 2);
  INSERT INTO study.telemetry_daily(user_id, day, section, code, count, total_duration_ms, max_duration_ms, platform_bits, latest_app_version)
    SELECT u, current_date - d, 'auth', 'open', 1, 0, 0, 1, '1' FROM generate_series(0, 2) d;
  INSERT INTO study.telemetry_loss_daily(user_id, day, dropped_count) VALUES (u, current_date, 1);
  EXECUTE 'SET LOCAL session_replication_role = origin';
END $$;

-- comments of one user, with the community artefacts the erasure must remove (origin mode: real FKs)
CREATE FUNCTION pg_temp.cm(p_id uuid, p_user uuid, p_status text DEFAULT 'visible', p_parent uuid DEFAULT NULL) RETURNS uuid LANGUAGE sql AS $$
  INSERT INTO study.comments(id, user_id, subject_id, item_id, revision_id, parent_id, body, status, request_hash, deleted_at)
  VALUES (p_id, p_user, 'e5000000-0000-4000-8000-000000000001', 'e1000000-0000-4000-8000-000000000001', 'e2000000-0000-4000-8000-000000000001',
          p_parent, CASE WHEN p_status = 'deleted_by_author' THEN '[removido pelo autor]' ELSE 'body ' || p_id END, p_status,
          CASE WHEN p_status = 'deleted_by_author' THEN 'deleted' ELSE 'h' || p_id END,
          CASE WHEN p_status = 'deleted_by_author' THEN now() END)
  RETURNING id $$;

SELECT pg_temp.seed_learner('e0000000-0000-4000-8000-000000000001', 3, 5, true);   -- LA
SELECT pg_temp.seed_learner('e0000000-0000-4000-8000-000000000002', 2, 3, true);   -- LB
SELECT pg_temp.seed_learner('e0000000-0000-4000-8000-000000000009', 3, 5, true);   -- LZ
SELECT pg_temp.seed_learner('e0000000-0000-4000-8000-000000000004', 1, 1, false);  -- MD (refused: must keep this data)
SELECT pg_temp.seed_learner('e0000000-0000-4000-8000-000000000005', 1, 1, false);  -- ED
SELECT pg_temp.seed_learner('e0000000-0000-4000-8000-000000000006', 1, 1, false);  -- AD
-- community: A1 visible (liked/reported by B, auto-held, source of a block and of a suspension), A2 deleted_by_author, A3 hidden by MD,
-- A4 with an 'author' moderation of LA and a reply of LA to a B comment; B replies to A1 and A2; LC blocks LA; LA blocks LB
SELECT pg_temp.cm('e3000000-0000-4000-8000-0000000000a1', 'e0000000-0000-4000-8000-000000000001');
SELECT pg_temp.cm('e3000000-0000-4000-8000-0000000000a2', 'e0000000-0000-4000-8000-000000000001', 'deleted_by_author');
SELECT pg_temp.cm('e3000000-0000-4000-8000-0000000000a3', 'e0000000-0000-4000-8000-000000000001', 'hidden');
SELECT pg_temp.cm('e3000000-0000-4000-8000-0000000000a4', 'e0000000-0000-4000-8000-000000000001', 'held');
SELECT pg_temp.cm('e3000000-0000-4000-8000-0000000000b1', 'e0000000-0000-4000-8000-000000000002');
SELECT pg_temp.cm('e3000000-0000-4000-8000-0000000000b2', 'e0000000-0000-4000-8000-000000000002', 'visible', 'e3000000-0000-4000-8000-0000000000a1');
SELECT pg_temp.cm('e3000000-0000-4000-8000-0000000000b3', 'e0000000-0000-4000-8000-000000000002', 'visible', 'e3000000-0000-4000-8000-0000000000a2');
SELECT pg_temp.cm('e3000000-0000-4000-8000-0000000000a5', 'e0000000-0000-4000-8000-000000000001', 'visible', 'e3000000-0000-4000-8000-0000000000b1');
SELECT pg_temp.cm('e3000000-0000-4000-8000-0000000000d1', 'e0000000-0000-4000-8000-000000000009');
SELECT pg_temp.cm('e3000000-0000-4000-8000-0000000000d2', 'e0000000-0000-4000-8000-000000000002', 'visible', 'e3000000-0000-4000-8000-0000000000d1');
SELECT pg_temp.cm('e3000000-0000-4000-8000-0000000000c1', 'e0000000-0000-4000-8000-000000000004');   -- MD own comment
INSERT INTO study.comment_likes(comment_id, user_id) VALUES
 ('e3000000-0000-4000-8000-0000000000a1', 'e0000000-0000-4000-8000-000000000002'), ('e3000000-0000-4000-8000-0000000000b1', 'e0000000-0000-4000-8000-000000000001'),
 ('e3000000-0000-4000-8000-0000000000b1', 'e0000000-0000-4000-8000-000000000003'), ('e3000000-0000-4000-8000-0000000000d1', 'e0000000-0000-4000-8000-000000000002'),
 ('e3000000-0000-4000-8000-0000000000a1', 'e0000000-0000-4000-8000-000000000009');
INSERT INTO study.comment_reports(comment_id, user_id, reason) VALUES
 ('e3000000-0000-4000-8000-0000000000a1', 'e0000000-0000-4000-8000-000000000002', 'spam'), ('e3000000-0000-4000-8000-0000000000b1', 'e0000000-0000-4000-8000-000000000001', 'abuse'),
 ('e3000000-0000-4000-8000-0000000000d1', 'e0000000-0000-4000-8000-000000000003', 'spam');
INSERT INTO study.comment_blocks(blocker_id, blocked_id, source_comment_id) VALUES
 ('e0000000-0000-4000-8000-000000000001', 'e0000000-0000-4000-8000-000000000002', 'e3000000-0000-4000-8000-0000000000b1'),
 ('e0000000-0000-4000-8000-000000000003', 'e0000000-0000-4000-8000-000000000001', 'e3000000-0000-4000-8000-0000000000a1'),
 ('e0000000-0000-4000-8000-000000000003', 'e0000000-0000-4000-8000-000000000009', 'e3000000-0000-4000-8000-0000000000d1');
INSERT INTO study.comment_block_actions(user_id, day, actions) VALUES
 ('e0000000-0000-4000-8000-000000000001', current_date, 2), ('e0000000-0000-4000-8000-000000000002', current_date, 1),
 ('e0000000-0000-4000-8000-000000000009', current_date, 1);
INSERT INTO study.community_terms_acceptances(user_id, version) VALUES
 ('e0000000-0000-4000-8000-000000000001', 'v1'), ('e0000000-0000-4000-8000-000000000002', 'v1'), ('e0000000-0000-4000-8000-000000000009', 'v1');
-- MD suspended LA (source: A1) and LB (source: B1); MD decided on A3 and B1 (moderator source); LA authored an 'author' moderation on A4
INSERT INTO study.comment_suspensions(user_id, actor_id, source_comment_id, reason) VALUES
 ('e0000000-0000-4000-8000-000000000001', 'e0000000-0000-4000-8000-000000000004', 'e3000000-0000-4000-8000-0000000000a1', 'r'),
 ('e0000000-0000-4000-8000-000000000002', 'e0000000-0000-4000-8000-000000000004', 'e3000000-0000-4000-8000-0000000000b1', 'r');
INSERT INTO study.comment_moderations(comment_id, actor_id, status, source) VALUES
 ('e3000000-0000-4000-8000-0000000000a1', NULL, 'held', 'auto_reports'),
 ('e3000000-0000-4000-8000-0000000000a3', 'e0000000-0000-4000-8000-000000000004', 'hidden', 'moderator'),
 ('e3000000-0000-4000-8000-0000000000b1', 'e0000000-0000-4000-8000-000000000004', 'visible', 'moderator'),
 ('e3000000-0000-4000-8000-0000000000b3', 'e0000000-0000-4000-8000-000000000004', 'hidden', 'suspension'),
 ('e3000000-0000-4000-8000-0000000000a4', 'e0000000-0000-4000-8000-000000000001', 'deleted_by_author', 'author'),
 ('e3000000-0000-4000-8000-0000000000b1', 'e0000000-0000-4000-8000-000000000002', 'visible', 'author');
INSERT INTO study.admin_actions(actor_id, action) VALUES ('e0000000-0000-4000-8000-000000000006', 'prepare');
-- MD has also lifted a suspension (lifted_by) of a third user
INSERT INTO study.comment_suspensions(user_id, actor_id, source_comment_id, reason, lifted_at, lifted_by) VALUES
 ('e0000000-0000-4000-8000-000000000003', 'e0000000-0000-4000-8000-000000000004', NULL, 'r', now(), 'e0000000-0000-4000-8000-000000000004');

-- 0. structure and privileges ------------------------------------------------------------------------------------
SELECT pg_temp.assert((study_ops.verify_chain('full')->>'status') = 'ok', 'verify_chain(full) ok with the 0029 objects');
SELECT pg_temp.assert(to_regprocedure('study._erase_refusal(uuid)') IS NOT NULL AND to_regprocedure('study._erase_learner(uuid)') IS NOT NULL
  AND to_regprocedure('study.apagar_dados_da_conta(uuid)') IS NOT NULL AND to_regprocedure('study.apagar_lote_de_estudo(uuid,integer,integer)') IS NOT NULL
  AND to_regprocedure('study._content_revision_sealed()') IS NOT NULL AND to_regprocedure('study.transferir_autoria_editorial(uuid,uuid)') IS NOT NULL
  AND to_regclass('study_private.authorship_transfer') IS NOT NULL, 'the 0029 objects exist');
SELECT pg_temp.assert(NOT EXISTS (SELECT 1 FROM pg_proc p CROSS JOIN unnest(ARRAY['public', 'anon', 'authenticated', 'service_role', 'study_learner']) r
  WHERE p.oid IN (to_regprocedure('study._erase_refusal(uuid)'), to_regprocedure('study._erase_learner(uuid)'), to_regprocedure('study.erase_learner_on_auth_delete()'),
    to_regprocedure('study.apagar_dados_da_conta(uuid)'), to_regprocedure('study.apagar_lote_de_estudo(uuid,integer,integer)'),
    to_regprocedure('study._content_revision_sealed()'), to_regprocedure('study.transferir_autoria_editorial(uuid,uuid)'))
    AND has_function_privilege(r, p.oid, 'EXECUTE')), 'the seven erasure functions are executable by postgres only (not PUBLIC/anon/authenticated/service_role/study_learner)');
SELECT pg_temp.assert(NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid IN (to_regprocedure('study._erase_refusal(uuid)'), to_regprocedure('study._erase_learner(uuid)'),
    to_regprocedure('study.erase_learner_on_auth_delete()'), to_regprocedure('study.apagar_dados_da_conta(uuid)'),
    to_regprocedure('study.apagar_lote_de_estudo(uuid,integer,integer)'), to_regprocedure('study._content_revision_sealed()'),
    to_regprocedure('study.transferir_autoria_editorial(uuid,uuid)'))
    AND (NOT p.prosecdef OR p.proconfig IS DISTINCT FROM ARRAY['search_path=""'] OR pg_get_userbyid(p.proowner) <> 'postgres')),
  'the seven erasure functions: SECURITY DEFINER, search_path="" , owner postgres');
SELECT pg_temp.assert(NOT EXISTS (SELECT 1 FROM unnest(ARRAY['public', 'anon', 'authenticated', 'service_role', 'study_learner']) r
  WHERE has_table_privilege(r, 'study_private.authorship_transfer', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER'))
  AND (SELECT relrowsecurity FROM pg_class WHERE oid = 'study_private.authorship_transfer'::regclass),
  'authorship_transfer: RLS on and no privilege for any client role');
SELECT pg_temp.assert((SELECT p.provolatile = 'v' AND p.prorettype = 'jsonb'::regtype FROM pg_proc p WHERE p.oid = to_regprocedure('study.apagar_dados_da_conta(uuid)'))
  AND (SELECT p.prorettype = 'text'::regtype FROM pg_proc p WHERE p.oid = to_regprocedure('study._erase_refusal(uuid)'))
  AND (SELECT p.prorettype = 'jsonb'::regtype FROM pg_proc p WHERE p.oid = to_regprocedure('study._erase_learner(uuid)')), 'return types: _erase_refusal text, _erase_learner/apagar_dados_da_conta jsonb, VOLATILE');
SELECT pg_temp.assert((SELECT tgfoid = to_regprocedure('study._content_revision_sealed()') FROM pg_trigger WHERE tgname = 'content_revision_sealed' AND tgrelid = 'study.content_revisions'::regclass)
  AND (SELECT count(*) = 4 FROM pg_trigger WHERE tgfoid = to_regprocedure('study._immutable_published()') AND NOT tgisinternal),
  'content_revision_sealed uses the new function; the other four sealed tables keep _immutable_published');
SELECT pg_temp.assert((SELECT count(*) = 8 FROM pg_trigger t WHERE t.tgfoid = to_regprocedure('study._learner_ledger_immutable()') AND NOT t.tgisinternal),
  '0029 did not touch the eight learner/exam triggers of 0026 (_learner_ledger_immutable)');
SELECT pg_temp.assert(position('study._erase_learner' IN (SELECT prosrc FROM pg_proc WHERE oid = to_regprocedure('study.erase_learner_on_auth_delete()'))) > 0
  AND (SELECT count(*) = 1 FROM pg_trigger WHERE tgname = 'study_erase_learner_before_auth_delete' AND tgrelid = 'auth.users'::regclass),
  'the auth.users trigger function delegates to study._erase_learner');
-- CI assert (union, addendum v2 row 6): every study table with a NO ACTION FK to auth.users is named by the erasure code
SELECT pg_temp.assert(NOT EXISTS (SELECT 1 FROM pg_constraint c WHERE c.contype = 'f' AND c.confrelid = 'auth.users'::regclass AND c.connamespace = 'study'::regnamespace
    AND c.confdeltype <> 'c' AND position(replace(c.conrelid::regclass::text, 'study.', '') IN
      (SELECT string_agg(prosrc, ' ') FROM pg_proc WHERE oid IN (to_regprocedure('study._erase_learner(uuid)'), to_regprocedure('study._erase_refusal(uuid)'),
         to_regprocedure('study.apagar_lote_de_estudo(uuid,integer,integer)')))) = 0),
  'every study table with a NO ACTION FK to auth.users appears in _erase_learner / _erase_refusal / apagar_lote_de_estudo (telemetry_* cascade)');
SELECT pg_temp.assert((SELECT count(*) >= 20 FROM pg_constraint c WHERE c.contype = 'f' AND c.confrelid = 'auth.users'::regclass AND c.connamespace = 'study'::regnamespace AND c.confdeltype = 'a'),
  'NO ACTION foreign keys to auth.users are kept (the erasure does not change a foreign key)');
-- every referencing column of the FKs the erasure checks has an index starting with it
SELECT pg_temp.assert(NOT EXISTS (SELECT 1 FROM pg_constraint c WHERE c.contype = 'f' AND c.connamespace = 'study'::regnamespace
    AND c.confrelid IN ('auth.users'::regclass, 'study.comments'::regclass, 'study.exam_answers'::regclass, 'study.learner_attempts'::regclass,
                        'study.learner_sessions'::regclass, 'study.exam_sessions'::regclass, 'study.exam_slots'::regclass, 'study.learner_slots'::regclass)
    AND NOT EXISTS (SELECT 1 FROM pg_index i WHERE i.indrelid = c.conrelid AND i.indisvalid AND i.indkey[0] = c.conkey[1])),
  'every foreign-key column that references auth.users or a row the erasure deletes has an index starting with it');
-- the referential-integrity probes of the erasure use an index (EXPLAIN with enable_seqscan = off: a table with no index on the column would
-- still show a Seq Scan, the only path left); the probe is the one the RI trigger runs: SELECT 1 FROM ONLY child WHERE col = $1 FOR KEY SHARE.
-- This catches a column with no index at all; an index whose FIRST column is another one (a full index scan) is caught by the indkey[0] assert above.
SET LOCAL enable_seqscan = off;
CREATE FUNCTION pg_temp.seq_scans() RETURNS text LANGUAGE plpgsql AS $$
DECLARE c record; plan_txt text; bad text[] := '{}';
BEGIN
  FOR c IN SELECT k.conrelid::regclass AS tbl, a.attname AS col, format_type(a.atttypid, NULL) AS typ
      FROM pg_constraint k JOIN pg_attribute a ON a.attrelid = k.conrelid AND a.attnum = k.conkey[1]
     WHERE k.contype = 'f' AND k.connamespace = 'study'::regnamespace
       AND k.confrelid IN ('auth.users'::regclass, 'study.comments'::regclass, 'study.exam_answers'::regclass, 'study.learner_attempts'::regclass,
                           'study.learner_sessions'::regclass, 'study.exam_sessions'::regclass, 'study.exam_slots'::regclass, 'study.learner_slots'::regclass)
     ORDER BY 1, 2 LOOP
    EXECUTE format('EXPLAIN (FORMAT TEXT) SELECT 1 FROM ONLY %s x WHERE %I = %L::%s FOR KEY SHARE OF x', c.tbl, c.col,
      CASE c.typ WHEN 'uuid' THEN '11111111-1111-4111-8111-111111111111' WHEN 'text' THEN 'x' ELSE '1' END, c.typ) INTO plan_txt;
    IF plan_txt LIKE '%Seq Scan%' THEN bad := bad || (c.tbl::text || '.' || c.col); END IF;
  END LOOP;
  RETURN coalesce(array_to_string(bad, ', '), '');
END $$;
SELECT pg_temp.assert(pg_temp.seq_scans() = '', 'EXPLAIN (enable_seqscan = off): no referential-integrity probe of the erasure needs a Seq Scan');
SET LOCAL enable_seqscan = on;
SELECT pg_temp.assert((SELECT count(*) = 15 FROM pg_class WHERE relnamespace = 'study'::regnamespace AND relkind = 'i' AND relname IN (
  'study_learner_cards_last_attempt', 'study_exam_answers_supersedes', 'study_exam_answers_user', 'study_learner_feedback_user', 'study_exam_feedback_user',
  'study_comments_parent', 'study_comment_likes_user', 'study_comment_reports_user', 'study_content_revisions_created_by', 'study_comment_moderations_actor',
  'study_comment_suspensions_user', 'study_comment_suspensions_actor', 'study_comment_suspensions_lifted_by', 'study_comment_suspensions_source', 'study_admin_actions_actor')),
  'the 15 indexes of the 0029 exist');
-- stored generated columns of content_revisions are exactly the ones the sealed trigger ignores (a future one must be added there)
SELECT pg_temp.assert((SELECT array_agg(attname::text ORDER BY attname) FROM pg_attribute WHERE attrelid = 'study.content_revisions'::regclass AND attgenerated = 's' AND NOT attisdropped)
  = ARRAY['payload_hash', 'search_fts', 'search_text'], 'content_revisions generated columns = the ones excluded by _content_revision_sealed');

-- 1. refusals: the same predicate everywhere, and a refusal has NO effect ------------------------------------------
SELECT pg_temp.assert(study._erase_refusal('e0000000-0000-4000-8000-000000000001') IS NULL, 'a learner with an author moderation is not refused (LA)');
SELECT pg_temp.assert(study._erase_refusal('e0000000-0000-4000-8000-000000000004') = 'MODERATOR_ERASURE_REQUIRES_MAINTAINER', 'moderator (decisions, suspensions) is refused');
SELECT pg_temp.assert(study._erase_refusal('e0000000-0000-4000-8000-000000000005') = 'EDITORIAL_AUTHOR_ERASURE_REQUIRES_MAINTAINER', 'content_revisions author is refused');
SELECT pg_temp.assert(study._erase_refusal('e0000000-0000-4000-8000-000000000006') = 'EDITORIAL_AUTHOR_ERASURE_REQUIRES_MAINTAINER', 'admin_actions actor is refused');
SELECT pg_temp.assert(study._erase_refusal('e0000000-0000-4000-8000-000000000007') = 'EDITORIAL_AUTHOR_ERASURE_REQUIRES_MAINTAINER', 'author of a published revision is refused');
CREATE TEMP TABLE before_refusal AS SELECT u, pg_temp.owned(u) AS j FROM (VALUES ('e0000000-0000-4000-8000-000000000004'::uuid),
  ('e0000000-0000-4000-8000-000000000005'), ('e0000000-0000-4000-8000-000000000006')) v(u);
SELECT pg_temp.expect_error($$SELECT study.apagar_dados_da_conta('e0000000-0000-4000-8000-000000000004')$$, 'MODERATOR_ERASURE_REQUIRES_MAINTAINER');
SELECT pg_temp.expect_error($$SELECT study.apagar_dados_da_conta('e0000000-0000-4000-8000-000000000005')$$, 'EDITORIAL_AUTHOR_ERASURE_REQUIRES_MAINTAINER');
SELECT pg_temp.expect_error($$SELECT study.apagar_dados_da_conta('e0000000-0000-4000-8000-000000000006')$$, 'EDITORIAL_AUTHOR_ERASURE_REQUIRES_MAINTAINER');
SELECT pg_temp.expect_error($$SELECT study.apagar_lote_de_estudo('e0000000-0000-4000-8000-000000000004', 100, 1000)$$, 'MODERATOR_ERASURE_REQUIRES_MAINTAINER');
SELECT pg_temp.expect_error($$SELECT study.apagar_lote_de_estudo('e0000000-0000-4000-8000-000000000005', 100, 1000)$$, 'EDITORIAL_AUTHOR_ERASURE_REQUIRES_MAINTAINER');
SELECT pg_temp.expect_error($$SELECT study.apagar_lote_de_estudo('e0000000-0000-4000-8000-000000000006', 100, 1000)$$, 'EDITORIAL_AUTHOR_ERASURE_REQUIRES_MAINTAINER');
SELECT pg_temp.expect_error($$DELETE FROM auth.users WHERE id = 'e0000000-0000-4000-8000-000000000004'$$, 'MODERATOR_ERASURE_REQUIRES_MAINTAINER');
SELECT pg_temp.expect_error($$DELETE FROM auth.users WHERE id = 'e0000000-0000-4000-8000-000000000005'$$, 'EDITORIAL_AUTHOR_ERASURE_REQUIRES_MAINTAINER');
SELECT pg_temp.expect_error($$DELETE FROM auth.users WHERE id = 'e0000000-0000-4000-8000-000000000006'$$, 'EDITORIAL_AUTHOR_ERASURE_REQUIRES_MAINTAINER');
SELECT pg_temp.assert(NOT EXISTS (SELECT 1 FROM before_refusal b WHERE pg_temp.owned(b.u) IS DISTINCT FROM b.j) AND EXISTS (SELECT 1 FROM auth.users WHERE id = 'e0000000-0000-4000-8000-000000000004')
  AND NOT EXISTS (SELECT 1 FROM study_private.user_erasure), 'refusals (RPC, batch and DELETE FROM auth.users) deleted nothing and left no marker');
SELECT pg_temp.expect_error($$SELECT study.apagar_lote_de_estudo('e0000000-0000-4000-8000-000000000001', 99, 1000)$$, 'LOTE_INVALIDO');
SELECT pg_temp.expect_error($$SELECT study.apagar_lote_de_estudo('e0000000-0000-4000-8000-000000000001', 100, 99)$$, 'LOTE_INVALIDO');
SELECT pg_temp.expect_error($$SELECT study.apagar_lote_de_estudo('e0000000-0000-4000-8000-000000000001', 100001, 1000)$$, 'LOTE_INVALIDO');
SELECT pg_temp.expect_error($$SELECT study.apagar_lote_de_estudo('e0000000-0000-4000-8000-000000000001', NULL, 1000)$$, 'LOTE_INVALIDO');
SELECT pg_temp.expect_error($$SELECT study.apagar_lote_de_estudo(NULL, 100, 1000)$$, 'ERASE_USER_REQUIRED');
SELECT pg_temp.expect_error($$SELECT study.apagar_dados_da_conta(NULL)$$, 'ERASE_USER_REQUIRED');

-- 2. immutability stays (the 0026 triggers decide; the 0029 adds no bypass) -------------------------------------------
-- UPDATE is always refused; DELETE without the user's marker of THIS transaction is refused
-- (addendum v2.1 item 4: exam_sessions has only an UPDATE trigger and learner_cards none, so a DELETE without the marker is NOT asserted for them: pre-existing state,
-- no code path deletes there outside the erasure; service_role has GRANT ALL on exam_sessions. Out of scope here.)
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['learner_sessions', 'learner_slots', 'learner_attempts', 'learner_feedback', 'learner_theory_reads', 'exam_slots', 'exam_answers', 'exam_feedback'] LOOP
    PERFORM pg_temp.expect_error(format('UPDATE study.%I SET %s WHERE %s', t,
      CASE t WHEN 'learner_slots' THEN 'position = position' WHEN 'exam_slots' THEN 'position = position' ELSE 'user_id = user_id' END,
      CASE t WHEN 'learner_slots' THEN 'position >= 0' WHEN 'exam_slots' THEN 'position >= 0' ELSE 'user_id IS NOT NULL' END), 'IMMUTABLE', '55000');
    PERFORM pg_temp.expect_error(format('DELETE FROM study.%I WHERE %s', t,
      CASE t WHEN 'learner_slots' THEN 'position >= 0' WHEN 'exam_slots' THEN 'position >= 0' ELSE 'user_id IS NOT NULL' END), 'IMMUTABLE', '55000');
  END LOOP;
END $$;
SELECT pg_temp.expect_error($$DELETE FROM study.comments WHERE user_id = 'e0000000-0000-4000-8000-000000000001'$$, 'IMMUTABLE', '55000');
-- a marker of another transaction, of another user, or an authorship_transfer marker does not free a DELETE
INSERT INTO study_private.user_erasure(xact, user_id) VALUES (txid_current() + 1, 'e0000000-0000-4000-8000-000000000001');
INSERT INTO study_private.user_erasure(xact, user_id) VALUES (txid_current(), 'e0000000-0000-4000-8000-000000000002');
INSERT INTO study_private.authorship_transfer(xact, user_id) VALUES (txid_current(), 'e0000000-0000-4000-8000-000000000001');
SELECT pg_temp.expect_error($$DELETE FROM study.learner_theory_reads WHERE user_id = 'e0000000-0000-4000-8000-000000000001'$$, 'IMMUTABLE', '55000');
SELECT pg_temp.expect_error($$DELETE FROM study.exam_feedback WHERE user_id = 'e0000000-0000-4000-8000-000000000001'$$, 'IMMUTABLE', '55000');
SELECT pg_temp.expect_error($$DELETE FROM study.comments WHERE user_id = 'e0000000-0000-4000-8000-000000000001'$$, 'IMMUTABLE', '55000');
SELECT pg_temp.expect_error($$UPDATE study.comments SET parent_id = NULL WHERE id = 'e3000000-0000-4000-8000-0000000000b2'$$, 'IMMUTABLE', '55000');
DELETE FROM study_private.user_erasure WHERE true;
DELETE FROM study_private.authorship_transfer WHERE true;
-- the own marker frees the DELETE of THAT user only
INSERT INTO study_private.user_erasure(xact, user_id) VALUES (txid_current(), 'e0000000-0000-4000-8000-000000000002');
SELECT pg_temp.expect_error($$DELETE FROM study.learner_theory_reads WHERE user_id = 'e0000000-0000-4000-8000-000000000001'$$, 'IMMUTABLE', '55000');
SELECT pg_temp.assert(pg_temp.affected($$DELETE FROM study.learner_theory_reads WHERE user_id = 'e0000000-0000-4000-8000-000000000002'$$) = 2, 'the marker of LB frees exactly the DELETE of LB rows (count equals the rows deleted)');
DELETE FROM study_private.user_erasure WHERE true;
INSERT INTO auth.users(id, email) VALUES ('e0000000-0000-4000-8000-0000000000f0', 'f0@x');
SELECT pg_temp.seed_learner('e0000000-0000-4000-8000-0000000000f0', 2, 1, false);   -- unused: keeps the seeded counts of LB comparable below
DELETE FROM auth.users WHERE id = 'e0000000-0000-4000-8000-0000000000f0';
SELECT pg_temp.assert(NOT EXISTS (SELECT 1 FROM study.learner_theory_reads WHERE user_id = 'e0000000-0000-4000-8000-0000000000f0'), 'scratch user (f0) erased through the trigger');
-- re-seed the three theory reads LB lost above (so the later comparison starts from the full seed)
SET LOCAL session_replication_role = replica;
INSERT INTO study.learner_theory_reads(event_id, user_id, subject_id, item_id, revision_id, evidence_hash, request_hash, client_read_at)
  SELECT md5('lbre' || i)::uuid, 'e0000000-0000-4000-8000-000000000002', 'e5000000-0000-4000-8000-000000000001', gen_random_uuid(), gen_random_uuid(), repeat('a', 64), repeat('a', 64), now() FROM generate_series(1, 2) i;
SET LOCAL session_replication_role = origin;

-- 3. as service_role: immutability errors and denied functions -----------------------------------------------------------
GRANT service_role TO postgres;
GRANT study_learner TO postgres;
SET LOCAL ROLE service_role;
SELECT pg_temp.expect_error($$UPDATE study.learner_attempts SET correct = NOT correct WHERE user_id = 'e0000000-0000-4000-8000-000000000002'$$, 'IMMUTABLE', '55000');
SELECT pg_temp.expect_error($$UPDATE study.exam_answers SET correct = NOT correct WHERE user_id = 'e0000000-0000-4000-8000-000000000002'$$, 'IMMUTABLE', '55000');
SELECT pg_temp.expect_error($$DELETE FROM study.learner_attempts WHERE user_id = 'e0000000-0000-4000-8000-000000000002'$$, 'permission denied', '42501');
SELECT pg_temp.expect_error($$DELETE FROM study.exam_answers WHERE user_id = 'e0000000-0000-4000-8000-000000000002'$$, 'IMMUTABLE', '55000');
SELECT pg_temp.expect_error($$DELETE FROM study.comments WHERE user_id = 'e0000000-0000-4000-8000-000000000002'$$, 'IMMUTABLE', '55000');
SELECT pg_temp.expect_error($$UPDATE study.comments SET parent_id = NULL WHERE id = 'e3000000-0000-4000-8000-0000000000b2'$$, 'IMMUTABLE', '55000');
SELECT pg_temp.expect_error($$INSERT INTO study_private.user_erasure(xact, user_id) VALUES (txid_current(), 'e0000000-0000-4000-8000-000000000002')$$, 'permission denied', '42501');
SELECT pg_temp.expect_error($$INSERT INTO study_private.authorship_transfer(xact, user_id) VALUES (txid_current(), 'e0000000-0000-4000-8000-000000000002')$$, 'permission denied', '42501');
SELECT pg_temp.expect_error($$SELECT study.apagar_dados_da_conta('e0000000-0000-4000-8000-000000000002')$$, 'permission denied', '42501');
SELECT pg_temp.expect_error($$SELECT study.apagar_lote_de_estudo('e0000000-0000-4000-8000-000000000002', 100, 1000)$$, 'permission denied', '42501');
SELECT pg_temp.expect_error($$SELECT study._erase_learner('e0000000-0000-4000-8000-000000000002')$$, 'permission denied', '42501');
SELECT pg_temp.expect_error($$SELECT study._erase_refusal('e0000000-0000-4000-8000-000000000002')$$, 'permission denied', '42501');
SELECT pg_temp.expect_error($$SELECT study.transferir_autoria_editorial('e0000000-0000-4000-8000-000000000004', 'e0000000-0000-4000-8000-000000000008')$$, 'permission denied', '42501');
SELECT pg_temp.expect_error($$SELECT study._content_revision_sealed()$$, 'permission denied', '42501');
RESET ROLE;
SET LOCAL ROLE study_learner;
SELECT pg_temp.expect_error($$SELECT study.apagar_dados_da_conta('e0000000-0000-4000-8000-000000000002')$$, 'permission denied', '42501');
SELECT pg_temp.expect_error($$SELECT study.apagar_lote_de_estudo('e0000000-0000-4000-8000-000000000002', 100, 1000)$$, 'permission denied', '42501');
RESET ROLE;
REVOKE service_role FROM postgres;
REVOKE study_learner FROM postgres;

-- 4. erasure through the RPC body: counts equal the seeded rows, nothing of anybody else is touched ----------------------------
CREATE TEMP TABLE snap_b AS SELECT pg_temp.owned('e0000000-0000-4000-8000-000000000002') AS j;
CREATE TEMP TABLE snap_others AS SELECT (SELECT count(*) FROM study.comments WHERE user_id <> 'e0000000-0000-4000-8000-000000000001') AS comments_others,
  (SELECT count(*) FROM study.comment_block_actions WHERE user_id <> 'e0000000-0000-4000-8000-000000000001') AS actions_others,
  (SELECT count(*) FROM study.learner_attempts WHERE user_id <> 'e0000000-0000-4000-8000-000000000001') AS attempts_others;
CREATE TEMP TABLE exp_a AS SELECT pg_temp.owned('e0000000-0000-4000-8000-000000000001') AS j;
SELECT pg_temp.assert((SELECT bool_and(value::bigint > 0) FROM exp_a, jsonb_each_text(exp_a.j)), 'setup: every category is seeded for LA (counts > 0)');
CREATE TEMP TABLE got_a AS SELECT study.apagar_dados_da_conta('e0000000-0000-4000-8000-000000000001') AS j;
SELECT pg_temp.assert((SELECT g.j = e.j FROM got_a g, exp_a e), 'apagar_dados_da_conta returns, per table, exactly the number of seeded rows of LA');
SELECT pg_temp.assert(pg_temp.total(pg_temp.owned('e0000000-0000-4000-8000-000000000001')) = 0, 'no row of LA is left in any study table');
-- what LB shares with LA (likes, reports, blocks and replies between them) legitimately disappears with LA's comments and blocks; the rest is LB's own
SELECT pg_temp.assert((SELECT (pg_temp.owned('e0000000-0000-4000-8000-000000000002') - ARRAY['comment_blocks', 'comment_likes', 'comment_reports', 'comment_replies_detached'])
    = (j - ARRAY['comment_blocks', 'comment_likes', 'comment_reports', 'comment_replies_detached']) FROM snap_b),
  'LB rows are untouched (counts per table equal the snapshot; interactions with LA are the only ones that went)');
SELECT pg_temp.assert((SELECT comments_others = (SELECT count(*) FROM study.comments WHERE user_id <> 'e0000000-0000-4000-8000-000000000001')
   AND actions_others = (SELECT count(*) FROM study.comment_block_actions WHERE user_id <> 'e0000000-0000-4000-8000-000000000001')
   AND attempts_others = (SELECT count(*) FROM study.learner_attempts WHERE user_id <> 'e0000000-0000-4000-8000-000000000001') FROM snap_others),
  'comments, block counters and attempts of other users are untouched');
SELECT pg_temp.assert((SELECT count(*) = 2 FROM study.comments WHERE id IN ('e3000000-0000-4000-8000-0000000000b2', 'e3000000-0000-4000-8000-0000000000b3') AND parent_id IS NULL),
  'replies of LB to LA comments stay with parent_id NULL');
SELECT pg_temp.assert((SELECT count(*) = 1 FROM study.comment_block_actions WHERE user_id = 'e0000000-0000-4000-8000-000000000002')
  AND (SELECT count(*) = 1 FROM study.community_terms_acceptances WHERE user_id = 'e0000000-0000-4000-8000-000000000002')
  AND (SELECT count(*) = 1 FROM study.comment_moderations WHERE comment_id = 'e3000000-0000-4000-8000-0000000000b1' AND source = 'author'), 'the counter, terms and author moderation of LB survive');
SELECT pg_temp.assert((SELECT count(*) = 1 FROM study.comment_blocks WHERE blocker_id = 'e0000000-0000-4000-8000-000000000003' AND blocked_id = 'e0000000-0000-4000-8000-000000000009')
  AND NOT EXISTS (SELECT 1 FROM study.comment_blocks WHERE blocker_id = 'e0000000-0000-4000-8000-000000000001' OR blocked_id = 'e0000000-0000-4000-8000-000000000001'), 'blocks by and against LA are gone, others stay');
SELECT pg_temp.assert((SELECT count(*) = 1 FROM study.comment_suspensions WHERE user_id = 'e0000000-0000-4000-8000-000000000002' AND source_comment_id IS NOT NULL), 'the suspension of LB (source: LB comment) stays');
SELECT pg_temp.assert(NOT EXISTS (SELECT 1 FROM study_private.user_erasure), 'the RPC removed its own marker');
SELECT pg_temp.assert(pg_temp.total(study.apagar_dados_da_conta('e0000000-0000-4000-8000-000000000001')) = 0, 'a second call is idempotent (all counts 0)');
SELECT pg_temp.assert((SELECT bool_and(value::bigint = 0) FROM jsonb_each_text(pg_temp.owned('e0000000-0000-4000-8000-000000000001'))), 'still nothing of LA after the second call');
-- the user row is still there (the RPC erases data only); the auth.users DELETE then works and finds nothing to refuse
DELETE FROM auth.users WHERE id = 'e0000000-0000-4000-8000-000000000001';
SELECT pg_temp.assert(NOT EXISTS (SELECT 1 FROM auth.users WHERE id = 'e0000000-0000-4000-8000-000000000001'), 'DELETE FROM auth.users works after the RPC (two transactions in production)');

-- 5. erasure through DELETE FROM auth.users (the Dashboard path): same body, same result ---------------------------------------
CREATE TEMP TABLE exp_z AS SELECT pg_temp.owned('e0000000-0000-4000-8000-000000000009') AS j;
SELECT pg_temp.assert((SELECT bool_and(value::bigint > 0) FROM exp_z, jsonb_each_text(exp_z.j) WHERE key NOT IN ('comment_moderations', 'comment_suspensions', 'comment_block_actions')) AND (SELECT (j->>'comments')::int = 1 FROM exp_z),
  'setup: LZ has rows in the main tables');
DELETE FROM auth.users WHERE id = 'e0000000-0000-4000-8000-000000000009';
SELECT pg_temp.assert(NOT EXISTS (SELECT 1 FROM auth.users WHERE id = 'e0000000-0000-4000-8000-000000000009') AND pg_temp.total(pg_temp.owned('e0000000-0000-4000-8000-000000000009')) = 0,
  'DELETE FROM auth.users erases every row of LZ');
SELECT pg_temp.assert((SELECT (pg_temp.owned('e0000000-0000-4000-8000-000000000002') - ARRAY['comment_blocks', 'comment_likes', 'comment_reports', 'comment_replies_detached'])
    = (j - ARRAY['comment_blocks', 'comment_likes', 'comment_reports', 'comment_replies_detached']) FROM snap_b) AND EXISTS (SELECT 1 FROM study.comments WHERE id = 'e3000000-0000-4000-8000-0000000000d2' AND parent_id IS NULL),
  'LB rows untouched; the reply of LB under a LZ comment stays with parent_id NULL');
SELECT pg_temp.assert(NOT EXISTS (SELECT 1 FROM study_private.user_erasure), 'the trigger removed its marker');
-- a marker owned by the caller (the RPC transaction) is neither duplicated nor deleted by the trigger
SELECT pg_temp.seed_learner('e0000000-0000-4000-8000-0000000000f1', 2, 1, true);
INSERT INTO study_private.user_erasure(xact, user_id) VALUES (txid_current(), 'e0000000-0000-4000-8000-0000000000f1');
SELECT pg_temp.assert(pg_temp.total(study._erase_learner('e0000000-0000-4000-8000-0000000000f1')) > 0
  AND EXISTS (SELECT 1 FROM study_private.user_erasure WHERE xact = txid_current() AND user_id = 'e0000000-0000-4000-8000-0000000000f1'), 'a caller-owned marker is left in place by _erase_learner');
DELETE FROM study_private.user_erasure WHERE true;
DELETE FROM auth.users WHERE id = 'e0000000-0000-4000-8000-0000000000f1';

-- 6. batches: resumable, same table names, nothing of others, then the final call finishes -------------------------------------
SELECT pg_temp.seed_learner('e0000000-0000-4000-8000-00000000000a', 2200, 2500, true);   -- LL: 22k slots/attempts, 2.5k cards, 11k feedback
CREATE TEMP TABLE exp_l AS SELECT pg_temp.owned('e0000000-0000-4000-8000-00000000000a') AS j;
CREATE TEMP TABLE batches (n serial, restante boolean, contagens jsonb, ms numeric);
DO $$
DECLARE r jsonb; t0 timestamptz; i int := 0;
BEGIN
  LOOP
    t0 := clock_timestamp();
    r := study.apagar_lote_de_estudo('e0000000-0000-4000-8000-00000000000a', 100, 100);
    INSERT INTO batches(restante, contagens, ms) VALUES ((r->>'restante')::boolean, r->'contagens', extract(milliseconds FROM clock_timestamp() - t0));
    i := i + 1;
    EXIT WHEN NOT (r->>'restante')::boolean;
    IF i > 400 THEN RAISE EXCEPTION 'batches did not converge'; END IF;
  END LOOP;
END $$;
SELECT pg_temp.assert((SELECT count(*) > 2 FROM batches) AND (SELECT bool_or(restante) FROM batches) AND NOT (SELECT restante FROM batches ORDER BY n DESC LIMIT 1),
  'a 100 ms budget with 100-row steps needs several calls: restante is true until the last one (resumable)');
SELECT pg_temp.assert((SELECT max(ms) < 2000 FROM batches), 'every call of the batch stays well under 2 s');
CREATE TEMP TABLE sum_l AS SELECT key, sum(value::bigint) AS n FROM batches, jsonb_each_text(contagens) GROUP BY key;
SELECT pg_temp.assert(NOT EXISTS (SELECT 1 FROM exp_l e, jsonb_each_text(pg_temp.owned_batch('e0000000-0000-4000-8000-00000000000a') /* now empty */) x WHERE false)
  AND (SELECT jsonb_object_agg(key, n) FROM sum_l) = (SELECT e.j - ARRAY['comment_blocks', 'comment_block_actions', 'community_terms_acceptances', 'comment_suspensions',
      'comment_likes', 'comment_reports', 'comment_moderations', 'comment_replies_detached', 'comments', 'telemetry_devices', 'telemetry_daily', 'telemetry_loss_daily'] FROM exp_l e),
  'the accumulated counts of the batches equal the seeded rows, per table (the same keys as _erase_learner)');
SELECT pg_temp.assert(pg_temp.total(pg_temp.owned_batch('e0000000-0000-4000-8000-00000000000a')) = 0 AND (SELECT (j->>'telemetry_devices')::int > 0 FROM (SELECT pg_temp.owned('e0000000-0000-4000-8000-00000000000a') AS j) q),
  'batches deleted the learner and exam tables only (telemetry stays for the final call)');
SELECT pg_temp.assert((SELECT (pg_temp.owned('e0000000-0000-4000-8000-000000000002') - ARRAY['comment_blocks', 'comment_likes', 'comment_reports', 'comment_replies_detached'])
    = (j - ARRAY['comment_blocks', 'comment_likes', 'comment_reports', 'comment_replies_detached']) FROM snap_b), 'LB rows are untouched by the batches');
SELECT pg_temp.assert(NOT EXISTS (SELECT 1 FROM study_private.user_erasure), 'every batch removed its own marker');
SELECT pg_temp.assert((SELECT bool_and(value::bigint = 0) FROM jsonb_each_text(study.apagar_lote_de_estudo('e0000000-0000-4000-8000-00000000000a', 100, 100)->'contagens'))
  AND NOT (study.apagar_lote_de_estudo('e0000000-0000-4000-8000-00000000000a', 100, 100)->>'restante')::boolean, 'a batch after the end returns {restante:false} with zero counts');
SELECT pg_temp.assert(pg_temp.total(study.apagar_dados_da_conta('e0000000-0000-4000-8000-00000000000a') - ARRAY['learner_cards', 'learner_feedback', 'learner_attempts', 'learner_slots', 'learner_sessions',
  'learner_theory_reads', 'exam_feedback', 'exam_answers', 'exam_slots', 'exam_sessions']) = 2 + 3 + 1   -- telemetry_devices 2, telemetry_daily 3, telemetry_loss_daily 1
  AND pg_temp.total(pg_temp.owned('e0000000-0000-4000-8000-00000000000a')) = 0, 'the final call finishes the rest (telemetry) after the batches');
-- exam answers go newest first (supersedes_event_id): a batch of 100 over a long chain of superseding answers never violates the self-FK
SELECT pg_temp.seed_learner('e0000000-0000-4000-8000-0000000000f2', 1, 1, true);
SET LOCAL session_replication_role = replica;
INSERT INTO study.exam_answers(event_id, user_id, session_id, slot_id, answer, correct, request_hash, supersedes_event_id)
  SELECT md5('chain' || k)::uuid, 'e0000000-0000-4000-8000-0000000000f2', md5('e0000000-0000-4000-8000-0000000000f2x')::uuid, md5('e0000000-0000-4000-8000-0000000000f2xs2')::uuid, '{}', true, repeat('c', 64),
         CASE WHEN k = 1 THEN md5('e0000000-0000-4000-8000-0000000000f2xa2')::uuid ELSE md5('chain' || (k - 1))::uuid END
    FROM generate_series(1, 450) k;
SET LOCAL session_replication_role = origin;
SELECT pg_temp.assert((SELECT count(*) = 454 FROM study.exam_answers WHERE user_id = 'e0000000-0000-4000-8000-0000000000f2'), 'setup: 450 superseding answers in a chain');
DO $$ DECLARE r jsonb; BEGIN
  LOOP
    r := study.apagar_lote_de_estudo('e0000000-0000-4000-8000-0000000000f2', 100, 5000);
    EXIT WHEN NOT (r->>'restante')::boolean;
  END LOOP;
END $$;
SELECT pg_temp.assert(NOT EXISTS (SELECT 1 FROM study.exam_answers WHERE user_id = 'e0000000-0000-4000-8000-0000000000f2'), 'the superseding chain is deleted newest first, in steps of 100, without violating supersedes_event_id');
DELETE FROM auth.users WHERE id = 'e0000000-0000-4000-8000-0000000000f2';

-- 7. editorial authorship transfer ----------------------------------------------------------------------------------------
SELECT pg_temp.expect_error($$SELECT study.transferir_autoria_editorial('e0000000-0000-4000-8000-000000000007', 'e0000000-0000-4000-8000-00000000000b')$$, 'SENTINELA_INVALIDA');
SELECT pg_temp.expect_error($$SELECT study.transferir_autoria_editorial('e0000000-0000-4000-8000-000000000007', 'e0000000-0000-4000-8000-000000000002')$$, 'SENTINELA_INVALIDA');
SELECT pg_temp.expect_error($$SELECT study.transferir_autoria_editorial('e0000000-0000-4000-8000-000000000008', 'e0000000-0000-4000-8000-000000000008')$$, 'SENTINELA_INVALIDA');
SELECT pg_temp.expect_error($$SELECT study.transferir_autoria_editorial(NULL, 'e0000000-0000-4000-8000-000000000008')$$, 'SENTINELA_INVALIDA');
SELECT pg_temp.expect_error($$SELECT study.transferir_autoria_editorial('e0000000-0000-4000-8000-000000000007', 'e0000000-0000-4000-8000-0000000000ee')$$, 'SENTINELA_INVALIDA');
-- the published revision stays sealed against everything but the transfer
SELECT pg_temp.expect_error($$UPDATE study.content_revisions SET created_by = 'e0000000-0000-4000-8000-000000000008' WHERE id = 'e2000000-0000-4000-8000-000000000003'$$, 'IMMUTABLE_PUBLISHED', '55000');
SELECT pg_temp.expect_error($$DELETE FROM study.content_revisions WHERE id = 'e2000000-0000-4000-8000-000000000003'$$, 'IMMUTABLE_PUBLISHED', '55000');
INSERT INTO study_private.user_erasure(xact, user_id) VALUES (txid_current(), 'e0000000-0000-4000-8000-000000000007');
SELECT pg_temp.expect_error($$UPDATE study.content_revisions SET created_by = 'e0000000-0000-4000-8000-000000000008' WHERE id = 'e2000000-0000-4000-8000-000000000003'$$, 'IMMUTABLE_PUBLISHED', '55000');
DELETE FROM study_private.user_erasure WHERE true;
INSERT INTO study_private.authorship_transfer(xact, user_id) VALUES (txid_current(), 'e0000000-0000-4000-8000-000000000007');
SELECT pg_temp.expect_error($$UPDATE study.content_revisions SET created_by = 'e0000000-0000-4000-8000-000000000008', payload = '{"stem": "changed"}' WHERE id = 'e2000000-0000-4000-8000-000000000003'$$, 'IMMUTABLE_PUBLISHED', '55000');
SELECT pg_temp.expect_error($$UPDATE study.content_revisions SET created_by = 'e0000000-0000-4000-8000-000000000008', author_label = 'changed' WHERE id = 'e2000000-0000-4000-8000-000000000003'$$, 'IMMUTABLE_PUBLISHED', '55000');
SELECT pg_temp.expect_error($$UPDATE study.content_revisions SET status = 'draft', created_by = 'e0000000-0000-4000-8000-000000000008' WHERE id = 'e2000000-0000-4000-8000-000000000003'$$, 'IMMUTABLE_PUBLISHED', '55000');
SELECT pg_temp.expect_error($$DELETE FROM study.content_revisions WHERE id = 'e2000000-0000-4000-8000-000000000003'$$, 'IMMUTABLE_PUBLISHED', '55000');
SELECT pg_temp.assert(pg_temp.affected($$UPDATE study.content_revisions SET created_by = 'e0000000-0000-4000-8000-000000000008' WHERE id = 'e2000000-0000-4000-8000-000000000003'$$) = 1,
  'with the authorship_transfer marker of OLD.created_by, only created_by of a PUBLISHED revision may change');
DELETE FROM study_private.authorship_transfer WHERE true;
-- put the author back (the marker of the CURRENT created_by authorises the move), so the function below has something to transfer
INSERT INTO study_private.authorship_transfer(xact, user_id) VALUES (txid_current(), 'e0000000-0000-4000-8000-000000000008');
UPDATE study.content_revisions SET created_by = 'e0000000-0000-4000-8000-000000000007' WHERE id = 'e2000000-0000-4000-8000-000000000003';
DELETE FROM study_private.authorship_transfer WHERE true;
-- the function: revision (published and draft), admin_actions, moderations and suspensions move to the sentinel
CREATE TEMP TABLE tr_p AS SELECT study.transferir_autoria_editorial('e0000000-0000-4000-8000-000000000007', 'e0000000-0000-4000-8000-000000000008') AS j;
SELECT pg_temp.assert((SELECT (j->>'content_revisions')::int = 1 AND (j->>'admin_actions')::int = 0 AND (j->>'comment_moderations')::int = 0 FROM tr_p)
  AND (SELECT created_by = 'e0000000-0000-4000-8000-000000000008' AND status = 'published' AND payload = '{"stem": "published"}' AND published_seq = 900000001
       FROM study.content_revisions WHERE id = 'e2000000-0000-4000-8000-000000000003'), 'transfer of a PUBLISHED revision: created_by -> sentinel, everything else intact');
SELECT pg_temp.assert(NOT EXISTS (SELECT 1 FROM study_private.authorship_transfer) AND study._erase_refusal('e0000000-0000-4000-8000-000000000007') IS NULL,
  'the transfer marker is removed and the author is no longer refused');
SELECT pg_temp.expect_error($$UPDATE study.content_revisions SET payload = '{"stem": "after"}' WHERE id = 'e2000000-0000-4000-8000-000000000003'$$, 'IMMUTABLE_PUBLISHED', '55000');
SELECT pg_temp.assert((SELECT payload_hash IS NOT NULL AND search_text IS NOT NULL FROM study.content_revisions WHERE id = 'e2000000-0000-4000-8000-000000000003'),
  'generated columns of the transferred revision are intact (recomputed after the BEFORE trigger)');
CREATE TEMP TABLE tr_e AS SELECT study.transferir_autoria_editorial('e0000000-0000-4000-8000-000000000005', 'e0000000-0000-4000-8000-000000000008') AS j;
SELECT pg_temp.assert((SELECT (j->>'content_revisions')::int = 1 FROM tr_e) AND (SELECT created_by = 'e0000000-0000-4000-8000-000000000008' FROM study.content_revisions WHERE id = 'e2000000-0000-4000-8000-000000000002')
  AND study._erase_refusal('e0000000-0000-4000-8000-000000000005') IS NULL, 'transfer of a DRAFT revision');
CREATE TEMP TABLE tr_a AS SELECT study.transferir_autoria_editorial('e0000000-0000-4000-8000-000000000006', 'e0000000-0000-4000-8000-000000000008') AS j;
SELECT pg_temp.assert((SELECT (j->>'admin_actions')::int = 1 FROM tr_a) AND (SELECT count(*) = 1 FROM study.admin_actions WHERE actor_id = 'e0000000-0000-4000-8000-000000000008')
  AND study._erase_refusal('e0000000-0000-4000-8000-000000000006') IS NULL, 'transfer of admin_actions');
CREATE TEMP TABLE tr_m AS SELECT study.transferir_autoria_editorial('e0000000-0000-4000-8000-000000000004', 'e0000000-0000-4000-8000-000000000008') AS j;
SELECT pg_temp.assert((SELECT (j->>'comment_moderations')::int = 2 AND (j->>'comment_suspensions_actor')::int = 2 AND (j->>'comment_suspensions_lifted')::int = 1 FROM tr_m)  -- the decision on A3 and the suspension of LA went with LA's erasure above
  AND NOT EXISTS (SELECT 1 FROM study.comment_moderations WHERE actor_id = 'e0000000-0000-4000-8000-000000000004')
  AND NOT EXISTS (SELECT 1 FROM study.comment_suspensions WHERE actor_id = 'e0000000-0000-4000-8000-000000000004' OR lifted_by = 'e0000000-0000-4000-8000-000000000004')
  AND study._erase_refusal('e0000000-0000-4000-8000-000000000004') IS NULL, 'transfer of moderator decisions and suspensions (actor_id, lifted_by)');
SELECT pg_temp.assert((SELECT count(*) = 2 FROM study.comment_moderations WHERE actor_id = 'e0000000-0000-4000-8000-000000000008' AND source IN ('moderator', 'suspension'))
  AND (SELECT count(*) = 1 FROM study.comment_moderations WHERE actor_id = 'e0000000-0000-4000-8000-000000000002' AND source = 'author'), 'only moderator/suspension decisions moved; author moderations stayed');
-- now the former refused accounts erase cleanly, with their own data
SELECT pg_temp.assert(pg_temp.total(study.apagar_dados_da_conta('e0000000-0000-4000-8000-000000000004')) > 0 AND pg_temp.total(pg_temp.owned('e0000000-0000-4000-8000-000000000004')) = 0,
  'after the transfer the ex-moderator is erased by the RPC body');
DELETE FROM auth.users WHERE id IN ('e0000000-0000-4000-8000-000000000004', 'e0000000-0000-4000-8000-000000000005', 'e0000000-0000-4000-8000-000000000006', 'e0000000-0000-4000-8000-000000000007');
SELECT pg_temp.assert((SELECT count(*) = 0 FROM auth.users WHERE id IN ('e0000000-0000-4000-8000-000000000004', 'e0000000-0000-4000-8000-000000000005', 'e0000000-0000-4000-8000-000000000006', 'e0000000-0000-4000-8000-000000000007')),
  'DELETE FROM auth.users works for the four former refusals after the transfer');
SELECT pg_temp.expect_error($$DELETE FROM auth.users WHERE id = 'e0000000-0000-4000-8000-000000000008'$$, 'EDITORIAL_AUTHOR_ERASURE_REQUIRES_MAINTAINER');

-- 8. the whole thing under pg-safeupdate semantics: no DELETE/UPDATE without WHERE in the new bodies -------------------------
SELECT pg_temp.assert((SELECT count(*) = 0 FROM pg_proc p WHERE p.oid IN (to_regprocedure('study._erase_refusal(uuid)'), to_regprocedure('study._erase_learner(uuid)'),
    to_regprocedure('study.apagar_dados_da_conta(uuid)'), to_regprocedure('study.apagar_lote_de_estudo(uuid,integer,integer)'), to_regprocedure('study.transferir_autoria_editorial(uuid,uuid)'))
    AND p.prosrc ~* '(delete\s+from\s+[a-z_.]+|update\s+[a-z_.]+\s+set\s+[^;]*)\s*;' AND p.prosrc !~* 'where'), 'no unfiltered DELETE/UPDATE statement ends a body without WHERE (coarse check; the unit test is exact)');
SELECT pg_temp.assert(NOT EXISTS (SELECT 1 FROM study_private.user_erasure) AND NOT EXISTS (SELECT 1 FROM study_private.authorship_transfer), 'no marker is left behind by the whole test');

ROLLBACK;
\echo 'test_account_erasure.sql: ALL PASSED'
