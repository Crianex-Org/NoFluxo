-- Comment safety (Apple 1.2): block, author suspension, own-comment deletion, reports with automatic `held`,
-- moderation queue/decisions as SECURITY DEFINER functions for the production role study_learner, and the
-- extension of the 0026 Auth-erasure trigger to the new tables. Plans: plans/2026-10-18_estudos-comentarios-bloqueio-filtro.md
-- (sections 2-5, 7, 9; "0022" there reads 0027), plans/2026-10-19_estudos-comentarios-adendo-producao.md and
-- plans/2026-10-19_contrato-funcoes-0027.md (binding function contract).
-- Apply ONLY through the generated bundle (scripts/studies/build_prod_apply.py). Deploy the API that knows these
-- functions BEFORE applying this file in production (the API verify() rejects unknown EXECUTE grants of study_learner).
-- 7 new NO ACTION foreign keys to auth.users and ACCESS EXCLUSIVE on comments/comment_moderations: with the
-- bundle lock_timeout of 3 s the apply may abort while auth.users is busy; repeating it is safe.
BEGIN;
-- 1. comments
ALTER TABLE study.comments
  DROP CONSTRAINT comments_status_check,
  ADD CONSTRAINT comments_status_check CHECK (status IN ('visible','held','hidden','deleted_by_author')),
  ADD COLUMN deleted_at timestamptz,
  ADD COLUMN filter_version text CHECK (filter_version IS NULL OR length(filter_version) BETWEEN 1 AND 40),
  ADD CONSTRAINT comments_deleted_consistent CHECK ((status='deleted_by_author') = (deleted_at IS NOT NULL));
-- 2. moderations: origem explícita; default só para preencher as linhas antigas
ALTER TABLE study.comment_moderations
  DROP CONSTRAINT comment_moderations_status_check,
  ADD CONSTRAINT comment_moderations_status_check CHECK (status IN ('visible','held','hidden','deleted_by_author')),
  ADD COLUMN source text NOT NULL DEFAULT 'moderator',
  ADD CONSTRAINT comment_moderations_source_check CHECK (source IN ('moderator','auto_reports','author','suspension')),
  ALTER COLUMN actor_id DROP NOT NULL,
  ADD CONSTRAINT comment_moderations_actor CHECK ((source='auto_reports') = (actor_id IS NULL));
ALTER TABLE study.comment_moderations ALTER COLUMN source DROP DEFAULT;
-- 3. bloqueios
CREATE TABLE study.comment_blocks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  blocker_id uuid NOT NULL REFERENCES auth.users(id),
  blocked_id uuid NOT NULL REFERENCES auth.users(id),
  source_comment_id uuid REFERENCES study.comments(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT comment_blocks_pair UNIQUE (blocker_id, blocked_id),
  CONSTRAINT comment_blocks_not_self CHECK (blocker_id <> blocked_id));
CREATE INDEX study_comment_blocks_blocked ON study.comment_blocks(blocked_id);
CREATE INDEX study_comment_blocks_source ON study.comment_blocks(source_comment_id, created_at)
  WHERE source_comment_id IS NOT NULL;
CREATE TABLE study.comment_block_actions (
  user_id uuid NOT NULL REFERENCES auth.users(id),
  day date NOT NULL,
  actions int NOT NULL CHECK (actions BETWEEN 1 AND 20),
  PRIMARY KEY (user_id, day));
-- 4. suspensões
CREATE TABLE study.comment_suspensions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id),
  actor_id uuid NOT NULL REFERENCES auth.users(id),
  source_comment_id uuid REFERENCES study.comments(id) ON DELETE SET NULL,
  reason text NOT NULL CHECK (length(reason) BETWEEN 1 AND 500),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  lifted_at timestamptz, lifted_by uuid REFERENCES auth.users(id),
  CONSTRAINT comment_suspensions_lift CHECK ((lifted_at IS NULL) = (lifted_by IS NULL)));
CREATE UNIQUE INDEX study_comment_suspensions_active ON study.comment_suspensions(user_id) WHERE lifted_at IS NULL;
-- 5. aceite das regras
CREATE TABLE study.community_terms_acceptances (
  user_id uuid NOT NULL REFERENCES auth.users(id),
  version text NOT NULL CHECK (length(version) BETWEEN 1 AND 40),
  accepted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (user_id, version));
-- 6. índices da fila (a 0023 NÃO recria índice em comment_moderations(comment_id))
CREATE INDEX study_comment_reports_comment_created ON study.comment_reports(comment_id, created_at);
CREATE INDEX study_comment_moderations_comment ON study.comment_moderations(comment_id, created_at DESC);
-- 7. guarda (SECURITY DEFINER, dono postgres). Os dois primeiros ramos deixam a exclusao do Auth
--    (study.erase_learner_on_auth_delete, abaixo) apagar/desvincular comentarios sob o marcador
--    transacional study_private.user_erasure da 0026; cada ramo tem RETURN proprio.
CREATE FUNCTION study._comment_update_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $fn$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF EXISTS (SELECT 1 FROM study_private.user_erasure e WHERE e.xact = txid_current() AND e.user_id = OLD.user_id) THEN
      RETURN OLD;
    END IF;
    RAISE EXCEPTION 'IMMUTABLE: %', TG_TABLE_NAME USING ERRCODE = '55000';
  END IF;
  IF OLD.parent_id IS NOT NULL AND NEW.parent_id IS NULL
     AND (to_jsonb(NEW) - 'parent_id') = (to_jsonb(OLD) - 'parent_id')
     AND EXISTS (SELECT 1 FROM study.comments p JOIN study_private.user_erasure e ON e.user_id = p.user_id
                  WHERE p.id = OLD.parent_id AND e.xact = txid_current()) THEN
    RETURN NEW;
  END IF;
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.user_id IS DISTINCT FROM OLD.user_id
     OR NEW.subject_id IS DISTINCT FROM OLD.subject_id OR NEW.item_id IS DISTINCT FROM OLD.item_id
     OR NEW.revision_id IS DISTINCT FROM OLD.revision_id OR NEW.parent_id IS DISTINCT FROM OLD.parent_id
     OR NEW.spoiler IS DISTINCT FROM OLD.spoiler OR NEW.created_at IS DISTINCT FROM OLD.created_at
     OR NEW.filter_version IS DISTINCT FROM OLD.filter_version
     OR OLD.status = 'deleted_by_author' THEN
    RAISE EXCEPTION 'IMMUTABLE: %', TG_TABLE_NAME USING ERRCODE = '55000';
  END IF;
  IF NEW.status = 'deleted_by_author' THEN
    IF NEW.body <> '[removido pelo autor]' OR NEW.request_hash <> 'deleted' OR NEW.deleted_at IS NULL THEN
      RAISE EXCEPTION 'IMMUTABLE: %', TG_TABLE_NAME USING ERRCODE = '55000';
    END IF;
  ELSIF NEW.body IS DISTINCT FROM OLD.body OR NEW.request_hash IS DISTINCT FROM OLD.request_hash
        OR NEW.deleted_at IS DISTINCT FROM OLD.deleted_at THEN
    RAISE EXCEPTION 'IMMUTABLE: %', TG_TABLE_NAME USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END
$fn$;
ALTER FUNCTION study._comment_update_guard() OWNER TO postgres;
CREATE TRIGGER study_comments_guard BEFORE UPDATE OR DELETE ON study.comments
  FOR EACH ROW EXECUTE FUNCTION study._comment_update_guard();
-- 8. RLS e grants das tabelas novas: sem acesso para PUBLIC/anon/authenticated/service_role.
--    Quem escreve em linhas de outro usuario sao as funcoes SECURITY DEFINER abaixo; a role
--    study_learner (0024) recebe somente os grants/policies da secao 10.
ALTER TABLE study.comment_blocks ENABLE ROW LEVEL SECURITY;
ALTER TABLE study.comment_block_actions ENABLE ROW LEVEL SECURITY;
ALTER TABLE study.comment_suspensions ENABLE ROW LEVEL SECURITY;
ALTER TABLE study.community_terms_acceptances ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON study.comment_blocks, study.comment_block_actions, study.comment_suspensions,
  study.community_terms_acceptances FROM PUBLIC, anon, authenticated, service_role;
-- 9. exclusao pelo Auth (estende a 0026): mesmo marcador user_erasure, mesmas travas, mais as tabelas novas.
--    Recusas (responsabilizacao, como content_revisions): autoria editorial, admin_actions e decisoes de
--    moderador/suspensao. Todo DELETE/UPDATE tem WHERE (safeupdate).
CREATE OR REPLACE FUNCTION study.erase_learner_on_auth_delete() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $fn$
DECLARE v_marked boolean;
BEGIN
  -- This rollout never creates editorial authors. Their audit history needs a separate maintainer workflow.
  IF EXISTS (SELECT 1 FROM study.content_revisions WHERE created_by = OLD.id)
     OR EXISTS (SELECT 1 FROM study.admin_actions WHERE actor_id = OLD.id) THEN
    RAISE EXCEPTION 'EDITORIAL_AUTHOR_ERASURE_REQUIRES_MAINTAINER';
  END IF;
  -- A moderator keeps accountability: erasing the user would delete decisions (and re-count old reports) or free suspended users.
  IF EXISTS (SELECT 1 FROM study.comment_moderations WHERE actor_id = OLD.id AND source IN ('moderator', 'suspension'))
     OR EXISTS (SELECT 1 FROM study.comment_suspensions WHERE actor_id = OLD.id OR lifted_by = OLD.id) THEN
    RAISE EXCEPTION 'MODERATOR_ERASURE_REQUIRES_MAINTAINER';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(OLD.id::text, 714007));
  PERFORM pg_advisory_xact_lock(hashtextextended(OLD.id::text, 17));
  PERFORM pg_advisory_xact_lock(hashtextextended(OLD.id::text, 812041));
  -- Likes, replies, reports and blocks by others wait here and fail with 23503 after the commit.
  PERFORM 1 FROM study.comments WHERE user_id = OLD.id FOR UPDATE;
  -- The marker may already belong to the caller (an erasure RPC): then it is not ours to delete.
  INSERT INTO study_private.user_erasure(xact, user_id) VALUES (txid_current(), OLD.id) ON CONFLICT DO NOTHING RETURNING true INTO v_marked;
  DELETE FROM study.learner_cards WHERE user_id = OLD.id;
  DELETE FROM study.learner_feedback WHERE user_id = OLD.id;
  DELETE FROM study.learner_attempts WHERE user_id = OLD.id;
  DELETE FROM study.learner_slots WHERE session_id IN (SELECT id FROM study.learner_sessions WHERE user_id = OLD.id);
  DELETE FROM study.learner_sessions WHERE user_id = OLD.id;
  DELETE FROM study.learner_theory_reads WHERE user_id = OLD.id;
  DELETE FROM study.exam_feedback WHERE user_id = OLD.id;
  DELETE FROM study.exam_answers WHERE user_id = OLD.id;
  DELETE FROM study.exam_slots WHERE session_id IN (SELECT id FROM study.exam_sessions WHERE user_id = OLD.id);
  DELETE FROM study.exam_sessions WHERE user_id = OLD.id;
  DELETE FROM study.comment_blocks WHERE blocker_id = OLD.id OR blocked_id = OLD.id;
  DELETE FROM study.comment_block_actions WHERE user_id = OLD.id;
  DELETE FROM study.community_terms_acceptances WHERE user_id = OLD.id;
  DELETE FROM study.comment_suspensions WHERE user_id = OLD.id;
  DELETE FROM study.comment_likes WHERE user_id = OLD.id OR comment_id IN (SELECT id FROM study.comments WHERE user_id = OLD.id);
  DELETE FROM study.comment_reports WHERE user_id = OLD.id OR comment_id IN (SELECT id FROM study.comments WHERE user_id = OLD.id);
  DELETE FROM study.comment_moderations WHERE comment_id IN (SELECT id FROM study.comments WHERE user_id = OLD.id)
    OR (actor_id = OLD.id AND source = 'author');
  UPDATE study.comments SET parent_id = NULL WHERE user_id <> OLD.id AND parent_id IN (SELECT id FROM study.comments WHERE user_id = OLD.id);
  DELETE FROM study.comments WHERE user_id = OLD.id;
  DELETE FROM study.telemetry_devices WHERE user_id = OLD.id;
  DELETE FROM study.telemetry_daily WHERE user_id = OLD.id;
  DELETE FROM study.telemetry_loss_daily WHERE user_id = OLD.id;
  IF v_marked THEN
    DELETE FROM study_private.user_erasure WHERE xact = txid_current() AND user_id = OLD.id;
  END IF;
  RETURN OLD;
END
$fn$;
REVOKE EXECUTE ON FUNCTION study.erase_learner_on_auth_delete() FROM PUBLIC, anon, authenticated, service_role, study_learner;
-- 10. study_learner (API de producao, sem BYPASSRLS): leitura/escrita do proprio usuario por policy
--     (app.study_user, como a 0024); escrita sobre linhas de outro usuario so pelas funcoes da secao 11.
--     comments: sem UPDATE/DELETE (o autor nao reverte `hidden`; apagar e funcao). comment_moderations: sem acesso.
GRANT SELECT, INSERT ON study.comments TO study_learner;
GRANT SELECT, INSERT, DELETE ON study.comment_likes TO study_learner;
GRANT SELECT ON study.comment_reports TO study_learner;
GRANT SELECT, INSERT, DELETE ON study.comment_blocks TO study_learner;
GRANT SELECT, INSERT, UPDATE, DELETE ON study.comment_block_actions TO study_learner;
GRANT SELECT, INSERT ON study.community_terms_acceptances TO study_learner;
GRANT SELECT ON study.comment_suspensions TO study_learner;
CREATE POLICY production_comment_select ON study.comments FOR SELECT TO study_learner
  USING (status = 'visible' OR user_id = nullif(current_setting('app.study_user', true), '')::uuid);
CREATE POLICY production_comment_insert ON study.comments FOR INSERT TO study_learner
  WITH CHECK (user_id = nullif(current_setting('app.study_user', true), '')::uuid AND status = 'visible');
CREATE POLICY production_comment_like_select ON study.comment_likes FOR SELECT TO study_learner
  USING (user_id = nullif(current_setting('app.study_user', true), '')::uuid
         OR EXISTS (SELECT 1 FROM study.comments m WHERE m.id = comment_likes.comment_id));
CREATE POLICY production_comment_like_insert ON study.comment_likes FOR INSERT TO study_learner
  WITH CHECK (user_id = nullif(current_setting('app.study_user', true), '')::uuid);
CREATE POLICY production_comment_like_delete ON study.comment_likes FOR DELETE TO study_learner
  USING (user_id = nullif(current_setting('app.study_user', true), '')::uuid);
CREATE POLICY production_comment_report_select ON study.comment_reports FOR SELECT TO study_learner
  USING (user_id = nullif(current_setting('app.study_user', true), '')::uuid);
CREATE POLICY production_comment_block_select ON study.comment_blocks FOR SELECT TO study_learner
  USING (blocker_id = nullif(current_setting('app.study_user', true), '')::uuid);
CREATE POLICY production_comment_block_insert ON study.comment_blocks FOR INSERT TO study_learner
  WITH CHECK (blocker_id = nullif(current_setting('app.study_user', true), '')::uuid);
CREATE POLICY production_comment_block_delete ON study.comment_blocks FOR DELETE TO study_learner
  USING (blocker_id = nullif(current_setting('app.study_user', true), '')::uuid);
CREATE POLICY production_comment_block_action_select ON study.comment_block_actions FOR SELECT TO study_learner
  USING (user_id = nullif(current_setting('app.study_user', true), '')::uuid);
CREATE POLICY production_comment_block_action_insert ON study.comment_block_actions FOR INSERT TO study_learner
  WITH CHECK (user_id = nullif(current_setting('app.study_user', true), '')::uuid);
CREATE POLICY production_comment_block_action_update ON study.comment_block_actions FOR UPDATE TO study_learner
  USING (user_id = nullif(current_setting('app.study_user', true), '')::uuid)
  WITH CHECK (user_id = nullif(current_setting('app.study_user', true), '')::uuid);
CREATE POLICY production_comment_block_action_delete ON study.comment_block_actions FOR DELETE TO study_learner
  USING (user_id = nullif(current_setting('app.study_user', true), '')::uuid);
CREATE POLICY production_community_terms_select ON study.community_terms_acceptances FOR SELECT TO study_learner
  USING (user_id = nullif(current_setting('app.study_user', true), '')::uuid);
CREATE POLICY production_community_terms_insert ON study.community_terms_acceptances FOR INSERT TO study_learner
  WITH CHECK (user_id = nullif(current_setting('app.study_user', true), '')::uuid);
CREATE POLICY production_comment_suspension_select ON study.comment_suspensions FOR SELECT TO study_learner
  USING (user_id = nullif(current_setting('app.study_user', true), '')::uuid);
-- 11. funcoes SECURITY DEFINER (contrato: plans/2026-10-19_contrato-funcoes-0027.md). Usuario = app.study_user
--     (nunca parametro); erros = RAISE EXCEPTION '<CODIGO>'. Auxiliares privadas: _comment_moderator, _comment_queue.
CREATE FUNCTION study._comment_moderator() RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $fn$
DECLARE v_user uuid := nullif(current_setting('app.study_user', true), '')::uuid;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'LOGIN_REQUIRED'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.admins a WHERE a.auth_id = v_user AND a.role = 'superadmin') THEN
    RAISE EXCEPTION 'SUPERADMIN_REQUIRED';
  END IF;
  RETURN v_user;
END
$fn$;
-- Fila (plano base 5.3). Candidatos: comentarios nao apagados que estao `held`, tem denuncia de nao-autor ou
-- tem bloqueio de origem. Contagens e q_pending valem DEPOIS da ultima decisao humana (source moderator/suspension);
-- `auto_reports` e `author` nao sao decisao. q_oldest_pending_at e NULL quando nao ha pendencia.
CREATE FUNCTION study._comment_queue() RETURNS TABLE(
  q_id uuid, q_body text, q_status text, q_subject_id uuid, q_item_id uuid, q_created_at timestamptz,
  q_spoiler int, q_factual int, q_abuse int, q_spam int, q_other int, q_blocks int, q_reporters_suspended int,
  q_pending boolean, q_oldest_pending_at timestamptz)
LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $fn$
  SELECT m.id, m.body, m.status, m.subject_id, m.item_id, m.created_at,
         rc.n_spoiler, rc.n_factual, rc.n_abuse, rc.n_spam, rc.n_other, bc.n_blocks, rc.n_suspended,
         (m.status = 'held' OR rc.n_total > 0 OR bc.n_blocks > 0),
         CASE WHEN m.status = 'held' OR rc.n_total > 0 OR bc.n_blocks > 0
              THEN least(rc.first_at, bc.first_at, CASE WHEN m.status = 'held' THEN coalesce(hd.t, m.created_at) END) END
    FROM study.comments m
    CROSS JOIN LATERAL (SELECT max(d.created_at) AS t FROM study.comment_moderations d
                         WHERE d.comment_id = m.id AND d.source IN ('moderator', 'suspension')) ld
    CROSS JOIN LATERAL (SELECT max(d.created_at) AS t FROM study.comment_moderations d
                         WHERE d.comment_id = m.id AND d.status = 'held') hd
    CROSS JOIN LATERAL (SELECT count(*) FILTER (WHERE r.reason = 'spoiler')::int AS n_spoiler,
                               count(*) FILTER (WHERE r.reason = 'factual')::int AS n_factual,
                               count(*) FILTER (WHERE r.reason = 'abuse')::int AS n_abuse,
                               count(*) FILTER (WHERE r.reason = 'spam')::int AS n_spam,
                               count(*) FILTER (WHERE r.reason = 'other')::int AS n_other,
                               count(*)::int AS n_total,
                               count(*) FILTER (WHERE EXISTS (SELECT 1 FROM study.comment_suspensions s
                                                               WHERE s.user_id = r.user_id AND s.lifted_at IS NULL))::int AS n_suspended,
                               min(r.created_at) AS first_at
                          FROM study.comment_reports r
                         WHERE r.comment_id = m.id AND r.user_id <> m.user_id
                           AND (ld.t IS NULL OR r.created_at > ld.t)) rc
    CROSS JOIN LATERAL (SELECT count(*)::int AS n_blocks, min(b.created_at) AS first_at
                          FROM study.comment_blocks b
                         WHERE b.source_comment_id = m.id AND (ld.t IS NULL OR b.created_at > ld.t)) bc
   WHERE m.status <> 'deleted_by_author'
     AND (m.status = 'held'
          OR EXISTS (SELECT 1 FROM study.comment_reports r2 WHERE r2.comment_id = m.id AND r2.user_id <> m.user_id)
          OR EXISTS (SELECT 1 FROM study.comment_blocks b2 WHERE b2.source_comment_id = m.id))
$fn$;
-- Denuncia (plano base 5.2). Constantes N_ABUSE=1 e N_SERIOUS=3 FIXAS aqui (o plano as queria em TS; a 0027 as
-- fixa para a decisao `held` ser atomica com a contagem; mudar exige nova migracao).
CREATE FUNCTION study.comment_report(p_comment uuid, p_subject uuid, p_item uuid, p_reason text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $fn$
DECLARE
  c_abuse CONSTANT int := 1;
  c_serious CONSTANT int := 3;
  v_user uuid := nullif(current_setting('app.study_user', true), '')::uuid;
  v_author uuid; v_status text; v_last timestamptz; v_abuse int; v_serious int; v_rows int;
  v_held_now boolean := false; v_pending int; v_held int;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'LOGIN_REQUIRED'; END IF;
  IF p_comment IS NULL OR p_subject IS NULL OR p_item IS NULL OR p_reason IS NULL
     OR p_reason <> ALL (ARRAY['spoiler', 'factual', 'other', 'spam', 'abuse']) THEN
    RAISE EXCEPTION 'INVALID_REQUEST';
  END IF;
  -- Serializes distinct reporters of the same comment (the caller already holds its own advisory lock).
  SELECT m.user_id, m.status INTO v_author, v_status FROM study.comments m
   WHERE m.id = p_comment AND m.subject_id = p_subject AND m.item_id = p_item FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
  IF v_author = v_user THEN RAISE EXCEPTION 'INVALID_OWN_COMMENT_TARGET'; END IF;
  IF v_status <> 'visible' THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
  -- Upgrade-only: a heavier reason replaces the stored one (and restarts its clock); never a downgrade.
  INSERT INTO study.comment_reports(comment_id, user_id, reason) VALUES (p_comment, v_user, p_reason)
  ON CONFLICT (comment_id, user_id) DO UPDATE
     SET reason = EXCLUDED.reason, created_at = clock_timestamp()
   WHERE array_position(ARRAY['spoiler', 'factual', 'other', 'spam', 'abuse'], EXCLUDED.reason)
       > array_position(ARRAY['spoiler', 'factual', 'other', 'spam', 'abuse'], study.comment_reports.reason);
  -- A suspended reporter is recorded (the comment disappears for them) but never counts toward `held`.
  IF NOT EXISTS (SELECT 1 FROM study.comment_suspensions s WHERE s.user_id = v_user AND s.lifted_at IS NULL) THEN
    SELECT max(d.created_at) INTO v_last FROM study.comment_moderations d
     WHERE d.comment_id = p_comment AND d.source IN ('moderator', 'suspension');
    SELECT count(*) FILTER (WHERE r.reason = 'abuse'), count(*) FILTER (WHERE r.reason IN ('abuse', 'spam', 'other'))
      INTO v_abuse, v_serious
      FROM study.comment_reports r
     WHERE r.comment_id = p_comment AND r.user_id <> v_author
       AND (v_last IS NULL OR r.created_at > v_last)
       AND NOT EXISTS (SELECT 1 FROM study.comment_suspensions s WHERE s.user_id = r.user_id AND s.lifted_at IS NULL);
    IF v_abuse >= c_abuse OR v_serious >= c_serious THEN
      UPDATE study.comments SET status = 'held' WHERE id = p_comment AND status = 'visible';
      GET DIAGNOSTICS v_rows = ROW_COUNT;
      IF v_rows = 1 THEN
        INSERT INTO study.comment_moderations(comment_id, actor_id, status, source) VALUES (p_comment, NULL, 'held', 'auto_reports');
        v_held_now := true;
      END IF;
    END IF;
  END IF;
  SELECT count(*) FILTER (WHERE q.q_pending), count(*) FILTER (WHERE q.q_status = 'held') INTO v_pending, v_held
    FROM study._comment_queue() q;
  RETURN jsonb_build_object('held_now', v_held_now, 'alert', v_held_now, 'pending', v_pending, 'held', v_held);
END
$fn$;
CREATE FUNCTION study.comment_delete_own(p_comment uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $fn$
DECLARE
  v_user uuid := nullif(current_setting('app.study_user', true), '')::uuid;
  v_author uuid; v_status text;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'LOGIN_REQUIRED'; END IF;
  IF p_comment IS NULL THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
  -- FOR UPDATE serializes with moderate, the automatic `held` and the author suspension.
  SELECT m.user_id, m.status INTO v_author, v_status FROM study.comments m WHERE m.id = p_comment FOR UPDATE;
  IF NOT FOUND OR v_author <> v_user THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
  IF v_status = 'deleted_by_author' THEN
    RETURN jsonb_build_object('accepted', true, 'replayed', true);
  END IF;
  UPDATE study.comments SET status = 'deleted_by_author', deleted_at = clock_timestamp(),
         body = '[removido pelo autor]', request_hash = 'deleted'
   WHERE id = p_comment;
  INSERT INTO study.comment_moderations(comment_id, actor_id, status, source) VALUES (p_comment, v_user, 'deleted_by_author', 'author');
  RETURN jsonb_build_object('accepted', true, 'replayed', false);
END
$fn$;
CREATE FUNCTION study.comment_moderation_queue(p_state text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $fn$
DECLARE v_mod uuid; v_pending int; v_held int; v_items jsonb;
BEGIN
  v_mod := study._comment_moderator();
  IF p_state IS NULL OR p_state NOT IN ('pending', 'all') THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
  SELECT count(*) FILTER (WHERE q.q_pending), count(*) FILTER (WHERE q.q_status = 'held') INTO v_pending, v_held
    FROM study._comment_queue() q;
  SELECT coalesce(jsonb_agg(s.j ORDER BY s.rn), '[]'::jsonb) INTO v_items FROM (
    SELECT row_number() OVER (ORDER BY (q.q_status <> 'held'), q.q_oldest_pending_at NULLS LAST, q.q_created_at, q.q_id) AS rn,
           jsonb_build_object(
             'id', q.q_id, 'body', q.q_body, 'status', q.q_status, 'subject_id', q.q_subject_id, 'item_id', q.q_item_id,
             'created_at', q.q_created_at,
             'reasons', jsonb_build_object('spoiler', q.q_spoiler, 'factual', q.q_factual, 'abuse', q.q_abuse, 'spam', q.q_spam, 'other', q.q_other),
             'blocks', q.q_blocks, 'reporters_suspended', q.q_reporters_suspended,
             'oldest_pending_at', q.q_oldest_pending_at,
             'age_hours', CASE WHEN q.q_oldest_pending_at IS NULL THEN NULL
                               ELSE round((extract(epoch FROM now() - q.q_oldest_pending_at) / 3600)::numeric, 1) END) AS j
      FROM study._comment_queue() q
     WHERE p_state = 'all' OR q.q_pending
     ORDER BY (q.q_status <> 'held'), q.q_oldest_pending_at NULLS LAST, q.q_created_at, q.q_id
     LIMIT 100) s;
  RETURN jsonb_build_object('items', v_items, 'pending', v_pending, 'held', v_held);
END
$fn$;
CREATE FUNCTION study.comment_moderate(p_comment uuid, p_status text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $fn$
DECLARE v_mod uuid; v_id uuid;
BEGIN
  v_mod := study._comment_moderator();
  IF p_comment IS NULL OR p_status IS NULL OR p_status NOT IN ('visible', 'hidden') THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
  UPDATE study.comments SET status = p_status WHERE id = p_comment AND status <> 'deleted_by_author' RETURNING id INTO v_id;
  IF v_id IS NULL THEN
    IF EXISTS (SELECT 1 FROM study.comments m WHERE m.id = p_comment) THEN RAISE EXCEPTION 'COMMENT_ALREADY_DELETED'; END IF;
    RAISE EXCEPTION 'NOT_FOUND';
  END IF;
  INSERT INTO study.comment_moderations(comment_id, actor_id, status, source) VALUES (p_comment, v_mod, p_status, 'moderator');
  RETURN jsonb_build_object('accepted', true);
END
$fn$;
CREATE FUNCTION study.comment_suspend_author(p_comment uuid, p_reason text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $fn$
DECLARE v_mod uuid; v_target uuid; v_id uuid; v_hidden int;
BEGIN
  v_mod := study._comment_moderator();
  IF p_comment IS NULL OR p_reason IS NULL OR length(p_reason) NOT BETWEEN 1 AND 500 THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
  -- Lock order everywhere: moderator advisory (caller) -> target advisory -> rows. user_id is immutable: no row lock needed.
  SELECT m.user_id INTO v_target FROM study.comments m WHERE m.id = p_comment;
  IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
  -- Same lock that comment() and react() of the target take: no comment of the target commits in the middle.
  PERFORM pg_advisory_xact_lock(hashtextextended(v_target::text, 812041));
  IF EXISTS (SELECT 1 FROM study.comment_suspensions s WHERE s.user_id = v_target AND s.lifted_at IS NULL) THEN
    RAISE EXCEPTION 'SUSPENSION_ALREADY_ACTIVE';
  END IF;
  INSERT INTO study.comment_suspensions(user_id, actor_id, source_comment_id, reason)
  VALUES (v_target, v_mod, p_comment, p_reason) RETURNING id INTO v_id;
  WITH h AS (
    UPDATE study.comments SET status = 'hidden' WHERE user_id = v_target AND status IN ('visible', 'held') RETURNING id)
  INSERT INTO study.comment_moderations(comment_id, actor_id, status, source)
  SELECT h.id, v_mod, 'hidden', 'suspension' FROM h;
  GET DIAGNOSTICS v_hidden = ROW_COUNT;
  RETURN jsonb_build_object('accepted', true, 'id', v_id, 'hidden', v_hidden);
END
$fn$;
CREATE FUNCTION study.comment_active_suspensions() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $fn$
DECLARE v_mod uuid;
BEGIN
  v_mod := study._comment_moderator();
  RETURN jsonb_build_object('items', coalesce((
    SELECT jsonb_agg(jsonb_build_object('id', s.id, 'created_at', s.created_at, 'reason', s.reason, 'source_comment_id', s.source_comment_id)
                     ORDER BY s.created_at DESC, s.id)
      FROM study.comment_suspensions s WHERE s.lifted_at IS NULL), '[]'::jsonb));
END
$fn$;
CREATE FUNCTION study.comment_lift_suspension(p_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $fn$
DECLARE v_mod uuid; v_id uuid;
BEGIN
  v_mod := study._comment_moderator();
  IF p_id IS NULL THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
  UPDATE study.comment_suspensions SET lifted_at = clock_timestamp(), lifted_by = v_mod
   WHERE id = p_id AND lifted_at IS NULL RETURNING id INTO v_id;
  IF v_id IS NULL THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
  RETURN jsonb_build_object('accepted', true);
END
$fn$;
-- Housekeeping (5.5 / 8.4): does NOT read app.study_user; counts only. The advisory lock keeps two pods apart.
CREATE FUNCTION study.comment_moderation_housekeeping() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $fn$
DECLARE v_purged int; v_over int; v_oldest numeric;
BEGIN
  IF NOT pg_try_advisory_xact_lock(hashtextextended('moderation-housekeeping', 812041)) THEN
    RETURN jsonb_build_object('ran', false, 'purged', 0, 'pending_over_12h', 0, 'oldest_hours', NULL);
  END IF;
  DELETE FROM study.comment_block_actions WHERE day < (now() AT TIME ZONE 'America/Sao_Paulo')::date - 1;
  GET DIAGNOSTICS v_purged = ROW_COUNT;
  SELECT count(*) FILTER (WHERE q.q_oldest_pending_at < now() - interval '12 hours'),
         round((max(extract(epoch FROM now() - q.q_oldest_pending_at)) / 3600)::numeric, 1)
    INTO v_over, v_oldest
    FROM study._comment_queue() q WHERE q.q_pending;
  RETURN jsonb_build_object('ran', true, 'purged', v_purged, 'pending_over_12h', v_over, 'oldest_hours', v_oldest);
END
$fn$;
ALTER FUNCTION study._comment_moderator() OWNER TO postgres;
ALTER FUNCTION study._comment_queue() OWNER TO postgres;
ALTER FUNCTION study.comment_report(uuid, uuid, uuid, text) OWNER TO postgres;
ALTER FUNCTION study.comment_delete_own(uuid) OWNER TO postgres;
ALTER FUNCTION study.comment_moderation_queue(text) OWNER TO postgres;
ALTER FUNCTION study.comment_moderate(uuid, text) OWNER TO postgres;
ALTER FUNCTION study.comment_suspend_author(uuid, text) OWNER TO postgres;
ALTER FUNCTION study.comment_active_suspensions() OWNER TO postgres;
ALTER FUNCTION study.comment_lift_suspension(uuid) OWNER TO postgres;
ALTER FUNCTION study.comment_moderation_housekeeping() OWNER TO postgres;
REVOKE EXECUTE ON FUNCTION study._comment_moderator(), study._comment_queue(), study._comment_update_guard(),
  study.comment_report(uuid, uuid, uuid, text), study.comment_delete_own(uuid), study.comment_moderation_queue(text),
  study.comment_moderate(uuid, text), study.comment_suspend_author(uuid, text), study.comment_active_suspensions(),
  study.comment_lift_suspension(uuid), study.comment_moderation_housekeeping()
  FROM PUBLIC, anon, authenticated, service_role, study_learner;
GRANT EXECUTE ON FUNCTION study.comment_report(uuid, uuid, uuid, text), study.comment_delete_own(uuid),
  study.comment_moderation_queue(text), study.comment_moderate(uuid, text), study.comment_suspend_author(uuid, text),
  study.comment_active_suspensions(), study.comment_lift_suspension(uuid), study.comment_moderation_housekeeping()
  TO study_learner;
-- Last statement: no client-visible function may exist in schema study (study_learner/service_role grants above are not touched).
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA study FROM PUBLIC, anon, authenticated;
COMMIT;
