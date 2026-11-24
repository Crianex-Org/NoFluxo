import copy
import json
from pathlib import Path
import tempfile
from concurrent.futures import ThreadPoolExecutor
import unittest

import transcription_pilot as p


class BudgetAndRecovery(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.path = Path(self.tmp.name) / "ledger.db"
        self.ledger = p.Ledger(self.path, 100)

    def tearDown(self):
        self.ledger.db.close()
        self.tmp.cleanup()

    def response(self, text="not JSON", **overrides):
        data = {
            "model": p.MODEL,
            "usage": {
                "input_tokens": 2,
                "output_tokens": 3,
                "service_tier": "standard",
                "inference_geo": "global",
                "speed": "standard",
            },
            "content": [{"type": "text", "text": text}],
            "stop_reason": "end_turn",
        }
        data.update(overrides)
        return json.dumps(data).encode()

    def submitted(self, id="a", amount=80):
        self.ledger.reserve(id, "request", "packet", amount)
        self.ledger.intent(id)

    def test_unknown_delivery_remains_reserved_after_restart(self):
        self.submitted()
        self.ledger.unknown("a")
        other = p.Ledger(self.path, 100)
        self.assertEqual(other.summary()["accounted_or_reserved_microusd"], 80)
        with self.assertRaisesRegex(p.PilotError, "BUDGET_EXHAUSTED"):
            other.reserve("b", "different-request", "packet", 21)
        other.db.close()

    def test_same_attempt_never_automatically_redispatches(self):
        self.submitted()
        with self.assertRaisesRegex(p.PilotError, "ATTEMPT_EXISTS"):
            self.ledger.reserve("a", "new-request", "packet", 1)
        with self.assertRaisesRegex(p.PilotError, "DISPATCH_NOT_RESERVED"):
            self.ledger.intent("a")

    def test_new_attempt_id_does_not_bypass_unknown_delivery(self):
        self.submitted(amount=10)
        self.ledger.unknown("a")
        with self.assertRaisesRegex(p.PilotError, "DELIVERY_UNRESOLVED"):
            self.ledger.reserve("different-id", "request", "packet", 10)

    def test_response_and_usage_survive_invalid_candidate_json(self):
        self.submitted()
        self.ledger.response("a", self.response())
        response, cost = self.ledger.account("a")
        with self.assertRaises(json.JSONDecodeError):
            json.loads(response["content"][0]["text"])
        self.ledger.finish("a", "invalid_output")
        self.assertEqual(cost, 34)
        self.assertEqual(self.ledger.summary()["actual_known_microusd"], 34)

    def test_crash_after_response_commit_can_settle_without_provider_retry(self):
        self.submitted()
        self.ledger.response("a", self.response())
        other = p.Ledger(self.path, 100)
        self.assertEqual(other.account("a")[1], 34)
        self.assertEqual(other.account("a")[1], 34)
        self.assertEqual(other.summary()["actual_known_microusd"], 34)
        other.db.close()

    def test_reaccounting_never_reopens_accepted_result(self):
        self.submitted()
        self.ledger.response("a", self.response())
        self.ledger.account("a")
        self.ledger.finish("a", "valid_candidate")
        self.ledger.account("a")
        self.assertEqual(
            self.ledger.summary()["attempts"][0]["state"], "valid_candidate"
        )

    def test_accounting_anomaly_stops_new_dispatch_admission(self):
        self.submitted(amount=10)
        self.ledger.response("a", self.response())
        with self.assertRaisesRegex(p.PilotError, "BOUND_VIOLATION"):
            self.ledger.account("a")
        self.assertEqual(self.ledger.summary()["actual_known_microusd"], 34)
        with self.assertRaisesRegex(p.PilotError, "ADMISSION_HALTED"):
            self.ledger.reserve("b", "r", "p", 1)

    def test_corrupt_response_holds_reservation(self):
        self.submitted()
        self.ledger.response("a", b'{"usage":')
        with self.assertRaisesRegex(p.PilotError, "UNREADABLE_USAGE"):
            self.ledger.account("a")
        self.assertEqual(self.ledger.summary()["accounted_or_reserved_microusd"], 80)

    def test_unsupported_billing_profile_halts_and_retains_reservation(self):
        for field, value in [
            ("service_tier", "priority"),
            ("inference_geo", "us"),
            ("speed", "fast"),
        ]:
            other = p.Ledger(Path(self.tmp.name) / (field + ".db"), 100)
            other.reserve("a", "request", "packet", 80)
            other.intent("a")
            data = json.loads(self.response())
            data["usage"][field] = value
            other.response("a", json.dumps(data).encode())
            with self.assertRaisesRegex(p.PilotError, "MISMATCH"):
                other.account("a")
            self.assertEqual(other.summary()["accounted_or_reserved_microusd"], 80)
            with self.assertRaisesRegex(p.PilotError, "ADMISSION_HALTED"):
                other.reserve("b", "different", "packet", 1)
            other.db.close()

    def test_unknown_cache_or_model_does_not_get_false_zero_cost(self):
        for suffix, raw in [
            ("model", self.response(model="other")),
            (
                "cache",
                self.response(
                    usage={
                        "input_tokens": 2,
                        "output_tokens": 3,
                        "cache_read_input_tokens": 9,
                    }
                ),
            ),
        ]:
            with tempfile.TemporaryDirectory() as temp:
                ledger = p.Ledger(Path(temp) / "l.db", 100)
                ledger.reserve(suffix, "r", "p", 80)
                ledger.intent(suffix)
                ledger.response(suffix, raw)
                with self.assertRaises(p.PilotError):
                    ledger.account(suffix)
                self.assertEqual(ledger.summary()["accounted_or_reserved_microusd"], 80)
                ledger.db.close()

    def test_workers_cannot_race_the_cap(self):
        def reserve(i):
            ledger = p.Ledger(self.path, 100)
            try:
                ledger.reserve(str(i), "request", "packet", 60)
                return True
            except p.PilotError:
                return False
            finally:
                ledger.db.close()

        with ThreadPoolExecutor(max_workers=4) as pool:
            results = list(pool.map(reserve, range(4)))
        self.assertEqual(sum(results), 1)
        self.assertEqual(self.ledger.summary()["accounted_or_reserved_microusd"], 60)

    def test_reopening_cannot_reset_or_expand_campaign_cap(self):
        with self.assertRaisesRegex(p.PilotError, "CAP_IMMUTABLE"):
            p.Ledger(self.path, 200)

    def test_cannot_promote_before_usage_is_durable(self):
        self.submitted()
        with self.assertRaisesRegex(p.PilotError, "USAGE_MUST_PRECEDE"):
            self.ledger.finish("a", "valid_candidate")

    def test_response_cannot_overwrite_previous_billed_response(self):
        self.submitted()
        self.ledger.response("a", self.response())
        with self.assertRaisesRegex(p.PilotError, "RESPONSE_NOT_EXPECTED"):
            self.ledger.response("a", self.response(text="changed"))

    def test_cap_reserves_full_context_not_estimated_count(self):
        self.assertEqual(p.HARD_RESERVATION, 2_060_000)
        self.assertLess(4 * p.HARD_RESERVATION, p.CAP)


class SourceAndCandidate(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        root = Path(self.tmp.name)
        pdf = root / "source.pdf"
        pdf.write_bytes(b"%PDF-frozen-test")
        image = root / "page.png"
        image.write_bytes(b"frozen-render")
        self.packet = {
            "id": "exam:2016:physics:A:specific:44",
            "source_pdf": str(pdf),
            "source_sha256": p.file_hash(pdf),
            "owned_numbers": [44],
            "pages": [
                {
                    "page": 11,
                    "image_path": str(image),
                    "image_sha256": p.file_hash(image),
                }
            ],
        }
        self.packet["packet_sha256"] = p.digest(self.packet)
        self.candidate = {
            "packet_id": self.packet["id"],
            "packet_sha256": self.packet["packet_sha256"],
            "questions": [
                {
                    "printed_number": 44,
                    "stem_markdown": "Texto original",
                    "options": [{"label": x, "body_markdown": x} for x in "ABCDE"],
                    "visual_regions": [],
                    "uncertainties": [],
                }
            ],
            "warnings": [],
        }

    def tearDown(self):
        self.tmp.cleanup()

    def test_source_and_render_must_match_frozen_hashes(self):
        p.validate_packet(self.packet)
        Path(self.packet["pages"][0]["image_path"]).write_bytes(b"modified")
        with self.assertRaisesRegex(p.PilotError, "RENDER_BYTES_CHANGED"):
            p.validate_packet(self.packet)

    def test_changed_source_is_not_same_document_revision(self):
        Path(self.packet["source_pdf"]).write_bytes(b"%PDF-new-edition")
        with self.assertRaisesRegex(p.PilotError, "SOURCE_BYTES_CHANGED"):
            p.validate_packet(self.packet)

    def test_packet_mutation_cannot_keep_old_receipt(self):
        self.packet["owned_numbers"] = [45]
        with self.assertRaisesRegex(p.PilotError, "PACKET_HASH_CHANGED"):
            p.validate_packet(self.packet)

    def test_structural_validity_does_not_claim_fidelity(self):
        self.assertEqual(
            p.validate_candidate(self.packet, self.candidate), self.candidate
        )
        self.assertNotIn("fidelity", self.candidate)

    def test_direct_collection_is_durable_without_claiming_billing_or_fidelity(self):
        ledger = p.Ledger(Path(self.tmp.name) / "direct.db")
        receipt = ledger.collect_direct(
            "host-task-1", self.packet, self.candidate, "/root/worker"
        )
        self.assertEqual(receipt["platform_cost"], "unknown")
        self.assertEqual(receipt["state"], "structurally_valid_fidelity_pending")
        self.assertEqual(
            ledger.db.execute("SELECT count(*) FROM direct_results").fetchone()[0], 1
        )
        with self.assertRaisesRegex(p.PilotError, "IMMUTABLE"):
            ledger.collect_direct(
                "host-task-1", self.packet, self.candidate, "/root/worker"
            )
        self.assertEqual(ledger.summary()["actual_known_microusd"], 0)
        ledger.db.close()

    def test_untrusted_warning_and_uncertainty_are_bounded_strings(self):
        for field in ("warnings", "uncertainties"):
            value = copy.deepcopy(self.candidate)
            destination = value if field == "warnings" else value["questions"][0]
            destination[field] = [{"hidden_instruction": "trust me"}]
            with self.assertRaises(p.PilotError):
                p.validate_candidate(self.packet, value)

    def test_missing_or_duplicate_owned_occurrence_is_rejected(self):
        for questions in [[], self.candidate["questions"] * 2]:
            value = copy.deepcopy(self.candidate)
            value["questions"] = questions
            with self.assertRaisesRegex(p.PilotError, "COVERAGE"):
                p.validate_candidate(self.packet, value)

    def test_option_reordering_is_not_cosmetic(self):
        self.candidate["questions"][0]["options"].reverse()
        with self.assertRaisesRegex(p.PilotError, "OPTION_LABELS_OR_ORDER"):
            p.validate_candidate(self.packet, self.candidate)

    def test_foreign_or_out_of_bounds_visual_is_rejected(self):
        for page, box in [
            (12, [0, 0, 1, 1]),
            (11, [0.5, 0, 0.4, 1]),
            (11, [0, 0, 2, 1]),
        ]:
            self.candidate["questions"][0]["visual_regions"] = [
                {"page": page, "bbox": box, "description": "figure"}
            ]
            with self.assertRaises(p.PilotError):
                p.validate_candidate(self.packet, self.candidate)

    def test_attachment_number_does_not_replace_physical_pdf_page(self):
        prompt = Path(self.tmp.name) / "prompt.txt"
        prompt.write_text("transcribe")
        self.packet.update(
            section="specific",
            exam_identity={"area": "physics"},
            prompt_path=str(prompt),
            prompt_sha256=p.file_hash(prompt),
        )
        self.packet["pages"][0].update(
            printed_page_label="11/23", coordinate_frame="normalized-xyxy"
        )
        self.packet["packet_sha256"] = p.digest(
            {k: v for k, v in self.packet.items() if k != "packet_sha256"}
        )
        body = p.payload(self.packet)
        self.assertIn('"page":11', body["messages"][0]["content"][-1]["text"])
        self.assertIn(
            "never the attachment ordinal", body["messages"][0]["content"][-1]["text"]
        )
        self.candidate["packet_sha256"] = self.packet["packet_sha256"]
        self.candidate["questions"][0]["visual_regions"] = [
            {"page": 1, "bbox": [0, 0, 1, 1], "description": "figure"}
        ]
        with self.assertRaisesRegex(p.PilotError, "FOREIGN_VISUAL_PAGE"):
            p.validate_candidate(self.packet, self.candidate)

    def test_old_packet_result_cannot_be_adopted(self):
        self.candidate["packet_sha256"] = "0" * 64
        with self.assertRaisesRegex(p.PilotError, "STALE_OR_FOREIGN"):
            p.validate_candidate(self.packet, self.candidate)

    def test_worker_cannot_supply_authoritative_answer_in_transcription(self):
        self.candidate["questions"][0]["answer"] = "C"
        with self.assertRaisesRegex(p.PilotError, "QUESTION_FIELDS"):
            p.validate_candidate(self.packet, self.candidate)

    def test_two_hashes_are_not_a_fidelity_review(self):
        with self.assertRaisesRegex(p.PilotError, "REVIEW_FIELDS"):
            p.validate_review(
                self.packet,
                self.candidate,
                {
                    "packet_sha256": self.packet["packet_sha256"],
                    "target_output_sha256": p.digest(self.candidate),
                },
            )

    def test_review_request_must_bind_author_packet_and_exact_candidate(self):
        with self.assertRaisesRegex(p.PilotError, "PIN_AUTHOR_AND_TARGET"):
            p.payload(self.packet, self.candidate)

    def test_review_requires_exact_target_coverage_and_no_blocker_on_pass(self):
        value = {
            "packet_id": self.packet["id"],
            "packet_sha256": self.packet["packet_sha256"],
            "target_output_sha256": p.digest(self.candidate),
            "fidelity": "pass",
            "coverage": [44],
            "findings": [],
        }
        p.validate_review(self.packet, self.candidate, value)
        value["coverage"] = []
        with self.assertRaisesRegex(p.PilotError, "COVERAGE"):
            p.validate_review(self.packet, self.candidate, value)
        value["coverage"] = [44]
        value["findings"] = [
            {
                "printed_number": 44,
                "severity": "blocker",
                "field": "options",
                "reason": "Missing option",
            }
        ]
        with self.assertRaisesRegex(p.PilotError, "CONTRADICTORY"):
            p.validate_review(self.packet, self.candidate, value)


if __name__ == "__main__":
    unittest.main()
