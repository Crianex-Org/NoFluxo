BEGIN;
-- a. grants transacionais (sem FK: não trava auth.users)
CREATE TABLE study.erasure_grants (
  xact xid8 NOT NULL, user_id uuid NOT NULL,
  finalidade text NOT NULL CHECK (finalidade IN ('exclusao','transferencia_autoria')),
  PRIMARY KEY (xact, user_id, finalidade));
ALTER TABLE study.erasure_grants ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON study.erasure_grants FROM PUBLIC, anon, authenticated, service_role;

-- b. imutabilidade do aluno: UPDATE sempre nega; DELETE só com grant do dono nesta transação
CREATE FUNCTION study._deny_learner_mutation() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $fn$
DECLARE dono uuid;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'IMMUTABLE: %', TG_TABLE_NAME USING ERRCODE = '55000';
  END IF;
  IF TG_TABLE_NAME = 'learner_slots' THEN
    SELECT s.user_id INTO dono FROM study.learner_sessions s WHERE s.id = OLD.session_id;
  ELSIF TG_TABLE_NAME = 'exam_slots' THEN
    SELECT s.user_id INTO dono FROM study.exam_sessions s WHERE s.id = OLD.session_id;
  ELSE
    dono := OLD.user_id;
  END IF;
  IF dono IS NOT NULL AND EXISTS (SELECT 1 FROM study.erasure_grants g
      WHERE g.xact = pg_current_xact_id() AND g.user_id = dono AND g.finalidade = 'exclusao') THEN
    RETURN OLD;                                   -- DELETE autorizado: devolve OLD, nunca NEW (NULL)
  END IF;
  RAISE EXCEPTION 'IMMUTABLE: %', TG_TABLE_NAME USING ERRCODE = '55000';
END
$fn$;
ALTER FUNCTION study._deny_learner_mutation() OWNER TO postgres;
-- os 8 triggers, com os mesmos nomes (learner_immutable × 5; study_exam_{slots,answers,feedback}_immutable)
DO $t$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['learner_sessions','learner_slots','learner_attempts','learner_feedback','learner_theory_reads'] LOOP
  EXECUTE format('CREATE OR REPLACE TRIGGER learner_immutable BEFORE UPDATE OR DELETE ON study.%I FOR EACH ROW EXECUTE FUNCTION study._deny_learner_mutation()', t);
 END LOOP;
END $t$;
CREATE OR REPLACE TRIGGER study_exam_slots_immutable BEFORE UPDATE OR DELETE ON study.exam_slots
  FOR EACH ROW EXECUTE FUNCTION study._deny_learner_mutation();
CREATE OR REPLACE TRIGGER study_exam_answers_immutable BEFORE UPDATE OR DELETE ON study.exam_answers
  FOR EACH ROW EXECUTE FUNCTION study._deny_learner_mutation();
CREATE OR REPLACE TRIGGER study_exam_feedback_immutable BEFORE UPDATE OR DELETE ON study.exam_feedback
  FOR EACH ROW EXECUTE FUNCTION study._deny_learner_mutation();

-- c. guard de comentários: ramos de grant no topo, cada um com o seu RETURN; depois o corpo da 0022 sem alteração
CREATE OR REPLACE FUNCTION study._comment_update_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $fn$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF EXISTS (SELECT 1 FROM study.erasure_grants g WHERE g.xact = pg_current_xact_id()
               AND g.user_id = OLD.user_id AND g.finalidade = 'exclusao') THEN
      RETURN OLD;                                 -- DELETE com grant
    END IF;
  ELSIF OLD.parent_id IS NOT NULL AND NEW.parent_id IS NULL
        AND (to_jsonb(NEW) - 'parent_id') = (to_jsonb(OLD) - 'parent_id')
        AND EXISTS (SELECT 1 FROM study.erasure_grants g JOIN study.comments p ON p.user_id = g.user_id
                    WHERE p.id = OLD.parent_id AND g.xact = pg_current_xact_id() AND g.finalidade = 'exclusao') THEN
    RETURN NEW;                                   -- só parent_id -> NULL, pai de quem tem grant
  END IF;
  -- corpo da 0022, verbatim (plano de comentários §7, item 7): nega DELETE, campos imutáveis, sentinelas
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'IMMUTABLE: %', TG_TABLE_NAME USING ERRCODE = '55000';
  END IF;
  -- [RENDER] 0022 body verbatim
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

-- d. [RENDER: invented from §6.2 d prose]
CREATE FUNCTION study._content_revision_sealed() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $fn$
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.created_by IS NOT NULL AND NEW.created_by IS DISTINCT FROM OLD.created_by
     AND (to_jsonb(NEW) - 'created_by') = (to_jsonb(OLD) - 'created_by')
     AND EXISTS (SELECT 1 FROM study.erasure_grants g WHERE g.xact = pg_current_xact_id()
                 AND g.user_id = OLD.created_by AND g.finalidade = 'transferencia_autoria') THEN
    RETURN NEW;
  END IF;
  IF OLD.status='published' THEN RAISE EXCEPTION 'IMMUTABLE_PUBLISHED: %',TG_TABLE_NAME USING ERRCODE='55000'; END IF;
  RETURN CASE WHEN TG_OP='DELETE' THEN OLD ELSE NEW END;
END
$fn$;
ALTER FUNCTION study._content_revision_sealed() OWNER TO postgres;
CREATE OR REPLACE TRIGGER content_revision_sealed BEFORE UPDATE OR DELETE ON study.content_revisions
  FOR EACH ROW EXECUTE FUNCTION study._content_revision_sealed();
CREATE FUNCTION study.transferir_autoria_editorial(p_de uuid, p_sentinela uuid) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = '' AS $fn$
DECLARE n jsonb := '{}'; c bigint;
BEGIN
  IF p_de = p_sentinela OR NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = p_sentinela
       AND u.raw_app_meta_data->>'nofluxo_sentinela' = 'editorial') THEN
    RAISE EXCEPTION 'SENTINELA_INVALIDA';
  END IF;
  INSERT INTO study.erasure_grants VALUES (pg_current_xact_id(), p_de, 'transferencia_autoria') ON CONFLICT DO NOTHING;
  UPDATE study.content_revisions SET created_by = p_sentinela WHERE created_by = p_de;
  GET DIAGNOSTICS c = ROW_COUNT; n := n || jsonb_build_object('content_revisions', c);
  UPDATE study.admin_actions SET actor_id = p_sentinela WHERE actor_id = p_de;
  GET DIAGNOSTICS c = ROW_COUNT; n := n || jsonb_build_object('admin_actions', c);
  UPDATE study.comment_moderations SET actor_id = p_sentinela WHERE actor_id = p_de AND source IN ('moderator','suspension');
  GET DIAGNOSTICS c = ROW_COUNT; n := n || jsonb_build_object('comment_moderations', c);
  UPDATE study.comment_suspensions SET actor_id = p_sentinela WHERE actor_id = p_de;
  GET DIAGNOSTICS c = ROW_COUNT; n := n || jsonb_build_object('comment_suspensions_actor', c);
  UPDATE study.comment_suspensions SET lifted_by = p_sentinela WHERE lifted_by = p_de;
  GET DIAGNOSTICS c = ROW_COUNT; n := n || jsonb_build_object('comment_suspensions_lifted', c);
  DELETE FROM study.erasure_grants WHERE xact = pg_current_xact_id() AND user_id = p_de AND finalidade = 'transferencia_autoria';
  RETURN n;
END
$fn$;
ALTER FUNCTION study.transferir_autoria_editorial(uuid,uuid) OWNER TO postgres;
REVOKE EXECUTE ON FUNCTION study.transferir_autoria_editorial(uuid,uuid) FROM PUBLIC, anon, authenticated, service_role;

-- e. índices (a 0022 já cria comment_blocks(blocked_id) e comment_moderations(comment_id, created_at DESC))
CREATE INDEX study_learner_cards_last_attempt ON study.learner_cards(last_attempt_id);
CREATE INDEX study_exam_answers_supersedes ON study.exam_answers(supersedes_event_id) WHERE supersedes_event_id IS NOT NULL;
CREATE INDEX study_exam_answers_user ON study.exam_answers(user_id);
CREATE INDEX study_learner_feedback_user ON study.learner_feedback(user_id);
CREATE INDEX study_exam_feedback_user ON study.exam_feedback(user_id);
CREATE INDEX study_comments_parent ON study.comments(parent_id);
CREATE INDEX study_comment_likes_user ON study.comment_likes(user_id);
CREATE INDEX study_comment_reports_user ON study.comment_reports(user_id);

-- f. recusa editorial compartilhada  -- v3
CREATE FUNCTION study._recusa_editorial(p_user uuid) RETURNS void
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $fn$
BEGIN
  IF EXISTS (SELECT 1 FROM study.admin_actions WHERE actor_id = p_user)
     OR EXISTS (SELECT 1 FROM study.content_revisions WHERE created_by = p_user)
     OR EXISTS (SELECT 1 FROM study.comment_moderations WHERE actor_id = p_user AND source <> 'author')
     OR EXISTS (SELECT 1 FROM study.comment_suspensions WHERE actor_id = p_user OR lifted_by = p_user) THEN
    RAISE EXCEPTION 'CONTA_COM_AUTORIA_EDITORIAL';
  END IF;
END
$fn$;

-- f'. lotes do aluno (§4.7)  -- v3
CREATE FUNCTION study.apagar_lote_de_estudo(p_user uuid, p_limite int, p_orcamento_ms int) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = '' AS $fn$
DECLARE inicio timestamptz := clock_timestamp(); total bigint := 0; c bigint; etapa int := 1;
BEGIN
  IF p_limite NOT BETWEEN 100 AND 10000 OR p_orcamento_ms NOT BETWEEN 100 AND 5000 THEN
    RAISE EXCEPTION 'LOTE_INVALIDO';
  END IF;
  PERFORM study._recusa_editorial(p_user);
  INSERT INTO study.erasure_grants VALUES (pg_current_xact_id(), p_user, 'exclusao') ON CONFLICT DO NOTHING;
  WHILE etapa <= 6 AND clock_timestamp() - inicio < p_orcamento_ms * interval '1 millisecond' LOOP
    CASE etapa   -- ordem das FKs: cartões -> feedback -> tentativas -> slots -> sessões -> leituras
      WHEN 1 THEN DELETE FROM study.learner_cards WHERE ctid = ANY (ARRAY(
        SELECT ctid FROM study.learner_cards WHERE user_id = p_user LIMIT p_limite));
      WHEN 2 THEN DELETE FROM study.learner_feedback WHERE ctid = ANY (ARRAY(
        SELECT f.ctid FROM study.learner_feedback f JOIN study.learner_attempts a ON a.id = f.attempt_id
         WHERE a.user_id = p_user LIMIT p_limite));
      WHEN 3 THEN DELETE FROM study.learner_attempts WHERE ctid = ANY (ARRAY(
        SELECT ctid FROM study.learner_attempts WHERE user_id = p_user LIMIT p_limite));
      WHEN 4 THEN DELETE FROM study.learner_slots WHERE ctid = ANY (ARRAY(
        SELECT sl.ctid FROM study.learner_slots sl JOIN study.learner_sessions s ON s.id = sl.session_id
         WHERE s.user_id = p_user LIMIT p_limite));
      WHEN 5 THEN DELETE FROM study.learner_sessions WHERE ctid = ANY (ARRAY(
        SELECT ctid FROM study.learner_sessions WHERE user_id = p_user LIMIT p_limite));
      ELSE DELETE FROM study.learner_theory_reads WHERE ctid = ANY (ARRAY(
        SELECT ctid FROM study.learner_theory_reads WHERE user_id = p_user LIMIT p_limite));
    END CASE;
    GET DIAGNOSTICS c = ROW_COUNT;
    total := total + c;
    IF c < p_limite THEN etapa := etapa + 1; END IF;
  END LOOP;
  DELETE FROM study.erasure_grants WHERE xact = pg_current_xact_id() AND user_id = p_user AND finalidade = 'exclusao';
  RETURN jsonb_build_object('apagadas', total, 'restante', etapa <= 6);
END
$fn$;

-- g. exclusão completa (resto do aluno, simulados, comunidade, telemetria), uma transação
CREATE FUNCTION study.apagar_dados_da_conta(p_user uuid) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = '' AS $fn$
DECLARE n jsonb := '{}'; c bigint;
BEGIN
  PERFORM study._recusa_editorial(p_user);                                       -- v3 (antes: IF inline)
  INSERT INTO study.erasure_grants(xact, user_id, finalidade)
  VALUES (pg_current_xact_id(), p_user, 'exclusao') ON CONFLICT DO NOTHING;
  DELETE FROM study.learner_cards WHERE user_id = p_user;
  GET DIAGNOSTICS c = ROW_COUNT; n := n || jsonb_build_object('learner_cards', c);  -- v3; idem em cada DELETE
  DELETE FROM study.learner_feedback WHERE attempt_id IN (SELECT id FROM study.learner_attempts WHERE user_id = p_user);
  GET DIAGNOSTICS c = ROW_COUNT; n := n || jsonb_build_object('learner_feedback', c);  -- [RENDER]
  DELETE FROM study.learner_attempts WHERE user_id = p_user;
  GET DIAGNOSTICS c = ROW_COUNT; n := n || jsonb_build_object('learner_attempts', c);  -- [RENDER]
  DELETE FROM study.learner_slots WHERE session_id IN (SELECT id FROM study.learner_sessions WHERE user_id = p_user);
  GET DIAGNOSTICS c = ROW_COUNT; n := n || jsonb_build_object('learner_slots', c);  -- [RENDER]
  DELETE FROM study.learner_sessions WHERE user_id = p_user;
  GET DIAGNOSTICS c = ROW_COUNT; n := n || jsonb_build_object('learner_sessions', c);  -- [RENDER]
  DELETE FROM study.learner_theory_reads WHERE user_id = p_user;
  GET DIAGNOSTICS c = ROW_COUNT; n := n || jsonb_build_object('learner_theory_reads', c);  -- [RENDER]
  DELETE FROM study.exam_feedback WHERE event_id IN (SELECT event_id FROM study.exam_answers WHERE user_id = p_user);
  GET DIAGNOSTICS c = ROW_COUNT; n := n || jsonb_build_object('exam_feedback', c);  -- [RENDER]
  DELETE FROM study.exam_answers WHERE user_id = p_user;
  GET DIAGNOSTICS c = ROW_COUNT; n := n || jsonb_build_object('exam_answers', c);  -- [RENDER]
  DELETE FROM study.exam_slots WHERE session_id IN (SELECT id FROM study.exam_sessions WHERE user_id = p_user);
  GET DIAGNOSTICS c = ROW_COUNT; n := n || jsonb_build_object('exam_slots', c);  -- [RENDER]
  DELETE FROM study.exam_sessions WHERE user_id = p_user;
  GET DIAGNOSTICS c = ROW_COUNT; n := n || jsonb_build_object('exam_sessions', c);  -- [RENDER]
  -- seção de comentários: travas antes de qualquer escrita  -- v3 (r2-sql #10)
  PERFORM pg_advisory_xact_lock(hashtextextended(p_user::text, 812041));
  PERFORM 1 FROM study.comments WHERE user_id = p_user FOR UPDATE;
  DELETE FROM study.comment_blocks WHERE blocker_id = p_user OR blocked_id = p_user;
  GET DIAGNOSTICS c = ROW_COUNT; n := n || jsonb_build_object('comment_blocks', c);  -- [RENDER]
  DELETE FROM study.comment_block_actions WHERE user_id = p_user;                -- v3 (r2-sql #1)
  GET DIAGNOSTICS c = ROW_COUNT; n := n || jsonb_build_object('comment_block_actions', c);  -- [RENDER]
  DELETE FROM study.community_terms_acceptances WHERE user_id = p_user;
  GET DIAGNOSTICS c = ROW_COUNT; n := n || jsonb_build_object('community_terms_acceptances', c);  -- [RENDER]
  UPDATE study.comment_suspensions SET source_comment_id = NULL
   WHERE source_comment_id IN (SELECT id FROM study.comments WHERE user_id = p_user);
  GET DIAGNOSTICS c = ROW_COUNT; n := n || jsonb_build_object('comment_suspensions_upd', c);  -- [RENDER]
  DELETE FROM study.comment_suspensions WHERE user_id = p_user;
  GET DIAGNOSTICS c = ROW_COUNT; n := n || jsonb_build_object('comment_suspensions', c);  -- [RENDER]
  DELETE FROM study.comment_likes
   WHERE user_id = p_user OR comment_id IN (SELECT id FROM study.comments WHERE user_id = p_user);
  GET DIAGNOSTICS c = ROW_COUNT; n := n || jsonb_build_object('comment_likes', c);  -- [RENDER]
  DELETE FROM study.comment_reports
   WHERE user_id = p_user OR comment_id IN (SELECT id FROM study.comments WHERE user_id = p_user);
  GET DIAGNOSTICS c = ROW_COUNT; n := n || jsonb_build_object('comment_reports', c);  -- [RENDER]
  DELETE FROM study.comment_moderations
   WHERE comment_id IN (SELECT id FROM study.comments WHERE user_id = p_user)
      OR (actor_id = p_user AND source = 'author');
  GET DIAGNOSTICS c = ROW_COUNT; n := n || jsonb_build_object('comment_moderations', c);  -- [RENDER]
  UPDATE study.comments SET parent_id = NULL
   WHERE parent_id IN (SELECT id FROM study.comments WHERE user_id = p_user) AND user_id <> p_user;
  GET DIAGNOSTICS c = ROW_COUNT; n := n || jsonb_build_object('comments_upd', c);  -- [RENDER]
  DELETE FROM study.comments WHERE user_id = p_user;
  GET DIAGNOSTICS c = ROW_COUNT; n := n || jsonb_build_object('comments', c);  -- [RENDER]
  DELETE FROM study.telemetry_devices WHERE user_id = p_user;
  GET DIAGNOSTICS c = ROW_COUNT; n := n || jsonb_build_object('telemetry_devices', c);  -- [RENDER]
  DELETE FROM study.telemetry_daily WHERE user_id = p_user;
  GET DIAGNOSTICS c = ROW_COUNT; n := n || jsonb_build_object('telemetry_daily', c);  -- [RENDER]
  DELETE FROM study.telemetry_loss_daily WHERE user_id = p_user;
  GET DIAGNOSTICS c = ROW_COUNT; n := n || jsonb_build_object('telemetry_loss_daily', c);  -- [RENDER]
  DELETE FROM study.erasure_grants
   WHERE xact = pg_current_xact_id() AND user_id = p_user AND finalidade = 'exclusao';
  RETURN n;
END
$fn$;

-- h. donos e EXECUTE: só postgres
ALTER FUNCTION study._recusa_editorial(uuid) OWNER TO postgres;
ALTER FUNCTION study.apagar_lote_de_estudo(uuid,int,int) OWNER TO postgres;
ALTER FUNCTION study.apagar_dados_da_conta(uuid) OWNER TO postgres;
REVOKE EXECUTE ON FUNCTION study._recusa_editorial(uuid), study.apagar_lote_de_estudo(uuid,int,int),
  study.apagar_dados_da_conta(uuid) FROM PUBLIC, anon, authenticated, service_role;
-- Last statement: no client-visible function may exist in schema study.
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA study FROM PUBLIC, anon, authenticated;
COMMIT;
