"""Independent local bootstrap refusal review; no real Docker or database writes."""

import copy
import fnmatch
import json
import re
from pathlib import Path
import tempfile
import tomllib
import unittest
from unittest.mock import patch

from local_database import (
    Bootstrap,
    CONFIG_SOURCE,
    DB_CONTAINER,
    LOCAL_TMP_ROOT,
    PROJECT_ID,
    REPO_ROOT,
)


class ReviewBootstrapTests(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory(
            prefix="study-review-bootstrap-", dir=LOCAL_TMP_ROOT
        )
        self.runtime = Bootstrap(Path(self.directory.name) / "runtime")
        self.container = {
            "name": "/" + DB_CONTAINER,
            "labels": {"com.supabase.cli.project": PROJECT_ID},
            "image": "public.ecr.aws/supabase/postgres:17.6.1.054",
            "ports": {"5432/tcp": [{"HostPort": "58422", "HostIp": "127.0.0.1"}]},
            "running": True,
            "id": "synthetic-owned-container",
        }

    def tearDown(self):
        self.directory.cleanup()

    def test_docker_name_project_image_port_and_running_are_independent_guards(self):
        cases = [
            ("name", "/supabase_db_legacy-project"),
            ("labels", {"com.supabase.cli.project": "legacy-project"}),
            ("image", "supabase/postgres:16.4.0"),
            ("image", "evil/supabase/postgres:17.6.1.054"),
            ("image", "ghcr.io/evil/postgres:17.6.1.054"),
            ("image", "ghcr.io/supabase/postgres:16.4.0"),
            ("ports", {"5432/tcp": [{"HostPort": "54322"}]}),
            ("ports", {}),
            ("running", False),
        ]
        for key, wrong in cases:
            info = copy.deepcopy(self.container)
            info[key] = wrong
            with self.subTest(key=key, value=wrong), patch.object(
                self.runtime, "run", return_value=(0, json.dumps(info))
            ), self.assertRaises(RuntimeError):
                self.runtime.inspect_database(required=True)

    def test_official_registry_mirrors_of_postgres_17_are_accepted(self):
        for image in (
            "public.ecr.aws/supabase/postgres:17.6.1.054",
            "ghcr.io/supabase/postgres:17.6.1.054",
            "supabase/postgres:17.6.1.054",
        ):
            info = copy.deepcopy(self.container)
            info["image"] = image
            with self.subTest(image=image), patch.object(
                self.runtime, "run", return_value=(0, json.dumps(info))
            ):
                self.assertEqual(self.runtime.inspect_database(required=True), info)

    def test_every_port_binding_must_match_and_inspection_avoids_config_env(self):
        info = copy.deepcopy(self.container)
        info["ports"]["5432/tcp"].append({"HostPort": "54322", "HostIp": "::"})
        with patch.object(
            self.runtime, "run", return_value=(0, json.dumps(info))
        ) as run, self.assertRaises(RuntimeError):
            self.runtime.inspect_database(required=True)
        self.assertNotIn(".Config.Env", " ".join(run.call_args.args[0]))
        self.assertIn(DB_CONTAINER, run.call_args.args[0])

    def test_missing_container_is_allowed_only_before_start_and_cli_errors_fail_closed(
        self,
    ):
        with patch.object(
            self.runtime, "run", side_effect=[(1, "No such object: fixture"), (0, "")]
        ):
            self.assertIsNone(self.runtime.inspect_database(required=False))
        with patch.object(
            self.runtime, "run", return_value=(1, "No such object: fixture")
        ):
            with self.assertRaises(RuntimeError):
                self.runtime.inspect_database(required=True)
        with patch.object(
            self.runtime,
            "run",
            side_effect=[(1, "error: no such object: fixture"), (0, "")],
        ):
            self.assertIsNone(self.runtime.inspect_database(required=False))
        with patch.object(
            self.runtime, "run", return_value=(1, "permission denied private-detail")
        ), self.assertRaises(RuntimeError) as error:
            self.runtime.inspect_database(required=False)
        self.assertNotIn("private-detail", str(error.exception))

    def test_sql_rechecks_container_before_exact_owned_psql_and_stops_on_error(self):
        with patch.object(self.runtime, "inspect_database") as inspect, patch.object(
            self.runtime, "run", return_value=(0, "synthetic-result\n")
        ) as run:
            self.assertEqual(self.runtime.sql("SELECT 1;"), "synthetic-result")
        inspect.assert_called_once_with(required=True)
        command = run.call_args.args[0]
        self.assertEqual(command[:3], ["docker", "exec", DB_CONTAINER])
        self.assertIn("ON_ERROR_STOP=1", command)
        self.assertEqual(command[-2:], ["-c", "SELECT 1;"])

    def test_history_rejects_foreign_versions_and_untracked_existing_schema(self):
        sources = [Path("202610120001_study_foundation.sql")]
        cases = [
            ({"study": True, "history": True}, "202610120001\n999999999999"),
            ({"study": True, "history": False}, None),
            ({"study": False, "history": True}, "202610120001"),
        ]
        for status, history in cases:
            replies = [json.dumps(status)] + ([] if history is None else [history])
            with self.subTest(status=status, history=history), patch.object(
                self.runtime, "sql", side_effect=replies
            ), self.assertRaises(RuntimeError):
                self.runtime.check_history(sources)

    def test_staged_migrations_with_stopped_database_cannot_trigger_automatic_start(
        self,
    ):
        staged = self.runtime.workdir / "supabase/migrations"
        staged.mkdir(parents=True)
        (staged / "202610120001_study_foundation.sql").write_text("BEGIN; COMMIT;")
        with patch.object(self.runtime, "docker_preflight"), patch.object(
            self.runtime, "prepare", return_value=[]
        ), patch.object(
            self.runtime, "inspect_database", return_value={"running": False}
        ), patch.object(
            self.runtime, "run"
        ) as run, self.assertRaisesRegex(
            RuntimeError, "unverified automatic replay"
        ):
            self.runtime.bootstrap(start_only=False)
        run.assert_not_called()

    def test_start_only_existing_stack_does_not_run_cli_or_apply_staged_migrations(
        self,
    ):
        with patch.object(self.runtime, "docker_preflight"), patch.object(
            self.runtime, "prepare", return_value=[]
        ), patch.object(
            self.runtime, "inspect_database", return_value={"running": True}
        ), patch.object(
            self.runtime, "run"
        ) as run, patch(
            "local_database.emit"
        ) as emit:
            self.runtime.bootstrap(start_only=True)
        run.assert_not_called()
        self.assertFalse(emit.call_args.kwargs["migrations_applied"])

    def test_disabled_migrations_api_and_auth_are_rejected_before_start(self):
        config = tomllib.loads(CONFIG_SOURCE.read_text())
        for group, nested in (("db", "migrations"), ("api", None), ("auth", None)):
            altered = copy.deepcopy(config)
            target = altered[group] if nested is None else altered[group][nested]
            target["enabled"] = False
            with self.subTest(group=group, nested=nested), self.assertRaises(
                RuntimeError
            ):
                Bootstrap.validate_config(altered)

    def test_history_allows_prefix_before_upgrade_but_rejects_holes_and_incomplete_completion(
        self,
    ):
        sources = [Path(f"20261012000{i}_study_step.sql") for i in range(1, 4)]
        status = json.dumps({"study": True, "history": True})
        with patch.object(self.runtime, "sql", side_effect=[status, "202610120001"]):
            self.runtime.check_history(sources)
        with patch.object(
            self.runtime, "sql", side_effect=[status, "202610120001\n202610120003"]
        ), self.assertRaisesRegex(RuntimeError, "ordered source prefix"):
            self.runtime.check_history(sources)
        with patch.object(
            self.runtime, "sql", side_effect=[status, "202610120001"]
        ), self.assertRaisesRegex(RuntimeError, "incomplete after application"):
            self.runtime.check_history(sources, complete=True)
        with patch.object(
            self.runtime,
            "sql",
            side_effect=[status, "202610120001\n202610120002\n202610120003"],
        ):
            self.runtime.check_history(sources, complete=True)

    def test_successful_cli_exit_with_partial_history_cannot_emit_ready(self):
        sources = self.runtime.prepare()
        first = sources[0].name.split("_", 1)[0]
        replies = [
            json.dumps({"study": False, "history": False}),
            json.dumps({"study": True, "history": True}),
            first,
        ]
        with patch.object(self.runtime, "docker_preflight"), patch.object(
            self.runtime, "inspect_database", side_effect=[None, self.container]
        ), patch.object(
            self.runtime, "run", return_value=(0, "CLI success without all migrations")
        ) as run, patch.object(
            self.runtime, "sql", side_effect=replies
        ), patch(
            "local_database.emit"
        ) as emit, self.assertRaisesRegex(
            RuntimeError, "incomplete after application"
        ):
            self.runtime.bootstrap(start_only=False)
        self.assertEqual(run.call_args.args[0][:3], ["supabase", "migration", "up"])
        self.assertNotIn("ready", [call.args[0] for call in emit.call_args_list])

    def test_ci_bootstrap_discovery_covers_both_guard_suites(self):
        workflow = (REPO_ROOT / ".github/workflows/pipelineCI.yml").read_text()
        study_job = workflow.split("  testes-studies:", 1)[1].split(
            "  testes-flutter:", 1
        )[0]
        patterns = re.findall(
            r"python -m unittest discover -s scripts/studies -p ['\"]([^'\"]+)['\"]",
            study_job,
        )
        for filename in ("test_local_bootstrap.py", "test_review_bootstrap.py"):
            with self.subTest(filename=filename):
                self.assertTrue(any(fnmatch.fnmatch(filename, p) for p in patterns))

    def test_runtime_migration_bytes_are_not_silently_overwritten(self):
        sources = self.runtime.prepare()
        active = self.runtime.workdir / "supabase/migrations"
        first = sources[0]
        destination = active / first.name
        destination.write_text("-- historical runtime bytes\n")
        with self.assertRaisesRegex(RuntimeError, "refusing to overwrite history"):
            self.runtime.prepare()
        self.assertEqual(destination.read_text(), "-- historical runtime bytes\n")

    def test_unexpected_runtime_sql_is_rejected_before_cli(self):
        self.runtime.prepare()
        foreign = self.runtime.workdir / "supabase/migrations/foreign.sql"
        foreign.write_text("-- unrelated migration\n")
        with patch.object(self.runtime, "run") as run, self.assertRaisesRegex(
            RuntimeError, "unexpected entry"
        ):
            self.runtime.prepare()
        run.assert_not_called()
        self.assertEqual(foreign.read_text(), "-- unrelated migration\n")


if __name__ == "__main__":
    unittest.main()
