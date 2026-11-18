BEGIN;
CREATE TABLE study.university_review_artifacts(sha256 text PRIMARY KEY CHECK(sha256 ~ '^[a-f0-9]{64}$'),path text NOT NULL,body text NOT NULL,
 CHECK(sha256=encode(pg_catalog.sha256(convert_to(body,'UTF8')),'hex')));
CREATE TABLE study.university_review_items(revision_id uuid PRIMARY KEY REFERENCES study.content_revisions(id),review_hash text NOT NULL,
 report_sha256 text NOT NULL REFERENCES study.university_review_artifacts(sha256),bank_sha256 text REFERENCES study.university_review_artifacts(sha256),
 prior_review_sha256 text REFERENCES study.university_review_artifacts(sha256),blind_sha256 text REFERENCES study.university_review_artifacts(sha256),
 kind text NOT NULL CHECK(kind IN('question','theory')),validation_receipt_id uuid REFERENCES study.validation_receipts(id));
CREATE TABLE study.university_publications(release_id uuid PRIMARY KEY REFERENCES study.curriculum_releases(id),subject_id uuid NOT NULL REFERENCES study.subjects(id),
 release_hash text NOT NULL,bundle_sha256 text NOT NULL CHECK(bundle_sha256 ~ '^[a-f0-9]{64}$'),provenance jsonb NOT NULL,created_at timestamptz NOT NULL DEFAULT now());
DO $$ DECLARE t text;BEGIN FOREACH t IN ARRAY ARRAY['university_review_artifacts','university_review_items','university_publications'] LOOP
 EXECUTE format('ALTER TABLE study.%I ENABLE ROW LEVEL SECURITY',t);
 EXECUTE format('REVOKE ALL ON study.%I FROM PUBLIC,anon,authenticated,service_role,study_learner',t);
END LOOP;END $$;
CREATE TRIGGER university_items_immutable BEFORE UPDATE OR DELETE ON study.university_review_items FOR EACH ROW EXECUTE FUNCTION study._deny_mutation();
CREATE TRIGGER university_artifacts_immutable BEFORE UPDATE OR DELETE ON study.university_review_artifacts FOR EACH ROW EXECUTE FUNCTION study._deny_mutation();
CREATE TRIGGER university_publications_immutable BEFORE UPDATE OR DELETE ON study.university_publications FOR EACH ROW EXECUTE FUNCTION study._deny_mutation();
ALTER TABLE study.validation_receipts DROP CONSTRAINT validation_receipts_mode_shape;
ALTER TABLE study.validation_receipts ADD CONSTRAINT validation_receipts_mode_shape CHECK(structural_status='passed' AND(
 (validation_mode='local_structural' AND semantic_status='not_run' AND verdict_id IS NULL AND validator IS NULL)
 OR(validation_mode='agent_semantic' AND semantic_status='passed' AND validator='claude-code-subagent' AND verdict_id IS NOT NULL)
 OR(validation_mode='university_review' AND semantic_status='not_run' AND validator='independent-university-review' AND verdict_id IS NULL)));
ALTER TABLE study.editorial_publication_modes ADD COLUMN university_release_id uuid REFERENCES study.curriculum_releases(id);
ALTER TABLE study.editorial_publication_modes DROP CONSTRAINT editorial_publication_modes_mode_check;
ALTER TABLE study.editorial_publication_modes ADD CONSTRAINT editorial_publication_modes_mode_check CHECK(mode IN('local_test','local_review','semantic','agent_semantic','university_review'));
ALTER TABLE study.editorial_publication_modes DROP CONSTRAINT editorial_publication_modes_shape;
ALTER TABLE study.editorial_publication_modes ADD CONSTRAINT editorial_publication_modes_shape CHECK(
 (mode IN('local_test','local_review','semantic') AND batch_id IS NOT NULL AND receipt_id IS NOT NULL AND import_id IS NULL AND validation_receipt_id IS NULL AND university_release_id IS NULL)
 OR(mode='agent_semantic' AND import_id IS NOT NULL AND validation_receipt_id IS NOT NULL AND batch_id IS NULL AND receipt_id IS NULL AND university_release_id IS NULL)
 OR(mode='university_review' AND university_release_id IS NOT NULL AND validation_receipt_id IS NOT NULL AND batch_id IS NULL AND receipt_id IS NULL AND import_id IS NULL));
CREATE FUNCTION study.university_mapping_manifest(p_release uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT jsonb_build_object('release_id',r.id,'subject_id',r.subject_id,'title',r.title,
 'nodes',coalesce((SELECT jsonb_agg(jsonb_build_object('id',n.id,'parent_id',n.parent_id,'title',n.title,'position',n.position,'topic_revision_id',n.topic_revision_id) ORDER BY n.id) FROM study.curriculum_nodes n WHERE n.release_id=r.id),'[]'::jsonb),
 'prerequisites',coalesce((SELECT jsonb_agg(jsonb_build_object('node_id',p.node_id,'required_node_id',p.required_node_id,'rationale',p.rationale) ORDER BY p.node_id,p.required_node_id) FROM study.curriculum_prerequisites p WHERE p.release_id=r.id),'[]'::jsonb))
 FROM study.curriculum_releases r WHERE r.id=p_release
$$;
CREATE FUNCTION study.university_release_hash(p_release uuid) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT study.hash_json(jsonb_build_object('subject',jsonb_build_object('id',s.id,'slug',s.slug,'title',s.title,'kind',s.kind,'context',s.context),
 'release',jsonb_build_object('id',r.id,'title',r.title,'subject_id',r.subject_id),
 'nodes',coalesce((SELECT jsonb_agg(jsonb_build_object('id',n.id,'parent_id',n.parent_id,'title',n.title,'position',n.position,'topic_revision_id',n.topic_revision_id) ORDER BY n.id) FROM study.curriculum_nodes n WHERE n.release_id=r.id),'[]'::jsonb),
 'prerequisites',coalesce((SELECT jsonb_agg(jsonb_build_object('node_id',p.node_id,'required_node_id',p.required_node_id,'rationale',p.rationale) ORDER BY p.node_id,p.required_node_id) FROM study.curriculum_prerequisites p WHERE p.release_id=r.id),'[]'::jsonb),
 'adoptions',coalesce((SELECT jsonb_agg(jsonb_build_object('item_id',a.item_id,'revision_id',a.revision_id,'placements',a.placements,'review_hash',study.content_review_hash(a.revision_id)) ORDER BY a.item_id) FROM study.resolve_adoptions(r.id) a),'[]'::jsonb)))
 FROM study.curriculum_releases r JOIN study.subjects s ON s.id=r.subject_id WHERE r.id=p_release
$$;
CREATE FUNCTION study.university_release_is_reviewed(p_release uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT EXISTS(SELECT 1 FROM study.university_publications u WHERE u.release_id=p_release AND u.release_hash=study.university_release_hash(p_release))
$$;
CREATE FUNCTION study.record_university_validation(p_revision uuid,p_report text,p_bank text,p_prior text,p_blind text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE c study.content_revisions%ROWTYPE;r jsonb;i jsonb;b jsonb;q jsonb;old jsonb;blind jsonb;answer text;receipt uuid;dep text;packet jsonb;
BEGIN
 IF session_user<>'postgres' THEN RAISE EXCEPTION 'UNIVERSITY_REVIEW_MAINTAINER_REQUIRED'; END IF;
 SELECT * INTO STRICT c FROM study.content_revisions WHERE id=p_revision FOR UPDATE;
 SELECT body::jsonb INTO STRICT r FROM study.university_review_artifacts WHERE sha256=p_report;
 SELECT value INTO STRICT i FROM jsonb_array_elements(r->'items') WHERE value->>'revision_id'=p_revision::text;
 SELECT body::jsonb INTO STRICT packet FROM study.university_review_artifacts WHERE sha256=r->>'packet_sha256';
 IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(packet->'content') entry WHERE entry->>'revision_id'=p_revision::text
 AND entry->>'review_hash'=study.content_review_hash(p_revision) AND study.hash_json(entry->'review_doc')=study.content_review_hash(p_revision)) THEN RAISE EXCEPTION 'UNIVERSITY_REVIEW_PACKET_MISMATCH';END IF;

 IF r->>'profile' IS DISTINCT FROM 'universidade-matematica-v1' OR r->>'stage' IS DISTINCT FROM 'production-mapping-final-reread'
 OR i->>'decision' IS DISTINCT FROM 'pass' OR i->'issues' IS DISTINCT FROM '[]'::jsonb
 OR i->>'mapping_ok' IS DISTINCT FROM 'true' OR i->>'explanation_ok' IS DISTINCT FROM 'true'
 OR i->>'review_hash' IS DISTINCT FROM study.content_review_hash(p_revision) THEN RAISE EXCEPTION 'UNIVERSITY_REVIEW_STALE_OR_FAILED';END IF;
 SELECT body::jsonb INTO STRICT b FROM study.university_review_artifacts WHERE sha256=p_bank;
 IF c.kind='question' THEN
  SELECT value INTO STRICT q FROM jsonb_array_elements(b->'questions') WHERE value->>'revision_id'=c.id::text;
  SELECT body::jsonb INTO STRICT old FROM study.university_review_artifacts WHERE sha256=p_prior;
  SELECT body::jsonb INTO STRICT blind FROM study.university_review_artifacts WHERE sha256=p_blind;
  IF NOT EXISTS(SELECT 1 FROM jsonb_each_text(old->'sha256') e WHERE e.key LIKE '%/topic-%.questions.json' AND e.value=p_bank)
  OR old->'unresolved' IS DISTINCT FROM '[]'::jsonb OR jsonb_array_length(old->'questions')<>30 OR jsonb_array_length(blind->'questions')<>30 THEN RAISE EXCEPTION 'UNIVERSITY_PRIOR_REVIEW_NOT_BOUND';END IF;
  SELECT value INTO STRICT old FROM jsonb_array_elements(old->'questions') WHERE value->>'key'=q->>'key';
  SELECT value INTO STRICT blind FROM jsonb_array_elements(blind->'questions') WHERE value->>'key'=q->>'key';
  answer:=CASE WHEN jsonb_typeof(blind->'derived_answer')='object' THEN blind->'derived_answer'->>'option' ELSE blind->>'derived_answer' END;
  IF q->'payload' IS DISTINCT FROM c.payload OR answer IS DISTINCT FROM c.payload->>'correct_option_id'
  OR old->>'explanation_ok' IS DISTINCT FROM 'true' OR old->>'distractors_ok' IS DISTINCT FROM 'true' OR old->'issues' IS DISTINCT FROM '[]'::jsonb
  OR i->>'distractors_ok' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'UNIVERSITY_QUESTION_EVIDENCE_MISMATCH';END IF;
 ELSE
  IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(b->'topics') t WHERE t->'theory'->>'revision_id'=c.id::text AND t->'theory'->'payload'=c.payload) THEN RAISE EXCEPTION 'UNIVERSITY_THEORY_EVIDENCE_MISMATCH';END IF;
 END IF;
 PERFORM study.validate_content(c.id);dep:=study.hash_json(study.content_manifest(c.id));
 INSERT INTO study.validation_receipts(content_revision_id,dependency_hash,validation_mode,structural_status,semantic_status,policy_version,results,validator)
 VALUES(c.id,dep,'university_review','passed','not_run','universidade-matematica-v1',jsonb_build_object('review_hash',study.content_review_hash(c.id),'report_sha256',p_report,'bank_sha256',p_bank,'note','Independent university subagent review; no paid semantic API or CGU campaign claimed'),'independent-university-review') RETURNING id INTO receipt;
 INSERT INTO study.university_review_items VALUES(c.id,study.content_review_hash(c.id),p_report,p_bank,p_prior,p_blind,c.kind,receipt);
 RETURN receipt;
END $$;
CREATE FUNCTION study._university_publication_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NEW.mode='university_review' AND NOT EXISTS(SELECT 1 FROM study.university_review_items i JOIN study.validation_receipts v ON v.id=i.validation_receipt_id
 WHERE i.revision_id=NEW.revision_id AND v.id=NEW.validation_receipt_id AND v.validation_mode='university_review'
 AND i.review_hash=study.content_review_hash(NEW.revision_id) AND v.dependency_hash=study.hash_json(study.content_manifest(NEW.revision_id))) THEN RAISE EXCEPTION 'UNIVERSITY_PUBLICATION_REQUIRES_BOUND_REVIEW';END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER university_publication_guard BEFORE INSERT ON study.editorial_publication_modes FOR EACH ROW EXECUTE FUNCTION study._university_publication_guard();
CREATE FUNCTION study.seal_university_release(p_release uuid,p_bundle_sha text,p_provenance jsonb) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE rel study.curriculum_releases%ROWTYPE;cnt record;h text;item record;report jsonb;packet jsonb;entry jsonb;BEGIN
 IF session_user<>'postgres' THEN RAISE EXCEPTION 'UNIVERSITY_REVIEW_MAINTAINER_REQUIRED';END IF;
 PERFORM 1 FROM study.catalog_clock WHERE singleton FOR UPDATE;
 SELECT * INTO STRICT rel FROM study.curriculum_releases WHERE id=p_release;
 IF rel.subject_id<>'44815c19-4568-5fee-93fb-29c85b9129d7'::uuid OR rel.status<>'published' THEN RAISE EXCEPTION 'CALCULO1_UNIT1_RELEASE_REQUIRED';END IF;
 IF (SELECT count(DISTINCT topic_revision_id) FROM study.curriculum_nodes WHERE release_id=p_release)<>6 THEN RAISE EXCEPTION 'UNIVERSITY_TOPIC_COUNT';END IF;
 IF EXISTS(SELECT 1 FROM study.resolve_adoptions(p_release) a LEFT JOIN study.editorial_publication_modes m ON m.revision_id=a.revision_id LEFT JOIN study.university_review_items i ON i.revision_id=a.revision_id
 WHERE m.mode IS DISTINCT FROM 'university_review' OR m.university_release_id IS DISTINCT FROM p_release OR i.review_hash IS DISTINCT FROM study.content_review_hash(a.revision_id)) THEN RAISE EXCEPTION 'UNIVERSITY_UNREVIEWED_ADOPTION';END IF;
 SELECT count(*) FILTER(WHERE c.kind='question') q,count(*) FILTER(WHERE c.kind='theory') t INTO cnt FROM study.resolve_adoptions(p_release) a JOIN study.content_revisions c ON c.id=a.revision_id;
 IF cnt.q<>180 OR cnt.t<>6 THEN RAISE EXCEPTION 'UNIVERSITY_UNIT_COVERAGE';END IF;
 IF EXISTS(SELECT 1 FROM study.curriculum_nodes n CROSS JOIN LATERAL(SELECT count(DISTINCT c.id) FILTER(WHERE c.kind='question') q,count(DISTINCT c.id) FILTER(WHERE c.kind='theory') t FROM study.resolve_adoptions(p_release) a JOIN study.content_revisions c ON c.id=a.revision_id JOIN study.content_alignments x ON x.content_revision_id=c.id WHERE x.topic_revision_id=n.topic_revision_id AND x.role=CASE WHEN c.kind='question' THEN 'assesses' ELSE 'teaches' END) cov WHERE n.release_id=p_release AND n.topic_revision_id IS NOT NULL AND(cov.q<>30 OR cov.t<>1)) THEN RAISE EXCEPTION 'UNIVERSITY_TOPIC_COVERAGE';END IF;
 FOR item IN SELECT a.*,i.report_sha256 FROM study.resolve_adoptions(p_release) a JOIN study.university_review_items i ON i.revision_id=a.revision_id LOOP
  SELECT body::jsonb INTO STRICT report FROM study.university_review_artifacts WHERE sha256=item.report_sha256;
  SELECT body::jsonb INTO STRICT packet FROM study.university_review_artifacts WHERE sha256=report->>'packet_sha256';
  SELECT value INTO STRICT entry FROM jsonb_array_elements(packet->'content') WHERE value->>'revision_id'=item.revision_id::text;
  IF packet->'mapping' IS DISTINCT FROM study.university_mapping_manifest(p_release)
   OR (SELECT jsonb_agg(p ORDER BY p->>'node_id',p->>'purpose') FROM jsonb_array_elements(entry->'placements') p)
    IS DISTINCT FROM (SELECT jsonb_agg(p ORDER BY p->>'node_id',p->>'purpose') FROM jsonb_array_elements(item.placements) p) THEN RAISE EXCEPTION 'UNIVERSITY_REVIEW_MAPPING_CHANGED';END IF;
 END LOOP;
 h:=study.university_release_hash(p_release);
 INSERT INTO study.university_publications VALUES(p_release,rel.subject_id,h,p_bundle_sha,p_provenance,now());RETURN h;
END $$;
REVOKE EXECUTE ON FUNCTION study.university_mapping_manifest(uuid),study.university_release_hash(uuid),study.university_release_is_reviewed(uuid),study.record_university_validation(uuid,text,text,text,text),study._university_publication_guard(),study.seal_university_release(uuid,text,jsonb) FROM PUBLIC,anon,authenticated,service_role,study_learner;
GRANT EXECUTE ON FUNCTION study.university_release_is_reviewed(uuid) TO study_learner;
COMMIT;
