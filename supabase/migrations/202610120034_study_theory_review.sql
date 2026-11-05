-- Replay real, separately generated Claude API theory reviews. No new learner
-- capability or relaxation of local/agent/transcription validation modes.
BEGIN;
CREATE TABLE study.theory_reviews(
 revision_id uuid PRIMARY KEY REFERENCES study.content_revisions(id),
 batch_id uuid NOT NULL REFERENCES study.editorial_batches(id),
 topic_revision_id uuid NOT NULL REFERENCES study.topic_revisions(id),
 payload_sha256 text NOT NULL CHECK(payload_sha256 ~ '^[a-f0-9]{64}$'),
 packet_sha256 text NOT NULL CHECK(packet_sha256 ~ '^[a-f0-9]{64}$'),
 native_response_sha256 text NOT NULL CHECK(native_response_sha256 ~ '^[a-f0-9]{64}$'),
 native_request_sha256 text NOT NULL CHECK(native_request_sha256 ~ '^[a-f0-9]{64}$'),
 model text NOT NULL CHECK(model='claude-sonnet-5-5'),
 review jsonb NOT NULL CHECK(jsonb_typeof(review)='object'),
 provenance jsonb NOT NULL CHECK(jsonb_typeof(provenance)='object'),
 created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE study.theory_reviews ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON study.theory_reviews FROM PUBLIC,anon,authenticated,service_role,study_learner;
CREATE TRIGGER theory_review_sealed BEFORE UPDATE OR DELETE ON study.theory_reviews
 FOR EACH ROW EXECUTE FUNCTION study._deny_mutation();
ALTER TABLE study.validation_receipts DROP CONSTRAINT validation_receipts_mode_shape;
ALTER TABLE study.validation_receipts ADD CONSTRAINT validation_receipts_mode_shape CHECK(structural_status='passed' AND(
 (validation_mode='local_structural' AND semantic_status='not_run' AND verdict_id IS NULL AND validator IS NULL AND preview_release_id IS NULL)
 OR(validation_mode='agent_semantic' AND semantic_status='passed' AND validator='claude-code-subagent' AND verdict_id IS NOT NULL AND preview_release_id IS NULL)
 OR(validation_mode='university_review' AND semantic_status='not_run' AND validator='independent-university-review' AND verdict_id IS NULL AND preview_release_id IS NULL)
 OR(validation_mode='maintainer_preview' AND semantic_status='not_run' AND validator='maintainer-waiver' AND verdict_id IS NULL AND preview_release_id IS NOT NULL)
 OR(validation_mode='transcription_review' AND semantic_status='passed' AND validator='sealed-transcription-review-replay' AND verdict_id IS NULL AND preview_release_id IS NULL)
 OR(validation_mode='theory_review' AND semantic_status='passed' AND validator='claude-api-theory-review-replay' AND verdict_id IS NULL AND preview_release_id IS NULL)));

CREATE FUNCTION study.record_theory_validation(p_revision uuid) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r study.content_revisions%ROWTYPE;t study.theory_reviews%ROWTYPE;v uuid;structural jsonb;dep text;
BEGIN
 SELECT * INTO STRICT r FROM study.content_revisions WHERE id=p_revision FOR UPDATE;
 SELECT * INTO STRICT t FROM study.theory_reviews WHERE revision_id=r.id;
 IF r.kind<>'theory' OR r.status<>'draft' OR t.payload_sha256<>study.hash_json(r.payload)
 OR t.review->>'decision' IS DISTINCT FROM 'pass'
 OR t.review->>'topic_revision_id' IS DISTINCT FROM t.topic_revision_id::text
 OR t.review->'issues' IS DISTINCT FROM '[]'::jsonb
 OR jsonb_typeof(t.review->'checks') IS DISTINCT FROM 'array'
 OR jsonb_array_length(t.review->'checks')<>7
 OR EXISTS(SELECT 1 FROM jsonb_array_elements(t.review->'checks') c WHERE c->>'passed' IS DISTINCT FROM 'true' OR nullif(c->>'evidence','') IS NULL)
 OR (SELECT count(DISTINCT c->>'criterion') FROM jsonb_array_elements(t.review->'checks') c
     WHERE c->>'criterion'=ANY(ARRAY['accuracy','scope','examples','units_and_assumptions','source_grounding','portuguese_and_clarity','normative_dates']))<>7
 OR jsonb_typeof(t.review->'independent_example_answers') IS DISTINCT FROM 'array'
 OR jsonb_array_length(t.review->'independent_example_answers') NOT BETWEEN 2 AND 4
 OR jsonb_typeof(t.provenance->'requirement_ids') IS DISTINCT FROM 'array'
 OR jsonb_typeof(t.review->'covered_requirement_ids') IS DISTINCT FROM 'array'
 OR (SELECT jsonb_agg(x ORDER BY x) FROM jsonb_array_elements(t.review->'covered_requirement_ids') x)
    IS DISTINCT FROM (SELECT jsonb_agg(x ORDER BY x) FROM jsonb_array_elements(t.provenance->'requirement_ids') x)
 OR t.provenance#>>'{final_review,response_sha256}' IS DISTINCT FROM t.native_response_sha256
 OR t.provenance#>>'{final_review,request_sha256}' IS DISTINCT FROM t.native_request_sha256
 OR t.provenance#>>'{final_review,model}' IS DISTINCT FROM t.model
 OR t.provenance#>>'{final_review,state}' IS DISTINCT FROM 'valid_candidate'
 OR nullif(t.provenance#>>'{final_review,response_id}','') IS NULL
 OR coalesce((t.provenance#>>'{final_review,exact_nanousd}')::bigint,0)<=0
 OR r.generation_metadata->>'topic_packet_sha256' IS DISTINCT FROM t.packet_sha256
 OR (SELECT count(*) FROM study.content_alignments WHERE content_revision_id=r.id)<>1
 OR NOT EXISTS(SELECT 1 FROM study.content_alignments WHERE content_revision_id=r.id AND topic_revision_id=t.topic_revision_id AND role='teaches')
 THEN RAISE EXCEPTION 'THEORY_REVIEW_BINDING_INVALID';END IF;
 structural:=study.validate_content(r.id);dep:=study.hash_json(study.content_manifest(r.id));
 INSERT INTO study.validation_receipts(content_revision_id,dependency_hash,validation_mode,structural_status,semantic_status,policy_version,results,validator)
 VALUES(r.id,dep,'theory_review','passed','passed','portuguese-theory-review-v1',
 jsonb_build_object('structural',structural,'review',t.review,'packet_sha256',t.packet_sha256,'native_response_sha256',t.native_response_sha256,'native_request_sha256',t.native_request_sha256,'model',t.model),
 'claude-api-theory-review-replay') RETURNING id INTO v;
 RETURN v;
END $$;

CREATE FUNCTION study._theory_publication_guard() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM study.theory_reviews WHERE revision_id=NEW.revision_id)
 OR EXISTS(SELECT 1 FROM study.editorial_receipts WHERE id=NEW.receipt_id AND provider='anthropic-theory-review-replay') THEN
  IF NEW.mode<>'semantic' OR NOT EXISTS(
   SELECT 1 FROM study.theory_reviews t JOIN study.validation_receipts v ON v.content_revision_id=t.revision_id
   JOIN study.editorial_receipts e ON e.id=NEW.receipt_id
   WHERE t.revision_id=NEW.revision_id AND t.batch_id=NEW.batch_id AND e.batch_id=t.batch_id
   AND e.provider='anthropic-theory-review-replay' AND e.model=t.model AND e.decision='pass'
   AND v.validation_mode='theory_review' AND v.dependency_hash=study.hash_json(study.content_manifest(t.revision_id)))
  THEN RAISE EXCEPTION 'THEORY_PUBLICATION_REQUIRES_BOUND_REVIEW';END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER theory_publication_guard BEFORE INSERT ON study.editorial_publication_modes
 FOR EACH ROW EXECUTE FUNCTION study._theory_publication_guard();
REVOKE ALL ON FUNCTION study.record_theory_validation(uuid),study._theory_publication_guard()
 FROM PUBLIC,anon,authenticated,service_role,study_learner;
COMMIT;
