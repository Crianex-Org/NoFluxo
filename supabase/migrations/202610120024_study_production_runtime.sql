BEGIN;
DO $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='study_learner') THEN CREATE ROLE study_learner NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS; END IF;
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='study_learner' AND (rolsuper OR rolcreaterole OR rolcreatedb OR rolbypassrls))
 OR EXISTS(SELECT 1 FROM pg_auth_members m JOIN pg_roles r ON r.oid=m.member WHERE r.rolname='study_learner') THEN RAISE EXCEPTION 'UNSAFE_STUDY_LEARNER_ROLE'; END IF;
END $$;
CREATE TABLE study.production_runtime(singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),project_ref text NOT NULL,enabled boolean NOT NULL DEFAULT false);
ALTER TABLE study.production_runtime ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON study.production_runtime FROM PUBLIC,anon,authenticated,service_role;
GRANT USAGE ON SCHEMA study TO study_learner;
CREATE FUNCTION study.learner_catalog_lock() RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE seq bigint;BEGIN SELECT committed_seq INTO seq FROM study.catalog_clock WHERE singleton FOR SHARE;RETURN seq;END $$;
CREATE FUNCTION study.prune_learner_telemetry() RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 PERFORM pg_advisory_xact_lock(1831642018);
 DELETE FROM study.telemetry_daily WHERE day<(now() AT TIME ZONE 'UTC')::date-CASE WHEN code IN('timeout','network','sync_conflict','unexpected') THEN 30 ELSE 180 END;
 DELETE FROM study.telemetry_loss_daily WHERE day<(now() AT TIME ZONE 'UTC')::date-180;
END $$;
-- Read-only catalog access; no role membership, BYPASSRLS, ownership or editorial write.
DO $$ DECLARE name text;BEGIN
 FOREACH name IN ARRAY ARRAY['production_runtime','subjects','subject_heads','content_items','content_revisions','content_alignments','topic_revisions','topic_prior_knowledge','sources','source_revisions','content_sources','curriculum_releases','curriculum_nodes','curriculum_prerequisites','question_families','editorial_publication_modes'] LOOP
  EXECUTE format('GRANT SELECT ON study.%I TO study_learner',name);
  EXECUTE format('CREATE POLICY production_catalog_read ON study.%I FOR SELECT TO study_learner USING(true)',name);
 END LOOP;
 FOREACH name IN ARRAY ARRAY['learner_sessions','learner_attempts','learner_cards','learner_feedback','learner_theory_reads','telemetry_devices','telemetry_daily','telemetry_loss_daily'] LOOP
  EXECUTE format('GRANT SELECT,INSERT ON study.%I TO study_learner',name);
  EXECUTE format('CREATE POLICY production_owner ON study.%I TO study_learner USING(user_id=nullif(current_setting(''app.study_user'',true),'''')::uuid) WITH CHECK(user_id=nullif(current_setting(''app.study_user'',true),'''')::uuid)',name);
 END LOOP;
END $$;
GRANT UPDATE ON study.learner_cards,study.telemetry_devices,study.telemetry_daily,study.telemetry_loss_daily TO study_learner;
GRANT SELECT,INSERT ON study.learner_slots TO study_learner;
CREATE POLICY production_slot_owner ON study.learner_slots TO study_learner
 USING(EXISTS(SELECT 1 FROM study.learner_sessions s WHERE s.id=session_id AND s.user_id=nullif(current_setting('app.study_user',true),'')::uuid))
 WITH CHECK(EXISTS(SELECT 1 FROM study.learner_sessions s WHERE s.id=session_id AND s.user_id=nullif(current_setting('app.study_user',true),'')::uuid));
GRANT SELECT ON study.exam_sessions,study.exam_answers,study.exam_slots TO study_learner;
CREATE POLICY production_exam_owner ON study.exam_sessions FOR SELECT TO study_learner USING(user_id=nullif(current_setting('app.study_user',true),'')::uuid);
CREATE POLICY production_exam_answer_owner ON study.exam_answers FOR SELECT TO study_learner USING(user_id=nullif(current_setting('app.study_user',true),'')::uuid);
CREATE POLICY production_exam_slot_owner ON study.exam_slots FOR SELECT TO study_learner USING(EXISTS(SELECT 1 FROM study.exam_sessions s WHERE s.id=session_id AND s.user_id=nullif(current_setting('app.study_user',true),'')::uuid));
GRANT USAGE,SELECT ON SEQUENCE study.learner_attempts_accepted_seq_seq TO study_learner;
GRANT EXECUTE ON FUNCTION study.hash_json(jsonb),study.resolve_adoptions(uuid,bigint),study.learner_catalog_lock(),study.prune_learner_telemetry() TO study_learner;
-- Even a service-role connection cannot fabricate publication evidence in the hosted runtime.
CREATE FUNCTION study._production_publication_authority() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM study.production_runtime WHERE singleton AND enabled) AND session_user<>'postgres' THEN RAISE EXCEPTION 'PRODUCTION_PUBLICATION_REQUIRES_MAINTAINER'; END IF;
 RETURN CASE WHEN TG_OP='DELETE' THEN OLD ELSE NEW END;
END $$;
CREATE TRIGGER production_mode_authority BEFORE INSERT OR UPDATE OR DELETE ON study.editorial_publication_modes FOR EACH ROW EXECUTE FUNCTION study._production_publication_authority();
CREATE TRIGGER production_validation_authority BEFORE INSERT OR UPDATE OR DELETE ON study.validation_receipts FOR EACH ROW EXECUTE FUNCTION study._production_publication_authority();
CREATE TRIGGER production_receipt_authority BEFORE INSERT OR UPDATE OR DELETE ON study.editorial_receipts FOR EACH ROW EXECUTE FUNCTION study._production_publication_authority();
REVOKE INSERT,UPDATE,DELETE,TRUNCATE ON study.editorial_publication_modes,study.validation_receipts,study.editorial_receipts FROM service_role;
REVOKE EXECUTE ON FUNCTION study._production_publication_authority(),study.learner_catalog_lock(),study.prune_learner_telemetry() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION study.learner_catalog_lock(),study.prune_learner_telemetry() TO study_learner;
COMMIT;
