"""Offline regression tests: no real credentials, providers or campaign writes."""

from contextlib import closing
import base64
import copy
import json
from pathlib import Path
import sqlite3
import tempfile
import unittest
from unittest.mock import Mock, patch

import transcription_pilot as p
import transcription_stage_transport as t


class StageTransportTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        self.ledger = self.root / "campaign.sqlite"
        journal = p.Ledger(self.ledger)
        journal.db.close()
        self.keys = self.root / "fixture.env"
        self.keys.write_text(
            "ANTHROPIC_API_KEY=fake-claude-test\nTYPESAFE_API_KEY=fake-jev-test\nVOYAGE_API_KEY=fake-voyage-test\n"
        )
        self.keys.chmod(0o600)
        self.output = self.root / "output.json"
        self.packet = {
            "schema_version": "test",
            "stage": "classification",
            "input": "frozen",
        }
        self.packet["packet_sha256"] = p.digest(self.packet)
        self.policy = {
            "provider": "jev",
            "model": "test-jev",
            "max_input_tokens": 1000,
            "max_output_tokens": 100,
            "input_nanousd_per_token": 1000,
            "output_nanousd_per_token": 2000,
            "verified_at": "2026-11-02",
            "pricing_source": "https://fixture.invalid/pricing",
        }
        self.descriptor = {
            "provider": "jev",
            "url": t.ENDPOINTS["jev"],
            "body": {"model": "test-jev", "input": "task"},
        }
        self.response = {
            "id": "fake-response",
            "model": "test-jev",
            "usage": {"input_tokens": 20, "output_tokens": 5},
            "result": {"selection": "fixture"},
        }

    def raw(self):
        return json.dumps(self.response).encode()

    def dispatch(self, callback=lambda d: d["result"], attempt="test-1", output=None):
        return t.dispatch(
            self.packet,
            self.descriptor,
            callback,
            self.ledger,
            attempt,
            self.keys,
            output or self.output,
            self.policy,
        )

    def recover(self, callback=lambda d: d["result"], attempt="test-1", output=None):
        return t.recover(
            self.packet,
            self.descriptor,
            callback,
            self.ledger,
            attempt,
            output or self.output,
            self.policy,
        )

    def query(self, sql, params=()):
        with closing(sqlite3.connect(self.ledger)) as db:
            return db.execute(sql, params).fetchall()

    def test_dispatch_accounts_before_callback_and_returns_native_provenance(self):
        def callback(data):
            self.assertEqual(
                self.query("select state,actual from attempts"),
                [("usage_recorded", 30)],
            )
            self.assertEqual(self.query("select raw from responses")[0][0], self.raw())
            return data["result"]

        with patch.object(t, "send", return_value=self.raw()) as send:
            receipt = self.dispatch(callback)
        send.assert_called_once()
        self.assertEqual(json.loads(self.output.read_text()), self.response["result"])
        self.assertEqual(receipt["request_sha256"], p.digest(self.descriptor["body"]))
        self.assertEqual(
            (receipt["actual_microusd"], receipt["exact_nanousd"]), (30, 30000)
        )
        self.assertEqual(receipt["ledger_path"], str(self.ledger.resolve()))
        self.assertEqual(receipt["response_id"], "fake-response")
        self.assertFalse(receipt["batch_api"])
        self.assertEqual(
            self.query("select state from attempts"), [("valid_candidate",)]
        )

    def test_prior_budget_is_included_and_never_reset(self):
        journal = p.Ledger(self.ledger)
        journal.reserve("prior", "old", "old", 19_999_000)
        journal.db.close()
        with patch.object(t, "send") as send:
            with self.assertRaisesRegex(ValueError, "BUDGET"):
                self.dispatch()
            send.assert_not_called()
        self.assertEqual(self.query("select count(*) from attempts"), [(1,)])

    def test_missing_ledger_does_not_create_another_budget(self):
        self.ledger.unlink()
        with patch.object(t, "send") as send:
            with self.assertRaisesRegex(ValueError, "EXISTING_CAMPAIGN"):
                self.dispatch()
            send.assert_not_called()
        self.assertFalse(self.ledger.exists())

    def test_unknown_delivery_keeps_reservation_and_halts_campaign(self):
        with patch.object(t, "send", side_effect=TimeoutError("fake-secret")) as send:
            with self.assertRaisesRegex(ValueError, "DELIVERY_UNKNOWN") as err:
                self.dispatch()
            self.assertNotIn("fake-secret", str(err.exception))
            self.assertEqual(send.call_count, 1)
        self.assertEqual(
            self.query("select state,reserved,actual from attempts"),
            [("unknown", 1200, None)],
        )
        self.assertIsNotNone(self.query("select halted from campaign")[0][0])
        with patch.object(t, "send") as send:
            with self.assertRaises(ValueError):
                self.dispatch(attempt="another-id")
            send.assert_not_called()

    def test_invalid_stage_json_remains_charged(self):
        self.response["result"] = "not JSON"
        with patch.object(t, "send", return_value=self.raw()):
            with self.assertRaisesRegex(ValueError, "VALIDATION_FAILED"):
                self.dispatch(lambda d: json.loads(d["result"]))
        self.assertEqual(
            self.query("select state,actual from attempts"), [("invalid_output", 30)]
        )
        self.assertFalse(self.output.exists())

    def test_invalid_provider_json_stays_durable_reserved_and_halted(self):
        raw = b"{not-provider-JSON"
        with patch.object(t, "send", return_value=raw):
            with self.assertRaisesRegex(ValueError, "UNPRICEABLE"):
                self.dispatch()
        self.assertEqual(self.query("select raw from responses"), [(raw,)])
        self.assertEqual(self.query("select actual from attempts"), [(None,)])
        self.assertIsNotNone(self.query("select halted from campaign")[0][0])

    def test_response_crash_recovers_without_credentials_or_network(self):
        with patch.object(t, "send", return_value=self.raw()) as send:
            with patch.object(t, "_complete", side_effect=RuntimeError("crash")):
                with self.assertRaises(RuntimeError):
                    self.dispatch()
        self.assertEqual(
            self.query("select state from attempts"), [("response_recorded",)]
        )
        self.keys.unlink()
        with patch.object(t, "send", side_effect=AssertionError("No resend")):
            receipt = self.recover()
        self.assertEqual(receipt["actual_microusd"], 30)
        self.assertEqual(send.call_count, 1)

    def test_accounted_crash_recovers_after_callback_interrupt(self):
        with patch.object(t, "send", return_value=self.raw()):
            with self.assertRaises(KeyboardInterrupt):
                self.dispatch(Mock(side_effect=KeyboardInterrupt))
        self.assertEqual(
            self.query("select state,actual from attempts"), [("usage_recorded", 30)]
        )
        with patch.object(t, "send") as send:
            self.recover()
            send.assert_not_called()

    def test_committed_result_recovers_after_file_write_failure(self):
        with patch.object(t, "send", return_value=self.raw()):
            with patch.object(t, "_write_once", side_effect=OSError("disk full")):
                with self.assertRaises(OSError):
                    self.dispatch()
        self.assertEqual(
            self.query("select state from attempts"), [("valid_candidate",)]
        )
        with patch.object(t, "send") as send:
            first = self.recover()
            second = self.recover()
            send.assert_not_called()
        self.assertEqual(first, second)

    def test_existing_attempt_never_automatically_resends(self):
        with patch.object(t, "send", return_value=self.raw()) as send:
            self.dispatch()
            with self.assertRaises(ValueError):
                self.dispatch(output=self.root / "different.json")
            self.assertEqual(send.call_count, 1)

    def test_recover_cannot_rewrite_validated_output(self):
        with patch.object(t, "send", return_value=self.raw()):
            self.dispatch()
        with self.assertRaisesRegex(ValueError, "IMMUTABLE_STAGE_VALIDATION"):
            self.recover(lambda _: {"changed": True})
        self.assertEqual(json.loads(self.output.read_text()), self.response["result"])

    def test_unreceipted_existing_output_does_not_dispatch(self):
        self.output.write_text("{}")
        with patch.object(t, "send") as send:
            with self.assertRaisesRegex(ValueError, "EXPLICIT_RECOVERY"):
                self.dispatch()
            send.assert_not_called()

    def test_policy_seal_or_packet_or_request_change_rejects_recovery(self):
        with patch.object(t, "send", return_value=self.raw()):
            self.dispatch()
        self.descriptor["body"]["input"] = "changed"
        with self.assertRaisesRegex(ValueError, "BINDING_MISMATCH"):
            self.recover()
        self.descriptor["body"]["input"] = "task"
        self.policy["input_nanousd_per_token"] += 1
        with self.assertRaisesRegex(ValueError, "UNPRICEABLE"):
            self.recover()

    def test_model_mismatch_before_dispatch_does_not_spend(self):
        self.descriptor["body"]["model"] = "wrong"
        with patch.object(t, "send") as send:
            with self.assertRaisesRegex(ValueError, "MODEL_MISMATCH"):
                self.dispatch()
            send.assert_not_called()

    def test_returned_model_mismatch_holds_and_halts(self):
        self.response["model"] = "wrong"
        with patch.object(t, "send", return_value=self.raw()):
            with self.assertRaisesRegex(ValueError, "UNPRICEABLE"):
                self.dispatch()
        self.assertEqual(self.query("select actual from attempts"), [(None,)])

    def test_actual_above_bound_is_recorded_and_halts(self):
        self.response["usage"]["input_tokens"] = 2000
        with patch.object(t, "send", return_value=self.raw()):
            with self.assertRaisesRegex(ValueError, "BOUND_VIOLATION"):
                self.dispatch()
        self.assertEqual(
            self.query("select state,actual from attempts"),
            [("accounting_anomaly", 2010)],
        )
        self.assertEqual(
            self.query("select exact_nanousd from enrichment_cost_policies"),
            [(2010000,)],
        )
        self.assertIsNotNone(self.query("select halted from campaign")[0][0])

    def test_url_allowlist_and_policy_are_required(self):
        for url in (
            "http://api.typesafe.ai/v1/systemone",
            "https://evil.invalid/",
            t.ENDPOINTS["jev"] + "?redirect=1",
        ):
            self.descriptor["url"] = url
            with self.assertRaisesRegex(ValueError, "ENDPOINT"):
                self.dispatch()
        self.descriptor["url"] = t.ENDPOINTS["jev"]
        self.policy.pop("pricing_source")
        with self.assertRaisesRegex(ValueError, "PINNED_BILLING_POLICY"):
            self.dispatch()

    def test_redirect_handler_refuses_forwarding(self):
        with self.assertRaisesRegex(ValueError, "REDIRECT"):
            t._NoRedirect().redirect_request(
                None, None, 302, "redirect", {}, "https://evil.invalid/"
            )

    def test_send_uses_no_redirect_opener_once_and_sanitizes_errors(self):
        opener = Mock()
        opener.open.side_effect = TimeoutError("fake-secret")
        with patch.object(
            t.urllib.request, "build_opener", return_value=opener
        ) as build:
            with self.assertRaisesRegex(ValueError, "TRANSPORT_FAILED") as err:
                t.send(self.descriptor, "fake-secret")
        self.assertNotIn("fake-secret", str(err.exception))
        self.assertIsInstance(build.call_args.args[0], t._NoRedirect)
        self.assertEqual(opener.open.call_count, 1)

    def test_same_ledger_runner_is_nonblocking_serialized(self):
        with t._locked_ledger(self.ledger):
            with self.assertRaisesRegex(ValueError, "RUNNER_BUSY"):
                with t._locked_ledger(self.ledger):
                    self.fail("Should not enter concurrent runner")

    def test_voyage_uses_total_tokens_and_fractional_price(self):
        self.descriptor = {
            "provider": "voyage",
            "url": t.ENDPOINTS["voyage"],
            "body": {"model": "test-voyage", "input": ["text"]},
        }
        self.policy.update(
            provider="voyage",
            model="test-voyage",
            max_output_tokens=0,
            input_nanousd_per_token=100,
            output_nanousd_per_token=0,
        )
        self.response = {
            "usage": {"total_tokens": 3},
            "data": [{"embedding": [0.1, 0.2]}],
        }
        with patch.object(t, "send", return_value=self.raw()):
            receipt = self.dispatch(lambda d: {"vectors": d["data"]})
        self.assertEqual(
            (receipt["actual_microusd"], receipt["exact_nanousd"]), (1, 300)
        )

    def test_claude_billing_profile_and_request_output_bound(self):
        self.policy = copy.deepcopy(t.CLAUDE_POLICY)
        self.descriptor = {
            "provider": "claude",
            "url": t.ENDPOINTS["claude"],
            "body": {
                "model": self.policy["model"],
                "max_tokens": 6000,
                "messages": [],
                "service_tier": "standard_only",
                "inference_geo": "global",
            },
        }
        self.response.update(model=self.policy["model"])
        self.response["usage"].update(
            service_tier="standard",
            inference_geo="global",
            speed="standard",
            cache_read_input_tokens=1,
        )
        with patch.object(t, "send", return_value=self.raw()):
            with self.assertRaisesRegex(ValueError, "UNPRICEABLE"):
                self.dispatch()
        self.assertEqual(
            self.query("select reserved,actual from attempts"), [(2060000, None)]
        )

    def test_negative_boolean_policy_and_tools_are_rejected(self):
        for value in (-1, True):
            self.policy["max_input_tokens"] = value
            with self.assertRaisesRegex(ValueError, "INTEGER"):
                self.dispatch()
        self.policy["max_input_tokens"] = 1000
        self.descriptor["body"]["tools"] = []
        with self.assertRaisesRegex(ValueError, "TOOLS"):
            self.dispatch()

    def test_orphaned_intent_is_fenced_before_another_dispatch(self):
        journal = p.Ledger(self.ledger)
        journal.reserve("orphan", "other-request", "other-packet", 2000)
        journal.intent("orphan")
        journal.db.close()
        with patch.object(t, "send") as send:
            with self.assertRaisesRegex(ValueError, "HALTED"):
                self.dispatch()
            send.assert_not_called()
        self.assertEqual(
            self.query("select state,actual from attempts"), [("unknown", None)]
        )
        self.assertIn("ORPHANED", self.query("select halted from campaign")[0][0])

    def test_interrupt_after_intent_holds_and_halts(self):
        with patch.object(t, "send", side_effect=KeyboardInterrupt):
            with self.assertRaisesRegex(ValueError, "DELIVERY_UNKNOWN"):
                self.dispatch()
        self.assertEqual(
            self.query("select state,actual from attempts"), [("unknown", None)]
        )
        self.assertIsNotNone(self.query("select halted from campaign")[0][0])

    def test_tampered_durable_bytes_cannot_be_recovered(self):
        with patch.object(t, "send", return_value=self.raw()):
            self.dispatch()
        with sqlite3.connect(self.ledger) as db:
            db.execute("update responses set raw=?", (b"changed",))
            db.commit()
        db.close()
        with patch.object(t, "send") as send:
            with self.assertRaisesRegex(ValueError, "UNPRICEABLE"):
                self.recover()
            send.assert_not_called()
        self.assertIsNotNone(self.query("select halted from campaign")[0][0])

    def test_successful_claude_reserves_full_context_and_measures_usage(self):
        self.policy = copy.deepcopy(t.CLAUDE_POLICY)
        self.descriptor = {
            "provider": "claude",
            "url": t.ENDPOINTS["claude"],
            "body": {
                "model": self.policy["model"],
                "max_tokens": 100,
                "messages": [],
                "service_tier": "standard_only",
                "inference_geo": "global",
            },
        }
        self.response.update(model=self.policy["model"])
        self.response["usage"].update(
            service_tier="standard", inference_geo="global", speed="standard"
        )
        with patch.object(t, "send", return_value=self.raw()):
            receipt = self.dispatch()
        self.assertEqual(receipt["actual_microusd"], 90)
        self.assertEqual(self.query("select reserved from attempts"), [(2060000,)])

    def test_provider_credentials_never_enter_receipt_or_policy_table(self):
        with patch.object(t, "send", return_value=self.raw()) as send:
            receipt = self.dispatch()
        self.assertEqual(send.call_args.args[1], "fake-jev-test")
        evidence = json.dumps(receipt) + repr(
            self.query("select * from enrichment_cost_policies")
        )
        for secret in ("fake-jev-test", "fake-voyage-test", "fake-claude-test"):
            self.assertNotIn(secret, evidence)

    def bounded_claude(self):
        self.descriptor = {
            "provider": "claude",
            "url": t.ENDPOINTS["claude"],
            "body": {
                "model": t.CLAUDE_POLICY["model"],
                "max_tokens": 6000,
                "service_tier": "standard_only",
                "inference_geo": "global",
                "messages": [{"role": "user", "content": "Física e química"}],
                "output_config": {
                    "format": {
                        "type": "json_schema",
                        "schema": {"type": "object", "description": "á é 漢字"},
                    }
                },
            },
        }
        self.response.update(model=t.CLAUDE_POLICY["model"])
        self.response["usage"].update(
            service_tier="standard", inference_geo="global", speed="standard"
        )

    def test_reduced_claude_policy_is_bound_to_actual_request_and_preserves_default(
        self,
    ):
        self.bounded_claude()
        original = copy.deepcopy(self.descriptor)
        bound = t.claude_input_bound(self.descriptor)
        self.assertGreater(bound, len(t.canonical(self.descriptor["body"]).encode()))
        self.policy = t.bounded_claude_policy(self.descriptor)
        self.assertGreaterEqual(self.policy["max_input_tokens"], bound)
        self.assertLess(self.policy["max_input_tokens"], 25000)
        self.assertEqual(self.descriptor, original)
        self.assertEqual(t.CLAUDE_POLICY["max_input_tokens"], 1_000_000)
        with patch.object(t, "send", return_value=self.raw()) as send:
            receipt = self.dispatch()
        send.assert_called_once()
        self.assertEqual(receipt["actual_microusd"], 90)
        self.assertLess(self.query("select reserved from attempts")[0][0], 120000)
        with patch.object(t, "send") as send:
            self.assertEqual(self.recover(), receipt)
            send.assert_not_called()

    def test_reduced_claude_bound_cannot_be_arbitrarily_lowered_or_reused_for_larger_text(
        self,
    ):
        self.bounded_claude()
        self.policy = t.bounded_claude_policy(self.descriptor)
        for change in ("tiny", "larger"):
            with self.subTest(change=change):
                if change == "tiny":
                    self.policy["max_input_tokens"] = 1
                else:
                    self.policy = t.bounded_claude_policy(self.descriptor)
                    self.descriptor["body"]["messages"][0]["content"] += "漢" * 10000
                with patch.object(t, "send") as send:
                    with self.assertRaisesRegex(ValueError, "BOUND_BELOW_REQUEST"):
                        self.dispatch()
                    send.assert_not_called()
                self.assertEqual(self.query("select count(*) from attempts"), [(0,)])

    def test_reduced_claude_bound_charges_images_and_full_schema(self):
        self.bounded_claude()
        before = t.claude_input_bound(self.descriptor)
        png = (
            "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAM"
            "BAQDJ/pLvAAAAAElFTkSuQmCC"
        )
        block = {
            "type": "image",
            "source": {
                "type": "base64",
                "media_type": "image/png",
                "data": png,
            },
        }
        self.descriptor["body"]["messages"][0]["content"] = [
            {"type": "text", "text": "Física e química"},
            block,
        ]
        after = t.claude_input_bound(self.descriptor)
        self.assertGreaterEqual(after - before, 8192)
        schema = self.descriptor["body"]["output_config"]["format"]["schema"]
        schema["description"] += "漢" * 10000
        self.assertEqual(t.claude_input_bound(self.descriptor) - after, 30000)
        self.assertTrue(base64.b64decode(png).startswith(b"\x89PNG"))

    def test_reduced_claude_bound_fails_closed_for_unsupported_features(self):
        for feature in (
            "document",
            "url",
            "bad_png",
            "extra_field",
            "thinking",
            "system_image",
        ):
            with self.subTest(feature=feature):
                self.bounded_claude()
                body = self.descriptor["body"]
                if feature == "thinking":
                    body["thinking"] = {"type": "enabled", "budget_tokens": 10000}
                elif feature == "extra_field":
                    body["messages"][0]["metadata"] = {"unaccounted": "x"}
                else:
                    block = {
                        "type": "image",
                        "source": {
                            "type": "base64",
                            "media_type": "image/png",
                            "data": "bad",
                        },
                    }
                    if feature == "document":
                        block["type"] = "document"
                    elif feature == "url":
                        block["source"] = {
                            "type": "url",
                            "url": "https://fixture.invalid/a.png",
                        }
                    if feature == "system_image":
                        body["system"] = [block]
                    else:
                        body["messages"][0]["content"] = [block]
                with self.assertRaisesRegex(ValueError, "CLAUDE_BOUND"):
                    t.bounded_claude_policy(self.descriptor)

    def test_reduced_claude_actual_violation_still_records_and_halts(self):
        self.bounded_claude()
        self.policy = t.bounded_claude_policy(self.descriptor)
        self.response["usage"]["input_tokens"] = self.policy["max_input_tokens"] + 1
        with patch.object(t, "send", return_value=self.raw()):
            with self.assertRaisesRegex(ValueError, "BOUND_VIOLATION"):
                self.dispatch()
        self.assertIsNotNone(self.query("select actual from attempts")[0][0])
        self.assertEqual(
            self.query("select halted from campaign"),
            [("STAGE_PROVIDER_BOUND_VIOLATION",)],
        )

    def test_boolean_or_negative_usage_does_not_settle_to_zero(self):
        self.response["usage"]["input_tokens"] = True
        with patch.object(t, "send", return_value=self.raw()):
            with self.assertRaisesRegex(ValueError, "UNPRICEABLE"):
                self.dispatch()
        self.assertEqual(
            self.query("select reserved,actual from attempts"), [(1200, None)]
        )

    def known_invalid(self):
        with patch.object(t, "send", return_value=self.raw()) as send:
            with self.assertRaisesRegex(ValueError, "VALIDATION_FAILED"):
                self.dispatch(Mock(side_effect=ValueError("schema only")))
        self.assertEqual(send.call_count, 1)

    def test_invalid_default_recovery_still_refuses_without_resend(self):
        self.known_invalid()
        with patch.object(t, "send") as send, patch.object(t, "_key") as key:
            with self.assertRaisesRegex(ValueError, "NOT_RECOVERABLE"):
                self.recover()
            send.assert_not_called()
            key.assert_not_called()
        self.assertEqual(
            self.query("select state,actual from attempts"), [("invalid_output", 30)]
        )

    def test_explicit_invalid_revalidation_preserves_raw_cost_and_history(self):
        self.known_invalid()
        before = self.query("select raw,sha from responses")
        before_cost = self.query(
            "select actual,usage_json,request_hash,response_sha from attempts"
        )
        with patch.object(t, "send") as send, patch.object(t, "_key") as key:
            receipt = t.recover(
                self.packet,
                self.descriptor,
                lambda d: d["result"],
                self.ledger,
                "test-1",
                self.output,
                self.policy,
                revalidation_policy="empty-concepts-default-v1",
            )
            send.assert_not_called()
            key.assert_not_called()
        self.assertEqual(self.query("select raw,sha from responses"), before)
        self.assertEqual(
            self.query(
                "select actual,usage_json,request_hash,response_sha from attempts"
            ),
            before_cost,
        )
        self.assertEqual(receipt["revalidation_policy"], "empty-concepts-default-v1")
        self.assertEqual(
            self.query("select state from attempts"), [("valid_candidate",)]
        )
        events = self.query(
            "select old_state,new_state,policy_name,raw_sha,result_sha from enrichment_validation_events order by rowid"
        )
        self.assertEqual(
            events[0][:3], ("usage_recorded", "invalid_output", "initial-validation")
        )
        self.assertEqual(
            events[1][:3],
            ("invalid_output", "valid_candidate", "empty-concepts-default-v1"),
        )
        self.assertEqual(
            events[1][3:], (receipt["response_sha256"], receipt["output_sha256"])
        )
        self.recover()
        self.assertEqual(
            len(self.query("select * from enrichment_validation_events")), 2
        )

    def test_failed_revalidation_keeps_invalid_and_appends_event(self):
        self.known_invalid()
        with self.assertRaisesRegex(ValueError, "VALIDATION_FAILED"):
            t.recover(
                self.packet,
                self.descriptor,
                Mock(side_effect=ValueError()),
                self.ledger,
                "test-1",
                self.output,
                self.policy,
                revalidation_policy="empty-concepts-default-v1",
            )
        self.assertEqual(
            self.query("select state,actual from attempts"), [("invalid_output", 30)]
        )
        self.assertEqual(
            self.query(
                "select old_state,new_state,policy_name from enrichment_validation_events order by rowid"
            )[-1],
            ("invalid_output", "invalid_output", "empty-concepts-default-v1"),
        )

    def test_revalidation_cannot_change_accepted_or_rewrite_prior_result(self):
        with patch.object(t, "send", return_value=self.raw()):
            self.dispatch()
        with self.assertRaisesRegex(ValueError, "REQUIRES_INVALID"):
            t.recover(
                self.packet,
                self.descriptor,
                lambda d: {"changed": True},
                self.ledger,
                "test-1",
                self.output,
                self.policy,
                revalidation_policy="policy",
            )
        with closing(sqlite3.connect(self.ledger)) as db:
            db.execute("update attempts set state='invalid_output'")
            db.commit()
        with self.assertRaisesRegex(ValueError, "IMMUTABLE_STAGE_VALIDATION"):
            t.recover(
                self.packet,
                self.descriptor,
                lambda d: {"changed": True},
                self.ledger,
                "test-1",
                self.output,
                self.policy,
                revalidation_policy="policy",
            )

    def test_revalidation_policy_and_tampered_response_fail_closed(self):
        self.known_invalid()
        for name in ("", "bad\npolicy", "x" * 201, True):
            with self.assertRaisesRegex(ValueError, "INVALID_REVALIDATION_POLICY"):
                t.recover(
                    self.packet,
                    self.descriptor,
                    lambda d: d["result"],
                    self.ledger,
                    "test-1",
                    self.output,
                    self.policy,
                    revalidation_policy=name,
                )
        with closing(sqlite3.connect(self.ledger)) as db:
            db.execute("update responses set raw=?", (b"tampered",))
            db.commit()
        with self.assertRaisesRegex(ValueError, "UNPRICEABLE"):
            t.recover(
                self.packet,
                self.descriptor,
                lambda d: d["result"],
                self.ledger,
                "test-1",
                self.output,
                self.policy,
                revalidation_policy="policy",
            )
        self.assertEqual(
            self.query("select state,actual from attempts"), [("invalid_output", 30)]
        )

    def quarantine_ack(self):
        return {
            "operator": "test-coordinator",
            "reason": "Explicit bounded continuation; delivery remains unproved",
            "evidence": ["Synthetic transport timeout; no zero-charge inference"],
            "accept_uncertain_cost_upper_bound": True,
            "acknowledge_no_delivery_proof": True,
        }

    def known_unknown(self):
        with patch.object(t, "send", side_effect=TimeoutError()):
            with self.assertRaisesRegex(ValueError, "DELIVERY_UNKNOWN"):
                self.dispatch()

    def test_explicit_quarantine_retains_unknown_full_cost_and_same_hash_fence(self):
        self.known_unknown()
        before = self.query(
            "select state,request_hash,packet_hash,reserved,actual,response_sha from attempts"
        )
        receipt = t.quarantine_unknown(self.ledger, "test-1", self.quarantine_ack())
        self.assertEqual(
            self.query(
                "select state,request_hash,packet_hash,reserved,actual,response_sha from attempts"
            ),
            before,
        )
        self.assertEqual(receipt["status"], "quarantined_unknown")
        self.assertIsNone(receipt["actual_microusd"])
        self.assertFalse(receipt["billing_reconciled"])
        status = t.quarantine_status(self.ledger)
        self.assertEqual(
            (
                status["unsettled_attempts"],
                status["blocking_unsettled_attempts"],
                status["quarantined_unknown_upper_bound_microusd"],
            ),
            (1, 0, 1200),
        )
        self.assertEqual(self.query("select halted from campaign"), [(None,)])
        with patch.object(t, "send") as send:
            with self.assertRaisesRegex(ValueError, "DELIVERY_UNRESOLVED"):
                self.dispatch(attempt="same-hash-new-id")
            send.assert_not_called()
        self.descriptor["body"]["generation"] = 3
        with patch.object(t, "send", return_value=self.raw()):
            self.dispatch(attempt="explicit-new-generation")
        self.assertEqual(
            self.query("select sum(coalesce(actual,reserved)) from attempts"), [(1230,)]
        )
        self.assertEqual(
            len(self.query("select * from enrichment_unknown_quarantines")), 1
        )

    def test_quarantine_is_idempotent_but_acknowledgement_immutable(self):
        self.known_unknown()
        first = t.quarantine_unknown(self.ledger, "test-1", self.quarantine_ack())
        self.assertEqual(
            first, t.quarantine_unknown(self.ledger, "test-1", self.quarantine_ack())
        )
        ack = self.quarantine_ack()
        ack["reason"] = "Changed event"
        with self.assertRaisesRegex(ValueError, "IMMUTABLE_QUARANTINE"):
            t.quarantine_unknown(self.ledger, "test-1", ack)
        self.assertEqual(
            len(self.query("select * from enrichment_unknown_quarantines")), 1
        )

    def test_quarantine_refuses_without_explicit_uncertain_cost_acknowledgement(self):
        self.known_unknown()
        for field in (
            "accept_uncertain_cost_upper_bound",
            "acknowledge_no_delivery_proof",
        ):
            ack = self.quarantine_ack()
            ack[field] = False
            with self.assertRaisesRegex(ValueError, "ACKNOWLEDGEMENT_REQUIRED"):
                t.quarantine_unknown(self.ledger, "test-1", ack)
        self.assertIsNotNone(self.query("select halted from campaign")[0][0])
        self.assertEqual(
            self.query("select state,actual from attempts"), [("unknown", None)]
        )

    def test_quarantine_never_clears_or_overwrites_accounting_halt(self):
        self.known_unknown()
        with closing(sqlite3.connect(self.ledger)) as db:
            db.execute("update campaign set halted='USAGE_OR_MODEL_MISMATCH'")
            db.commit()
        with self.assertRaisesRegex(ValueError, "NON_DELIVERY_HALT"):
            t.quarantine_unknown(self.ledger, "test-1", self.quarantine_ack())
        self.assertEqual(
            self.query("select halted from campaign"), [("USAGE_OR_MODEL_MISMATCH",)]
        )
        self.assertEqual(
            self.query("select count(*) from enrichment_unknown_quarantines"), [(0,)]
        )

    def test_quarantined_full_reservation_still_blocks_budget_exhaustion(self):
        journal = p.Ledger(self.ledger)
        journal.reserve("prior", "prior-request", "prior-packet", 19_998_799)
        journal.db.close()
        self.known_unknown()
        t.quarantine_unknown(self.ledger, "test-1", self.quarantine_ack())
        self.descriptor["body"]["generation"] = 3
        with patch.object(t, "send") as send:
            with self.assertRaisesRegex(ValueError, "BUDGET_EXHAUSTED"):
                self.dispatch(attempt="new-explicit-generation")
            send.assert_not_called()
        self.assertEqual(
            self.query("select sum(coalesce(actual,reserved)) from attempts"),
            [(19_999_999,)],
        )

    def test_tampered_quarantine_is_invalid_and_rehalts_admission(self):
        self.known_unknown()
        t.quarantine_unknown(self.ledger, "test-1", self.quarantine_ack())
        with closing(sqlite3.connect(self.ledger)) as db:
            db.execute("update enrichment_unknown_quarantines set reserved=reserved-1")
            db.commit()
        self.assertEqual(
            t.quarantine_status(self.ledger)["blocking_unsettled_attempts"], 1
        )
        self.descriptor["body"]["generation"] = 3
        with patch.object(t, "send") as send:
            with self.assertRaisesRegex(ValueError, "HALTED"):
                self.dispatch(attempt="new-generation")
            send.assert_not_called()
        self.assertIsNotNone(self.query("select halted from campaign")[0][0])

    def test_known_response_cannot_be_quarantined_as_unknown(self):
        with patch.object(t, "send", return_value=self.raw()):
            self.dispatch()
        with self.assertRaisesRegex(ValueError, "UNPRICED_UNKNOWN"):
            t.quarantine_unknown(self.ledger, "test-1", self.quarantine_ack())


class GeminiTransportTests(unittest.TestCase):
    def setUp(self):
        self.f = StageTransportTests()
        self.f.setUp()
        self.addCleanup(self.f.doCleanups)
        self.f.keys.write_text("PDF_IDENTIFICATION_GEMINI_API_KEY=fake-gemini-test\n")
        self.f.policy = copy.deepcopy(t.GEMINI_POLICY)
        self.f.descriptor = {
            "provider": "gemini",
            "url": t.ENDPOINTS["gemini"],
            "body": {
                "contents": [{"role": "user", "parts": [{"text": "Synthetic task"}]}],
                "generationConfig": {
                    "maxOutputTokens": 8192,
                    "responseMimeType": "application/json",
                    "responseJsonSchema": {
                        "type": "object",
                        "properties": {"answer": {"type": "string"}},
                        "required": ["answer"],
                    },
                },
                "serviceTier": "standard",
            },
        }
        self.f.response = {
            "modelVersion": "gemini-3.8-flash-001",
            "responseId": "synthetic-google-id",
            "usageMetadata": {
                "promptTokenCount": 100,
                "candidatesTokenCount": 10,
                "thoughtsTokenCount": 20,
                "totalTokenCount": 130,
                "serviceTier": "standard",
            },
            "candidates": [
                {
                    "finishReason": "STOP",
                    "content": {"parts": [{"text": '{"answer":"C"}'}]},
                }
            ],
        }

    def dispatch(self, callback=None):
        return self.f.dispatch(
            callback
            or (lambda d: json.loads(d["candidates"][0]["content"]["parts"][0]["text"]))
        )

    def test_native_usage_counts_thoughts_once_and_preserves_raw(self):
        raw = self.f.raw()
        with patch.object(t, "send", return_value=raw):
            receipt = self.dispatch()
        self.assertEqual(receipt["exact_nanousd"], 187500)
        self.assertEqual(receipt["actual_microusd"], 188)
        self.assertEqual(receipt["usage"], self.f.response["usageMetadata"])
        self.assertEqual(receipt["metered_output_tokens"], 30)
        self.assertEqual(receipt["response_id"], "synthetic-google-id")
        self.assertEqual(self.f.query("select reserved from attempts"), [(817152,)])
        self.assertEqual(self.f.query("select raw from responses"), [(raw,)])
        with patch.object(t, "send") as send, patch.object(t, "_key") as key:
            recovered = self.f.recover(lambda d: {"answer": "C"})
            self.assertEqual(recovered, receipt)
            send.assert_not_called()
            key.assert_not_called()

    def test_implicit_cached_tokens_are_gross_priced_not_subtracted(self):
        self.f.response["usageMetadata"]["cachedContentTokenCount"] = 60
        with patch.object(t, "send", return_value=self.f.raw()):
            receipt = self.dispatch()
        self.assertEqual(receipt["exact_nanousd"], 187500)
        self.assertEqual(
            receipt["cost_basis"], "gross_list_price_including_cached_input"
        )

    def test_native_bad_semantic_response_remains_charged(self):
        self.f.response["candidates"][0]["content"]["parts"][0]["text"] = "not JSON"
        with patch.object(t, "send", return_value=self.f.raw()):
            with self.assertRaisesRegex(ValueError, "VALIDATION_FAILED"):
                self.dispatch()
        self.assertEqual(
            self.f.query("select state,actual from attempts"), [("invalid_output", 188)]
        )

    def test_wrong_model_family_and_priority_usage_are_unpriceable(self):
        self.f.response["modelVersion"] = "gemini-3.8-flash-lite-001"
        with patch.object(t, "send", return_value=self.f.raw()):
            with self.assertRaisesRegex(ValueError, "UNPRICEABLE"):
                self.dispatch()
        self.assertEqual(self.f.query("select actual from attempts"), [(None,)])

    def test_tier_counter_and_total_validation(self):
        self.f.response["usageMetadata"]["serviceTier"] = "priority"
        with patch.object(t, "send", return_value=self.f.raw()):
            with self.assertRaisesRegex(ValueError, "UNPRICEABLE"):
                self.dispatch()
        self.assertEqual(
            self.f.query("select reserved,actual from attempts"), [(817152, None)]
        )

    def test_gemini_request_bounds_tools_explicit_cache_and_rates_fail_before_send(
        self,
    ):
        original = copy.deepcopy(self.f.descriptor)
        for mutate in (
            lambda b: b.update(cachedContent="cachedContents/test"),
            lambda b: b.update(tools=[]),
            lambda b: b.update(serviceTier="priority"),
            lambda b: b["generationConfig"].update(candidateCount=2),
            lambda b: b["generationConfig"].update(maxOutputTokens=8193),
            lambda b: b["generationConfig"].update(responseMimeType="text/plain"),
        ):
            self.f.descriptor = copy.deepcopy(original)
            mutate(self.f.descriptor["body"])
            with patch.object(t, "send") as send:
                with self.assertRaises(ValueError):
                    self.dispatch()
                send.assert_not_called()
        self.f.descriptor = original
        self.f.policy["output_nanousd_per_token"] = 1
        with self.assertRaisesRegex(ValueError, "NOT_VERIFIED_PROFILE"):
            self.dispatch()

    def test_gemini_body_model_optional_but_cannot_select_different_model(self):
        for model in (None, "gemini-3.8-flash", "models/gemini-3.8-flash"):
            if model is not None:
                self.f.descriptor["body"]["model"] = model
            self.assertEqual(
                t._validate(self.f.packet, self.f.descriptor, self.f.policy), 817152
            )
        self.f.descriptor["body"]["model"] = "gemini-4-argon"
        with self.assertRaisesRegex(ValueError, "MODEL_MISMATCH"):
            t._validate(self.f.packet, self.f.descriptor, self.f.policy)

    def test_gemini_selected_key_alias_priority_and_no_secret_in_evidence(self):
        self.f.keys.write_text(
            "GOOGLE_API_KEY=other-google-test\nPDF_IDENTIFICATION_GEMINI_API_KEY=preferred-test\n"
        )
        self.assertEqual(t._key(self.f.keys, "gemini"), "preferred-test")
        with patch.object(t, "send", return_value=self.f.raw()) as send:
            receipt = self.dispatch()
        self.assertEqual(send.call_args.args[1], "preferred-test")
        self.assertNotIn("preferred-test", json.dumps(receipt))
        self.f.keys.write_text("GEMINI_API_KEY=fallback-test\n")
        self.assertEqual(t._key(self.f.keys, "gemini"), "fallback-test")

    def test_gemini_http_auth_uses_header_without_url_key(self):
        response = Mock()
        response.__enter__ = Mock(return_value=response)
        response.__exit__ = Mock(return_value=False)
        response.geturl.return_value = t.ENDPOINTS["gemini"]
        response.read.return_value = self.f.raw()
        opener = Mock()
        opener.open.return_value = response
        with patch.object(t.urllib.request, "build_opener", return_value=opener):
            t.send(self.f.descriptor, "fake-gemini-test")
        request = opener.open.call_args.args[0]
        self.assertEqual(request.get_header("X-goog-api-key"), "fake-gemini-test")
        self.assertEqual(request.full_url, t.ENDPOINTS["gemini"])
        self.assertIsNone(request.get_header("Authorization"))

    def test_gemini_counter_total_and_boolean_anomalies_hold_reservation(self):
        self.f.response["usageMetadata"]["totalTokenCount"] = 110
        with patch.object(t, "send", return_value=self.f.raw()):
            with self.assertRaisesRegex(ValueError, "UNPRICEABLE"):
                self.dispatch()
        self.assertEqual(self.f.query("select actual from attempts"), [(None,)])

    def test_gemini_above_output_bound_records_gross_actual_and_halts(self):
        usage = self.f.response["usageMetadata"]
        usage.update(
            candidatesTokenCount=8193, thoughtsTokenCount=0, totalTokenCount=8293
        )
        callback = Mock(return_value={"answer": "C"})
        with patch.object(t, "send", return_value=self.f.raw()):
            with self.assertRaisesRegex(ValueError, "BOUND_VIOLATION"):
                self.dispatch(callback)
        callback.assert_not_called()
        self.assertEqual(
            self.f.query("select state,actual from attempts"),
            [("accounting_anomaly", 30799)],
        )
        self.assertIsNotNone(self.f.query("select halted from campaign")[0][0])

    def test_gemini_zero_optional_native_counters_need_not_be_present(self):
        usage = self.f.response["usageMetadata"]
        usage.pop("thoughtsTokenCount")
        usage["totalTokenCount"] = 110
        self.f.response["modelVersion"] = "gemini-3.8-flash"
        with patch.object(t, "send", return_value=self.f.raw()):
            receipt = self.dispatch()
        self.assertEqual(receipt["exact_nanousd"], 112500)
        self.assertEqual(receipt["metered_output_tokens"], 10)


class OpenAITransportTests(unittest.TestCase):
    def setUp(self):
        self.f = StageTransportTests()
        self.f.setUp()
        self.addCleanup(self.f.doCleanups)
        self.f.keys.write_text("OPENAI_API_KEY=synthetic-openai-test\n")
        self.f.policy = copy.deepcopy(t.OPENAI_POLICY)
        self.f.descriptor = {
            "provider": "openai",
            "url": t.ENDPOINTS["openai"],
            "body": {
                "model": "gpt-6-luna",
                "input": "Synthetic task",
                "max_output_tokens": 8192,
                "service_tier": "default",
                "store": False,
                "text": {
                    "format": {
                        "type": "json_schema",
                        "name": "test_answer",
                        "strict": True,
                        "schema": {
                            "type": "object",
                            "properties": {"answer": {"type": "string"}},
                            "required": ["answer"],
                            "additionalProperties": False,
                        },
                    }
                },
            },
        }
        self.f.response = {
            "id": "resp_synthetic",
            "model": "gpt-6-luna-2026-10-01",
            "status": "completed",
            "service_tier": "default",
            "usage": {
                "input_tokens": 100,
                "output_tokens": 30,
                "total_tokens": 130,
                "input_tokens_details": {"cached_tokens": 60},
                "output_tokens_details": {"reasoning_tokens": 20},
            },
            "output": [
                {
                    "type": "message",
                    "content": [{"type": "output_text", "text": '{"answer":"C"}'}],
                }
            ],
        }

    def dispatch(self, callback=None):
        return self.f.dispatch(
            callback or (lambda d: json.loads(d["output"][0]["content"][0]["text"]))
        )

    def test_native_reasoning_is_subset_not_extra_and_cache_gross(self):
        with patch.object(t, "send", return_value=self.f.raw()):
            receipt = self.dispatch()
        self.assertEqual(
            (receipt["actual_microusd"], receipt["exact_nanousd"]), (25, 25000)
        )
        self.assertEqual(receipt["response_id"], "resp_synthetic")
        self.assertEqual(receipt["metered_output_tokens"], 30)
        self.assertEqual(
            receipt["cost_basis"], "gross_list_price_including_cached_input"
        )
        self.assertEqual(self.f.query("select reserved from attempts"), [(531144,)])
        self.assertEqual(self.f.query("select raw from responses"), [(self.f.raw(),)])
        with patch.object(t, "send") as send, patch.object(t, "_key") as key:
            recovered = self.f.recover(lambda d: {"answer": "C"})
            self.assertEqual(receipt, recovered)
            send.assert_not_called()
            key.assert_not_called()

    def test_full_context_high_tier_bound_and_exact_threshold(self):
        self.assertEqual(t._reservation(self.f.policy), 531144)
        self.assertEqual(t._rates(self.f.policy, 272000), (100, 500))
        self.assertEqual(t._rates(self.f.policy, 272001), (200, 750))
        usage = self.f.response["usage"]
        usage.update(input_tokens=272001, output_tokens=2, total_tokens=272003)
        usage["output_tokens_details"]["reasoning_tokens"] = 1
        with patch.object(t, "send", return_value=self.f.raw()):
            receipt = self.dispatch()
        self.assertEqual(receipt["exact_nanousd"], 54401700)
        self.assertEqual(receipt["actual_microusd"], 54402)
        self.assertEqual(receipt["effective_input_nanousd_per_token"], 200)
        self.assertEqual(receipt["effective_output_nanousd_per_token"], 750)

    def test_unfinished_response_is_charged_before_rejection(self):
        self.f.response["status"] = "incomplete"
        callback = Mock(return_value={"answer": "C"})
        with patch.object(t, "send", return_value=self.f.raw()):
            with self.assertRaisesRegex(ValueError, "VALIDATION_FAILED"):
                self.dispatch(callback)
        callback.assert_not_called()
        self.assertEqual(
            self.f.query("select state,actual from attempts"), [("invalid_output", 25)]
        )

    def test_unknown_full_high_tier_reservation_can_be_quarantined(self):
        with patch.object(t, "send", side_effect=TimeoutError()):
            with self.assertRaisesRegex(ValueError, "DELIVERY_UNKNOWN"):
                self.dispatch()
        receipt = t.quarantine_unknown(self.f.ledger, "test-1", self.f.quarantine_ack())
        self.assertEqual(receipt["reserved_upper_bound_microusd"], 531144)
        self.assertIsNone(receipt["actual_microusd"])
        self.assertEqual(
            t.quarantine_status(self.f.ledger)["blocking_unsettled_attempts"], 0
        )
        self.f.descriptor["body"]["input"] = "Explicit different generation"
        with patch.object(t, "send", return_value=self.f.raw()):
            self.f.dispatch(lambda d: {"answer": "C"}, attempt="new-explicit")
        self.assertEqual(
            self.f.query("select sum(coalesce(actual,reserved)) from attempts"),
            [(531169,)],
        )

    def test_request_state_tools_store_tier_and_format_guards(self):
        original = copy.deepcopy(self.f.descriptor)
        for mutate in (
            lambda b: b.update(previous_response_id="resp_old"),
            lambda b: b.update(conversation="conv_old"),
            lambda b: b.update(tools=[]),
            lambda b: b.update(store=True),
            lambda b: b.update(service_tier="auto"),
            lambda b: b.update(background=True),
            lambda b: b.update(prompt_cache_key="intentional-cache"),
            lambda b: b.update(max_output_tokens=8193),
            lambda b: b["text"]["format"].update(strict=False),
        ):
            self.f.descriptor = copy.deepcopy(original)
            mutate(self.f.descriptor["body"])
            with patch.object(t, "send") as send:
                with self.assertRaises(ValueError):
                    self.dispatch()
                send.assert_not_called()

    def test_reasoning_counter_cannot_exceed_native_output(self):
        self.f.response["usage"]["output_tokens_details"]["reasoning_tokens"] = 31
        with patch.object(t, "send", return_value=self.f.raw()):
            with self.assertRaisesRegex(ValueError, "UNPRICEABLE"):
                self.dispatch()
        self.assertEqual(self.f.query("select actual from attempts"), [(None,)])

    def test_wrong_model_family_is_not_a_snapshot(self):
        self.f.response["model"] = "gpt-6-luna-pro"
        with patch.object(t, "send", return_value=self.f.raw()):
            with self.assertRaisesRegex(ValueError, "UNPRICEABLE"):
                self.dispatch()

    def test_openai_auth_bearer_is_not_persisted(self):
        response = Mock()
        response.__enter__ = Mock(return_value=response)
        response.__exit__ = Mock(return_value=False)
        response.geturl.return_value = t.ENDPOINTS["openai"]
        response.read.return_value = self.f.raw()
        opener = Mock()
        opener.open.return_value = response
        with patch.object(t.urllib.request, "build_opener", return_value=opener):
            t.send(self.f.descriptor, "synthetic-openai-test")
        request = opener.open.call_args.args[0]
        self.assertEqual(
            request.get_header("Authorization"), "Bearer synthetic-openai-test"
        )
        self.assertEqual(request.full_url, t.ENDPOINTS["openai"])
        with patch.object(t, "send", return_value=self.f.raw()):
            receipt = self.dispatch()
        self.assertNotIn(
            "synthetic-openai-test",
            json.dumps(receipt)
            + repr(self.f.query("select * from enrichment_cost_policies")),
        )

    def financial_ack(self):
        return {
            "operator": "test-coordinator",
            "reason": "Documented modern default30m cache-write pricing",
            "evidence": [
                "Synthetic request omits prompt_cache_options; legacy24h independent"
            ],
            "acknowledge_default_ttl_inference": True,
        }

    def test_automatic_write_default30m_exact_fee_not_legacy24h(self):
        u = self.f.response["usage"]
        u.update(input_tokens=16416, output_tokens=2556, total_tokens=18972)
        u["input_tokens_details"] = {"cached_tokens": 0, "cache_write_tokens": 16413}
        u["output_tokens_details"] = {"reasoning_tokens": 1180}
        self.f.response["prompt_cache_retention"] = "24h"
        with patch.object(t, "send", return_value=self.f.raw()):
            receipt = self.dispatch()
        self.assertEqual(receipt["exact_nanousd"], 3329925)
        self.assertEqual(receipt["actual_microusd"], 3330)
        self.assertEqual(
            receipt["cache_write_pricing"]["ttl_inference"], "documented_default_30m"
        )
        self.assertEqual(
            self.f.query("select exact_nanousd from enrichment_pricing_events"),
            [(3329925,)],
        )

    def test_cache_write_mixed_ttl_partition_and_gross_reads(self):
        u = self.f.response["usage"]
        u.update(input_tokens=12000, output_tokens=30, total_tokens=12030)
        u["input_tokens_details"] = {
            "cached_tokens": 4000,
            "cache_write_tokens": 7000,
            "cache_write_tokens_details": {
                "ttl_30m_tokens": 3000,
                "ttl_12h_tokens": 4000,
            },
        }
        with patch.object(t, "send", return_value=self.f.raw()):
            receipt = self.dispatch()
        # Gross cached-read rate:12000*100 +3000*25 +4000*150 +30*500.
        self.assertEqual(receipt["exact_nanousd"], 1890000)
        self.assertIsNone(receipt["cache_write_pricing"]["ttl_inference"])

    def test_old_reservation_known_bytes_recover_and_explicit_financial_unhalt(self):
        u = self.f.response["usage"]
        u.update(input_tokens=16416, output_tokens=2556, total_tokens=18972)
        u["input_tokens_details"] = {"cached_tokens": 0, "cache_write_tokens": 16413}
        with patch.object(t, "send", return_value=self.f.raw()) as send, patch.object(
            t, "_reservation", return_value=216144
        ), patch.object(
            t, "_openai_price", side_effect=ValueError("old unsupported counter")
        ):
            with self.assertRaisesRegex(ValueError, "UNPRICEABLE"):
                self.dispatch()
        self.assertEqual(send.call_count, 1)
        self.assertEqual(
            self.f.query("select reserved,actual from attempts"), [(216144, None)]
        )
        before = self.f.query("select raw,sha from responses")
        with self.assertRaisesRegex(ValueError, "KNOWN_FINANCIAL_SETTLEMENT_REQUIRED"):
            t.reconcile_unpriceable(self.f.ledger, "test-1", self.financial_ack())
        with patch.object(t, "send") as send, patch.object(t, "_key") as key:
            receipt = self.f.recover(lambda d: {"answer": "C"})
            send.assert_not_called()
            key.assert_not_called()
        self.assertEqual(receipt["exact_nanousd"], 3329925)
        self.assertIsNotNone(self.f.query("select halted from campaign")[0][0])
        ack = self.financial_ack()
        event = t.reconcile_unpriceable(self.f.ledger, "test-1", ack)
        self.assertEqual(event["exact_nanousd"], 3329925)
        self.assertFalse(event["invoice_reconciled"])
        self.assertEqual(self.f.query("select halted from campaign"), [(None,)])
        self.assertEqual(self.f.query("select raw,sha from responses"), before)
        self.assertEqual(
            self.f.query("select reserved,actual from attempts"), [(216144, 3330)]
        )
        self.assertEqual(t.reconcile_unpriceable(self.f.ledger, "test-1", ack), event)
        self.assertEqual(
            self.f.query("select count(*) from enrichment_financial_reconciliations"),
            [(1,)],
        )
        ack["reason"] = "Cannot rewrite event"
        with self.assertRaisesRegex(ValueError, "IMMUTABLE_FINANCIAL"):
            t.reconcile_unpriceable(self.f.ledger, "test-1", ack)

    def test_financial_reconciliation_never_clears_model_or_bound_halt(self):
        with patch.object(t, "send", return_value=self.f.raw()):
            self.dispatch()
        with closing(sqlite3.connect(self.f.ledger)) as db:
            db.execute("update campaign set halted='STAGE_PROVIDER_BOUND_VIOLATION'")
            db.commit()
        with self.assertRaisesRegex(ValueError, "CANNOT_CLEAR_OTHER_HALT"):
            t.reconcile_unpriceable(self.f.ledger, "test-1", self.financial_ack())
        self.assertEqual(
            self.f.query("select halted from campaign"),
            [("STAGE_PROVIDER_BOUND_VIOLATION",)],
        )

    def test_cache_write_unknown_alias_and_partition_stay_unpriceable(self):
        self.f.response["usage"]["input_tokens_details"] = {
            "cached_tokens": 60,
            "cache_write_tokens": 50,
        }
        with patch.object(t, "send", return_value=self.f.raw()):
            with self.assertRaisesRegex(ValueError, "UNPRICEABLE"):
                self.dispatch()
        self.assertEqual(self.f.query("select actual from attempts"), [(None,)])


if __name__ == "__main__":
    unittest.main()
