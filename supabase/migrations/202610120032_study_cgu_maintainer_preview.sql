-- Explicit maintainer waiver, 2026-11-01: publish this frozen CGU release as-is.
-- Structural checks remain mandatory. Semantic/human validation stays NOT RUN.
-- This is not a general development-content switch or a semantic-review receipt.
BEGIN;
CREATE TABLE study.maintainer_previews(
 release_id uuid PRIMARY KEY REFERENCES study.curriculum_releases(id)
   CHECK(release_id='98c43134-66fc-5b0c-bcaf-d913dfea0201'),
 subject_id uuid NOT NULL REFERENCES study.subjects(id)
   CHECK(subject_id='0794dbc3-08d1-54f7-9c0c-3bd18a56a519'),
 snapshot_sha256 text NOT NULL UNIQUE
   CHECK(snapshot_sha256='55355b05600835b0615d78b04788802780611325899fe30f5362adf92aa5ea86'),
 approval_text text NOT NULL CHECK(approval_text='No need for the validation for now, publish it as is'),
 disclosure text NOT NULL CHECK(length(disclosure)>40),
 approved_revision_ids uuid[] NOT NULL CHECK(cardinality(approved_revision_ids)=4096),
 validation_status text NOT NULL DEFAULT 'pending' CHECK(validation_status='pending'),
 release_hash text CHECK(release_hash ~ '^[a-f0-9]{64}$'),
 enabled boolean NOT NULL DEFAULT false,
 approved_at timestamptz NOT NULL DEFAULT now(),sealed_at timestamptz,
 disabled_reason text,
 CHECK(NOT enabled OR (release_hash IS NOT NULL AND sealed_at IS NOT NULL))
);
ALTER TABLE study.maintainer_previews ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON study.maintainer_previews FROM PUBLIC,anon,authenticated,service_role,study_learner;

ALTER TABLE study.validation_receipts ADD COLUMN preview_release_id uuid REFERENCES study.maintainer_previews(release_id);
ALTER TABLE study.validation_receipts DROP CONSTRAINT validation_receipts_mode_shape;
ALTER TABLE study.validation_receipts ADD CONSTRAINT validation_receipts_mode_shape CHECK(structural_status='passed' AND(
 (validation_mode='local_structural' AND semantic_status='not_run' AND verdict_id IS NULL AND validator IS NULL AND preview_release_id IS NULL)
 OR(validation_mode='agent_semantic' AND semantic_status='passed' AND validator='claude-code-subagent' AND verdict_id IS NOT NULL AND preview_release_id IS NULL)
 OR(validation_mode='university_review' AND semantic_status='not_run' AND validator='independent-university-review' AND verdict_id IS NULL AND preview_release_id IS NULL)
 OR(validation_mode='maintainer_preview' AND semantic_status='not_run' AND validator='maintainer-waiver' AND verdict_id IS NULL AND preview_release_id IS NOT NULL)));

ALTER TABLE study.editorial_publication_modes ADD COLUMN preview_release_id uuid REFERENCES study.maintainer_previews(release_id);
ALTER TABLE study.editorial_publication_modes DROP CONSTRAINT editorial_publication_modes_mode_check;
ALTER TABLE study.editorial_publication_modes ADD CONSTRAINT editorial_publication_modes_mode_check
 CHECK(mode IN('local_test','local_review','semantic','agent_semantic','university_review','maintainer_preview'));
ALTER TABLE study.editorial_publication_modes DROP CONSTRAINT editorial_publication_modes_shape;
ALTER TABLE study.editorial_publication_modes ADD CONSTRAINT editorial_publication_modes_shape CHECK(
 (mode IN('local_test','local_review','semantic') AND batch_id IS NOT NULL AND receipt_id IS NOT NULL AND import_id IS NULL AND validation_receipt_id IS NULL AND university_release_id IS NULL AND preview_release_id IS NULL)
 OR(mode='agent_semantic' AND import_id IS NOT NULL AND validation_receipt_id IS NOT NULL AND batch_id IS NULL AND receipt_id IS NULL AND university_release_id IS NULL AND preview_release_id IS NULL)
 OR(mode='university_review' AND university_release_id IS NOT NULL AND validation_receipt_id IS NOT NULL AND batch_id IS NULL AND receipt_id IS NULL AND import_id IS NULL AND preview_release_id IS NULL)
 OR(mode='maintainer_preview' AND preview_release_id IS NOT NULL AND validation_receipt_id IS NOT NULL AND batch_id IS NULL AND receipt_id IS NULL AND import_id IS NULL AND university_release_id IS NULL));

CREATE FUNCTION study.record_maintainer_preview_validation(p_revision uuid,p_release uuid) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE p study.maintainer_previews%ROWTYPE;receipt uuid;dep text;structural jsonb;
BEGIN
 SELECT * INTO STRICT p FROM study.maintainer_previews WHERE release_id=p_release FOR SHARE;
 IF NOT(p_revision=ANY(p.approved_revision_ids)) THEN RAISE EXCEPTION 'PREVIEW_REVISION_NOT_APPROVED';END IF;
 structural:=study.validate_content(p_revision);
 dep:=study.hash_json(study.content_manifest(p_revision));
 SELECT id INTO receipt FROM study.validation_receipts WHERE content_revision_id=p_revision AND preview_release_id=p_release AND dependency_hash=dep;
 IF FOUND THEN RETURN receipt;END IF;
 INSERT INTO study.validation_receipts(content_revision_id,dependency_hash,validation_mode,structural_status,semantic_status,policy_version,results,validator,preview_release_id)
 VALUES(p_revision,dep,'maintainer_preview','passed','not_run','maintainer-cgu-preview-v1',
  jsonb_build_object('structural',structural,'validation_status','pending','snapshot_sha256',p.snapshot_sha256,'disclosure',p.disclosure),
  'maintainer-waiver',p_release) RETURNING id INTO receipt;
 RETURN receipt;
END $$;

CREATE FUNCTION study._maintainer_preview_publication_guard() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF NEW.mode='maintainer_preview' AND NOT EXISTS(
  SELECT 1 FROM study.maintainer_previews p JOIN study.validation_receipts r ON r.preview_release_id=p.release_id
  WHERE p.release_id=NEW.preview_release_id AND r.id=NEW.validation_receipt_id AND r.content_revision_id=NEW.revision_id
   AND NEW.revision_id=ANY(p.approved_revision_ids) AND r.validation_mode='maintainer_preview' AND r.semantic_status='not_run'
   AND r.dependency_hash=study.hash_json(study.content_manifest(NEW.revision_id))) THEN
  RAISE EXCEPTION 'PREVIEW_REQUIRES_SCOPED_STRUCTURAL_RECEIPT';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER maintainer_preview_publication_guard BEFORE INSERT ON study.editorial_publication_modes
 FOR EACH ROW EXECUTE FUNCTION study._maintainer_preview_publication_guard();

CREATE FUNCTION study.seal_maintainer_preview(p_release uuid) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE p study.maintainer_previews%ROWTYPE;h text;n integer;
BEGIN
 PERFORM 1 FROM study.catalog_clock WHERE singleton FOR UPDATE;
 SELECT * INTO STRICT p FROM study.maintainer_previews WHERE release_id=p_release FOR UPDATE;
 h:=study.university_release_hash(p_release); -- Pure immutable-content hash; no review assertion.
 IF p.release_hash IS NOT NULL THEN
  IF p.release_hash<>h THEN RAISE EXCEPTION 'PREVIEW_SEAL_CHANGED';END IF;
  RETURN h; -- Replaying an import never re-enables a disabled preview.
 END IF;
 IF NOT EXISTS(SELECT 1 FROM study.curriculum_releases r JOIN study.subjects s ON s.id=r.subject_id
  JOIN study.subject_heads sh ON sh.subject_id=s.id AND sh.release_id=r.id
  WHERE r.id=p_release AND s.id=p.subject_id AND r.status='published'
   AND s.context->>'publication_status'='maintainer_preview'
   AND s.context->>'source_snapshot_sha256'=p.snapshot_sha256
   AND s.context->>'preview_notice'=p.disclosure AND s.context->>'validation_status'='pending'
   AND s.context->>'display_title' LIKE '%Prévia%') THEN RAISE EXCEPTION 'PREVIEW_DISCLOSURE_REQUIRED';END IF;
 SELECT count(*) INTO n FROM study.resolve_adoptions(p_release);
 IF n<>4096 OR (SELECT count(DISTINCT v) FROM unnest(p.approved_revision_ids) v)<>4096 OR EXISTS(
  SELECT 1 FROM study.resolve_adoptions(p_release) a LEFT JOIN study.editorial_publication_modes m ON m.revision_id=a.revision_id
  WHERE NOT(a.revision_id=ANY(p.approved_revision_ids)) OR m.mode IS DISTINCT FROM 'maintainer_preview' OR m.preview_release_id IS DISTINCT FROM p_release)
 THEN RAISE EXCEPTION 'PREVIEW_ADOPTION_SET_MISMATCH';END IF;
 UPDATE study.maintainer_previews SET release_hash=h,sealed_at=now(),enabled=true WHERE release_id=p_release;
 PERFORM study._advance_clock('maintainer_preview.publish',p_release);
 RETURN h;
END $$;

-- Existing published revisions, dependencies and curriculum trees are immutable.
-- Freeze the additional mutable adoption/subject surfaces so learner reads need
-- no O(4096) review-hash recomputation on every request.
CREATE FUNCTION study._freeze_maintainer_preview() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
DECLARE rel uuid;sid uuid;e record;old_visible boolean;new_visible boolean;
BEGIN
 IF TG_TABLE_NAME='adoption_versions' THEN
  FOR e IN SELECT x.revision_no FROM study.release_adoption_epochs x JOIN study.maintainer_previews p ON p.release_id=x.release_id
   WHERE x.epoch_id=CASE WHEN TG_OP='DELETE' THEN OLD.epoch_id ELSE NEW.epoch_id END AND p.sealed_at IS NOT NULL LOOP
   old_visible:=false;new_visible:=false;
   IF TG_OP<>'INSERT' THEN old_visible:=OLD.from_release_no<=e.revision_no AND (OLD.to_release_no IS NULL OR e.revision_no<OLD.to_release_no) AND OLD.valid_to_seq IS NULL;END IF;
   IF TG_OP<>'DELETE' THEN new_visible:=NEW.from_release_no<=e.revision_no AND (NEW.to_release_no IS NULL OR e.revision_no<NEW.to_release_no) AND NEW.valid_to_seq IS NULL;END IF;
   IF old_visible IS DISTINCT FROM new_visible THEN RAISE EXCEPTION 'PREVIEW_ADOPTIONS_SEALED';END IF;
  END LOOP;
  RETURN CASE WHEN TG_OP='DELETE' THEN OLD ELSE NEW END;
 END IF;
 IF TG_TABLE_NAME='subjects' THEN
  sid:=CASE WHEN TG_OP='DELETE' THEN OLD.id ELSE NEW.id END;
  IF EXISTS(SELECT 1 FROM study.maintainer_previews WHERE subject_id=sid AND sealed_at IS NOT NULL) THEN RAISE EXCEPTION 'PREVIEW_SUBJECT_SEALED';END IF;
 ELSIF TG_TABLE_NAME='adoptions' THEN
  rel:=CASE WHEN TG_OP='DELETE' THEN OLD.curriculum_release_id ELSE NEW.curriculum_release_id END;
  IF TG_OP='UPDATE' AND OLD.curriculum_release_id<>NEW.curriculum_release_id AND EXISTS(
   SELECT 1 FROM study.maintainer_previews WHERE release_id=OLD.curriculum_release_id AND sealed_at IS NOT NULL)
   THEN RAISE EXCEPTION 'PREVIEW_ADOPTION_OWNER_IMMUTABLE';END IF;
 ELSE
  rel:=CASE WHEN TG_OP='DELETE' THEN OLD.release_id ELSE NEW.release_id END;
  IF TG_OP='UPDATE' AND OLD.release_id<>NEW.release_id AND EXISTS(
   SELECT 1 FROM study.maintainer_previews WHERE release_id=OLD.release_id AND sealed_at IS NOT NULL)
   THEN RAISE EXCEPTION 'PREVIEW_PLACEMENT_OWNER_IMMUTABLE';END IF;
 END IF;
 IF rel IS NOT NULL AND EXISTS(SELECT 1 FROM study.maintainer_previews WHERE release_id=rel AND sealed_at IS NOT NULL) THEN RAISE EXCEPTION 'PREVIEW_ADOPTIONS_SEALED';END IF;
 RETURN CASE WHEN TG_OP='DELETE' THEN OLD ELSE NEW END;
END $$;
CREATE TRIGGER maintainer_preview_subject_freeze BEFORE UPDATE OR DELETE ON study.subjects FOR EACH ROW EXECUTE FUNCTION study._freeze_maintainer_preview();
CREATE TRIGGER maintainer_preview_adoption_freeze BEFORE INSERT OR UPDATE OR DELETE ON study.adoptions FOR EACH ROW EXECUTE FUNCTION study._freeze_maintainer_preview();
CREATE TRIGGER maintainer_preview_placement_freeze BEFORE INSERT OR UPDATE OR DELETE ON study.adoption_placements FOR EACH ROW EXECUTE FUNCTION study._freeze_maintainer_preview();
CREATE TRIGGER maintainer_preview_shared_adoption_freeze BEFORE INSERT OR UPDATE OR DELETE ON study.adoption_versions FOR EACH ROW EXECUTE FUNCTION study._freeze_maintainer_preview();

CREATE FUNCTION study._maintainer_preview_record_guard() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF TG_OP='DELETE' OR (to_jsonb(NEW)-ARRAY['enabled','disabled_reason','release_hash','sealed_at']) IS DISTINCT FROM
  (to_jsonb(OLD)-ARRAY['enabled','disabled_reason','release_hash','sealed_at'])
  OR(OLD.sealed_at IS NOT NULL AND (NEW.release_hash IS DISTINCT FROM OLD.release_hash OR NEW.sealed_at IS DISTINCT FROM OLD.sealed_at))
 THEN RAISE EXCEPTION 'PREVIEW_APPROVAL_IMMUTABLE';END IF;
 IF OLD.sealed_at IS NOT NULL AND NEW.enabled AND NOT OLD.enabled THEN RAISE EXCEPTION 'PREVIEW_REENABLE_REQUIRES_NEW_AUTHORIZATION';END IF;
 IF OLD.enabled AND NOT NEW.enabled AND length(coalesce(NEW.disabled_reason,''))<8 THEN RAISE EXCEPTION 'PREVIEW_DISABLE_REASON_REQUIRED';END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER maintainer_preview_record_guard BEFORE UPDATE OR DELETE ON study.maintainer_previews FOR EACH ROW EXECUTE FUNCTION study._maintainer_preview_record_guard();

CREATE FUNCTION study.maintainer_preview_is_enabled(p_release uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT EXISTS(SELECT 1 FROM study.maintainer_previews p JOIN study.subject_heads h ON h.subject_id=p.subject_id AND h.release_id=p.release_id
  WHERE p.release_id=p_release AND p.enabled AND p.sealed_at IS NOT NULL AND p.release_hash IS NOT NULL)
$$;
-- The learner gets only this narrow public-catalog projection. No new EXECUTE
-- grant is needed, so the existing production verifier remains compatible
-- during migration rollout and image rollback.
CREATE VIEW study.maintainer_preview_access WITH(security_barrier=true) AS
 SELECT p.release_id,p.subject_id,p.disclosure,p.validation_status
 FROM study.maintainer_previews p JOIN study.subject_heads h ON h.subject_id=p.subject_id AND h.release_id=p.release_id
 WHERE p.enabled AND p.sealed_at IS NOT NULL AND p.release_hash IS NOT NULL;
REVOKE ALL ON study.maintainer_preview_access FROM PUBLIC,anon,authenticated,service_role,study_learner;
GRANT SELECT ON study.maintainer_preview_access TO study_learner;
CREATE FUNCTION study.disable_maintainer_preview(p_release uuid,p_reason text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF length(trim(p_reason))<8 THEN RAISE EXCEPTION 'PREVIEW_DISABLE_REASON_REQUIRED';END IF;
 PERFORM 1 FROM study.catalog_clock WHERE singleton FOR UPDATE;
 UPDATE study.maintainer_previews SET enabled=false,disabled_reason=p_reason WHERE release_id=p_release AND enabled;
 IF FOUND THEN PERFORM study._advance_clock('maintainer_preview.disable',p_release);END IF;
END $$;
REVOKE EXECUTE ON FUNCTION study.record_maintainer_preview_validation(uuid,uuid),study._maintainer_preview_publication_guard(),
 study.seal_maintainer_preview(uuid),study._freeze_maintainer_preview(),study._maintainer_preview_record_guard(),study.maintainer_preview_is_enabled(uuid),study.disable_maintainer_preview(uuid,text)
 FROM PUBLIC,anon,authenticated,service_role,study_learner;
COMMIT;
