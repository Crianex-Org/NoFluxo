-- Account erasure for the study schema (self-service deletion of the NoFluxo / NoFluxo dos Estudos account).
-- Plans: plans/2026-10-18_exclusao-de-conta-autoatendimento.md (v3.1) and plans/2026-10-19_exclusao-conta-adendo-producao.md
-- (v2.1; the addendum wins). Apply ONLY through the generated bundle (scripts/studies/build_prod_apply.py), after 0027/0028.
--
-- One erasure body, two entry points (addendum decision c):
--   study._erase_refusal(uuid)        -> NULL or the refusal code (editorial author / moderator); one predicate for the summary,
--                                        the batches and the erasure itself
--   study._erase_learner(uuid)        -> the body that 0026/0027 kept inside the BEFORE DELETE trigger on auth.users, with row counts
--   study.erase_learner_on_auth_delete() now delegates to _erase_learner (Dashboard / deleteUser keep working, same marker)
--   study.apagar_dados_da_conta(uuid) -> the same body for the public RPC (public.excluir_dados_da_conta), returns the counts
--   study.apagar_lote_de_estudo(uuid,int,int) -> idempotent, resumable batches of the voluminous learner/exam tables, so the RPC
--                                        stays under the 8 s statement_timeout of the PostgREST role (plan 4.7)
-- The marker is study_private.user_erasure (0026), accepted by study._learner_ledger_immutable and by the comment guard (0027):
-- no other bypass exists. Editorial authorship moves to a sentinel account through study.transferir_autoria_editorial, authorised
-- by its own marker study_private.authorship_transfer (never by the erasure marker).
-- Every DELETE/UPDATE has a WHERE (pg-safeupdate is preloaded for the PostgREST role). All functions are SECURITY DEFINER,
-- owner postgres, search_path '' and executable by nobody but postgres (service_role reaches them through public.* functions only).
-- Indexes: every referencing column of a foreign key to auth.users / study.comments / study.exam_answers / study.learner_attempts
-- that had none, so the NO ACTION checks of the erasure never scan a table (creation takes a brief SHARE lock on small tables).
--
-- REVERSAL (maintainer, one transaction; restores the 0027 trigger body and the 0001 trigger function):
--   (1) CREATE OR REPLACE study.erase_learner_on_auth_delete() with the body of 202610120027 section 9;
--   (2) CREATE OR REPLACE TRIGGER content_revision_sealed ... EXECUTE FUNCTION study._immutable_published();
--   (3) DROP FUNCTION study.transferir_autoria_editorial(uuid,uuid), study._content_revision_sealed(),
--       study.apagar_lote_de_estudo(uuid,int,int), study.apagar_dados_da_conta(uuid), study._erase_learner(uuid),
--       study._erase_refusal(uuid); DROP TABLE study_private.authorship_transfer;
--   (4) DROP INDEX study.study_learner_cards_last_attempt, study_exam_answers_supersedes, study_exam_answers_user,
--       study_learner_feedback_user, study_exam_feedback_user, study_comments_parent, study_comment_likes_user,
--       study_comment_reports_user, study_content_revisions_created_by, study_comment_moderations_actor,
--       study_comment_suspensions_user, study_comment_suspensions_actor, study_comment_suspensions_lifted_by,
--       study_comment_suspensions_source, study_admin_actions_actor;
--   (5) remove the 0029 row from study_ops.migration_ledger (and from supabase_migrations.schema_migrations locally).
BEGIN;

-- 1. refusal predicate (the same text the 0027 trigger used, now shared)
CREATE FUNCTION study._erase_refusal(p_user uuid) RETURNS text
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $fn$
BEGIN
  -- Editorial history needs an accountable author: transfer it to the sentinel first (study.transferir_autoria_editorial).
  IF EXISTS (SELECT 1 FROM study.content_revisions WHERE created_by = p_user)
     OR EXISTS (SELECT 1 FROM study.admin_actions WHERE actor_id = p_user) THEN
    RETURN 'EDITORIAL_AUTHOR_ERASURE_REQUIRES_MAINTAINER';
  END IF;
  -- A moderator keeps accountability: erasing the user would delete decisions or free suspended users.
  IF EXISTS (SELECT 1 FROM study.comment_moderations WHERE actor_id = p_user AND source IN ('moderator', 'suspension'))
     OR EXISTS (SELECT 1 FROM study.comment_suspensions WHERE actor_id = p_user OR lifted_by = p_user) THEN
    RETURN 'MODERATOR_ERASURE_REQUIRES_MAINTAINER';
  END IF;
  RETURN NULL;
END
$fn$;

-- 2. the erasure body (extracted from study.erase_learner_on_auth_delete of 0027); raises on refusal, returns row counts
CREATE FUNCTION study._erase_learner(p_user uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $fn$
DECLARE v_marked boolean; v_code text; n jsonb := '{}'; c bigint;
BEGIN
  IF p_user IS NULL THEN RAISE EXCEPTION 'ERASE_USER_REQUIRED'; END IF;
  v_code := study._erase_refusal(p_user);
  IF v_code IS NOT NULL THEN RAISE EXCEPTION '%', v_code; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(p_user::text, 714007));
  PERFORM pg_advisory_xact_lock(hashtextextended(p_user::text, 17));
  PERFORM pg_advisory_xact_lock(hashtextextended(p_user::text, 812041));
  -- Likes, replies, reports and blocks by others wait here and fail with 23503 after the commit.
  PERFORM 1 FROM study.comments WHERE user_id = p_user FOR UPDATE;
  -- The marker may already belong to the caller: then it is not ours to delete.
  INSERT INTO study_private.user_erasure(xact, user_id) VALUES (txid_current(), p_user) ON CONFLICT DO NOTHING RETURNING true INTO v_marked;
  DELETE FROM study.learner_cards WHERE user_id = p_user;
  GET DIAGNOSTICS c = ROW_COUNT; n := n || jsonb_build_object('learner_cards', c);
  DELETE FROM study.learner_feedback WHERE user_id = p_user;
  GET DIAGNOSTICS c = ROW_COUNT; n := n || jsonb_build_object('learner_feedback', c);
  DELETE FROM study.learner_attempts WHERE user_id = p_user;
  GET DIAGNOSTICS c = ROW_COUNT; n := n || jsonb_build_object('learner_attempts', c);
  DELETE FROM study.learner_slots WHERE session_id IN (SELECT id FROM study.learner_sessions WHERE user_id = p_user);
  GET DIAGNOSTICS c = ROW_COUNT; n := n || jsonb_build_object('learner_slots', c);
  DELETE FROM study.learner_sessions WHERE user_id = p_user;
  GET DIAGNOSTICS c = ROW_COUNT; n := n || jsonb_build_object('learner_sessions', c);
  DELETE FROM study.learner_theory_reads WHERE user_id = p_user;
  GET DIAGNOSTICS c = ROW_COUNT; n := n || jsonb_build_object('learner_theory_reads', c);
  DELETE FROM study.exam_feedback WHERE user_id = p_user;
  GET DIAGNOSTICS c = ROW_COUNT; n := n || jsonb_build_object('exam_feedback', c);
  DELETE FROM study.exam_answers WHERE user_id = p_user;
  GET DIAGNOSTICS c = ROW_COUNT; n := n || jsonb_build_object('exam_answers', c);
  DELETE FROM study.exam_slots WHERE session_id IN (SELECT id FROM study.exam_sessions WHERE user_id = p_user);
  GET DIAGNOSTICS c = ROW_COUNT; n := n || jsonb_build_object('exam_slots', c);
  DELETE FROM study.exam_sessions WHERE user_id = p_user;
  GET DIAGNOSTICS c = ROW_COUNT; n := n || jsonb_build_object('exam_sessions', c);
  DELETE FROM study.comment_blocks WHERE blocker_id = p_user OR blocked_id = p_user;
  GET DIAGNOSTICS c = ROW_COUNT; n := n || jsonb_build_object('comment_blocks', c);
  DELETE FROM study.comment_block_actions WHERE user_id = p_user;
  GET DIAGNOSTICS c = ROW_COUNT; n := n || jsonb_build_object('comment_block_actions', c);
  DELETE FROM study.community_terms_acceptances WHERE user_id = p_user;
  GET DIAGNOSTICS c = ROW_COUNT; n := n || jsonb_build_object('community_terms_acceptances', c);
  DELETE FROM study.comment_suspensions WHERE user_id = p_user;
  GET DIAGNOSTICS c = ROW_COUNT; n := n || jsonb_build_object('comment_suspensions', c);
  DELETE FROM study.comment_likes WHERE user_id = p_user OR comment_id IN (SELECT id FROM study.comments WHERE user_id = p_user);
  GET DIAGNOSTICS c = ROW_COUNT; n := n || jsonb_build_object('comment_likes', c);
  DELETE FROM study.comment_reports WHERE user_id = p_user OR comment_id IN (SELECT id FROM study.comments WHERE user_id = p_user);
  GET DIAGNOSTICS c = ROW_COUNT; n := n || jsonb_build_object('comment_reports', c);
  DELETE FROM study.comment_moderations WHERE comment_id IN (SELECT id FROM study.comments WHERE user_id = p_user)
    OR (actor_id = p_user AND source = 'author');
  GET DIAGNOSTICS c = ROW_COUNT; n := n || jsonb_build_object('comment_moderations', c);
  UPDATE study.comments SET parent_id = NULL WHERE user_id <> p_user AND parent_id IN (SELECT id FROM study.comments WHERE user_id = p_user);
  GET DIAGNOSTICS c = ROW_COUNT; n := n || jsonb_build_object('comment_replies_detached', c);
  DELETE FROM study.comments WHERE user_id = p_user;
  GET DIAGNOSTICS c = ROW_COUNT; n := n || jsonb_build_object('comments', c);
  DELETE FROM study.telemetry_devices WHERE user_id = p_user;
  GET DIAGNOSTICS c = ROW_COUNT; n := n || jsonb_build_object('telemetry_devices', c);
  DELETE FROM study.telemetry_daily WHERE user_id = p_user;
  GET DIAGNOSTICS c = ROW_COUNT; n := n || jsonb_build_object('telemetry_daily', c);
  DELETE FROM study.telemetry_loss_daily WHERE user_id = p_user;
  GET DIAGNOSTICS c = ROW_COUNT; n := n || jsonb_build_object('telemetry_loss_daily', c);
  IF v_marked THEN
    DELETE FROM study_private.user_erasure WHERE xact = txid_current() AND user_id = p_user;
  END IF;
  RETURN n;
END
$fn$;

-- 3. the Auth trigger function delegates (the return value of _erase_learner is ignored)
CREATE OR REPLACE FUNCTION study.erase_learner_on_auth_delete() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $fn$
BEGIN
  PERFORM study._erase_learner(OLD.id);
  RETURN OLD;
END
$fn$;

-- 4. entry point of public.excluir_dados_da_conta
CREATE FUNCTION study.apagar_dados_da_conta(p_user uuid) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = '' AS $fn$
BEGIN
  RETURN study._erase_learner(p_user);
END
$fn$;

-- 5. resumable batches of the voluminous tables, in foreign-key order (exam answers newest first: supersedes_event_id).
--    Returns {"contagens": {<table>: rows deleted by THIS call}, "restante": boolean}; the same table names as _erase_learner.
CREATE FUNCTION study.apagar_lote_de_estudo(p_user uuid, p_limite int, p_orcamento_ms int) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = '' AS $fn$
DECLARE
  inicio timestamptz := clock_timestamp(); v_marked boolean; v_code text; c bigint; etapa int := 1; n jsonb := '{}';
  tabelas text[] := ARRAY['learner_cards', 'learner_feedback', 'learner_attempts', 'learner_slots', 'learner_sessions',
    'learner_theory_reads', 'exam_feedback', 'exam_answers', 'exam_slots', 'exam_sessions'];
BEGIN
  IF p_user IS NULL THEN RAISE EXCEPTION 'ERASE_USER_REQUIRED'; END IF;
  IF p_limite IS NULL OR p_orcamento_ms IS NULL OR p_limite NOT BETWEEN 100 AND 10000 OR p_orcamento_ms NOT BETWEEN 100 AND 5000 THEN
    RAISE EXCEPTION 'LOTE_INVALIDO';
  END IF;
  v_code := study._erase_refusal(p_user);
  IF v_code IS NOT NULL THEN RAISE EXCEPTION '%', v_code; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(p_user::text, 714007));
  PERFORM pg_advisory_xact_lock(hashtextextended(p_user::text, 17));
  INSERT INTO study_private.user_erasure(xact, user_id) VALUES (txid_current(), p_user) ON CONFLICT DO NOTHING RETURNING true INTO v_marked;
  WHILE etapa <= 10 AND clock_timestamp() - inicio < p_orcamento_ms * interval '1 millisecond' LOOP
    CASE etapa
      WHEN 1 THEN DELETE FROM study.learner_cards WHERE ctid = ANY (ARRAY(
        SELECT ctid FROM study.learner_cards WHERE user_id = p_user LIMIT p_limite));
      WHEN 2 THEN DELETE FROM study.learner_feedback WHERE ctid = ANY (ARRAY(
        SELECT ctid FROM study.learner_feedback WHERE user_id = p_user LIMIT p_limite));
      WHEN 3 THEN DELETE FROM study.learner_attempts WHERE ctid = ANY (ARRAY(
        SELECT ctid FROM study.learner_attempts WHERE user_id = p_user LIMIT p_limite));
      WHEN 4 THEN DELETE FROM study.learner_slots WHERE ctid = ANY (ARRAY(
        SELECT sl.ctid FROM study.learner_slots sl JOIN study.learner_sessions s ON s.id = sl.session_id
         WHERE s.user_id = p_user LIMIT p_limite));
      WHEN 5 THEN DELETE FROM study.learner_sessions WHERE ctid = ANY (ARRAY(
        SELECT ctid FROM study.learner_sessions WHERE user_id = p_user LIMIT p_limite));
      WHEN 6 THEN DELETE FROM study.learner_theory_reads WHERE ctid = ANY (ARRAY(
        SELECT ctid FROM study.learner_theory_reads WHERE user_id = p_user LIMIT p_limite));
      WHEN 7 THEN DELETE FROM study.exam_feedback WHERE ctid = ANY (ARRAY(
        SELECT ctid FROM study.exam_feedback WHERE user_id = p_user LIMIT p_limite));
      WHEN 8 THEN DELETE FROM study.exam_answers WHERE ctid = ANY (ARRAY(
        SELECT ctid FROM study.exam_answers WHERE user_id = p_user ORDER BY accepted_seq DESC LIMIT p_limite));
      WHEN 9 THEN DELETE FROM study.exam_slots WHERE ctid = ANY (ARRAY(
        SELECT sl.ctid FROM study.exam_slots sl JOIN study.exam_sessions s ON s.id = sl.session_id
         WHERE s.user_id = p_user LIMIT p_limite));
      ELSE DELETE FROM study.exam_sessions WHERE ctid = ANY (ARRAY(
        SELECT ctid FROM study.exam_sessions WHERE user_id = p_user LIMIT p_limite));
    END CASE;
    GET DIAGNOSTICS c = ROW_COUNT;
    n := n || jsonb_build_object(tabelas[etapa], coalesce((n ->> tabelas[etapa])::bigint, 0) + c);
    IF c < p_limite THEN etapa := etapa + 1; END IF;
  END LOOP;
  IF v_marked THEN
    DELETE FROM study_private.user_erasure WHERE xact = txid_current() AND user_id = p_user;
  END IF;
  RETURN jsonb_build_object('contagens', n, 'restante', etapa <= 10);
END
$fn$;

-- 6. editorial authorship transfer (decision b). The marker is its own table: it never opens a DELETE.
CREATE TABLE study_private.authorship_transfer (xact bigint NOT NULL, user_id uuid NOT NULL, PRIMARY KEY (xact, user_id));
ALTER TABLE study_private.authorship_transfer ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON study_private.authorship_transfer FROM PUBLIC, anon, authenticated, service_role, study_learner;

-- Same rule as study._immutable_published (0001) plus ONE branch: only created_by changes AND the transfer marker of OLD.created_by
-- exists in this transaction. In PostgreSQL 15 the STORED generated columns are NULL in NEW of a BEFORE UPDATE trigger, so they are
-- excluded from the comparison (a future generated column must be added here; the SQL tests read pg_attribute.attgenerated).
CREATE FUNCTION study._content_revision_sealed() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $fn$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.created_by IS DISTINCT FROM OLD.created_by
     AND (to_jsonb(NEW) - ARRAY['created_by', 'payload_hash', 'search_text', 'search_fts'])
       = (to_jsonb(OLD) - ARRAY['created_by', 'payload_hash', 'search_text', 'search_fts'])
     AND EXISTS (SELECT 1 FROM study_private.authorship_transfer t WHERE t.xact = txid_current() AND t.user_id = OLD.created_by) THEN
    RETURN NEW;
  END IF;
  IF OLD.status = 'published' THEN RAISE EXCEPTION 'IMMUTABLE_PUBLISHED: %', TG_TABLE_NAME USING ERRCODE = '55000'; END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END
$fn$;
CREATE OR REPLACE TRIGGER content_revision_sealed BEFORE UPDATE OR DELETE ON study.content_revisions
  FOR EACH ROW EXECUTE FUNCTION study._content_revision_sealed();

CREATE FUNCTION study.transferir_autoria_editorial(p_de uuid, p_sentinela uuid) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = '' AS $fn$
DECLARE n jsonb := '{}'; c bigint;
BEGIN
  IF p_de IS NULL OR p_sentinela IS NULL OR p_de = p_sentinela
     OR NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = p_sentinela AND u.raw_app_meta_data ->> 'nofluxo_sentinela' = 'editorial') THEN
    RAISE EXCEPTION 'SENTINELA_INVALIDA';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(p_de::text, 714007));
  INSERT INTO study_private.authorship_transfer(xact, user_id) VALUES (txid_current(), p_de) ON CONFLICT DO NOTHING;
  UPDATE study.content_revisions SET created_by = p_sentinela WHERE created_by = p_de;
  GET DIAGNOSTICS c = ROW_COUNT; n := n || jsonb_build_object('content_revisions', c);
  UPDATE study.admin_actions SET actor_id = p_sentinela WHERE actor_id = p_de;
  GET DIAGNOSTICS c = ROW_COUNT; n := n || jsonb_build_object('admin_actions', c);
  UPDATE study.comment_moderations SET actor_id = p_sentinela WHERE actor_id = p_de AND source IN ('moderator', 'suspension');
  GET DIAGNOSTICS c = ROW_COUNT; n := n || jsonb_build_object('comment_moderations', c);
  UPDATE study.comment_suspensions SET actor_id = p_sentinela WHERE actor_id = p_de;
  GET DIAGNOSTICS c = ROW_COUNT; n := n || jsonb_build_object('comment_suspensions_actor', c);
  UPDATE study.comment_suspensions SET lifted_by = p_sentinela WHERE lifted_by = p_de;
  GET DIAGNOSTICS c = ROW_COUNT; n := n || jsonb_build_object('comment_suspensions_lifted', c);
  DELETE FROM study_private.authorship_transfer WHERE xact = txid_current() AND user_id = p_de;
  RETURN n;
END
$fn$;

-- 7. indexes on the referencing columns (RI checks of the erasure and of DELETE FROM auth.users)
CREATE INDEX study_learner_cards_last_attempt ON study.learner_cards(last_attempt_id);
CREATE INDEX study_exam_answers_supersedes ON study.exam_answers(supersedes_event_id) WHERE supersedes_event_id IS NOT NULL;
CREATE INDEX study_exam_answers_user ON study.exam_answers(user_id);
CREATE INDEX study_learner_feedback_user ON study.learner_feedback(user_id);
CREATE INDEX study_exam_feedback_user ON study.exam_feedback(user_id);
CREATE INDEX study_comments_parent ON study.comments(parent_id);
CREATE INDEX study_comment_likes_user ON study.comment_likes(user_id);
CREATE INDEX study_comment_reports_user ON study.comment_reports(user_id);
CREATE INDEX study_content_revisions_created_by ON study.content_revisions(created_by) WHERE created_by IS NOT NULL;
CREATE INDEX study_comment_moderations_actor ON study.comment_moderations(actor_id) WHERE actor_id IS NOT NULL;
CREATE INDEX study_comment_suspensions_user ON study.comment_suspensions(user_id);
CREATE INDEX study_comment_suspensions_actor ON study.comment_suspensions(actor_id);
CREATE INDEX study_comment_suspensions_lifted_by ON study.comment_suspensions(lifted_by) WHERE lifted_by IS NOT NULL;
CREATE INDEX study_comment_suspensions_source ON study.comment_suspensions(source_comment_id) WHERE source_comment_id IS NOT NULL;
CREATE INDEX study_admin_actions_actor ON study.admin_actions(actor_id);

-- 8. owners and privileges: postgres only
ALTER FUNCTION study._erase_refusal(uuid) OWNER TO postgres;
ALTER FUNCTION study._erase_learner(uuid) OWNER TO postgres;
ALTER FUNCTION study.erase_learner_on_auth_delete() OWNER TO postgres;
ALTER FUNCTION study.apagar_dados_da_conta(uuid) OWNER TO postgres;
ALTER FUNCTION study.apagar_lote_de_estudo(uuid, int, int) OWNER TO postgres;
ALTER FUNCTION study._content_revision_sealed() OWNER TO postgres;
ALTER FUNCTION study.transferir_autoria_editorial(uuid, uuid) OWNER TO postgres;
REVOKE EXECUTE ON FUNCTION study._erase_refusal(uuid), study._erase_learner(uuid), study.erase_learner_on_auth_delete(),
  study.apagar_dados_da_conta(uuid), study.apagar_lote_de_estudo(uuid, int, int), study._content_revision_sealed(),
  study.transferir_autoria_editorial(uuid, uuid)
  FROM PUBLIC, anon, authenticated, service_role, study_learner;
DO $chk$
DECLARE f record;
BEGIN
  FOR f IN SELECT p.oid::regprocedure AS fn, r.rolname AS who FROM pg_proc p
      CROSS JOIN (VALUES ('public'), ('anon'), ('authenticated'), ('service_role'), ('study_learner')) r(rolname)
      WHERE p.oid IN (to_regprocedure('study._erase_refusal(uuid)'), to_regprocedure('study._erase_learner(uuid)'),
        to_regprocedure('study.erase_learner_on_auth_delete()'), to_regprocedure('study.apagar_dados_da_conta(uuid)'),
        to_regprocedure('study.apagar_lote_de_estudo(uuid,integer,integer)'), to_regprocedure('study._content_revision_sealed()'),
        to_regprocedure('study.transferir_autoria_editorial(uuid,uuid)'))
        AND has_function_privilege(r.rolname, p.oid, 'EXECUTE') LOOP
    RAISE EXCEPTION 'STUDY_ERASURE_FUNCTION_EXECUTABLE % by %', f.fn, f.who;
  END LOOP;
  IF EXISTS (SELECT 1 FROM unnest(ARRAY['public', 'anon', 'authenticated', 'service_role', 'study_learner']) r
      WHERE has_table_privilege(r, 'study_private.authorship_transfer', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')) THEN
    RAISE EXCEPTION 'STUDY_AUTHORSHIP_TRANSFER_TABLE_EXPOSED';
  END IF;
END
$chk$;
-- Last statement: no client-visible function may exist in schema study (study_learner/service_role grants are not touched).
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA study FROM PUBLIC, anon, authenticated;
COMMIT;
