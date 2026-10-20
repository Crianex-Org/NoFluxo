"""Bootstrap refusal tests; no Docker, network, credentials or migrations."""

import copy
import json
import os
from pathlib import Path
import tempfile
import tomllib
import unittest
from unittest.mock import patch

from local_database import Bootstrap, CONFIG_SOURCE, LOCAL_TMP_ROOT, safe_json


class LocalBootstrapTests(unittest.TestCase):
    def setUp(self):
        self.runtime = tempfile.TemporaryDirectory(
            prefix="study-bootstrap-tests-", dir=LOCAL_TMP_ROOT
        )
        self.root = Path(self.runtime.name)

    def tearDown(self):
        self.runtime.cleanup()

    def test_refuses_root_and_repository_workdirs_before_mutation(self):
        for path in (LOCAL_TMP_ROOT, CONFIG_SOURCE.parents[2]):
            with self.subTest(path=path), self.assertRaises(RuntimeError):
                Bootstrap(path)

    def test_symlink_and_linked_project_refuse_before_cli(self):
        target = self.root / "real"
        target.mkdir()
        symlink = self.root / "link"
        symlink.symlink_to(target, target_is_directory=True)
        with self.assertRaisesRegex(RuntimeError, "symlink"):
            Bootstrap(symlink)
        runtime = Bootstrap(target)
        temp = target / "supabase/.temp"
        temp.mkdir(parents=True)
        (temp / "project-ref").write_text("foreign-project")
        with self.assertRaisesRegex(RuntimeError, "linked"), patch.object(
            runtime, "run"
        ) as cli:
            runtime.prepare()
        cli.assert_not_called()

    def test_config_rejects_other_ports_seed_and_declarative_schema(self):
        config = tomllib.loads(CONFIG_SOURCE.read_text())
        Bootstrap.validate_config(config)
        for group, field, wrong in (("db", "port", 5432), ("api", "port", 54321)):
            altered = copy.deepcopy(config)
            altered[group][field] = wrong
            with self.assertRaises(RuntimeError):
                Bootstrap.validate_config(altered)
        for field in ("seed", "migrations"):
            altered = copy.deepcopy(config)
            altered["db"][field] = {
                "sql_paths" if field == "seed" else "schema_paths": ["foreign.sql"]
            }
            with self.assertRaises(RuntimeError):
                Bootstrap.validate_config(altered)

    def test_subprocess_environment_drops_hosted_database_credentials(self):
        keys = {
            "SUPABASE_ACCESS_TOKEN": "private-fixture",
            "PGPASSWORD": "private-fixture",
            "DATABASE_URL": "postgres://remote",
        }
        with patch.dict(os.environ, keys):
            runtime = Bootstrap(self.root / "owned")
        for key in keys:
            self.assertNotIn(key, runtime.env)
        self.assertEqual(runtime.env["SUPABASE_TELEMETRY_DISABLED"], "true")
        self.assertEqual(runtime.logs.stat().st_mode & 0o777, 0o700)

    def test_remote_docker_is_rejected_before_inspection(self):
        runtime = Bootstrap(self.root / "owned")
        runtime.env["DOCKER_HOST"] = "ssh://remote-host"
        with patch.object(runtime, "run") as cli, self.assertRaisesRegex(
            RuntimeError, "Remote Docker"
        ):
            runtime.docker_preflight()
        cli.assert_not_called()
        runtime.env.pop("DOCKER_HOST")
        with patch.object(
            runtime, "run", return_value=(0, json.dumps("tcp://remote:2375"))
        ), self.assertRaisesRegex(RuntimeError, "Unix-socket"):
            runtime.docker_preflight()

    def test_redacts_nested_credentials_jwt_and_connection_password(self):
        result = safe_json(
            {
                "secret": "fixture",
                "nested": [{"db": "postgres://local:fixture@127.0.0.1/db"}],
                "value": "eyJabc.def.ghi",
            }
        )
        self.assertNotIn("fixture", json.dumps(result))
        self.assertNotIn("eyJabc", json.dumps(result))
        self.assertIn("[REDACTED]", json.dumps(result))


if __name__ == "__main__":
    unittest.main()
