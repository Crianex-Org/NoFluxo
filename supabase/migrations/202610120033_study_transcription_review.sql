-- Replay already completed, independent transcription reviews. No provider calls.
-- `semantic` catalogue rows use an honest sealed-artifact-replay editorial receipt;
-- the validation receipt has its own mode, never a fabricated CGU/university run.
BEGIN;
CREATE TABLE study.transcription_reviews(
 revision_id uuid PRIMARY KEY REFERENCES study.content_revisions(id),
 draft_revision_id uuid NOT NULL UNIQUE REFERENCES study.content_revisions(id),
 batch_id uuid NOT NULL REFERENCES study.editorial_batches(id),
 draft_review_hash text NOT NULL CHECK(draft_review_hash ~ '^[a-f0-9]{64}$'),
 projection_sha256 text NOT NULL CHECK(projection_sha256 ~ '^[a-f0-9]{64}$'),
 evidence jsonb NOT NULL CHECK(jsonb_typeof(evidence)='object'),
 created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE study.transcription_reviews ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON study.transcription_reviews FROM PUBLIC,anon,authenticated,service_role,study_learner;
CREATE TRIGGER transcription_review_sealed BEFORE UPDATE OR DELETE ON study.transcription_reviews
 FOR EACH ROW EXECUTE FUNCTION study._deny_mutation();
ALTER TABLE study.validation_receipts DROP CONSTRAINT validation_receipts_mode_shape;
ALTER TABLE study.validation_receipts ADD CONSTRAINT validation_receipts_mode_shape CHECK(structural_status='passed' AND(
 (validation_mode='local_structural' AND semantic_status='not_run' AND verdict_id IS NULL AND validator IS NULL AND preview_release_id IS NULL)
 OR(validation_mode='agent_semantic' AND semantic_status='passed' AND validator='claude-code-subagent' AND verdict_id IS NOT NULL AND preview_release_id IS NULL)
 OR(validation_mode='university_review' AND semantic_status='not_run' AND validator='independent-university-review' AND verdict_id IS NULL AND preview_release_id IS NULL)
 OR(validation_mode='maintainer_preview' AND semantic_status='not_run' AND validator='maintainer-waiver' AND verdict_id IS NULL AND preview_release_id IS NOT NULL)
 OR(validation_mode='transcription_review' AND semantic_status='passed' AND validator='sealed-transcription-review-replay' AND verdict_id IS NULL AND preview_release_id IS NULL)));
CREATE FUNCTION study.record_transcription_validation(p_revision uuid) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE t study.transcription_reviews%ROWTYPE;r study.content_revisions%ROWTYPE;d study.content_revisions%ROWTYPE;v uuid;dep text;structural jsonb;
BEGIN
 SELECT * INTO STRICT t FROM study.transcription_reviews WHERE revision_id=p_revision;
 SELECT * INTO STRICT r FROM study.content_revisions WHERE id=p_revision FOR UPDATE;
 SELECT * INTO STRICT d FROM study.content_revisions WHERE id=t.draft_revision_id FOR SHARE;
 IF r.item_id<>d.item_id OR d.status<>'draft' OR d.payload->>'format'<>'transcription_draft_v1'
 OR d.generation_metadata#>>'{workflow,status}' IS DISTINCT FROM 'ready_for_editorial_review'
 OR d.generation_metadata#>'{workflow,holds}' IS DISTINCT FROM '[]'::jsonb
 OR d.generation_metadata#>'{enrichment,validation_holds}' IS DISTINCT FROM '[]'::jsonb
 OR d.generation_metadata#>>'{workflow,official_key,status}' IS DISTINCT FROM 'reconciled'
 OR d.generation_metadata->>'source_pdf_bytes_verified' IS DISTINCT FROM 'true'
 OR t.draft_review_hash<>study.content_review_hash(d.id)
 OR t.projection_sha256<>study.hash_json(r.payload)
 OR r.generation_metadata->>'transcription_draft_revision_id' IS DISTINCT FROM d.id::text
 OR r.generation_metadata->'provenance' IS DISTINCT FROM d.generation_metadata
 THEN RAISE EXCEPTION 'TRANSCRIPTION_REVIEW_BINDING_INVALID';END IF;
 IF r.payload->>'explanation' IS DISTINCT FROM d.generation_metadata#>>'{enrichment,explanation}'
 OR(r.payload->>'format'='CE' AND (r.payload->>'correct_boolean')::boolean IS DISTINCT FROM (d.generation_metadata#>>'{workflow,official_key,answer}'='C'))
 OR(r.payload->>'format'<>'CE' AND r.payload->>'correct_option_id' IS DISTINCT FROM d.generation_metadata#>>'{workflow,official_key,answer}')
 THEN RAISE EXCEPTION 'TRANSCRIPTION_KEY_OR_EXPLANATION_CHANGED';END IF;
 structural:=study.validate_content(r.id);dep:=study.hash_json(study.content_manifest(r.id));
 INSERT INTO study.validation_receipts(content_revision_id,dependency_hash,validation_mode,structural_status,semantic_status,policy_version,results,validator)
 VALUES(r.id,dep,'transcription_review','passed','passed','transcription-review-replay-v1',
 jsonb_build_object('structural',structural,'draft_revision_id',d.id,'draft_review_hash',t.draft_review_hash,'evidence',t.evidence,'fresh_provider_calls',0),
 'sealed-transcription-review-replay') RETURNING id INTO v;
 RETURN v;
END $$;
CREATE FUNCTION study._transcription_publication_guard() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF NEW.mode='semantic' AND EXISTS(SELECT 1 FROM study.editorial_receipts e WHERE e.id=NEW.receipt_id AND e.provider='sealed-transcription-review-replay')
 AND NOT EXISTS(SELECT 1 FROM study.transcription_reviews t JOIN study.validation_receipts v ON v.content_revision_id=t.revision_id
 JOIN study.editorial_receipts e ON e.id=NEW.receipt_id
 WHERE t.revision_id=NEW.revision_id AND t.batch_id=NEW.batch_id AND e.batch_id=t.batch_id AND e.decision='pass'
 AND v.validation_mode='transcription_review' AND v.dependency_hash=study.hash_json(study.content_manifest(t.revision_id)))
 THEN RAISE EXCEPTION 'TRANSCRIPTION_PUBLICATION_REQUIRES_BOUND_REVIEW';END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER transcription_publication_guard BEFORE INSERT ON study.editorial_publication_modes FOR EACH ROW EXECUTE FUNCTION study._transcription_publication_guard();
CREATE FUNCTION study._freeze_reviewed_transcription_draft() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM study.transcription_reviews WHERE draft_revision_id=OLD.id) THEN RAISE EXCEPTION 'REVIEWED_TRANSCRIPTION_DRAFT_IMMUTABLE';END IF;
 RETURN CASE WHEN TG_OP='DELETE' THEN OLD ELSE NEW END;
END $$;
CREATE TRIGGER reviewed_transcription_draft_sealed BEFORE UPDATE OR DELETE ON study.content_revisions FOR EACH ROW EXECUTE FUNCTION study._freeze_reviewed_transcription_draft();
REVOKE ALL ON FUNCTION study.record_transcription_validation(uuid),study._transcription_publication_guard(),study._freeze_reviewed_transcription_draft() FROM PUBLIC,anon,authenticated,service_role,study_learner;
COMMIT;
