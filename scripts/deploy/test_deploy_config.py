"""Testes da configuração de deploy dos estudos (sem rede, sem segredos)."""

import contextlib
import io
import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent))

import deploy_config as dc  # noqa: E402
import deploy_local as dl  # noqa: E402

TOKEN = "123456:bot-token-value"


class StudiesApiConfigTest(unittest.TestCase):
    def test_comment_keys_are_optional_not_required(self):
        cfg = dc.APPS["studies-api"]
        for key in (
            "TELEGRAM_BOT_TOKEN",
            "TELEGRAM_CHAT_IDS",
            "STUDY_COMMENTS_ENABLED",
        ):
            self.assertIn(key, cfg.deploy_env_optional_keys)
            self.assertNotIn(key, cfg.deploy_env_keys)

    def test_optional_keys_are_absent_from_env_when_unset(self):
        cfg = dc.APPS["studies-api"]
        required = {k: "x" for k in cfg.deploy_env_keys}
        with mock.patch.dict(os.environ, required, clear=True):
            env = dl._collect_deploy_env(cfg)
        self.assertNotIn("TELEGRAM_BOT_TOKEN", env)
        self.assertEqual(env["NODE_ENV"], "production")

    def test_optional_keys_are_forwarded_when_set(self):
        cfg = dc.APPS["studies-api"]
        values = {k: "x" for k in cfg.deploy_env_keys}
        values.update(
            {
                "TELEGRAM_BOT_TOKEN": TOKEN,
                "TELEGRAM_CHAT_IDS": "42,-100123",
                "STUDY_COMMENTS_ENABLED": "true",
            }
        )
        with mock.patch.dict(os.environ, values, clear=True):
            env = dl._collect_deploy_env(cfg)
        self.assertEqual(env["STUDY_COMMENTS_ENABLED"], "true")


class FrontendConfigTest(unittest.TestCase):
    def test_studies_api_url_is_a_static_build_arg_and_a_dockerfile_arg(self):
        cfg = dc.APPS["frontend"]
        self.assertEqual(
            cfg.build_arg_static["PUBLIC_STUDIES_API_URL"],
            "https://no-fluxo-api-estudos.crianex.com",
        )
        dockerfile = (
            Path(__file__).resolve().parents[2] / "k8s.frontend-svelte.Dockerfile"
        ).read_text()
        self.assertIn(
            "ARG PUBLIC_STUDIES_API_URL=https://no-fluxo-api-estudos.crianex.com",
            dockerfile,
        )


class RedeployDryRunTest(unittest.TestCase):
    def test_dry_run_masks_env_values(self):
        cfg = dc.APPS["studies-api"]
        values = {k: "secret-" + k for k in cfg.deploy_env_keys}
        values["TELEGRAM_BOT_TOKEN"] = TOKEN
        with tempfile.TemporaryDirectory() as tmp, mock.patch.dict(
            os.environ, values, clear=True
        ):
            state = mock.Mock(buildId="sha256:abc")
            out = io.StringIO()
            with mock.patch.object(
                dl, "load_state", return_value=state
            ), mock.patch.object(Path, "exists", return_value=True):
                with contextlib.redirect_stdout(out):
                    rc = dl.run_redeploy(
                        cfg=cfg,
                        api_url="http://deploy.invalid",
                        api_key="unused",
                        timeout_s=1.0,
                        state_file=Path(tmp) / "state.json",
                        wait=False,
                        wait_timeout=1,
                        stream_logs=False,
                        dry_run=True,
                    )
        self.assertEqual(rc, 0)
        printed = out.getvalue()
        self.assertNotIn(TOKEN, printed)
        self.assertNotIn("secret-STUDY_DATABASE_URL", printed)
        self.assertIn("<set>", printed)


if __name__ == "__main__":
    unittest.main()
