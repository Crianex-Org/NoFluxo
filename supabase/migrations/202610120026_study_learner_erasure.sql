BEGIN;
CREATE SCHEMA IF NOT EXISTS study_private;
REVOKE ALL ON SCHEMA study_private FROM PUBLIC,anon,authenticated,service_role,study_learner;
CREATE TABLE study_private.user_erasure(xact bigint NOT NULL,user_id uuid NOT NULL,PRIMARY KEY(xact,user_id));
REVOKE ALL ON study_private.user_erasure FROM PUBLIC,anon,authenticated,service_role,study_learner;
CREATE FUNCTION study._learner_ledger_immutable() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE owner_id uuid;BEGIN
 IF TG_OP='DELETE' THEN
  IF TG_TABLE_NAME='learner_slots' THEN SELECT user_id INTO owner_id FROM study.learner_sessions WHERE id=OLD.session_id;
  ELSIF TG_TABLE_NAME='exam_slots' THEN SELECT user_id INTO owner_id FROM study.exam_sessions WHERE id=OLD.session_id;
  ELSE owner_id:=(to_jsonb(OLD)->>'user_id')::uuid; END IF;
  IF EXISTS(SELECT 1 FROM study_private.user_erasure e WHERE e.xact=txid_current() AND e.user_id=owner_id) THEN RETURN OLD; END IF;
 END IF;
 RAISE EXCEPTION 'IMMUTABLE: %',TG_TABLE_NAME USING ERRCODE='55000';
END $$;
DO $$ DECLARE r record;BEGIN
 FOR r IN SELECT n.nspname,c.relname,t.tgname FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace
 WHERE NOT t.tgisinternal AND n.nspname='study' AND t.tgfoid='study._deny_mutation()'::regprocedure
 AND c.relname IN('learner_sessions','learner_slots','learner_attempts','learner_feedback','learner_theory_reads','exam_answers','exam_slots','exam_feedback') LOOP
  EXECUTE format('DROP TRIGGER %I ON %I.%I',r.tgname,r.nspname,r.relname);
  EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE OR DELETE ON %I.%I FOR EACH ROW EXECUTE FUNCTION study._learner_ledger_immutable()',r.tgname,r.nspname,r.relname);
 END LOOP;
END $$;
CREATE FUNCTION study.erase_learner_on_auth_delete() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 -- This rollout never creates editorial authors. Their audit history needs a separate maintainer workflow.
 IF EXISTS(SELECT 1 FROM study.content_revisions WHERE created_by=OLD.id) THEN RAISE EXCEPTION 'EDITORIAL_AUTHOR_ERASURE_REQUIRES_MAINTAINER'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(OLD.id::text,714007));
 PERFORM pg_advisory_xact_lock(hashtextextended(OLD.id::text,17));
 PERFORM pg_advisory_xact_lock(hashtextextended(OLD.id::text,812041));
 INSERT INTO study_private.user_erasure VALUES(txid_current(),OLD.id);
 DELETE FROM study.learner_cards WHERE user_id=OLD.id;
 DELETE FROM study.learner_feedback WHERE user_id=OLD.id;
 DELETE FROM study.learner_attempts WHERE user_id=OLD.id;
 DELETE FROM study.learner_slots WHERE session_id IN(SELECT id FROM study.learner_sessions WHERE user_id=OLD.id);
 DELETE FROM study.learner_sessions WHERE user_id=OLD.id;
 DELETE FROM study.learner_theory_reads WHERE user_id=OLD.id;
 DELETE FROM study.exam_feedback WHERE user_id=OLD.id;
 DELETE FROM study.exam_answers WHERE user_id=OLD.id;
 DELETE FROM study.exam_slots WHERE session_id IN(SELECT id FROM study.exam_sessions WHERE user_id=OLD.id);
 DELETE FROM study.exam_sessions WHERE user_id=OLD.id;
 DELETE FROM study.comment_likes WHERE user_id=OLD.id OR comment_id IN(SELECT id FROM study.comments WHERE user_id=OLD.id);
 DELETE FROM study.comment_reports WHERE user_id=OLD.id OR comment_id IN(SELECT id FROM study.comments WHERE user_id=OLD.id);
 DELETE FROM study.comment_moderations WHERE actor_id=OLD.id OR comment_id IN(SELECT id FROM study.comments WHERE user_id=OLD.id);
 UPDATE study.comments SET parent_id=NULL WHERE user_id<>OLD.id AND parent_id IN(SELECT id FROM study.comments WHERE user_id=OLD.id);
 DELETE FROM study.comments WHERE user_id=OLD.id;
 DELETE FROM study.telemetry_devices WHERE user_id=OLD.id;
 DELETE FROM study.telemetry_daily WHERE user_id=OLD.id;
 DELETE FROM study.telemetry_loss_daily WHERE user_id=OLD.id;
 DELETE FROM study.admin_actions WHERE actor_id=OLD.id;
 DELETE FROM study_private.user_erasure WHERE xact=txid_current() AND user_id=OLD.id;
 RETURN OLD;
END $$;
CREATE TRIGGER study_erase_learner_before_auth_delete BEFORE DELETE ON auth.users FOR EACH ROW EXECUTE FUNCTION study.erase_learner_on_auth_delete();
REVOKE EXECUTE ON FUNCTION study._learner_ledger_immutable(),study.erase_learner_on_auth_delete() FROM PUBLIC,anon,authenticated,service_role,study_learner;
COMMIT;
