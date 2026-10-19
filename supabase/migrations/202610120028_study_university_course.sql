-- Additive full-course gate. The original unit-1 seal and CGU gates remain unchanged.
BEGIN;
CREATE TABLE study.university_course_publications(
 release_id uuid PRIMARY KEY REFERENCES study.curriculum_releases(id),
 base_release_id uuid NOT NULL REFERENCES study.university_publications(release_id),
 base_subject_context jsonb NOT NULL,base_release_hash text NOT NULL,
 release_hash text NOT NULL,bundle_sha256 text NOT NULL CHECK(bundle_sha256 ~ '^[a-f0-9]{64}$'),
 provenance jsonb NOT NULL,created_at timestamptz NOT NULL DEFAULT now());
ALTER TABLE study.university_course_publications ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON study.university_course_publications FROM PUBLIC,anon,authenticated,service_role,study_learner;
CREATE TRIGGER university_course_publications_immutable BEFORE UPDATE OR DELETE ON study.university_course_publications FOR EACH ROW EXECUTE FUNCTION study._deny_mutation();

-- Subject context is shared across releases. Reconstruct the unchanged unit-1 proof
-- with its sealed context after the course adds optional-preparation metadata.
CREATE FUNCTION study.university_release_hash_with_context(p_release uuid,p_context jsonb) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT study.hash_json(jsonb_build_object('subject',jsonb_build_object('id',s.id,'slug',s.slug,'title',s.title,'kind',s.kind,'context',p_context),
 'release',jsonb_build_object('id',r.id,'title',r.title,'subject_id',r.subject_id),
 'nodes',coalesce((SELECT jsonb_agg(jsonb_build_object('id',n.id,'parent_id',n.parent_id,'title',n.title,'position',n.position,'topic_revision_id',n.topic_revision_id) ORDER BY n.id) FROM study.curriculum_nodes n WHERE n.release_id=r.id),'[]'::jsonb),
 'prerequisites',coalesce((SELECT jsonb_agg(jsonb_build_object('node_id',p.node_id,'required_node_id',p.required_node_id,'rationale',p.rationale) ORDER BY p.node_id,p.required_node_id) FROM study.curriculum_prerequisites p WHERE p.release_id=r.id),'[]'::jsonb),
 'adoptions',coalesce((SELECT jsonb_agg(jsonb_build_object('item_id',a.item_id,'revision_id',a.revision_id,'placements',a.placements,'review_hash',study.content_review_hash(a.revision_id)) ORDER BY a.item_id) FROM study.resolve_adoptions(r.id) a),'[]'::jsonb)))
 FROM study.curriculum_releases r JOIN study.subjects s ON s.id=r.subject_id WHERE r.id=p_release
$$;
CREATE FUNCTION study.university_course_base_is_intact(p_release uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT EXISTS(SELECT 1 FROM study.university_course_publications c JOIN study.university_publications b ON b.release_id=c.base_release_id
 WHERE c.release_id=p_release AND c.base_release_hash=b.release_hash
 AND b.release_hash=study.university_release_hash_with_context(b.release_id,c.base_subject_context)
 AND NOT EXISTS(SELECT 1 FROM study.resolve_adoptions(b.release_id) old LEFT JOIN study.resolve_adoptions(c.release_id) fresh ON fresh.item_id=old.item_id
 WHERE fresh.revision_id IS DISTINCT FROM old.revision_id OR fresh.placements IS DISTINCT FROM old.placements))
$$;
CREATE OR REPLACE FUNCTION study.university_release_is_reviewed(p_release uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT EXISTS(SELECT 1 FROM study.university_publications u WHERE u.release_id=p_release AND u.release_hash=study.university_release_hash(p_release))
 OR EXISTS(SELECT 1 FROM study.university_course_publications c WHERE c.release_id=p_release AND c.release_hash=study.university_release_hash(p_release) AND study.university_course_base_is_intact(c.release_id))
 OR EXISTS(SELECT 1 FROM study.university_course_publications c WHERE c.base_release_id=p_release AND c.release_hash=study.university_release_hash(c.release_id) AND study.university_course_base_is_intact(c.release_id))
$$;

CREATE FUNCTION study.record_university_course_validation(p_revision uuid,p_report text,p_bank text,p_raw text,p_final text,p_blind text,p_projection text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE c study.content_revisions%ROWTYPE;r jsonb;i jsonb;packet jsonb;bank jsonb;raw jsonb;final jsonb;blind jsonb;projection jsonb;q jsonb;f jsonb;b jsonb;pr jsonb;receipt uuid;
BEGIN
 IF session_user<>'postgres' THEN RAISE EXCEPTION 'UNIVERSITY_REVIEW_MAINTAINER_REQUIRED'; END IF;
 SELECT * INTO STRICT c FROM study.content_revisions WHERE id=p_revision FOR UPDATE;
 IF c.status<>'draft' OR NOT EXISTS(SELECT 1 FROM study.editorial_item_owners WHERE item_id=c.item_id AND subject_id='44815c19-4568-5fee-93fb-29c85b9129d7') THEN RAISE EXCEPTION 'COURSE_NEW_CALCULO_CONTENT_REQUIRED';END IF;
 SELECT body::jsonb INTO STRICT r FROM study.university_review_artifacts WHERE sha256=p_report;
 SELECT value INTO STRICT i FROM jsonb_array_elements(r->'items') WHERE value->>'revision_id'=p_revision::text;
 SELECT body::jsonb INTO STRICT packet FROM study.university_review_artifacts WHERE sha256=r->>'packet_sha256';
 IF r->>'profile' IS DISTINCT FROM 'universidade-matematica-v1' OR r->>'stage' IS DISTINCT FROM 'production-mapping-final-reread' OR r->'unresolved' IS DISTINCT FROM '[]'::jsonb
 OR jsonb_array_length(r->'items') IS DISTINCT FROM 31 OR (SELECT count(DISTINCT x->>'revision_id') FROM jsonb_array_elements(r->'items') x)<>31
 OR packet->'mapping'->>'subject_id' IS DISTINCT FROM '44815c19-4568-5fee-93fb-29c85b9129d7'
 OR i->>'decision' IS DISTINCT FROM 'pass' OR i->'issues' IS DISTINCT FROM '[]'::jsonb OR i->>'mapping_ok' IS DISTINCT FROM 'true' OR i->>'explanation_ok' IS DISTINCT FROM 'true'
 OR i->>'review_hash' IS DISTINCT FROM study.content_review_hash(c.id)
 OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(packet->'content') x WHERE x->>'revision_id'=c.id::text AND x->>'review_hash'=study.content_review_hash(c.id) AND study.hash_json(x->'review_doc')=study.content_review_hash(c.id)) THEN RAISE EXCEPTION 'COURSE_PRODUCTION_REVIEW_MISMATCH';END IF;
 SELECT body::jsonb INTO STRICT bank FROM study.university_review_artifacts WHERE sha256=p_bank;
 SELECT body::jsonb INTO STRICT raw FROM study.university_review_artifacts WHERE sha256=p_raw;
 SELECT body::jsonb INTO STRICT final FROM study.university_review_artifacts WHERE sha256=p_final;
 SELECT body::jsonb INTO STRICT blind FROM study.university_review_artifacts WHERE sha256=p_blind;
 SELECT body::jsonb INTO STRICT projection FROM study.university_review_artifacts WHERE sha256=p_projection;
 IF final->>'bank_sha256' IS DISTINCT FROM p_raw OR final->>'blind_sha256' IS DISTINCT FROM p_blind OR blind->>'input_sha256' IS DISTINCT FROM p_projection
 OR final->>'topic_key' IS DISTINCT FROM bank->>'topic_key' OR raw->>'topic_key' IS DISTINCT FROM bank->>'topic_key' OR blind->>'topic_key' IS DISTINCT FROM bank->>'topic_key' OR projection->>'topic_key' IS DISTINCT FROM bank->>'topic_key'
 OR final->'unresolved' IS DISTINCT FROM '[]'::jsonb OR blind->'unresolved' IS DISTINCT FROM '[]'::jsonb OR final->>'theory_ok' IS DISTINCT FROM 'true'
 OR jsonb_array_length(bank->'questions') IS DISTINCT FROM 30 OR jsonb_array_length(raw->'questions') IS DISTINCT FROM 30 OR jsonb_array_length(final->'questions') IS DISTINCT FROM 30 OR jsonb_array_length(blind->'questions') IS DISTINCT FROM 30 OR jsonb_array_length(projection->'questions') IS DISTINCT FROM 30
 THEN RAISE EXCEPTION 'COURSE_PRIOR_REVIEW_NOT_BOUND';END IF;
 IF c.kind='question' THEN
  SELECT value INTO STRICT q FROM jsonb_array_elements(bank->'questions') WHERE value->>'revision_id'=c.id::text;
  SELECT value INTO STRICT f FROM jsonb_array_elements(final->'questions') WHERE value->>'key'=q->>'key';
  SELECT value INTO STRICT b FROM jsonb_array_elements(blind->'questions') WHERE value->>'key'=q->>'key';
  SELECT value INTO STRICT pr FROM jsonb_array_elements(projection->'questions') WHERE value->>'key'=q->>'key';
  IF q->'payload' IS DISTINCT FROM c.payload OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(raw->'questions') x WHERE x->>'key'=q->>'key' AND x->'payload'=c.payload)
  OR pr IS DISTINCT FROM jsonb_build_object('key',q->>'key','stem',c.payload->'stem','options',c.payload->'options')
  OR b->>'derived_answer' IS DISTINCT FROM c.payload->>'correct_option_id' OR b->>'unique' IS DISTINCT FROM 'true'
  OR f->>'explanation_ok' IS DISTINCT FROM 'true' OR f->>'distractors_ok' IS DISTINCT FROM 'true' OR f->'issues' IS DISTINCT FROM '[]'::jsonb OR i->>'distractors_ok' IS DISTINCT FROM 'true'
  THEN RAISE EXCEPTION 'COURSE_QUESTION_EVIDENCE_MISMATCH';END IF;
 ELSE
  IF raw->'theory' IS DISTINCT FROM c.payload THEN RAISE EXCEPTION 'COURSE_THEORY_EVIDENCE_MISMATCH';END IF;
 END IF;
 PERFORM study.validate_content(c.id);
 INSERT INTO study.validation_receipts(content_revision_id,dependency_hash,validation_mode,structural_status,semantic_status,policy_version,results,validator)
 VALUES(c.id,study.hash_json(study.content_manifest(c.id)),'university_review','passed','not_run','universidade-matematica-v1',jsonb_build_object('review_hash',study.content_review_hash(c.id),'report_sha256',p_report,'bank_sha256',p_bank,'raw_sha256',p_raw,'projection_sha256',p_projection,'note','Independent university course review; no CGU campaign claimed'),'independent-university-review') RETURNING id INTO receipt;
 INSERT INTO study.university_review_items VALUES(c.id,study.content_review_hash(c.id),p_report,p_bank,p_final,p_blind,c.kind,receipt);
 RETURN receipt;
END $$;

CREATE FUNCTION study.seal_university_course_release(p_release uuid,p_base uuid,p_base_context jsonb,p_bundle text,p_provenance jsonb) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE rel study.curriculum_releases%ROWTYPE;item record;report jsonb;packet jsonb;entry jsonb;ctx jsonb;cnt record;h text;basehash text;
BEGIN
 IF session_user<>'postgres' THEN RAISE EXCEPTION 'UNIVERSITY_REVIEW_MAINTAINER_REQUIRED';END IF;
 PERFORM 1 FROM study.catalog_clock WHERE singleton FOR UPDATE;
 SELECT * INTO STRICT rel FROM study.curriculum_releases WHERE id=p_release;
 SELECT context INTO STRICT ctx FROM study.subjects WHERE id=rel.subject_id;
 IF rel.subject_id<>'44815c19-4568-5fee-93fb-29c85b9129d7' OR p_base<>'9870b071-bec0-5841-bfab-74d73d23988b' OR rel.status<>'published'
 OR NOT EXISTS(SELECT 1 FROM study.subject_heads WHERE subject_id=rel.subject_id AND release_id=p_base)
 OR rel.revision_no<>(SELECT revision_no+1 FROM study.curriculum_releases WHERE id=p_base) THEN RAISE EXCEPTION 'COURSE_EXPECTED_HEAD_REQUIRED';END IF;
 SELECT release_hash INTO STRICT basehash FROM study.university_publications WHERE release_id=p_base AND subject_id=rel.subject_id;
 IF basehash IS DISTINCT FROM study.university_release_hash_with_context(p_base,p_base_context) THEN RAISE EXCEPTION 'COURSE_ORIGINAL_SEAL_CHANGED';END IF;
 IF (ctx-'published_scope'-'optional_preparation') IS DISTINCT FROM (p_base_context-'published_scope'-'optional_preparation') OR ctx->>'published_scope' IS DISTINCT FROM 'full-course'
 OR jsonb_typeof(ctx->'optional_preparation') IS DISTINCT FROM 'object' OR jsonb_array_length(ctx->'optional_preparation'->'topic_revision_ids') IS DISTINCT FROM 4
 OR NOT EXISTS(SELECT 1 FROM study.curriculum_nodes WHERE release_id=p_release AND id=(ctx->'optional_preparation'->>'unit_node_id')::uuid AND topic_revision_id IS NULL AND position=0 AND parent_id='b5716fe5-66cc-5afb-9355-b7eef6e119cb')
 OR (SELECT count(*) FROM study.curriculum_nodes WHERE release_id=p_release AND parent_id=(ctx->'optional_preparation'->>'unit_node_id')::uuid)<>4
 OR (SELECT count(*) FROM study.curriculum_nodes WHERE release_id=p_release AND parent_id=(ctx->'optional_preparation'->>'unit_node_id')::uuid AND topic_revision_id::text IN(SELECT jsonb_array_elements_text(ctx->'optional_preparation'->'topic_revision_ids')))<>4
 THEN RAISE EXCEPTION 'COURSE_CONTEXT_OR_PREPARATION_MISMATCH';END IF;
 IF (SELECT count(DISTINCT topic_revision_id) FROM study.curriculum_nodes WHERE release_id=p_release)<>34 THEN RAISE EXCEPTION 'COURSE_TOPIC_COUNT';END IF;
 IF EXISTS(SELECT 1 FROM study.curriculum_nodes old LEFT JOIN study.curriculum_nodes fresh ON fresh.release_id=p_release AND fresh.id=old.id WHERE old.release_id=p_base
 AND (fresh.id IS NULL OR fresh.parent_id IS DISTINCT FROM old.parent_id OR fresh.title IS DISTINCT FROM old.title OR fresh.topic_revision_id IS DISTINCT FROM old.topic_revision_id OR(old.topic_revision_id IS NOT NULL AND fresh.position IS DISTINCT FROM old.position))) THEN RAISE EXCEPTION 'COURSE_ORIGINAL_NODES_CHANGED';END IF;
 IF EXISTS(SELECT 1 FROM study.resolve_adoptions(p_base) old LEFT JOIN study.resolve_adoptions(p_release) fresh ON fresh.item_id=old.item_id WHERE fresh.revision_id IS DISTINCT FROM old.revision_id OR fresh.placements IS DISTINCT FROM old.placements) THEN RAISE EXCEPTION 'COURSE_ORIGINAL_ADOPTIONS_CHANGED';END IF;
 IF EXISTS((SELECT node_id,required_node_id,rationale FROM study.curriculum_prerequisites WHERE release_id=p_base) EXCEPT (SELECT node_id,required_node_id,rationale FROM study.curriculum_prerequisites WHERE release_id=p_release)) THEN RAISE EXCEPTION 'COURSE_ORIGINAL_PREREQUISITES_CHANGED';END IF;
 SELECT count(*) FILTER(WHERE c.kind='question') q,count(*) FILTER(WHERE c.kind='theory') t INTO cnt FROM study.resolve_adoptions(p_release) a JOIN study.content_revisions c ON c.id=a.revision_id;
 IF cnt.q<>1020 OR cnt.t<>34 THEN RAISE EXCEPTION 'COURSE_COVERAGE';END IF;
 IF EXISTS(SELECT 1 FROM study.curriculum_nodes n CROSS JOIN LATERAL(SELECT count(DISTINCT c.id) FILTER(WHERE c.kind='question') q,count(DISTINCT c.id) FILTER(WHERE c.kind='theory') t FROM study.resolve_adoptions(p_release) a JOIN study.content_revisions c ON c.id=a.revision_id JOIN study.content_alignments x ON x.content_revision_id=c.id WHERE x.topic_revision_id=n.topic_revision_id AND x.role=CASE WHEN c.kind='question' THEN 'assesses' ELSE 'teaches' END) cov WHERE n.release_id=p_release AND n.topic_revision_id IS NOT NULL AND(cov.q<>30 OR cov.t<>1)) THEN RAISE EXCEPTION 'COURSE_TOPIC_COVERAGE';END IF;
 FOR item IN SELECT a.*,i.report_sha256,i.review_hash,m.mode,m.university_release_id,m.validation_receipt_id FROM study.resolve_adoptions(p_release) a LEFT JOIN study.resolve_adoptions(p_base) old ON old.item_id=a.item_id LEFT JOIN study.university_review_items i ON i.revision_id=a.revision_id LEFT JOIN study.editorial_publication_modes m ON m.revision_id=a.revision_id WHERE old.item_id IS NULL LOOP
  IF item.mode IS DISTINCT FROM 'university_review' OR item.university_release_id IS DISTINCT FROM p_release OR item.review_hash IS DISTINCT FROM study.content_review_hash(item.revision_id)
  OR NOT EXISTS(SELECT 1 FROM study.validation_receipts v WHERE v.id=item.validation_receipt_id AND v.content_revision_id=item.revision_id AND v.validation_mode='university_review' AND v.dependency_hash=study.hash_json(study.content_manifest(item.revision_id))) THEN RAISE EXCEPTION 'COURSE_UNREVIEWED_ADOPTION';END IF;
  SELECT body::jsonb INTO STRICT report FROM study.university_review_artifacts WHERE sha256=item.report_sha256;
  SELECT body::jsonb INTO STRICT packet FROM study.university_review_artifacts WHERE sha256=report->>'packet_sha256';
  SELECT value INTO STRICT entry FROM jsonb_array_elements(packet->'content') WHERE value->>'revision_id'=item.revision_id::text;
  IF packet->'mapping' IS DISTINCT FROM study.university_mapping_manifest(p_release) OR packet->'subject_context' IS DISTINCT FROM ctx
  OR (SELECT jsonb_agg(p ORDER BY p->>'node_id',p->>'purpose') FROM jsonb_array_elements(entry->'placements') p) IS DISTINCT FROM item.placements THEN RAISE EXCEPTION 'COURSE_REVIEW_MAPPING_CHANGED';END IF;
 END LOOP;
 PERFORM study.finalize_adoption_release(p_release);
 h:=study.university_release_hash(p_release);
 INSERT INTO study.university_course_publications VALUES(p_release,p_base,p_base_context,basehash,h,p_bundle,p_provenance,now());RETURN h;
END $$;
REVOKE EXECUTE ON FUNCTION study.university_release_hash_with_context(uuid,jsonb),study.university_course_base_is_intact(uuid),study.record_university_course_validation(uuid,text,text,text,text,text,text),study.seal_university_course_release(uuid,uuid,jsonb,text,jsonb) FROM PUBLIC,anon,authenticated,service_role,study_learner;
COMMIT;
