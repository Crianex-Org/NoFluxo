-- Synthetic content bundle (never CGU content) for importer rehearsals and CI.
-- Included with \ir by test_content_import.sql and rehearse_*.sh, inside an open transaction of a
-- SCRATCH database (named study_scratch_*) whose study chain was applied by the generated bundle
-- (study_ops.scratch_marker must exist).
--
-- Produces (all TEMP, ON COMMIT DROP):
--   study_bundle_staging(entity,ordinal,doc)   the staging table the importer reads
--   synthetic_manifest(manifest jsonb, sha text) manifest with per-entity count/sha and the blueprint
--   synthetic_ids(k text primary key, v uuid)  handy ids for assertions
-- and the helpers pg_temp.syn_rebuild() (recompute digests/manifest after editing staging or the
-- blueprint) and pg_temp.syn_pin() (CREATE OR REPLACE study._cgu_subject_id/_cgu_blueprint_hash).
-- psql variables: syn_ns (UUID namespace, several bundles can coexist), syn_questions_per_node.
\if :{?syn_ns}
\else
\set syn_ns 00000000-0000-0000-0000-00000000c0de
\endif
\if :{?syn_questions_per_node}
\else
\set syn_questions_per_node 6
\endif

DROP TABLE IF EXISTS pg_temp.study_bundle_staging, pg_temp.synthetic_ids, pg_temp.synthetic_manifest;
CREATE TEMP TABLE study_bundle_staging(entity text NOT NULL, ordinal int NOT NULL, doc jsonb NOT NULL, PRIMARY KEY(entity,ordinal)) ON COMMIT DROP;
CREATE TEMP TABLE synthetic_ids(k text PRIMARY KEY, v uuid NOT NULL) ON COMMIT DROP;
CREATE TEMP TABLE synthetic_manifest(manifest jsonb NOT NULL, sha text NOT NULL) ON COMMIT DROP;

CREATE OR REPLACE FUNCTION pg_temp.syn_rebuild() RETURNS void LANGUAGE plpgsql AS $f$
DECLARE ents text[]; n text; docs jsonb; expected jsonb:='{}'::jsonb; m jsonb;
BEGIN
  SELECT manifest INTO m FROM synthetic_manifest;
  SELECT array_agg(DISTINCT entity) INTO ents FROM study_bundle_staging;
  FOREACH n IN ARRAY ents LOOP
    SELECT coalesce(jsonb_agg(study.bundle_projection(n,doc)),'[]'::jsonb) INTO docs FROM study_bundle_staging WHERE entity=n;
    expected:=expected||jsonb_build_object(n,study._bundle_entity_digest(n,docs));
  END LOOP;
  m:=jsonb_set(m,'{expected}',expected);
  UPDATE synthetic_manifest SET manifest=m,sha=study.hash_json(m);
END $f$;

CREATE OR REPLACE FUNCTION pg_temp.syn_pin() RETURNS void LANGUAGE plpgsql AS $f$
BEGIN
  IF current_database() NOT LIKE 'study\_scratch\_%' OR to_regclass('study_ops.scratch_marker') IS NULL THEN RAISE EXCEPTION 'SYNTHETIC_PIN_REQUIRES_SCRATCH_DATABASE'; END IF;
  EXECUTE format('CREATE OR REPLACE FUNCTION study._cgu_subject_id() RETURNS uuid LANGUAGE sql IMMUTABLE SET search_path='''' AS $g$ SELECT %L::uuid $g$',
    (SELECT v FROM synthetic_ids WHERE k='subject'));
  EXECUTE format('CREATE OR REPLACE FUNCTION study._cgu_blueprint_hash() RETURNS text LANGUAGE sql IMMUTABLE SET search_path='''' AS $g$ SELECT %L::text $g$',
    (SELECT study.hash_json(manifest->'blueprint') FROM synthetic_manifest));
END $f$;

SELECT set_config('syn.ns',:'syn_ns',true) AS syn_a, set_config('syn.qn',:'syn_questions_per_node',true) AS syn_b \gset
DO $syn$
DECLARE
  ns uuid := current_setting('syn.ns')::uuid;
  qn int := current_setting('syn.qn')::int;
  ord int; i int; n text; topic_k text;
  rev uuid; item uuid; fam uuid;
  payload jsonb; kind text; fmt text; lineage text; human text; alignments jsonb; sources jsonb;
  doc_text text; vec text; vt text;
  run_id uuid := study._uuid_v5(ns,'run');
  subj uuid := study._uuid_v5(ns,'subject');
  rel uuid := study._uuid_v5(ns,'release');
  tax uuid := study._uuid_v5(ns,'taxonomy');
  bp jsonb; contract_hash text; excerpt text;
  n_fix int := 0; n_rep int := 0; n_app int := 0;
BEGIN
  IF to_regclass('study_ops.scratch_marker') IS NULL THEN RAISE EXCEPTION 'SYNTHETIC_BUNDLE_REQUIRES_SCRATCH_DATABASE'; END IF;
  SELECT format('%I.%I(512)',nn.nspname,t.typname) INTO vt FROM pg_attribute a JOIN pg_type t ON t.oid=a.atttypid JOIN pg_namespace nn ON nn.oid=t.typnamespace
    WHERE a.attrelid='study.search_vectors'::regclass AND a.attname='embedding';
  INSERT INTO synthetic_ids VALUES ('subject',subj),('release',rel),('run',run_id),('taxonomy',tax);

  -- sources ---------------------------------------------------------------------------------------------
  FOR i IN 1..2 LOOP
    excerpt:='Synthetic excerpt '||i||' used only to rehearse the importer.';
    INSERT INTO study_bundle_staging VALUES
     ('source',i,jsonb_build_object('id',study._uuid_v5(ns,'source|'||i),'source_key','synthetic-source-'||i||'-'||right(ns::text,6),
        'title','Synthetic source '||i,'url',NULL,'kind',CASE WHEN i=1 THEN 'syllabus' ELSE 'author_reference' END)),
     ('source_revision',i,jsonb_build_object('id',study._uuid_v5(ns,'srev|'||i),'source_id',study._uuid_v5(ns,'source|'||i),'revision_no',1,
        'checksum',encode(sha256(convert_to(excerpt,'UTF8')),'hex'),'checksum_kind','excerpt_utf8_sha256','locator','section '||i,
        'reference_date','2026-10-15','excerpt',excerpt,'rights_notes','synthetic'));
  END LOOP;
  -- topics (2) --------------------------------------------------------------------------------------------
  FOR i IN 1..2 LOOP
    topic_k:=CASE WHEN i=1 THEN 'A' ELSE 'B' END;
    contract_hash:=study.topic_contract_hash('Synthetic topic '||topic_k,'pt-BR','Scope '||topic_k,
      jsonb_build_array(jsonb_build_object('key','o1','description','Objective one'),jsonb_build_object('key','o2','description','Objective two')),
      '[]'::jsonb,'basic','[]'::jsonb);
    INSERT INTO study_bundle_staging VALUES
     ('topic',i,jsonb_build_object('id',study._uuid_v5(ns,'topic|'||topic_k),'slug','synthetic-topic-'||lower(topic_k)||'-'||right(ns::text,6),'aliases',jsonb_build_array('syn '||topic_k))),
     ('topic_revision',i,jsonb_build_object('id',study._uuid_v5(ns,'trev|'||topic_k),'topic_id',study._uuid_v5(ns,'topic|'||topic_k),'revision_no',1,
        'title','Synthetic topic '||topic_k,'language','pt-BR','scope','Scope '||topic_k,
        'objectives',jsonb_build_array(jsonb_build_object('key','o1','description','Objective one'),jsonb_build_object('key','o2','description','Objective two')),
        'exclusions','[]'::jsonb,'depth','basic','normative_context','[]'::jsonb,'contract_hash',contract_hash));
  END LOOP;
  -- taxonomy ----------------------------------------------------------------------------------------------
  INSERT INTO study_bundle_staging VALUES
   ('taxonomy_release',1,jsonb_build_object('id',tax,'revision_no',900000+(abs(hashtext(ns::text))%90000),'title','Synthetic taxonomy')),
   ('taxonomy_node',1,jsonb_build_object('release_id',tax,'id',study._uuid_v5(ns,'tax|root'),'parent_id',NULL,'slug','root','title','Root','position',0)),
   ('taxonomy_node',2,jsonb_build_object('release_id',tax,'id',study._uuid_v5(ns,'tax|cat'),'parent_id',study._uuid_v5(ns,'tax|root'),'slug','cat','title','Category','position',0));
  FOR i IN 1..2 LOOP
    topic_k:=CASE WHEN i=1 THEN 'A' ELSE 'B' END;
    INSERT INTO study_bundle_staging VALUES ('classification',i,jsonb_build_object('taxonomy_release_id',tax,'category_id',study._uuid_v5(ns,'tax|cat'),
      'topic_revision_id',study._uuid_v5(ns,'trev|'||topic_k),'rationale','synthetic classification'));
  END LOOP;
  -- curriculum --------------------------------------------------------------------------------------------
  INSERT INTO study_bundle_staging VALUES
   ('curriculum_release',1,jsonb_build_object('id',rel,'title','Synthetic release','source_revision_id',study._uuid_v5(ns,'srev|1'),'revision_no',1)),
   ('curriculum_node',1,jsonb_build_object('id',study._uuid_v5(ns,'node|root'),'parent_id',NULL,'title','Root','position',0,'topic_revision_id',NULL)),
   ('curriculum_node',2,jsonb_build_object('id',study._uuid_v5(ns,'node|A'),'parent_id',study._uuid_v5(ns,'node|root'),'title','Node A','position',1,'topic_revision_id',study._uuid_v5(ns,'trev|A'))),
   ('curriculum_node',3,jsonb_build_object('id',study._uuid_v5(ns,'node|B'),'parent_id',study._uuid_v5(ns,'node|root'),'title','Node B','position',2,'topic_revision_id',study._uuid_v5(ns,'trev|B'))),
   ('prerequisite',1,jsonb_build_object('node_id',study._uuid_v5(ns,'node|B'),'required_node_id',study._uuid_v5(ns,'node|A'),'rationale','B builds on A'));
  INSERT INTO synthetic_ids VALUES ('node_A',study._uuid_v5(ns,'node|A')),('node_B',study._uuid_v5(ns,'node|B')),
    ('topic_rev_A',study._uuid_v5(ns,'trev|A')),('topic_rev_B',study._uuid_v5(ns,'trev|B'));

  -- content: per node qn CE questions (one ABCD in node B) and one theory ------------------------------------
  ord:=0;
  FOR topic_k IN SELECT unnest(ARRAY['A','B']) LOOP
    FOR i IN 1..qn+1 LOOP
      ord:=ord+1;
      kind:=CASE WHEN i=qn+1 THEN 'theory' ELSE 'question' END;
      fmt:=CASE WHEN kind='question' AND topic_k='B' AND i=1 THEN 'ABCD' ELSE 'CE' END;
      item:=study._uuid_v5(ns,'item|'||topic_k||i); rev:=study._uuid_v5(ns,'rev|'||topic_k||i);
      fam:=CASE WHEN kind='question' THEN study._uuid_v5(ns,'family|'||topic_k||i) END;
      IF kind='theory' THEN
        payload:=jsonb_build_object('summary','Synthetic theory '||topic_k,'body_markdown','# Theory '||topic_k||E'\n\nSynthetic body.');
      ELSIF fmt='CE' THEN
        payload:=jsonb_build_object('format','CE','stem','Synthetic statement '||topic_k||i,'correct_boolean',(i%2=0),
          'explanation','Because '||topic_k||i,'difficulty',1+(i%5),'difficulty_rationale','synthetic');
      ELSE
        payload:=jsonb_build_object('format','ABCD','stem','Synthetic multiple choice '||topic_k||i,
          'options',jsonb_build_array(jsonb_build_object('id','A','text','one'),jsonb_build_object('id','B','text','two'),
            jsonb_build_object('id','C','text','three'),jsonb_build_object('id','D','text','four')),
          'correct_option_id','A','distractor_explanations',jsonb_build_object('B','no','C','no','D','no'),
          'explanation','Because A','difficulty',3,'difficulty_rationale','synthetic');
      END IF;
      lineage:=CASE WHEN topic_k='A' AND i=1 THEN 'fix' WHEN topic_k='B' AND i IN(2,qn+1) THEN 'replacement' ELSE 'original' END;
      human:=CASE WHEN lineage='replacement' OR (topic_k='A' AND i=2) THEN 'approved' ELSE 'not_required' END;
      IF lineage='fix' THEN n_fix:=n_fix+1; END IF;
      IF lineage='replacement' THEN n_rep:=n_rep+1; END IF;
      IF human='approved' THEN n_app:=n_app+1; END IF;
      IF kind='question' THEN
        INSERT INTO study_bundle_staging VALUES ('family',ord,jsonb_build_object('id',fam,'label','Family '||topic_k||i,'rationale','synthetic'));
      END IF;
      INSERT INTO study_bundle_staging VALUES
       ('content_item',ord,jsonb_build_object('id',item,'kind',kind,'origin','ai_generated','source_identity',NULL)),
       ('content_revision',ord,jsonb_build_object('id',rev,'item_id',item,'kind',kind,'revision_no',1,'payload',payload,'family_id',fam,
          'author_label','claude-code-subagent','generation_metadata',jsonb_build_object('syllabus_key','syn-'||topic_k,'original_material',true,'official_question_reproduction',false),
          'payload_hash',study.hash_json(payload))),
       ('content_source',ord,jsonb_build_object('content_revision_id',rev,'source_revision_id',study._uuid_v5(ns,'srev|'||(1+i%2)),'locator','p.'||i));
      SELECT doc->>'contract_hash' INTO contract_hash FROM study_bundle_staging WHERE entity='topic_revision' AND doc->>'id'=study._uuid_v5(ns,'trev|'||topic_k)::text;
      IF kind='question' THEN
        INSERT INTO study_bundle_staging VALUES
         ('alignment',2*ord-1,jsonb_build_object('content_revision_id',rev,'topic_revision_id',study._uuid_v5(ns,'trev|'||topic_k),'role','primary','objective_keys',jsonb_build_array('o1'))),
         ('alignment',2*ord,jsonb_build_object('content_revision_id',rev,'topic_revision_id',study._uuid_v5(ns,'trev|'||topic_k),'role','assesses','objective_keys',jsonb_build_array('o1')));
        alignments:=jsonb_build_array(
          jsonb_build_object('topic_revision_id',study._uuid_v5(ns,'trev|'||topic_k),'contract_hash',contract_hash,'role','primary','objective_keys',jsonb_build_array('o1')),
          jsonb_build_object('topic_revision_id',study._uuid_v5(ns,'trev|'||topic_k),'contract_hash',contract_hash,'role','assesses','objective_keys',jsonb_build_array('o1')));
        INSERT INTO study_bundle_staging VALUES ('adoption',ord,jsonb_build_object('item_id',item,'revision_id',rev,'rationale','synthetic adoption',
          'placements',jsonb_build_array(jsonb_build_object('node_id',study._uuid_v5(ns,'node|'||topic_k),'purpose','guided'))));
      ELSE
        INSERT INTO study_bundle_staging VALUES ('alignment',2*ord-1,jsonb_build_object('content_revision_id',rev,'topic_revision_id',study._uuid_v5(ns,'trev|'||topic_k),'role','teaches','objective_keys',jsonb_build_array('o1','o2')));
        alignments:=jsonb_build_array(jsonb_build_object('topic_revision_id',study._uuid_v5(ns,'trev|'||topic_k),
          'contract_hash',contract_hash,'role','teaches','objective_keys',jsonb_build_array('o1','o2')));
        INSERT INTO study_bundle_staging VALUES ('adoption',ord,jsonb_build_object('item_id',item,'revision_id',rev,'rationale','synthetic adoption',
          'placements',jsonb_build_array(jsonb_build_object('node_id',study._uuid_v5(ns,'node|'||topic_k),'purpose','theory'))));
      END IF;
      sources:=jsonb_build_array(jsonb_build_object('source_revision_id',study._uuid_v5(ns,'srev|'||(1+i%2)),
        'checksum',(SELECT doc->>'checksum' FROM study_bundle_staging WHERE entity='source_revision' AND doc->>'id'=study._uuid_v5(ns,'srev|'||(1+i%2))::text),'locator','p.'||i));
      -- verdict: review_hash comes from the PURE builder, i.e. from the staging documents (no database row, no seq)
      INSERT INTO study_bundle_staging VALUES ('verdict',ord,jsonb_build_object('content_revision_id',rev,
        'review_hash',study.hash_json(study.content_review_doc(payload,kind,fam,'ai_generated',NULL,'claude-code-subagent',
           jsonb_build_object('syllabus_key','syn-'||topic_k,'original_material',true,'official_question_reproduction',false),alignments,sources)),
        'decision',CASE WHEN ord%5=0 THEN 'pass_reconfirmed' ELSE 'pass' END,'lineage',lineage,'human_key_review',human,
        'stage1',CASE WHEN kind='question' THEN jsonb_build_object('independent_answer','x','justification','ok','confidence','high','self_contained','ok') END,
        'checks',jsonb_build_object('answer_key','ok'),'findings','[]'::jsonb));
      INSERT INTO synthetic_ids VALUES ('rev_'||topic_k||i,rev);
      -- search vector of the revision document (text_hash formula = study.refresh_search_documents);
      -- values with exponents on purpose; the text is canonicalized by a round trip, as embedding::text would be.
      doc_text:=left(coalesce(payload->>'stem','')||E'\n'||coalesce(payload->>'summary','')||E'\n'||coalesce(payload->>'body_markdown','')||E'\n'||coalesce(payload->>'explanation',''),8000);
      SELECT '['||string_agg(CASE WHEN g%7=0 THEN '1e-05' WHEN g%11=0 THEN '-2.5e-07' WHEN g%13=0 THEN '1.5e+02' ELSE round((sin(g+ord)::numeric),6)::text END,',' ORDER BY g)||']' INTO vec FROM generate_series(1,512) g;
      EXECUTE format('SELECT (%L::%s)::text',vec,vt) INTO vec;
      INSERT INTO study_bundle_staging VALUES ('vector',ord,jsonb_build_object('text_hash',encode(extensions.digest(doc_text,'sha256'),'hex'),'embedding_text',vec));
    END LOOP;
  END LOOP;
  -- topic document vectors -----------------------------------------------------------------------------------
  FOR i IN 1..2 LOOP
    SELECT left((t->>'title')||E'\n'||(t->>'scope')||E'\n'||(t->>'depth')||E'\n'||(t->'objectives')::text||E'\n'||(t->'exclusions')::text,8000) INTO doc_text
      FROM (SELECT doc t FROM study_bundle_staging WHERE entity='topic_revision' AND ordinal=i) x;
    SELECT '['||string_agg(round(cos(g*i)::numeric,5)::text,',' ORDER BY g)||']' INTO vec FROM generate_series(1,512) g;
    EXECUTE format('SELECT (%L::%s)::text',vec,vt) INTO vec;
    INSERT INTO study_bundle_staging VALUES ('vector',100000000+i,jsonb_build_object('text_hash',encode(extensions.digest(doc_text,'sha256'),'hex'),'embedding_text',vec));
  END LOOP;
  -- subject + run ---------------------------------------------------------------------------------------------
  INSERT INTO study_bundle_staging VALUES
   ('subject',1,jsonb_build_object('id',subj,'slug','cgu-synthetic-'||right(ns::text,6),'title','CGU · Synthetic','kind','concurso',
      'context',jsonb_build_object('display_title','CGU · Synthetic','provenance','content_bundle','claude_api_validation','not_run','provenance_notice','synthetic bundle'))),
   ('review_run',1,jsonb_build_object('id',run_id,'validator','claude-code-subagent','model_requested','opus','model_resolved','unknown',
      'rubric_version','cgu-content-rubric-v1','rubric_sha256',repeat('a',64),'encoding_version','c1','journals_sha256',jsonb_build_array(repeat('b',64)),
      'canaries_commit_sha256',repeat('c',64),'packets_sha256',repeat('d',64),'uuid_namespace',ns,'agents_used',100,'agents_cap',150,'agents_override_ref',NULL,
      'max_fix_rounds_per_item',2,'max_replacement_attempts_per_item',2,'fixed_items',n_fix,'replacements',n_rep,'unresolved_items',0,
      'canary_recall',0.95,'canary_strata_ok',true,'audit_pairs',100,'audit_key_disagreements',2,'audit_allowance',5,'audit_override_ref',NULL,
      'human_rule_version','key-review-v3','human_required_set_sha256',repeat('e',64),'human_queue_stop',200,'human_key_review_required',n_app,
      'human_key_review_approved',n_app,'human_sample_size',30,'human_key_errors',0,'human_blocking',0,'coverage_gate_passed',true,'summary','{}'::jsonb));

  bp:=jsonb_build_object('id','synthetic_cgu','format','CE','total_items',2*qn-2,'duration_seconds',3600,'min_questions_per_node',qn,'min_theories_per_node',1,
    'groups',jsonb_build_array(
      jsonb_build_object('id','g1','count',qn-1,'weight',1,'minimum',1,'node_ids',jsonb_build_array(study._uuid_v5(ns,'node|A'))),
      jsonb_build_object('id','g2','count',qn-1,'weight',1,'minimum',1,'node_ids',jsonb_build_array(study._uuid_v5(ns,'node|B')))));
  INSERT INTO synthetic_manifest VALUES (jsonb_build_object('format','nofluxo-study-content-bundle-v1','expected','{}'::jsonb,'blueprint',bp,
    'ts_sha256','synthetic','bundle_kind','synthetic_ci','note','synthetic rehearsal bundle'),'');
  PERFORM pg_temp.syn_rebuild();
END
$syn$;
