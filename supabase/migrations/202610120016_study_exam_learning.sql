BEGIN;
-- Shared acceptance order preserves the last-ten rule across practice and closed exams.
ALTER TABLE study.exam_answers ADD COLUMN accepted_seq bigint NOT NULL DEFAULT nextval('study.learner_attempts_accepted_seq_seq'::regclass) UNIQUE;
-- Historical experiments have no captured dependency proof and cannot gain current mastery credit.
ALTER TABLE study.exam_slots ADD COLUMN evidence_hash text CHECK(evidence_hash IS NULL OR length(evidence_hash)=64);
CREATE TABLE study.exam_feedback(event_id uuid PRIMARY KEY REFERENCES study.exam_answers(event_id),user_id uuid NOT NULL REFERENCES auth.users(id),classification text NOT NULL CHECK(classification IN('content_gap','misread','calculation','memory','uncertain')),created_at timestamptz NOT NULL DEFAULT clock_timestamp());
ALTER TABLE study.exam_feedback ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON study.exam_feedback FROM PUBLIC,anon,authenticated;
GRANT ALL ON study.exam_feedback TO service_role;
CREATE TRIGGER study_exam_feedback_immutable BEFORE UPDATE OR DELETE ON study.exam_feedback FOR EACH ROW EXECUTE FUNCTION study._deny_mutation();
COMMIT;
