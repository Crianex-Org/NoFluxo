-- Hardening forward-fix for the study schema (DEC-STUDY-014, plan 2026-10-15 section 3.2).
-- 0013 stays untouched (its copy is shared with a local runtime); this migration repairs what it
-- and 0006/0017 left open, in new AND already-populated databases:
--   * public.admins created by 0013 in an isolated stack has no RLS (hosted NoFluxo already does);
--   * three shared-adoption bookkeeping tables of 0006 never got RLS;
--   * study._guard_exam_rules (0017) was executable by anon.
-- Touches only schema `study` and, when (and only when) it lacks RLS, public.admins.
BEGIN;

DO $$
BEGIN
  -- Hosted databases already enforce RLS on public.admins: this block is a no-op there.
  IF to_regclass('public.admins') IS NOT NULL
     AND NOT (SELECT c.relrowsecurity FROM pg_class c WHERE c.oid='public.admins'::regclass) THEN
    ALTER TABLE public.admins ENABLE ROW LEVEL SECURITY;
    REVOKE ALL ON TABLE public.admins FROM anon, authenticated;
  END IF;
END $$;

ALTER TABLE study.adoption_epochs ENABLE ROW LEVEL SECURITY;
ALTER TABLE study.release_adoption_epochs ENABLE ROW LEVEL SECURITY;
ALTER TABLE study.adoption_versions ENABLE ROW LEVEL SECURITY;

-- service_role keeps its explicit grants (no re-grant list needed); the pseudo-role PUBLIC,
-- anon and authenticated lose every implicit EXECUTE that older migrations left behind.
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA study FROM PUBLIC, anon, authenticated;

COMMIT;
