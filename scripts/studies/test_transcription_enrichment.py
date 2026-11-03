"""Offline behavioral tests; no fixture answer is an actual official key."""

import copy
import json
from pathlib import Path
import tempfile
import unittest

import transcription_enrichment as flow
import transcription_keys as keys


class EnrichmentTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        pdf = self.root / "exam.pdf"
        pdf.write_bytes(b"%PDF-1.4\nsynthetic fixture")
        self.archive = {
            "exams": {
                "exam": {
                    "identity": {
                        "institution": "Synthetic",
                        "board": "Test",
                        "edition": "2026",
                        "role": "Test",
                        "area": "Physics",
                        "booklet": "A",
                        "section": "specific",
                    },
                    "source": {"path": str(pdf), "sha256": flow.p.file_hash(pdf)},
                    "source_contains_visible_answer_marks": False,
                }
            },
            "passages": {
                "p1": {"id": "p1", "body_markdown": "Contexto sintético.", "assets": []}
            },
            "questions": [
                {
                    "exam": "exam",
                    "id": "objective-1",
                    "printed_number": 1,
                    "kind": "true_false",
                    "stem_markdown": "Enunciado sintético.",
                    "options": [],
                    "passage_ids": ["p1"],
                    "assets": [],
                    "visual_regions": [],
                    "uncertainties": [],
                }
            ],
        }
        self.question = self.archive["questions"][0]
        self.packet = flow.seal(
            "blind_solver",
            self.question,
            self.archive,
            flow.source_context(self.archive, self.question),
            {},
            flow.SOLVER_PROMPT,
        )
        self.solver = self.envelope(
            self.packet,
            {
                "answer": "C",
                "steps": [
                    {
                        "title": "Identificar",
                        "body_markdown": "Dados sintéticos: $x=1$.",
                        "concepts": [],
                    },
                    {
                        "title": "Concluir",
                        "body_markdown": "A proposição sintética é verdadeira.",
                        "concepts": [
                            {"title": "Identidade", "body_markdown": "$1=1$."}
                        ],
                    },
                ],
                "distractor_explanations": {},
                "uncertainties": [],
            },
        )

    def envelope(self, packet, result):
        return {
            k: packet[k]
            for k in ("schema_version", "stage", "question_id", "packet_sha256")
        } | {"result": result}

    def key_rows(self, answer="C", status="reconciled"):
        return {
            "questions": [
                {
                    "exam_id": "exam",
                    "question_id": "objective-1",
                    "printed_number": 1,
                    "kind": "true_false",
                    "answer": answer,
                    "question_sha256": keys.question_fingerprint(
                        self.question, self.archive
                    ),
                    "status": status,
                    "candidates": [],
                    "issues": [],
                }
            ]
        }

    def collect_solver(self):
        return flow.collect(
            self.packet, self.archive, self.solver, self.root, "author-one"
        )

    def review(self):
        self.collect_solver()
        plan = flow.plan_reviews(self.archive, self.key_rows(), self.root)
        packet = flow.read(plan["packets"][0])
        result = {
            "verdict": "pass",
            "checks": {
                k: {
                    "verdict": "pass",
                    "evidence": "Conferência específica sintética: x=1 e a conclusão coincide.",
                }
                for k in flow.CHECKS
            },
            "findings": [],
        }
        return packet, self.envelope(packet, result)

    def test_source_only_packet_does_not_include_enrichment(self):
        self.question["official_key"] = "E"
        self.question["classification"] = {"answer": "E"}
        self.question["explanation"] = "solution leak"
        packet = flow.seal(
            "blind_solver",
            self.question,
            self.archive,
            flow.source_context(self.archive, self.question),
            {},
            flow.SOLVER_PROMPT,
        )
        self.assertNotIn("official_key", json.dumps(packet))
        self.assertNotIn("solution leak", json.dumps(packet))
        flow.validate_result(
            packet, self.archive, self.envelope(packet, self.solver["result"])
        )

    def test_injected_key_in_source_only_packet_rejected_even_resealed(self):
        bad = copy.deepcopy(self.packet)
        bad["inputs"]["official_key"] = "C"
        bad["packet_sha256"] = flow.digest(
            {k: v for k, v in bad.items() if k != "packet_sha256"}
        )
        with self.assertRaisesRegex(ValueError, "BLIND_PACKET"):
            flow.validate_result(
                bad, self.archive, self.envelope(bad, self.solver["result"])
            )

    def test_visible_marks_never_claim_blindness(self):
        self.archive["exams"]["exam"]["source_contains_visible_answer_marks"] = True
        self.assertFalse(
            flow.source_context(self.archive, self.question)["answer_blind"]
        )

    def test_shared_passage_change_invalidates_solver(self):
        self.archive["passages"]["p1"]["body_markdown"] += " changed"
        with self.assertRaisesRegex(ValueError, "STALE"):
            flow.validate_result(self.packet, self.archive, self.solver)

    def test_changed_pdf_blocks_dispatch(self):
        Path(self.archive["exams"]["exam"]["source"]["path"]).write_bytes(
            b"%PDF-changed"
        )
        with self.assertRaisesRegex(ValueError, "PDF_CHANGED"):
            flow.validate_result(self.packet, self.archive, self.solver)

    def test_foreign_result_binding_rejected(self):
        bad = copy.deepcopy(self.solver)
        bad["question_id"] = "other"
        with self.assertRaisesRegex(ValueError, "BINDING"):
            flow.validate_result(self.packet, self.archive, bad)

    def test_undetermined_requires_reason_and_does_not_get_forced(self):
        bad = copy.deepcopy(self.solver)
        bad["result"]["answer"] = "undetermined"
        with self.assertRaisesRegex(ValueError, "REQUIRES_REASON"):
            flow.validate_result(self.packet, self.archive, bad)
        bad["result"]["uncertainties"] = ["Falta dado indispensável."]
        flow.validate_result(self.packet, self.archive, bad)

    def test_disagreement_and_annulment_do_not_plan_rationalization(self):
        self.collect_solver()
        for rows in (self.key_rows("E"), self.key_rows("annulled", "annulled")):
            planned = flow.plan_reviews(self.archive, rows, self.root)
            self.assertEqual(planned["packets"], [])
            self.assertEqual(len(planned["held"]), 1)

    def test_pass_needs_every_rubric_and_evidence(self):
        packet, result = self.review()
        del result["result"]["checks"]["derivation"]
        with self.assertRaises(ValueError):
            flow.validate_result(packet, self.archive, result)

    def test_contradictory_review_rejected(self):
        packet, result = self.review()
        result["result"]["checks"]["derivation"]["verdict"] = "fail"
        with self.assertRaisesRegex(ValueError, "CONTRADICTORY"):
            flow.validate_result(packet, self.archive, result)

    def test_review_cannot_change_solution(self):
        packet, result = self.review()
        packet["inputs"]["explanation"] += " altered"
        packet["packet_sha256"] = flow.digest(
            {k: v for k, v in packet.items() if k != "packet_sha256"}
        )
        with self.assertRaisesRegex(ValueError, "REVIEW_INPUT"):
            flow.validate_result(
                packet, self.archive, self.envelope(packet, result["result"])
            )

    def test_key_revision_invalidates_review_but_not_blind_solver(self):
        packet, result = self.review()
        flow.collect(packet, self.archive, result, self.root, "reviewer-two")
        flow.validate_result(self.packet, self.archive, self.solver)
        output = flow.assemble(self.archive, self.key_rows("E"), self.root)
        self.assertIn("solver_key_disagreement", output["questions"][0]["holds"])
        self.assertIn("stale_solution_review", output["questions"][0]["holds"])

    def test_same_actor_and_missing_classification_hold_export(self):
        packet, result = self.review()
        flow.collect(packet, self.archive, result, self.root, "author-one")
        output = flow.assemble(self.archive, self.key_rows(), self.root)
        holds = output["questions"][0]["holds"]
        self.assertIn("same_author_and_reviewer", holds)
        self.assertIn("missing_top60_jev_classification", holds)
        self.assertEqual(output["questions"][0]["solution_status"], "unreviewed")
        self.assertFalse(output["production_imported"])

    def test_api_review_cannot_claim_an_undispatched_provider_attempt(self):
        packet, result = self.review()
        execution = {
            "executor": "api",
            "actor_claim": "claude:never-dispatched",
            "identity_attestation": "provider_response",
            "platform_cost": "provider_metered",
            "evidence": {"attempt_id": "never-dispatched"},
        }
        with self.assertRaisesRegex(ValueError, "API_EXECUTION_NOT_VERIFIED"):
            flow.collect(
                packet,
                self.archive,
                result,
                self.root,
                "claude:never-dispatched",
                "api",
                execution,
            )

    def test_step_format_and_marker_injection(self):
        text = flow.render_steps(self.solver["result"]["steps"])
        self.assertIn("\n\n---\n\n", text)
        self.assertIn(":::concept Identidade", text)
        bad = copy.deepcopy(self.solver["result"]["steps"])
        bad[0]["body_markdown"] = "Texto\n:::concept injected\n"
        with self.assertRaisesRegex(ValueError, "HOST_OWNED"):
            flow.render_steps(bad)

    def test_arbitrary_html_rejected(self):
        bad = copy.deepcopy(self.solver)
        bad["result"]["steps"][0]["body_markdown"] = "<img src='https://bad.example'>"
        with self.assertRaisesRegex(ValueError, "HTML"):
            flow.validate_result(self.packet, self.archive, bad)

    def test_immutable_direct_results(self):
        self.collect_solver()
        self.collect_solver()  # exact idempotent replay
        other = copy.deepcopy(self.solver)
        other["result"]["answer"] = "E"
        with self.assertRaisesRegex(ValueError, "IMMUTABLE"):
            flow.collect(self.packet, self.archive, other, self.root, "author-one")

    def test_existing_artifact_tampering_is_not_current(self):
        self.collect_solver()
        file = next((self.root / "results").glob("*.json"))
        value = flow.read(file)
        value["output"]["result"]["answer"] = "E"
        file.write_text(json.dumps(value))
        self.assertEqual(flow.artifacts(self.root, self.archive, "blind_solver"), {})


if __name__ == "__main__":
    unittest.main()
