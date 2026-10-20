BEGIN;
-- Existing NoFluxo authority; create only when missing in an isolated local stack.
CREATE TABLE IF NOT EXISTS public.admins (
 auth_id uuid PRIMARY KEY REFERENCES auth.users(id),role text NOT NULL DEFAULT 'admin' CHECK(role IN ('admin','superadmin')),
 scopes text[] NOT NULL DEFAULT ARRAY['tickets','dashboard'],note text,created_at timestamptz NOT NULL DEFAULT now(),created_by uuid
);
CREATE TABLE study.admin_actions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),actor_id uuid NOT NULL REFERENCES auth.users(id),
 action text NOT NULL CHECK(action IN ('prepare','stage','replace','validate','publish')),
 batch_id uuid REFERENCES study.editorial_batches(id),created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE study.admin_actions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON study.admin_actions FROM PUBLIC,anon,authenticated;
CREATE INDEX study_admin_actions_created ON study.admin_actions(created_at);

COMMIT;
