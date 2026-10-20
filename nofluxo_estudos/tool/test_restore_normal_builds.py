import importlib.util
import json
import os
from pathlib import Path
import tempfile
import unittest
import zipfile

spec = importlib.util.spec_from_file_location(
    "normal_restore", Path(__file__).with_name("restore_normal_builds.py")
)
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


class NormalAuditTest(unittest.TestCase):
    def test_secret_scanner_checks_all_three_encodings(self):
        secret = "synthetic-sensitive-password"
        for encoding in ("utf-8", "utf-16-le", "utf-16-be"):
            self.assertEqual(
                module.inspect_bytes(b"prefix" + secret.encode(encoding), {secret}),
                (1, 0),
            )

    def test_public_anon_is_excluded_but_qa_and_provider_are_loaded(self):
        with tempfile.TemporaryDirectory() as temp:
            file = Path(temp) / "private.json"
            file.write_text(
                json.dumps(
                    {
                        "SUPABASE_ANON_KEY": "public-value",
                        "STUDY_TEST_A_PASSWORD": "synthetic-A",
                        "STUDY_TEST_B_PASSWORD": "synthetic-B",
                        "ANTHROPIC_API_KEY": "fake-provider-value",
                    }
                )
            )
            os.chmod(file, 0o600)
            values = module.collect_secrets([file])
            self.assertNotIn("public-value", values)
            self.assertIn("fake-provider-value", values)
            self.assertIn("synthetic-A", values)

    def test_apk_member_scan_rejects_hidden_secret_or_test_entry(self):
        with tempfile.TemporaryDirectory() as temp:
            apk = Path(temp) / "test.apk"
            env = b"SUPABASE_URL=http://127.0.0.1:58421\nSUPABASE_ANON_KEY=sb_publishable_public-only\nAPI_BASE_URL=http://127.0.0.1:58430\n"

            def make(extra):
                with zipfile.ZipFile(apk, "w") as archive:
                    archive.writestr("assets/flutter_assets/.env", env)
                    archive.writestr(
                        "assets/flutter_assets/kernel_blob.bin",
                        b"file:///app/lib/main.dart",
                    )
                    archive.writestr("classes.dex", extra)

            make(b"safe")
            self.assertEqual(
                module.audit_artifact(apk, "android", {"known-private-value"})[
                    "secret_matches"
                ],
                0,
            )
            make("known-private-value".encode("utf-16-le"))
            with self.assertRaises(ValueError):
                module.audit_artifact(apk, "android", {"known-private-value"})
            make(b"integration_test/cold_resume_test.dart")
            with self.assertRaises(ValueError):
                module.audit_artifact(apk, "android", {"known-private-value"})

    def test_generated_ios_config_rejects_stale_define(self):
        import base64

        harness = object.__new__(module.Restore)
        with tempfile.TemporaryDirectory() as temp:
            harness.cwd = Path(temp)
            file = harness.cwd / "ios/Flutter/Generated.xcconfig"
            file.parent.mkdir(parents=True)
            encoded = base64.b64encode(b"STUDY_COLD_PHASE=resume").decode()
            file.write_text("FLUTTER_TARGET=lib/main.dart\nDART_DEFINES=" + encoded)
            with self.assertRaises(ValueError):
                harness.check_generated("ios")


if __name__ == "__main__":
    unittest.main()
