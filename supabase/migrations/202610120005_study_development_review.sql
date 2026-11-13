-- Explicit offline agent-artifact replay for isolated LOCAL development datasets.
-- No semantic/provider receipt is created by this mode.
BEGIN;
ALTER TABLE study.editorial_keys DROP CONSTRAINT editorial_keys_capabilities_check;
ALTER TABLE study.editorial_keys ADD CHECK(capabilities <@ ARRAY['read','read_library','stage','validate','publish','shared_write','official_import','load_development']);
ALTER TABLE study.editorial_receipts DROP CONSTRAINT editorial_receipts_mode_check;
ALTER TABLE study.editorial_receipts ADD CHECK(mode IN ('local_test','local_review','semantic'));
ALTER TABLE study.editorial_publication_modes DROP CONSTRAINT editorial_publication_modes_mode_check;
ALTER TABLE study.editorial_publication_modes ADD CHECK(mode IN ('local_test','local_review','semantic'));
CREATE FUNCTION study._development_review_guard() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF NEW.mode='local_review' AND (current_setting('study.environment',true) IS DISTINCT FROM 'local'
  OR NOT EXISTS(SELECT 1 FROM study.editorial_runtime r WHERE r.singleton AND r.environment='local' AND r.project_id='nofluxo-studies-local-20261012')
  OR NOT EXISTS(SELECT 1 FROM study.editorial_batches b JOIN study.subjects s ON s.id=b.subject_id JOIN study.editorial_keys k ON k.id=b.key_id
    WHERE b.id=NEW.batch_id AND s.slug LIKE 'cgu-infra-dev-%' AND s.context @> '{"local_development_dataset":true}'::jsonb
    AND 'load_development'=ANY(k.capabilities) AND k.revoked_at IS NULL AND k.expires_at>now()))
 THEN RAISE EXCEPTION 'DEVELOPMENT_REVIEW_ONLY'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER development_receipt_guard BEFORE INSERT ON study.editorial_receipts FOR EACH ROW EXECUTE FUNCTION study._development_review_guard();
CREATE TRIGGER development_publication_guard BEFORE INSERT ON study.editorial_publication_modes FOR EACH ROW EXECUTE FUNCTION study._development_review_guard();
REVOKE ALL ON FUNCTION study._development_review_guard() FROM PUBLIC,anon,authenticated;
COMMIT;
