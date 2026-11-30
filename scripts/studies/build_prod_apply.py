#!/usr/bin/env python3
"""Generate the psql apply bundle of the study migration chain (no database access).

    python scripts/studies/build_prod_apply.py            # (re)generate supabase/prod-apply/study_chain_<sha12>.psql
    python scripts/studies/build_prod_apply.py --check    # fail when the committed bundle differs from the sources

The bundle is the ONLY supported way to apply the chain to a database that already has other
schemas (hosted NoFluxo): a psql script with a ledger (study_ops.migration_ledger), a single
verify_chain() body, lock/statement timeouts and, for a database that already carries the chain
from the local CLI, the explicit `adopt`/`ledgered` modes (127.0.0.1:58422 only).

Never run it against a remote database from automation; the maintainer applies the generated
file manually with `psql -X` over a direct (or session-pooler 5432) connection as `postgres`.
Python 3.11+.
"""
from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path
import re
import sys

REPO_ROOT = Path(__file__).resolve().parents[2]
MIGRATIONS = REPO_ROOT / "supabase/migrations"
OUT_DIR = REPO_ROOT / "supabase/prod-apply"
BLUEPRINT = REPO_ROOT / "backend/src/services/studies/cgu-exam-blueprint.json"
PATTERN = re.compile(r"^(20261012[0-9]*)_(study[a-z0-9_]*)\.sql$")
BUNDLE_RE = re.compile(r"^study_chain_([0-9a-f]{12})\.psql$")
GENERATOR_VERSION = "study-chain-bundle-v1"

CGU_SUBJECT_ID = "0794dbc3-08d1-54f7-9c0c-3bd18a56a519"
LOCAL_PROJECT = "nofluxo-studies-local-20261012"
LOCAL_PORT = "58422"
ADOPT_CASE_A_LAST = "202610120018"  # history of the shared local database today
ADOPT_CASE_B_LAST = "202610120021"  # history after the CLI applied the whole chain
HARDENING_FIRST = "202610120019"
SEARCH_VERSION = "202610120014"  # its body creates the vector extension when missing
UNIVERSITY_COURSE_VERSION = "202610120028"
UNIVERSITY_COURSE_ADOPT_PROBE = (
    "to_regclass('study.university_course_publications') IS NOT NULL "
    "AND to_regprocedure('study.seal_university_course_release(uuid,uuid,jsonb,text,jsonb)') IS NOT NULL "
    "AND to_regprocedure('study.university_course_base_is_intact(uuid)') IS NOT NULL "
    "AND to_regprocedure('study.record_university_course_validation(uuid,text,text,text,text,text,text)') IS NOT NULL"
)
UNIVERSITY_COURSE_FUNCTIONS = (
    "study.university_release_hash(uuid)",
    "study.university_release_hash_with_context(uuid,jsonb)",
    "study.university_course_base_is_intact(uuid)",
    "study.record_university_course_validation(uuid,text,text,text,text,text,text)",
    "study.seal_university_course_release(uuid,uuid,jsonb,text,jsonb)",
    "study.university_release_is_reviewed(uuid)",
)


FINGERPRINT_FROM = "202610120027"  # adopted prefixes ending here or later compare function bodies (0024-0026: probes only)

# One probe per source version above ADOPT_CASE_B_LAST (the build fails when a version has none). A probe is a boolean
# SQL expression over objects that migration creates; an adopted prefix must pass the probe of every version it contains.
# pg_roles is cluster-global, so no probe relies on the study_learner role alone.
ADOPT_PROBES = {
    "202610120035": "to_regclass('study.concurso_exam_corpora') IS NOT NULL AND to_regclass('study.past_exam_topic_mappings') IS NOT NULL AND to_regprocedure('study.topic_usage_statistics(uuid,uuid,uuid[])') IS NOT NULL",
    "202610120034": "to_regclass('study.theory_reviews') IS NOT NULL AND to_regprocedure('study.record_theory_validation(uuid)') IS NOT NULL",
    "202610120033": "to_regclass('study.transcription_reviews') IS NOT NULL AND to_regprocedure('study.record_transcription_validation(uuid)') IS NOT NULL",
    "202610120032": (
        "to_regclass('study.maintainer_previews') IS NOT NULL "
        "AND to_regclass('study.maintainer_preview_access') IS NOT NULL "
        "AND to_regprocedure('study.maintainer_preview_is_enabled(uuid)') IS NOT NULL "
        "AND to_regprocedure('study.seal_maintainer_preview(uuid)') IS NOT NULL"
    ),
    "202610120024": "to_regclass('study.production_runtime') IS NOT NULL AND to_regprocedure('study.learner_catalog_lock()') IS NOT NULL",
    "202610120025": "to_regclass('study.university_review_items') IS NOT NULL AND to_regprocedure('study.university_release_is_reviewed(uuid)') IS NOT NULL",
    "202610120026": (
        "to_regclass('study_private.user_erasure') IS NOT NULL AND to_regprocedure('study.erase_learner_on_auth_delete()') IS NOT NULL "
        "AND EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'study_erase_learner_before_auth_delete' AND NOT tgisinternal)"
    ),
    "202610120027": (
        "to_regclass('study.comment_blocks') IS NOT NULL AND to_regclass('study.comment_block_actions') IS NOT NULL "
        "AND to_regprocedure('study._comment_update_guard()') IS NOT NULL "
        "AND to_regprocedure('study.comment_report(uuid,uuid,uuid,text)') IS NOT NULL"
    ),
    "202610120028": UNIVERSITY_COURSE_ADOPT_PROBE,
    "202610120031": (
        "to_regprocedure('study.university_release_hash(uuid)') IS NOT NULL "
        "AND to_regprocedure('study.university_release_hash_with_context(uuid,jsonb)') IS NOT NULL"
    ),
    "202610120030": (
        "to_regclass('study.correct_solution_publications') IS NOT NULL "
        "AND to_regclass('study.correct_solution_revisions') IS NOT NULL "
        "AND to_regprocedure('study.learning_payload_hash(uuid)') IS NOT NULL "
        "AND to_regprocedure('study.seal_correct_solution_release(uuid,uuid,text,jsonb)') IS NOT NULL"
    ),
    "202610120029": (
        "to_regprocedure('study._erase_learner(uuid)') IS NOT NULL "
        "AND to_regprocedure('study.apagar_lote_de_estudo(uuid,integer,integer)') IS NOT NULL "
        "AND to_regprocedure('study.apagar_dados_da_conta(uuid)') IS NOT NULL "
        "AND to_regclass('study_private.authorship_transfer') IS NOT NULL"
    ),
}

# Functions whose body is compared (md5 of pg_proc.prosrc) when a prefix at or after FINGERPRINT_FROM is adopted:
# a draft of the migration applied by hand would otherwise be adopted under the final sha. Each function is compared only
# for prefixes that end at or after the first source that defines it (a function born in 0029 is not expected in a 0027
# prefix); the expected body is the one of the highest source <= the prefix end that defines the function.
FINGERPRINT_FUNCTIONS = (
    "study.record_maintainer_preview_validation(uuid,uuid)",
    "study._maintainer_preview_publication_guard()",
    "study.seal_maintainer_preview(uuid)",
    "study._freeze_maintainer_preview()",
    "study._maintainer_preview_record_guard()",
    "study.maintainer_preview_is_enabled(uuid)",
    "study.disable_maintainer_preview(uuid,text)",
    "study.university_release_hash(uuid)",
    "study.university_release_hash_with_context(uuid,jsonb)",
    "study._comment_update_guard()",
    "study.erase_learner_on_auth_delete()",
    "study._erase_refusal(uuid)",
    "study._erase_learner(uuid)",
    "study.apagar_dados_da_conta(uuid)",
    "study.apagar_lote_de_estudo(uuid,integer,integer)",
    "study._content_revision_sealed()",
    "study.transferir_autoria_editorial(uuid,uuid)",
    "study.learning_payload_hash(uuid)",
    "study.record_correct_solution_validation(uuid,uuid,uuid,text,text,text)",
    "study.seal_correct_solution_release(uuid,uuid,text,jsonb)",
)

# Existence checks run only by completeness() (after every file block), never by verify_chain: an adopt verifies a PREFIX.
POLICIES_0027 = (
    ("comments", "production_comment_select"),
    ("comments", "production_comment_insert"),
    ("comment_likes", "production_comment_like_select"),
    ("comment_likes", "production_comment_like_insert"),
    ("comment_likes", "production_comment_like_delete"),
    ("comment_reports", "production_comment_report_select"),
    ("comment_blocks", "production_comment_block_select"),
    ("comment_blocks", "production_comment_block_insert"),
    ("comment_blocks", "production_comment_block_delete"),
    ("comment_block_actions", "production_comment_block_action_select"),
    ("comment_block_actions", "production_comment_block_action_insert"),
    ("comment_block_actions", "production_comment_block_action_update"),
    ("comment_block_actions", "production_comment_block_action_delete"),
    ("community_terms_acceptances", "production_community_terms_select"),
    ("community_terms_acceptances", "production_community_terms_insert"),
    ("comment_suspensions", "production_comment_suspension_select"),
)
FUNCTIONS_0027 = (
    "study._comment_update_guard()",
    "study._comment_moderator()",
    "study._comment_queue()",
    "study.comment_report(uuid,uuid,uuid,text)",
    "study.comment_delete_own(uuid)",
    "study.comment_moderation_queue(text)",
    "study.comment_moderate(uuid,text)",
    "study.comment_suspend_author(uuid,text)",
    "study.comment_active_suspensions()",
    "study.comment_lift_suspension(uuid)",
    "study.comment_moderation_housekeeping()",
)
FUNCTIONS_0029 = (
    "study._erase_refusal(uuid)",
    "study._erase_learner(uuid)",
    "study.apagar_dados_da_conta(uuid)",
    "study.apagar_lote_de_estudo(uuid,integer,integer)",
    "study._content_revision_sealed()",
    "study.transferir_autoria_editorial(uuid,uuid)",
)
INDEXES_0029 = (
    "study_learner_cards_last_attempt",
    "study_exam_answers_supersedes",
    "study_exam_answers_user",
    "study_learner_feedback_user",
    "study_exam_feedback_user",
    "study_comments_parent",
    "study_comment_likes_user",
    "study_comment_reports_user",
    "study_content_revisions_created_by",
    "study_comment_moderations_actor",
    "study_comment_suspensions_user",
    "study_comment_suspensions_actor",
    "study_comment_suspensions_lifted_by",
    "study_comment_suspensions_source",
    "study_admin_actions_actor",
)
REQUIRED_OBJECTS = {
    "202610120033": [
        (
            "study.transcription_reviews",
            "to_regclass('study.transcription_reviews') IS NOT NULL",
        ),
        (
            "study.record_transcription_validation(uuid)",
            "to_regprocedure('study.record_transcription_validation(uuid)') IS NOT NULL",
        ),
        (
            "transcription_publication_guard",
            "EXISTS(SELECT 1 FROM pg_trigger WHERE tgname='transcription_publication_guard' AND NOT tgisinternal)",
        ),
        (
            "reviewed_transcription_draft_sealed",
            "EXISTS(SELECT 1 FROM pg_trigger WHERE tgname='reviewed_transcription_draft_sealed' AND NOT tgisinternal)",
        ),
    ],
    "202610120032": [
        (
            "study.maintainer_previews",
            "to_regclass('study.maintainer_previews') IS NOT NULL",
        ),
        (
            "study.maintainer_preview_access",
            "to_regclass('study.maintainer_preview_access') IS NOT NULL",
        ),
        *[
            (f, f"to_regprocedure('{f}') IS NOT NULL")
            for f in (
                "study.record_maintainer_preview_validation(uuid,uuid)",
                "study.seal_maintainer_preview(uuid)",
                "study.maintainer_preview_is_enabled(uuid)",
                "study.disable_maintainer_preview(uuid,text)",
            )
        ],
    ],
    "202610120027": (
        [
            (t, f"to_regclass('study.{t}') IS NOT NULL")
            for t in (
                "comment_blocks",
                "comment_block_actions",
                "comment_suspensions",
                "community_terms_acceptances",
            )
        ]
        + [(f, f"to_regprocedure('{f}') IS NOT NULL") for f in FUNCTIONS_0027]
        + [
            (
                "trigger study_comments_guard",
                "EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'study_comments_guard' "
                "AND tgrelid = to_regclass('study.comments') AND NOT tgisinternal)",
            )
        ]
        + [
            (
                f"policy {t}.{n}",
                f"EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'study' AND tablename = '{t}' "
                f"AND policyname = '{n}')",
            )
            for t, n in POLICIES_0027
        ]
    ),
    "202610120030": (
        [
            (f, f"to_regprocedure('{f}') IS NOT NULL")
            for f in (
                "study.learning_payload_hash(uuid)",
                "study.record_correct_solution_validation(uuid,uuid,uuid,text,text,text)",
                "study.seal_correct_solution_release(uuid,uuid,text,jsonb)",
                "study._university_release_is_reviewed_pre_steps(uuid)",
            )
        ]
        + [
            (t, f"to_regclass('study.{t}') IS NOT NULL")
            for t in ("correct_solution_revisions", "correct_solution_publications")
        ]
    ),
    "202610120029": (
        [(f, f"to_regprocedure('{f}') IS NOT NULL") for f in FUNCTIONS_0029]
        + [
            (
                "study_private.authorship_transfer",
                "to_regclass('study_private.authorship_transfer') IS NOT NULL",
            )
        ]
        + [
            (
                "trigger content_revision_sealed uses _content_revision_sealed",
                "EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'content_revision_sealed' "
                "AND tgrelid = to_regclass('study.content_revisions') AND NOT tgisinternal "
                "AND tgfoid = to_regprocedure('study._content_revision_sealed()'))",
            ),
            (
                "trigger study_erase_learner_before_auth_delete",
                "EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'study_erase_learner_before_auth_delete' "
                "AND tgrelid = to_regclass('auth.users') AND NOT tgisinternal "
                "AND tgfoid = to_regprocedure('study.erase_learner_on_auth_delete()'))",
            ),
        ]
        + [
            (f"index study.{i}", f"to_regclass('study.{i}') IS NOT NULL")
            for i in INDEXES_0029
        ]
    ),
}

# --- jsonb text (the canonical JSON of study.hash_json), reproduced without a database ------


def _jsonb_str(value: str) -> str:
    out = ['"']
    for ch in value:
        o = ord(ch)
        if ch == '"':
            out.append('\\"')
        elif ch == "\\":
            out.append("\\\\")
        elif ch == "\b":
            out.append("\\b")
        elif ch == "\f":
            out.append("\\f")
        elif ch == "\n":
            out.append("\\n")
        elif ch == "\r":
            out.append("\\r")
        elif ch == "\t":
            out.append("\\t")
        elif o < 0x20:
            out.append("\\u%04x" % o)
        else:
            out.append(ch)
    out.append('"')
    return "".join(out)


def jsonb_text(value) -> str:
    """PostgreSQL `jsonb::text` for the JSON subset used by the blueprint (no floats)."""
    if value is None:
        return "null"
    if value is True:
        return "true"
    if value is False:
        return "false"
    if isinstance(value, str):
        return _jsonb_str(value)
    if isinstance(value, int):
        return str(value)
    if isinstance(value, float):
        raise TypeError("floats are not supported by this twin")
    if isinstance(value, list):
        return "[" + ", ".join(jsonb_text(v) for v in value) + "]"
    if isinstance(value, dict):
        keys = sorted(value, key=lambda k: (len(k.encode()), k.encode()))
        items = [_jsonb_str(k) + ": " + jsonb_text(value[k]) for k in keys]
        return "{" + ", ".join(items) + "}"
    raise TypeError(type(value))


def hash_json(value) -> str:
    return hashlib.sha256(jsonb_text(value).encode("utf-8")).hexdigest()


def blueprint_hash() -> str:
    return hash_json(json.loads(BLUEPRINT.read_text(encoding="utf-8")))


# --- sources ----------------------------------------------------------------------------------


class BuildError(RuntimeError):
    pass


def _is_skippable(line: str) -> bool:
    return not line.strip() or line.lstrip().startswith("--")


class Migration:
    def __init__(self, path: Path):
        m = PATTERN.fullmatch(path.name)
        if not m:
            raise BuildError(f"unexpected migration file name: {path.name}")
        self.path = path
        self.version = m.group(1)
        self.name = m.group(2)
        raw = path.read_bytes()
        self.sha256 = hashlib.sha256(raw).hexdigest()
        self.body = self._strip(raw.decode("utf-8"), path.name)

    @staticmethod
    def _strip(text: str, name: str) -> str:
        lines = text.rstrip("\n").split("\n")
        # leading comment/blank lines, then exactly BEGIN; ... COMMIT; at the end
        i = 0
        while i < len(lines) and _is_skippable(lines[i]):
            i += 1
        if i >= len(lines) or lines[i].strip() != "BEGIN;":
            raise BuildError(f"{name}: first statement must be a standalone BEGIN;")
        if lines[-1].strip() != "COMMIT;":
            raise BuildError(f"{name}: last line must be a standalone COMMIT;")
        inner = lines[i + 1 : -1]
        for n, line in enumerate(inner, start=i + 2):
            if line.strip() in ("BEGIN;", "COMMIT;", "ROLLBACK;", "END;"):
                raise BuildError(f"{name}:{n}: transaction control inside the body")
            if re.match(r"^\s*\\", line):
                raise BuildError(f"{name}:{n}: psql meta-command inside the body")
        return "\n".join(lines[:i] + inner)


def load_migrations(directory: Path = MIGRATIONS) -> list[Migration]:
    files = sorted(directory.glob("20261012*_study*.sql"))
    if not files:
        raise BuildError("no study migrations found")
    out: list[Migration] = []
    for p in files:
        if p.is_symlink():
            raise BuildError(f"{p.name}: symlinks are refused")
        out.append(Migration(p))
    versions = [m.version for m in out]
    if len(set(versions)) != len(versions):
        raise BuildError("duplicate migration versions")
    if versions != sorted(versions):
        raise BuildError("migrations are not ordered by version")
    return out


def sql_str(value: str) -> str:
    return "'" + value.replace("'", "''") + "'"


# --- generated SQL pieces ----------------------------------------------------------------------

PRELUDE_ASSERTS = r"""
DO $assert$
DECLARE v_schema text; v_ver text; p int[]; v_unknown text;
BEGIN
  IF current_user <> 'postgres' THEN RAISE EXCEPTION 'STUDY_PRELUDE_NOT_POSTGRES'; END IF;
  IF current_setting('server_version_num')::int < 150000 THEN RAISE EXCEPTION 'STUDY_PRELUDE_POSTGRES_TOO_OLD'; END IF;
  IF to_regclass('auth.users') IS NULL THEN RAISE EXCEPTION 'STUDY_PRELUDE_AUTH_USERS_MISSING'; END IF;
  IF (SELECT count(*) FROM pg_roles WHERE rolname IN ('anon','authenticated','service_role')) <> 3 THEN
    RAISE EXCEPTION 'STUDY_PRELUDE_ROLES_MISSING';
  END IF;
  SELECT n.nspname INTO v_schema FROM pg_extension e JOIN pg_namespace n ON n.oid=e.extnamespace WHERE e.extname='pgcrypto';
  IF v_schema IS DISTINCT FROM 'extensions' THEN RAISE EXCEPTION 'STUDY_PRELUDE_PGCRYPTO_NOT_IN_EXTENSIONS (%)', v_schema; END IF;
  SELECT n.nspname, e.extversion INTO v_schema, v_ver FROM pg_extension e JOIN pg_namespace n ON n.oid=e.extnamespace WHERE e.extname='vector';
  IF FOUND THEN
    IF v_schema NOT IN ('public','extensions') THEN RAISE EXCEPTION 'STUDY_PRELUDE_UNSUPPORTED_VECTOR_SCHEMA (%)', v_schema; END IF;
    p := string_to_array(regexp_replace(v_ver, '[^0-9.].*$', ''), '.')::int[];
    IF p[1] = 0 AND coalesce(p[2], 0) < 5 THEN RAISE EXCEPTION 'STUDY_PRELUDE_VECTOR_TOO_OLD (%)', v_ver; END IF;
  END IF;
  -- An older bundle must never run against a ledger that already knows newer versions: its CREATE OR REPLACE of the
  -- study_ops functions would silently downgrade them. Refuses before any DDL (the ledger may not exist yet).
  IF to_regclass('study_ops.migration_ledger') IS NOT NULL THEN
    SELECT string_agg(l.version, ',' ORDER BY l.version) INTO v_unknown FROM study_ops.migration_ledger l
      WHERE l.version <> ALL (@@KNOWN_VERSIONS@@);
    IF v_unknown IS NOT NULL THEN RAISE EXCEPTION 'STUDY_PRELUDE_LEDGER_NEWER_THAN_BUNDLE (%)', v_unknown; END IF;
  END IF;
END
$assert$;
"""

# Environment kind. Local modes (-v local_mode=...) keep their own guards; a scratch-only bare rehearsal (-v allow_bare=1, database
# study_scratch_*) skips the hosted-NoFluxo requirements; everything else is "prod mode" and must look like hosted NoFluxo.
PRELUDE_ENVIRONMENT = r"""
\if :local_mode_given
\elif :bare_given
DO $bare$
BEGIN
  IF current_database() NOT LIKE 'study\_scratch\_%' THEN RAISE EXCEPTION 'STUDY_PRELUDE_ALLOW_BARE_REQUIRES_SCRATCH_DATABASE (%)', current_database(); END IF;
END
$bare$;
\else
DO $prod$
DECLARE v_schema text;
BEGIN
  IF to_regclass('study_ops.scratch_marker') IS NOT NULL THEN RAISE EXCEPTION 'STUDY_PRELUDE_SCRATCH_MARKER_PRESENT'; END IF;
  IF to_regclass('public.admins') IS NULL THEN RAISE EXCEPTION 'STUDY_PRELUDE_ADMINS_MISSING'; END IF;
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.admins'::regclass) THEN RAISE EXCEPTION 'STUDY_PRELUDE_ADMINS_WITHOUT_RLS'; END IF;
  SELECT n.nspname INTO v_schema FROM pg_extension e JOIN pg_namespace n ON n.oid = e.extnamespace WHERE e.extname = 'vector';
  IF v_schema IS DISTINCT FROM 'public' THEN RAISE EXCEPTION 'STUDY_PRELUDE_VECTOR_NOT_IN_PUBLIC (%)', coalesce(v_schema, 'not installed'); END IF;
END
$prod$;
\endif
"""

STUDY_OPS_DDL = r"""
CREATE SCHEMA IF NOT EXISTS study_ops;
REVOKE ALL ON SCHEMA study_ops FROM PUBLIC, anon, authenticated, service_role;
CREATE TABLE IF NOT EXISTS study_ops.migration_ledger(
  version text PRIMARY KEY,
  source_sha256 text NOT NULL CHECK (source_sha256 ~ '^[a-f0-9]{64}$'),
  applied_at timestamptz NOT NULL DEFAULT now(),
  applied_by text NOT NULL DEFAULT session_user
);
CREATE TABLE IF NOT EXISTS study_ops.baseline(
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  vector_schema text,
  pgcrypto_schema text NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE study_ops.migration_ledger ENABLE ROW LEVEL SECURITY;
ALTER TABLE study_ops.baseline ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON study_ops.migration_ledger, study_ops.baseline FROM PUBLIC, anon, authenticated, service_role;
INSERT INTO study_ops.baseline(singleton, vector_schema, pgcrypto_schema)
SELECT true,
  (SELECT n.nspname FROM pg_extension e JOIN pg_namespace n ON n.oid=e.extnamespace WHERE e.extname='vector'),
  (SELECT n.nspname FROM pg_extension e JOIN pg_namespace n ON n.oid=e.extnamespace WHERE e.extname='pgcrypto')
ON CONFLICT (singleton) DO NOTHING;

CREATE OR REPLACE FUNCTION study_ops.migration_pending(p_version text, p_sha text, p_prev text) RETURNS boolean
LANGUAGE plpgsql SET search_path = '' AS $fn$
DECLARE cur text;
BEGIN
  SELECT source_sha256 INTO cur FROM study_ops.migration_ledger WHERE version = p_version;
  IF FOUND THEN
    IF cur <> p_sha THEN
      RAISE EXCEPTION 'STUDY_MIGRATION_SHA_MISMATCH % (ledger %, source %)', p_version, left(cur, 12), left(p_sha, 12);
    END IF;
    RETURN false;
  END IF;
  IF p_prev IS NULL THEN
    IF to_regnamespace('study') IS NOT NULL THEN RAISE EXCEPTION 'STUDY_SCHEMA_WITHOUT_LEDGER'; END IF;
    RETURN true;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM study_ops.migration_ledger WHERE version = p_prev) THEN
    RAISE EXCEPTION 'STUDY_MIGRATION_PREDECESSOR_MISSING % needs %', p_version, p_prev;
  END IF;
  RETURN true;
END
$fn$;

CREATE OR REPLACE FUNCTION study_ops.claim_migration(p_version text, p_sha text, p_prev text) RETURNS void
LANGUAGE plpgsql SET search_path = '' AS $fn$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('study_ops.migrate'));
  IF NOT study_ops.migration_pending(p_version, p_sha, p_prev) THEN
    RAISE EXCEPTION 'STUDY_MIGRATION_ALREADY_CLAIMED %', p_version;
  END IF;
  INSERT INTO study_ops.migration_ledger(version, source_sha256) VALUES (p_version, p_sha);
END
$fn$;
"""

VERIFY_CHAIN = r"""
CREATE OR REPLACE FUNCTION study_ops.verify_chain(p_stage text) RETURNS jsonb
LANGUAGE plpgsql SET search_path = '' AS $fn$
DECLARE
  b study_ops.baseline%ROWTYPE; problems text[] := '{}'; src text; sch text; r record; scratch boolean;
  g_secdef boolean; g_cfg text[]; g_src text; tbl text;
BEGIN
  IF p_stage IS NULL OR p_stage NOT IN ('pre_hardening', 'full') THEN RAISE EXCEPTION 'STUDY_VERIFY_STAGE_INVALID'; END IF;
  -- The marker counts ONLY in a database named study_scratch_* (a marker created by hand in any other database is inert).
  scratch := current_database() LIKE 'study\_scratch\_%' AND to_regclass('study_ops.scratch_marker') IS NOT NULL;
  SELECT * INTO b FROM study_ops.baseline WHERE singleton;
  IF NOT FOUND THEN RAISE EXCEPTION 'STUDY_VERIFY_BASELINE_MISSING'; END IF;
  IF to_regnamespace('study') IS NULL THEN RAISE EXCEPTION 'STUDY_VERIFY_NO_STUDY_SCHEMA'; END IF;

  IF p_stage = 'full' AND NOT scratch THEN
    -- Constants frozen by the bundle generator; a scratch rehearsal (study_scratch_* database with the marker table) may replace them.
    IF study._cgu_subject_id() <> '@@SUBJECT@@'::uuid THEN problems := array_append(problems, 'cgu_subject_id'::text); END IF;
    IF study._cgu_blueprint_hash() <> '@@BLUEPRINT@@' THEN problems := array_append(problems, 'cgu_blueprint_hash'::text); END IF;
  END IF;

  SELECT prosrc INTO src FROM pg_proc WHERE oid = to_regprocedure('study.adopt_content(uuid,uuid,jsonb,text,uuid)');
  IF src IS NULL OR position('release_adoption_epochs' IN src) = 0 OR position('HISTORICAL_ADOPTION_IMMUTABLE' IN src) = 0
     OR position('newer.revision_no>rel.revision_no' IN src) = 0 THEN
    problems := array_append(problems, 'adopt_content_body'::text);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'telemetry_daily_section_check'
      AND conrelid = to_regclass('study.telemetry_daily') AND position('simulado' IN pg_get_constraintdef(oid)) > 0) THEN
    problems := array_append(problems, 'telemetry_daily_section_check'::text);
  END IF;

  FOR r IN SELECT c.relname FROM pg_class c WHERE c.relnamespace = 'study'::regnamespace AND c.relkind IN ('r', 'p')
      AND NOT c.relrowsecurity
      AND (p_stage = 'full' OR c.relname NOT IN ('adoption_epochs', 'release_adoption_epochs', 'adoption_versions'))
      ORDER BY c.relname LOOP
    problems := array_append(problems, 'rls_disabled:' || r.relname::text);
  END LOOP;

  SELECT n.nspname INTO sch FROM pg_extension e JOIN pg_namespace n ON n.oid = e.extnamespace WHERE e.extname = 'vector';
  IF sch IS NOT NULL AND b.vector_schema IS NOT NULL AND sch <> b.vector_schema THEN problems := array_append(problems, 'vector_schema_moved'::text); END IF;
  IF p_stage = 'full' AND (b.vector_schema IS NULL OR sch IS DISTINCT FROM b.vector_schema) THEN
    problems := array_append(problems, 'vector_baseline_missing_or_stale'::text);
  END IF;
  SELECT n.nspname INTO sch FROM pg_extension e JOIN pg_namespace n ON n.oid = e.extnamespace WHERE e.extname = 'pgcrypto';
  IF sch IS DISTINCT FROM b.pgcrypto_schema THEN problems := array_append(problems, 'pgcrypto_schema_moved'::text); END IF;

  FOR r IN SELECT p.oid::regprocedure AS fn, ro.rolname AS who
      FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
      CROSS JOIN (VALUES ('public'), ('anon'), ('authenticated')) ro(rolname)
      WHERE (n.nspname = 'study_ops' OR (n.nspname = 'study' AND p_stage = 'full'))
        AND has_function_privilege(ro.rolname, p.oid, 'EXECUTE')
      ORDER BY 1, 2 LOOP
    problems := array_append(problems, 'function_executable:' || r.who || ':' || r.fn::text);
  END LOOP;

  IF p_stage = 'full' THEN
    -- The importer, its verifier and the receipt writer are maintainer-only (postgres): never executable by service_role.
    FOR r IN SELECT sig FROM unnest(ARRAY['study.import_content_bundle(text,jsonb,text)', 'study.verify_content_import(text)',
        'study.record_agent_validation(uuid,uuid)']) AS u(sig) ORDER BY 1 LOOP
      IF to_regprocedure(r.sig) IS NULL THEN
        problems := array_append(problems, 'function_missing:' || r.sig::text);
      ELSIF has_function_privilege('service_role', to_regprocedure(r.sig)::oid, 'EXECUTE') THEN
        problems := array_append(problems, 'function_executable:service_role:' || r.sig::text);
      END IF;
    END LOOP;
  END IF;

  -- Checks of later migrations hold only when one of their objects exists: an adopt verifies a PREFIX before the file
  -- blocks apply the rest, so nothing here may require the existence of an object created after 0021 (completeness() does).
  IF to_regclass('study.comment_blocks') IS NOT NULL THEN
    SELECT p.prosecdef, p.prosrc INTO g_secdef, g_src FROM pg_proc p WHERE p.oid = to_regprocedure('study._comment_update_guard()');
    IF g_secdef IS DISTINCT FROM true OR position('user_erasure' IN coalesce(g_src, '')) = 0 THEN
      problems := array_append(problems, 'comment_guard_unsafe'::text);
    END IF;
    SELECT p.prosecdef, p.proconfig, p.prosrc INTO g_secdef, g_cfg, g_src
      FROM pg_proc p WHERE p.oid = to_regprocedure('study.erase_learner_on_auth_delete()');
    IF g_secdef IS DISTINCT FROM true OR NOT ('search_path=""' = ANY (coalesce(g_cfg, '{}'::text[]))) THEN
      problems := array_append(problems, 'erasure_function_unsafe'::text);
    END IF;
    -- From 0029 on the erasure body lives in study._erase_learner and the trigger function only delegates to it: the tables
    -- must then appear in the body of _erase_learner (g_src is replaced), never the existence of the 0029 objects is required.
    IF to_regprocedure('study._erase_learner(uuid)') IS NOT NULL THEN
      IF position('study._erase_learner' IN coalesce(g_src, '')) = 0 THEN
        problems := array_append(problems, 'erasure_trigger_not_delegating'::text);
      END IF;
      SELECT p.prosecdef, p.proconfig, p.prosrc INTO g_secdef, g_cfg, g_src
        FROM pg_proc p WHERE p.oid = to_regprocedure('study._erase_learner(uuid)');
      IF g_secdef IS DISTINCT FROM true OR NOT ('search_path=""' = ANY (coalesce(g_cfg, '{}'::text[]))) THEN
        problems := array_append(problems, 'erasure_body_unsafe'::text);
      END IF;
      -- maintainer-only: never executable by service_role or study_learner (the maintainer-only list above only exists since 0021)
      FOR r IN SELECT u.sig, ro.rolname AS who FROM unnest(ARRAY['study._erase_refusal(uuid)', 'study._erase_learner(uuid)',
          'study.erase_learner_on_auth_delete()', 'study.apagar_dados_da_conta(uuid)',
          'study.apagar_lote_de_estudo(uuid,integer,integer)', 'study._content_revision_sealed()',
          'study.transferir_autoria_editorial(uuid,uuid)']) AS u(sig)
          CROSS JOIN (VALUES ('service_role'), ('study_learner')) ro(rolname)
          WHERE to_regprocedure(u.sig) IS NOT NULL AND has_function_privilege(ro.rolname, to_regprocedure(u.sig)::oid, 'EXECUTE')
          ORDER BY 1, 2 LOOP
        problems := array_append(problems, 'function_executable:' || r.who || ':' || r.sig::text);
      END LOOP;
      IF to_regclass('study_private.authorship_transfer') IS NOT NULL AND EXISTS (SELECT 1 FROM unnest(ARRAY['public', 'anon',
          'authenticated', 'service_role', 'study_learner']) AS ro(rolname) WHERE has_table_privilege(ro.rolname,
          'study_private.authorship_transfer', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')) THEN
        problems := array_append(problems, 'authorship_transfer_table_exposed'::text);
      END IF;
      IF to_regprocedure('study._content_revision_sealed()') IS NOT NULL AND NOT EXISTS (SELECT 1 FROM pg_proc p
          WHERE p.oid = to_regprocedure('study._content_revision_sealed()') AND p.prosecdef) THEN
        problems := array_append(problems, 'content_revision_sealed_unsafe'::text);
      END IF;
    END IF;
    FOR tbl IN SELECT u FROM unnest(ARRAY['comment_blocks', 'comment_block_actions', 'community_terms_acceptances',
        'comment_suspensions']) AS u ORDER BY 1 LOOP
      IF position(tbl IN coalesce(g_src, '')) = 0 THEN
        problems := array_append(problems, 'erasure_function_incomplete:' || tbl);
      END IF;
    END LOOP;
  END IF;

  IF cardinality(problems) > 0 THEN
    RAISE EXCEPTION 'STUDY_VERIFY_CHAIN_FAILED stage=% problems=%', p_stage, array_to_string(problems, ', ');
  END IF;
  RETURN jsonb_build_object('status', 'ok', 'stage', p_stage, 'scratch', scratch);
END
$fn$;

REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA study_ops FROM PUBLIC, anon, authenticated, service_role;
"""

LOCAL_GUARD = r"""
\set local_mode_given false
\if :{?local_mode}
\set local_mode_given true
\endif
\set bare_given false
\if :{?allow_bare}
\set bare_given true
\endif
\if :local_mode_given
-- Local modes refuse BEFORE any DDL: nothing below exists yet on a database that never saw this bundle.
SELECT :'local_mode' IN ('adopt', 'ledgered') AS mode_ok,
       (:'HOST' IN ('127.0.0.1', 'localhost') AND :'PORT' = '@@PORT@@') AS host_ok,
       to_regclass('study.editorial_runtime') IS NOT NULL AS has_runtime \gset
SELECT (CASE WHEN :'mode_ok'::boolean THEN '0' ELSE 'STUDY_INVALID_LOCAL_MODE' END)::int;
SELECT (CASE WHEN :'host_ok'::boolean THEN '0' ELSE 'STUDY_LOCAL_HOST_REQUIRED' END)::int;
\if :has_runtime
SELECT EXISTS (SELECT 1 FROM study.editorial_runtime WHERE project_id = '@@PROJECT@@') AS runtime_ok \gset
\else
\set runtime_ok f
\endif
SELECT (CASE WHEN :'runtime_ok'::boolean THEN '0' ELSE 'STUDY_LOCAL_RUNTIME_REQUIRED' END)::int;
\endif
"""


def text_array(items: list[str]) -> str:
    return "ARRAY[" + ",".join(sql_str(i) for i in items) + "]::text[]"


def function_body(text: str, signature: str) -> str | None:
    """Body (text between the dollar-quote tags, as stored in pg_proc.prosrc) of CREATE [OR REPLACE] FUNCTION <name>."""
    name = signature.split("(", 1)[0]
    found = re.search(
        r"CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+" + re.escape(name) + r"\s*\(",
        text,
        flags=re.I,
    )
    if not found:
        return None
    opening = re.compile(r"\bAS\s+(\$[A-Za-z_]*\$)").search(text, found.end())
    if not opening:
        raise BuildError(f"{name}: no dollar-quoted body found")
    tag = opening.group(1)
    close = text.find(tag, opening.end())
    if close < 0:
        raise BuildError(f"{name}: unterminated {tag} body")
    return text[opening.end() : close]


def fingerprints(migs: list[Migration]) -> dict[str, dict[str, str]]:
    """{function signature: {prefix end version: md5 of the body defined by the highest source <= that version}}."""
    out: dict[str, dict[str, str]] = {}
    for sig in FINGERPRINT_FUNCTIONS:
        current: str | None = None
        for m in migs:
            text = m.path.read_text(encoding="utf-8")
            body = function_body(text, sig)
            if body is not None:
                if "\r" in text:
                    raise BuildError(
                        f"{m.path.name}: CRLF line endings change the function body (use LF)"
                    )
                current = hashlib.md5(body.encode("utf-8")).hexdigest()
            if current is not None and m.version >= FINGERPRINT_FROM:
                out.setdefault(sig, {})[m.version] = current
    return out


def adopt_block(migs: list[Migration]) -> str:
    versions = [m.version for m in migs]
    sha = {m.version: m.sha256 for m in migs}
    a = [v for v in versions if v <= ADOPT_CASE_A_LAST]
    b = [v for v in versions if v <= ADOPT_CASE_B_LAST]
    if not a or a[-1] != ADOPT_CASE_A_LAST or b[-1] != ADOPT_CASE_B_LAST:
        raise BuildError("adopt version sets are not present in the sources")
    values_a = ",".join(f"({sql_str(v)},{sql_str(sha[v])})" for v in a)
    values_all = ",".join(f"({sql_str(v)},{sql_str(sha[v])})" for v in versions)
    # any prefix of the sources at least as long as case B is adoptable; the ledger gets exactly that prefix
    branches = "\n".join(
        f"  ELSIF hist = {text_array(versions[:k])} THEN v_case := 'B'; v_last := {sql_str(versions[k - 1])};"
        for k in range(len(b), len(versions) + 1)
    )
    probes = "\n".join(
        f"  IF v_case = 'B' AND v_last >= {sql_str(v)} AND NOT ({ADOPT_PROBES[v]}) THEN\n"
        f"    RAISE EXCEPTION 'STUDY_ADOPT_PROBE_FAILED ({v[-4:]} objects missing)';\n  END IF;"
        for v in versions
        if v > ADOPT_CASE_B_LAST
    )
    prints = []
    for sig, by_end in fingerprints(migs).items():
        cases = " ".join(
            f"WHEN {sql_str(end)} THEN {sql_str(md5)}"
            for end, md5 in sorted(by_end.items())
        )
        first = min(by_end)  # the first prefix end that expects the function at all
        prints.append(
            f"  IF v_case = 'B' AND v_last >= {sql_str(first)} AND md5(coalesce((SELECT p.prosrc FROM pg_proc p "
            f"WHERE p.oid = to_regprocedure({sql_str(sig)})), '')) IS DISTINCT FROM (CASE v_last {cases} END) THEN\n"
            f"    RAISE EXCEPTION 'STUDY_ADOPT_FINGERPRINT_MISMATCH (recrie o banco local): {sig}';\n  END IF;"
        )
    fingerprint = "\n".join(prints)
    return f"""
SELECT :'local_mode' = 'adopt' AS is_adopt, :'local_mode' = 'ledgered' AS is_ledgered \\gset
\\if :is_adopt
\\echo 'study_chain: adopt mode (local database that already carries the chain, no ledger yet)'
BEGIN;
SET LOCAL lock_timeout = '3s'; SET LOCAL statement_timeout = '120s'; SET LOCAL idle_in_transaction_session_timeout = '60s';
DO $adopt$
DECLARE hist text[]; v_case text; v_last text;
BEGIN
  IF EXISTS (SELECT 1 FROM study_ops.migration_ledger) THEN RAISE EXCEPTION 'STUDY_ADOPT_LEDGER_NOT_EMPTY'; END IF;
  IF to_regclass('supabase_migrations.schema_migrations') IS NULL THEN
    RAISE EXCEPTION 'STUDY_UNSUPPORTED_LOCAL_HISTORY (no schema_migrations)';
  END IF;
  SELECT coalesce(array_agg(version ORDER BY version), '{{}}') INTO hist FROM supabase_migrations.schema_migrations;
  IF hist = {text_array(a)} THEN v_case := 'A'; v_last := {sql_str(ADOPT_CASE_A_LAST)};
{branches}
  ELSE RAISE EXCEPTION 'STUDY_UNSUPPORTED_LOCAL_HISTORY %', array_to_string(hist, ','); END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = to_regclass('study.exam_answers') AND attname = 'accepted_seq' AND NOT attisdropped)
     OR NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = to_regclass('study.exam_sessions') AND attname = 'blueprint' AND NOT attisdropped)
     OR NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = to_regclass('study.exam_answers') AND attname = 'supersedes_event_id' AND NOT attisdropped) THEN
    RAISE EXCEPTION 'STUDY_ADOPT_PROBE_FAILED (0016-0018 objects missing)';
  END IF;
  IF v_case = 'B' AND (to_regclass('study.agent_review_runs') IS NULL OR to_regclass('study.content_imports') IS NULL
      OR to_regprocedure('study.import_content_bundle(text,jsonb,text)') IS NULL) THEN
    RAISE EXCEPTION 'STUDY_ADOPT_PROBE_FAILED (0019-0021 objects missing)';
  END IF;
{probes}
{fingerprint}
  PERFORM study_ops.verify_chain(CASE WHEN v_case = 'A' THEN 'pre_hardening' ELSE 'full' END);
  IF v_case = 'A' THEN
    INSERT INTO study_ops.migration_ledger(version, source_sha256) SELECT * FROM (VALUES {values_a}) v(version, sha);
  ELSE
    INSERT INTO study_ops.migration_ledger(version, source_sha256) SELECT * FROM (VALUES {values_all}) v(version, sha) WHERE v.version <= v_last;
  END IF;
  RAISE NOTICE 'study_chain: adopted case % through %', v_case, v_last;
END
$adopt$;
COMMIT;
\\endif
\\if :is_ledgered
\\echo 'study_chain: ledgered mode'
DO $ledgered$
DECLARE have text[]; want text[] := {text_array(versions)};
BEGIN
  SELECT coalesce(array_agg(version ORDER BY version), '{{}}') INTO have FROM study_ops.migration_ledger;
  IF cardinality(have) = 0 THEN RAISE EXCEPTION 'STUDY_LEDGER_EMPTY'; END IF;
  IF have <> want[1:cardinality(have)] THEN RAISE EXCEPTION 'STUDY_LEDGER_INCOHERENT %', array_to_string(have, ','); END IF;
END
$ledgered$;
\\endif
"""


def file_block(m: Migration, prev: str | None) -> str:
    prev_sql = sql_str(prev) if prev else "NULL"
    out = [
        f"SELECT study_ops.migration_pending({sql_str(m.version)},{sql_str(m.sha256)},{prev_sql}) AS pending \\gset",
        "\\if :pending",
        f"\\echo 'study_chain: applying {m.version}_{m.name}'",
        "BEGIN;",
        "SET LOCAL lock_timeout = '3s'; SET LOCAL statement_timeout = '120s'; SET LOCAL idle_in_transaction_session_timeout = '60s';",
        f"SELECT study_ops.claim_migration({sql_str(m.version)},{sql_str(m.sha256)},{prev_sql}) AS claimed \\gset",
        m.body,
    ]
    if m.version == SEARCH_VERSION:
        out.append(
            "-- The extension may have been created by the body above; the baseline records where it lives.\n"
            "UPDATE study_ops.baseline SET vector_schema = (SELECT n.nspname FROM pg_extension e JOIN pg_namespace n ON n.oid=e.extnamespace "
            "WHERE e.extname='vector') WHERE vector_schema IS NULL;"
        )
    out += [
        "\\if :local_mode_given",
        f"INSERT INTO supabase_migrations.schema_migrations(version, name, statements) VALUES ({sql_str(m.version)},{sql_str(m.name)},ARRAY['bundle']);",
        "\\endif",
        "COMMIT;",
        "\\endif",
    ]
    return "\n".join(out)


def university_course_completeness(migs: list[Migration]) -> str:
    migration = next((m for m in migs if m.version == UNIVERSITY_COURSE_VERSION), None)
    if migration is None:
        return ""
    fingerprints = []
    for signature in UNIVERSITY_COURSE_FUNCTIONS:
        name = signature.split("(", 1)[0]
        matches = [
            match
            for source in migs
            for match in re.finditer(
                r"CREATE (?:OR REPLACE )?FUNCTION "
                + re.escape(name)
                + r"\([^;]*?\bAS\s+\$\$(.*?)\$\$;",
                source.body,
                re.S | re.I,
            )
        ]
        match = matches[-1] if matches else None
        if not match:
            raise BuildError("COURSE_FUNCTION_FINGERPRINT_MISSING: " + signature)
        fingerprints.append(
            "  IF (SELECT md5(p.prosrc) FROM pg_proc p WHERE p.oid=to_regprocedure("
            + sql_str(signature)
            + ")) IS DISTINCT FROM "
            + sql_str(hashlib.md5(match.group(1).encode("utf-8")).hexdigest())
            + " THEN RAISE EXCEPTION 'STUDY_COURSE_FUNCTION_CHANGED: "
            + signature
            + "'; END IF;"
        )
    return (
        """DO $university_course$
DECLARE role_name text; signature text;
BEGIN
  IF NOT ("""
        + UNIVERSITY_COURSE_ADOPT_PROBE
        + """) THEN
    RAISE EXCEPTION 'STUDY_COURSE_OBJECTS_MISSING';
  END IF;
  IF NOT EXISTS(SELECT 1 FROM pg_class WHERE oid=to_regclass('study.university_course_publications') AND relrowsecurity)
  OR NOT EXISTS(SELECT 1 FROM pg_trigger WHERE tgrelid=to_regclass('study.university_course_publications')
    AND tgname='university_course_publications_immutable' AND NOT tgisinternal) THEN
    RAISE EXCEPTION 'STUDY_COURSE_TABLE_GUARDS_MISSING';
  END IF;
  FOREACH signature IN ARRAY """
        + text_array(list(UNIVERSITY_COURSE_FUNCTIONS))
        + """ LOOP
    IF NOT EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=to_regprocedure(signature) AND p.prosecdef
      AND 'search_path=""' = ANY(coalesce(p.proconfig,'{}'::text[])) AND pg_get_userbyid(p.proowner)='postgres') THEN
      RAISE EXCEPTION 'STUDY_COURSE_FUNCTION_UNSAFE: %',signature;
    END IF;
  END LOOP;
  FOREACH role_name IN ARRAY ARRAY['anon','authenticated','service_role','study_learner'] LOOP
    IF has_table_privilege(role_name,'study.university_course_publications','SELECT,INSERT,UPDATE,DELETE') THEN
      RAISE EXCEPTION 'STUDY_COURSE_REVIEW_TABLE_EXPOSED: %',role_name;
    END IF;
    FOREACH signature IN ARRAY """
        + text_array(list(UNIVERSITY_COURSE_FUNCTIONS[:-1]))
        + """ LOOP
      IF has_function_privilege(role_name,signature,'EXECUTE') THEN
        RAISE EXCEPTION 'STUDY_COURSE_PUBLISH_FUNCTION_EXPOSED: %, %',role_name,signature;
      END IF;
    END LOOP;
  END LOOP;
"""
        + "\n".join(fingerprints)
        + "\nEND\n$university_course$;\n"
    )


def correct_solution_completeness(migs: list[Migration]) -> str:
    version = "202610120030"
    migration = next((m for m in migs if m.version == version), None)
    if migration is None:
        return ""
    signatures = (
        "study.learning_payload_hash(uuid)",
        "study.record_correct_solution_validation(uuid,uuid,uuid,text,text,text)",
        "study.seal_correct_solution_release(uuid,uuid,text,jsonb)",
        "study._university_release_is_reviewed_pre_steps(uuid)",
    )
    checks = []
    for signature in signatures:
        source_name = signature
        if signature == signatures[-1]:
            source_name = "study.university_release_is_reviewed(uuid)"
            source = next(
                m for m in migs if m.version == UNIVERSITY_COURSE_VERSION
            ).path.read_text()
        else:
            source = migration.path.read_text()
        body = function_body(source, source_name)
        if body is None:
            raise BuildError("SOLUTION_FUNCTION_FINGERPRINT_MISSING: " + signature)
        checks.append(
            " IF (SELECT md5(prosrc) FROM pg_proc WHERE oid=to_regprocedure("
            + sql_str(signature)
            + ")) IS DISTINCT FROM "
            + sql_str(hashlib.md5(body.encode()).hexdigest())
            + " THEN RAISE EXCEPTION 'SOLUTION_FUNCTION_CHANGED: "
            + signature
            + "'; END IF;"
        )
    return (
        """DO $solutions$
DECLARE signature text; role_name text; table_name text;
BEGIN
 FOREACH table_name IN ARRAY ARRAY['correct_solution_revisions','correct_solution_publications'] LOOP
  IF NOT EXISTS(SELECT 1 FROM pg_class WHERE oid=to_regclass('study.'||table_name) AND relrowsecurity)
  OR NOT EXISTS(SELECT 1 FROM pg_trigger WHERE tgrelid=to_regclass('study.'||table_name)
  AND tgname=table_name||'_immutable' AND tgfoid=to_regprocedure('study._deny_mutation()') AND NOT tgisinternal)
  THEN RAISE EXCEPTION 'SOLUTION_TABLE_GUARDS_MISSING: %',table_name; END IF;
  FOREACH role_name IN ARRAY ARRAY['anon','authenticated','service_role','study_learner'] LOOP
   IF has_table_privilege(role_name,'study.'||table_name,'SELECT,INSERT,UPDATE,DELETE')
   THEN RAISE EXCEPTION 'SOLUTION_TABLE_EXPOSED: %, %',table_name,role_name; END IF;
  END LOOP;
 END LOOP;
 FOREACH signature IN ARRAY """
        + text_array(list(signatures))
        + """ LOOP
  IF NOT EXISTS(SELECT 1 FROM pg_proc WHERE oid=to_regprocedure(signature) AND prosecdef
  AND 'search_path=""'=ANY(coalesce(proconfig,'{}'::text[])) AND pg_get_userbyid(proowner)='postgres')
  THEN RAISE EXCEPTION 'SOLUTION_FUNCTION_UNSAFE: %',signature; END IF;
  FOREACH role_name IN ARRAY ARRAY['anon','authenticated','service_role','study_learner'] LOOP
   IF has_function_privilege(role_name,signature,'EXECUTE') IS DISTINCT FROM
   (role_name='study_learner' AND signature='study.learning_payload_hash(uuid)')
   THEN RAISE EXCEPTION 'SOLUTION_FUNCTION_ACL_CHANGED: %, %',signature,role_name; END IF;
  END LOOP;
 END LOOP;
"""
        + "\n".join(checks)
        + "\nEND\n$solutions$;\n"
    )


def completeness(migs: list[Migration]) -> str:
    values = ",".join(f"({sql_str(m.version)},{sql_str(m.sha256)})" for m in migs)
    n = len(migs)
    checks = [
        (label, expr)
        for m in migs
        for label, expr in REQUIRED_OBJECTS.get(m.version, [])
    ]
    objects = ""
    if checks:
        lines = "\n".join(
            f"  IF NOT ({expr}) THEN missing := array_append(missing, {sql_str(label)}); END IF;"
            for label, expr in checks
        )
        objects = f"""DO $objects$
DECLARE missing text[] := '{{}}';
BEGIN
{lines}
  IF cardinality(missing) > 0 THEN RAISE EXCEPTION 'STUDY_CHAIN_INCOMPLETE (missing %)', array_to_string(missing, ', '); END IF;
END
$objects$;
"""
    return f"""
DO $complete$
BEGIN
  IF (SELECT count(*) FROM study_ops.migration_ledger) <> {n}
     OR (SELECT count(*) FROM study_ops.migration_ledger l JOIN (VALUES {values}) v(version, sha) ON v.version = l.version
         WHERE l.source_sha256 = v.sha) <> {n} THEN
    RAISE EXCEPTION 'STUDY_CHAIN_INCOMPLETE (expected {n} ledger rows with the exact source shas)';
  END IF;
END
$complete$;
{objects}SELECT study_ops.verify_chain('full') AS verify_chain;
{university_course_completeness(migs)}{correct_solution_completeness(migs)}\\echo 'study_chain: complete'
"""


def build(migs: list[Migration] | None = None) -> tuple[str, str]:
    """Return (sha12, text)."""
    migs = migs or load_migrations()
    bp = blueprint_hash()
    m21 = next((m for m in migs if m.version == ADOPT_CASE_B_LAST), None)
    if m21 is not None and f"SELECT '{bp}'::text" not in m21.body:
        what = "BLUEPRINT_CONSTANT_DRIFT: study._cgu_blueprint_hash() in 0021 differs"
        raise BuildError(f"{what} from hash_json(cgu-exam-blueprint.json) = {bp}")
    if m21 is not None and f"SELECT '{CGU_SUBJECT_ID}'::uuid" not in m21.body:
        raise BuildError("SUBJECT_CONSTANT_DRIFT in 0021")
    for m in migs:
        if m.version > ADOPT_CASE_B_LAST and m.version not in ADOPT_PROBES:
            raise BuildError(
                f"ADOPT_PROBE_MISSING: {m.version} has no entry in ADOPT_PROBES"
            )
    chain_lines = [f"{m.version} {m.sha256}" for m in migs]
    chain_text = GENERATOR_VERSION + "\n" + "\n".join(chain_lines)
    chain = hashlib.sha256(chain_text.encode()).hexdigest()
    verify = VERIFY_CHAIN.replace("@@SUBJECT@@", CGU_SUBJECT_ID)
    verify = verify.replace("@@BLUEPRINT@@", bp)
    versions = text_array([m.version for m in migs])
    prelude = PRELUDE_ASSERTS.replace("@@KNOWN_VERSIONS@@", versions).strip()
    guard = LOCAL_GUARD.replace("@@PORT@@", LOCAL_PORT)
    guard = guard.replace("@@PROJECT@@", LOCAL_PROJECT)
    parts = [
        "\\set ON_ERROR_STOP on",
        f"-- {GENERATOR_VERSION}: generated by scripts/studies/build_prod_apply.py. DO NOT EDIT; run it with psql -X.",
        "-- Usage (prod, manual, as postgres, direct or session-pooler connection on 5432):",
        '--   psql -X "$PROD_DIRECT_URL" -f supabase/prod-apply/<this file>',
        f"-- Local databases only: add -v local_mode=adopt|ledgered (127.0.0.1:{LOCAL_PORT}).",
        "-- Scratch rehearsal of a bare database only: add -v allow_bare=1 (refused unless the database is named study_scratch_*).",
        "-- Chain: " + ", ".join(f"{m.version}={m.sha256[:12]}" for m in migs),
        "-- @@IDENTITY@@",
        guard,
        "BEGIN;",
        "SET LOCAL lock_timeout = '3s'; SET LOCAL statement_timeout = '60s'; SET LOCAL idle_in_transaction_session_timeout = '60s';",
        prelude,
        PRELUDE_ENVIRONMENT.strip(),
        STUDY_OPS_DDL.strip(),
        verify.strip(),
        "COMMIT;",
        "\\if :local_mode_given",
        adopt_block(migs).strip(),
        "\\endif",
    ]
    prev: str | None = None
    for m in migs:
        parts.append(f"-- ---- {m.version}_{m.name} (sha256 {m.sha256}) ----")
        parts.append(file_block(m, prev))
        prev = m.version
    parts.append(completeness(migs).strip())
    text = "\n".join(parts) + "\n"
    identity_input = text.replace("@@IDENTITY@@", "") + chain
    sha12 = hashlib.sha256(identity_input.encode()).hexdigest()[:12]
    text = text.replace("@@IDENTITY@@", f"bundle identity: study_chain_{sha12}")
    return sha12, text


def display(p: Path) -> str:
    try:
        return str(p.relative_to(REPO_ROOT))
    except ValueError:
        return str(p)


def existing_bundles() -> list[Path]:
    if not OUT_DIR.is_dir():
        return []
    return sorted(OUT_DIR.glob("study_chain_*.psql"))


def fail(message: str) -> int:
    print(message, file=sys.stderr)
    return 1


def main(argv: list[str] | None = None) -> int:
    formatter = argparse.RawDescriptionHelpFormatter
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=formatter)
    check_help = "fail when the committed bundle is not identical to a regeneration"
    prune_help = "delete other generated study_chain_*.psql files"
    ap.add_argument("--check", action="store_true", help=check_help)
    ap.add_argument("--prune-stale", action="store_true", help=prune_help)
    args = ap.parse_args(argv)
    try:
        sha12, text = build()
    except BuildError as exc:
        return fail(f"ERROR: {exc}")
    target = OUT_DIR / f"study_chain_{sha12}.psql"
    stale = [p for p in existing_bundles() if p != target]
    stale_names = ", ".join(p.name for p in stale)
    if args.check:
        if not target.is_file():
            return fail(f"DRIFT: expected {display(target)} is missing")
        if target.read_text(encoding="utf-8") != text:
            return fail(f"DRIFT: {target.name} differs from the regenerated bundle")
        if stale:
            return fail(f"DRIFT: stale bundles present: {stale_names}")
        print(f"OK {display(target)}")
        return 0
    if stale and not args.prune_stale:
        return fail(f"ERROR: stale bundles exist ({stale_names}); use --prune-stale")
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    target.write_text(text, encoding="utf-8")
    for p in stale:
        p.unlink()
    print(f"wrote {display(target)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
