-- Preserve distinct review candidates and all assessed topic memberships.
BEGIN;
ALTER TABLE study.learner_sessions ADD COLUMN question_count integer NOT NULL DEFAULT 10 CHECK(question_count BETWEEN 1 AND 10);
ALTER TABLE study.learner_sessions ADD CHECK(mode='review' OR question_count=10);
ALTER TABLE study.learner_slots ADD COLUMN assessed_topics uuid[];
-- Historical null membership is read from that slot's immutable published revision.
COMMIT;
