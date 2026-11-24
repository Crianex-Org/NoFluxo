"""Offline regression gates for the acceptance compiler, without DB/providers."""

import copy
import json
from pathlib import Path
import tempfile
import unittest

from build_cgu_acceptance import (
    MAX_BYTES,
    archive_reviews,
    baseline_content,
    batch_contents,
    compile_content,
    digest,
    encoded,
    gate_reviews,
    identity,
    preserve_identity,
)


def original():
    return {
        "item_id": identity("item"),
        "revision_id": identity("original"),
        "kind": "question",
        "origin": "ai_generated",
        "family_id": identity("family"),
        "source_identity": None,
        "author_label": "Autor original",
        "payload": {
            "stem": "O controle precisa de evidência.",
            "format": "CE",
            "correct_boolean": True,
        },
        "generation_metadata": {
            "agent_review": {"status": "pass"},
            "benchmark_campaign": {
                "anchor_ids": ["old"],
                "independent_quality_review": {"verdict": "pass"},
            },
        },
        "sources": [
            {"source_revision_id": identity("existing-source"), "locator": "§1"}
        ],
        "alignments": [
            {
                "topic_revision_id": identity("topic"),
                "role": "assesses",
                "objective_keys": ["evidencia"],
            }
        ],
        "placements": [{"node_id": identity("node"), "purpose": "general"}],
    }


class ReviewGateTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.path = Path(self.tmp.name) / "quality-v2.json"
        self.record = {
            "original_revision_id": identity("original"),
            "payload": original()["payload"],
            "benchmark_ids": [],
            "reference_mode": "current_syllabus_gap",
        }
        self.record["final_payload_sha256"] = digest(self.record["payload"])
        self.theory = {"summary": "Distinguir condição e evidência."}
        self.report = {
            "model": "gpt-6.1-sol",
            "reviewed_final_records_sha256": "historical-whole-file-hash",
            "items": [
                {
                    "original_revision_id": self.record["original_revision_id"],
                    "reviewed_record_sha256": digest(self.record),
                    "final_payload_sha256": digest(self.record["payload"]),
                    "verdict": "pass",
                    "own_answer": True,
                    "answer_matches_author": True,
                    "ambiguity": False,
                    "scores": {
                        k: 2
                        for k in [
                            "wording",
                            "conditions",
                            "reasoning_fidelity",
                            "explanation",
                            "difficulty_rationale",
                            "provenance_mapping",
                            "ce_logic",
                        ]
                    },
                    **{
                        k: {"pass": True}
                        for k in [
                            "objective_alignment_check",
                            "reference_mode_check",
                            "theory_prepares",
                            "explanation_teaches",
                        ]
                    },
                }
            ],
            "theories": [
                {
                    "revision_id": identity("theory"),
                    "decision": "pass",
                    "payload_sha256": digest(self.theory),
                }
            ],
        }

    def tearDown(self):
        self.tmp.cleanup()

    def gate(self, records=None, theories=None):
        self.path.write_text(json.dumps(self.report))
        return gate_reviews(
            [self.path],
            records or [self.record],
            theories or {identity("theory"): self.theory},
            expected_parts=1,
        )

    def test_exact_record_gate_allows_historical_whole_file_hash(self):
        approved, theories, pins = self.gate()
        self.assertEqual(set(approved), {self.record["original_revision_id"]})
        self.assertEqual(len(theories), 1)
        self.assertEqual(pins[0]["review_mode"], "revision_aware_prior_exposure")

    def test_metadata_change_requires_new_record_review_even_same_payload(self):
        changed = dict(self.record, benchmark_ids=["unreviewed-anchor"])
        with self.assertRaisesRegex(ValueError, "Stale exact reviewed record"):
            self.gate([changed])

    def test_wrong_answer_boolean_is_not_equal_to_integer(self):
        self.report["items"][0]["own_answer"] = 1
        with self.assertRaisesRegex(ValueError, "Wrong independent answer"):
            self.gate()

    def test_nonpass_item_cannot_materialize(self):
        self.report["items"][0]["verdict"] = "revise"
        with self.assertRaisesRegex(ValueError, "Non-pass item"):
            self.gate()

    def test_missing_report_cannot_materialize(self):
        with self.assertRaisesRegex(ValueError, "Missing final report"):
            gate_reviews([self.path], [self.record], {}, expected_parts=1)

    def test_missing_positive_check_or_low_score_cannot_pass(self):
        self.report["items"][0]["reference_mode_check"] = {
            "reason": "no explicit result"
        }
        with self.assertRaisesRegex(ValueError, "Missing positive"):
            self.gate()
        self.report["items"][0]["reference_mode_check"] = {"pass": True}
        self.report["items"][0]["scores"]["provenance_mapping"] = 1
        with self.assertRaisesRegex(ValueError, "minimum not met"):
            self.gate()

    def test_stale_theory_rejected_independently_of_question(self):
        with self.assertRaisesRegex(ValueError, "Stale theory payload"):
            self.gate(theories={identity("theory"): {"summary": "Changed teaching."}})

    def test_duplicate_report_item_rejected(self):
        self.report["items"].append(copy.deepcopy(self.report["items"][0]))
        with self.assertRaisesRegex(ValueError, "Duplicate or foreign"):
            self.gate()

    def test_incomplete_review_coverage_rejected(self):
        extra = dict(self.record, original_revision_id=identity("another"))
        with self.assertRaisesRegex(ValueError, "coverage incomplete"):
            self.gate(records=[self.record, extra])


class ReplacementTests(unittest.TestCase):
    def test_compilation_preserves_identity_and_learning_projection_for_metadata_only(
        self,
    ):
        old = original()
        record = {
            "payload": copy.deepcopy(old["payload"]),
            "reference_mode": "current_syllabus_gap",
            "benchmark_ids": [],
            "repair_source_keys": [],
            "change_reason": "Proveniência apenas.",
        }
        compiled = compile_content(
            old,
            baseline_content(old),
            record,
            {"payload_sha256": digest(old["payload"])},
            {},
        )
        preserve_identity(baseline_content(old), compiled)
        self.assertEqual(compiled["payload"], old["payload"])
        self.assertNotEqual(compiled["revision_id"], old["revision_id"])
        meta = compiled["generation_metadata"]
        self.assertNotIn("agent_review", meta)
        self.assertIn("historical_agent_review", meta)
        self.assertEqual(meta["benchmark_campaign"]["anchor_ids"], [])
        self.assertIn(
            "historical_independent_quality_review", meta["benchmark_campaign"]
        )
        self.assertEqual(meta["acceptance_campaign"]["learning_impact"], "none")

    def test_outside_sample_bridges_are_explicitly_provisional(self):
        old = original()
        first = compile_content(old, baseline_content(old), None, None, {})
        second = compile_content(old, baseline_content(old), None, None, {})
        self.assertEqual(first, second)
        meta = first["generation_metadata"]
        self.assertEqual(
            meta["benchmark_campaign"]["historical_mapping_status"],
            "provisional_not_revalidated",
        )
        self.assertNotIn("independent_acceptance_review", meta["acceptance_campaign"])

    def test_families_and_alignment_changes_are_rejected(self):
        before = baseline_content(original())
        after = copy.deepcopy(before)
        after["alignments"][0]["objective_keys"] = ["foreign"]
        with self.assertRaisesRegex(ValueError, "Baseline changed: alignments"):
            preserve_identity(before, after)

    def test_new_source_declared_once_in_first_referencing_batch(self):
        source = {
            "revision_id": identity("new-revision"),
            "id": identity("new-source"),
            "key": "new",
            "kind": "author_reference",
            "locator": "§2",
        }
        rows = []
        for n in range(5):
            content = baseline_content(original())
            content["id"] = identity("item" + str(n))
            content["revision_id"] = identity("revision" + str(n))
            if n >= 2:
                content["sources"].append(
                    {
                        "source_revision_id": source["revision_id"],
                        "locator": source["locator"],
                    }
                )
            rows.append(content)
        batches = batch_contents(
            rows,
            [{"id": identity("node"), "parent_id": None}],
            identity("subject"),
            identity("release"),
            {"new": source},
            limit=2,
        )
        self.assertEqual([len(b["contents"]) for b in batches], [2, 2, 1])
        self.assertEqual([len(b["sources"]) for b in batches], [0, 1, 0])
        self.assertTrue(
            all(
                not b["topics"] and not b["adoptions"] and "taxonomy_extension" not in b
                for b in batches
            )
        )
        self.assertTrue(all(len(encoded(b).encode()) <= MAX_BYTES for b in batches))

    def test_single_oversize_record_rejected_before_writing(self):
        content = baseline_content(original())
        content["payload"]["stem"] = "x" * MAX_BYTES
        with self.assertRaisesRegex(ValueError, "Single content exceeds"):
            batch_contents([content], [], identity("subject"), identity("release"), {})

    def test_archived_reviews_keep_claims_historical(self):
        result = archive_reviews(
            {
                "agent_review": {"status": "pass"},
                "nested": {"independent_review_sha256": "old"},
            }
        )
        self.assertIn("historical_agent_review", result)
        self.assertIn("historical_independent_review_sha256", result["nested"])


if __name__ == "__main__":
    unittest.main()
