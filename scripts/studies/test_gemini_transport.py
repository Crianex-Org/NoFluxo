#!/usr/bin/env python3
"""Offline Gemini cap, transport and vector-contract regressions."""
import io
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

import embed_gemini as gemini

FAKE_SECRET = "gemini-fake-only-not-a-real-secret"


class GeminiTransportTests(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory(
            prefix="gemini-tests-", dir="/private/tmp"
        )
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name)
        self.receipts = self.root / "fixed-shared-receipts"
        self.receipts.mkdir(mode=0o700)
        patcher = patch.object(gemini, "RECEIPTS_DIR", self.receipts)
        patcher.start()
        self.addCleanup(patcher.stop)

    def ledger(self, reservation=0, actual=0, requests=0):
        value = {
            "cap_usd": 0.5,
            "reserved_usd": reservation,
            "actual_estimated_usd": actual,
            "requests": requests,
        }
        gemini.common.private_write(self.receipts / "budget-ledger.json", value)
        return value

    def test_timeout_one_call_fences_changed_outputs_and_models(self):
        opener = Mock()
        opener.open.side_effect = TimeoutError("transport " + FAKE_SECRET)
        with patch.object(gemini.urllib.request, "build_opener", return_value=opener):
            with self.assertRaises(gemini.SafeError) as raised:
                gemini.request_embeddings(
                    "gemini-embedding-001",
                    "query",
                    [("q", "texto")],
                    lambda: FAKE_SECRET,
                )
            self.assertNotIn(FAKE_SECRET, str(raised.exception))
            self.assertEqual(opener.open.call_count, 1)
            with self.assertRaises(gemini.SafeError):
                gemini.request_embeddings(
                    "gemini-embedding-001",
                    "query",
                    [("q", "texto")],
                    lambda: FAKE_SECRET,
                )
            self.assertEqual(opener.open.call_count, 1)
        paths = list(self.receipts.glob("request-*.json"))
        self.assertEqual(gemini.common.read_json(paths[0])["state"], "delivery_unknown")
        with patch.object(
            gemini, "load_key", side_effect=AssertionError("No real credential")
        ) as loader:
            for output_name, model in [
                ("a", "gemini-embedding-001"),
                ("b", "gemini-embedding-2"),
            ]:
                with self.assertRaises(gemini.SafeError):
                    gemini.run(
                        [model],
                        self.root / output_name,
                        "v",
                        {"d": "new"},
                        {"q": "changed"},
                    )
            loader.assert_not_called()
        for path in self.receipts.glob("*.json"):
            self.assertNotIn(FAKE_SECRET, path.read_text())

    def test_cap_survives_output_changes_and_blocks_key_access(self):
        original = self.ledger(reservation=0.5)
        with patch.object(
            gemini,
            "load_key",
            side_effect=AssertionError("No credential when exhausted"),
        ) as loader, patch.object(gemini.urllib.request, "build_opener") as build:
            for output_name in ("first-output", "another-output"):
                with self.assertRaises(gemini.SafeError):
                    gemini.run(
                        ["gemini-embedding-2"],
                        self.root / output_name,
                        "v",
                        {"d": "document"},
                        {"q": "query"},
                    )
            loader.assert_not_called()
            build.assert_not_called()
        self.assertEqual(
            gemini.common.read_json(self.receipts / "budget-ledger.json"), original
        )
        self.assertEqual(list(self.receipts.glob("request-*.json")), [])

    def test_crash_gap_reconciles_actual_without_releasing_reservations(self):
        original = self.ledger(reservation=0.2, actual=0.001, requests=2)
        gemini.common.private_write(
            self.receipts / "request-a.json",
            {"state": "completed", "gross_estimated_usd": 0.02},
        )
        gemini.common.private_write(
            self.receipts / "request-b.json",
            {"state": "completed", "gross_estimated_usd": 0.03},
        )
        actual = gemini.global_fence()
        self.assertEqual(actual, {**original, "actual_estimated_usd": 0.05})
        self.assertEqual(gemini.global_fence(), actual)

    def test_same_ids_changed_text_rejects_cached_profile(self):
        docs, queries = {"d": "document"}, {"q": "query"}
        expected = gemini.expected_profile(
            "gemini-embedding-001", 512, "v", docs, queries
        )
        path = self.root / "profile.json"
        vector = [1.0] + [0.0] * 511
        gemini.common.private_write(
            path,
            {"profile": expected, "documents": {"d": vector}, "queries": {"q": vector}},
        )
        self.assertTrue(gemini.common.valid_cache(path, expected, docs, queries))
        changed = gemini.expected_profile(
            "gemini-embedding-001", 512, "v", docs, {"q": "changed"}
        )
        self.assertFalse(gemini.common.valid_cache(path, changed, docs, queries))

    def test_vector_rejects_boolean_nan_wrong_dimension_and_zero(self):
        for vector in ([True, 0], [float("nan"), 1], [float("inf"), 1], [1], [0, 0]):
            with self.subTest(vector=str(vector)), self.assertRaises(gemini.SafeError):
                gemini.checked_vector(vector, 2)

    def test_finite_huge_vectors_normalize_without_overflow(self):
        vector = gemini.checked_vector([1e308, 1e308], 2)
        self.assertAlmostEqual(sum(value * value for value in vector), 1.0)
        with self.assertRaises(gemini.SafeError):
            gemini.checked_vector([1.7e308, 1.7e308], 2)

    def test_each_input_gets_own_vector_and_secret_is_header_only(self):
        opener = Mock()
        seen_models, batch_sizes = [], []

        def response(request, timeout):
            self.assertNotIn(FAKE_SECRET, request.full_url)
            self.assertTrue(request.full_url.startswith(gemini.BASE_URL))
            self.assertNotIn("?", request.full_url)
            self.assertEqual(request.get_header("X-goog-api-key"), FAKE_SECRET)
            payload = json.loads(request.data)
            self.assertNotIn(FAKE_SECRET, json.dumps(payload))
            single = "content" in payload
            requests = [payload] if single else payload["requests"]
            batch_sizes.append(len(requests))
            vectors = []
            for item in requests:
                model = item["model"].split("/")[1]
                seen_models.append(model)
                self.assertEqual(len(item["content"]["parts"]), 1)
                settings = item["embedContentConfig"]
                self.assertFalse(settings["autoTruncate"])
                if model == "gemini-embedding-001":
                    self.assertIn(
                        settings["taskType"], ["RETRIEVAL_DOCUMENT", "RETRIEVAL_QUERY"]
                    )
                else:
                    self.assertTrue(single)
                    self.assertEqual(len(requests), 1)
                    self.assertTrue(request.full_url.endswith(":embedContent"))
                    self.assertNotIn("taskType", settings)
                    self.assertTrue(
                        item["content"]["parts"][0]["text"].startswith(
                            ("task: search result | query: ", "title: none | text: ")
                        )
                    )
                vectors.append(
                    {"values": [1.0] + [0.0] * (settings["outputDimensionality"] - 1)}
                )
            body = {"embedding": vectors[0]} if single else {"embeddings": vectors}
            body["usageMetadata"] = {"promptTokenCount": 1}
            return io.BytesIO(json.dumps(body).encode())

        opener.open.side_effect = response
        docs, queries = {"d1": "first document", "d2": "second", "d3": "third"}, {
            "q1": "query",
            "q2": "other",
        }
        output = self.root / "vectors"
        with patch.object(
            gemini.urllib.request, "build_opener", return_value=opener
        ), patch.object(gemini, "load_key", return_value=FAKE_SECRET), patch(
            "builtins.print"
        ):
            gemini.run(list(gemini.MODELS), output, "v", docs, queries)
        self.assertEqual(opener.open.call_count, 9)
        self.assertIn(2, batch_sizes)
        self.assertEqual(set(seen_models), set(gemini.MODELS))
        profiles = list(output.glob("*.json"))
        self.assertEqual(len(profiles), 5)
        for path in profiles:
            data = gemini.common.read_json(path)
            dimension = data["profile"]["dimension"]
            self.assertEqual(set(data["documents"]), set(docs))
            self.assertEqual(set(data["queries"]), set(queries))
            for vector in [*data["documents"].values(), *data["queries"].values()]:
                self.assertEqual(len(vector), dimension)
                self.assertAlmostEqual(sum(value * value for value in vector), 1)
        for path in self.root.rglob("*.json"):
            self.assertNotIn(FAKE_SECRET, path.read_text())
            self.assertEqual(path.stat().st_mode & 0o777, 0o600)
        with patch.object(
            gemini, "load_key", side_effect=AssertionError("Cache must not read key")
        ), patch.object(
            gemini.urllib.request,
            "build_opener",
            side_effect=AssertionError("Cache must not call provider"),
        ), patch(
            "builtins.print"
        ):
            gemini.run(list(gemini.MODELS), output, "v", docs, queries)

    def test_aggregation_wrong_count_fences_subsequent_calls(self):
        opener = Mock()
        opener.open.return_value = io.BytesIO(
            json.dumps({"embeddings": [{"values": [1.0] + [0.0] * 767}]}).encode()
        )
        with patch.object(gemini.urllib.request, "build_opener", return_value=opener):
            with self.assertRaises(gemini.SafeError):
                gemini.request_embeddings(
                    "gemini-embedding-001",
                    "query",
                    [("q1", "one"), ("q2", "two")],
                    lambda: FAKE_SECRET,
                )
            with self.assertRaises(gemini.SafeError):
                gemini.request_embeddings(
                    "gemini-embedding-001",
                    "query",
                    [("q3", "other")],
                    lambda: FAKE_SECRET,
                )
        self.assertEqual(opener.open.call_count, 1)

    def test_invalid_response_diagnostic_is_whitelisted_and_durable(self):
        opener = Mock()
        result = {
            "embedding": {"values": [1.0] + [0.0] * 3071},
            "usageMetadata": {"promptTokenCount": 17, "private": FAKE_SECRET},
            FAKE_SECRET: FAKE_SECRET,
        }
        opener.open.return_value = io.BytesIO(json.dumps(result).encode())
        with patch.object(gemini.urllib.request, "build_opener", return_value=opener):
            with self.assertRaises(gemini.SafeError) as raised:
                gemini.request_embeddings(
                    "gemini-embedding-001",
                    "document",
                    [("d", "text")],
                    lambda: FAKE_SECRET,
                )
        self.assertIn("wrong_dimension", str(raised.exception))
        receipt = gemini.common.read_json(next(self.receipts.glob("request-*.json")))
        self.assertEqual(receipt["state"], "invalid_provider_response")
        self.assertEqual(receipt["http_status"], 200)
        failure = receipt["validation_failure"]
        self.assertEqual(failure["reported_dimensions"], [3072])
        self.assertEqual(failure["expected_dimension"], 768)
        self.assertEqual(failure["reported_count"], 1)
        self.assertEqual(failure["reported_tokens"], 17)
        self.assertNotIn(FAKE_SECRET, json.dumps(receipt))
        self.assertNotIn("values", json.dumps(failure))
        self.assertEqual(opener.open.call_count, 1)
        with self.assertRaises(gemini.SafeError):
            gemini.global_fence()

    def test_null_optional_usage_is_unreported_and_legacy_fields_agree(self):
        vector = [1.0] + [0.0] * 767
        vectors, tokens = gemini.validate_response(
            {"embedding": {"values": vector}, "usageMetadata": None},
            [("q", "text")],
            "gemini-embedding-001",
            200,
        )
        self.assertIsNone(tokens)
        self.assertEqual(len(vectors["q"]), 768)
        payload, _, _, _ = gemini.bundle(
            "gemini-embedding-001", "query", [("q", "text")]
        )
        self.assertEqual(payload["taskType"], payload["embedContentConfig"]["taskType"])
        self.assertEqual(payload["outputDimensionality"], 768)
        self.assertEqual(
            payload["outputDimensionality"],
            payload["embedContentConfig"]["outputDimensionality"],
        )
        self.assertFalse(payload["embedContentConfig"]["autoTruncate"])

    def test_manual_known_http200_costs_full_reservation_and_never_replays(self):
        _, _, identity, _ = gemini.bundle(
            "gemini-embedding-001", "query", [("q", "failed text")]
        )
        original = self.ledger(reservation=0.02, actual=0, requests=1)
        receipt = {
            "state": "reconciled_invalid_response",
            "original_state": "invalid_provider_response",
            "original_request_sha256": identity,
            "http_status": 200,
            "manually_reconciled": True,
            "reconciliation_note": "Parent/operator reconciliation under authorized benchmark, not content validation",
            "validation_failure": {
                "reason_code": "unavailable",
                "diagnostic_not_retained": True,
            },
            "reservation_usd": 0.02,
            "gross_estimated_usd": 0.02,
        }
        gemini.common.private_write(
            self.receipts / ("request-" + identity + ".json"), receipt
        )
        self.assertEqual(
            gemini.global_fence(), {**original, "actual_estimated_usd": 0.02}
        )
        key_provider = Mock(side_effect=AssertionError("No credential for replay"))
        with patch.object(gemini.urllib.request, "build_opener") as build:
            with self.assertRaises(gemini.SafeError):
                gemini.request_embeddings(
                    "gemini-embedding-001",
                    "query",
                    [("q", "failed text")],
                    key_provider,
                )
            key_provider.assert_not_called()
            build.assert_not_called()
        receipt["original_state"] = "delivery_unknown"
        gemini.common.private_write(
            self.receipts / ("request-" + identity + ".json"), receipt
        )
        with self.assertRaises(gemini.SafeError):
            gemini.global_fence()

    def test_incomplete_manual_reconciliation_is_refused(self):
        identity = "a" * 64
        self.ledger(reservation=0.02, requests=1)
        receipt = {
            "state": "reconciled_invalid_response",
            "original_state": "invalid_provider_response",
            "original_request_sha256": identity,
            "http_status": 200,
            "manually_reconciled": True,
            "reconciliation_note": "Authorized operator transport reconciliation",
            "validation_failure": {"reason_code": "unavailable"},
            "reservation_usd": 0.02,
            "gross_estimated_usd": 0.02,
        }
        invalid_fields = {
            "reconciliation_note": "",
            "manually_reconciled": False,
            "gross_estimated_usd": 0.001,
            "original_request_sha256": "b" * 64,
        }
        for field, value in invalid_fields.items():
            with self.subTest(field=field):
                gemini.common.private_write(
                    self.receipts / ("request-" + identity + ".json"),
                    {**receipt, field: value},
                )
                with self.assertRaises(gemini.SafeError):
                    gemini.global_fence()

    def test_001_compatibility_payload_has_new_identity(self):
        payload, endpoint, actual_identity, _ = gemini.bundle(
            "gemini-embedding-001", "query", [("q", "text")]
        )
        historical = {
            key: value
            for key, value in payload.items()
            if key not in ("taskType", "outputDimensionality")
        }
        historical_identity = gemini.common.digest(
            {"endpoint": endpoint, "payload": historical, "ids": ["q"]}
        )
        self.assertNotEqual(actual_identity, historical_identity)
        self.assertEqual(payload["taskType"], "RETRIEVAL_QUERY")

    def test_pacing_waits_on_input_and_token_windows(self):
        for count, bound in [(90, 0), (1, 25_000)]:
            with self.subTest(count=count, bound=bound):
                gemini.common.private_write(
                    self.receipts / "request-window.json",
                    {
                        "state": "completed",
                        "started_at": 100.0,
                        "batch_size": count,
                        "reserved_token_bound": bound,
                    },
                )
                clock = [130.0]
                sleeps = []

                def advance(seconds):
                    self.assertLessEqual(seconds, 1)
                    sleeps.append(seconds)
                    clock[0] += seconds

                with patch.object(
                    gemini.time, "time", side_effect=lambda: clock[0]
                ), patch.object(gemini.time, "sleep", side_effect=advance), patch(
                    "builtins.print"
                ):
                    gemini.pace_batch(1, 1)
                self.assertEqual(sum(sleeps), 30)
                self.assertGreaterEqual(clock[0], 160)

    def test_pacing_legacy_receipt_uses_mtime_conservatively(self):
        path = self.receipts / "request-old.json"
        gemini.common.private_write(
            path, {"state": "completed", "reservation_usd": 0.0001}
        )
        mtime = path.stat().st_mtime
        clock = [mtime + 30]
        sleeps = []

        def advance(seconds):
            sleeps.append(seconds)
            clock[0] += seconds

        with patch.object(
            gemini.time, "time", side_effect=lambda: clock[0]
        ), patch.object(gemini.time, "sleep", side_effect=advance), patch(
            "builtins.print"
        ):
            gemini.pace_batch(1, 1)
        self.assertEqual(sum(sleeps), 30)

    def test_fresh_429_persists_context_and_only_safe_quota_diagnostics(self):
        body = {
            "error": {
                "message": FAKE_SECRET,
                "details": [
                    {
                        "@type": "type.googleapis.com/google.rpc.QuotaFailure",
                        "violations": [
                            {
                                "quotaValue": "100",
                                "description": FAKE_SECRET,
                                "quotaId": FAKE_SECRET,
                            }
                        ],
                    },
                    {
                        "@type": "type.googleapis.com/google.rpc.RetryInfo",
                        "retryDelay": "31.2s",
                    },
                ],
            }
        }
        error = gemini.urllib.error.HTTPError(
            gemini.BASE_URL,
            429,
            FAKE_SECRET,
            {"private": FAKE_SECRET},
            io.BytesIO(json.dumps(body).encode()),
        )
        self.addCleanup(error.close)
        opener = Mock()
        opener.open.side_effect = error
        with patch.object(gemini.urllib.request, "build_opener", return_value=opener):
            with self.assertRaises(gemini.SafeError):
                gemini.request_embeddings(
                    "gemini-embedding-001",
                    "document",
                    [("d", "text")],
                    lambda: FAKE_SECRET,
                    resume_reconciled_rate_limits=True,
                )
            with self.assertRaises(gemini.SafeError):
                gemini.request_embeddings(
                    "gemini-embedding-001",
                    "document",
                    [("changed", "other")],
                    lambda: FAKE_SECRET,
                    resume_reconciled_rate_limits=True,
                )
        self.assertEqual(opener.open.call_count, 1)
        receipt = gemini.common.read_json(next(self.receipts.glob("request-*.json")))
        self.assertEqual(receipt["state"], "failed_http")
        self.assertEqual(receipt["model"], "gemini-embedding-001")
        self.assertEqual(receipt["input_type"], "document")
        self.assertEqual(receipt["batch_size"], 1)
        self.assertIsInstance(receipt["started_at"], float)
        self.assertGreater(receipt["reserved_token_bound"], 0)
        self.assertEqual(receipt["http_diagnostics"]["quota_values"], [100])
        self.assertEqual(receipt["http_diagnostics"]["quota_violation_count"], 1)
        self.assertEqual(receipt["http_diagnostics"]["retry_delay_seconds"], 31.2)
        self.assertNotIn(FAKE_SECRET, json.dumps(receipt))

    def test_manual_429_tail_split_reuses_97_completed_documents(self):
        docs = {f"d{index:03d}": f"document {index}" for index in range(110)}
        pairs = list(docs.items())
        batches = [pairs[:1]] + [
            pairs[index : index + 32] for index in range(1, 110, 32)
        ]
        for batch in batches[:-1]:
            _, _, identity, upper = gemini.bundle(
                "gemini-embedding-001", "document", batch
            )
            gemini.common.private_write(
                self.receipts / ("request-" + identity + ".json"),
                {
                    "state": "completed",
                    "model": "gemini-embedding-001",
                    "input_type": "document",
                    "dimension": 768,
                    "vectors": {key: [1.0] + [0.0] * 767 for key, _ in batch},
                    "reported_tokens": 1,
                    "reserved_token_bound": upper,
                    "token_cost_basis": "provider-reported",
                    "gross_estimated_usd": 0,
                    "reservation_usd": 0,
                    "milliseconds": 1,
                    "batch_size": len(batch),
                    "request_sha256": identity,
                    "started_at": 0,
                },
            )
        tail = batches[-1]
        _, _, tail_identity, upper = gemini.bundle(
            "gemini-embedding-001", "document", tail
        )
        self.ledger(reservation=0.02, actual=0, requests=5)
        manual = {
            "state": "reconciled_rate_limit",
            "original_state": "failed_http",
            "original_request_sha256": tail_identity,
            "http_status": 429,
            "manually_reconciled": True,
            "reconciliation_note": "Parent transport reconciliation under authorized benchmark",
            "reservation_usd": 0.02,
            "gross_estimated_usd": 0.02,
            "batch_size": 13,
            "reserved_token_bound": upper,
            "started_at": 0,
        }
        path = self.receipts / ("request-" + tail_identity + ".json")
        gemini.common.private_write(path, manual)
        forbidden_loader = Mock(side_effect=AssertionError("Explicit resume required"))
        with self.assertRaises(gemini.SafeError):
            gemini.request_embeddings(
                "gemini-embedding-001", "document", tail, forbidden_loader
            )
        forbidden_loader.assert_not_called()
        sent = []
        opener = Mock()

        def response(request, timeout):
            payload = json.loads(request.data)
            rows = payload.get("requests", [payload])
            sent.append([row["content"]["parts"][0]["text"] for row in rows])
            vectors = [{"values": [1.0] + [0.0] * 767} for _ in rows]
            body = (
                {"embedding": vectors[0]} if len(rows) == 1 else {"embeddings": vectors}
            )
            body["usageMetadata"] = {"promptTokenCount": 1}
            return io.BytesIO(json.dumps(body).encode())

        opener.open.side_effect = response
        with patch.object(
            gemini.urllib.request, "build_opener", return_value=opener
        ), patch.object(gemini, "load_key", return_value=FAKE_SECRET), patch(
            "builtins.print"
        ):
            gemini.run(
                ["gemini-embedding-001"],
                self.root / "resumed",
                "v",
                docs,
                {"q": "query"},
                resume_reconciled_rate_limits=True,
            )
        self.assertEqual([len(row) for row in sent], [6, 7, 1])
        self.assertEqual(sent[0] + sent[1], [text for _, text in tail])
        self.assertEqual(gemini.common.read_json(path), manual)
        self.assertGreater(gemini.read_ledger()["reserved_usd"], 0.02)
        self.assertGreater(gemini.read_ledger()["actual_estimated_usd"], 0.02)
        self.assertEqual(gemini.read_ledger()["requests"], 8)

    def test_model2_rejects_batch_before_key_or_transport(self):
        loader = Mock(side_effect=AssertionError("No key for unsupported batch"))
        with patch.object(gemini.urllib.request, "build_opener") as build:
            with self.assertRaises(gemini.SafeError):
                gemini.request_embeddings(
                    "gemini-embedding-2",
                    "query",
                    [("q1", "one"), ("q2", "two")],
                    loader,
                )
            loader.assert_not_called()
            build.assert_not_called()

    def test_redirect_is_refused_and_oversize_does_not_touch_key(self):
        with self.assertRaises(gemini.SafeError):
            gemini.common.NoRedirect().redirect_request(
                None, None, 302, "redirect", {}, "https://another-host.invalid/"
            )
        loader = Mock(side_effect=AssertionError("No credential for oversized input"))
        with patch.object(gemini.urllib.request, "build_opener") as build:
            with self.assertRaises(gemini.SafeError):
                gemini.request_embeddings(
                    "gemini-embedding-001", "document", [("d", "x" * 2048)], loader
                )
            loader.assert_not_called()
            build.assert_not_called()


if __name__ == "__main__":
    unittest.main()
