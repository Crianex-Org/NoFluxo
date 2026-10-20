import copy
import unittest
import json
from pathlib import Path
import tempfile
from unittest import mock
from reveal_cgu_benchmark_review import reveal
from build_cgu_benchmark_review import (
    answer,
    digest,
    freeze_record,
    make_packet,
    normalize_scores,
    validate_blind,
)
from assemble_cgu_benchmark_batches import exact_coverage, gate_quality, content_for


class ReviewContracts(unittest.TestCase):
    def setUp(self):
        self.payload = {
            "stem": "Em uma fila, o limite de concorrência foi reduzido; a medida pode reduzir pressão sobre o banco.",
            "format": "CE",
            "correct_boolean": True,
            "explanation": "Limitar concorrência restringe operações simultâneas.",
            "difficulty": 1,
            "difficulty_rationale": "Aplicação de um mecanismo aos fatos apresentados.",
        }
        self.original = {
            "revision_id": "r1",
            "item_id": "i1",
            "family_id": "f1",
            "payload": self.payload,
            "alignments": [
                {
                    "topic_revision_id": "t1",
                    "role": "assesses",
                    "objective_keys": ["queue"],
                }
            ],
        }
        self.topic = {
            "id": "t1",
            "contract_hash": "h1",
            "objectives": [{"key": "queue"}],
        }
        scores = {
            key: 2
            for key in (
                "wording",
                "conditions",
                "reasoning_fidelity",
                "ce_logic",
                "explanation",
                "difficulty_rationale",
                "provenance_mapping",
            )
        }
        scores["distractors"] = None
        self.record = {
            "original_revision_id": "r1",
            "item_id": "i1",
            "decision": "retain",
            "benchmark_ids": [],
            "reference_mode": "current_syllabus_gap",
            "independent_author_answer": True,
            "change_reason": "Os fatos delimitam a concorrência, sem atribuir garantia de latência.",
            "learning_impact": "none",
            "reasoning_before": "R1",
            "reasoning_after": "R1",
            "original_scores": scores.copy(),
            "candidate_scores": scores.copy(),
        }

    def freeze(self, record=None):
        return freeze_record(record or self.record, self.original, self.topic, {})

    def test_retained_item_has_actual_final_hash(self):
        self.assertEqual(self.freeze()["final_payload_sha256"], digest(self.payload))

    def test_blind_packet_never_leaks_key_or_explanations(self):
        packet = make_packet([self.freeze()], self.topic, {"r1": self.original})
        question = packet["items"][0]["question"]
        self.assertEqual(set(question), {"stem", "format"})
        self.assertNotIn("correct_boolean", str(packet))

    def test_single_low_dimension_cannot_be_averaged_away(self):
        record = copy.deepcopy(self.record)
        record["candidate_scores"]["conditions"] = 1
        with self.assertRaises(ValueError):
            self.freeze(record)

    def test_nonapplicable_dimension_not_scored_as_quality(self):
        scores = copy.deepcopy(self.record["candidate_scores"])
        scores["distractors"] = 3
        with self.assertRaises(ValueError):
            normalize_scores(scores, "CE", True)

    def test_true_and_integer_one_are_not_same_answer_type(self):
        record = copy.deepcopy(self.record)
        record["independent_author_answer"] = 1
        with self.assertRaises(ValueError):
            self.freeze(record)

    def test_changed_retained_payload_rejected(self):
        record = copy.deepcopy(self.record)
        record["payload"] = dict(self.payload, difficulty=2)
        with self.assertRaises(ValueError):
            self.freeze(record)

    def test_false_direct_historical_coverage_rejected(self):
        record = copy.deepcopy(self.record)
        record.update(reference_mode="direct_concept", benchmark_ids=["a1"])
        anchors = {
            "a1": {
                "reference_mode": "direct_concept",
                "topic_mapping": {"topic_revision_id": "other"},
            }
        }
        with self.assertRaises(ValueError):
            freeze_record(record, self.original, self.topic, anchors)

    def test_revision_key_must_match_own_solve(self):
        record = copy.deepcopy(self.record)
        record.update(
            decision="revise",
            payload=dict(self.payload, correct_boolean=False),
            learning_impact="payload_changed",
        )
        with self.assertRaises(ValueError):
            self.freeze(record)

    def test_unknown_objective_rejected(self):
        self.topic["objectives"] = [{"key": "other"}]
        with self.assertRaises(ValueError):
            self.freeze()

    def test_mc_options_must_match_declared_format(self):
        with self.assertRaises(ValueError):
            answer(
                {
                    "format": "ABCD",
                    "options": [{"id": "A"}, {"id": "B"}, {"id": "C"}],
                    "correct_option_id": "A",
                }
            )

    def test_review_incomplete_or_stale_cannot_pass(self):
        packet = make_packet([self.freeze()], self.topic, {"r1": self.original})
        for report in [
            {"items": []},
            {
                "items": [
                    {
                        "original_revision_id": "r1",
                        "final_payload_sha256": "stale",
                        "reasoning": "mechanism",
                    }
                ]
            },
        ]:
            with self.assertRaises(ValueError):
                validate_blind(packet, report)

    def test_review_duplicate_cannot_hide_missing(self):
        packet = make_packet([self.freeze()], self.topic, {"r1": self.original})
        item = {
            "original_revision_id": "r1",
            "final_payload_sha256": digest(self.payload),
            "answer": True,
            "reasoning": "Restrição de concorrência.",
        }
        with self.assertRaises(ValueError):
            validate_blind(packet, {"items": [item, item]})

    def test_full_bank_missing_and_duplicate_decisions_rejected(self):
        with self.assertRaises(ValueError):
            exact_coverage([], {"r1": self.original}, 1)
        with self.assertRaises(ValueError):
            exact_coverage(
                [{"original_revision_id": "r1"}] * 2, {"r1": self.original}, 1
            )

    def test_final_review_wrong_solve_cannot_pass(self):
        record = self.freeze()
        packet = make_packet([record], self.topic, {"r1": self.original})
        blind = {
            "items": [
                {
                    "original_revision_id": "r1",
                    "final_payload_sha256": digest(self.payload),
                    "answer": False,
                    "reasoning": "Wrong mechanism.",
                }
            ]
        }
        quality = {
            "items": [
                {
                    "original_revision_id": "r1",
                    "final_payload_sha256": digest(self.payload),
                    "verdict": "pass",
                    "scores": self.record["candidate_scores"],
                }
            ]
        }
        with self.assertRaises(ValueError):
            gate_quality(packet, {"records": [record]}, blind, quality)

    def test_content_assembly_preserves_identities_and_mappings(self):
        record = self.freeze()
        original = dict(
            self.original,
            origin="ai_generated",
            sources=[{"source_revision_id": "source1"}],
            placements=[{"node_id": "node1", "purpose": "general"}],
            generation_metadata={"agent_review": {"status": "pass"}},
        )
        content = content_for(record, original, {"verdict": "pass"}, {})
        for field in ("family_id", "alignments", "sources", "placements"):
            self.assertEqual(content[field], original[field])
        self.assertEqual(content["expected_library_revision_id"], "r1")
        self.assertNotIn("agent_review", content["generation_metadata"])
        self.assertEqual(
            content["generation_metadata"]["claude_api_validation"], "pending"
        )

    def test_reveal_incomplete_checkpoint_never_reads_answers(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            packet = make_packet([self.freeze()], self.topic, {"r1": self.original})
            (root / "blind.json").write_text(json.dumps(packet))
            report = root / "solve.json"
            report.write_text(json.dumps({"items": []}))
            with mock.patch.object(
                Path, "read_bytes", side_effect=AssertionError("Answer read forbidden")
            ):
                with self.assertRaises(ValueError):
                    reveal(root, report, root / "revealed.json")
            self.assertFalse((root / "revealed.json").exists())

    def test_reveal_pins_exact_answer_bytes_and_record_hash(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            record = self.freeze()
            packet = make_packet([record], self.topic, {"r1": self.original})
            (root / "blind.json").write_text(json.dumps(packet))
            (root / "unblind.json").write_text(json.dumps({"records": [record]}))
            report = root / "solve.json"
            report.write_text(
                json.dumps(
                    {
                        "items": [
                            {
                                "original_revision_id": "r1",
                                "final_payload_sha256": digest(self.payload),
                                "answer": True,
                                "reasoning": "Concorrência limita operações simultâneas.",
                            }
                        ]
                    }
                )
            )
            proof = reveal(root, report, root / "revealed.json")
            self.assertEqual(proof["record_hashes"]["r1"], digest(record))
            self.assertEqual(
                (root / "revealed.json").read_bytes(),
                (root / "unblind.json").read_bytes(),
            )
            self.assertEqual(report.stat().st_mode & 0o777, 0o444)

    def test_blind_question_type_validates_before_exposure(self):
        packet = make_packet([self.freeze()], self.topic, {"r1": self.original})
        report = {
            "items": [
                {
                    "original_revision_id": "r1",
                    "final_payload_sha256": digest(self.payload),
                    "answer": "A",
                    "reasoning": "A mechanism.",
                }
            ]
        }
        with self.assertRaises(ValueError):
            validate_blind(packet, report)

    def test_provenance_only_revision_preserves_learning_evidence(self):
        record = copy.deepcopy(self.record)
        record.update(
            decision="revise",
            payload=self.payload.copy(),
            notes={"metadata_only_revision": True},
            learning_impact="payload_changed",
        )
        frozen = self.freeze(record)
        self.assertEqual(frozen["learning_impact"], "none")
        self.assertEqual(frozen["change_kind"], "provenance_only")
        self.assertEqual(
            frozen["original_payload_sha256"], frozen["final_payload_sha256"]
        )

    def test_metadata_flag_cannot_hide_a_changed_payload(self):
        record = copy.deepcopy(self.record)
        record.update(
            decision="revise",
            payload=dict(self.payload, difficulty=2),
            notes={"metadata_only_revision": True},
            learning_impact="none",
        )
        with self.assertRaises(ValueError):
            self.freeze(record)


if __name__ == "__main__":
    unittest.main()
