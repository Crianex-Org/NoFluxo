-- Prod-like prerequisites for applying the study chain bundle to a SCRATCH database (CI and rehearsals).
-- It mimics only what the bundle prelude asserts about hosted NoFluxo: schema `extensions` with
-- pgcrypto, pgvector in `public`, a stub of auth.users, public.admins with RLS and an
-- ON DELETE CASCADE foreign key, and the Supabase roles (which exist cluster-wide).
-- It is NOT a copy of production and carries no data. Run as `postgres` in an empty database:
--   psql -X -v ON_ERROR_STOP=1 "postgresql://postgres:...@127.0.0.1:58422/study_scratch_ci" -f prodlike_fixture.sql
\set ON_ERROR_STOP on
CREATE SCHEMA IF NOT EXISTS extensions;
GRANT USAGE ON SCHEMA extensions TO anon, authenticated, service_role;
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS vector WITH SCHEMA public;

CREATE SCHEMA IF NOT EXISTS auth;
GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role, postgres;
CREATE TABLE IF NOT EXISTS auth.users (
  id uuid PRIMARY KEY,
  aud text,
  role text,
  email text,
  last_sign_in_at timestamptz,
  created_at timestamptz DEFAULT now()
);
-- Columns the account-erasure tests read (sentinel app_metadata, ban, soft delete, anonymous); idempotent so an older stub is upgraded.
ALTER TABLE auth.users
  ADD COLUMN IF NOT EXISTS raw_app_meta_data jsonb,
  ADD COLUMN IF NOT EXISTS raw_user_meta_data jsonb,
  ADD COLUMN IF NOT EXISTS banned_until timestamptz,
  ADD COLUMN IF NOT EXISTS deleted_at timestamptz,
  ADD COLUMN IF NOT EXISTS is_anonymous boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS public.admins (
  auth_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  role text NOT NULL DEFAULT 'admin' CHECK (role IN ('admin', 'superadmin')),
  scopes text[] NOT NULL DEFAULT ARRAY['tickets', 'dashboard'],
  note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid
);
ALTER TABLE public.admins ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.admins FROM anon, authenticated;
