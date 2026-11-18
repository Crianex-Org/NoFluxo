-- Agent-semantic validation receipts (DEC-STUDY-014, plan 2026-10-15 section 5.1).
-- Claude Code subagent verdicts become sealed, hash-bound receipts that publish content in the
-- new `agent_semantic` publication mode. This is NOT Claude API validation and never touches
-- study.environment. Nothing here references schema study_ops (the CLI path of a new database
-- never creates it); only plpgsql bodies may do so, later, in 0021.
BEGIN;

-- ---------------------------------------------------------------------------------------
-- Binding review hash: a pure builder over closed document shapes. No sequence number, no
-- production-assigned id: the same bytes hash identically in the source database and in prod.
-- ---------------------------------------------------------------------------------------
CREATE FUNCTION study.content_review_doc(p_payload jsonb,p_kind text,p_family_id uuid,p_origin text,
  p_source_identity text,p_author_label text,p_generation_metadata jsonb,p_alignments jsonb,p_sources jsonb)
RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SET search_path='' AS $$
DECLARE e jsonb; keys text[]; k text;
BEGIN
  IF jsonb_typeof(p_payload) IS DISTINCT FROM 'object' OR jsonb_typeof(p_generation_metadata) IS DISTINCT FROM 'object'
     OR jsonb_typeof(p_alignments) IS DISTINCT FROM 'array' OR jsonb_typeof(p_sources) IS DISTINCT FROM 'array'
     OR p_kind IS NULL OR p_origin IS NULL OR p_author_label IS NULL THEN
    RAISE EXCEPTION 'STUDY_REVIEW_DOC_SHAPE';
  END IF;
  FOR e IN SELECT value FROM jsonb_array_elements(p_alignments) LOOP
    IF jsonb_typeof(e) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'STUDY_REVIEW_DOC_SHAPE'; END IF;
    SELECT array_agg(x ORDER BY x COLLATE "C") INTO keys FROM jsonb_object_keys(e) x;
    IF keys IS DISTINCT FROM ARRAY['contract_hash','objective_keys','role','topic_revision_id'] THEN
      RAISE EXCEPTION 'STUDY_REVIEW_DOC_SHAPE';
    END IF;
    IF jsonb_typeof(e->'topic_revision_id') IS DISTINCT FROM 'string' OR jsonb_typeof(e->'contract_hash') IS DISTINCT FROM 'string'
       OR jsonb_typeof(e->'role') IS DISTINCT FROM 'string' OR jsonb_typeof(e->'objective_keys') IS DISTINCT FROM 'array'
       OR EXISTS(SELECT 1 FROM jsonb_array_elements(e->'objective_keys') o WHERE jsonb_typeof(o) IS DISTINCT FROM 'string') THEN
      RAISE EXCEPTION 'STUDY_REVIEW_DOC_SHAPE';
    END IF;
  END LOOP;
  FOR e IN SELECT value FROM jsonb_array_elements(p_sources) LOOP
    IF jsonb_typeof(e) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'STUDY_REVIEW_DOC_SHAPE'; END IF;
    SELECT array_agg(x ORDER BY x COLLATE "C") INTO keys FROM jsonb_object_keys(e) x;
    IF keys IS DISTINCT FROM ARRAY['checksum','locator','source_revision_id'] THEN
      RAISE EXCEPTION 'STUDY_REVIEW_DOC_SHAPE';
    END IF;
    FOREACH k IN ARRAY ARRAY['checksum','locator','source_revision_id'] LOOP
      IF jsonb_typeof(e->k) IS DISTINCT FROM 'string' THEN RAISE EXCEPTION 'STUDY_REVIEW_DOC_SHAPE'; END IF;
    END LOOP;
  END LOOP;
  RETURN jsonb_build_object(
    'kind',p_kind,'payload',p_payload,'family_id',p_family_id,'origin',p_origin,
    'source_identity',p_source_identity,'author_label',p_author_label,'generation_metadata',p_generation_metadata,
    'alignments',coalesce((SELECT jsonb_agg(v ORDER BY (v->>'topic_revision_id') COLLATE "C",(v->>'role') COLLATE "C")
        FROM jsonb_array_elements(p_alignments) v),'[]'::jsonb),
    'sources',coalesce((SELECT jsonb_agg(v ORDER BY (v->>'source_revision_id') COLLATE "C",(v->>'locator') COLLATE "C")
        FROM jsonb_array_elements(p_sources) v),'[]'::jsonb));
END $$;

CREATE FUNCTION study.content_review_manifest(p_revision_id uuid) RETURNS jsonb
LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT study.content_review_doc(r.payload,r.kind,r.family_id,i.origin,i.source_identity,r.author_label,r.generation_metadata,
  coalesce((SELECT jsonb_agg(jsonb_build_object('topic_revision_id',a.topic_revision_id,'contract_hash',t.contract_hash,
      'role',a.role,'objective_keys',to_jsonb(a.objective_keys)))
    FROM study.content_alignments a JOIN study.topic_revisions t ON t.id=a.topic_revision_id
    WHERE a.content_revision_id=r.id),'[]'::jsonb),
  coalesce((SELECT jsonb_agg(jsonb_build_object('source_revision_id',x.source_revision_id,'checksum',s.checksum,'locator',x.locator))
    FROM study.content_sources x JOIN study.source_revisions s ON s.id=x.source_revision_id
    WHERE x.content_revision_id=r.id),'[]'::jsonb))
 FROM study.content_revisions r JOIN study.content_items i ON i.id=r.item_id WHERE r.id=p_revision_id
$$;

CREATE FUNCTION study.content_review_hash(p_revision_id uuid) RETURNS text
LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT study.hash_json(study.content_review_manifest(p_revision_id))
$$;

-- ---------------------------------------------------------------------------------------
-- Campaign runs and per-revision verdicts. Gates are CHECKs: a run that violates a limit
-- cannot be stored, hence cannot be imported.
-- ---------------------------------------------------------------------------------------
CREATE TABLE study.agent_review_runs (
  id uuid PRIMARY KEY,
  validator text NOT NULL CHECK(validator='claude-code-subagent'),
  model_requested text NOT NULL CHECK(length(trim(model_requested))>0),
  model_resolved text NOT NULL CHECK(length(trim(model_resolved))>0),
  rubric_version text NOT NULL CHECK(length(trim(rubric_version))>0),
  rubric_sha256 text NOT NULL CHECK(rubric_sha256 ~ '^[a-f0-9]{64}$'),
  encoding_version text NOT NULL CHECK(length(trim(encoding_version))>0),
  journals_sha256 text[] NOT NULL CHECK(cardinality(journals_sha256)>0
    AND array_to_string(journals_sha256,',') ~ '^[a-f0-9]{64}(,[a-f0-9]{64})*$'),
  canaries_commit_sha256 text NOT NULL CHECK(canaries_commit_sha256 ~ '^[a-f0-9]{64}$'),
  packets_sha256 text NOT NULL CHECK(packets_sha256 ~ '^[a-f0-9]{64}$'),
  uuid_namespace uuid NOT NULL,
  agents_used integer NOT NULL CHECK(agents_used>=0),
  agents_cap integer NOT NULL DEFAULT 150 CHECK(agents_cap>0),
  agents_override_ref text,
  max_fix_rounds_per_item integer NOT NULL CHECK(max_fix_rounds_per_item BETWEEN 0 AND 2),
  max_replacement_attempts_per_item integer NOT NULL CHECK(max_replacement_attempts_per_item BETWEEN 0 AND 2),
  fixed_items integer NOT NULL CHECK(fixed_items>=0),
  replacements integer NOT NULL CHECK(replacements>=0),
  unresolved_items integer NOT NULL CHECK(unresolved_items=0),
  canary_recall numeric NOT NULL CHECK(canary_recall>=0.90 AND canary_recall<=1),
  canary_strata_ok boolean NOT NULL CHECK(canary_strata_ok),
  audit_pairs integer NOT NULL CHECK(audit_pairs>=0),
  audit_key_disagreements integer NOT NULL CHECK(audit_key_disagreements>=0),
  audit_allowance integer NOT NULL CHECK(audit_allowance>=0),
  audit_override_ref text,
  human_rule_version text NOT NULL CHECK(human_rule_version='key-review-v3'),
  human_required_set_sha256 text NOT NULL CHECK(human_required_set_sha256 ~ '^[a-f0-9]{64}$'),
  human_queue_stop integer NOT NULL CHECK(human_queue_stop>0),
  human_key_review_required integer NOT NULL CHECK(human_key_review_required>=0),
  human_key_review_approved integer NOT NULL CHECK(human_key_review_approved>=0),
  human_sample_size integer NOT NULL CHECK(human_sample_size IN(30,100)),
  human_key_errors integer NOT NULL CHECK(human_key_errors>=0),
  human_blocking integer NOT NULL CHECK(human_blocking>=0),
  coverage_gate_passed boolean NOT NULL CHECK(coverage_gate_passed),
  summary jsonb NOT NULL DEFAULT '{}' CHECK(jsonb_typeof(summary)='object'),
  CONSTRAINT agent_runs_agents_cap CHECK(agents_used<=agents_cap),
  CONSTRAINT agent_runs_agents_override CHECK(agents_cap<=150 OR agents_override_ref IS NOT NULL),
  CONSTRAINT agent_runs_audit_gate CHECK(audit_key_disagreements<=audit_allowance OR audit_override_ref IS NOT NULL),
  CONSTRAINT agent_runs_human_approved CHECK(human_key_review_approved=human_key_review_required),
  CONSTRAINT agent_runs_human_sample CHECK(
    (human_sample_size=30 AND human_key_errors=0 AND human_blocking<=1)
    OR (human_sample_size=100 AND human_key_errors<=1 AND human_blocking<=3))
);

CREATE TABLE study.agent_review_verdicts (
  id uuid PRIMARY KEY,
  run_id uuid NOT NULL REFERENCES study.agent_review_runs(id),
  content_revision_id uuid NOT NULL REFERENCES study.content_revisions(id),
  review_hash text NOT NULL CHECK(review_hash ~ '^[a-f0-9]{64}$'),
  decision text NOT NULL CHECK(decision IN('pass','pass_reconfirmed')),
  lineage text NOT NULL CHECK(lineage IN('original','fix','replacement')),
  human_key_review text NOT NULL CHECK(human_key_review IN('not_required','approved')),
  stage1 jsonb CHECK(stage1 IS NULL OR jsonb_typeof(stage1)='object'),
  checks jsonb NOT NULL CHECK(jsonb_typeof(checks)='object'),
  findings jsonb NOT NULL CHECK(jsonb_typeof(findings)='array'),
  UNIQUE(run_id,content_revision_id),
  CONSTRAINT agent_verdict_replacement_human CHECK(lineage<>'replacement' OR human_key_review='approved')
);
CREATE INDEX agent_review_verdicts_revision_idx ON study.agent_review_verdicts(content_revision_id);

-- Created here (not in 0021) because editorial_publication_modes.import_id references it.
-- subject_id/release_id are deferred FKs: the importer records the import before they exist.
CREATE TABLE study.content_imports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bundle_sha256 text NOT NULL UNIQUE CHECK(bundle_sha256 ~ '^[a-f0-9]{64}$'),
  subject_id uuid NOT NULL REFERENCES study.subjects(id) DEFERRABLE INITIALLY DEFERRED,
  release_id uuid NOT NULL REFERENCES study.curriculum_releases(id) DEFERRABLE INITIALLY DEFERRED,
  manifest jsonb NOT NULL CHECK(jsonb_typeof(manifest)='object'),
  started_seq bigint NOT NULL CHECK(started_seq>=0),
  imported_by text NOT NULL DEFAULT session_user,
  imported_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE study.content_import_reports (
  import_id uuid PRIMARY KEY REFERENCES study.content_imports(id),
  final_seq bigint NOT NULL CHECK(final_seq>=0),
  report jsonb NOT NULL CHECK(jsonb_typeof(report)='object')
);

CREATE TRIGGER agent_review_runs_sealed BEFORE UPDATE OR DELETE ON study.agent_review_runs FOR EACH ROW EXECUTE FUNCTION study._deny_mutation();
CREATE TRIGGER agent_review_verdicts_sealed BEFORE UPDATE OR DELETE ON study.agent_review_verdicts FOR EACH ROW EXECUTE FUNCTION study._deny_mutation();
CREATE TRIGGER content_imports_sealed BEFORE UPDATE OR DELETE ON study.content_imports FOR EACH ROW EXECUTE FUNCTION study._deny_mutation();
CREATE TRIGGER content_import_reports_sealed BEFORE UPDATE OR DELETE ON study.content_import_reports FOR EACH ROW EXECUTE FUNCTION study._deny_mutation();

DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['agent_review_runs','agent_review_verdicts','content_imports','content_import_reports'] LOOP
  EXECUTE format('ALTER TABLE study.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('REVOKE ALL ON study.%I FROM PUBLIC,anon,authenticated',t);
  EXECUTE format('GRANT SELECT ON study.%I TO service_role',t);
 END LOOP;
END $$;

-- ---------------------------------------------------------------------------------------
-- Receipts: add the agent mode next to local_structural. The three automatic constraint
-- names come from 0001 (a rehearsal test asserts they exist).
-- ---------------------------------------------------------------------------------------
ALTER TABLE study.validation_receipts
  ADD COLUMN validator text,
  ADD COLUMN verdict_id uuid REFERENCES study.agent_review_verdicts(id);
ALTER TABLE study.validation_receipts
  DROP CONSTRAINT validation_receipts_validation_mode_check,
  DROP CONSTRAINT validation_receipts_structural_status_check,
  DROP CONSTRAINT validation_receipts_semantic_status_check;
ALTER TABLE study.validation_receipts ADD CONSTRAINT validation_receipts_mode_shape CHECK(
  structural_status='passed' AND (
    (validation_mode='local_structural' AND semantic_status='not_run' AND verdict_id IS NULL AND validator IS NULL)
    OR (validation_mode='agent_semantic' AND semantic_status='passed' AND validator='claude-code-subagent' AND verdict_id IS NOT NULL)));

-- ---------------------------------------------------------------------------------------
-- Publication modes: agent_semantic rows carry an import and a validation receipt instead of
-- an editorial batch and receipt.
-- ---------------------------------------------------------------------------------------
ALTER TABLE study.editorial_publication_modes
  ALTER COLUMN batch_id DROP NOT NULL,
  ALTER COLUMN receipt_id DROP NOT NULL,
  ADD COLUMN import_id uuid REFERENCES study.content_imports(id),
  ADD COLUMN validation_receipt_id uuid REFERENCES study.validation_receipts(id);
ALTER TABLE study.editorial_publication_modes DROP CONSTRAINT editorial_publication_modes_mode_check;
ALTER TABLE study.editorial_publication_modes ADD CONSTRAINT editorial_publication_modes_mode_check
  CHECK(mode IN('local_test','local_review','semantic','agent_semantic'));
ALTER TABLE study.editorial_publication_modes ADD CONSTRAINT editorial_publication_modes_shape CHECK(
  (mode IN('local_test','local_review','semantic') AND batch_id IS NOT NULL AND receipt_id IS NOT NULL
     AND import_id IS NULL AND validation_receipt_id IS NULL)
  OR (mode='agent_semantic' AND import_id IS NOT NULL AND validation_receipt_id IS NOT NULL
     AND batch_id IS NULL AND receipt_id IS NULL));

CREATE FUNCTION study._agent_publication_guard() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
  IF NEW.mode='agent_semantic' THEN
    IF NOT EXISTS(SELECT 1 FROM study.content_imports i WHERE i.id=NEW.import_id)
       OR NOT EXISTS(SELECT 1 FROM study.validation_receipts r
         JOIN study.agent_review_verdicts v ON v.id=r.verdict_id
         WHERE r.id=NEW.validation_receipt_id AND r.content_revision_id=NEW.revision_id
           AND r.validation_mode='agent_semantic' AND r.validator='claude-code-subagent'
           AND v.content_revision_id=NEW.revision_id AND v.decision IN('pass','pass_reconfirmed')) THEN
      RAISE EXCEPTION 'AGENT_SEMANTIC_PUBLICATION_REQUIRES_IMPORT_AND_RECEIPT';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER agent_publication_guard BEFORE INSERT ON study.editorial_publication_modes
  FOR EACH ROW EXECUTE FUNCTION study._agent_publication_guard();

-- ---------------------------------------------------------------------------------------
-- Receipt writer. SECURITY DEFINER, never granted to clients or service_role.
-- ---------------------------------------------------------------------------------------
CREATE FUNCTION study.record_agent_validation(p_revision_id uuid,p_verdict_id uuid) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r study.content_revisions%ROWTYPE; v study.agent_review_verdicts%ROWTYPE;
  run study.agent_review_runs%ROWTYPE; h text; dep text; receipt uuid; structural jsonb;
BEGIN
  SELECT * INTO r FROM study.content_revisions WHERE id=p_revision_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'AGENT_REVISION_NOT_FOUND'; END IF;
  SELECT * INTO v FROM study.agent_review_verdicts WHERE id=p_verdict_id;
  IF NOT FOUND OR v.content_revision_id<>r.id THEN RAISE EXCEPTION 'AGENT_VERDICT_REVISION_MISMATCH'; END IF;
  SELECT * INTO STRICT run FROM study.agent_review_runs WHERE id=v.run_id;
  h:=study.content_review_hash(r.id);
  IF v.review_hash IS DISTINCT FROM h THEN RAISE EXCEPTION 'AGENT_VERDICT_STALE'; END IF;
  structural:=study.validate_content(r.id);
  dep:=study.hash_json(study.content_manifest(r.id));
  SELECT id INTO receipt FROM study.validation_receipts
    WHERE verdict_id=v.id AND dependency_hash=dep AND validation_mode='agent_semantic';
  IF FOUND THEN RETURN receipt; END IF;
  INSERT INTO study.validation_receipts(content_revision_id,dependency_hash,validation_mode,structural_status,semantic_status,
      policy_version,results,validator,verdict_id)
    VALUES(r.id,dep,'agent_semantic','passed','passed','agent-semantic-v1',
      jsonb_build_object('structural',structural,'run_id',run.id,'verdict_id',v.id,'review_hash',v.review_hash,
        'decision',v.decision,'lineage',v.lineage,'rubric_version',run.rubric_version,
        'note','Claude Code subagent validation; not Anthropic API validation'),
      'claude-code-subagent',v.id)
    RETURNING id INTO receipt;
  RETURN receipt;
END $$;

GRANT EXECUTE ON FUNCTION study.content_review_doc(jsonb,text,uuid,text,text,text,jsonb,jsonb,jsonb),
  study.content_review_manifest(uuid),study.content_review_hash(uuid) TO service_role;
REVOKE EXECUTE ON FUNCTION study.record_agent_validation(uuid,uuid),study._agent_publication_guard() FROM PUBLIC,anon,authenticated,service_role;

-- Last statement: no client-visible function may exist in schema study.
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA study FROM PUBLIC, anon, authenticated;
COMMIT;
