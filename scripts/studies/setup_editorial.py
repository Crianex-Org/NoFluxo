#!/usr/bin/env python3
"""Enroll only the verified local stack and issue a scoped editorial key into .env.local.

Does not configure Codex/Claude, call providers, print secrets, or apply migrations.
Run local_database.py first. Keys can be revoked by this operator command.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import secrets
import sys
from urllib.parse import urlparse

from local_database import Bootstrap, DEFAULT_WORKDIR, PROJECT_ID, REPO_ROOT


def literal(value: str) -> str:
    return "'" + value.replace("'", "''") + "'"


def read_env(path: Path) -> dict[str, str]:
    if not path.exists():
        return {}
    if path.is_symlink() or path.stat().st_uid != os.getuid():
        raise RuntimeError("Refusing an unsafe environment file.")
    values = {}
    for line in path.read_text().splitlines():
        match = re.fullmatch(r"([A-Z][A-Z0-9_]*)=(.*)", line)
        if match:
            values[match[1]] = match[2].strip().strip("\"'")
    return values


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--subject", default="cgu-infra")
    parser.add_argument("--label", default="local-cgu-editorial")
    parser.add_argument("--allow-shared-write", action="store_true")
    parser.add_argument("--rotate", action="store_true")
    parser.add_argument("--revoke", action="store_true")
    parser.add_argument("--env-file", type=Path, default=REPO_ROOT / ".env.local")
    parser.add_argument("--reconcile-job")
    parser.add_argument("--cost-microusd", type=int)
    parser.add_argument("--note")
    args = parser.parse_args()
    if not re.fullmatch(r"[a-z0-9][a-z0-9-]{0,179}", args.subject):
        raise RuntimeError("Invalid subject slug.")
    db = Bootstrap(DEFAULT_WORKDIR)
    db.docker_preflight()
    db.inspect_database(required=True)
    env_path = args.env_file.absolute()
    if env_path.parent != REPO_ROOT or not re.fullmatch(
        r"\.env(?:\.[a-zA-Z0-9_-]+)+", env_path.name
    ):
        raise RuntimeError(
            "Private environment files must be .env.* files in this worktree."
        )
    if args.reconcile_job:
        if (
            not re.fullmatch(r"[a-f0-9-]{36}", args.reconcile_job)
            or args.cost_microusd is None
            or args.cost_microusd < 0
            or not args.note
        ):
            raise RuntimeError(
                "Reconciliation requires a job UUID, verified nonnegative cost, and an audit note."
            )
        changed = db.sql(
            "UPDATE study.validation_jobs SET status='settled',actual_microusd="
            + str(args.cost_microusd)
            + ",finished_at=now(),reconciliation_notes="
            + literal(args.note)
            + " WHERE id="
            + literal(args.reconcile_job)
            + "::uuid AND status IN ('inflight','unknown') AND reserved_microusd>="
            + str(args.cost_microusd)
            + " RETURNING id;"
        ).splitlines()
        if args.reconcile_job not in changed:
            raise RuntimeError(
                "No eligible held job; do not erase an unknown reservation without provider evidence."
            )
        print(
            json.dumps({"event": "validation_reconciled", "job_id": args.reconcile_job})
        )
        return
    values = read_env(env_path)
    token = values.get("STUDY_EDITORIAL_KEY", "")
    if args.revoke:
        if not token:
            raise RuntimeError("No configured editorial key to revoke.")
        hashed = hashlib.sha256(token.encode()).hexdigest()
        db.sql(
            "UPDATE study.editorial_keys SET revoked_at=now() WHERE secret_hash="
            + literal(hashed)
            + ";"
        )
        print(json.dumps({"event": "editorial_key_revoked", "environment": "local"}))
        return
    # Enrollment follows verified container name/project labels/local ports/image.
    db.sql(
        "INSERT INTO study.editorial_runtime(singleton,environment,project_id) "
        "VALUES(true,'local',"
        + literal(PROJECT_ID)
        + ") ON CONFLICT(singleton) DO NOTHING;"
    )
    subject = db.sql(
        "SELECT id FROM study.subjects WHERE slug=" + literal(args.subject) + ";"
    ).strip()
    if not re.fullmatch(r"[a-f0-9-]{36}", subject):
        raise RuntimeError("Subject is absent; bootstrap fixtures first.")
    if token and not args.rotate:
        hashed = hashlib.sha256(token.encode()).hexdigest()
        valid = db.sql(
            "SELECT count(*) FROM study.editorial_keys WHERE secret_hash="
            + literal(hashed)
            + " AND revoked_at IS NULL AND expires_at>now() AND "
            + literal(subject)
            + "::uuid=ANY(subject_ids);"
        ).strip()
        if valid != "1":
            raise RuntimeError(
                "Existing key invalid; use --rotate to replace it explicitly."
            )
    else:
        if token:
            db.sql(
                "UPDATE study.editorial_keys SET revoked_at=now() WHERE secret_hash="
                + literal(hashlib.sha256(token.encode()).hexdigest())
                + ";"
            )
        token = "study_local_" + secrets.token_urlsafe(32)
        caps = ["read", "read_library", "stage", "validate", "publish"]
        if args.allow_shared_write:
            caps.append("shared_write")
        db.sql(
            "INSERT INTO study.editorial_keys(secret_hash,label,subject_ids,capabilities,expires_at) VALUES("
            + literal(hashlib.sha256(token.encode()).hexdigest())
            + ","
            + literal(args.label)
            + ",ARRAY["
            + literal(subject)
            + "::uuid],ARRAY["
            + ",".join(literal(cap) for cap in caps)
            + "],now()+interval '90 days');"
        )
    # Private CLI output stays in the existing permission-0600 log directory.
    _, raw = db.run(["supabase", "status", "--output", "json"], timeout=30)
    status, _ = json.JSONDecoder().raw_decode(raw[raw.index("{") :])
    database_url = status.get("DB_URL", "")
    url = urlparse(database_url)
    if (
        url.hostname not in ("127.0.0.1", "localhost")
        or url.port != 58422
        or url.path != "/postgres"
    ):
        raise RuntimeError(
            "CLI did not return the expected isolated local database URL."
        )
    updates = {
        "STUDY_DATABASE_URL": database_url,
        "STUDY_EDITORIAL_KEY": token,
        "STUDY_CURSOR_SECRET": values.get("STUDY_CURSOR_SECRET")
        or secrets.token_urlsafe(48),
        "STUDY_VALIDATOR": values.get("STUDY_VALIDATOR") or "claude",
        "STUDY_ALLOW_LOCAL_TEST": values.get("STUDY_ALLOW_LOCAL_TEST") or "false",
    }
    existing = env_path.read_text() if env_path.exists() else ""
    for key, value in updates.items():
        line = key + "=" + json.dumps(value)
        pattern = re.compile(r"^" + re.escape(key) + r"=.*$", re.M)
        existing = (
            pattern.sub(lambda _match: line, existing)
            if pattern.search(existing)
            else existing.rstrip() + "\n" + line + "\n"
        )
    fd = os.open(env_path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC | os.O_NOFOLLOW, 0o600)
    with os.fdopen(fd, "w") as stream:
        stream.write(existing)
    env_path.chmod(0o600)
    print(
        json.dumps(
            {
                "event": "editorial_configured",
                "project": PROJECT_ID,
                "subject": args.subject,
                "validator": updates["STUDY_VALIDATOR"],
                "env_file": str(env_path),
                "secrets_printed": False,
            }
        )
    )


if __name__ == "__main__":
    try:
        main()
    except Exception:
        print(
            "Editorial setup failed; inspect private local logs/configuration.",
            file=sys.stderr,
        )
        sys.exit(1)
