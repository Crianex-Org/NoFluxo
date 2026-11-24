-- Content bundle importer (DEC-STUDY-014, plan 2026-10-15 sections 5.3 and 6).
--
-- A bundle is exported from the local database and loaded in ONE transaction by a psql
-- script (load.psql) that fills the temp table  pg_temp.study_bundle_staging(entity,ordinal,doc)
-- and then calls study.import_content_bundle(sha, manifest, mode). Insert-only: every row is
-- created through the official functions (publish_*, classify_topic, record_agent_validation,
-- adopt_content); no sequence number, status or publication id is ever transported.
--
-- Bundle contract (shared with the TypeScript exporter):
--   * bundle_sha256 = study.hash_json(manifest)  (jsonb text; the TS twin reproduces it).
--   * manifest = {format:'nofluxo-study-content-bundle-v1', expected:{<entity>:{count,sha256}},
--                 blueprint:<CGU_BLUEPRINT>, ts_sha256:<CGU_BLUEPRINT_HASH>}
--   * expected.<entity>.sha256 = study.hash_json( jsonb array of study.bundle_projection(entity,doc)
--                 sorted by study._bundle_key(entity, projection) COLLATE "C" ); absent entity = 0 rows.
--   * Entities and their fields: see study._bundle_spec(). `fields` are transported and projected;
--     `extra` fields may be present (checked, then discarded). Missing nullable fields = JSON null.
--   * Closure used by the post-import check and by verify_content_import (a bundle must be closed
--     under it): revisions = verdicts of the run; items/families/alignments/content_sources follow the
--     revisions; source revisions = those cited by content_sources plus the release source;
--     topic revisions = alignments + curriculum node topics; classifications = open rows of those
--     topic revisions; taxonomy releases = those the classifications use, with ALL their nodes;
--     adoption = resolve_adoptions(release); vectors = 'voyage-4-512-v1' document vectors whose
--     text_hash belongs to a document of those topic/content revisions.
--
-- Functions that reference schema study_ops are plpgsql (bodies are validated at run time): the
-- CLI path of a brand-new database never creates study_ops.
BEGIN;

CREATE FUNCTION study._cgu_subject_id() RETURNS uuid
LANGUAGE sql IMMUTABLE SET search_path='' AS $$ SELECT '0794dbc3-08d1-54f7-9c0c-3bd18a56a519'::uuid $$;
-- hash_json(CGU_BLUEPRINT) of backend/src/services/studies/cgu-exam-blueprint.json (generated constant;
-- scripts/studies/build_prod_apply.py recomputes it and fails on drift).
CREATE FUNCTION study._cgu_blueprint_hash() RETURNS text
LANGUAGE sql IMMUTABLE SET search_path='' AS $$ SELECT '4e7a50b7d406a438383f515dcaba9e25eec8beffeef544d590bb009f419fb182'::text $$;

CREATE FUNCTION study._uuid_v5(p_namespace uuid,p_name text) RETURNS uuid
LANGUAGE plpgsql IMMUTABLE SET search_path='' AS $$
DECLARE h bytea;
BEGIN
  h:=pg_catalog.substr(extensions.digest(pg_catalog.decode(pg_catalog.replace(p_namespace::text,'-',''),'hex')
      || pg_catalog.convert_to(p_name,'UTF8'),'sha1'),1,16);
  h:=pg_catalog.set_byte(h,6,(pg_catalog.get_byte(h,6)&15)|80);
  h:=pg_catalog.set_byte(h,8,(pg_catalog.get_byte(h,8)&63)|128);
  RETURN pg_catalog.encode(h,'hex')::uuid;
END $$;

-- ---------------------------------------------------------------------------------------
-- Entity specification and projections (single source of truth).
-- ---------------------------------------------------------------------------------------
CREATE FUNCTION study._bundle_spec() RETURNS jsonb
LANGUAGE sql IMMUTABLE SET search_path='' AS $$ SELECT '{
 "source":{"fields":["id","source_key","title","url","kind"],"extra":[],"key":["id"]},
 "source_revision":{"fields":["id","source_id","revision_no","checksum","checksum_kind","locator","reference_date","excerpt","rights_notes"],"extra":[],"key":["id"]},
 "topic":{"fields":["id","slug","aliases"],"extra":[],"key":["id"]},
 "topic_revision":{"fields":["id","topic_id","revision_no","title","language","scope","objectives","exclusions","depth","normative_context"],"extra":["contract_hash"],"key":["id"]},
 "taxonomy_release":{"fields":["id","revision_no","title"],"extra":[],"key":["id"]},
 "taxonomy_node":{"fields":["release_id","id","parent_id","slug","title","position"],"extra":[],"key":["release_id","id"]},
 "classification":{"fields":["taxonomy_release_id","category_id","topic_revision_id","rationale"],"extra":[],"key":["taxonomy_release_id","category_id","topic_revision_id"]},
 "family":{"fields":["id","label","rationale"],"extra":[],"key":["id"]},
 "content_item":{"fields":["id","kind","origin","source_identity"],"extra":[],"key":["id"]},
 "content_revision":{"fields":["id","item_id","kind","revision_no","payload","family_id","author_label","generation_metadata"],"extra":["payload_hash"],"key":["id"]},
 "alignment":{"fields":["content_revision_id","topic_revision_id","role","objective_keys"],"extra":[],"key":["content_revision_id","topic_revision_id","role"]},
 "content_source":{"fields":["content_revision_id","source_revision_id","locator"],"extra":[],"key":["content_revision_id","source_revision_id","locator"]},
 "subject":{"fields":["id","slug","title","kind","context"],"extra":[],"key":["id"]},
 "curriculum_release":{"fields":["id","title","source_revision_id"],"extra":["revision_no"],"key":["id"]},
 "curriculum_node":{"fields":["id","parent_id","title","position","topic_revision_id"],"extra":["release_id"],"key":["id"]},
 "prerequisite":{"fields":["node_id","required_node_id","rationale"],"extra":["release_id"],"key":["node_id","required_node_id"]},
 "adoption":{"fields":["item_id","revision_id","rationale","placements"],"extra":[],"key":["item_id"]},
 "review_run":{"fields":["id","validator","model_requested","model_resolved","rubric_version","rubric_sha256","encoding_version","journals_sha256","canaries_commit_sha256","packets_sha256","uuid_namespace","agents_used","agents_cap","agents_override_ref","max_fix_rounds_per_item","max_replacement_attempts_per_item","fixed_items","replacements","unresolved_items","canary_recall","canary_strata_ok","audit_pairs","audit_key_disagreements","audit_allowance","audit_override_ref","human_rule_version","human_required_set_sha256","human_queue_stop","human_key_review_required","human_key_review_approved","human_sample_size","human_key_errors","human_blocking","coverage_gate_passed","summary"],"extra":[],"key":["id"]},
 "verdict":{"fields":["content_revision_id","review_hash","decision","lineage","human_key_review","stage1","checks","findings"],"extra":[],"key":["content_revision_id"]},
 "vector":{"fields":["text_hash","embedding_text"],"extra":[],"key":["text_hash"]}
}'::jsonb $$;

CREATE FUNCTION study.bundle_projection(p_entity text,p_row jsonb) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE SET search_path='' AS $$
DECLARE spec jsonb; f text; res jsonb:='{}'::jsonb;
BEGIN
  spec:=study._bundle_spec()->p_entity;
  IF spec IS NULL THEN RAISE EXCEPTION 'BUNDLE_UNKNOWN_ENTITY %',p_entity; END IF;
  IF jsonb_typeof(p_row) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'BUNDLE_BAD_DOCUMENT %',p_entity; END IF;
  FOR f IN SELECT jsonb_array_elements_text(spec->'fields') LOOP
    res:=res||jsonb_build_object(f,coalesce(p_row->f,'null'::jsonb));
  END LOOP;
  IF p_entity='subject' AND jsonb_typeof(res->'context')='object' THEN
    res:=jsonb_set(res,'{context}',(res->'context')-'bundle_sha256');
  ELSIF p_entity='adoption' AND jsonb_typeof(res->'placements')='array' THEN
    res:=jsonb_set(res,'{placements}',(SELECT coalesce(jsonb_agg(v ORDER BY (v->>'node_id') COLLATE "C",(v->>'purpose') COLLATE "C"),'[]'::jsonb)
      FROM (SELECT DISTINCT jsonb_build_object('node_id',e->>'node_id','purpose',e->>'purpose') v FROM jsonb_array_elements(res->'placements') e) x));
  END IF;
  RETURN res;
END $$;

CREATE FUNCTION study._bundle_key(p_entity text,p_projection jsonb) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path='' AS $$
 SELECT string_agg(coalesce(p_projection->>k,''),'|' ORDER BY ord)
 FROM jsonb_array_elements_text(study._bundle_spec()->p_entity->'key') WITH ORDINALITY AS t(k,ord)
$$;

-- {count,sha256} of an array of ALREADY PROJECTED documents of one entity.
CREATE FUNCTION study._bundle_entity_digest(p_entity text,p_docs jsonb) RETURNS jsonb
LANGUAGE sql IMMUTABLE SET search_path='' AS $$
 SELECT jsonb_build_object('count',count(*),'sha256',study.hash_json(
   coalesce(jsonb_agg(d ORDER BY study._bundle_key(p_entity,d) COLLATE "C"),'[]'::jsonb)))
 FROM jsonb_array_elements(p_docs) d
$$;

-- ---------------------------------------------------------------------------------------
-- Database-side projections of an imported bundle (closure documented in the file header).
-- ---------------------------------------------------------------------------------------
CREATE FUNCTION study._bundle_db_docs(p_entity text,p_subject uuid,p_release uuid,p_run uuid,p_seq bigint) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE R uuid[]; T uuid[]; SR uuid[]; TX uuid[]; res jsonb;
BEGIN
  R:=ARRAY(SELECT content_revision_id FROM study.agent_review_verdicts WHERE run_id=p_run);
  T:=ARRAY(SELECT topic_revision_id FROM study.content_alignments WHERE content_revision_id=ANY(R)
           UNION SELECT topic_revision_id FROM study.curriculum_nodes WHERE release_id=p_release AND topic_revision_id IS NOT NULL);
  SR:=ARRAY(SELECT source_revision_id FROM study.content_sources WHERE content_revision_id=ANY(R)
           UNION SELECT source_revision_id FROM study.curriculum_releases WHERE id=p_release AND source_revision_id IS NOT NULL);
  TX:=ARRAY(SELECT DISTINCT taxonomy_release_id FROM study.topic_classifications
            WHERE topic_revision_id=ANY(T) AND valid_from_seq<=p_seq AND (valid_to_seq IS NULL OR valid_to_seq>p_seq));
  res:=CASE p_entity
   WHEN 'source' THEN (SELECT jsonb_agg(study.bundle_projection(p_entity,to_jsonb(x))) FROM study.sources x
      WHERE x.id IN (SELECT source_id FROM study.source_revisions WHERE id=ANY(SR)))
   WHEN 'source_revision' THEN (SELECT jsonb_agg(study.bundle_projection(p_entity,to_jsonb(x))) FROM study.source_revisions x WHERE x.id=ANY(SR))
   WHEN 'topic' THEN (SELECT jsonb_agg(study.bundle_projection(p_entity,to_jsonb(x))) FROM study.topics x
      WHERE x.id IN (SELECT topic_id FROM study.topic_revisions WHERE id=ANY(T)))
   WHEN 'topic_revision' THEN (SELECT jsonb_agg(study.bundle_projection(p_entity,to_jsonb(x))) FROM study.topic_revisions x WHERE x.id=ANY(T))
   WHEN 'taxonomy_release' THEN (SELECT jsonb_agg(study.bundle_projection(p_entity,to_jsonb(x))) FROM study.taxonomy_releases x WHERE x.id=ANY(TX))
   WHEN 'taxonomy_node' THEN (SELECT jsonb_agg(study.bundle_projection(p_entity,to_jsonb(x))) FROM study.taxonomy_nodes x WHERE x.release_id=ANY(TX))
   WHEN 'classification' THEN (SELECT jsonb_agg(study.bundle_projection(p_entity,to_jsonb(x))) FROM study.topic_classifications x
      WHERE x.topic_revision_id=ANY(T) AND x.valid_from_seq<=p_seq AND (x.valid_to_seq IS NULL OR x.valid_to_seq>p_seq))
   WHEN 'family' THEN (SELECT jsonb_agg(study.bundle_projection(p_entity,to_jsonb(x))) FROM study.question_families x
      WHERE x.id IN (SELECT family_id FROM study.content_revisions WHERE id=ANY(R) AND family_id IS NOT NULL))
   WHEN 'content_item' THEN (SELECT jsonb_agg(study.bundle_projection(p_entity,to_jsonb(x))) FROM study.content_items x
      WHERE x.id IN (SELECT item_id FROM study.content_revisions WHERE id=ANY(R)))
   WHEN 'content_revision' THEN (SELECT jsonb_agg(study.bundle_projection(p_entity,to_jsonb(x))) FROM study.content_revisions x WHERE x.id=ANY(R))
   WHEN 'alignment' THEN (SELECT jsonb_agg(study.bundle_projection(p_entity,to_jsonb(x))) FROM study.content_alignments x WHERE x.content_revision_id=ANY(R))
   WHEN 'content_source' THEN (SELECT jsonb_agg(study.bundle_projection(p_entity,to_jsonb(x))) FROM study.content_sources x WHERE x.content_revision_id=ANY(R))
   WHEN 'subject' THEN (SELECT jsonb_agg(study.bundle_projection(p_entity,to_jsonb(x))) FROM study.subjects x WHERE x.id=p_subject)
   WHEN 'curriculum_release' THEN (SELECT jsonb_agg(study.bundle_projection(p_entity,to_jsonb(x))) FROM study.curriculum_releases x WHERE x.id=p_release)
   WHEN 'curriculum_node' THEN (SELECT jsonb_agg(study.bundle_projection(p_entity,to_jsonb(x))) FROM study.curriculum_nodes x WHERE x.release_id=p_release)
   WHEN 'prerequisite' THEN (SELECT jsonb_agg(study.bundle_projection(p_entity,to_jsonb(x))) FROM study.curriculum_prerequisites x WHERE x.release_id=p_release)
   WHEN 'adoption' THEN (SELECT jsonb_agg(study.bundle_projection(p_entity,jsonb_build_object('item_id',a.item_id,'revision_id',a.revision_id,
        'rationale',a.rationale,'placements',a.placements))) FROM study.resolve_adoptions(p_release,p_seq) a)
   WHEN 'review_run' THEN (SELECT jsonb_agg(study.bundle_projection(p_entity,to_jsonb(x))) FROM study.agent_review_runs x WHERE x.id=p_run)
   WHEN 'verdict' THEN (SELECT jsonb_agg(study.bundle_projection(p_entity,to_jsonb(x))) FROM study.agent_review_verdicts x WHERE x.run_id=p_run)
   WHEN 'vector' THEN (SELECT jsonb_agg(jsonb_build_object('text_hash',v.text_hash,'embedding_text',v.embedding::text))
      FROM study.search_vectors v WHERE v.profile_id='voyage-4-512-v1' AND v.input_type='document'
       AND v.text_hash IN (SELECT d.text_hash FROM study.search_documents d
         WHERE (d.kind='topic' AND d.revision_id=ANY(T)) OR (d.kind IN('question','theory') AND d.revision_id=ANY(R))))
   ELSE NULL END;
  IF p_entity NOT IN (SELECT jsonb_object_keys(study._bundle_spec())) THEN RAISE EXCEPTION 'BUNDLE_UNKNOWN_ENTITY %',p_entity; END IF;
  RETURN coalesce(res,'[]'::jsonb);
END $$;

CREATE FUNCTION study._bundle_db_digest(p_subject uuid,p_release uuid,p_run uuid,p_seq bigint) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE e text; res jsonb:='{}'::jsonb;
BEGIN
  FOR e IN SELECT jsonb_object_keys(study._bundle_spec()) LOOP
    res:=res||jsonb_build_object(e,study._bundle_entity_digest(e,study._bundle_db_docs(e,p_subject,p_release,p_run,p_seq)));
  END LOOP;
  RETURN res;
END $$;

-- ---------------------------------------------------------------------------------------
-- SQL twin of OFFICIAL_COVERAGE_SQL + evaluateOfficialCoverage (community.ts).
-- Per blueprint node: >= 20 questions and >= 1 theory (a blueprint may lower them through
-- min_questions_per_node / min_theories_per_node, used by synthetic CI bundles only); per group:
-- distinct CE families >= required count; the subject must be the pinned CGU subject.
-- ---------------------------------------------------------------------------------------
CREATE FUNCTION study.evaluate_official_coverage(p_release_id uuid,p_modes text[],p_blueprint jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE rel study.curriculum_releases%ROWTYPE; nodes text[]; minq int; mint int; cov_bound boolean;
  cov_rows jsonb; cov_groups jsonb; cov_missing int; cov_topics int; cov_missing_nodes jsonb; cov_available boolean;
BEGIN
  SELECT * INTO STRICT rel FROM study.curriculum_releases WHERE id=p_release_id;
  nodes:=ARRAY(SELECT jsonb_array_elements_text(g->'node_ids') FROM jsonb_array_elements(p_blueprint->'groups') g);
  minq:=coalesce((p_blueprint->>'min_questions_per_node')::int,20);
  mint:=coalesce((p_blueprint->>'min_theories_per_node')::int,1);
  cov_bound:=rel.subject_id=study._cgu_subject_id();
  WITH cur AS MATERIALIZED(
    SELECT a.item_id,r.kind,r.payload,r.family_id,p->>'node_id' node_id
    FROM study.resolve_adoptions(p_release_id) a JOIN study.content_revisions r ON r.id=a.revision_id
    JOIN study.editorial_publication_modes m ON m.revision_id=r.id
    CROSS JOIN LATERAL jsonb_array_elements(a.placements) p
    WHERE r.status='published' AND m.mode=ANY(p_modes)),
  counts AS(SELECT cur.node_id,count(DISTINCT cur.item_id) FILTER(WHERE cur.kind='question')::int questions,
      count(DISTINCT cur.item_id) FILTER(WHERE cur.kind='theory')::int theories,
      count(DISTINCT cur.family_id) FILTER(WHERE cur.kind='question' AND cur.payload->>'format'='CE')::int ce_families
    FROM cur GROUP BY cur.node_id)
  SELECT coalesce(jsonb_agg(jsonb_build_object('node_id',n.node_id,'questions',coalesce(c.questions,0),
      'theories',coalesce(c.theories,0),'ce_families',coalesce(c.ce_families,0))),'[]'::jsonb)
    INTO cov_rows FROM unnest(nodes) n(node_id) LEFT JOIN counts c USING(node_id);
  SELECT count(*)::int,count(*) FILTER(WHERE (x->>'questions')::int<minq OR (x->>'theories')::int<mint)::int,
    coalesce(jsonb_agg(x->'node_id') FILTER(WHERE (x->>'questions')::int<minq OR (x->>'theories')::int<mint),'[]'::jsonb)
    INTO cov_topics,cov_missing,cov_missing_nodes FROM jsonb_array_elements(cov_rows) x;
  SELECT coalesce(jsonb_agg(jsonb_build_object('id',g->>'id','required',(g->>'count')::int,
      'available_families',(SELECT coalesce(sum((x->>'ce_families')::int),0)::int FROM jsonb_array_elements(cov_rows) x
        WHERE x->>'node_id' IN (SELECT jsonb_array_elements_text(g->'node_ids')))) ORDER BY ord),'[]'::jsonb)
    INTO cov_groups FROM jsonb_array_elements(p_blueprint->'groups') WITH ORDINALITY AS t(g,ord);
  cov_available:=cov_bound AND cov_missing=0 AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(cov_groups) x
    WHERE (x->>'available_families')::int<(x->>'required')::int);
  RETURN jsonb_build_object('preset',p_blueprint->>'id','blueprint_hash',study.hash_json(p_blueprint),
    'available',cov_available,'bound',cov_bound,'objective_items',p_blueprint->'total_items','duration_seconds',p_blueprint->'duration_seconds',
    'groups',cov_groups,'missing_topics',cov_missing,'missing_node_ids',cov_missing_nodes,'topic_count',cov_topics,'discursiva','pending_future_phase');
END $$;

-- ---------------------------------------------------------------------------------------
-- verify_content_import: read-only; recomputes the projections of the imported release at the
-- import's final_seq (every temporal projection is windowed) and compares them to the manifest.
-- ---------------------------------------------------------------------------------------
CREATE FUNCTION study.verify_content_import(p_bundle_sha256 text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE i study.content_imports%ROWTYPE; rep study.content_import_reports%ROWTYPE; v_run uuid; db jsonb; e text;
  expected jsonb; head uuid; bad text:='';
BEGIN
  SELECT * INTO i FROM study.content_imports WHERE bundle_sha256=p_bundle_sha256;
  IF NOT FOUND THEN RAISE EXCEPTION 'STUDY_IMPORT_NOT_FOUND'; END IF;
  SELECT * INTO rep FROM study.content_import_reports WHERE import_id=i.id;
  IF NOT FOUND THEN RAISE EXCEPTION 'STUDY_IMPORT_INCOMPLETE'; END IF;
  IF study.hash_json(i.manifest)<>p_bundle_sha256 THEN RAISE EXCEPTION 'STUDY_IMPORT_MANIFEST_TAMPERED'; END IF;
  SELECT v.run_id INTO v_run FROM study.editorial_publication_modes m JOIN study.agent_review_verdicts v ON v.content_revision_id=m.revision_id
    WHERE m.import_id=i.id LIMIT 1;
  IF v_run IS NULL THEN RAISE EXCEPTION 'STUDY_IMPORT_RUN_NOT_FOUND'; END IF;
  db:=study._bundle_db_digest(i.subject_id,i.release_id,v_run,rep.final_seq);
  expected:=i.manifest->'expected';
  FOR e IN SELECT jsonb_object_keys(study._bundle_spec()) LOOP
    IF coalesce(expected->e,jsonb_build_object('count',0,'sha256',study.hash_json('[]'::jsonb))) IS DISTINCT FROM db->e THEN
      bad:=bad||e||' ';
    END IF;
  END LOOP;
  IF bad<>'' THEN RAISE EXCEPTION 'STUDY_IMPORT_PROJECTION_MISMATCH %',trim(bad); END IF;
  IF EXISTS(SELECT 1 FROM study.editorial_publication_modes m JOIN study.agent_review_verdicts v ON v.content_revision_id=m.revision_id
      WHERE v.run_id=v_run AND m.mode<>'agent_semantic') THEN
    RAISE EXCEPTION 'STUDY_IMPORT_MODE_MISMATCH';
  END IF;
  SELECT h.release_id INTO head FROM study.subject_heads h WHERE h.subject_id=i.subject_id;
  RETURN jsonb_build_object('status','ok','import_id',i.id,'final_seq',rep.final_seq,'head_moved',head IS DISTINCT FROM i.release_id,
    'committed_seq',(SELECT committed_seq FROM study.catalog_clock WHERE singleton));
END $$;

-- ---------------------------------------------------------------------------------------
-- import_content_bundle (see section 6.2 of the plan for the numbered steps)
-- ---------------------------------------------------------------------------------------
CREATE FUNCTION study.import_content_bundle(p_bundle_sha256 text,p_manifest jsonb,p_mode text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE t0 timestamptz:=clock_timestamp(); t_step timestamptz:=clock_timestamp(); timings jsonb:='{}'::jsonb; spec jsonb:=study._bundle_spec();
  v_import uuid; v_started bigint; v_final bigint; run record;
  e text; n int; bad text; r record; v_ns uuid; staged jsonb:='{}'::jsonb; staged_digest jsonb; db jsonb; cov jsonb;
  vs text; vt text; rev_no int; v_release uuid; v_subject uuid; v_run uuid; report jsonb;
  prior study.content_imports%ROWTYPE; mm record; n_fix int; n_rep int; n_app int; v_scratch boolean;
BEGIN
  -- 0. guards ---------------------------------------------------------------------------
  IF p_mode IS NULL OR p_mode NOT IN('dry_run','apply') THEN RAISE EXCEPTION 'STUDY_IMPORT_INVALID_MODE'; END IF;
  IF nullif(current_setting('study.environment',true),'') IS NOT NULL THEN RAISE EXCEPTION 'STUDY_IMPORT_ENVIRONMENT_MUST_BE_UNSET'; END IF;
  IF EXISTS(SELECT 1 FROM study.editorial_runtime) THEN RAISE EXCEPTION 'STUDY_IMPORT_REFUSED_LOCAL_RUNTIME'; END IF;
  IF to_regclass('pg_temp.study_bundle_staging') IS NULL THEN RAISE EXCEPTION 'STUDY_IMPORT_STAGING_MISSING'; END IF;
  IF p_bundle_sha256 IS NULL OR jsonb_typeof(p_manifest) IS DISTINCT FROM 'object'
     OR study.hash_json(p_manifest) IS DISTINCT FROM p_bundle_sha256 THEN RAISE EXCEPTION 'STUDY_IMPORT_MANIFEST_HASH_MISMATCH'; END IF;
  IF p_manifest->>'format' IS DISTINCT FROM 'nofluxo-study-content-bundle-v1' THEN RAISE EXCEPTION 'STUDY_IMPORT_BAD_FORMAT'; END IF;
  -- Unvalidated dry-run and synthetic CI bundles can only be loaded into a rehearsal (scratch) database.
  -- The marker study_ops.scratch_marker is created by rehearse_*.sh / CI and never by the apply bundle, and it is
  -- honoured ONLY in a database whose name starts with study_scratch_ (a marker created by hand elsewhere is inert).
  v_scratch:=current_database() LIKE 'study\_scratch\_%' AND to_regclass('study_ops.scratch_marker') IS NOT NULL;
  IF coalesce(p_manifest->>'unvalidated_dry','false')='true'
     OR p_manifest->>'bundle_kind' IN('UNVALIDATED_DRY_NOT_FOR_PRODUCTION','synthetic_ci') THEN
    IF NOT v_scratch THEN RAISE EXCEPTION 'STUDY_IMPORT_UNVALIDATED_BUNDLE_REFUSED'; END IF;
  END IF;
  PERFORM study_ops.verify_chain('full');
  -- 1. serialization ----------------------------------------------------------------------
  PERFORM pg_advisory_xact_lock(hashtext('study.content_import'));
  PERFORM 1 FROM study.catalog_clock WHERE singleton FOR UPDATE;
  -- 2. already imported -------------------------------------------------------------------
  SELECT * INTO prior FROM study.content_imports WHERE bundle_sha256=p_bundle_sha256;
  IF FOUND THEN
    RETURN jsonb_build_object('status','already_imported','verify',study.verify_content_import(p_bundle_sha256));
  END IF;
  -- 3. staging shape, per-entity counts and shas ---------------------------------------------
  FOR e IN SELECT DISTINCT entity FROM pg_temp.study_bundle_staging LOOP
    IF NOT spec ? e THEN RAISE EXCEPTION 'BUNDLE_UNKNOWN_ENTITY %',e; END IF;
  END LOOP;
  IF jsonb_typeof(p_manifest->'expected') IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'BUNDLE_MANIFEST_EXPECTED_MISSING'; END IF;
  FOR e IN SELECT jsonb_object_keys(p_manifest->'expected') LOOP
    IF NOT spec ? e THEN RAISE EXCEPTION 'BUNDLE_UNKNOWN_ENTITY %',e; END IF;
  END LOOP;
  FOR r IN SELECT s.entity,s.ordinal,k FROM pg_temp.study_bundle_staging s
      CROSS JOIN LATERAL (SELECT jsonb_object_keys(s.doc) k) x
      WHERE NOT (spec->s.entity->'fields' ? k OR spec->s.entity->'extra' ? k) LOOP
    RAISE EXCEPTION 'BUNDLE_UNKNOWN_FIELD % %',r.entity,r.k;
  END LOOP;
  FOR e IN SELECT jsonb_object_keys(spec) LOOP
    staged_digest:=study._bundle_entity_digest(e,coalesce((SELECT jsonb_agg(study.bundle_projection(e,doc)) FROM pg_temp.study_bundle_staging WHERE entity=e),'[]'::jsonb));
    IF coalesce(p_manifest->'expected'->e,jsonb_build_object('count',0,'sha256',study.hash_json('[]'::jsonb))) IS DISTINCT FROM staged_digest THEN
      RAISE EXCEPTION 'BUNDLE_STAGING_MISMATCH %',e;
    END IF;
    staged:=staged||jsonb_build_object(e,staged_digest);
  END LOOP;
  FOREACH e IN ARRAY ARRAY['source','source_revision','topic','topic_revision','taxonomy_release','taxonomy_node','content_item','content_revision',
      'alignment','content_source','subject','curriculum_release','curriculum_node','adoption','review_run','verdict','vector'] LOOP
    IF (staged->e->>'count')::int=0 THEN RAISE EXCEPTION 'BUNDLE_ENTITY_EMPTY %',e; END IF;
  END LOOP;
  IF (staged->'subject'->>'count')::int<>1 OR (staged->'curriculum_release'->>'count')::int<>1 OR (staged->'review_run'->>'count')::int<>1 THEN
    RAISE EXCEPTION 'BUNDLE_SINGLETON_ENTITY_COUNT';
  END IF;
  -- The staged review_run is bound to the manifest by the expected sha checked above, so flags stripped from the manifest
  -- (with the sha recomputed) cannot hide a placeholder run: dry-run and synthetic runs are recognised by their own fields.
  IF NOT v_scratch AND EXISTS(SELECT 1 FROM pg_temp.study_bundle_staging s WHERE s.entity='review_run'
      AND (s.doc->'summary'->>'unvalidated_dry'='true' OR s.doc->>'rubric_version' LIKE 'UNVALIDATED%' OR s.doc->>'model_resolved'='none')) THEN
    RAISE EXCEPTION 'STUDY_IMPORT_UNVALIDATED_BUNDLE_REFUSED (review_run)';
  END IF;
  IF (staged->'content_revision'->>'count')::int<>(staged->'verdict'->>'count')::int
     OR (staged->'content_item'->>'count')::int<>(staged->'content_revision'->>'count')::int
     OR (staged->'adoption'->>'count')::int<>(staged->'content_item'->>'count')::int THEN
    RAISE EXCEPTION 'BUNDLE_REVISION_ITEM_ADOPTION_VERDICT_COVERAGE';
  END IF;
  SELECT (doc->>'id')::uuid INTO v_subject FROM pg_temp.study_bundle_staging WHERE entity='subject';
  SELECT (doc->>'id')::uuid INTO v_release FROM pg_temp.study_bundle_staging WHERE entity='curriculum_release';
  SELECT (doc->>'id')::uuid,(doc->>'uuid_namespace')::uuid INTO v_run,v_ns FROM pg_temp.study_bundle_staging WHERE entity='review_run';
  IF NOT study._cgu_blueprint_hash()=study.hash_json(p_manifest->'blueprint') THEN RAISE EXCEPTION 'BUNDLE_BLUEPRINT_HASH_MISMATCH'; END IF;
  IF p_manifest->>'ts_sha256' IS NULL THEN RAISE EXCEPTION 'BUNDLE_TS_SHA_MISSING'; END IF;
  IF v_subject IS DISTINCT FROM study._cgu_subject_id() THEN RAISE EXCEPTION 'BUNDLE_SUBJECT_NOT_PINNED_CGU'; END IF;
  IF EXISTS(SELECT 1 FROM pg_temp.study_bundle_staging WHERE entity IN('curriculum_node','prerequisite') AND doc ? 'release_id'
      AND (doc->>'release_id')::uuid<>v_release) THEN RAISE EXCEPTION 'BUNDLE_RELEASE_REFERENCE_MISMATCH'; END IF;
  -- 4. identities and natural keys must be free -----------------------------------------------
  FOR r IN SELECT * FROM (VALUES
      ('source','study.sources','id'),('source_revision','study.source_revisions','id'),('topic','study.topics','id'),
      ('topic_revision','study.topic_revisions','id'),('taxonomy_release','study.taxonomy_releases','id'),
      ('family','study.question_families','id'),('content_item','study.content_items','id'),
      ('content_revision','study.content_revisions','id'),('subject','study.subjects','id'),
      ('curriculum_release','study.curriculum_releases','id'),('review_run','study.agent_review_runs','id')) v(entity,tbl,col) LOOP
    EXECUTE format('SELECT count(*) FROM pg_temp.study_bundle_staging s JOIN %s t ON t.%I=(s.doc->>''id'')::uuid WHERE s.entity=%L',r.tbl,r.col,r.entity) INTO n;
    IF n>0 THEN RAISE EXCEPTION 'STUDY_IMPORT_CONFLICT_UUID % (%)',r.entity,n; END IF;
  END LOOP;
  IF EXISTS(SELECT 1 FROM pg_temp.study_bundle_staging s JOIN study.taxonomy_nodes t ON t.release_id=(s.doc->>'release_id')::uuid AND t.id=(s.doc->>'id')::uuid WHERE s.entity='taxonomy_node')
     OR EXISTS(SELECT 1 FROM pg_temp.study_bundle_staging s JOIN study.curriculum_nodes t ON t.id=(s.doc->>'id')::uuid WHERE s.entity='curriculum_node')
     OR EXISTS(SELECT 1 FROM pg_temp.study_bundle_staging s JOIN study.agent_review_verdicts t ON t.id=study._uuid_v5(v_ns,'verdict|'||(s.doc->>'content_revision_id')) WHERE s.entity='verdict') THEN
    RAISE EXCEPTION 'STUDY_IMPORT_CONFLICT_UUID node_or_verdict';
  END IF;
  IF EXISTS(SELECT 1 FROM pg_temp.study_bundle_staging s JOIN study.topics t ON t.slug=s.doc->>'slug' WHERE s.entity='topic') THEN RAISE EXCEPTION 'STUDY_IMPORT_CONFLICT_NATURAL_KEY topics.slug'; END IF;
  IF EXISTS(SELECT 1 FROM pg_temp.study_bundle_staging s JOIN study.sources t ON t.source_key=s.doc->>'source_key' WHERE s.entity='source') THEN RAISE EXCEPTION 'STUDY_IMPORT_CONFLICT_NATURAL_KEY sources.source_key'; END IF;
  IF EXISTS(SELECT 1 FROM pg_temp.study_bundle_staging s JOIN study.taxonomy_releases t ON t.revision_no=(s.doc->>'revision_no')::int WHERE s.entity='taxonomy_release') THEN RAISE EXCEPTION 'STUDY_IMPORT_CONFLICT_NATURAL_KEY taxonomy_releases.revision_no'; END IF;
  IF EXISTS(SELECT 1 FROM pg_temp.study_bundle_staging s JOIN study.subjects t ON t.slug=s.doc->>'slug' WHERE s.entity='subject') THEN RAISE EXCEPTION 'STUDY_IMPORT_CONFLICT_NATURAL_KEY subjects.slug'; END IF;
  IF EXISTS(SELECT 1 FROM pg_temp.study_bundle_staging s JOIN study.content_items t ON t.kind=s.doc->>'kind' AND t.source_identity=s.doc->>'source_identity'
      WHERE s.entity='content_item' AND s.doc->>'source_identity' IS NOT NULL) THEN RAISE EXCEPTION 'STUDY_IMPORT_CONFLICT_NATURAL_KEY content_items(kind,source_identity)'; END IF;
  -- 5. the import record --------------------------------------------------------------------
  v_started:=(SELECT committed_seq FROM study.catalog_clock WHERE singleton);
  INSERT INTO study.content_imports(bundle_sha256,subject_id,release_id,manifest,started_seq)
    VALUES(p_bundle_sha256,v_subject,v_release,p_manifest,v_started) RETURNING id INTO v_import;
  -- 6. sources ---------------------------------------------------------------------------------
  INSERT INTO study.sources(id,source_key,title,url,kind)
    SELECT x.id,x.source_key,x.title,x.url,x.kind FROM pg_temp.study_bundle_staging s,
      jsonb_populate_record(NULL::study.sources,s.doc) x WHERE s.entity='source' ORDER BY s.ordinal;
  INSERT INTO study.source_revisions(id,source_id,revision_no,checksum,checksum_kind,locator,reference_date,excerpt,rights_notes)
    SELECT x.id,x.source_id,x.revision_no,x.checksum,x.checksum_kind,x.locator,x.reference_date,x.excerpt,x.rights_notes
    FROM pg_temp.study_bundle_staging s,jsonb_populate_record(NULL::study.source_revisions,s.doc) x WHERE s.entity='source_revision' ORDER BY s.ordinal;
  PERFORM study.publish_source_revision((s.doc->>'id')::uuid) FROM pg_temp.study_bundle_staging s WHERE s.entity='source_revision' ORDER BY s.ordinal;
  timings:=timings||jsonb_build_object('s06_sources',round(extract(epoch FROM clock_timestamp()-t_step)*1000)); t_step:=clock_timestamp();
  -- 7. topics ------------------------------------------------------------------------------------
  INSERT INTO study.topics(id,slug,aliases)
    SELECT x.id,x.slug,x.aliases FROM pg_temp.study_bundle_staging s,jsonb_populate_record(NULL::study.topics,s.doc) x WHERE s.entity='topic' ORDER BY s.ordinal;
  -- Hash checks are computed from the staged fields (never by joining staging with the target table:
  -- a join on a document expression is exactly the plan that degrades when the planner statistics of
  -- the target table are stale, e.g. after a rolled-back dry run followed by an autovacuum).
  IF EXISTS(SELECT 1 FROM pg_temp.study_bundle_staging s,jsonb_populate_record(NULL::study.topic_revisions,s.doc-'contract_hash') x
      WHERE s.entity='topic_revision' AND s.doc ? 'contract_hash'
        AND s.doc->>'contract_hash' IS DISTINCT FROM study.topic_contract_hash(x.title,x.language,x.scope,x.objectives,x.exclusions,x.depth,x.normative_context)) THEN
    RAISE EXCEPTION 'BUNDLE_CONTRACT_HASH_MISMATCH';
  END IF;
  INSERT INTO study.topic_revisions(id,topic_id,revision_no,title,language,scope,objectives,exclusions,depth,normative_context)
    SELECT x.id,x.topic_id,x.revision_no,x.title,x.language,x.scope,x.objectives,x.exclusions,x.depth,x.normative_context
    FROM pg_temp.study_bundle_staging s,jsonb_populate_record(NULL::study.topic_revisions,s.doc-'contract_hash') x WHERE s.entity='topic_revision' ORDER BY s.ordinal;
  PERFORM study.publish_topic_revision((s.doc->>'id')::uuid) FROM pg_temp.study_bundle_staging s WHERE s.entity='topic_revision' ORDER BY s.ordinal;
  timings:=timings||jsonb_build_object('s07_topics',round(extract(epoch FROM clock_timestamp()-t_step)*1000)); t_step:=clock_timestamp();
  -- 8. taxonomy ------------------------------------------------------------------------------------
  INSERT INTO study.taxonomy_releases(id,revision_no,title)
    SELECT x.id,x.revision_no,x.title FROM pg_temp.study_bundle_staging s,jsonb_populate_record(NULL::study.taxonomy_releases,s.doc) x
    WHERE s.entity='taxonomy_release' ORDER BY s.ordinal;
  INSERT INTO study.taxonomy_nodes(release_id,id,parent_id,slug,title,position)
    SELECT x.release_id,x.id,x.parent_id,x.slug,x.title,x.position FROM pg_temp.study_bundle_staging s,jsonb_populate_record(NULL::study.taxonomy_nodes,s.doc) x
    WHERE s.entity='taxonomy_node' ORDER BY s.ordinal;
  PERFORM study.publish_taxonomy_release((s.doc->>'id')::uuid) FROM pg_temp.study_bundle_staging s WHERE s.entity='taxonomy_release' ORDER BY s.ordinal;
  PERFORM study.classify_topic((s.doc->>'taxonomy_release_id')::uuid,(s.doc->>'category_id')::uuid,(s.doc->>'topic_revision_id')::uuid,s.doc->>'rationale')
    FROM pg_temp.study_bundle_staging s WHERE s.entity='classification' ORDER BY s.ordinal;
  timings:=timings||jsonb_build_object('s08_taxonomy',round(extract(epoch FROM clock_timestamp()-t_step)*1000)); t_step:=clock_timestamp();
  -- 9. content ------------------------------------------------------------------------------------
  INSERT INTO study.question_families(id,label,rationale)
    SELECT x.id,x.label,x.rationale FROM pg_temp.study_bundle_staging s,jsonb_populate_record(NULL::study.question_families,s.doc) x WHERE s.entity='family' ORDER BY s.ordinal;
  INSERT INTO study.content_items(id,kind,origin,source_identity)
    SELECT x.id,x.kind,x.origin,x.source_identity FROM pg_temp.study_bundle_staging s,jsonb_populate_record(NULL::study.content_items,s.doc) x WHERE s.entity='content_item' ORDER BY s.ordinal;
  IF EXISTS(SELECT 1 FROM pg_temp.study_bundle_staging s,jsonb_populate_record(NULL::study.content_revisions,s.doc-'payload_hash') x
      WHERE s.entity='content_revision' AND s.doc ? 'payload_hash' AND s.doc->>'payload_hash' IS DISTINCT FROM study.hash_json(x.payload)) THEN
    RAISE EXCEPTION 'BUNDLE_PAYLOAD_HASH_MISMATCH';
  END IF;
  INSERT INTO study.content_revisions(id,item_id,kind,revision_no,payload,family_id,created_by,author_label,generation_metadata)
    SELECT x.id,x.item_id,x.kind,x.revision_no,x.payload,x.family_id,NULL,x.author_label,coalesce(x.generation_metadata,'{}'::jsonb)
    FROM pg_temp.study_bundle_staging s,jsonb_populate_record(NULL::study.content_revisions,s.doc-'payload_hash') x WHERE s.entity='content_revision' ORDER BY s.ordinal;
  INSERT INTO study.content_alignments(content_revision_id,topic_revision_id,role,objective_keys)
    SELECT x.content_revision_id,x.topic_revision_id,x.role,x.objective_keys FROM pg_temp.study_bundle_staging s,jsonb_populate_record(NULL::study.content_alignments,s.doc) x
    WHERE s.entity='alignment' ORDER BY s.ordinal;
  INSERT INTO study.content_sources(content_revision_id,source_revision_id,locator)
    SELECT x.content_revision_id,x.source_revision_id,x.locator FROM pg_temp.study_bundle_staging s,jsonb_populate_record(NULL::study.content_sources,s.doc) x
    WHERE s.entity='content_source' ORDER BY s.ordinal;
  timings:=timings||jsonb_build_object('s09_content',round(extract(epoch FROM clock_timestamp()-t_step)*1000)); t_step:=clock_timestamp();
  -- 10. run, verdicts, receipts, publication --------------------------------------------------------
  INSERT INTO study.agent_review_runs
    SELECT x.* FROM pg_temp.study_bundle_staging s,jsonb_populate_record(NULL::study.agent_review_runs,s.doc) x WHERE s.entity='review_run';
  INSERT INTO study.agent_review_verdicts(id,run_id,content_revision_id,review_hash,decision,lineage,human_key_review,stage1,checks,findings)
    SELECT study._uuid_v5(v_ns,'verdict|'||(s.doc->>'content_revision_id')),v_run,x.content_revision_id,x.review_hash,x.decision,x.lineage,
      x.human_key_review,CASE WHEN jsonb_typeof(s.doc->'stage1')='object' THEN s.doc->'stage1' END,x.checks,x.findings
    FROM pg_temp.study_bundle_staging s,jsonb_populate_record(NULL::study.agent_review_verdicts,s.doc-'stage1') x
    WHERE s.entity='verdict' ORDER BY s.ordinal;
  PERFORM study.publish_content_revision(v.content_revision_id,study.record_agent_validation(v.content_revision_id,v.id),NULL,
      'bundle:'||left(p_bundle_sha256,16)||':'||v.content_revision_id)
    FROM study.agent_review_verdicts v WHERE v.run_id=v_run ORDER BY v.content_revision_id;
  timings:=timings||jsonb_build_object('s10_receipts_publish',round(extract(epoch FROM clock_timestamp()-t_step)*1000)); t_step:=clock_timestamp();
  -- 11. subject and curriculum --------------------------------------------------------------------------
  INSERT INTO study.subjects(id,slug,title,kind,context)
    SELECT x.id,x.slug,x.title,x.kind,x.context||jsonb_build_object('bundle_sha256',p_bundle_sha256)
    FROM pg_temp.study_bundle_staging s,jsonb_populate_record(NULL::study.subjects,s.doc) x WHERE s.entity='subject';
  SELECT coalesce(max(c.revision_no),0)+1 INTO rev_no FROM study.curriculum_releases c WHERE c.subject_id=v_subject;
  IF rev_no<>1 OR NOT EXISTS(SELECT 1 FROM pg_temp.study_bundle_staging s WHERE s.entity='curriculum_release' AND (s.doc->>'revision_no')::int=rev_no) THEN
    RAISE EXCEPTION 'BUNDLE_RELEASE_REVISION_NO_MUST_BE_1';
  END IF;
  INSERT INTO study.curriculum_releases(id,subject_id,revision_no,title,source_revision_id)
    SELECT x.id,v_subject,rev_no,x.title,x.source_revision_id FROM pg_temp.study_bundle_staging s,
      jsonb_populate_record(NULL::study.curriculum_releases,s.doc) x WHERE s.entity='curriculum_release';
  INSERT INTO study.curriculum_nodes(release_id,id,parent_id,title,position,topic_revision_id)
    SELECT v_release,x.id,x.parent_id,x.title,x.position,x.topic_revision_id FROM pg_temp.study_bundle_staging s,
      jsonb_populate_record(NULL::study.curriculum_nodes,s.doc) x WHERE s.entity='curriculum_node' ORDER BY s.ordinal;
  INSERT INTO study.curriculum_prerequisites(release_id,node_id,required_node_id,rationale)
    SELECT v_release,x.node_id,x.required_node_id,x.rationale FROM pg_temp.study_bundle_staging s,
      jsonb_populate_record(NULL::study.curriculum_prerequisites,s.doc) x WHERE s.entity='prerequisite' ORDER BY s.ordinal;
  PERFORM study.publish_curriculum_release(v_release);
  timings:=timings||jsonb_build_object('s11_curriculum',round(extract(epoch FROM clock_timestamp()-t_step)*1000)); t_step:=clock_timestamp();
  -- 12. head, epoch, adoptions ---------------------------------------------------------------------------
  INSERT INTO study.subject_heads(subject_id,release_id) VALUES(v_subject,v_release);
  PERFORM study.seed_adoption_epoch(v_release);
  PERFORM study.adopt_content(v_release,(s.doc->>'revision_id')::uuid,s.doc->'placements',s.doc->>'rationale',NULL)
    FROM pg_temp.study_bundle_staging s WHERE s.entity='adoption' ORDER BY s.doc->>'item_id';
  timings:=timings||jsonb_build_object('s12_adoptions',round(extract(epoch FROM clock_timestamp()-t_step)*1000)); t_step:=clock_timestamp();
  -- 13. publication modes ----------------------------------------------------------------------------------
  INSERT INTO study.editorial_publication_modes(revision_id,mode,import_id,validation_receipt_id)
    SELECT v.content_revision_id,'agent_semantic',v_import,rc.id
    FROM study.agent_review_verdicts v JOIN study.validation_receipts rc ON rc.verdict_id=v.id
    WHERE v.run_id=v_run ORDER BY v.content_revision_id;
  timings:=timings||jsonb_build_object('s13_modes',round(extract(epoch FROM clock_timestamp()-t_step)*1000)); t_step:=clock_timestamp();
  -- 14. search documents and vectors -----------------------------------------------------------------------
  PERFORM study.refresh_search_documents();
  SELECT n.nspname,format('%I.%I(512)',n.nspname,t.typname) INTO vs,vt FROM pg_attribute a JOIN pg_type t ON t.oid=a.atttypid
    JOIN pg_namespace n ON n.oid=t.typnamespace WHERE a.attrelid='study.search_vectors'::regclass AND a.attname='embedding';
  IF vs IS NULL OR vs NOT IN('public','extensions') THEN RAISE EXCEPTION 'UNSUPPORTED_VECTOR_SCHEMA %',vs; END IF;
  EXECUTE format('INSERT INTO study.search_vectors(profile_id,input_type,text_hash,embedding) '
    'SELECT ''voyage-4-512-v1'',''document'',s.doc->>''text_hash'',(s.doc->>''embedding_text'')::%s '
    'FROM pg_temp.study_bundle_staging s WHERE s.entity=''vector'' ORDER BY s.ordinal',vt);
  EXECUTE format('SELECT count(*) FROM study.search_vectors v JOIN pg_temp.study_bundle_staging s ON s.entity=''vector'' AND s.doc->>''text_hash''=v.text_hash '
    'WHERE NOT (v.embedding OPERATOR(%I.=) (s.doc->>''embedding_text'')::%s)',vs,vt) INTO n;
  IF n>0 THEN RAISE EXCEPTION 'BUNDLE_VECTOR_VALUE_MISMATCH (%)',n; END IF;
  IF EXISTS(SELECT 1 FROM study.search_documents d
      WHERE ((d.kind='topic' AND d.revision_id IN(SELECT n2.topic_revision_id FROM study.curriculum_nodes n2 WHERE n2.release_id=v_release AND n2.topic_revision_id IS NOT NULL))
          OR (d.kind IN('question','theory') AND d.revision_id IN(SELECT a.revision_id FROM study.resolve_adoptions(v_release) a)))
        AND NOT EXISTS(SELECT 1 FROM study.search_vectors v WHERE v.profile_id='voyage-4-512-v1' AND v.input_type='document' AND v.text_hash=d.text_hash)) THEN
    RAISE EXCEPTION 'BUNDLE_VECTOR_MISSING';
  END IF;
  UPDATE study.search_jobs j SET status='settled',actual_tokens=0,actual_microusd=0,finished_at=now()
    WHERE j.profile_id='voyage-4-512-v1' AND j.input_type='document' AND j.status='pending'
      AND EXISTS(SELECT 1 FROM study.search_vectors v WHERE v.profile_id=j.profile_id AND v.input_type=j.input_type AND v.text_hash=j.text_hash);
  timings:=timings||jsonb_build_object('s14_search_vectors',round(extract(epoch FROM clock_timestamp()-t_step)*1000)); t_step:=clock_timestamp();
  -- 15. post-import verification ---------------------------------------------------------------------------------
  v_final:=(SELECT committed_seq FROM study.catalog_clock WHERE singleton);
  db:=study._bundle_db_digest(v_subject,v_release,v_run,v_final);
  bad:='';
  FOR e IN SELECT jsonb_object_keys(spec) LOOP
    IF coalesce(p_manifest->'expected'->e,jsonb_build_object('count',0,'sha256',study.hash_json('[]'::jsonb))) IS DISTINCT FROM db->e THEN bad:=bad||e||' '; END IF;
  END LOOP;
  IF bad<>'' THEN RAISE EXCEPTION 'BUNDLE_PROJECTION_MISMATCH %',trim(bad); END IF;
  SELECT * INTO run FROM study.agent_review_runs WHERE id=v_run;
  SELECT count(*) FILTER(WHERE lineage='fix'),count(*) FILTER(WHERE lineage='replacement'),count(*) FILTER(WHERE human_key_review='approved')
    INTO n_fix,n_rep,n_app FROM study.agent_review_verdicts WHERE agent_review_verdicts.run_id=v_run;
  IF run.fixed_items<>n_fix OR run.replacements<>n_rep OR run.human_key_review_required<>n_app OR run.human_key_review_approved<>n_app THEN
    RAISE EXCEPTION 'BUNDLE_RUN_COUNTS_MISMATCH';
  END IF;
  IF EXISTS(SELECT 1 FROM study.editorial_publication_modes m WHERE m.import_id=v_import AND m.mode<>'agent_semantic')
     OR (SELECT count(*) FROM study.editorial_publication_modes m WHERE m.import_id=v_import)<>(staged->'content_revision'->>'count')::int THEN
    RAISE EXCEPTION 'BUNDLE_MODE_MISMATCH';
  END IF;
  cov:=study.evaluate_official_coverage(v_release,ARRAY['agent_semantic'],p_manifest->'blueprint');
  IF (cov->>'available')::boolean IS NOT TRUE THEN RAISE EXCEPTION 'BUNDLE_COVERAGE_GATE_FAILED %',cov::text; END IF;
  timings:=timings||jsonb_build_object('s15_verification',round(extract(epoch FROM clock_timestamp()-t_step)*1000)); t_step:=clock_timestamp();
  -- 16. report ------------------------------------------------------------------------------------------------
  report:=jsonb_build_object('import_id',v_import,'bundle_sha256',p_bundle_sha256,'started_seq',v_started,'final_seq',v_final,
    'entities',db,'coverage',cov,'vector_type',vt,'step_ms',timings,'elapsed_ms',round(extract(epoch FROM clock_timestamp()-t0)*1000));
  INSERT INTO study.content_import_reports(import_id,final_seq,report) VALUES(v_import,v_final,report);
  IF p_mode='dry_run' THEN
    RAISE NOTICE 'STUDY_IMPORT_DRY_RUN %',report::text;
    RAISE EXCEPTION 'STUDY_IMPORT_DRY_RUN_COMPLETE';
  END IF;
  RETURN jsonb_build_object('status','imported','report',report);
END $$;

GRANT EXECUTE ON FUNCTION study.bundle_projection(text,jsonb),study.evaluate_official_coverage(uuid,text[],jsonb),
  study._cgu_subject_id(),study._cgu_blueprint_hash() TO service_role;
REVOKE EXECUTE ON FUNCTION study.import_content_bundle(text,jsonb,text),study.verify_content_import(text),
  study.record_agent_validation(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;

-- Last statement: no client-visible function may exist in schema study.
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA study FROM PUBLIC, anon, authenticated;
COMMIT;
