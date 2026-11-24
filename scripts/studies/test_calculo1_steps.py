"""Regression guards for correct-solution-only course revisions."""

import copy
import hashlib
import json
from pathlib import Path
import unittest

from verify_calculo1_steps import validate_bank, validate_solution, validate_index
from assemble_calculo1_steps import NAMESPACE
import uuid


class CorrectSolutionScopeTests(unittest.TestCase):
    def setUp(self):
        root = Path(__file__).resolve().parents[2]
        pilot = json.loads(
            (
                root
                / "supabase/study-content/calculo1-step-solutions-pilot-20261019/pilot.json"
            ).read_text()
        )
        self.sources = {}
        qs = []
        for n, item in enumerate(pilot["items"]):
            old = {
                "id": item["content_id"],
                "revision_id": item["revision_id"],
                "payload": item["original_payload"],
            }
            self.sources[old["revision_id"]] = old
            qs.append(
                {
                    "key": f"Q{n}",
                    "item_id": old["id"],
                    "previous_revision_id": old["revision_id"],
                    "revision_id": f"new-{n}",
                    "original_content": old,
                    "payload": {
                        **copy.deepcopy(old["payload"]),
                        "explanation": item["proposed_explanation"],
                    },
                }
            )
        self.bank = {"author": "author", "questions": qs}
        self.review = {
            "schema": "calculo-correct-steps-quality-v1",
            "reviewer": "independent",
            "bank_sha256": "frozen",
            "unresolved": [],
            "questions": [
                {
                    "key": q["key"],
                    "revision_id": q["revision_id"],
                    "explanation_sha256": hashlib.sha256(
                        q["payload"]["explanation"].encode()
                    ).hexdigest(),
                    "decision": "pass",
                    "explanation_ok": True,
                    "issues": [],
                    "full_manual_review": True,
                    "independent_answer": q["payload"]["correct_option_id"],
                    "checks": dict.fromkeys(
                        [
                            "mathematics",
                            "conditions",
                            "transitions",
                            "concept",
                            "pedagogy",
                            "tex",
                        ],
                        "pass",
                    ),
                }
                for q in qs
            ],
        }

    def run_case(self, bank=None, review=None):
        return validate_bank(
            bank or self.bank, self.sources, {}, review or self.review, "frozen"
        )

    def test_valid_scope_and_complete_independent_review(self):
        self.assertEqual(self.run_case(), 82)

    def test_wrong_option_edit_is_rejected(self):
        bank = copy.deepcopy(self.bank)
        bank["questions"][0]["payload"]["distractor_explanations"]["A"] += "changed"
        with self.assertRaisesRegex(ValueError, "QUESTION_OR_DISTRACTOR_CHANGED"):
            self.run_case(bank)

    def test_stem_edit_is_rejected(self):
        bank = copy.deepcopy(self.bank)
        bank["questions"][0]["payload"]["stem"] += "changed"
        with self.assertRaisesRegex(ValueError, "QUESTION_OR_DISTRACTOR_CHANGED"):
            self.run_case(bank)

    def test_self_review_is_rejected(self):
        review = copy.deepcopy(self.review)
        review["reviewer"] = "author"
        with self.assertRaisesRegex(ValueError, "SELF_REVIEW"):
            self.run_case(review=review)

    def test_stale_review_is_rejected(self):
        review = copy.deepcopy(self.review)
        review["bank_sha256"] = "old"
        with self.assertRaisesRegex(ValueError, "STALE_REVIEW"):
            self.run_case(review=review)

    def test_unreviewed_delta_is_rejected(self):
        bank = copy.deepcopy(self.bank)
        bank["questions"][0]["payload"]["explanation"] += "\nExtra."
        with self.assertRaisesRegex(ValueError, "REVIEW_TEXT"):
            self.run_case(bank)

    def test_open_findings_are_rejected(self):
        review = copy.deepcopy(self.review)
        review["unresolved"] = ["required correction"]
        with self.assertRaisesRegex(ValueError, "OPEN_FINDINGS"):
            self.run_case(review=review)

    def test_missing_item_review_is_rejected(self):
        review = copy.deepcopy(self.review)
        review["questions"].pop()
        with self.assertRaisesRegex(ValueError, "REVIEW_COVERAGE"):
            self.run_case(review=review)

    def test_incomplete_concept_is_rejected(self):
        with self.assertRaisesRegex(ValueError, "ONE_COMPLETE_CONCEPT_REQUIRED"):
            validate_solution(
                self.bank["questions"][0]["payload"]["explanation"].replace(
                    "\n:::\n", "\n"
                )
            )

    def test_unbalanced_math_is_rejected(self):
        with self.assertRaisesRegex(ValueError, "MATH_DELIMITER"):
            validate_solution(self.bank["questions"][0]["payload"]["explanation"] + "$")

    def test_wrong_independent_answer_is_rejected(self):
        review = copy.deepcopy(self.review)
        review["questions"][0]["independent_answer"] = "wrong"
        with self.assertRaisesRegex(ValueError, "INDEPENDENT_ANSWER_MISMATCH"):
            self.run_case(review=review)

    def test_index_binds_all_topics_hashes_parent_and_release(self):
        source = {
            "subject_id": "subject",
            "base_release_id": "parent",
            "topics": [{"number": n, "file": f"{n}.json"} for n in range(34)],
        }
        hashes = {t["file"]: str(t["number"]) for t in source["topics"]}
        rows = [
            {
                "topic_number": t["number"],
                "file": t["file"],
                "bank_sha256": hashes[t["file"]],
                "questions": 30,
            }
            for t in source["topics"]
        ]
        index = {
            "schema_version": 1,
            "questions": 1020,
            "subject_id": "subject",
            "expected_release_id": "parent",
            "topics": rows,
            "release_id": str(
                uuid.uuid5(NAMESPACE, ":".join(t["bank_sha256"] for t in rows))
            ),
        }
        validate_index(index, source, hashes)
        for field, value in [
            ("topics", rows[:-1]),
            ("release_id", "unrelated"),
            ("expected_release_id", "other"),
        ]:
            changed = copy.deepcopy(index)
            changed[field] = value
            with self.assertRaises(ValueError):
                validate_index(changed, source, hashes)
        changed = copy.deepcopy(index)
        changed["topics"][0]["bank_sha256"] = "stale"
        with self.assertRaisesRegex(ValueError, "INDEX_BANK_BINDING"):
            validate_index(changed, source, hashes)

    def test_old_revision_cannot_be_overwritten(self):
        bank = copy.deepcopy(self.bank)
        bank["questions"][0]["revision_id"] = bank["questions"][0][
            "previous_revision_id"
        ]
        with self.assertRaisesRegex(ValueError, "OLD_REVISION_REUSED"):
            self.run_case(bank)

    def test_creation_escape_control_character_is_rejected(self):
        with self.assertRaisesRegex(ValueError, "CONTROL_CHARACTER"):
            validate_solution(
                self.bank["questions"][0]["payload"]["explanation"] + "\x0c"
            )


if __name__ == "__main__":
    unittest.main()
