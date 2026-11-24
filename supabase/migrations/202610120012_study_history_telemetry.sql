-- History is a distinct learner section; preserve every existing telemetry section.
-- Additive check replacement only: no metric rows, keys or prior migrations change.
BEGIN;
ALTER TABLE study.telemetry_daily
  DROP CONSTRAINT telemetry_daily_section_check;
ALTER TABLE study.telemetry_daily
  ADD CONSTRAINT telemetry_daily_section_check CHECK (
    section IN (
      'auth', 'subjects', 'tree', 'theory', 'practice', 'diagnostic', 'general',
      'review', 'progress', 'history', 'download', 'sync', 'settings'
    )
  );
COMMIT;
