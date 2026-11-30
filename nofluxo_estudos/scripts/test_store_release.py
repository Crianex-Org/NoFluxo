import argparse
from contextlib import contextmanager
import json
import plistlib
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import store_release as stores


class FakePlay:
    def __init__(self, failure=None):
        self.calls = []
        self.failure = failure

    @contextmanager
    def edit(self):
        yield "test-edit"

    def track(self, eid):
        return {
            "track": "production",
            "releases": [{"versionCodes": ["20"], "status": "completed"}],
        }

    def upload(self, eid, artifact):
        self.calls.append(("UPLOAD", eid, None))
        return {"versionCode": 21, "sha256": "abc"}

    def call(self, method, path, body=None):
        self.calls.append((method, path, body))
        if method == "GET":
            return {"bundles": []}
        if ":commit" in path and self.failure is not None:
            raise stores.StoreError(self.failure, "POST /edits/test-edit:commit")
        return {}


class StoreWorkflowSafety(unittest.TestCase):
    def test_ipa_selection_handles_brand_rename_without_guessing_among_builds(self):
        with tempfile.TemporaryDirectory() as tmp:
            folder = Path(tmp)
            for name in ("NoFluxo dos Estudos.ipa", "Project Agave.ipa"):
                artifact = folder / name
                artifact.touch()
                self.assertEqual(stores.ipa_artifact(folder), artifact)
                artifact.unlink()
            with self.assertRaises(ValueError):
                stores.ipa_artifact(folder)
            for name in ("old.ipa", "new.ipa"):
                (folder / name).touch()
            with self.assertRaises(ValueError):
                stores.ipa_artifact(folder)

    def identity(self):
        return {
            "platform": "android",
            "package": stores.release.PACKAGE,
            "version_name": "1.0.1",
            "version_code": 21,
            "artifact_sha256": "abc",
        }

    def test_production_payload_and_non_cancelling_commit(self):
        api = FakePlay()
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "receipt.json"
            result = stores.android_flow(
                api, Path("unused"), self.identity(), "New signup", path
            )
            self.assertEqual(result["phase"], "submitted_for_review")
            put = next(c for c in api.calls if c[0] == "PUT")
            self.assertEqual(put[2]["track"], "production")
            self.assertEqual(put[2]["releases"][0]["status"], "completed")
            self.assertEqual(put[2]["releases"][0]["versionCodes"], ["21"])
            commit = next(c for c in api.calls if ":commit" in c[1])
            self.assertIn("changesNotSentForReview=false", commit[1])
            self.assertIn("changesInReviewBehavior=ERROR_IF_IN_REVIEW", commit[1])
            self.assertNotIn("country", json.dumps(put[2]))
            before = len(api.calls)
            stores.android_flow(
                api, Path("unused"), self.identity(), "New signup", path
            )
            self.assertEqual(len(api.calls), before)

    def test_uncertain_commit_cannot_be_retried(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "receipt.json"
            with self.assertRaises(stores.StoreError):
                stores.android_flow(
                    FakePlay(0), Path("unused"), self.identity(), "Notes", path
                )
            self.assertEqual(
                json.loads(path.read_text())["phase"], "commit_outcome_unknown"
            )
            with self.assertRaisesRegex(ValueError, "uncertain outcome"):
                stores.android_flow(
                    FakePlay(), Path("unused"), self.identity(), "Notes", path
                )

    def test_permission_failure_does_not_claim_submission(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "receipt.json"
            with self.assertRaises(stores.StoreError):
                stores.android_flow(
                    FakePlay(403), Path("unused"), self.identity(), "Notes", path
                )
            self.assertEqual(json.loads(path.read_text())["phase"], "commit_rejected")

    def test_old_or_unfinished_production_is_never_overwritten(self):
        for current in [
            {"releases": [{"versionCodes": ["21"], "status": "completed"}]},
            {"releases": [{"versionCodes": ["20"], "status": "inProgress"}]},
            {"releases": [{"versionCodes": ["20"], "status": "draft"}]},
            {"releases": [{"versionCodes": ["20"], "status": "halted"}]},
        ]:
            with self.assertRaises(ValueError):
                stores.production_track(21, "1.0.1", "Notes", current)

    def test_uncertain_commit_edit_is_preserved(self):
        api = object.__new__(stores.Play)
        calls = []

        def call(method, path, body=None):
            calls.append((method, path))
            return {"id": "edit"}

        api.call = call
        with self.assertRaises(stores.StoreError):
            with api.edit():
                raise stores.StoreError(0, "POST /edits/edit:commit")
        self.assertFalse(any(m == "DELETE" for m, p in calls))

    def test_probe_edit_is_discarded(self):
        api = object.__new__(stores.Play)
        calls = []
        api.call = lambda m, p, b=None: calls.append((m, p)) or {"id": "edit"}
        with api.edit():
            pass
        self.assertEqual(calls, [("POST", "/edits"), ("DELETE", "/edits/edit")])

    def test_new_archive_minimum_ios_is_enforced(self):
        with tempfile.TemporaryDirectory() as tmp:
            archive = Path(tmp)
            app = archive / "Products/Applications/Runner.app"
            (app / "Frameworks").mkdir(parents=True)
            for minimum in ["13.0", "14.8", "15.0", "16.0"]:
                (app / "Info.plist").write_bytes(
                    plistlib.dumps({"MinimumOSVersion": minimum})
                )
                entitlements = {"com.apple.developer.applesignin": ["Default"]}

                def command_output(command, **kwargs):
                    if "--entitlements" in command:
                        return plistlib.dumps(entitlements).decode()
                    if "cms" in command:
                        return plistlib.dumps({"Entitlements": entitlements}).decode()
                    return ""

                with patch.object(
                    stores.release, "run", side_effect=command_output
                ) as run:
                    if int(minimum.split(".")[0]) < 15:
                        with self.assertRaisesRegex(ValueError, "ITMS-90068"):
                            stores.release.validate_archive(archive)
                        run.assert_not_called()
                    else:
                        stores.release.validate_archive(archive)
                        self.assertEqual(run.call_count, 3)

    def test_apple_only_releases_approved_version(self):
        for state in [
            "WAITING_FOR_REVIEW",
            "IN_REVIEW",
            "PREPARE_FOR_SUBMISSION",
            "REJECTED",
        ]:
            with tempfile.TemporaryDirectory() as tmp:
                with self.assertRaisesRegex(ValueError, "PENDING_DEVELOPER_RELEASE"):
                    stores.apple_release(
                        None,
                        {"id": "v", "attributes": {"appStoreState": state}},
                        Path(tmp) / "receipt.json",
                    )

    def test_apple_release_request_is_scoped_and_recorded(self):
        calls = []

        class API:
            def call(self, method, path, body=None):
                calls.append((method, path, body))
                return {
                    "data": {
                        "attributes": {"appStoreState": "PROCESSING_FOR_APP_STORE"}
                    }
                }

        with tempfile.TemporaryDirectory() as tmp:
            result = stores.apple_release(
                API(),
                {
                    "id": "right-version",
                    "attributes": {"appStoreState": "PENDING_DEVELOPER_RELEASE"},
                },
                Path(tmp) / "r.json",
            )
        self.assertEqual(result["phase"], "release_requested")
        self.assertEqual(
            calls[0][2]["data"]["relationships"]["appStoreVersion"]["data"]["id"],
            "right-version",
        )

    def test_apple_draft_with_foreign_items_is_not_submitted(self):
        calls = []

        class API:
            def call(self, method, path, body=None):
                calls.append((method, path))
                if path.startswith("reviewSubmissions?"):
                    return {
                        "data": [
                            {"id": "r", "attributes": {"state": "READY_FOR_REVIEW"}}
                        ]
                    }
                return {
                    "data": [
                        {
                            "relationships": {
                                "appStoreVersion": {"data": {"id": "foreign"}}
                            }
                        }
                    ]
                }

        with tempfile.TemporaryDirectory() as tmp:
            with self.assertRaisesRegex(ValueError, "unrelated"):
                stores.apple_submit(
                    API(),
                    {
                        "id": "v",
                        "attributes": {"appStoreState": "PREPARE_FOR_SUBMISSION"},
                    },
                    Path(tmp) / "r.json",
                )
        self.assertTrue(all(m == "GET" for m, p in calls))

    def test_version_stamp_preserves_other_work_and_matches_telemetry(self):
        with tempfile.TemporaryDirectory() as tmp:
            app = Path(tmp)
            (app / "lib/data").mkdir(parents=True)
            (app / "pubspec.yaml").write_text(
                "name: dirty-local-name\nversion: 1.0.1+21\n\n# keep this work\n"
            )
            (app / "lib/data/app_version.dart").write_text(
                "// keep this comment\nconst appVersion = '1.0.1';\n"
            )
            stores.stamp_version(app, "1.0.2", 22)
            self.assertEqual(
                (app / "pubspec.yaml").read_text(),
                "name: dirty-local-name\nversion: 1.0.2+22\n\n# keep this work\n",
            )
            self.assertEqual(
                (app / "lib/data/app_version.dart").read_text(),
                "// keep this comment\nconst appVersion = '1.0.2';\n",
            )

    def test_mismatched_source_version_is_not_silently_overwritten(self):
        with tempfile.TemporaryDirectory() as tmp:
            app = Path(tmp)
            (app / "lib/data").mkdir(parents=True)
            (app / "pubspec.yaml").write_text("version: 1.0.1+21\n")
            source = app / "lib/data/app_version.dart"
            source.write_text("const appVersion = '9.0.0';\n")
            with self.assertRaises(ValueError):
                stores.stamp_version(app, "1.0.2", 22)
            self.assertIn("9.0.0", source.read_text())

    def test_plan_does_not_construct_network_clients_or_build(self):
        with tempfile.TemporaryDirectory() as tmp:
            notes = Path(tmp) / "notes.txt"
            notes.write_text("New signup")
            with patch.object(stores, "Play") as play, patch.object(
                stores, "Apple"
            ) as apple, patch.object(stores.release, "run") as run:
                self.assertEqual(
                    stores.main(
                        [
                            "android",
                            "--version",
                            "1.0.2",
                            "--build-number",
                            "22",
                            "--notes-file",
                            str(notes),
                            "--build",
                            "--submit-review",
                        ]
                    ),
                    0,
                )
                play.assert_not_called()
                apple.assert_not_called()
                run.assert_not_called()

    def test_apple_locked_version_requires_same_build(self):
        class API:
            def versions(self):
                return [
                    {
                        "id": "v",
                        "attributes": {
                            "versionString": "1.0.1",
                            "appStoreState": "WAITING_FOR_REVIEW",
                        },
                    }
                ]

            def call(self, *args):
                return {"data": {"attributes": {"version": "21"}}}

        args = argparse.Namespace(
            version="1.0.1", build_number=22, release_approved=False
        )
        with self.assertRaisesRegex(ValueError, "different build"):
            stores.ios_flow(API(), args, {}, "Notes", Path("unused"))


if __name__ == "__main__":
    unittest.main()
