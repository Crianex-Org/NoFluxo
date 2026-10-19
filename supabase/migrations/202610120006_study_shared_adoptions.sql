-- Shared immutable adoption payloads across a linear subject release history.
-- Legacy physical tables are retained unchanged; old releases keep exact temporal reads.
BEGIN;
CREATE TABLE study.adoption_epochs (
 id uuid PRIMARY KEY REFERENCES study.curriculum_releases(id),
 subject_id uuid NOT NULL REFERENCES study.subjects(id),
 latest_release_no integer NOT NULL,
 UNIQUE(id,subject_id)
);
CREATE TABLE study.release_adoption_epochs (
 release_id uuid PRIMARY KEY REFERENCES study.curriculum_releases(id),
 subject_id uuid NOT NULL,
 epoch_id uuid NOT NULL,
 revision_no integer NOT NULL,
 FOREIGN KEY(epoch_id,subject_id) REFERENCES study.adoption_epochs(id,subject_id),
 UNIQUE(epoch_id,revision_no)
);
CREATE TABLE study.adoption_versions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 epoch_id uuid NOT NULL,
 subject_id uuid NOT NULL,
 source_release_id uuid NOT NULL REFERENCES study.curriculum_releases(id),
 from_release_no integer NOT NULL,
 to_release_no integer,
 item_id uuid NOT NULL,
 revision_id uuid NOT NULL,
 rationale text NOT NULL,
 placements jsonb NOT NULL CHECK(jsonb_typeof(placements)='array' AND jsonb_array_length(placements)>0),
 valid_from_seq bigint NOT NULL REFERENCES study.catalog_publications(seq),
 valid_to_seq bigint REFERENCES study.catalog_publications(seq),
 FOREIGN KEY(epoch_id,subject_id) REFERENCES study.adoption_epochs(id,subject_id),
 FOREIGN KEY(item_id,revision_id) REFERENCES study.content_revisions(item_id,id),
 CHECK(to_release_no IS NULL OR to_release_no>from_release_no),
 CHECK(valid_to_seq IS NULL OR valid_to_seq>valid_from_seq)
);
CREATE INDEX adoption_versions_snapshot_idx ON study.adoption_versions(epoch_id,from_release_no,to_release_no,item_id);
CREATE INDEX adoption_versions_visibility_idx ON study.adoption_versions(subject_id,revision_id);
CREATE UNIQUE INDEX adoption_versions_open_idx ON study.adoption_versions(epoch_id,item_id) WHERE to_release_no IS NULL AND valid_to_seq IS NULL;

-- Guard mutations to routing/range bookkeeping. Immutable payloads never change.
CREATE FUNCTION study._shared_adoption_guard() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'SHARED_ADOPTION_IMMUTABLE'; END IF;
 IF TG_TABLE_NAME='adoption_versions' THEN
  IF (to_jsonb(OLD)-ARRAY['to_release_no','valid_to_seq']) IS DISTINCT FROM (to_jsonb(NEW)-ARRAY['to_release_no','valid_to_seq'])
   OR OLD.to_release_no IS NOT NULL OR OLD.valid_to_seq IS NOT NULL
   OR (NEW.to_release_no IS NULL AND NEW.valid_to_seq IS NULL)
   OR (NEW.to_release_no IS NOT NULL AND NEW.valid_to_seq IS NOT NULL)
   THEN RAISE EXCEPTION 'SHARED_ADOPTION_IMMUTABLE'; END IF;
 ELSIF TG_TABLE_NAME='adoption_epochs' THEN
  IF (to_jsonb(OLD)-'latest_release_no') IS DISTINCT FROM (to_jsonb(NEW)-'latest_release_no')
   OR NEW.latest_release_no<>OLD.latest_release_no+1 THEN RAISE EXCEPTION 'ADOPTION_EPOCH_IMMUTABLE'; END IF;
 ELSE RAISE EXCEPTION 'ADOPTION_EPOCH_IMMUTABLE';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER adoption_versions_guard BEFORE UPDATE OR DELETE ON study.adoption_versions FOR EACH ROW EXECUTE FUNCTION study._shared_adoption_guard();
CREATE TRIGGER adoption_epochs_guard BEFORE UPDATE OR DELETE ON study.adoption_epochs FOR EACH ROW EXECUTE FUNCTION study._shared_adoption_guard();
CREATE TRIGGER release_adoption_epochs_guard BEFORE UPDATE OR DELETE ON study.release_adoption_epochs FOR EACH ROW EXECUTE FUNCTION study._shared_adoption_guard();

CREATE FUNCTION study.resolve_adoptions(p_release_id uuid,p_seq bigint DEFAULT NULL)
RETURNS TABLE(id uuid,subject_id uuid,curriculum_release_id uuid,item_id uuid,revision_id uuid,rationale text,
 valid_from_seq bigint,valid_to_seq bigint,placements jsonb)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE e study.release_adoption_epochs%ROWTYPE; s bigint;
BEGIN
 s:=coalesce(p_seq,(SELECT committed_seq FROM study.catalog_clock WHERE singleton));
 PERFORM study._assert_snapshot(s);
 SELECT * INTO e FROM study.release_adoption_epochs WHERE release_id=p_release_id;
 IF FOUND THEN
  RETURN QUERY SELECT v.id,v.subject_id,p_release_id,v.item_id,v.revision_id,v.rationale,v.valid_from_seq,v.valid_to_seq,v.placements
   FROM study.adoption_versions v WHERE v.epoch_id=e.epoch_id AND v.from_release_no<=e.revision_no
    AND (v.to_release_no IS NULL OR e.revision_no<v.to_release_no)
    AND v.valid_from_seq<=s AND (v.valid_to_seq IS NULL OR s<v.valid_to_seq);
 ELSE
  RETURN QUERY SELECT a.id,a.subject_id,a.curriculum_release_id,a.item_id,a.revision_id,a.rationale,a.valid_from_seq,a.valid_to_seq,
    (SELECT jsonb_agg(jsonb_build_object('node_id',p.node_id,'purpose',p.purpose) ORDER BY p.node_id,p.purpose)
      FROM study.adoption_placements p WHERE p.adoption_id=a.id)
   FROM study.adoptions a WHERE a.curriculum_release_id=p_release_id AND a.valid_from_seq<=s
    AND (a.valid_to_seq IS NULL OR s<a.valid_to_seq);
 END IF;
END $$;
CREATE VIEW study.adoption_references AS
 SELECT subject_id,item_id,revision_id FROM study.adoptions
 UNION SELECT subject_id,item_id,revision_id FROM study.adoption_versions;

-- Seed only active heads, once. No rewriting/removing historic tables or original fixture rows.
CREATE OR REPLACE FUNCTION study.seed_adoption_epoch(p_release_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r study.curriculum_releases%ROWTYPE;
BEGIN
 PERFORM 1 FROM study.catalog_clock WHERE singleton FOR UPDATE;
 IF EXISTS(SELECT 1 FROM study.release_adoption_epochs WHERE release_id=p_release_id) THEN RETURN; END IF;
 SELECT * INTO STRICT r FROM study.curriculum_releases WHERE id=p_release_id;
 IF r.status<>'published' OR NOT EXISTS(SELECT 1 FROM study.subject_heads WHERE subject_id=r.subject_id AND release_id=r.id)
  THEN RAISE EXCEPTION 'ADOPTION_BASELINE_MUST_BE_HEAD'; END IF;
 INSERT INTO study.adoption_epochs VALUES(r.id,r.subject_id,r.revision_no);
 INSERT INTO study.release_adoption_epochs VALUES(r.id,r.subject_id,r.id,r.revision_no);
 INSERT INTO study.adoption_versions(id,epoch_id,subject_id,source_release_id,from_release_no,item_id,revision_id,rationale,placements,valid_from_seq,valid_to_seq)
 SELECT a.id,r.id,a.subject_id,r.id,r.revision_no,a.item_id,a.revision_id,a.rationale,
  (SELECT jsonb_agg(jsonb_build_object('node_id',p.node_id,'purpose',p.purpose) ORDER BY p.node_id,p.purpose) FROM study.adoption_placements p WHERE p.adoption_id=a.id),
  a.valid_from_seq,a.valid_to_seq FROM study.adoptions a WHERE a.curriculum_release_id=r.id;
END $$;
SELECT study.seed_adoption_epoch(release_id) FROM study.subject_heads;

CREATE FUNCTION study.initialize_adoption_release(p_release_id uuid,p_expected_release_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r study.curriculum_releases%ROWTYPE; old study.curriculum_releases%ROWTYPE; e study.release_adoption_epochs%ROWTYPE;
BEGIN
 PERFORM 1 FROM study.catalog_clock WHERE singleton FOR UPDATE;
 SELECT * INTO STRICT r FROM study.curriculum_releases WHERE id=p_release_id;
 SELECT * INTO STRICT old FROM study.curriculum_releases WHERE id=p_expected_release_id;
 IF r.subject_id<>old.subject_id OR r.revision_no<>old.revision_no+1 OR r.status<>'published'
  OR NOT EXISTS(SELECT 1 FROM study.subject_heads WHERE subject_id=r.subject_id AND release_id=old.id)
  THEN RAISE EXCEPTION 'SUBJECT_HEAD_CONFLICT' USING ERRCODE='40001'; END IF;
 PERFORM study.seed_adoption_epoch(old.id);
 SELECT * INTO STRICT e FROM study.release_adoption_epochs WHERE release_id=old.id;
 IF EXISTS(SELECT 1 FROM study.release_adoption_epochs WHERE release_id=r.id) THEN RAISE EXCEPTION 'ADOPTION_RELEASE_ALREADY_INITIALIZED'; END IF;
 UPDATE study.adoption_epochs SET latest_release_no=r.revision_no WHERE id=e.epoch_id AND latest_release_no=old.revision_no;
 IF NOT FOUND THEN RAISE EXCEPTION 'SUBJECT_HEAD_CONFLICT' USING ERRCODE='40001'; END IF;
 INSERT INTO study.release_adoption_epochs VALUES(r.id,r.subject_id,e.epoch_id,r.revision_no);
 -- Candidate placement validation is deferred until changes are applied by finalize_adoption_release.
END $$;
CREATE FUNCTION study.finalize_adoption_release(p_release_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 -- Validate the complete effective candidate without rewriting unchanged state.
 IF EXISTS(SELECT 1 FROM study.resolve_adoptions(p_release_id) a CROSS JOIN LATERAL jsonb_array_elements(a.placements) p
  LEFT JOIN study.curriculum_nodes n ON n.release_id=p_release_id AND n.id=(p->>'node_id')::uuid
  JOIN study.content_revisions r ON r.id=a.revision_id
  WHERE n.id IS NULL OR (n.topic_revision_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM study.content_alignments al
    WHERE al.content_revision_id=r.id AND al.topic_revision_id=n.topic_revision_id AND al.role=CASE WHEN r.kind='question' THEN 'assesses' ELSE 'teaches' END)))
  THEN RAISE EXCEPTION 'ADOPTION_TOPIC_REVISION_MISMATCH'; END IF;
 IF EXISTS(SELECT 1 FROM study.resolve_adoptions(p_release_id) a JOIN study.content_revisions r ON r.id=a.revision_id
  WHERE NOT EXISTS(SELECT 1 FROM study.content_alignments al JOIN study.curriculum_nodes n ON n.topic_revision_id=al.topic_revision_id
   WHERE al.content_revision_id=r.id AND n.release_id=p_release_id AND al.role=CASE WHEN r.kind='question' THEN 'assesses' ELSE 'teaches' END))
  THEN RAISE EXCEPTION 'ADOPTION_CONTENT_OUTSIDE_CURRICULUM'; END IF;
END $$;

ALTER FUNCTION study.adopt_content(uuid,uuid,jsonb,text,uuid) RENAME TO adopt_content_legacy;
CREATE FUNCTION study.adopt_content(p_release_id uuid,p_revision_id uuid,p_placements jsonb,p_rationale text,p_expected_revision_id uuid DEFAULT NULL) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r study.content_revisions%ROWTYPE; rel study.curriculum_releases%ROWTYPE; e study.release_adoption_epochs%ROWTYPE;
 a record; x jsonb; node_topic uuid; canon jsonb; n bigint; result uuid;
BEGIN
 PERFORM 1 FROM study.catalog_clock WHERE singleton FOR UPDATE;
 SELECT * INTO e FROM study.release_adoption_epochs WHERE release_id=p_release_id;
 IF NOT FOUND THEN RETURN study.adopt_content_legacy(p_release_id,p_revision_id,p_placements,p_rationale,p_expected_revision_id); END IF;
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
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['adoption_epochs','release_adoption_epochs','adoption_versions','adoption_references'] LOOP
  EXECUTE format('REVOKE ALL ON study.%I FROM PUBLIC,anon,authenticated',t);
  EXECUTE format('GRANT SELECT ON study.%I TO service_role',t);
 END LOOP;
END $$;
REVOKE ALL ON FUNCTION study.adopt_content_legacy(uuid,uuid,jsonb,text,uuid) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION study._shared_adoption_guard(),study.seed_adoption_epoch(uuid),study.resolve_adoptions(uuid,bigint),study.initialize_adoption_release(uuid,uuid),study.finalize_adoption_release(uuid),study.adopt_content(uuid,uuid,jsonb,text,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION study.seed_adoption_epoch(uuid),study.resolve_adoptions(uuid,bigint),study.initialize_adoption_release(uuid,uuid),study.finalize_adoption_release(uuid),study.adopt_content(uuid,uuid,jsonb,text,uuid) TO service_role;
COMMIT;
