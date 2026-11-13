"""Bundle-library uploads must not modify tracks or cancel reviews."""

import hashlib
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

import play_upload


class LibraryUploadSafety(unittest.TestCase):
    def fixture(self, directory, existing=None, commit_status=200):
        artifact = Path(directory) / "app.aab"
        artifact.write_bytes(b"synthetic-bundle")
        key = Path(directory) / "credential.json"
        key.write_text("{}")
        digest = hashlib.sha256(artifact.read_bytes()).hexdigest()
        identity = {"version_code": 23, "artifact_sha256": digest}
        calls = []

        def call(method, url, token, body=None, *args):
            calls.append((method, url))
            if url.endswith("/edits"):
                return 200, {"id": "fixture-edit"}
            if method == "GET" and url.endswith("/bundles"):
                return 200, {"bundles": existing or []}
            if "/bundles?" in url:
                return 200, {"versionCode": 23, "sha256": digest}
            if ":commit?" in url:
                return commit_status, {}
            return 200, {}

        return (
            artifact,
            {"GOOGLE_PLAY_SERVICE_ACCOUNT_JSON": str(key)},
            identity,
            calls,
            call,
        )

    def test_library_upload_never_changes_tracks_and_refuses_review_cancellation(self):
        with tempfile.TemporaryDirectory() as directory:
            artifact, store, identity, calls, call = self.fixture(directory)
            with patch.object(play_upload, "validate_aab", return_value=identity):
                play_upload.upload(
                    artifact,
                    store,
                    library_only=True,
                    call=call,
                    get_token=lambda path: "synthetic-token",
                )
            self.assertFalse(any(method in {"PUT", "PATCH"} for method, _ in calls))
            self.assertFalse(any("/tracks/" in url for _, url in calls))
            commit = next(url for method, url in calls if ":commit?" in url)
            self.assertNotIn("changesNotSentForReview", commit)
            self.assertIn("changesInReviewBehavior=ERROR_IF_IN_REVIEW", commit)
            receipt = json.loads(artifact.with_suffix(".aab.upload.json").read_text())
            self.assertEqual(receipt["status"], "committed_bundle_library")
            self.assertIsNone(receipt["track"])

    def test_matching_existing_digest_is_reused_without_upload_or_commit(self):
        with tempfile.TemporaryDirectory() as directory:
            artifact, store, identity, _, _ = self.fixture(directory)
            _, _, _, calls, call = self.fixture(
                directory, [{"versionCode": 23, "sha256": identity["artifact_sha256"]}]
            )
            with patch.object(play_upload, "validate_aab", return_value=identity):
                play_upload.upload(
                    artifact,
                    store,
                    library_only=True,
                    call=call,
                    get_token=lambda path: "synthetic-token",
                )
            self.assertFalse(
                any("/bundles?" in url or ":commit?" in url for _, url in calls)
            )
            self.assertTrue(any(method == "DELETE" for method, _ in calls))

    def test_different_existing_digest_fails_without_modifying_any_release(self):
        with tempfile.TemporaryDirectory() as directory:
            artifact, store, identity, calls, call = self.fixture(
                directory, [{"versionCode": 23, "sha256": "different"}]
            )
            with patch.object(play_upload, "validate_aab", return_value=identity):
                with self.assertRaisesRegex(ValueError, "digest differs"):
                    play_upload.upload(
                        artifact,
                        store,
                        library_only=True,
                        call=call,
                        get_token=lambda path: "synthetic-token",
                    )
            self.assertFalse(
                any("/bundles?" in url or ":commit?" in url for _, url in calls)
            )

    def test_uncertain_commit_cannot_be_retried_or_discarded_blindly(self):
        with tempfile.TemporaryDirectory() as directory:
            artifact, store, identity, calls, call = self.fixture(
                directory, commit_status=500
            )
            with patch.object(play_upload, "validate_aab", return_value=identity):
                with self.assertRaises(ValueError):
                    play_upload.upload(
                        artifact,
                        store,
                        library_only=True,
                        call=call,
                        get_token=lambda path: "synthetic-token",
                    )
                self.assertFalse(any(method == "DELETE" for method, _ in calls))
                token = Mock()
                with self.assertRaisesRegex(ValueError, "uncertain"):
                    play_upload.upload(
                        artifact, store, library_only=True, call=call, get_token=token
                    )
                token.assert_not_called()
