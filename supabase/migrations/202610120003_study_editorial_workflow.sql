-- Editorial workflow persistence. Private schema; no browser/RPC endpoint.
-- Runtime target enrollment is deliberately empty until verified local bootstrap.
BEGIN;
CREATE TABLE study.editorial_runtime (
  singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
  environment text NOT NULL CHECK(environment='local'),
  project_id text NOT NULL CHECK(project_id='nofluxo-studies-local-20261012')
);
CREATE TABLE study.editorial_keys (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  secret_hash text NOT NULL UNIQUE CHECK(secret_hash ~ '^[a-f0-9]{64}$'),
  label text NOT NULL,
  subject_ids uuid[] NOT NULL CHECK(cardinality(subject_ids)>0),
  capabilities text[] NOT NULL CHECK(capabilities <@ ARRAY['read','read_library','stage','validate','publish','shared_write','official_import']),
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE study.subject_heads (
  subject_id uuid PRIMARY KEY REFERENCES study.subjects(id),
  release_id uuid NOT NULL UNIQUE,
  FOREIGN KEY(subject_id,release_id) REFERENCES study.curriculum_releases(subject_id,id)
);
INSERT INTO study.subject_heads(subject_id,release_id)
SELECT DISTINCT ON(subject_id) subject_id,id FROM study.curriculum_releases
WHERE status='published' ORDER BY subject_id,revision_no DESC;
CREATE TABLE study.editorial_item_owners (
  item_id uuid PRIMARY KEY REFERENCES study.content_items(id),
  subject_id uuid NOT NULL REFERENCES study.subjects(id)
);
INSERT INTO study.editorial_item_owners(item_id,subject_id)
SELECT item_id,(array_agg(DISTINCT subject_id))[1] FROM study.adoptions
WHERE valid_to_seq IS NULL GROUP BY item_id HAVING count(DISTINCT subject_id)=1;

CREATE TABLE study.editorial_batches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  key_id uuid NOT NULL REFERENCES study.editorial_keys(id),
  subject_id uuid NOT NULL REFERENCES study.subjects(id),
  idempotency_key text NOT NULL CHECK(length(idempotency_key) BETWEEN 1 AND 200),
  manifest jsonb NOT NULL,
  manifest_hash text NOT NULL CHECK(manifest_hash ~ '^[a-f0-9]{64}$'),
  version integer NOT NULL DEFAULT 1 CHECK(version>0),
  status text NOT NULL DEFAULT 'staged' CHECK(status IN ('staged','validated','published')),
  receipt_id uuid,
  result jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(key_id,idempotency_key),
  CHECK((status='published')=(result IS NOT NULL))
);
CREATE INDEX editorial_batches_subject_idx ON study.editorial_batches(subject_id,status);
CREATE TABLE study.editorial_receipts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_id uuid NOT NULL REFERENCES study.editorial_batches(id),
  batch_version integer NOT NULL,
  packet_hash text NOT NULL CHECK(packet_hash ~ '^[a-f0-9]{64}$'),
  provider text NOT NULL,
  model text NOT NULL,
  policy_version text NOT NULL,
  mode text NOT NULL CHECK(mode IN ('local_test','semantic')),
  decision text NOT NULL CHECK(decision IN ('pass','fail','uncertain')),
  results jsonb NOT NULL,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE study.editorial_batches ADD FOREIGN KEY(receipt_id) REFERENCES study.editorial_receipts(id);
CREATE TRIGGER editorial_receipt_sealed BEFORE UPDATE OR DELETE ON study.editorial_receipts
FOR EACH ROW EXECUTE FUNCTION study._deny_mutation();
CREATE FUNCTION study._editorial_batch_guard() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
  IF OLD.status='published' THEN RAISE EXCEPTION 'PUBLISHED_BATCH_IMMUTABLE'; END IF;
  IF NEW.key_id<>OLD.key_id OR NEW.subject_id<>OLD.subject_id OR NEW.idempotency_key<>OLD.idempotency_key THEN
    RAISE EXCEPTION 'BATCH_IDENTITY_IMMUTABLE';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER editorial_batch_sealed BEFORE UPDATE ON study.editorial_batches
FOR EACH ROW EXECUTE FUNCTION study._editorial_batch_guard();

ALTER TABLE study.source_revisions ADD COLUMN checksum_kind text NOT NULL DEFAULT 'legacy_metadata'
CHECK(checksum_kind IN ('legacy_metadata','excerpt_utf8_sha256'));
ALTER TABLE study.source_revisions ADD CONSTRAINT source_excerpt_integrity CHECK(
 checksum_kind<>'excerpt_utf8_sha256' OR
 (excerpt IS NOT NULL AND length(trim(excerpt))>0 AND
 checksum=encode(sha256(convert_to(excerpt,'UTF8')),'hex'))
);
CREATE TABLE study.editorial_publication_modes (
  revision_id uuid PRIMARY KEY REFERENCES study.content_revisions(id),
  batch_id uuid NOT NULL REFERENCES study.editorial_batches(id),
  mode text NOT NULL CHECK(mode IN ('local_test','semantic')),
  receipt_id uuid NOT NULL REFERENCES study.editorial_receipts(id)
);
CREATE TRIGGER editorial_publication_mode_sealed BEFORE UPDATE OR DELETE ON study.editorial_publication_modes
FOR EACH ROW EXECUTE FUNCTION study._deny_mutation();
CREATE TABLE study.validation_budget (
  singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
  monthly_limit_microusd bigint NOT NULL DEFAULT 50000000 CHECK(monthly_limit_microusd BETWEEN 0 AND 50000000)
);
INSERT INTO study.validation_budget(singleton) VALUES(true);
CREATE TABLE study.validation_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_id uuid NOT NULL REFERENCES study.editorial_batches(id),
  batch_version integer NOT NULL,
  packet_hash text NOT NULL,
  provider text NOT NULL, model text NOT NULL,
  month_utc date NOT NULL,
  reserved_microusd bigint NOT NULL CHECK(reserved_microusd>=0),
  actual_microusd bigint CHECK(actual_microusd>=0),
  status text NOT NULL CHECK(status IN ('inflight','settled','unknown')),
  created_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz
);
CREATE INDEX validation_jobs_budget_idx ON study.validation_jobs(month_utc,status);
CREATE UNIQUE INDEX validation_job_inflight_idx ON study.validation_jobs(batch_id)
WHERE status='inflight';
-- Unknown requests retain their entire reservation, including across month changes.
-- No automatic retry/release of spend reservations.
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['editorial_runtime','editorial_keys','subject_heads','editorial_item_owners',
  'editorial_batches','editorial_receipts','editorial_publication_modes','validation_budget','validation_jobs'] LOOP
  EXECUTE format('ALTER TABLE study.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('REVOKE ALL ON study.%I FROM PUBLIC,anon,authenticated',t);
  EXECUTE format('GRANT ALL ON study.%I TO service_role',t);
 END LOOP;
END $$;
REVOKE ALL ON FUNCTION study._editorial_batch_guard() FROM PUBLIC,anon,authenticated;
COMMIT;
