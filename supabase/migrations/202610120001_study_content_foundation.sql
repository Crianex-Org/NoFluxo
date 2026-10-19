-- Nofluxo dos Estudos: local content-bank foundation, PostgreSQL 14+ / Supabase.
-- This migration touches only the new study schema. No app/MCP endpoint is enabled.
-- Local structural receipts are truthful: semantic/API validation has NOT run.
-- Backend capability authorization, sanitization, provider jobs, signed cursors,
-- learner attempts and analytics remain separate implementation work.
BEGIN;
CREATE SCHEMA study;
REVOKE ALL ON SCHEMA study FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA study TO service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA study REVOKE ALL ON TABLES FROM PUBLIC, anon, authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA study REVOKE ALL ON FUNCTIONS FROM PUBLIC, anon, authenticated;

CREATE TABLE study.catalog_clock (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  committed_seq bigint NOT NULL DEFAULT 0 CHECK (committed_seq >= 0)
);
INSERT INTO study.catalog_clock VALUES (true,0);
CREATE TABLE study.catalog_publications (
  seq bigint PRIMARY KEY,
  operation text NOT NULL,
  entity_id uuid NOT NULL,
  idempotency_key text UNIQUE,
  request_hash text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE FUNCTION study._advance_clock(p_operation text,p_entity_id uuid,
  p_key text DEFAULT NULL,p_hash text DEFAULT NULL) RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE n bigint;
BEGIN
  UPDATE study.catalog_clock SET committed_seq=committed_seq+1 WHERE singleton RETURNING committed_seq INTO n;
  INSERT INTO study.catalog_publications(seq,operation,entity_id,idempotency_key,request_hash)
    VALUES(n,p_operation,p_entity_id,p_key,p_hash);
  RETURN n;
END $$;

CREATE FUNCTION study.hash_json(p_value jsonb) RETURNS text
LANGUAGE sql IMMUTABLE STRICT SET search_path = '' AS $$
  SELECT pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(p_value::text,'UTF8')),'hex')
$$;
CREATE FUNCTION study.valid_objectives(p_value jsonb) RETURNS boolean
LANGUAGE plpgsql IMMUTABLE SET search_path = '' AS $$
DECLARE o jsonb; keys text[] := '{}';
BEGIN
  IF jsonb_typeof(p_value) IS DISTINCT FROM 'array' OR jsonb_array_length(p_value)=0 THEN RETURN false; END IF;
  FOR o IN SELECT value FROM jsonb_array_elements(p_value) LOOP
    IF jsonb_typeof(o) IS DISTINCT FROM 'object'
      OR jsonb_typeof(o->'key') IS DISTINCT FROM 'string'
      OR jsonb_typeof(o->'description') IS DISTINCT FROM 'string'
      OR length(trim(o->>'key'))=0 OR length(trim(o->>'description'))=0
      OR (o->>'key')=ANY(keys) THEN RETURN false; END IF;
    keys := array_append(keys,o->>'key');
  END LOOP;
  RETURN true;
END $$;
CREATE FUNCTION study.valid_string_array(p_value jsonb) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
 SELECT CASE WHEN jsonb_typeof(p_value)='array' THEN NOT EXISTS
   (SELECT 1 FROM jsonb_array_elements(p_value) e WHERE jsonb_typeof(e)<>'string') ELSE false END
$$;

CREATE FUNCTION study.valid_objective_keys(p_value text[]) RETURNS boolean
LANGUAGE plpgsql IMMUTABLE SET search_path = '' AS $$
DECLARE k text; seen text[] := '{}';
BEGIN
 IF p_value IS NULL THEN RETURN false; END IF;
 FOREACH k IN ARRAY p_value LOOP
  IF k IS NULL OR length(trim(k))=0 OR k=ANY(seen) THEN RETURN false; END IF;
  seen:=array_append(seen,k);
 END LOOP;
 RETURN true;
END $$;
CREATE FUNCTION study.topic_contract_hash(p_title text,p_language text,p_scope text,p_objectives jsonb,
  p_exclusions jsonb,p_depth text,p_normative_context jsonb) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
 SELECT study.hash_json(jsonb_build_object('title',p_title,'language',p_language,'scope',p_scope,
   'objectives',p_objectives,'exclusions',p_exclusions,'depth',p_depth,'normative_context',p_normative_context))
$$;

CREATE TABLE study.topics (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  aliases text[] NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE study.topic_revisions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  topic_id uuid NOT NULL REFERENCES study.topics(id),
  revision_no integer NOT NULL CHECK (revision_no>0),
  title text NOT NULL CHECK (length(trim(title))>0),
  language text NOT NULL DEFAULT 'pt-BR',
  scope text NOT NULL CHECK (length(trim(scope))>0),
  objectives jsonb NOT NULL CHECK (study.valid_objectives(objectives)),
  exclusions jsonb NOT NULL DEFAULT '[]' CHECK (study.valid_string_array(exclusions)),
  depth text NOT NULL CHECK (length(trim(depth))>0),
  normative_context jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(normative_context)='array'),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published')),
  published_seq bigint REFERENCES study.catalog_publications(seq),
  contract_hash text GENERATED ALWAYS AS (study.topic_contract_hash(title,language,scope,objectives,exclusions,depth,normative_context)) STORED,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(topic_id,revision_no), UNIQUE(topic_id,id),
  CHECK ((status='published')=(published_seq IS NOT NULL))
);
CREATE TABLE study.topic_prior_knowledge (
  topic_revision_id uuid NOT NULL REFERENCES study.topic_revisions(id),
  required_topic_revision_id uuid NOT NULL REFERENCES study.topic_revisions(id),
  rationale text NOT NULL,
  PRIMARY KEY(topic_revision_id,required_topic_revision_id),
  CHECK(topic_revision_id<>required_topic_revision_id)
);

CREATE TABLE study.sources (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_key text NOT NULL UNIQUE,
  title text NOT NULL,
  url text,
  kind text NOT NULL CHECK(kind IN ('official_exam','law','textbook','syllabus','author_reference'))
);
CREATE TABLE study.source_revisions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_id uuid NOT NULL REFERENCES study.sources(id),
  revision_no integer NOT NULL CHECK(revision_no>0),
  checksum text NOT NULL,
  locator text NOT NULL,
  reference_date date,
  excerpt text,
  rights_notes text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','published')),
  published_seq bigint REFERENCES study.catalog_publications(seq),
  UNIQUE(source_id,revision_no),
  CHECK ((status='published')=(published_seq IS NOT NULL))
);

CREATE TABLE study.subjects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), slug text NOT NULL UNIQUE,
  title text NOT NULL, kind text NOT NULL CHECK(kind IN ('university','concurso')),
  context jsonb NOT NULL DEFAULT '{}' CHECK(jsonb_typeof(context)='object')
);
CREATE TABLE study.curriculum_releases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  subject_id uuid NOT NULL REFERENCES study.subjects(id),
  revision_no integer NOT NULL CHECK(revision_no>0),
  title text NOT NULL,
  source_revision_id uuid REFERENCES study.source_revisions(id),
  status text NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','published')),
  published_seq bigint REFERENCES study.catalog_publications(seq),
  UNIQUE(subject_id,revision_no), UNIQUE(subject_id,id),
  CHECK ((status='published')=(published_seq IS NOT NULL))
);
CREATE TABLE study.curriculum_nodes (
  release_id uuid NOT NULL REFERENCES study.curriculum_releases(id),
  id uuid NOT NULL DEFAULT gen_random_uuid(), parent_id uuid,
  title text NOT NULL, position integer NOT NULL DEFAULT 0,
  topic_revision_id uuid REFERENCES study.topic_revisions(id),
  PRIMARY KEY(release_id,id),
  FOREIGN KEY(release_id,parent_id) REFERENCES study.curriculum_nodes(release_id,id),
  CHECK(id IS DISTINCT FROM parent_id)
);
CREATE INDEX curriculum_nodes_parent_idx ON study.curriculum_nodes(release_id,parent_id);
CREATE INDEX curriculum_nodes_topic_idx ON study.curriculum_nodes(topic_revision_id,release_id);
CREATE TABLE study.curriculum_prerequisites (
  release_id uuid NOT NULL,
  node_id uuid NOT NULL,
  required_node_id uuid NOT NULL,
  rationale text NOT NULL,
  PRIMARY KEY(release_id,node_id,required_node_id),
  FOREIGN KEY(release_id,node_id) REFERENCES study.curriculum_nodes(release_id,id),
  FOREIGN KEY(release_id,required_node_id) REFERENCES study.curriculum_nodes(release_id,id),
  CHECK(node_id<>required_node_id)
);

CREATE TABLE study.taxonomy_releases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  revision_no integer NOT NULL UNIQUE CHECK(revision_no>0), title text NOT NULL,
  status text NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','published')),
  published_seq bigint REFERENCES study.catalog_publications(seq),
  CHECK ((status='published')=(published_seq IS NOT NULL))
);
CREATE TABLE study.taxonomy_nodes (
  release_id uuid NOT NULL REFERENCES study.taxonomy_releases(id),
  id uuid NOT NULL DEFAULT gen_random_uuid(), parent_id uuid,
  slug text NOT NULL, title text NOT NULL, position integer NOT NULL DEFAULT 0,
  PRIMARY KEY(release_id,id), UNIQUE(release_id,slug),
  FOREIGN KEY(release_id,parent_id) REFERENCES study.taxonomy_nodes(release_id,id),
  CHECK(id IS DISTINCT FROM parent_id)
);
CREATE INDEX taxonomy_nodes_parent_idx ON study.taxonomy_nodes(release_id,parent_id);
CREATE TABLE study.topic_classifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  taxonomy_release_id uuid NOT NULL,
  category_id uuid NOT NULL,
  topic_revision_id uuid NOT NULL REFERENCES study.topic_revisions(id),
  rationale text NOT NULL CHECK(length(trim(rationale))>0),
  valid_from_seq bigint NOT NULL REFERENCES study.catalog_publications(seq),
  valid_to_seq bigint REFERENCES study.catalog_publications(seq),
  FOREIGN KEY(taxonomy_release_id,category_id) REFERENCES study.taxonomy_nodes(release_id,id),
  CHECK(valid_to_seq IS NULL OR valid_to_seq>valid_from_seq)
);
CREATE UNIQUE INDEX classifications_open_idx ON study.topic_classifications(taxonomy_release_id,category_id,topic_revision_id) WHERE valid_to_seq IS NULL;
CREATE INDEX classifications_category_idx ON study.topic_classifications(taxonomy_release_id,category_id,valid_from_seq,valid_to_seq,topic_revision_id);
CREATE INDEX classifications_topic_idx ON study.topic_classifications(topic_revision_id,taxonomy_release_id);

CREATE TABLE study.question_families (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), label text NOT NULL,
  rationale text NOT NULL DEFAULT ''
);
CREATE TABLE study.content_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL CHECK(kind IN ('question','theory')),
  origin text NOT NULL CHECK(origin IN ('ai_generated','official','human_authored','adapted')),
  source_identity text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(kind,source_identity), UNIQUE(id,kind),
  CHECK(origin<>'official' OR (source_identity IS NOT NULL AND length(trim(source_identity))>0))
);
CREATE TABLE study.content_revisions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  item_id uuid NOT NULL,
  kind text NOT NULL,
  revision_no integer NOT NULL CHECK(revision_no>0),
  payload jsonb NOT NULL CHECK(jsonb_typeof(payload)='object'),
  family_id uuid REFERENCES study.question_families(id),
  created_by uuid REFERENCES auth.users(id),
  author_label text NOT NULL,
  generation_metadata jsonb NOT NULL DEFAULT '{}' CHECK(jsonb_typeof(generation_metadata)='object'),
  status text NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','published')),
  published_seq bigint REFERENCES study.catalog_publications(seq),
  payload_hash text GENERATED ALWAYS AS (study.hash_json(payload)) STORED,
  -- Editorial-only text includes the solution; NEVER grant this relation to clients.
  search_text text GENERATED ALWAYS AS (coalesce(payload->>'stem','') || ' ' ||
    coalesce(payload->>'summary','') || ' ' || coalesce(payload->>'body_markdown','') || ' ' ||
    coalesce(payload->>'explanation','')) STORED,
  search_fts tsvector GENERATED ALWAYS AS (to_tsvector('pg_catalog.portuguese'::regconfig,
    coalesce(payload->>'stem','') || ' ' || coalesce(payload->>'summary','') || ' ' ||
    coalesce(payload->>'body_markdown','') || ' ' || coalesce(payload->>'explanation',''))) STORED,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(item_id,kind) REFERENCES study.content_items(id,kind),
  UNIQUE(item_id,revision_no), UNIQUE(item_id,id),
  CHECK(kind='question' OR family_id IS NULL),
  CHECK ((status='published')=(published_seq IS NOT NULL))
);
CREATE INDEX content_fts_idx ON study.content_revisions USING gin(search_fts);
CREATE TABLE study.content_alignments (
  content_revision_id uuid NOT NULL REFERENCES study.content_revisions(id),
  topic_revision_id uuid NOT NULL REFERENCES study.topic_revisions(id),
  role text NOT NULL CHECK(role IN ('primary','assesses','requires','teaches','supports')),
  objective_keys text[] NOT NULL DEFAULT '{}' CHECK(study.valid_objective_keys(objective_keys)),
  PRIMARY KEY(content_revision_id,topic_revision_id,role)
);
CREATE UNIQUE INDEX one_primary_idx ON study.content_alignments(content_revision_id) WHERE role='primary';
CREATE INDEX alignment_topic_idx ON study.content_alignments(topic_revision_id,role,content_revision_id);
CREATE TABLE study.content_sources (
  content_revision_id uuid NOT NULL REFERENCES study.content_revisions(id),
  source_revision_id uuid NOT NULL REFERENCES study.source_revisions(id),
  locator text NOT NULL,
  PRIMARY KEY(content_revision_id,source_revision_id,locator)
);
CREATE TABLE study.library_bindings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  item_id uuid NOT NULL,
  revision_id uuid NOT NULL,
  valid_from_seq bigint NOT NULL REFERENCES study.catalog_publications(seq),
  valid_to_seq bigint REFERENCES study.catalog_publications(seq),
  FOREIGN KEY(item_id,revision_id) REFERENCES study.content_revisions(item_id,id),
  CHECK(valid_to_seq IS NULL OR valid_to_seq>valid_from_seq)
);
CREATE UNIQUE INDEX library_open_idx ON study.library_bindings(item_id) WHERE valid_to_seq IS NULL;
CREATE INDEX library_snapshot_idx ON study.library_bindings(item_id,valid_from_seq,valid_to_seq);
CREATE TABLE study.adoptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  subject_id uuid NOT NULL,
  curriculum_release_id uuid NOT NULL,
  item_id uuid NOT NULL,
  revision_id uuid NOT NULL,
  rationale text NOT NULL,
  valid_from_seq bigint NOT NULL REFERENCES study.catalog_publications(seq),
  valid_to_seq bigint REFERENCES study.catalog_publications(seq),
  FOREIGN KEY(subject_id,curriculum_release_id) REFERENCES study.curriculum_releases(subject_id,id),
  FOREIGN KEY(item_id,revision_id) REFERENCES study.content_revisions(item_id,id),
  UNIQUE(id,curriculum_release_id),
  CHECK(valid_to_seq IS NULL OR valid_to_seq>valid_from_seq)
);
CREATE UNIQUE INDEX adoption_open_idx ON study.adoptions(curriculum_release_id,item_id) WHERE valid_to_seq IS NULL;
CREATE INDEX adoption_snapshot_idx ON study.adoptions(curriculum_release_id,item_id,valid_from_seq,valid_to_seq);
CREATE TABLE study.adoption_placements (
  adoption_id uuid NOT NULL,
  release_id uuid NOT NULL,
  node_id uuid NOT NULL,
  purpose text NOT NULL CHECK(purpose IN ('theory','guided','general','review','diagnostic')),
  PRIMARY KEY(adoption_id,node_id,purpose),
  FOREIGN KEY(adoption_id,release_id) REFERENCES study.adoptions(id,curriculum_release_id),
  FOREIGN KEY(release_id,node_id) REFERENCES study.curriculum_nodes(release_id,id)
);
CREATE TABLE study.validation_receipts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  content_revision_id uuid NOT NULL REFERENCES study.content_revisions(id),
  dependency_hash text NOT NULL,
  validation_mode text NOT NULL CHECK(validation_mode IN ('local_structural')),
  structural_status text NOT NULL CHECK(structural_status='passed'),
  semantic_status text NOT NULL CHECK(semantic_status='not_run'),
  policy_version text NOT NULL DEFAULT 'foundation-v1',
  results jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE study.editorial_outbox (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  catalog_seq bigint NOT NULL REFERENCES study.catalog_publications(seq),
  event_kind text NOT NULL, entity_id uuid NOT NULL,
  payload jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz,
  UNIQUE(catalog_seq,event_kind,entity_id)
);

-- Stable identity rows and sealed receipts cannot be rewritten by ordinary service SQL.
CREATE FUNCTION study._deny_mutation() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN RAISE EXCEPTION 'IMMUTABLE: %',TG_TABLE_NAME USING ERRCODE='55000'; END $$;
CREATE FUNCTION study._draft_insert_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
 IF NEW.status<>'draft' OR NEW.published_seq IS NOT NULL THEN RAISE EXCEPTION 'INSERT_DRAFT_ONLY'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER topic_insert_draft BEFORE INSERT ON study.topic_revisions FOR EACH ROW EXECUTE FUNCTION study._draft_insert_guard();
CREATE TRIGGER source_insert_draft BEFORE INSERT ON study.source_revisions FOR EACH ROW EXECUTE FUNCTION study._draft_insert_guard();
CREATE TRIGGER content_insert_draft BEFORE INSERT ON study.content_revisions FOR EACH ROW EXECUTE FUNCTION study._draft_insert_guard();
CREATE TRIGGER curriculum_insert_draft BEFORE INSERT ON study.curriculum_releases FOR EACH ROW EXECUTE FUNCTION study._draft_insert_guard();
CREATE TRIGGER taxonomy_insert_draft BEFORE INSERT ON study.taxonomy_releases FOR EACH ROW EXECUTE FUNCTION study._draft_insert_guard();

CREATE FUNCTION study._immutable_published() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF OLD.status='published' THEN RAISE EXCEPTION 'IMMUTABLE_PUBLISHED: %',TG_TABLE_NAME USING ERRCODE='55000'; END IF;
  RETURN CASE WHEN TG_OP='DELETE' THEN OLD ELSE NEW END;
END $$;
CREATE TRIGGER topic_revision_sealed BEFORE UPDATE OR DELETE ON study.topic_revisions FOR EACH ROW EXECUTE FUNCTION study._immutable_published();
CREATE TRIGGER source_revision_sealed BEFORE UPDATE OR DELETE ON study.source_revisions FOR EACH ROW EXECUTE FUNCTION study._immutable_published();
CREATE TRIGGER content_revision_sealed BEFORE UPDATE OR DELETE ON study.content_revisions FOR EACH ROW EXECUTE FUNCTION study._immutable_published();
CREATE TRIGGER taxonomy_release_sealed BEFORE UPDATE OR DELETE ON study.taxonomy_releases FOR EACH ROW EXECUTE FUNCTION study._immutable_published();
CREATE TRIGGER curriculum_release_sealed BEFORE UPDATE OR DELETE ON study.curriculum_releases FOR EACH ROW EXECUTE FUNCTION study._immutable_published();
CREATE TRIGGER content_identity_sealed BEFORE UPDATE OR DELETE ON study.content_items FOR EACH ROW EXECUTE FUNCTION study._deny_mutation();
CREATE TRIGGER receipt_sealed BEFORE UPDATE OR DELETE ON study.validation_receipts FOR EACH ROW EXECUTE FUNCTION study._deny_mutation();
CREATE TRIGGER publications_sealed BEFORE UPDATE OR DELETE ON study.catalog_publications FOR EACH ROW EXECUTE FUNCTION study._deny_mutation();

CREATE FUNCTION study._draft_dependency_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE rid uuid; s text;
BEGIN
  IF TG_TABLE_NAME='topic_prior_knowledge' THEN
    rid := CASE WHEN TG_OP='DELETE' THEN OLD.topic_revision_id ELSE NEW.topic_revision_id END;
    SELECT status INTO s FROM study.topic_revisions WHERE id=rid FOR UPDATE;
  ELSE
    rid := CASE WHEN TG_OP='DELETE' THEN OLD.content_revision_id ELSE NEW.content_revision_id END;
    SELECT status INTO s FROM study.content_revisions WHERE id=rid FOR UPDATE;
  END IF;
  IF s IS DISTINCT FROM 'draft' THEN RAISE EXCEPTION 'DEPENDENCIES_SEALED' USING ERRCODE='55000'; END IF;
  -- Prevent reparenting a child away from a published owner on UPDATE.
  IF TG_OP='UPDATE' THEN
    IF TG_TABLE_NAME='topic_prior_knowledge' THEN
      IF OLD.topic_revision_id<>NEW.topic_revision_id THEN RAISE EXCEPTION 'DEPENDENCY_OWNER_IMMUTABLE'; END IF;
    ELSE
      IF OLD.content_revision_id<>NEW.content_revision_id THEN RAISE EXCEPTION 'DEPENDENCY_OWNER_IMMUTABLE'; END IF;
    END IF;
  END IF;
  RETURN CASE WHEN TG_OP='DELETE' THEN OLD ELSE NEW END;
END $$;
CREATE TRIGGER alignment_guard BEFORE INSERT OR UPDATE OR DELETE ON study.content_alignments FOR EACH ROW EXECUTE FUNCTION study._draft_dependency_guard();
CREATE TRIGGER content_source_guard BEFORE INSERT OR UPDATE OR DELETE ON study.content_sources FOR EACH ROW EXECUTE FUNCTION study._draft_dependency_guard();
CREATE TRIGGER prior_knowledge_guard BEFORE INSERT OR UPDATE OR DELETE ON study.topic_prior_knowledge FOR EACH ROW EXECUTE FUNCTION study._draft_dependency_guard();

CREATE FUNCTION study._tree_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE rel uuid; s text; cyclic boolean;
BEGIN
  rel := CASE WHEN TG_OP='DELETE' THEN OLD.release_id ELSE NEW.release_id END;
  IF TG_OP='UPDATE' AND OLD.release_id<>NEW.release_id THEN RAISE EXCEPTION 'TREE_RELEASE_IMMUTABLE'; END IF;
  IF TG_TABLE_NAME='taxonomy_nodes' THEN
    SELECT status INTO s FROM study.taxonomy_releases WHERE id=rel FOR UPDATE;
  ELSE
    SELECT status INTO s FROM study.curriculum_releases WHERE id=rel FOR UPDATE;
  END IF;
  IF s IS DISTINCT FROM 'draft' THEN RAISE EXCEPTION 'TREE_SEALED' USING ERRCODE='55000'; END IF;
  IF TG_OP<>'DELETE' THEN
    IF TG_TABLE_NAME='taxonomy_nodes' THEN
      WITH RECURSIVE parents AS (
        SELECT n.id,n.parent_id FROM study.taxonomy_nodes n WHERE n.release_id=rel AND n.id=NEW.parent_id
        UNION SELECT n.id,n.parent_id FROM study.taxonomy_nodes n JOIN parents p ON n.id=p.parent_id WHERE n.release_id=rel
      ) SELECT EXISTS(SELECT 1 FROM parents WHERE id=NEW.id OR parent_id=NEW.id) INTO cyclic;
    ELSIF TG_TABLE_NAME='curriculum_nodes' THEN
      WITH RECURSIVE parents AS (
        SELECT n.id,n.parent_id FROM study.curriculum_nodes n WHERE n.release_id=rel AND n.id=NEW.parent_id
        UNION SELECT n.id,n.parent_id FROM study.curriculum_nodes n JOIN parents p ON n.id=p.parent_id WHERE n.release_id=rel
      ) SELECT EXISTS(SELECT 1 FROM parents WHERE id=NEW.id OR parent_id=NEW.id) INTO cyclic;
    ELSE
      WITH RECURSIVE requirements AS (
        SELECT p.required_node_id AS id FROM study.curriculum_prerequisites p WHERE p.release_id=rel AND p.node_id=NEW.required_node_id
        UNION SELECT p.required_node_id FROM study.curriculum_prerequisites p JOIN requirements r ON p.node_id=r.id WHERE p.release_id=rel
      ) SELECT EXISTS(SELECT 1 FROM requirements WHERE id=NEW.node_id) INTO cyclic;
    END IF;
    IF cyclic THEN RAISE EXCEPTION 'TREE_CYCLE' USING ERRCODE='23514'; END IF;
  END IF;
  RETURN CASE WHEN TG_OP='DELETE' THEN OLD ELSE NEW END;
END $$;
CREATE TRIGGER taxonomy_tree_guard BEFORE INSERT OR UPDATE OR DELETE ON study.taxonomy_nodes FOR EACH ROW EXECUTE FUNCTION study._tree_guard();
CREATE TRIGGER curriculum_tree_guard BEFORE INSERT OR UPDATE OR DELETE ON study.curriculum_nodes FOR EACH ROW EXECUTE FUNCTION study._tree_guard();
CREATE TRIGGER prerequisite_guard BEFORE INSERT OR UPDATE OR DELETE ON study.curriculum_prerequisites FOR EACH ROW EXECUTE FUNCTION study._tree_guard();

-- Temporal rows may only close an open interval; their historical identity is sealed.
-- Clock lock serializes overlap checks even for concurrent service writers.
CREATE FUNCTION study._temporal_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE overlap_found boolean;
BEGIN
  PERFORM 1 FROM study.catalog_clock WHERE singleton FOR UPDATE;
  IF TG_OP='DELETE' THEN RAISE EXCEPTION 'HISTORICAL_BINDING_IMMUTABLE'; END IF;
  IF TG_OP='UPDATE' THEN
    IF OLD.valid_to_seq IS NOT NULL OR NEW.valid_to_seq IS NULL OR
       (to_jsonb(OLD)-'valid_to_seq') IS DISTINCT FROM (to_jsonb(NEW)-'valid_to_seq') THEN
      RAISE EXCEPTION 'ONLY_CLOSE_OPEN_INTERVAL';
    END IF;
  END IF;
  IF TG_TABLE_NAME='library_bindings' THEN
    SELECT EXISTS(SELECT 1 FROM study.library_bindings b WHERE b.item_id=NEW.item_id AND b.id<>NEW.id
      AND int8range(b.valid_from_seq,b.valid_to_seq,'[)') && int8range(NEW.valid_from_seq,NEW.valid_to_seq,'[)')) INTO overlap_found;
  ELSIF TG_TABLE_NAME='adoptions' THEN
    SELECT EXISTS(SELECT 1 FROM study.adoptions b WHERE b.curriculum_release_id=NEW.curriculum_release_id
      AND b.item_id=NEW.item_id AND b.id<>NEW.id
      AND int8range(b.valid_from_seq,b.valid_to_seq,'[)') && int8range(NEW.valid_from_seq,NEW.valid_to_seq,'[)')) INTO overlap_found;
  ELSE
    SELECT EXISTS(SELECT 1 FROM study.topic_classifications b WHERE b.taxonomy_release_id=NEW.taxonomy_release_id
      AND b.category_id=NEW.category_id AND b.topic_revision_id=NEW.topic_revision_id AND b.id<>NEW.id
      AND int8range(b.valid_from_seq,b.valid_to_seq,'[)') && int8range(NEW.valid_from_seq,NEW.valid_to_seq,'[)')) INTO overlap_found;
  END IF;
  IF overlap_found THEN RAISE EXCEPTION 'TEMPORAL_OVERLAP' USING ERRCODE='23514'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER library_temporal BEFORE INSERT OR UPDATE OR DELETE ON study.library_bindings FOR EACH ROW EXECUTE FUNCTION study._temporal_guard();
CREATE TRIGGER adoption_temporal BEFORE INSERT OR UPDATE OR DELETE ON study.adoptions FOR EACH ROW EXECUTE FUNCTION study._temporal_guard();
CREATE TRIGGER classification_temporal BEFORE INSERT OR UPDATE OR DELETE ON study.topic_classifications FOR EACH ROW EXECUTE FUNCTION study._temporal_guard();

CREATE FUNCTION study.validate_content(p_revision_id uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path = '' AS $$
DECLARE r study.content_revisions%ROWTYPE; p jsonb; o jsonb; ids text[]:='{}'; expected integer; a record; objective text;
BEGIN
  SELECT * INTO STRICT r FROM study.content_revisions WHERE id=p_revision_id;
  p:=r.payload;
  IF r.kind='question' THEN
    IF r.family_id IS NULL THEN RAISE EXCEPTION 'QUESTION_FAMILY_REQUIRED' USING ERRCODE='23514'; END IF;
    IF jsonb_typeof(p->'stem') IS DISTINCT FROM 'string' OR length(trim(p->>'stem'))=0
      OR jsonb_typeof(p->'explanation') IS DISTINCT FROM 'string' OR length(trim(p->>'explanation'))=0
      OR jsonb_typeof(p->'difficulty') IS DISTINCT FROM 'number' OR p->>'difficulty' !~ '^[1-5]$'
      OR jsonb_typeof(p->'difficulty_rationale') IS DISTINCT FROM 'string'
      OR length(trim(p->>'difficulty_rationale'))=0 THEN RAISE EXCEPTION 'INVALID_QUESTION_ENVELOPE' USING ERRCODE='23514'; END IF;
    IF p->>'format'='CE' THEN
      IF jsonb_typeof(p->'correct_boolean') IS DISTINCT FROM 'boolean' OR p ? 'correct_option_id'
        OR (p ? 'options' AND p->'options'<>'[]'::jsonb) THEN RAISE EXCEPTION 'INVALID_CE_KEY' USING ERRCODE='23514'; END IF;
    ELSIF p->>'format' IN ('ABCD','ABCDE') THEN
      expected:=CASE WHEN p->>'format'='ABCD' THEN 4 ELSE 5 END;
      IF jsonb_typeof(p->'options') IS DISTINCT FROM 'array' OR jsonb_array_length(p->'options')<>expected
        OR jsonb_typeof(p->'correct_option_id') IS DISTINCT FROM 'string' OR p ? 'correct_boolean'
        OR jsonb_typeof(p->'distractor_explanations') IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'INVALID_MC_OPTIONS' USING ERRCODE='23514'; END IF;
      FOR o IN SELECT value FROM jsonb_array_elements(p->'options') LOOP
        IF jsonb_typeof(o->'id') IS DISTINCT FROM 'string' OR length(trim(o->>'id'))=0
          OR jsonb_typeof(o->'text') IS DISTINCT FROM 'string' OR length(trim(o->>'text'))=0
          OR (o->>'id')=ANY(ids) THEN RAISE EXCEPTION 'INVALID_OPTION_ID_OR_TEXT' USING ERRCODE='23514'; END IF;
        ids:=array_append(ids,o->>'id');
        IF o->>'id'<>p->>'correct_option_id' AND
          (jsonb_typeof(p->'distractor_explanations'->(o->>'id')) IS DISTINCT FROM 'string'
          OR length(trim(p->'distractor_explanations'->>(o->>'id')))=0) THEN
          RAISE EXCEPTION 'MISSING_DISTRACTOR_EXPLANATION' USING ERRCODE='23514';
        END IF;
      END LOOP;
      IF NOT (p->>'correct_option_id')=ANY(ids) THEN RAISE EXCEPTION 'KEY_NOT_IN_OPTIONS' USING ERRCODE='23514'; END IF;
    ELSE RAISE EXCEPTION 'UNSUPPORTED_QUESTION_FORMAT' USING ERRCODE='23514'; END IF;
    IF (SELECT count(*) FROM study.content_alignments WHERE content_revision_id=r.id AND role='primary')<>1
      OR NOT EXISTS (SELECT 1 FROM study.content_alignments x JOIN study.content_alignments y
        ON y.content_revision_id=x.content_revision_id AND y.topic_revision_id=x.topic_revision_id
        WHERE x.content_revision_id=r.id AND x.role='primary' AND y.role='assesses') THEN
      RAISE EXCEPTION 'QUESTION_REQUIRES_PRIMARY_AND_ASSESSES' USING ERRCODE='23514';
    END IF;
    IF EXISTS(SELECT 1 FROM study.content_alignments WHERE content_revision_id=r.id AND role='teaches') THEN
      RAISE EXCEPTION 'QUESTION_CANNOT_TEACH';
    END IF;
  ELSE
    IF jsonb_typeof(p->'summary') IS DISTINCT FROM 'string' OR length(trim(p->>'summary'))=0
      OR jsonb_typeof(p->'body_markdown') IS DISTINCT FROM 'string' OR length(trim(p->>'body_markdown'))=0
      OR NOT EXISTS(SELECT 1 FROM study.content_alignments WHERE content_revision_id=r.id AND role='teaches')
      OR EXISTS(SELECT 1 FROM study.content_alignments WHERE content_revision_id=r.id AND role IN ('primary','assesses')) THEN
      RAISE EXCEPTION 'INVALID_THEORY_ENVELOPE_OR_ALIGNMENT' USING ERRCODE='23514';
    END IF;
  END IF;
  FOR a IN SELECT x.*,t.status,t.objectives FROM study.content_alignments x
    JOIN study.topic_revisions t ON t.id=x.topic_revision_id WHERE x.content_revision_id=r.id LOOP
    IF a.status<>'published' THEN RAISE EXCEPTION 'TOPIC_NOT_PUBLISHED' USING ERRCODE='23514'; END IF;
    IF a.role IN ('assesses','teaches') AND cardinality(a.objective_keys)=0 THEN
      RAISE EXCEPTION 'ASSESSMENT_OBJECTIVES_REQUIRED' USING ERRCODE='23514'; END IF;
    FOREACH objective IN ARRAY a.objective_keys LOOP
      IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(a.objectives) e WHERE e->>'key'=objective) THEN
        RAISE EXCEPTION 'OBJECTIVE_NOT_IN_TOPIC_CONTRACT' USING ERRCODE='23514';
      END IF;
    END LOOP;
    IF a.role IN ('assesses','teaches') AND NOT EXISTS(SELECT 1 FROM study.topic_classifications c
      JOIN study.taxonomy_releases t ON t.id=c.taxonomy_release_id
      WHERE c.topic_revision_id=a.topic_revision_id AND c.valid_to_seq IS NULL AND t.status='published') THEN
      RAISE EXCEPTION 'TOPIC_UNCLASSIFIED' USING ERRCODE='23514';
    END IF;
  END LOOP;
  IF NOT EXISTS(SELECT 1 FROM study.content_sources WHERE content_revision_id=r.id) THEN
    RAISE EXCEPTION 'CONTENT_SOURCE_REQUIRED' USING ERRCODE='23514';
  END IF;
  IF EXISTS(SELECT 1 FROM study.content_sources x JOIN study.source_revisions s ON s.id=x.source_revision_id
      WHERE x.content_revision_id=r.id AND s.status<>'published') THEN RAISE EXCEPTION 'SOURCE_NOT_PUBLISHED'; END IF;
  IF EXISTS(SELECT 1 FROM study.content_items WHERE id=r.item_id AND origin='official')
    AND NOT EXISTS(SELECT 1 FROM study.content_sources x JOIN study.source_revisions v ON v.id=x.source_revision_id
      JOIN study.sources s ON s.id=v.source_id WHERE x.content_revision_id=r.id AND s.kind='official_exam') THEN
    RAISE EXCEPTION 'OFFICIAL_QUESTION_REQUIRES_EXAM_PROVENANCE';
  END IF;
  RETURN jsonb_build_object('structural_status','passed','semantic_status','not_run','policy','foundation-v1');
END $$;

CREATE FUNCTION study.content_manifest(p_revision_id uuid) RETURNS jsonb
LANGUAGE sql STABLE SET search_path = '' AS $$
 SELECT jsonb_build_object('revision_id',r.id,'item_id',r.item_id,'kind',r.kind,'payload',r.payload,
  'family_id',r.family_id,'origin',i.origin,'source_identity',i.source_identity,
  'author_label',r.author_label,'generation_metadata',r.generation_metadata,
  'alignments',coalesce((SELECT jsonb_agg(jsonb_build_object('topic_revision_id',a.topic_revision_id,
    'contract_hash',t.contract_hash,'role',a.role,'objective_keys',a.objective_keys,
    'classifications',coalesce((SELECT jsonb_agg(jsonb_build_object('taxonomy_release_id',c.taxonomy_release_id,
      'category_id',c.category_id,'valid_from_seq',c.valid_from_seq) ORDER BY c.taxonomy_release_id,c.category_id)
      FROM study.topic_classifications c WHERE c.topic_revision_id=t.id AND c.valid_to_seq IS NULL),'[]'::jsonb),
    'prior_knowledge',coalesce((SELECT jsonb_agg(p.required_topic_revision_id ORDER BY p.required_topic_revision_id)
      FROM study.topic_prior_knowledge p WHERE p.topic_revision_id=t.id),'[]'::jsonb)) ORDER BY a.topic_revision_id,a.role)
    FROM study.content_alignments a JOIN study.topic_revisions t ON t.id=a.topic_revision_id
    WHERE a.content_revision_id=r.id),'[]'::jsonb),
  'sources',coalesce((SELECT jsonb_agg(jsonb_build_object('source_revision_id',s.id,'checksum',s.checksum,
    'locator',x.locator) ORDER BY s.id,x.locator) FROM study.content_sources x JOIN study.source_revisions s ON s.id=x.source_revision_id
    WHERE x.content_revision_id=r.id),'[]'::jsonb))
 FROM study.content_revisions r JOIN study.content_items i ON i.id=r.item_id WHERE r.id=p_revision_id
$$;
CREATE FUNCTION study.record_local_validation(p_revision_id uuid) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE receipt uuid; result jsonb;
BEGIN
  IF current_setting('study.environment',true) IS DISTINCT FROM 'local' THEN RAISE EXCEPTION 'LOCAL_VALIDATION_ONLY'; END IF;
  PERFORM 1 FROM study.content_revisions WHERE id=p_revision_id FOR UPDATE;
  result:=study.validate_content(p_revision_id);
  INSERT INTO study.validation_receipts(content_revision_id,dependency_hash,validation_mode,structural_status,semantic_status,results)
    VALUES(p_revision_id,study.hash_json(study.content_manifest(p_revision_id)),'local_structural','passed','not_run',result)
    RETURNING id INTO receipt;
  RETURN receipt;
END $$;

CREATE FUNCTION study.publish_topic_revision(p_revision_id uuid) RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE r study.topic_revisions%ROWTYPE; n bigint;
BEGIN
  SELECT * INTO STRICT r FROM study.topic_revisions WHERE id=p_revision_id FOR UPDATE;
  IF r.status='published' THEN RETURN r.published_seq; END IF;
  IF EXISTS(SELECT 1 FROM study.topic_prior_knowledge p JOIN study.topic_revisions t ON t.id=p.required_topic_revision_id
    WHERE p.topic_revision_id=r.id AND t.status<>'published') THEN RAISE EXCEPTION 'PRIOR_TOPIC_NOT_PUBLISHED'; END IF;
  n:=study._advance_clock('topic.publish',r.id);
  UPDATE study.topic_revisions SET status='published',published_seq=n WHERE id=r.id;
  RETURN n;
END $$;
CREATE FUNCTION study.publish_source_revision(p_revision_id uuid) RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE r study.source_revisions%ROWTYPE; n bigint;
BEGIN
  SELECT * INTO STRICT r FROM study.source_revisions WHERE id=p_revision_id FOR UPDATE;
  IF r.status='published' THEN RETURN r.published_seq; END IF;
  n:=study._advance_clock('source.publish',r.id);
  UPDATE study.source_revisions SET status='published',published_seq=n WHERE id=r.id;
  RETURN n;
END $$;
CREATE FUNCTION study.publish_taxonomy_release(p_release_id uuid) RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE r study.taxonomy_releases%ROWTYPE; n bigint;
BEGIN
  SELECT * INTO STRICT r FROM study.taxonomy_releases WHERE id=p_release_id FOR UPDATE;
  IF r.status='published' THEN RETURN r.published_seq; END IF;
  IF NOT EXISTS(SELECT 1 FROM study.taxonomy_nodes WHERE release_id=r.id AND parent_id IS NULL) THEN RAISE EXCEPTION 'TREE_ROOT_REQUIRED'; END IF;
  n:=study._advance_clock('taxonomy.publish',r.id);
  UPDATE study.taxonomy_releases SET status='published',published_seq=n WHERE id=r.id;
  RETURN n;
END $$;
CREATE FUNCTION study.publish_curriculum_release(p_release_id uuid) RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE r study.curriculum_releases%ROWTYPE; n bigint;
BEGIN
  SELECT * INTO STRICT r FROM study.curriculum_releases WHERE id=p_release_id FOR UPDATE;
  IF r.status='published' THEN RETURN r.published_seq; END IF;
  IF NOT EXISTS(SELECT 1 FROM study.curriculum_nodes WHERE release_id=r.id AND parent_id IS NULL) THEN RAISE EXCEPTION 'TREE_ROOT_REQUIRED'; END IF;
  IF EXISTS(SELECT 1 FROM study.curriculum_nodes x JOIN study.topic_revisions t ON t.id=x.topic_revision_id
    WHERE x.release_id=r.id AND t.status<>'published') THEN RAISE EXCEPTION 'TOPIC_NOT_PUBLISHED'; END IF;
  IF r.source_revision_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM study.source_revisions WHERE id=r.source_revision_id AND status='published') THEN
    RAISE EXCEPTION 'CURRICULUM_SOURCE_NOT_PUBLISHED';
  END IF;
  n:=study._advance_clock('curriculum.publish',r.id);
  UPDATE study.curriculum_releases SET status='published',published_seq=n WHERE id=r.id;
  RETURN n;
END $$;
CREATE FUNCTION study.classify_topic(p_taxonomy_release_id uuid,p_category_id uuid,p_topic_revision_id uuid,p_rationale text) RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE n bigint;
BEGIN
  PERFORM 1 FROM study.catalog_clock WHERE singleton FOR UPDATE;
  IF NOT EXISTS(SELECT 1 FROM study.taxonomy_releases WHERE id=p_taxonomy_release_id AND status='published')
    OR NOT EXISTS(SELECT 1 FROM study.topic_revisions WHERE id=p_topic_revision_id AND status='published') THEN RAISE EXCEPTION 'CLASSIFICATION_DEPENDENCY_UNPUBLISHED'; END IF;
  SELECT valid_from_seq INTO n FROM study.topic_classifications WHERE taxonomy_release_id=p_taxonomy_release_id
    AND category_id=p_category_id AND topic_revision_id=p_topic_revision_id AND valid_to_seq IS NULL;
  IF FOUND THEN RETURN n; END IF;
  n:=study._advance_clock('topic.classify',p_topic_revision_id);
  INSERT INTO study.topic_classifications(taxonomy_release_id,category_id,topic_revision_id,rationale,valid_from_seq)
    VALUES(p_taxonomy_release_id,p_category_id,p_topic_revision_id,p_rationale,n);
  RETURN n;
END $$;

CREATE FUNCTION study.publish_content_revision(p_revision_id uuid,p_receipt_id uuid,
  p_expected_library_revision_id uuid,p_idempotency_key text) RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE r study.content_revisions%ROWTYPE; receipt study.validation_receipts%ROWTYPE;
  n bigint; old_head uuid; h text; prior study.catalog_publications%ROWTYPE;
BEGIN
  IF length(trim(p_idempotency_key))=0 OR p_idempotency_key IS NULL THEN RAISE EXCEPTION 'IDEMPOTENCY_KEY_REQUIRED'; END IF;
  PERFORM 1 FROM study.catalog_clock WHERE singleton FOR UPDATE;
  h:=study.hash_json(jsonb_build_object('revision_id',p_revision_id,'receipt_id',p_receipt_id,'expected_head',p_expected_library_revision_id));
  SELECT * INTO prior FROM study.catalog_publications WHERE idempotency_key=p_idempotency_key;
  IF FOUND THEN
    IF prior.request_hash<>h THEN RAISE EXCEPTION 'IDEMPOTENCY_CONFLICT'; END IF;
    RETURN prior.seq;
  END IF;
  SELECT * INTO STRICT r FROM study.content_revisions WHERE id=p_revision_id FOR UPDATE;
  IF r.status<>'draft' THEN RAISE EXCEPTION 'REVISION_NOT_DRAFT'; END IF;
  SELECT * INTO STRICT receipt FROM study.validation_receipts WHERE id=p_receipt_id;
  IF receipt.content_revision_id<>r.id OR receipt.dependency_hash<>study.hash_json(study.content_manifest(r.id)) THEN
    RAISE EXCEPTION 'VALIDATION_RECEIPT_STALE';
  END IF;
  IF receipt.validation_mode='local_structural' AND current_setting('study.environment',true) IS DISTINCT FROM 'local' THEN
    RAISE EXCEPTION 'LOCAL_RECEIPT_NOT_PRODUCTION_VALIDATION';
  END IF;
  PERFORM study.validate_content(r.id);
  SELECT revision_id INTO old_head FROM study.library_bindings WHERE item_id=r.item_id AND valid_to_seq IS NULL;
  IF old_head IS DISTINCT FROM p_expected_library_revision_id THEN RAISE EXCEPTION 'LIBRARY_HEAD_CONFLICT' USING ERRCODE='40001'; END IF;
  n:=study._advance_clock('content.publish',r.id,p_idempotency_key,h);
  UPDATE study.content_revisions SET status='published',published_seq=n WHERE id=r.id;
  UPDATE study.library_bindings SET valid_to_seq=n WHERE item_id=r.item_id AND valid_to_seq IS NULL;
  INSERT INTO study.library_bindings(item_id,revision_id,valid_from_seq) VALUES(r.item_id,r.id,n);
  INSERT INTO study.editorial_outbox(catalog_seq,event_kind,entity_id,payload)
    VALUES(n,'content.index',r.id,jsonb_build_object('payload_hash',r.payload_hash));
  RETURN n;
END $$;

CREATE FUNCTION study.adopt_content(p_release_id uuid,p_revision_id uuid,p_placements jsonb,
  p_rationale text,p_expected_revision_id uuid DEFAULT NULL) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE r study.content_revisions%ROWTYPE; rel study.curriculum_releases%ROWTYPE;
  old_revision uuid; b uuid; n bigint; x jsonb; node_topic uuid;
BEGIN
  PERFORM 1 FROM study.catalog_clock WHERE singleton FOR UPDATE;
  SELECT * INTO STRICT rel FROM study.curriculum_releases WHERE id=p_release_id;
  SELECT * INTO STRICT r FROM study.content_revisions WHERE id=p_revision_id;
  IF rel.status<>'published' OR r.status<>'published' THEN RAISE EXCEPTION 'ADOPTION_DEPENDENCY_UNPUBLISHED'; END IF;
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
CREATE TRIGGER adoption_placement_no_change BEFORE UPDATE OR DELETE ON study.adoption_placements FOR EACH ROW EXECUTE FUNCTION study._deny_mutation();

-- Internal backend inventory functions: no bodies/answers, exact distinct identity.
-- The future MCP must wrap these with scope authorization and signed keyset cursors.
CREATE FUNCTION study._assert_snapshot(p_seq bigint) RETURNS void LANGUAGE plpgsql STABLE SET search_path = '' AS $$
BEGIN
 IF p_seq IS NULL OR p_seq<0 OR p_seq>(SELECT committed_seq FROM study.catalog_clock WHERE singleton) THEN
  RAISE EXCEPTION 'INVALID_CATALOG_SNAPSHOT';
 END IF;
END $$;
CREATE FUNCTION study.list_topic_content(p_topic_revision_id uuid,p_seq bigint,p_kind text DEFAULT 'question',p_role text DEFAULT 'assesses')
RETURNS TABLE(item_id uuid,revision_id uuid,family_id uuid,initial_difficulty integer)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
 PERFORM study._assert_snapshot(p_seq);
 IF p_kind NOT IN ('question','theory') OR p_role NOT IN ('primary','assesses','requires','teaches','supports')
    OR p_kind IS NULL OR p_role IS NULL THEN RAISE EXCEPTION 'INVALID_INVENTORY_FILTER'; END IF;
 IF NOT EXISTS(SELECT 1 FROM study.topic_revisions WHERE id=p_topic_revision_id AND status='published' AND published_seq<=p_seq) THEN
    RAISE EXCEPTION 'TOPIC_NOT_IN_SNAPSHOT'; END IF;
 RETURN QUERY SELECT r.item_id,r.id,r.family_id,CASE WHEN r.kind='question' THEN (r.payload->>'difficulty')::integer END
  FROM study.library_bindings b JOIN study.content_revisions r ON r.id=b.revision_id
  WHERE b.valid_from_seq<=p_seq AND (b.valid_to_seq IS NULL OR p_seq<b.valid_to_seq)
  AND r.kind=p_kind AND EXISTS(SELECT 1 FROM study.content_alignments a WHERE a.content_revision_id=r.id
    AND a.topic_revision_id=p_topic_revision_id AND a.role=p_role)
  ORDER BY r.item_id;
END $$;
CREATE FUNCTION study.list_category_content(p_taxonomy_release_id uuid,p_category_id uuid,p_seq bigint,
  p_include_descendants boolean DEFAULT true,p_kind text DEFAULT 'question',p_role text DEFAULT 'assesses')
RETURNS TABLE(item_id uuid,revision_id uuid,family_id uuid,initial_difficulty integer)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
 PERFORM study._assert_snapshot(p_seq);
 IF p_kind NOT IN ('question','theory') OR p_role NOT IN ('primary','assesses','requires','teaches','supports')
    OR p_kind IS NULL OR p_role IS NULL OR p_include_descendants IS NULL THEN RAISE EXCEPTION 'INVALID_INVENTORY_FILTER'; END IF;
 IF NOT EXISTS(SELECT 1 FROM study.taxonomy_releases WHERE id=p_taxonomy_release_id AND status='published' AND published_seq<=p_seq)
  OR NOT EXISTS(SELECT 1 FROM study.taxonomy_nodes WHERE release_id=p_taxonomy_release_id AND id=p_category_id) THEN RAISE EXCEPTION 'TAXONOMY_NOT_IN_SNAPSHOT'; END IF;
 RETURN QUERY WITH RECURSIVE cats AS (
  SELECT t.id FROM study.taxonomy_nodes t WHERE t.release_id=p_taxonomy_release_id AND t.id=p_category_id
  UNION ALL SELECT t.id FROM study.taxonomy_nodes t JOIN cats c ON t.parent_id=c.id
   WHERE t.release_id=p_taxonomy_release_id AND p_include_descendants
 ) SELECT r.item_id,r.id,r.family_id,CASE WHEN r.kind='question' THEN (r.payload->>'difficulty')::integer END
 FROM study.library_bindings b JOIN study.content_revisions r ON r.id=b.revision_id
 WHERE b.valid_from_seq<=p_seq AND (b.valid_to_seq IS NULL OR p_seq<b.valid_to_seq) AND r.kind=p_kind
 AND EXISTS(SELECT 1 FROM study.content_alignments a JOIN study.topic_classifications c ON c.topic_revision_id=a.topic_revision_id
  WHERE a.content_revision_id=r.id AND a.role=p_role AND c.taxonomy_release_id=p_taxonomy_release_id
    AND c.category_id IN (SELECT id FROM cats) AND c.valid_from_seq<=p_seq AND (c.valid_to_seq IS NULL OR p_seq<c.valid_to_seq))
 ORDER BY r.item_id;
END $$;
CREATE VIEW study.current_topic_coverage AS
 SELECT t.id AS topic_revision_id,t.topic_id,t.title,
  count(DISTINCT q.item_id) FILTER(WHERE a.role='assesses') AS eligible_questions,
  count(DISTINCT q.family_id) FILTER(WHERE a.role='assesses') AS distinct_families,
  greatest(20-count(DISTINCT q.item_id) FILTER(WHERE a.role='assesses'),0) AS question_deficit,
  count(DISTINCT q.item_id) FILTER(WHERE a.role='teaches') AS theory_sections
 FROM study.topic_revisions t LEFT JOIN study.content_alignments a ON a.topic_revision_id=t.id
 LEFT JOIN (SELECT r.* FROM study.content_revisions r JOIN study.library_bindings b ON b.revision_id=r.id WHERE b.valid_to_seq IS NULL) q
 ON q.id=a.content_revision_id WHERE t.status='published' GROUP BY t.id;

-- Service SQL may stage drafts, but publication metadata is function-owned.
-- FORCE RLS is deliberately absent: service_role is trusted backend infrastructure.
DO $$ DECLARE t record; BEGIN
 FOR t IN SELECT tablename FROM pg_tables WHERE schemaname='study' LOOP
  EXECUTE format('ALTER TABLE study.%I ENABLE ROW LEVEL SECURITY',t.tablename);
 END LOOP;
END $$;
REVOKE ALL ON ALL TABLES IN SCHEMA study FROM PUBLIC,anon,authenticated;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA study FROM PUBLIC,anon,authenticated;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA study FROM PUBLIC,anon,authenticated;
GRANT SELECT ON ALL TABLES IN SCHEMA study TO service_role;
GRANT SELECT ON ALL SEQUENCES IN SCHEMA study TO service_role;
GRANT INSERT ON study.topics,study.topic_revisions,study.topic_prior_knowledge,study.sources,
 study.source_revisions,study.subjects,study.curriculum_releases,study.curriculum_nodes,
 study.curriculum_prerequisites,study.taxonomy_releases,study.taxonomy_nodes,
 study.question_families,study.content_items,study.content_revisions,study.content_alignments,study.content_sources TO service_role;
GRANT UPDATE ON study.curriculum_nodes,study.curriculum_prerequisites,study.taxonomy_nodes,
 study.content_alignments,study.content_sources,study.topic_prior_knowledge TO service_role;
GRANT UPDATE(title,language,scope,objectives,exclusions,depth,normative_context) ON study.topic_revisions TO service_role;
GRANT UPDATE(checksum,locator,reference_date,excerpt,rights_notes) ON study.source_revisions TO service_role;
GRANT UPDATE(payload,family_id,author_label,generation_metadata) ON study.content_revisions TO service_role;
GRANT UPDATE(title,source_revision_id) ON study.curriculum_releases TO service_role;
GRANT UPDATE(title) ON study.taxonomy_releases TO service_role;
GRANT UPDATE(processed_at) ON study.editorial_outbox TO service_role;
GRANT DELETE ON study.curriculum_nodes,study.curriculum_prerequisites,study.taxonomy_nodes,
 study.content_alignments,study.content_sources,study.topic_prior_knowledge TO service_role;
GRANT EXECUTE ON FUNCTION study.hash_json(jsonb),study.topic_contract_hash(text,text,text,jsonb,jsonb,text,jsonb),study.valid_objectives(jsonb),study.valid_string_array(jsonb),study.valid_objective_keys(text[]),
 study.validate_content(uuid),study.content_manifest(uuid),study.record_local_validation(uuid),
 study.publish_topic_revision(uuid),study.publish_source_revision(uuid),study.publish_taxonomy_release(uuid),
 study.publish_curriculum_release(uuid),study.classify_topic(uuid,uuid,uuid,text),
 study.publish_content_revision(uuid,uuid,uuid,text),study.adopt_content(uuid,uuid,jsonb,text,uuid),
 study.list_topic_content(uuid,bigint,text,text),study.list_category_content(uuid,uuid,bigint,boolean,text,text) TO service_role;
COMMENT ON SCHEMA study IS 'Nofluxo dos Estudos: backend-only local content foundation; no client grants, API validation or MCP transport implemented.';
COMMIT;
