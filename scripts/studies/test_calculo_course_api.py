"""Offline safety checks for the Cálculo campaign API budget runner."""

import concurrent.futures
import io
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import Mock, patch
import urllib.error

import calculo_course_api as api


def request(text="Revise a derivada de x²."):
    return {
        "model": "claude-sonnet-5-5",
        "max_tokens": 1000,
        "messages": [{"role": "user", "content": text}],
    }


def response(stop="end_turn", usage=None):
    return {
        "id": "msg_offline",
        "type": "message",
        "model": "claude-sonnet-5-5",
        "stop_reason": stop,
        "content": [{"type": "text", "text": "2x"}],
        "usage": usage
        or {
            "input_tokens": 100,
            "output_tokens": 30,
            "cache_creation_input_tokens": 0,
            "cache_read_input_tokens": 0,
        },
    }


class BudgetTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name)
        self.ledger = api.Ledger(self.root / "state")
        self.output = self.root / "out.json"

    def tearDown(self):
        self.temp.cleanup()

    def run_mock(self, payload=None, req=None, transport=None):
        return api.execute(
            req or request(),
            self.output,
            ledger=self.ledger,
            transport=transport
            or Mock(
                return_value=io.BytesIO(json.dumps(payload or response()).encode())
            ),
            key="offline-not-a-real-key",
        )

    def test_success_and_identical_rerun_never_calls_provider_twice(self):
        transport = Mock(return_value=io.BytesIO(json.dumps(response()).encode()))
        first = self.run_mock(transport=transport)
        self.output.unlink()  # Recover output after a successful accounting commit.
        second = self.run_mock(transport=transport)
        self.assertFalse(first["reused"])
        self.assertTrue(second["reused"])
        self.assertEqual(transport.call_count, 1)
        self.assertAlmostEqual(second["actual_estimated_usd"], 0.0005)
        self.assertEqual(second["held_reservations_usd"], 0)
        self.assertEqual(json.loads(self.output.read_text()), response())

    def test_unknown_transport_retains_reservation_and_fences_exact_retry(self):
        transport = Mock(side_effect=TimeoutError("do not expose transport secrets"))
        with self.assertRaisesRegex(api.SafeError, "Uncertain provider outcome"):
            self.run_mock(transport=transport)
        held = self.ledger.summary()["held_reservations_usd"]
        self.assertGreater(held, 0)
        with self.assertRaisesRegex(api.SafeError, "no automatic retry"):
            self.run_mock(transport=transport)
        self.assertEqual(transport.call_count, 1)
        self.assertEqual(self.ledger.summary()["held_reservations_usd"], held)

    def test_http_error_never_exposes_body_or_automatically_retries(self):
        error = urllib.error.HTTPError(
            api.ENDPOINT, 429, "SENSITIVE", {}, io.BytesIO(b"SENSITIVE KEY")
        )
        transport = Mock(side_effect=error)
        with self.assertRaisesRegex(api.SafeError, "HTTP 429") as raised:
            self.run_mock(transport=transport)
        self.assertNotIn("SENSITIVE", str(raised.exception))
        self.assertGreater(self.ledger.summary()["held_reservations_usd"], 0)
        with self.assertRaises(api.SafeError):
            self.run_mock(transport=transport)
        self.assertEqual(transport.call_count, 1)

    def test_truncation_saves_full_partial_response_cost_and_fails_loudly(self):
        transport = Mock(
            return_value=io.BytesIO(json.dumps(response("max_tokens")).encode())
        )
        with self.assertRaisesRegex(api.SafeError, "Output truncated"):
            self.run_mock(transport=transport)
        self.assertEqual(
            json.loads(self.output.read_text())["stop_reason"], "max_tokens"
        )
        self.assertTrue(self.output.with_name("out.json.report.json").exists())
        self.assertAlmostEqual(self.ledger.summary()["actual_estimated_usd"], 0.0005)
        with self.assertRaisesRegex(api.SafeError, "Output truncated"):
            self.run_mock(transport=transport)
        self.assertEqual(transport.call_count, 1)

    def test_missing_usage_retains_full_reservation(self):
        payload = response()
        del payload["usage"]
        with self.assertRaisesRegex(api.SafeError, "accounting/shape"):
            self.run_mock(payload=payload)
        self.assertEqual(self.ledger.summary()["actual_estimated_usd"], 0)
        self.assertGreater(self.ledger.summary()["held_reservations_usd"], 0)

    def test_unknown_model_rejected_before_transport_or_ledger_spend(self):
        req = request()
        req["model"] = "claude-sonnet-latest"
        transport = Mock()
        with self.assertRaisesRegex(api.SafeError, "unpriced"):
            self.run_mock(req=req, transport=transport)
        transport.assert_not_called()
        self.assertEqual(self.ledger.summary()["requests"], 0)

    def test_sonnet55_disabled_rejected_and_between_tools_accepted_locally(self):
        req = {**request(), "thinking": {"type": "disabled"}}
        transport = Mock()
        with self.assertRaisesRegex(api.SafeError, "between_tools"):
            self.run_mock(req=req, transport=transport)
        transport.assert_not_called()
        req["thinking"] = {"type": "between_tools"}
        self.assertGreater(api.validate_request(req), 0)
        req["thinking"]["display"] = "omitted"
        with self.assertRaises(api.SafeError):
            api.validate_request(req)

    def test_http_provider_validation_is_actionable_without_key_or_headers(self):
        secret = "offline-not-a-real-key"
        body = {
            "type": "error",
            "error": {
                "type": "invalid_request_error",
                "message": "Use between_tools instead of disabled. "
                + secret
                + " sk-ant-api03-EXAMPLE_SECRET",
            },
            "headers": {"x-api-key": secret},
        }
        error = urllib.error.HTTPError(
            api.ENDPOINT, 400, "ignored", {}, io.BytesIO(json.dumps(body).encode())
        )
        with self.assertRaisesRegex(api.SafeError, "between_tools") as raised:
            self.run_mock(transport=Mock(side_effect=error))
        ledger = self.ledger.path.read_text()
        self.assertIn("invalid_request_error", ledger)
        self.assertIn("between_tools", str(raised.exception))
        self.assertNotIn(secret, ledger)
        self.assertNotIn("EXAMPLE_SECRET", ledger)
        self.assertNotIn("headers", ledger)
        self.assertGreater(self.ledger.summary()["held_reservations_usd"], 0)

    def test_only_allowlisted_rate_headers_survive_success_report_and_replay(self):
        body = io.BytesIO(json.dumps(response()).encode())
        body.headers = {
            "anthropic-ratelimit-requests-limit": "50",
            "anthropic-ratelimit-input-tokens-remaining": "90000",
            "anthropic-ratelimit-output-tokens-reset": "2026-10-19T12:00:00Z",
            "x-api-key": "offline-not-a-real-key",
            "set-cookie": "do-not-copy",
            "anthropic-ratelimit-tokens-limit": "offline-not-a-real-key",
        }
        report = self.run_mock(transport=Mock(return_value=body))
        self.assertEqual(len(report["rate_limits"]), 3)
        self.assertNotIn("x-api-key", report["rate_limits"])
        again = self.run_mock()
        self.assertEqual(again["rate_limits"], report["rate_limits"])

    def test_http_rate_headers_have_a_private_error_report(self):
        error = urllib.error.HTTPError(
            api.ENDPOINT,
            429,
            "ignored",
            {
                "retry-after": "30",
                "anthropic-ratelimit-requests-remaining": "0",
                "x-api-key": "offline-not-a-real-key",
            },
            io.BytesIO(
                json.dumps(
                    {"error": {"type": "rate_limit_error", "message": "Wait"}}
                ).encode()
            ),
        )
        with self.assertRaises(api.SafeError):
            self.run_mock(transport=Mock(side_effect=error))
        report = json.loads(self.output.with_name("out.json.report.json").read_text())
        self.assertEqual(report["rate_limits"]["retry-after"], "30")
        self.assertEqual(len(report["rate_limits"]), 2)
        self.assertEqual(report["http_status"], 429)
        self.assertNotIn("offline-not-a-real-key", json.dumps(report))

    def test_structured_schema_supported_and_included_in_reservation_hash(self):
        schema = {
            "type": "object",
            "properties": {"answer": {"type": "string"}},
            "required": ["answer"],
            "additionalProperties": False,
        }
        req = {
            **request(),
            "output_config": {
                "effort": "medium",
                "format": {"type": "json_schema", "schema": schema},
            },
        }
        self.assertGreater(api.validate_request(req), api.validate_request(request()))
        self.assertNotEqual(api.sha(req), api.sha(request()))
        self.run_mock(req=req)
        self.assertEqual(self.ledger.summary()["requests"], 1)

    def test_schema_rejects_external_refs_unsupported_counts_and_open_objects(self):
        schemas = [
            {"$ref": "https://example.test/schema.json"},
            {"type": "array", "items": {"type": "string"}, "minItems": 30},
            {"type": "array", "items": {"type": "string"}, "maxItems": 30},
            {"type": "object", "properties": {"q": {"type": "string"}}},
        ]
        for schema in schemas:
            req = {
                **request(),
                "output_config": {"format": {"type": "json_schema", "schema": schema}},
            }
            with self.assertRaises(api.SafeError):
                api.validate_request(req)
        api.validate_output_schema(
            {"type": "array", "items": {"type": "string"}, "minItems": 1}
        )

    def test_manual_budget_only_sonnet46_with_structured_schema(self):
        req = {
            **request(),
            "model": "claude-sonnet-4-6",
            "max_tokens": 16000,
            "thinking": {"type": "enabled", "budget_tokens": 4096},
            "output_config": {
                "format": {
                    "type": "json_schema",
                    "schema": {
                        "type": "object",
                        "properties": {"answer": {"type": "string"}},
                        "required": ["answer"],
                        "additionalProperties": False,
                    },
                }
            },
        }
        self.assertGreater(api.validate_request(req), 16000 * 15 * 1000)
        req["model"] = "claude-sonnet-5-5"
        with self.assertRaisesRegex(api.SafeError, "manual budgets only"):
            api.validate_request(req)
        req["model"] = "claude-sonnet-4-6"
        for budget in (True, 1023, 8193, 4096.0, "4096"):
            req["thinking"]["budget_tokens"] = budget
            with self.assertRaises(api.SafeError):
                api.validate_request(req)
        req["thinking"]["budget_tokens"] = 4096
        req["max_tokens"] = 4096
        with self.assertRaisesRegex(api.SafeError, "less than max_tokens"):
            api.validate_request(req)
        req["max_tokens"] = 4097
        api.validate_request(req)

    def test_media_tools_fast_mode_and_geographic_modifiers_rejected(self):
        for field, value in [("tools", []), ("speed", "fast"), ("inference_geo", "us")]:
            req = {**request(), field: value}
            with self.assertRaises(api.SafeError):
                api.validate_request(req)
        req = request()
        req["messages"][0]["content"] = [{"type": "image", "source": {}}]
        with self.assertRaises(api.SafeError):
            api.validate_request(req)

    def test_cache_accounting_uses_duration_and_never_undercharges_unknown_ttl(self):
        usage = {
            "input_tokens": 100,
            "output_tokens": 200,
            "cache_creation_input_tokens": 300,
            "cache_read_input_tokens": 400,
            "cache_creation": {
                "ephemeral_5m_input_tokens": 100,
                "ephemeral_1h_input_tokens": 200,
            },
        }
        self.assertEqual(api.actual_cost("claude-sonnet-5-5", usage), 3_290_000)
        del usage["cache_creation"]
        self.assertEqual(api.actual_cost("claude-sonnet-5-5", usage), 3_440_000)
        usage["cache_creation"] = {"ephemeral_5m_input_tokens": 200}
        with self.assertRaisesRegex(api.SafeError, "mismatch"):
            api.actual_cost("claude-sonnet-5-5", usage)

    def test_negative_boolean_missing_or_billable_tool_usage_is_rejected(self):
        for key, value in [
            ("input_tokens", -1),
            ("output_tokens", True),
            ("server_tool_use", {"web_search_requests": 1}),
        ]:
            usage = {**response()["usage"], key: value}
            with self.assertRaises(api.SafeError):
                api.actual_cost("claude-sonnet-5-5", usage)

    def test_atomic_concurrent_reservations_cannot_cross_global_ceiling(self):
        # A small patched ceiling exercises contention without network/spend.
        amount = api.validate_request(request())
        with patch.object(api, "CEILING_NANOUSD", amount * 3):

            def reserve(index):
                try:
                    self.ledger.reserve(request(str(index)), "offline")
                    return True
                except api.SafeError:
                    return False

            with concurrent.futures.ThreadPoolExecutor(max_workers=10) as pool:
                outcomes = list(pool.map(reserve, range(10)))
            self.assertEqual(sum(outcomes), 3)
            self.assertLessEqual(
                self.ledger.summary()["committed_usd"], amount * 3 / 1e9
            )
        self.assertEqual(
            json.loads(self.ledger.path.read_text())["requests"].__len__(), 3
        )

    def test_unknown_prior_outcome_counts_against_future_requests(self):
        amount = api.validate_request(request())
        with patch.object(api, "CEILING_NANOUSD", amount):
            self.ledger.reserve(request(), "first")
            with self.assertRaisesRegex(api.SafeError, "ceiling"):
                self.ledger.reserve(request("Second independent topic"), "second")

    def test_stored_response_tamper_is_detected_without_paid_retry(self):
        self.run_mock()
        path = self.ledger.state / (api.sha(request()) + ".response.json")
        api.atomic_json(path, response("max_tokens"))
        transport = Mock()
        with self.assertRaisesRegex(api.SafeError, "checksum"):
            self.run_mock(transport=transport)
        transport.assert_not_called()

    def test_corrupt_negative_ledger_entry_cannot_reopen_budget(self):
        self.ledger.reserve(request(), "first")
        value = json.loads(self.ledger.path.read_text())
        value["requests"][api.sha(request())]["reserved_nanousd"] = -1
        api.atomic_json(self.ledger.path, value)
        with self.assertRaisesRegex(api.SafeError, "Corrupt"):
            self.ledger.reserve(request("Next"), "second")

    def test_state_and_receipts_are_private(self):
        self.run_mock()
        self.assertEqual(self.ledger.state.stat().st_mode & 0o777, 0o700)
        self.assertEqual(self.ledger.path.stat().st_mode & 0o777, 0o600)
        self.assertEqual(self.output.stat().st_mode & 0o777, 0o600)
        self.assertNotIn("offline-not-a-real-key", self.ledger.path.read_text())

    def test_utf8_and_cache_maximum_reservation_is_conservative(self):
        plain = api.validate_request(request("x"))
        multibyte = api.validate_request(request("á" * 100))
        self.assertGreater(multibyte, plain)
        req = request()
        req["max_tokens"] = 64000
        self.assertGreaterEqual(api.validate_request(req), 64000 * 10 * 1000)


if __name__ == "__main__":
    unittest.main()
