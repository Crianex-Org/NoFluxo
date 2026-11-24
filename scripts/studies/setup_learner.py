#!/usr/bin/env python3
"""Provision only two synthetic local learner accounts and private runtime config."""
from __future__ import annotations
import json
import os
import secrets
import sys
import urllib.request
from local_database import Bootstrap, DEFAULT_WORKDIR, REPO_ROOT


def main() -> int:
    db = Bootstrap(DEFAULT_WORKDIR)
    db.docker_preflight()
    db.inspect_database(required=True)
    enrollment = json.loads(
        db.sql("SELECT row_to_json(r) FROM study.editorial_runtime r WHERE singleton;")
    )
    if (
        enrollment["environment"] != "local"
        or enrollment["project_id"] != "nofluxo-studies-local-20261012"
    ):
        raise RuntimeError("Unexpected local enrollment.")
    if (
        db.sql("SELECT to_regclass('study.learner_attempts') IS NOT NULL;").strip()
        != "t"
    ):
        raise RuntimeError("Apply learner migration before setup.")
    destination = REPO_ROOT / ".env.study-learner"
    if destination.exists():
        if destination.is_symlink() or destination.stat().st_mode & 0o077:
            raise RuntimeError(
                "Existing learner configuration must be private and not symlinked."
            )
        print(
            json.dumps(
                {
                    "environment": "local",
                    "configuration": str(destination),
                    "existing": True,
                }
            )
        )
        return 0
    _, raw = db.run(["supabase", "status", "--output", "json"], timeout=30)
    status, _ = json.JSONDecoder().raw_decode(raw[raw.index("{") :])
    url = status.get("API_URL")
    if url not in ("http://127.0.0.1:58421", "http://localhost:58421"):
        raise RuntimeError("Unexpected local auth endpoint.")
    anon = status["ANON_KEY"]
    service = status["SERVICE_ROLE_KEY"]
    values = {
        "STUDY_DATABASE_URL": status["DB_URL"],
        "STUDY_SUPABASE_URL": url,
        "STUDY_SUPABASE_ANON_KEY": anon,
        "STUDY_SUPABASE_SERVICE_KEY": service,
        "STUDY_LEARNER_PORT": "58430",
        "STUDY_ALLOW_DEVELOPMENT_CONTENT": "true",
    }
    for suffix in ("A", "B"):
        email = f"learner-{suffix.lower()}-{secrets.token_hex(6)}@studies.local.invalid"
        password = secrets.token_urlsafe(32)
        request = urllib.request.Request(
            url + "/auth/v1/admin/users",
            data=json.dumps(
                {"email": email, "password": password, "email_confirm": True}
            ).encode(),
            headers={
                "apikey": service,
                "Authorization": "Bearer " + service,
                "Content-Type": "application/json",
            },
            method="POST",
        )
        with urllib.request.urlopen(request, timeout=10) as response:
            user = json.load(response)
        values[f"STUDY_TEST_{suffix}_EMAIL"] = email
        values[f"STUDY_TEST_{suffix}_PASSWORD"] = password
        values[f"STUDY_TEST_{suffix}_USER_ID"] = user["id"]
    fd = os.open(destination, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(fd, "w") as output:
        output.write(
            "\n".join(f"{key}={value}" for key, value in values.items()) + "\n"
        )
    print(
        json.dumps(
            {
                "environment": "local",
                "accounts": 2,
                "configuration": str(destination),
                "remote_calls": 0,
            }
        )
    )
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Exception:
        print(
            "Local learner setup failed; inspect private bootstrap logs, no credentials emitted.",
            file=sys.stderr,
        )
        sys.exit(1)
