-- Local learner event ledger and reconstructable projections. Auth remains backend-owned.
BEGIN;
CREATE TABLE study.learner_sessions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES auth.users(id),
 subject_id uuid NOT NULL REFERENCES study.subjects(id), release_id uuid NOT NULL REFERENCES study.curriculum_releases(id),
 topic_revision_id uuid REFERENCES study.topic_revisions(id),
 mode text NOT NULL CHECK(mode IN ('practice','diagnostic','general','review')),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(), UNIQUE(id,user_id),
 CHECK((mode IN ('practice','diagnostic'))=(topic_revision_id IS NOT NULL))
);
CREATE INDEX learner_sessions_user_idx ON study.learner_sessions(user_id,subject_id,created_at);
CREATE TABLE study.learner_slots (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),session_id uuid NOT NULL REFERENCES study.learner_sessions(id),
 position integer NOT NULL CHECK(position BETWEEN 0 AND 9),item_id uuid NOT NULL,
 revision_id uuid NOT NULL,topic_revision_id uuid NOT NULL REFERENCES study.topic_revisions(id),
 evidence_hash text NOT NULL CHECK(length(evidence_hash)=64),
 FOREIGN KEY(item_id,revision_id) REFERENCES study.content_revisions(item_id,id),
 UNIQUE(session_id,position),UNIQUE(id,session_id)
);
CREATE TABLE study.learner_attempts (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),event_id uuid NOT NULL UNIQUE,
 user_id uuid NOT NULL REFERENCES auth.users(id),session_id uuid NOT NULL,slot_id uuid NOT NULL UNIQUE,
 request_hash text NOT NULL CHECK(length(request_hash)=64),answer jsonb NOT NULL,
 client_answered_at timestamptz NOT NULL,accepted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 accepted_seq bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
 correct boolean NOT NULL,stale_at_accept boolean NOT NULL,ack jsonb NOT NULL,
 FOREIGN KEY(session_id,user_id) REFERENCES study.learner_sessions(id,user_id),
 FOREIGN KEY(slot_id,session_id) REFERENCES study.learner_slots(id,session_id)
);
CREATE INDEX learner_attempts_user_order_idx ON study.learner_attempts(user_id,accepted_seq DESC);
CREATE TABLE study.learner_cards (
 user_id uuid NOT NULL REFERENCES auth.users(id),subject_id uuid NOT NULL REFERENCES study.subjects(id),
 item_id uuid NOT NULL REFERENCES study.content_items(id),evidence_hash text NOT NULL CHECK(length(evidence_hash)=64),
 card jsonb NOT NULL,parameters jsonb NOT NULL,scheduler_version text NOT NULL CHECK(scheduler_version='ts-fsrs@5.4.2'),
 due timestamptz NOT NULL,last_attempt_id uuid NOT NULL REFERENCES study.learner_attempts(id),
 PRIMARY KEY(user_id,subject_id,item_id)
);
CREATE INDEX learner_cards_due_idx ON study.learner_cards(user_id,subject_id,due);
CREATE TABLE study.learner_feedback (
 attempt_id uuid PRIMARY KEY REFERENCES study.learner_attempts(id),user_id uuid NOT NULL REFERENCES auth.users(id),
 classification text NOT NULL CHECK(classification IN ('content_gap','misread','calculation','memory','uncertain')),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE study.learner_theory_reads (
 event_id uuid PRIMARY KEY,user_id uuid NOT NULL REFERENCES auth.users(id),subject_id uuid NOT NULL REFERENCES study.subjects(id),
 item_id uuid NOT NULL,revision_id uuid NOT NULL,evidence_hash text NOT NULL CHECK(length(evidence_hash)=64),
 request_hash text NOT NULL CHECK(length(request_hash)=64),client_read_at timestamptz NOT NULL,
 accepted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 FOREIGN KEY(item_id,revision_id) REFERENCES study.content_revisions(item_id,id)
);
CREATE INDEX learner_reads_user_idx ON study.learner_theory_reads(user_id,subject_id,item_id);
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['learner_sessions','learner_slots','learner_attempts','learner_feedback','learner_theory_reads'] LOOP
  EXECUTE format('CREATE TRIGGER learner_immutable BEFORE UPDATE OR DELETE ON study.%I FOR EACH ROW EXECUTE FUNCTION study._deny_mutation()',t);
 END LOOP;
 FOREACH t IN ARRAY ARRAY['learner_sessions','learner_slots','learner_attempts','learner_cards','learner_feedback','learner_theory_reads'] LOOP
  EXECUTE format('ALTER TABLE study.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('REVOKE ALL ON study.%I FROM PUBLIC,anon,authenticated',t);
  EXECUTE format('GRANT SELECT,INSERT,UPDATE ON study.%I TO service_role',t);
 END LOOP;
END $$;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA study FROM PUBLIC,anon,authenticated;
GRANT USAGE,SELECT ON SEQUENCE study.learner_attempts_accepted_seq_seq TO service_role;
COMMIT;
