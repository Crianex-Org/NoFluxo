#!/usr/bin/env python3
"""Secret-safe embedding transport regressions; no network/model/database calls."""
import io
import json
import sys
import tempfile
import types
import unittest
import urllib.error
from pathlib import Path
from unittest.mock import Mock, patch

sys.path.insert(0, str(Path(__file__).resolve().parent))
import embed_retrieval as embed


FAKE_SECRET = "test-only-secret-never-a-real-key"


class EmbeddingTransportTests(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory(
            prefix="study-transport-", dir="/private/tmp"
        )
        self.addCleanup(self.temporary.cleanup)
        self.output = Path(self.temporary.name)

    def receipts_directory(self):
        path = self.output / "receipts"
        path.mkdir(mode=0o700)
        return path

    def fake_env(self, text, mode=0o600):
        path = self.output / ".env.local"
        path.write_text(text)
        path.chmod(mode)
        return path

    def test_dual_key_file_selects_voyage_without_google_leak(self):
        google = "fake-google-test-only"
        self.fake_env(
            "# Shared benchmark credentials\nGOOGLE_API_KEY='"
            + google
            + "'\nVOYAGE_API_KEY=\""
            + FAKE_SECRET
            + '"\n'
        )
        with patch.object(embed, "ROOT", self.output), patch.object(
            embed.subprocess, "run", return_value=types.SimpleNamespace(returncode=0)
        ) as ignored:
            self.assertEqual(embed.load_key(), FAKE_SECRET)
        self.assertEqual(
            ignored.call_args.args[0], ["git", "check-ignore", "-q", ".env.local"]
        )
        self.assertEqual(ignored.call_args.kwargs["cwd"], self.output)

    def test_dual_key_parser_refuses_duplicates_unknown_and_invalid_values(self):
        cases = [
            "VOYAGE_API_KEY=a\nVOYAGE_API_KEY=b\n",
            "VOYAGE_API_KEY=a\nGOOGLE_API_KEY=b\nGOOGLE_API_KEY=c\n",
            "VOYAGE_API_KEY=a\nUNKNOWN_KEY=b\n",
            "GOOGLE_API_KEY=b\n",
            'VOYAGE_API_KEY="has whitespace"\n',
            "VOYAGE_API_KEY=a\nGOOGLE_API_KEY=\n",
        ]
        with patch.object(embed, "ROOT", self.output), patch.object(
            embed.subprocess, "run", return_value=types.SimpleNamespace(returncode=0)
        ):
            for text in cases:
                with self.subTest(text_kind=cases.index(text)):
                    self.fake_env(text)
                    with self.assertRaises(embed.SafeError) as raised:
                        embed.load_key()
                    self.assertNotIn(text, str(raised.exception))

    def test_dual_key_file_still_requires_private_ignored_regular_file(self):
        text = "VOYAGE_API_KEY=a\nGOOGLE_API_KEY=b\n"
        with patch.object(embed, "ROOT", self.output):
            self.fake_env(text, 0o644)
            with patch.object(embed.subprocess, "run") as ignored:
                with self.assertRaises(embed.SafeError):
                    embed.load_key()
                ignored.assert_not_called()
            self.fake_env(text)
            with patch.object(
                embed.subprocess,
                "run",
                return_value=types.SimpleNamespace(returncode=1),
            ):
                with self.assertRaises(embed.SafeError):
                    embed.load_key()

    def test_timeout_is_one_call_and_durable_fence_blocks_changed_input(self):
        receipts = self.receipts_directory()
        opener = Mock()
        opener.open.side_effect = TimeoutError("Transport detail " + FAKE_SECRET)
        with patch.object(embed.urllib.request, "build_opener", return_value=opener):
            with self.assertRaises(embed.SafeError) as raised:
                embed.hosted_request(
                    receipts, "voyage-4", 512, "query", [("q", "texto")], FAKE_SECRET, 1
                )
            self.assertNotIn(FAKE_SECRET, str(raised.exception))
            self.assertIn("unknown", str(raised.exception))
            self.assertEqual(opener.open.call_count, 1)
            with self.assertRaises(embed.SafeError):
                embed.hosted_request(
                    receipts, "voyage-4", 512, "query", [("q", "texto")], FAKE_SECRET, 1
                )
            self.assertEqual(opener.open.call_count, 1)
        stored = list(receipts.glob("request-*.json"))
        self.assertEqual(len(stored), 1)
        self.assertEqual(embed.read_json(stored[0])["state"], "delivery_unknown")
        with patch.object(
            embed, "load_key", side_effect=AssertionError("No credential access")
        ) as loader:
            with self.assertRaises(embed.SafeError):
                embed.hosted_run(
                    types.SimpleNamespace(budget_usd=1),
                    "v",
                    {"d": "new document"},
                    {"q": "changed query"},
                    self.output,
                )
            loader.assert_not_called()
        self.assertNotIn(FAKE_SECRET, stored[0].read_text())

    def test_exhausted_reservation_sends_no_request(self):
        receipts = self.receipts_directory()
        ledger = {"reserved_usd": 1.0, "actual_estimated_usd": 0.01, "requests": 7}
        embed.private_write(receipts / "budget-ledger.json", ledger)
        with patch.object(embed.urllib.request, "build_opener") as build:
            with self.assertRaises(embed.SafeError):
                embed.hosted_request(
                    receipts,
                    "voyage-4",
                    512,
                    "document",
                    [("d", "nonempty")],
                    FAKE_SECRET,
                    1,
                )
            build.assert_not_called()
        self.assertEqual(embed.read_json(receipts / "budget-ledger.json"), ledger)
        self.assertEqual(list(receipts.glob("request-*.json")), [])

    def test_actual_ledger_repairs_completed_receipt_crash_window(self):
        receipts = self.receipts_directory()
        ledger = {
            "reserved_usd": 0.12,
            "actual_estimated_usd": 0.01,
            "requests": 2,
            "audit_tag": "retained",
        }
        embed.private_write(receipts / "budget-ledger.json", ledger)
        embed.private_write(
            receipts / "request-a.json",
            {"state": "completed", "gross_estimated_usd": 0.05},
        )
        embed.private_write(
            receipts / "request-b.json",
            {"state": "completed", "gross_estimated_usd": 0.03},
        )
        embed.reconcile_actual_cost(receipts)
        repaired = embed.read_json(receipts / "budget-ledger.json")
        self.assertEqual(repaired, {**ledger, "actual_estimated_usd": 0.08})
        embed.reconcile_actual_cost(receipts)
        self.assertEqual(embed.read_json(receipts / "budget-ledger.json"), repaired)
        self.assertEqual(
            (receipts / "budget-ledger.json").stat().st_mode & 0o777, 0o600
        )

    def test_same_id_changed_text_invalidates_profile_cache(self):
        docs, queries = {"d": "document"}, {"q": "query"}
        profile = embed.profile("test", "m", "m", 2, "r", "v", docs, queries)
        path = self.output / "profile.json"
        embed.private_write(
            path,
            {
                "profile": profile,
                "documents": {"d": [0.6, 0.8]},
                "queries": {"q": [0.8, 0.6]},
            },
        )
        self.assertTrue(embed.valid_cache(path, profile, docs, queries))
        changed_doc = embed.profile(
            "test", "m", "m", 2, "r", "v", {"d": "changed"}, queries
        )
        changed_query = embed.profile(
            "test", "m", "m", 2, "r", "v", docs, {"q": "changed"}
        )
        self.assertFalse(embed.valid_cache(path, changed_doc, docs, queries))
        self.assertFalse(embed.valid_cache(path, changed_query, docs, queries))

    def test_completed_profiles_receipts_and_cache_never_store_secret(self):
        opener = Mock()

        def response(request, timeout):
            payload = json.loads(request.data)
            self.assertEqual(request.full_url, embed.ENDPOINT)
            self.assertEqual(
                request.get_header("Authorization"), "Bearer " + FAKE_SECRET
            )
            self.assertFalse(payload["truncation"])
            dimension = payload["output_dimension"]
            body = {
                "data": [
                    {"index": index, "embedding": [1.0] + [0.0] * (dimension - 1)}
                    for index, _ in enumerate(payload["input"])
                ],
                "usage": {"total_tokens": 3},
            }
            return io.BytesIO(json.dumps(body).encode())

        opener.open.side_effect = response
        args = types.SimpleNamespace(budget_usd=1)
        docs, queries = {"d": "document"}, {"q": "query"}
        with patch.object(
            embed.urllib.request, "build_opener", return_value=opener
        ), patch.object(embed, "load_key", return_value=FAKE_SECRET):
            embed.hosted_run(args, "v", docs, queries, self.output)
        self.assertEqual(opener.open.call_count, 6)
        profiles = list(self.output.glob("*.json"))
        self.assertEqual(len(profiles), 3)
        self.assertTrue(all("profile" in embed.read_json(path) for path in profiles))
        self.assertEqual((self.output / "receipts").stat().st_mode & 0o777, 0o700)
        for path in self.output.rglob("*.json"):
            self.assertNotIn(FAKE_SECRET, path.read_text())
            self.assertEqual(path.stat().st_mode & 0o777, 0o600)
        with patch.object(
            embed.urllib.request,
            "build_opener",
            side_effect=AssertionError("No network after cache"),
        ), patch.object(
            embed, "load_key", side_effect=AssertionError("No credential after cache")
        ):
            embed.hosted_run(args, "v", docs, queries, self.output)

    def test_http_failure_exposes_only_status_not_body_or_headers(self):
        receipts = self.receipts_directory()
        opener = Mock()
        error = urllib.error.HTTPError(
            embed.ENDPOINT,
            429,
            FAKE_SECRET,
            {"Sensitive": FAKE_SECRET},
            io.BytesIO(FAKE_SECRET.encode()),
        )
        self.addCleanup(error.close)
        opener.open.side_effect = error
        with patch.object(embed.urllib.request, "build_opener", return_value=opener):
            with self.assertRaises(embed.SafeError) as raised:
                embed.hosted_request(
                    receipts, "voyage-4", 512, "query", [("q", "texto")], FAKE_SECRET, 1
                )
        self.assertIn("429", str(raised.exception))
        self.assertNotIn(FAKE_SECRET, str(raised.exception))
        self.assertEqual(opener.open.call_count, 1)
        for path in receipts.glob("*.json"):
            self.assertNotIn(FAKE_SECRET, path.read_text())


if __name__ == "__main__":
    unittest.main()
