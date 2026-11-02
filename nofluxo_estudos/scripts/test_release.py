import json
from datetime import datetime, timedelta
from pathlib import Path
import tempfile
import struct
import unittest
from unittest.mock import patch

import release
import play_upload


class ReleaseSafety(unittest.TestCase):
    def test_ios_profile_rejects_wrong_team_development_enterprise_and_expiry(self):
        valid = {
            "TeamIdentifier": [release.TEAM],
            "Entitlements": {
                "application-identifier": release.TEAM + "." + release.BUNDLE,
                "get-task-allow": False,
            },
            "ExpirationDate": datetime.now() + timedelta(days=30),
            "UUID": "test-profile",
        }
        self.assertEqual(release.app_store_profile(valid)["team_id"], release.TEAM)
        for change in [
            {"TeamIdentifier": ["OTHERTEAM"]},
            {"ProvisionedDevices": ["device"]},
            {"ProvisionsAllDevices": True},
            {"ExpirationDate": datetime.now() - timedelta(days=1)},
            {
                "Entitlements": {
                    "application-identifier": release.TEAM + "." + release.BUNDLE,
                    "get-task-allow": True,
                }
            },
        ]:
            with self.assertRaises(ValueError):
                release.app_store_profile({**valid, **change})

    def test_new_ios_archive_requires_signed_and_profile_apple_entitlement(self):
        release.require_apple_sign_in({"com.apple.developer.applesignin": ["Default"]})
        for invalid in (
            {},
            {"com.apple.developer.applesignin": []},
            {"com.apple.developer.applesignin": "Default"},
        ):
            with self.assertRaises(ValueError):
                release.require_apple_sign_in(invalid)

    def test_16kb_elf_gate_checks_actual_load_segments(self):
        data = bytearray(120)
        data[:6] = b"\x7fELF\x02\x01"
        struct.pack_into("<Q", data, 32, 64)
        struct.pack_into("<HH", data, 54, 56, 1)
        struct.pack_into("<I", data, 64, 1)
        struct.pack_into("<Q", data, 112, 16384)
        release.elf_16kb(data)
        struct.pack_into("<Q", data, 112, 4096)
        with self.assertRaises(ValueError):
            release.elf_16kb(data)

    def config(self, app, **changes):
        values = {
            **release.ORIGINS,
            "SUPABASE_ANON_KEY": "sb_publishable_test",
            **changes,
        }
        (app / ".env.production").write_text(
            "\n".join(f"{k}={v}" for k, v in values.items())
        )

    def test_production_origins_and_public_keys_only(self):
        with tempfile.TemporaryDirectory() as folder:
            app = Path(folder)
            self.config(app)
            self.assertEqual(
                release.configuration(app, {}),
                {**release.ORIGINS, "SUPABASE_ANON_KEY": "sb_publishable_test"},
            )
            for changes in [
                {"API_BASE_URL": "http://localhost:58430"},
                {"SUPABASE_ANON_KEY": "sb_secret_privileged"},
                {"ASC_KEY_ID": "NEVER_BUNDLE"},
            ]:
                self.config(app, **changes)
                with self.assertRaises(ValueError):
                    release.configuration(app, {})

    def test_shell_overrides_and_no_code_execution(self):
        with tempfile.TemporaryDirectory() as folder:
            app = Path(folder)
            self.config(app)
            self.assertEqual(
                release.configuration(
                    app, {"SUPABASE_ANON_KEY": "sb_publishable_override"}
                )["SUPABASE_ANON_KEY"],
                "sb_publishable_override",
            )
            env = app / "literal.env"
            env.write_text('KEY="$(touch /tmp/never-execute)"\n')
            self.assertEqual(
                release.read_env(env)["KEY"], "$(touch /tmp/never-execute)"
            )

    def test_bundled_env_is_restored_on_build_failure(self):
        with tempfile.TemporaryDirectory() as folder:
            app = Path(folder)
            env = app / ".env"
            original = b"LOCAL_CONFIGURATION=keep-exactly\n"
            env.write_bytes(original)
            env.chmod(0o640)
            values = {**release.ORIGINS, "SUPABASE_ANON_KEY": "sb_publishable_test"}
            with self.assertRaises(RuntimeError):
                with release.bundled_environment(app, values):
                    self.assertNotIn("ASC", env.read_text())
                    raise RuntimeError("Build failed")
            self.assertEqual(env.read_bytes(), original)
            self.assertEqual(env.stat().st_mode & 0o777, 0o640)
            self.assertFalse((app / ".release-backup.env").exists())

    def test_abandoned_backup_and_symlink_fail_closed(self):
        with tempfile.TemporaryDirectory() as folder:
            app = Path(folder)
            (app / ".release-backup.env").write_text("recover me")
            with self.assertRaises(ValueError):
                with release.bundled_environment(app, {}):
                    pass
            self.assertEqual((app / ".release-backup.env").read_text(), "recover me")

    def test_version_override_changes_build_number_not_marketing_version(self):
        with tempfile.TemporaryDirectory() as folder:
            app = Path(folder)
            (app / "pubspec.yaml").write_text("version: 1.0.0+1\n")
            self.assertEqual(release.version(app, 7), ("1.0.0", 7))
            for invalid in (0, -1, 2100000001):
                with self.assertRaises(ValueError):
                    release.version(app, invalid)
            self.assertEqual((app / "pubspec.yaml").read_text(), "version: 1.0.0+1\n")

    def test_aab_rejects_wrong_identity_low_target_and_debuggable(self):
        xml = '<manifest xmlns:android="http://schemas.android.com/apk/res/android" package="com.crianex.nofluxo_estudos" android:versionCode="2" android:versionName="1.0.3"><uses-sdk android:targetSdkVersion="36"/><application android:debuggable="false"/></manifest>'
        self.assertEqual(release.manifest_identity(xml)["version_code"], 2)
        self.assertEqual(release.manifest_identity(xml)["version_name"], "1.0.3")
        for wrong in [
            xml.replace(release.PACKAGE, "com.paycheck.runter"),
            xml.replace(' android:versionName="1.0.3"', ""),
            xml.replace('android:versionName="1.0.3"', 'android:versionName=""'),
            xml.replace('"36"', '"35"'),
            xml.replace('"false"', '"true"'),
        ]:
            with self.assertRaises(ValueError):
                release.manifest_identity(wrong)

    def test_uploader_only_adds_internal_draft_and_preserves_completed(self):
        existing = [{"status": "completed", "versionCodes": ["1"]}]
        data = play_upload.draft_track("internal", 2, "new", existing)
        self.assertEqual(data["releases"][0], existing[0])
        self.assertEqual(data["releases"][1]["status"], "draft")
        for track, releases in [
            ("production", []),
            ("internal", [{"status": "draft"}]),
            ("internal", [{"status": "completed", "versionCodes": ["2"]}]),
        ]:
            with self.assertRaises(ValueError):
                play_upload.draft_track(track, 2, "new", releases)

    def test_upload_commit_failure_keeps_uncertain_outcome_no_retry(self):
        with tempfile.TemporaryDirectory() as folder:
            aab = Path(folder) / "app.aab"
            aab.write_bytes(b"aab")
            key = Path(folder) / "key.json"
            key.write_text("{}")
            calls = []

            def call(method, url, token, body=None, *args):
                calls.append((method, url))
                if url.endswith("/edits"):
                    return 200, {"id": "edit1"}
                if method == "GET":
                    return 200, {"releases": []}
                if "/bundles?" in url:
                    return 200, {"versionCode": 2}
                if ":commit?" in url:
                    raise TimeoutError("uncertain")
                return 200, {}

            with patch.object(
                play_upload,
                "validate_aab",
                return_value={"version_code": 2, "artifact_sha256": "hash"},
            ):
                with self.assertRaises(TimeoutError):
                    play_upload.upload(
                        aab,
                        {"GOOGLE_PLAY_SERVICE_ACCOUNT_JSON": str(key)},
                        call=call,
                        get_token=lambda p: "not-real",
                    )
            self.assertEqual(sum(":commit?" in u for _, u in calls), 1)
            self.assertFalse(any(m == "DELETE" for m, _ in calls))
            receipt = json.loads(aab.with_suffix(".aab.upload.json").read_text())
            self.assertEqual(receipt["status"], "commit_outcome_requires_console_check")


if __name__ == "__main__":
    unittest.main()
