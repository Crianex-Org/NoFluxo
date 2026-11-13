CREATE OR REPLACE FUNCTION study_ops.verify_chain(p_stage text) RETURNS jsonb
LANGUAGE plpgsql SET search_path = '' AS $fn$
DECLARE
  b study_ops.baseline%ROWTYPE; problems text[] := '{}'; src text; sch text; r record; scratch boolean;
BEGIN
  IF p_stage IS NULL OR p_stage NOT IN ('pre_hardening', 'full') THEN RAISE EXCEPTION 'STUDY_VERIFY_STAGE_INVALID'; END IF;
  -- The marker counts ONLY in a database named study_scratch_* (a marker created by hand in any other database is inert).
  scratch := current_database() LIKE 'study\_scratch\_%' AND to_regclass('study_ops.scratch_marker') IS NOT NULL;
  SELECT * INTO b FROM study_ops.baseline WHERE singleton;
  IF NOT FOUND THEN RAISE EXCEPTION 'STUDY_VERIFY_BASELINE_MISSING'; END IF;
  IF to_regnamespace('study') IS NULL THEN RAISE EXCEPTION 'STUDY_VERIFY_NO_STUDY_SCHEMA'; END IF;

  IF p_stage = 'full' AND NOT scratch THEN
    -- Constants frozen by the bundle generator; a scratch rehearsal (study_scratch_* database with the marker table) may replace them.
    IF study._cgu_subject_id() <> '0794dbc3-08d1-54f7-9c0c-3bd18a56a519'::uuid THEN problems := array_append(problems, 'cgu_subject_id'::text); END IF;
    IF study._cgu_blueprint_hash() <> '4e7a50b7d406a438383f515dcaba9e25eec8beffeef544d590bb009f419fb182' THEN problems := array_append(problems, 'cgu_blueprint_hash'::text); END IF;
  END IF;

  SELECT prosrc INTO src FROM pg_proc WHERE oid = to_regprocedure('study.adopt_content(uuid,uuid,jsonb,text,uuid)');
  IF src IS NULL OR position('release_adoption_epochs' IN src) = 0 OR position('HISTORICAL_ADOPTION_IMMUTABLE' IN src) = 0
     OR position('newer.revision_no>rel.revision_no' IN src) = 0 THEN
    problems := array_append(problems, 'adopt_content_body'::text);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'telemetry_daily_section_check'
      AND conrelid = to_regclass('study.telemetry_daily') AND position('simulado' IN pg_get_constraintdef(oid)) > 0) THEN
    problems := array_append(problems, 'telemetry_daily_section_check'::text);
  END IF;

  FOR r IN SELECT c.relname FROM pg_class c WHERE c.relnamespace = 'study'::regnamespace AND c.relkind IN ('r', 'p')
      AND NOT c.relrowsecurity
      AND (p_stage = 'full' OR c.relname NOT IN ('adoption_epochs', 'release_adoption_epochs', 'adoption_versions'))
      ORDER BY c.relname LOOP
    problems := array_append(problems, 'rls_disabled:' || r.relname::text);
  END LOOP;

  SELECT n.nspname INTO sch FROM pg_extension e JOIN pg_namespace n ON n.oid = e.extnamespace WHERE e.extname = 'vector';
  IF sch IS NOT NULL AND b.vector_schema IS NOT NULL AND sch <> b.vector_schema THEN problems := array_append(problems, 'vector_schema_moved'::text); END IF;
  IF p_stage = 'full' AND (b.vector_schema IS NULL OR sch IS DISTINCT FROM b.vector_schema) THEN
    problems := array_append(problems, 'vector_baseline_missing_or_stale'::text);
  END IF;
  SELECT n.nspname INTO sch FROM pg_extension e JOIN pg_namespace n ON n.oid = e.extnamespace WHERE e.extname = 'pgcrypto';
  IF sch IS DISTINCT FROM b.pgcrypto_schema THEN problems := array_append(problems, 'pgcrypto_schema_moved'::text); END IF;

  FOR r IN SELECT p.oid::regprocedure AS fn, ro.rolname AS who
      FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
      CROSS JOIN (VALUES ('public'), ('anon'), ('authenticated')) ro(rolname)
      WHERE (n.nspname = 'study_ops' OR (n.nspname = 'study' AND p_stage = 'full'))
        AND has_function_privilege(ro.rolname, p.oid, 'EXECUTE')
      ORDER BY 1, 2 LOOP
    problems := array_append(problems, 'function_executable:' || r.who || ':' || r.fn::text);
  END LOOP;

  IF p_stage = 'full' THEN
    -- The importer, its verifier and the receipt writer are maintainer-only (postgres): never executable by service_role.
    FOR r IN SELECT sig FROM unnest(ARRAY['study.import_content_bundle(text,jsonb,text)', 'study.verify_content_import(text)',
        'study.record_agent_validation(uuid,uuid)']) AS u(sig) ORDER BY 1 LOOP
      IF to_regprocedure(r.sig) IS NULL THEN
        problems := array_append(problems, 'function_missing:' || r.sig::text);
      ELSIF has_function_privilege('service_role', to_regprocedure(r.sig)::oid, 'EXECUTE') THEN
        problems := array_append(problems, 'function_executable:service_role:' || r.sig::text);
      END IF;
    END LOOP;
  END IF;

  -- [RENDER v3] conditional checks (exist => property); existence only in completeness()
  IF p_stage = 'full' THEN
    FOR r IN SELECT sig FROM unnest(ARRAY['study.apagar_dados_da_conta(uuid)','study.apagar_lote_de_estudo(uuid,integer,integer)',
        'study._recusa_editorial(uuid)','study.transferir_autoria_editorial(uuid,uuid)']) AS u(sig) ORDER BY 1 LOOP
      IF to_regprocedure(r.sig) IS NOT NULL AND has_function_privilege('service_role', to_regprocedure(r.sig)::oid, 'EXECUTE') THEN
        problems := array_append(problems, 'function_executable:service_role:' || r.sig::text);
      END IF;
    END LOOP;
    IF to_regclass('study.erasure_grants') IS NOT NULL AND (has_table_privilege('service_role','study.erasure_grants','SELECT')
       OR has_table_privilege('service_role','study.erasure_grants','INSERT') OR has_table_privilege('service_role','study.erasure_grants','UPDATE')
       OR has_table_privilege('service_role','study.erasure_grants','DELETE') OR has_table_privilege('service_role','study.erasure_grants','TRUNCATE')) THEN
      problems := array_append(problems, 'table_privilege:service_role:study.erasure_grants'::text);
    END IF;
    FOR r IN SELECT sig FROM unnest(ARRAY['study._deny_learner_mutation()','study._comment_update_guard()','study._content_revision_sealed()']) AS u(sig) LOOP
      IF to_regprocedure(r.sig) IS NOT NULL AND NOT (SELECT prosecdef FROM pg_proc WHERE oid = to_regprocedure(r.sig)) THEN
        problems := array_append(problems, 'not_security_definer:' || r.sig::text);
      END IF;
    END LOOP;
  END IF;

  IF cardinality(problems) > 0 THEN
    RAISE EXCEPTION 'STUDY_VERIFY_CHAIN_FAILED stage=% problems=%', p_stage, array_to_string(problems, ', ');
  END IF;
  RETURN jsonb_build_object('status', 'ok', 'stage', p_stage, 'scratch', scratch);
END
$fn$;

REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA study_ops FROM PUBLIC, anon, authenticated, service_role;
