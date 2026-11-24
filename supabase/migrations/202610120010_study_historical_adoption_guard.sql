-- Close the unseeded legacy-release compatibility path without rewriting old migrations.
BEGIN;
CREATE OR REPLACE FUNCTION study.adopt_content(p_release_id uuid,p_revision_id uuid,p_placements jsonb,p_rationale text,p_expected_revision_id uuid DEFAULT NULL) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r study.content_revisions%ROWTYPE; rel study.curriculum_releases%ROWTYPE; e study.release_adoption_epochs%ROWTYPE;
 a record; x jsonb; node_topic uuid; canon jsonb; n bigint; result uuid;
BEGIN
 PERFORM 1 FROM study.catalog_clock WHERE singleton FOR UPDATE;
 SELECT * INTO e FROM study.release_adoption_epochs WHERE release_id=p_release_id;
 IF NOT FOUND THEN
  SELECT * INTO STRICT rel FROM study.curriculum_releases WHERE id=p_release_id;
  IF EXISTS(SELECT 1 FROM study.curriculum_releases newer WHERE newer.subject_id=rel.subject_id
    AND newer.revision_no>rel.revision_no AND newer.status='published') THEN RAISE EXCEPTION 'HISTORICAL_ADOPTION_IMMUTABLE'; END IF;
  RETURN study.adopt_content_legacy(p_release_id,p_revision_id,p_placements,p_rationale,p_expected_revision_id);
 END IF;
 IF e.revision_no<>(SELECT latest_release_no FROM study.adoption_epochs WHERE id=e.epoch_id) THEN RAISE EXCEPTION 'HISTORICAL_ADOPTION_IMMUTABLE'; END IF;
 SELECT * INTO STRICT rel FROM study.curriculum_releases WHERE id=p_release_id;
 SELECT * INTO STRICT r FROM study.content_revisions WHERE id=p_revision_id;
 IF rel.status<>'published' OR r.status<>'published' THEN RAISE EXCEPTION 'ADOPTION_DEPENDENCY_UNPUBLISHED'; END IF;
 IF NOT EXISTS(SELECT 1 FROM study.content_alignments al JOIN study.curriculum_nodes cn ON cn.topic_revision_id=al.topic_revision_id
  WHERE al.content_revision_id=r.id AND cn.release_id=rel.id AND al.role=CASE WHEN r.kind='question' THEN 'assesses' ELSE 'teaches' END)
  THEN RAISE EXCEPTION 'ADOPTION_CONTENT_OUTSIDE_CURRICULUM' USING ERRCODE='23514'; END IF;
 IF jsonb_typeof(p_placements) IS DISTINCT FROM 'array' OR jsonb_array_length(p_placements)=0 THEN RAISE EXCEPTION 'ADOPTION_PLACEMENTS_REQUIRED'; END IF;
 FOR x IN SELECT value FROM jsonb_array_elements(p_placements) LOOP
  SELECT topic_revision_id INTO node_topic FROM study.curriculum_nodes WHERE release_id=rel.id AND id=(x->>'node_id')::uuid;
  IF NOT FOUND THEN RAISE EXCEPTION 'ADOPTION_NODE_NOT_IN_RELEASE'; END IF;
  IF node_topic IS NOT NULL AND NOT EXISTS(SELECT 1 FROM study.content_alignments WHERE content_revision_id=r.id AND topic_revision_id=node_topic
    AND role=CASE WHEN r.kind='question' THEN 'assesses' ELSE 'teaches' END) THEN RAISE EXCEPTION 'ADOPTION_TOPIC_REVISION_MISMATCH'; END IF;
  IF x->>'purpose' IS NULL OR x->>'purpose' NOT IN ('theory','guided','general','review','diagnostic') OR
   (r.kind='theory' AND x->>'purpose'<>'theory') OR (r.kind='question' AND x->>'purpose'='theory') THEN RAISE EXCEPTION 'ADOPTION_PURPOSE_KIND_MISMATCH'; END IF;
 END LOOP;
 SELECT jsonb_agg(v ORDER BY v->>'node_id',v->>'purpose') INTO canon FROM (
  SELECT DISTINCT jsonb_build_object('node_id',(value->>'node_id')::uuid,'purpose',value->>'purpose') v FROM jsonb_array_elements(p_placements)) canonical;
 SELECT * INTO a FROM study.resolve_adoptions(rel.id) WHERE item_id=r.item_id;
 IF a.revision_id IS DISTINCT FROM p_expected_revision_id THEN RAISE EXCEPTION 'ADOPTION_HEAD_CONFLICT' USING ERRCODE='40001'; END IF;
 IF a.id IS NOT NULL AND a.revision_id=r.id AND a.placements=canon THEN RETURN a.id; END IF;
 n:=study._advance_clock('content.adopt',r.id);
 IF a.id IS NOT NULL THEN
  IF (SELECT from_release_no FROM study.adoption_versions WHERE id=a.id)=e.revision_no THEN
   UPDATE study.adoption_versions SET valid_to_seq=n WHERE id=a.id;
  ELSE UPDATE study.adoption_versions SET to_release_no=e.revision_no WHERE id=a.id; END IF;
 END IF;
 INSERT INTO study.adoption_versions(epoch_id,subject_id,source_release_id,from_release_no,item_id,revision_id,rationale,placements,valid_from_seq)
  VALUES(e.epoch_id,e.subject_id,rel.id,e.revision_no,r.item_id,r.id,p_rationale,canon,n) RETURNING id INTO result;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION study.adopt_content_legacy(uuid,uuid,jsonb,text,uuid) FROM PUBLIC,anon,authenticated,service_role;
COMMIT;
