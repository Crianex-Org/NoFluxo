-- Correct-answer explanations only. Immutable history and learning evidence are preserved.
BEGIN;
CREATE TABLE study.correct_solution_revisions(
 revision_id uuid PRIMARY KEY REFERENCES study.content_revisions(id),
 previous_revision_id uuid NOT NULL REFERENCES study.content_revisions(id),
 base_release_id uuid NOT NULL REFERENCES study.curriculum_releases(id),
 report_sha256 text NOT NULL REFERENCES study.university_review_artifacts(sha256),
 bank_sha256 text NOT NULL REFERENCES study.university_review_artifacts(sha256),
 quality_sha256 text NOT NULL REFERENCES study.university_review_artifacts(sha256),
 original_payload_hash text NOT NULL CHECK(original_payload_hash ~ '^[a-f0-9]{64}$'),
 validation_receipt_id uuid NOT NULL REFERENCES study.validation_receipts(id));
CREATE TABLE study.correct_solution_publications(
 release_id uuid PRIMARY KEY REFERENCES study.curriculum_releases(id),
 base_release_id uuid NOT NULL REFERENCES study.curriculum_releases(id),
 base_release_hash text NOT NULL,release_hash text NOT NULL,
 bundle_sha256 text NOT NULL CHECK(bundle_sha256 ~ '^[a-f0-9]{64}$'),
 provenance jsonb NOT NULL,created_at timestamptz NOT NULL DEFAULT now());
ALTER TABLE study.correct_solution_revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE study.correct_solution_publications ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON study.correct_solution_revisions,study.correct_solution_publications FROM PUBLIC,anon,authenticated,service_role,study_learner;
CREATE TRIGGER correct_solution_revisions_immutable BEFORE UPDATE OR DELETE ON study.correct_solution_revisions FOR EACH ROW EXECUTE FUNCTION study._deny_mutation();
CREATE TRIGGER correct_solution_publications_immutable BEFORE UPDATE OR DELETE ON study.correct_solution_publications FOR EACH ROW EXECUTE FUNCTION study._deny_mutation();
-- Keep the existing course and unit gates exactly as implemented; extend their result.
ALTER FUNCTION study.university_release_is_reviewed(uuid) RENAME TO _university_release_is_reviewed_pre_steps;
REVOKE ALL ON FUNCTION study._university_release_is_reviewed_pre_steps(uuid) FROM PUBLIC,anon,authenticated,service_role,study_learner;
CREATE FUNCTION study.university_release_is_reviewed(p_release uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT study._university_release_is_reviewed_pre_steps(p_release) OR EXISTS(
 SELECT 1 FROM study.correct_solution_publications p
 WHERE p.release_id=p_release AND p.release_hash=study.university_release_hash(p.release_id)
 AND p.base_release_hash=study.university_release_hash(p.base_release_id)
 AND study._university_release_is_reviewed_pre_steps(p.base_release_id))
$$;
REVOKE ALL ON FUNCTION study.university_release_is_reviewed(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION study.university_release_is_reviewed(uuid) TO study_learner;
-- This returns the original FULL payload hash, never a broad hash excluding feedback.
-- Only sealed explanation-only revisions can reuse the original learning evidence.
CREATE FUNCTION study.learning_payload_hash(p_revision uuid) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT coalesce((SELECT e.original_payload_hash FROM study.correct_solution_revisions e
 JOIN study.correct_solution_publications p ON p.base_release_id=e.base_release_id
 JOIN study.editorial_publication_modes m ON m.revision_id=e.revision_id AND m.university_release_id=p.release_id
 WHERE e.revision_id=r.id),r.payload_hash)
 FROM study.content_revisions r WHERE r.id=p_revision AND r.status='published'
$$;
REVOKE ALL ON FUNCTION study.learning_payload_hash(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION study.learning_payload_hash(uuid) TO study_learner;

CREATE FUNCTION study.record_correct_solution_validation(p_revision uuid,p_previous uuid,p_base uuid,p_report text,p_bank text,p_quality text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE c study.content_revisions%ROWTYPE;o study.content_revisions%ROWTYPE;r jsonb;i jsonb;packet jsonb;entry jsonb;bank jsonb;q jsonb;quality jsonb;f jsonb;receipt uuid;
BEGIN
 IF session_user<>'postgres' THEN RAISE EXCEPTION 'SOLUTION_MAINTAINER_REQUIRED';END IF;
 SELECT * INTO STRICT c FROM study.content_revisions WHERE id=p_revision FOR UPDATE;
 SELECT * INTO STRICT o FROM study.content_revisions WHERE id=p_previous;
 IF c.status<>'draft' OR o.status<>'published' OR c.kind<>'question' OR c.item_id<>o.item_id OR c.family_id IS DISTINCT FROM o.family_id
 OR c.revision_no<>(SELECT max(revision_no) FROM study.content_revisions WHERE item_id=o.item_id AND id<>c.id)+1
 OR c.payload-'explanation' IS DISTINCT FROM o.payload-'explanation' OR jsonb_typeof(c.payload->'explanation') IS DISTINCT FROM 'string'
 OR c.payload->>'explanation'=o.payload->>'explanation'
 OR NOT EXISTS(SELECT 1 FROM study.resolve_adoptions(p_base) a WHERE a.item_id=o.item_id AND a.revision_id=o.id)
 OR NOT EXISTS(SELECT 1 FROM study.editorial_item_owners WHERE item_id=c.item_id AND subject_id='44815c19-4568-5fee-93fb-29c85b9129d7')
 THEN RAISE EXCEPTION 'CORRECT_SOLUTION_ONLY_REQUIRED';END IF;
 IF (SELECT coalesce(jsonb_agg(to_jsonb(x)-'content_revision_id' ORDER BY x.topic_revision_id,x.role),'[]'::jsonb) FROM study.content_alignments x WHERE x.content_revision_id=c.id)
 IS DISTINCT FROM (SELECT coalesce(jsonb_agg(to_jsonb(x)-'content_revision_id' ORDER BY x.topic_revision_id,x.role),'[]'::jsonb) FROM study.content_alignments x WHERE x.content_revision_id=o.id)
 OR (SELECT coalesce(jsonb_agg(to_jsonb(x)-'content_revision_id' ORDER BY x.source_revision_id),'[]'::jsonb) FROM study.content_sources x WHERE x.content_revision_id=c.id)
 IS DISTINCT FROM (SELECT coalesce(jsonb_agg(to_jsonb(x)-'content_revision_id' ORDER BY x.source_revision_id),'[]'::jsonb) FROM study.content_sources x WHERE x.content_revision_id=o.id)
 THEN RAISE EXCEPTION 'SOLUTION_DEPENDENCIES_CHANGED';END IF;
 SELECT body::jsonb INTO STRICT r FROM study.university_review_artifacts WHERE sha256=p_report;
 SELECT body::jsonb INTO STRICT packet FROM study.university_review_artifacts WHERE sha256=r->>'packet_sha256';
 SELECT value INTO STRICT i FROM jsonb_array_elements(r->'items') WHERE value->>'revision_id'=c.id::text;
 SELECT value INTO STRICT entry FROM jsonb_array_elements(packet->'content') WHERE value->>'revision_id'=c.id::text;
 IF r->>'profile' IS DISTINCT FROM 'universidade-matematica-v1' OR r->>'stage' IS DISTINCT FROM 'correct-explanation-production-mapping-review'
 OR r->'unresolved' IS DISTINCT FROM '[]'::jsonb OR jsonb_array_length(r->'items') IS DISTINCT FROM 30
 OR jsonb_array_length(packet->'content') IS DISTINCT FROM 30
 OR (SELECT count(DISTINCT x->>'revision_id') FROM jsonb_array_elements(packet->'content') x)<>30
 OR (SELECT count(DISTINCT x->>'revision_id') FROM jsonb_array_elements(r->'items') x)<>30
 OR i->>'decision' IS DISTINCT FROM 'pass' OR i->>'mapping_ok' IS DISTINCT FROM 'true' OR i->>'explanation_ok' IS DISTINCT FROM 'true' OR i->'issues' IS DISTINCT FROM '[]'::jsonb
 OR i->>'review_hash' IS DISTINCT FROM study.content_review_hash(c.id) OR entry->>'review_hash' IS DISTINCT FROM study.content_review_hash(c.id)
 OR study.hash_json(entry->'review_doc') IS DISTINCT FROM study.content_review_hash(c.id)
 OR entry->>'previous_revision_id' IS DISTINCT FROM o.id::text
 OR packet->>'base_release_id' IS DISTINCT FROM p_base::text
 OR packet->'mapping'->>'subject_id' IS DISTINCT FROM '44815c19-4568-5fee-93fb-29c85b9129d7'
 THEN RAISE EXCEPTION 'SOLUTION_MAPPING_REVIEW_MISMATCH';END IF;
 SELECT body::jsonb INTO STRICT bank FROM study.university_review_artifacts WHERE sha256=p_bank;
 SELECT body::jsonb INTO STRICT quality FROM study.university_review_artifacts WHERE sha256=p_quality;
 SELECT value INTO STRICT q FROM jsonb_array_elements(bank->'questions') WHERE value->>'revision_id'=c.id::text;
 SELECT value INTO STRICT f FROM jsonb_array_elements(quality->'questions') WHERE value->>'revision_id'=c.id::text;
 IF quality->>'schema' IS DISTINCT FROM 'calculo-correct-steps-quality-v1' OR quality->>'bank_sha256' IS DISTINCT FROM p_bank
 OR quality->'unresolved' IS DISTINCT FROM '[]'::jsonb OR jsonb_array_length(bank->'questions') IS DISTINCT FROM 30 OR jsonb_array_length(quality->'questions') IS DISTINCT FROM 30
 OR coalesce(length(trim(quality->>'reviewer')),0)=0 OR quality->>'reviewer' IS NOT DISTINCT FROM bank->>'author'
 OR (SELECT count(DISTINCT x->>'revision_id') FROM jsonb_array_elements(quality->'questions') x)<>30
 OR (SELECT count(DISTINCT x->>'key') FROM jsonb_array_elements(quality->'questions') x)<>30
 OR (SELECT count(DISTINCT x->>'revision_id') FROM jsonb_array_elements(bank->'questions') x)<>30
 OR (SELECT count(DISTINCT x->>'key') FROM jsonb_array_elements(bank->'questions') x)<>30
 OR q->'payload' IS DISTINCT FROM c.payload OR q->>'previous_revision_id' IS DISTINCT FROM o.id::text OR q->>'item_id' IS DISTINCT FROM c.item_id::text
 OR f->>'independent_answer' IS DISTINCT FROM c.payload->>'correct_option_id'
 OR f->'checks' IS DISTINCT FROM '{"mathematics":"pass","conditions":"pass","transitions":"pass","concept":"pass","pedagogy":"pass","tex":"pass"}'::jsonb
 OR f->>'full_manual_review' IS DISTINCT FROM 'true' OR f->>'key' IS DISTINCT FROM q->>'key' OR f->>'decision' IS DISTINCT FROM 'pass' OR f->>'explanation_ok' IS DISTINCT FROM 'true' OR f->'issues' IS DISTINCT FROM '[]'::jsonb
 OR f->>'explanation_sha256' IS DISTINCT FROM pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(c.payload->>'explanation','UTF8')),'hex')
 THEN RAISE EXCEPTION 'SOLUTION_QUALITY_REVIEW_MISMATCH';END IF;
 PERFORM study.validate_content(c.id);
 INSERT INTO study.validation_receipts(content_revision_id,dependency_hash,validation_mode,structural_status,semantic_status,policy_version,results,validator)
 VALUES(c.id,study.hash_json(study.content_manifest(c.id)),'university_review','passed','not_run','universidade-correct-steps-v1',jsonb_build_object('review_hash',study.content_review_hash(c.id),'report_sha256',p_report,'bank_sha256',p_bank,'quality_sha256',p_quality,'previous_revision_id',o.id,'note','Independent correct-solution-only review; wrong alternatives unchanged'),'independent-university-review') RETURNING id INTO receipt;
 INSERT INTO study.university_review_items VALUES(c.id,study.content_review_hash(c.id),p_report,p_bank,p_quality,NULL,'question',receipt);
 INSERT INTO study.correct_solution_revisions VALUES(c.id,o.id,p_base,p_report,p_bank,p_quality,o.payload_hash,receipt);
 RETURN receipt;
END $$;

CREATE FUNCTION study.seal_correct_solution_release(p_release uuid,p_base uuid,p_bundle text,p_provenance jsonb) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE rel study.curriculum_releases%ROWTYPE;item record;packet jsonb;report jsonb;entry jsonb;h text;
BEGIN
 IF session_user<>'postgres' THEN RAISE EXCEPTION 'SOLUTION_MAINTAINER_REQUIRED';END IF;
 PERFORM 1 FROM study.catalog_clock WHERE singleton FOR UPDATE;
 SELECT * INTO STRICT rel FROM study.curriculum_releases WHERE id=p_release;
 IF rel.subject_id<>'44815c19-4568-5fee-93fb-29c85b9129d7' OR rel.status<>'published'
 OR p_base<>'e2118501-0e6e-5f98-9954-4181e812170f' OR NOT study._university_release_is_reviewed_pre_steps(p_base)
 OR rel.revision_no<>(SELECT revision_no+1 FROM study.curriculum_releases WHERE id=p_base)
 OR NOT EXISTS(SELECT 1 FROM study.subject_heads WHERE subject_id=rel.subject_id AND release_id=p_base)
 THEN RAISE EXCEPTION 'SOLUTION_EXPECTED_HEAD_REQUIRED';END IF;
 IF (SELECT coalesce(jsonb_agg(to_jsonb(x)-'release_id' ORDER BY x.id),'[]'::jsonb) FROM study.curriculum_nodes x WHERE release_id=p_release)
 IS DISTINCT FROM (SELECT coalesce(jsonb_agg(to_jsonb(x)-'release_id' ORDER BY x.id),'[]'::jsonb) FROM study.curriculum_nodes x WHERE release_id=p_base)
 OR (SELECT coalesce(jsonb_agg(to_jsonb(x)-'release_id' ORDER BY x.node_id,x.required_node_id),'[]'::jsonb) FROM study.curriculum_prerequisites x WHERE release_id=p_release)
 IS DISTINCT FROM (SELECT coalesce(jsonb_agg(to_jsonb(x)-'release_id' ORDER BY x.node_id,x.required_node_id),'[]'::jsonb) FROM study.curriculum_prerequisites x WHERE release_id=p_base)
 THEN RAISE EXCEPTION 'SOLUTION_CURRICULUM_CHANGED';END IF;
 IF (SELECT count(*) FROM study.resolve_adoptions(p_release))<>1054
 OR (SELECT count(*) FROM study.resolve_adoptions(p_base))<>1054
 OR EXISTS(SELECT 1 FROM study.resolve_adoptions(p_release) a FULL JOIN study.resolve_adoptions(p_base) b USING(item_id)
 WHERE a.item_id IS NULL OR b.item_id IS NULL OR a.placements IS DISTINCT FROM b.placements)
 THEN RAISE EXCEPTION 'SOLUTION_ADOPTION_SET_CHANGED';END IF;
 FOR item IN SELECT a.item_id,a.revision_id,a.placements,b.revision_id old_revision_id,r.kind,e.previous_revision_id,e.base_release_id,e.report_sha256,e.validation_receipt_id,m.university_release_id,m.validation_receipt_id publication_receipt
 FROM study.resolve_adoptions(p_release) a JOIN study.resolve_adoptions(p_base) b USING(item_id)
 JOIN study.content_revisions r ON r.id=a.revision_id LEFT JOIN study.correct_solution_revisions e ON e.revision_id=a.revision_id
 LEFT JOIN study.editorial_publication_modes m ON m.revision_id=a.revision_id LOOP
  IF item.kind='theory' THEN
   IF item.revision_id<>item.old_revision_id THEN RAISE EXCEPTION 'SOLUTION_THEORY_CHANGED';END IF;
  ELSE
   IF item.base_release_id IS DISTINCT FROM p_base OR item.previous_revision_id IS DISTINCT FROM item.old_revision_id
   OR item.university_release_id IS DISTINCT FROM p_release OR item.publication_receipt IS DISTINCT FROM item.validation_receipt_id
   THEN RAISE EXCEPTION 'SOLUTION_UNREVIEWED_ADOPTION';END IF;
   SELECT body::jsonb INTO STRICT report FROM study.university_review_artifacts WHERE sha256=item.report_sha256;
   SELECT body::jsonb INTO STRICT packet FROM study.university_review_artifacts WHERE sha256=report->>'packet_sha256';
   SELECT value INTO STRICT entry FROM jsonb_array_elements(packet->'content') WHERE value->>'revision_id'=item.revision_id::text;
   IF packet->'mapping' IS DISTINCT FROM study.university_mapping_manifest(p_release)
   OR packet->'subject_context' IS DISTINCT FROM (SELECT context FROM study.subjects WHERE id=rel.subject_id)
   OR (SELECT jsonb_agg(p ORDER BY p->>'node_id',p->>'purpose') FROM jsonb_array_elements(entry->'placements') p) IS DISTINCT FROM item.placements
   THEN RAISE EXCEPTION 'SOLUTION_REVIEW_MAPPING_CHANGED';END IF;
  END IF;
 END LOOP;
 IF (SELECT count(*) FROM study.resolve_adoptions(p_release) a JOIN study.content_revisions r ON r.id=a.revision_id WHERE r.kind='question')<>1020
 THEN RAISE EXCEPTION 'SOLUTION_QUESTION_COUNT';END IF;
 PERFORM study.finalize_adoption_release(p_release);
 h:=study.university_release_hash(p_release);
 INSERT INTO study.correct_solution_publications VALUES(p_release,p_base,study.university_release_hash(p_base),h,p_bundle,p_provenance,now());RETURN h;
END $$;
REVOKE ALL ON FUNCTION study.record_correct_solution_validation(uuid,uuid,uuid,text,text,text),study.seal_correct_solution_release(uuid,uuid,text,jsonb) FROM PUBLIC,anon,authenticated,service_role,study_learner;
COMMIT;
