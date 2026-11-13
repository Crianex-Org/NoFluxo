BEGIN;
CREATE TABLE study.search_profile(id text PRIMARY KEY,provider text NOT NULL,model text NOT NULL,dimensions integer NOT NULL,template text NOT NULL,price_micro_per_token numeric NOT NULL,monthly_cap_microusd bigint NOT NULL CHECK(monthly_cap_microusd>=0));
INSERT INTO study.search_profile VALUES('voyage-4-512-v1','voyage','voyage-4',512,'editorial-summary-v1',0.06,500000);
CREATE TABLE study.search_documents(kind text NOT NULL CHECK(kind IN('topic','question','theory')),revision_id uuid NOT NULL,document text NOT NULL CHECK(length(document)<=8000),text_hash text NOT NULL CHECK(length(text_hash)=64),fts tsvector GENERATED ALWAYS AS(to_tsvector('pg_catalog.portuguese'::regconfig,document)) STORED,PRIMARY KEY(kind,revision_id));
CREATE INDEX study_search_fts ON study.search_documents USING gin(fts);
-- pgvector may live in `public` (hosted NoFluxo) or `extensions` (local Supabase stack).
-- The extension is never relocated: the column type follows the installed schema.
DO $$
DECLARE s name;
BEGIN
  SELECT n.nspname INTO s FROM pg_extension e JOIN pg_namespace n ON n.oid=e.extnamespace WHERE e.extname='vector';
  IF s IS NULL THEN CREATE EXTENSION vector WITH SCHEMA extensions; s:='extensions'; END IF;
  IF s NOT IN ('public','extensions') THEN RAISE EXCEPTION 'UNSUPPORTED_VECTOR_SCHEMA %',s; END IF;
  EXECUTE format('CREATE TABLE study.search_vectors(profile_id text NOT NULL REFERENCES study.search_profile(id),'
    'input_type text NOT NULL CHECK(input_type IN(''document'',''query'')),text_hash text NOT NULL,'
    'embedding %I.vector(512) NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),'
    'PRIMARY KEY(profile_id,input_type,text_hash))',s);
  EXECUTE format('CREATE INDEX study_search_hnsw ON study.search_vectors USING hnsw(embedding %I.vector_cosine_ops)',s);
END $$;
CREATE TABLE study.search_jobs(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),profile_id text NOT NULL REFERENCES study.search_profile(id),input_type text NOT NULL CHECK(input_type IN('document','query')),text_hash text NOT NULL,input text NOT NULL CHECK(length(input)<=8000),status text NOT NULL CHECK(status IN('pending','inflight','settled','unknown')),reserved_microusd bigint NOT NULL DEFAULT 0 CHECK(reserved_microusd>=0),actual_tokens bigint,actual_microusd bigint,created_at timestamptz NOT NULL DEFAULT now(),finished_at timestamptz,UNIQUE(profile_id,input_type,text_hash));
CREATE INDEX study_search_jobs_pending ON study.search_jobs(created_at) WHERE status='pending';
CREATE INDEX study_search_jobs_budget ON study.search_jobs(created_at,status);
-- Transactional lexical projection and durable provider queue. Publication never calls a provider.
CREATE FUNCTION study.refresh_search_documents() RETURNS void LANGUAGE plpgsql SET search_path='' AS $$ BEGIN
 INSERT INTO study.search_documents(kind,revision_id,document,text_hash)
 SELECT kind,id,doc,encode(extensions.digest(doc,'sha256'),'hex') FROM(
 SELECT 'topic'::text kind,t.id,left(t.title||E'\n'||t.scope||E'\n'||t.depth||E'\n'||t.objectives::text||E'\n'||t.exclusions::text,8000) doc
 FROM study.topic_revisions t WHERE t.status='published' AND NOT EXISTS(SELECT 1 FROM study.search_documents d WHERE d.kind='topic' AND d.revision_id=t.id)
 UNION ALL SELECT r.kind,r.id,left(coalesce(r.payload->>'stem','')||E'\n'||coalesce(r.payload->>'summary','')||E'\n'||coalesce(r.payload->>'body_markdown','')||E'\n'||coalesce(r.payload->>'explanation',''),8000)
 FROM study.content_revisions r WHERE r.status='published' AND NOT EXISTS(SELECT 1 FROM study.search_documents d WHERE d.kind=r.kind AND d.revision_id=r.id)) d
 ON CONFLICT(kind,revision_id) DO UPDATE SET document=excluded.document,text_hash=excluded.text_hash WHERE search_documents.text_hash<>excluded.text_hash;
 WITH current_revisions AS MATERIALIZED(
 SELECT a.revision_id FROM study.subject_heads h CROSS JOIN LATERAL study.resolve_adoptions(h.release_id) a
 UNION SELECT n.topic_revision_id FROM study.subject_heads h JOIN study.curriculum_nodes n ON n.release_id=h.release_id WHERE n.topic_revision_id IS NOT NULL)
 INSERT INTO study.search_jobs(profile_id,input_type,text_hash,input,status)
 SELECT 'voyage-4-512-v1','document',d.text_hash,d.document,'pending' FROM study.search_documents d JOIN current_revisions v ON v.revision_id=d.revision_id
 ON CONFLICT(profile_id,input_type,text_hash) DO NOTHING;
 END $$;
CREATE FUNCTION study._search_on_head() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$ BEGIN PERFORM study.refresh_search_documents();RETURN NEW;END $$;
CREATE TRIGGER study_search_publication AFTER INSERT OR UPDATE ON study.subject_heads FOR EACH STATEMENT EXECUTE FUNCTION study._search_on_head();
SELECT study.refresh_search_documents();
DO $$ DECLARE t text;BEGIN FOREACH t IN ARRAY ARRAY['search_profile','search_documents','search_vectors','search_jobs'] LOOP EXECUTE format('ALTER TABLE study.%I ENABLE ROW LEVEL SECURITY',t);EXECUTE format('REVOKE ALL ON study.%I FROM PUBLIC,anon,authenticated',t);EXECUTE format('GRANT ALL ON study.%I TO service_role',t);END LOOP;END $$;
REVOKE ALL ON FUNCTION study.refresh_search_documents(),study._search_on_head() FROM PUBLIC,anon,authenticated;
COMMIT;
