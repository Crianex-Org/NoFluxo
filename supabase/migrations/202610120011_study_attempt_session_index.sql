-- Bound session-completion checks to their own attempt ledger slice.
BEGIN;
CREATE INDEX learner_attempts_session_idx ON study.learner_attempts(session_id);
COMMIT;
