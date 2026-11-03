"""Offline regression tests: no real credentials, providers or campaign writes."""

from contextlib import closing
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


if __name__ == "__main__":
    unittest.main()
