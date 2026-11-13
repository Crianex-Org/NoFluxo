-- Close the NULL-topic grouping/root adoption loophole without rewriting seeded
-- content or historical bindings. Supersedes only the publication helper body.
BEGIN;
CREATE OR REPLACE FUNCTION study.adopt_content(p_release_id uuid,p_revision_id uuid,p_placements jsonb,
  p_rationale text,p_expected_revision_id uuid DEFAULT NULL) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE r study.content_revisions%ROWTYPE; rel study.curriculum_releases%ROWTYPE;
  old_revision uuid; b uuid; n bigint; x jsonb; node_topic uuid;
BEGIN
  PERFORM 1 FROM study.catalog_clock WHERE singleton FOR UPDATE;
  SELECT * INTO STRICT rel FROM study.curriculum_releases WHERE id=p_release_id;
  SELECT * INTO STRICT r FROM study.content_revisions WHERE id=p_revision_id;
  IF rel.status<>'published' OR r.status<>'published' THEN RAISE EXCEPTION 'ADOPTION_DEPENDENCY_UNPUBLISHED'; END IF;
  -- A grouping/root placement may contain general practice, but cannot bypass
  -- subject applicability. Required/supporting knowledge is not assessed content.
  IF NOT EXISTS(SELECT 1 FROM study.content_alignments a
      JOIN study.curriculum_nodes n ON n.topic_revision_id=a.topic_revision_id
      WHERE a.content_revision_id=r.id AND n.release_id=rel.id
        AND a.role=CASE WHEN r.kind='question' THEN 'assesses' ELSE 'teaches' END) THEN
    RAISE EXCEPTION 'ADOPTION_CONTENT_OUTSIDE_CURRICULUM' USING ERRCODE='23514';
  END IF;
  IF jsonb_typeof(p_placements) IS DISTINCT FROM 'array' OR jsonb_array_length(p_placements)=0 THEN RAISE EXCEPTION 'ADOPTION_PLACEMENTS_REQUIRED'; END IF;
  FOR x IN SELECT value FROM jsonb_array_elements(p_placements) LOOP
    SELECT topic_revision_id INTO node_topic FROM study.curriculum_nodes WHERE release_id=rel.id AND id=(x->>'node_id')::uuid;
    IF NOT FOUND THEN RAISE EXCEPTION 'ADOPTION_NODE_NOT_IN_RELEASE'; END IF;
    IF node_topic IS NOT NULL AND NOT EXISTS(SELECT 1 FROM study.content_alignments WHERE content_revision_id=r.id
      AND topic_revision_id=node_topic AND role=CASE WHEN r.kind='question' THEN 'assesses' ELSE 'teaches' END) THEN
      RAISE EXCEPTION 'ADOPTION_TOPIC_REVISION_MISMATCH';
    END IF;
    IF (r.kind='theory' AND x->>'purpose'<>'theory') OR (r.kind='question' AND x->>'purpose'='theory') THEN
      RAISE EXCEPTION 'ADOPTION_PURPOSE_KIND_MISMATCH';
    END IF;
  END LOOP;
  SELECT revision_id INTO old_revision FROM study.adoptions WHERE curriculum_release_id=rel.id AND item_id=r.item_id AND valid_to_seq IS NULL;
  IF old_revision IS DISTINCT FROM p_expected_revision_id THEN RAISE EXCEPTION 'ADOPTION_HEAD_CONFLICT' USING ERRCODE='40001'; END IF;
  n:=study._advance_clock('content.adopt',r.id);
  UPDATE study.adoptions SET valid_to_seq=n WHERE curriculum_release_id=rel.id AND item_id=r.item_id AND valid_to_seq IS NULL;
  INSERT INTO study.adoptions(subject_id,curriculum_release_id,item_id,revision_id,rationale,valid_from_seq)
    VALUES(rel.subject_id,rel.id,r.item_id,r.id,p_rationale,n) RETURNING id INTO b;
  INSERT INTO study.adoption_placements(adoption_id,release_id,node_id,purpose)
    SELECT b,rel.id,(value->>'node_id')::uuid,value->>'purpose' FROM jsonb_array_elements(p_placements);
  RETURN b;
END $$;
REVOKE ALL ON FUNCTION study.adopt_content(uuid,uuid,jsonb,text,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION study.adopt_content(uuid,uuid,jsonb,text,uuid) TO service_role;
COMMIT;
