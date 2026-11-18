-- v3-proposed fixture extension (erasure plan §8.2), idempotent
ALTER TABLE auth.users ADD COLUMN IF NOT EXISTS raw_app_meta_data jsonb,
  ADD COLUMN IF NOT EXISTS raw_user_meta_data jsonb, ADD COLUMN IF NOT EXISTS banned_until timestamptz,
  ADD COLUMN IF NOT EXISTS deleted_at timestamptz, ADD COLUMN IF NOT EXISTS is_anonymous boolean NOT NULL DEFAULT false;
