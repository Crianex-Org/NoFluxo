-- Trusted local operator reconciliation only. MCP callers cannot invoke it.
BEGIN;
ALTER TABLE study.validation_jobs ADD COLUMN reconciliation_notes text;
COMMIT;
