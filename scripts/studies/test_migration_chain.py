#!/usr/bin/env python3
"""Rehearse current study DDL in a private schema, then roll back every change.

Requires the enrolled local Docker DB; no hosted target, reset or provider calls.
This checks fresh DDL, not CLI startup, external Auth configuration or app behavior.

By default the rehearsal runs in the `postgres` database inside ONE transaction that is rolled
back (it creates a private schema; 0019 may transiently ALTER public.admins in that transaction).
Pass --database study_scratch_<name> to run it in a scratch database of the same cluster instead,
which never touches the shared study data. The generated apply bundle is checked separately
(build_prod_apply.py --check, rehearse_pg15.sh); this script checks the raw migration DDL.
"""
import argparse
import hashlib
import json
import re
import uuid

from local_database import Bootstrap, DEFAULT_WORKDIR, REPO_ROOT


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    help_text = "postgres (default) or a study_scratch_* database"
    parser.add_argument("--database", default="postgres", help=help_text)
    args = parser.parse_args()
    database = args.database
    db = Bootstrap(DEFAULT_WORKDIR)
    db.docker_preflight()
    db.inspect_database(required=True)
    sources = sorted((REPO_ROOT / "supabase/migrations").glob("20261012*_study*.sql"))
    if not sources or any(p.is_symlink() for p in sources):
        raise RuntimeError("Missing or unsafe migration chain.")
    schema = "study_rehearsal_" + uuid.uuid4().hex
    sql = ["BEGIN; SET LOCAL statement_timeout='30s';"]
    for source in sources:
        body = re.sub(r"^(?:BEGIN|COMMIT);\s*$", "", source.read_text(), flags=re.M)
        # Rewrite schema tokens in quoted function bodies as well as DDL. Auth and
        # roles stay those of the verified local stack; no existing study rows change.
        # study_private (0026) and the auth.users trigger it creates would collide with the
        # chain already applied by the CLI, so they get rehearsal-private names too.
        body = re.sub(r"\bstudy_private\b", schema + "_private", body)
        body = re.sub(
            r"\bstudy_erase_learner_before_auth_delete\b",
            schema + "_erase_trigger",
            body,
        )
        body = re.sub(r"\bstudy\b", schema, body)
        # Body fingerprints (0031) hash the canonical `study` text: undo the rename
        # before hashing so the guard still compares the exact original bodies.
        body = body.replace(
            "md5(prosrc)", "md5(replace(prosrc,'" + schema + "','study'))"
        )
        sql.append(body)
    required = [
        "adoption_versions",
        "release_adoption_epochs",
        "learner_attempts",
        "learner_slots",
        "learner_sessions",
        "learner_cards",
        "telemetry_daily",
        "telemetry_devices",
        "admin_actions",
        "search_vectors",
        "comments",
        "exam_sessions",
        "exam_slots",
        "exam_answers",
        "exam_feedback",
        "agent_review_runs",
        "agent_review_verdicts",
        "content_imports",
        "content_import_reports",
    ]
    # Compare the exact expected objects and client privileges before rollback.
    sql.append(
        "DO $$ DECLARE t text; BEGIN FOREACH t IN ARRAY ARRAY["
        + ",".join("'" + t + "'" for t in required)
        + "] LOOP "
        + "IF to_regclass('"
        + schema
        + ".'||t) IS NULL THEN RAISE EXCEPTION 'Missing rehearsal relation %',t; END IF; "
        + "IF has_table_privilege('anon','"
        + schema
        + ".'||t,'SELECT') OR has_table_privilege('authenticated','"
        + schema
        + ".'||t,'SELECT') THEN RAISE EXCEPTION 'Client grant in rehearsal %',t; END IF; END LOOP; END $$;"
    )
    # No function of the rehearsal schema may be executable by PUBLIC/anon/authenticated (0019/0020/0021).
    sql.append(
        "DO $$ DECLARE f text; BEGIN SELECT p.oid::regprocedure::text INTO f FROM pg_proc p WHERE p.pronamespace='"
        + schema
        + "'::regnamespace AND (has_function_privilege('public',p.oid,'EXECUTE') OR has_function_privilege('anon',p.oid,'EXECUTE') "
        + "OR has_function_privilege('authenticated',p.oid,'EXECUTE')) LIMIT 1; "
        + "IF f IS NOT NULL THEN RAISE EXCEPTION 'Client-executable function in rehearsal %',f; END IF; END $$;"
    )
    sql.append(
        "SELECT json_build_object('fresh_chain','passed','migration_count',"
        + str(len(sources))
        + ", 'private_schema',true,'rollback_requested',true); ROLLBACK;"
    )
    result = db.sql("\n".join(sql), database=database)
    evidence = json.loads(
        next(
            line
            for line in result.splitlines()
            if line.startswith("{") and "fresh_chain" in line
        )
    )
    probe = "SELECT to_regnamespace('" + schema + "') IS NULL;"
    if db.sql(probe, database=database) != "t":
        raise RuntimeError("Rehearsal schema survived rollback.")
    evidence["rollback_verified"] = True
    evidence["database"] = database
    evidence["source_sha256"] = {
        p.name: hashlib.sha256(p.read_bytes()).hexdigest() for p in sources
    }
    print(json.dumps(evidence, indent=2))


if __name__ == "__main__":
    main()
