BEGIN;
ALTER TABLE study.exam_answers DROP CONSTRAINT exam_answers_slot_id_key;
ALTER TABLE study.exam_answers ADD COLUMN supersedes_event_id uuid REFERENCES study.exam_answers(event_id);
CREATE INDEX study_exam_answer_latest ON study.exam_answers(slot_id,accepted_seq DESC);
-- Historical answers and feedback stay immutable; clearing is an appended JSON null event.
COMMIT;
