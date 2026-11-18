#!/usr/bin/env python3
"""Start an isolated local study stack and apply only its explicit SQL chain.

Never links projects, uses db push/reset, stops containers or prints CLI credentials.
Raw subprocess output remains in permission-0600 logs outside the repository.
Python 3.11+; Docker Desktop and a compatible Supabase CLI are prerequisites.

The Supabase CLI is used ONLY for a database that does not have the study schema yet (CI, a
recreated stack). For an existing database this module never calls the CLI to apply migrations
(the CLI 2.116 fails with LegacyMigrationMissingLocalError when the history has versions without
a local file, as in the shared local runtime). An existing database is handled by the generated
apply bundle supabase/prod-apply/study_chain_<sha12>.psql:
  * study schema without ledger  -> STUDY_USE_ADOPT_BUNDLE   (psql -v local_mode=adopt)
  * ledger with pending versions -> STUDY_USE_BUNDLE          (psql -v local_mode=ledgered)
  * ledger complete and equal to the sources -> `ready`, without calling the CLI.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
import tomllib
from typing import Any

PROJECT_ID = "nofluxo-studies-local-20261012"
DB_CONTAINER = f"supabase_db_{PROJECT_ID}"
LOCAL_TMP_ROOT = (
    Path("/private/tmp") if sys.platform == "darwin" else Path(tempfile.gettempdir())
)
DEFAULT_WORKDIR = LOCAL_TMP_ROOT / PROJECT_ID
REPO_ROOT = Path(__file__).resolve().parents[2]
CONFIG_SOURCE = REPO_ROOT / "supabase/local-study/config.toml"
MIGRATION_PATTERN = re.compile(r"^20261012[0-9]*_study[a-z0-9_]*\.sql$")
EXCLUDED = (
    "studio,imgproxy,storage-api,realtime,edge-runtime,logflare,vector,"
    "supavisor,postgres-meta,mailpit"
)
# The CLI pulls from public ECR and falls back to the official GHCR and Docker Hub mirrors.
DB_IMAGE = re.compile(
    r"^(?:public\.ecr\.aws/|ghcr\.io/)?supabase/postgres:17(?:[.\-][A-Za-z0-9._\-]+)?$"
)
ADOPT_CASE_A_LAST = "202610120018"  # history of the shared local DB, no ledger yet
ADOPT_CASE_B_LAST = "202610120021"  # shortest adoptable prefix: the CLI applied 0001-0021 (any longer source prefix too)
SCRATCH_DATABASE = re.compile(
    r"^study_(?:scratch|adopt_rehearsal|migration_dryrun)[a-z0-9_]*$"
)
State = dict[str, bool]
ADOPT_MESSAGE = (
    "STUDY_USE_ADOPT_BUNDLE: the database already carries the study chain but has "
    "no ledger. Run supabase/prod-apply/study_chain_<sha12>.psql with "
    "psql -v local_mode=adopt (127.0.0.1:58422), then rerun this command."
)
BUNDLE_MESSAGE = (
    "STUDY_USE_BUNDLE: the ledger lacks {pending}. Run "
    "supabase/prod-apply/study_chain_<sha12>.psql with "
    "psql -v local_mode=ledgered (127.0.0.1:58422)."
)
UNSUPPORTED_MESSAGE = (
    "STUDY_UNSUPPORTED_LOCAL_HISTORY: migration history is not 0001-0018 or a "
    "prefix of the sources starting at 0001-0021 (found {found}). "
    "Recreate the local stack or investigate manually."
)
SHA_MESSAGE = "STUDY_LEDGER_SHA_MISMATCH: {version} differs from its source file."
HISTORY_MESSAGE = (
    "STUDY_LEDGER_HISTORY_MISMATCH: supabase_migrations.schema_migrations "
    "differs from the ledger."
)
SENSITIVE = re.compile(r"secret|token|password|credential|(?:^|_)key(?:$|_)", re.I)


def source_digests(sources: list[Path]) -> dict[str, str]:
    digests = {}
    for path in sources:
        version = path.name.split("_", 1)[0]
        digests[version] = hashlib.sha256(path.read_bytes()).hexdigest()
    return digests


def safe_json(value: Any) -> Any:
    """Redact credential fields if a caller ever emits parsed CLI JSON."""
    if isinstance(value, dict):
        return {
            k: "[REDACTED]" if SENSITIVE.search(k) else safe_json(v)
            for k, v in value.items()
        }
    if isinstance(value, list):
        return [safe_json(v) for v in value]
    if isinstance(value, str):
        if re.search(r"\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+", value):
            return "[REDACTED]"
        return re.sub(r"(postgres(?:ql)?://[^:/\s]+:)[^@\s]+@", r"\1[REDACTED]@", value)
    return value


def emit(event: str, **fields: Any) -> None:
    # No subprocess output is ever forwarded here.
    print(
        json.dumps(safe_json({"event": event, **fields}), ensure_ascii=False),
        flush=True,
    )


class Bootstrap:
    def __init__(self, workdir: Path):
        self.workdir = workdir.resolve()
        tmp_root = LOCAL_TMP_ROOT.resolve()
        if (
            not self.workdir.is_relative_to(tmp_root)
            or self.workdir == tmp_root
            or self.workdir == REPO_ROOT
            or self.workdir.is_relative_to(REPO_ROOT)
        ):
            raise RuntimeError(
                f"--workdir must be a dedicated child directory of {tmp_root}."
            )
        if workdir.is_symlink():
            raise RuntimeError("Refusing a symlinked runtime directory.")
        self.workdir.mkdir(parents=True, exist_ok=True, mode=0o700)
        if self.workdir.stat().st_uid != os.getuid():
            raise RuntimeError("Runtime directory is not owned by the current user.")
        self.logs = self.workdir / "private-logs"
        if self.logs.is_symlink():
            raise RuntimeError("Refusing symlinked private logs.")
        self.logs.mkdir(mode=0o700, exist_ok=True)
        self.logs.chmod(0o700)
        self.env = os.environ.copy()
        # Remote Supabase credentials are neither required nor passed to subprocesses.
        for key in tuple(self.env):
            if key.startswith("SUPABASE_") or key in (
                "PGHOST",
                "PGPORT",
                "PGUSER",
                "PGPASSWORD",
                "PGDATABASE",
                "DATABASE_URL",
            ):
                self.env.pop(key)
        self.env["SUPABASE_TELEMETRY_DISABLED"] = "true"

    def run(
        self,
        argv: list[str],
        *,
        allow_failure: bool = False,
        timeout: int = 600,
        input_text: str | None = None,
    ) -> tuple[int, str]:
        """Keep stderr/stdout private, including failures and status JSON with secrets."""
        fd, name = tempfile.mkstemp(
            prefix=f"{Path(argv[0]).name}-", suffix=".log", dir=self.logs
        )
        os.chmod(name, 0o600)
        with os.fdopen(fd, "w+") as log:
            try:
                proc = subprocess.run(
                    argv,
                    cwd=self.workdir,
                    env=self.env,
                    text=True,
                    stdout=log,
                    stderr=log,
                    input=input_text,
                    timeout=timeout,
                    check=False,
                )
            except (OSError, subprocess.TimeoutExpired) as exc:
                raise RuntimeError(
                    f"{Path(argv[0]).name} did not complete; private log: {name}"
                ) from exc
            log.seek(0)
            output = log.read()
        if proc.returncode and not allow_failure:
            raise RuntimeError(
                f"{Path(argv[0]).name} exited {proc.returncode}; private log: {name}"
            )
        return proc.returncode, output

    def docker_preflight(self) -> None:
        if self.env.get("DOCKER_HOST", "").startswith(
            ("tcp:", "ssh:", "http:", "https:")
        ):
            raise RuntimeError(
                "Remote Docker hosts are forbidden for this local bootstrap."
            )
        _, raw = self.run(
            [
                "docker",
                "context",
                "inspect",
                "--format",
                "{{json .Endpoints.docker.Host}}",
            ],
            timeout=30,
        )
        try:
            endpoint = json.loads(raw)
        except json.JSONDecodeError as exc:
            raise RuntimeError(
                "Docker context did not return a verifiable local endpoint."
            ) from exc
        if not isinstance(endpoint, str) or not endpoint.startswith("unix://"):
            raise RuntimeError("Only a local Unix-socket Docker context is permitted.")
        self.run(["docker", "info", "--format", "{{json .ServerVersion}}"], timeout=30)

    def inspect_database(self, *, required: bool) -> dict[str, Any] | None:
        # Avoid inspecting Config.Env, where Supabase stores runtime credentials.
        fmt = (
            '{"name":{{json .Name}},"labels":{{json .Config.Labels}},'
            '"image":{{json .Config.Image}},"ports":{{json .NetworkSettings.Ports}},'
            '"running":{{json .State.Running}},"id":{{json .Id}}}'
        )
        code, raw = self.run(
            ["docker", "inspect", "--format", fmt, DB_CONTAINER],
            allow_failure=True,
            timeout=30,
        )
        if code:
            if not required:
                # Docker versions vary the missing-object error text. Prove
                # absence with a successful, exact-name inventory instead of
                # treating an arbitrary inspection/daemon failure as absence.
                _, names = self.run(
                    [
                        "docker",
                        "container",
                        "ls",
                        "--all",
                        "--filter",
                        f"name=^/{DB_CONTAINER}$",
                        "--format",
                        "{{.Names}}",
                    ],
                    timeout=30,
                )
                if not names.strip():
                    return None
            raise RuntimeError("Expected study DB container could not be inspected.")
        info = json.loads(raw)
        ports = (info.get("ports") or {}).get("5432/tcp") or []
        if (
            info.get("name") != "/" + DB_CONTAINER
            or (info.get("labels") or {}).get("com.supabase.cli.project") != PROJECT_ID
            or not DB_IMAGE.fullmatch(info.get("image", ""))
            or not ports
            or any(p.get("HostPort") != "58422" for p in ports)
        ):
            observed = {
                "name": info.get("name"),
                "project": (info.get("labels") or {}).get("com.supabase.cli.project"),
                "image": info.get("image"),
                "host_ports": [p.get("HostPort") for p in ports],
            }
            raise RuntimeError(
                "DB name, project label, PostgreSQL-17 image or port differs from the owned local target: "
                + json.dumps(observed)
            )
        if required and not info.get("running"):
            raise RuntimeError("Expected study DB is not running.")
        return info

    def sql(self, statement: str, database: str = "postgres") -> str:
        if database != "postgres" and not SCRATCH_DATABASE.fullmatch(database):
            message = "Only the study database or a scratch database may be queried."
            raise RuntimeError(message)
        self.inspect_database(required=True)
        # execve limits one argument to ~128 KiB: long scripts go through stdin.
        long = len(statement.encode("utf-8")) > 60_000
        argv = ["docker", "exec"]
        if long:
            argv.append("-i")
        argv += [DB_CONTAINER, "psql", "-X", "-U", "postgres", "-d", database]
        argv += ["-v", "ON_ERROR_STOP=1", "-At"]
        argv += ["-f", "-"] if long else ["-c", statement]
        stdin = statement if long else None
        _, output = self.run(argv, timeout=60, input_text=stdin)
        return output.strip()

    def prepare(self) -> list[Path]:
        supplied = tomllib.loads(CONFIG_SOURCE.read_text(encoding="utf-8"))
        self.validate_config(supplied)
        target = self.workdir / "supabase"
        if target.is_symlink():
            raise RuntimeError("Refusing a symlinked Supabase runtime directory.")
        target.mkdir(exist_ok=True)
        config = target / "config.toml"
        if config.is_symlink():
            raise RuntimeError("Refusing symlinked runtime config.")
        if config.exists():
            # Preserve an existing same-project config; never replace it silently.
            self.validate_config(tomllib.loads(config.read_text(encoding="utf-8")))
        else:
            config.write_bytes(CONFIG_SOURCE.read_bytes())
        if (target / ".temp/project-ref").exists():
            raise RuntimeError(
                "Refusing a linked Supabase project, even for --local operations."
            )
        sources = sorted(
            (REPO_ROOT / "supabase/migrations").glob("20261012*_study*.sql")
        )
        if not sources or any(
            p.is_symlink() or not MIGRATION_PATTERN.fullmatch(p.name) for p in sources
        ):
            raise RuntimeError("No safe study-only migration chain found.")
        versions = [p.name.split("_", 1)[0] for p in sources]
        if len(set(versions)) != len(versions):
            raise RuntimeError("Duplicate migration versions.")
        active = target / "migrations"
        if active.is_symlink():
            raise RuntimeError("Refusing symlinked runtime migrations.")
        active.mkdir(exist_ok=True)
        expected = {p.name: p for p in sources}
        for p in active.iterdir():
            if not p.is_file() or p.is_symlink() or p.name not in expected:
                raise RuntimeError(
                    "Runtime migration directory contains an unexpected entry."
                )
            if p.read_bytes() != expected[p.name].read_bytes():
                raise RuntimeError(
                    "Runtime migration differs from current source; refusing to overwrite history."
                )
        return sources

    @staticmethod
    def validate_config(c: dict[str, Any]) -> None:
        checks = [
            (c.get("project_id"), PROJECT_ID),
            (c.get("api", {}).get("port"), 58421),
            (c.get("db", {}).get("port"), 58422),
            (c.get("db", {}).get("shadow_port"), 58420),
            (c.get("db", {}).get("major_version"), 17),
            (c.get("db", {}).get("pooler", {}).get("port"), 58429),
            (c.get("studio", {}).get("port"), 58423),
            (c.get("local_smtp", c.get("inbucket", {})).get("port"), 58424),
        ]
        if any(actual != expected for actual, expected in checks):
            raise RuntimeError(
                "Existing configuration does not identify the exact isolated study project and ports."
            )
        if (
            c.get("api", {}).get("enabled") is not True
            or c.get("auth", {}).get("enabled") is not True
            or c.get("db", {}).get("migrations", {}).get("enabled") is not True
        ):
            raise RuntimeError("Study API, Auth and migrations must remain enabled.")
        if c.get("db", {}).get("seed", {}).get("sql_paths"):
            raise RuntimeError("Automatic seed files are forbidden in the bootstrap.")
        if c.get("db", {}).get("migrations", {}).get("schema_paths"):
            raise RuntimeError(
                "Declarative schema paths are forbidden in the bootstrap."
            )

    def check_history(self, sources: list[Path], *, complete: bool = False) -> set[str]:
        status = json.loads(
            self.sql(
                "SELECT json_build_object('study',to_regnamespace('study') IS NOT NULL,"
                "'history',to_regclass('supabase_migrations.schema_migrations') IS NOT NULL);"
            )
        )
        applied: set[str] = set()
        if status["history"]:
            applied = set(
                self.sql(
                    "SELECT version FROM supabase_migrations.schema_migrations ORDER BY version;"
                ).splitlines()
            )
        expected = {p.name.split("_", 1)[0] for p in sources}
        if applied - expected:
            raise RuntimeError(
                "The isolated database has migration history outside the study chain."
            )
        first = sources[0].name.split("_", 1)[0]
        if status["study"] and first not in applied:
            raise RuntimeError(
                "Study schema exists without tracked foundation history; refusing migration application."
            )
        if applied and not status["study"]:
            raise RuntimeError(
                "Tracked study migration history exists without the study schema."
            )

        versions = [p.name.split("_", 1)[0] for p in sources]
        if applied != set(versions[: len(applied)]):
            raise RuntimeError(
                "Tracked study migrations are not an ordered source prefix."
            )
        if complete and applied != set(versions):
            raise RuntimeError("Study migration chain is incomplete after application.")
        return applied

    def existing_study_state(self) -> State:
        status = json.loads(
            self.sql(
                "SELECT json_build_object('study',to_regnamespace('study') IS NOT NULL,"
                "'history',to_regclass('supabase_migrations.schema_migrations') IS NOT NULL,"
                "'ledger',to_regclass('study_ops.migration_ledger') IS NOT NULL);"
            )
        )
        return {k: bool(status.get(k)) for k in ("study", "history", "ledger")}

    def handle_existing_chain(self, sources: list[Path], state: State) -> None:
        """An existing study schema is never migrated through the CLI."""
        versions = [p.name.split("_", 1)[0] for p in sources]
        history: list[str] = []
        if state["history"]:
            history_sql = (
                "SELECT version FROM supabase_migrations.schema_migrations "
                "ORDER BY version;"
            )
            history = self.sql(history_sql).splitlines()
        if not state["ledger"]:
            case_a = [v for v in versions if v <= ADOPT_CASE_A_LAST]
            case_b = [v for v in versions if v <= ADOPT_CASE_B_LAST]
            # case A, or any prefix of the sources at least as long as case B
            prefix = len(history) >= len(case_b) and history == versions[: len(history)]
            if history == case_a or prefix:
                raise RuntimeError(ADOPT_MESSAGE)
            found = ",".join(history) or "none"
            raise RuntimeError(UNSUPPORTED_MESSAGE.format(found=found))
        ledger_sql = (
            "SELECT version||':'||source_sha256 "
            "FROM study_ops.migration_ledger ORDER BY version;"
        )
        ledger = {}
        for line in self.sql(ledger_sql).splitlines():
            version, _, sha = line.partition(":")
            ledger[version] = sha
        digests = source_digests(sources)
        for version, sha in ledger.items():
            if digests.get(version) != sha:
                raise RuntimeError(SHA_MESSAGE.format(version=version))
        pending = [v for v in versions if v not in ledger]
        if pending:
            raise RuntimeError(BUNDLE_MESSAGE.format(pending=",".join(pending)))
        if set(history) != set(versions):
            raise RuntimeError(HISTORY_MESSAGE)
        emit(
            "ready",
            project=PROJECT_ID,
            db_port=58422,
            migrations=[p.name for p in sources],
            private_logs=str(self.logs),
            cli_applied=False,
            ledger_verified=True,
        )

    def bootstrap(self, start_only: bool) -> None:
        self.docker_preflight()
        sources = self.prepare()
        before = self.inspect_database(required=False)
        active = self.workdir / "supabase/migrations"
        if before and before.get("running"):
            # Do not call start in --start-only mode: some CLI versions can
            # automatically replay an active migration directory during startup.
            if start_only:
                emit(
                    "started",
                    project=PROJECT_ID,
                    db_port=58422,
                    migrations_applied=False,
                    existing_database=True,
                )
                return
            state = self.existing_study_state()
            if state["study"]:
                # Never `supabase start`/`migration up` over an existing chain.
                self.handle_existing_chain(sources, state)
                return
            # start may apply migrations itself; verify first if a database already exists.
            self.check_history(sources)
        elif list(active.iterdir()):
            raise RuntimeError(
                "Migrations are already staged but DB is absent/stopped; refusing unverified automatic replay."
            )
        emit(
            "starting",
            project=PROJECT_ID,
            workdir=str(self.workdir),
            migrations=len(sources),
        )
        self.run(
            ["supabase", "start", "--workdir", str(self.workdir), "--exclude", EXCLUDED]
        )
        self.inspect_database(required=True)
        if start_only:
            emit("started", project=PROJECT_ID, db_port=58422, migrations_applied=False)
            return
        applied = self.check_history(sources)
        # First startup has an empty active directory. Only after Docker identity
        # checks and history checks do the intended migrations become visible to CLI;
        # only versions absent from the tracked history are copied into the runtime.
        for source in sources:
            destination = active / source.name
            version = source.name.split("_", 1)[0]
            if version not in applied and not destination.exists():
                destination.write_bytes(source.read_bytes())
        self.run(
            ["supabase", "migration", "up", "--local", "--workdir", str(self.workdir)]
        )
        self.check_history(sources, complete=True)
        emit(
            "ready",
            project=PROJECT_ID,
            db_port=58422,
            migrations=[p.name for p in sources],
            private_logs=str(self.logs),
        )


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--workdir", type=Path, default=DEFAULT_WORKDIR)
    parser.add_argument(
        "--start-only",
        action="store_true",
        help="Start and verify stack without staging/applying study migrations.",
    )
    args = parser.parse_args()
    try:
        for executable in ("supabase", "docker"):
            if not shutil.which(executable):
                raise RuntimeError(f"Required executable is missing: {executable}")
        Bootstrap(args.workdir).bootstrap(args.start_only)
        return 0
    except (RuntimeError, OSError, ValueError) as exc:
        # Exception text is generated by this module, never raw CLI stderr/stdout.
        emit("error", message=str(exc))
        return 1


if __name__ == "__main__":
    sys.exit(main())
