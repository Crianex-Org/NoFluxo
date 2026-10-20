BEGIN;
ALTER TABLE study.exam_sessions DROP CONSTRAINT exam_sessions_question_count_check;
ALTER TABLE study.exam_sessions ADD CONSTRAINT exam_sessions_question_count_check CHECK(question_count BETWEEN 1 AND 170);
ALTER TABLE study.exam_sessions DROP CONSTRAINT exam_sessions_preset_check;
ALTER TABLE study.exam_sessions ADD CONSTRAINT exam_sessions_preset_check CHECK(preset IN('infra_training_v1','cgu_2026_infra_objective_v1'));
ALTER TABLE study.exam_sessions ADD COLUMN blueprint jsonb;
ALTER TABLE study.exam_slots ADD COLUMN section text NOT NULL DEFAULT 'training' CHECK(section IN('training','basic','complementary','specific'));
ALTER TABLE study.exam_slots ADD COLUMN weight smallint NOT NULL DEFAULT 1 CHECK(weight IN(1,2));
-- No rewrite of historical training sessions. New official sessions pin all rules.
ALTER TABLE study.exam_sessions ADD CONSTRAINT exam_sessions_official_rules_check CHECK(preset='infra_training_v1' OR (blueprint IS NOT NULL AND blueprint->>'id'=preset AND question_count=170));
CREATE FUNCTION study._guard_exam_rules() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 IF NEW.preset IS DISTINCT FROM OLD.preset OR NEW.blueprint IS DISTINCT FROM OLD.blueprint OR NEW.question_count IS DISTINCT FROM OLD.question_count OR NEW.release_id IS DISTINCT FROM OLD.release_id OR NEW.subject_id IS DISTINCT FROM OLD.subject_id OR NEW.user_id IS DISTINCT FROM OLD.user_id OR NEW.request_hash IS DISTINCT FROM OLD.request_hash THEN RAISE EXCEPTION 'EXAM_RULES_IMMUTABLE'; END IF; RETURN NEW; END $$;
CREATE TRIGGER study_exam_rules_immutable BEFORE UPDATE ON study.exam_sessions FOR EACH ROW EXECUTE FUNCTION study._guard_exam_rules();
COMMIT;
