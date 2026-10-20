"""Regression cases for full-unit review and student-feedback integrity."""

import json
import shutil
import tempfile
import unittest
from pathlib import Path
from verify_calculo1_unit import verify

ROOT = Path(__file__).resolve().parents[2]
PACKET = ROOT / "supabase/study-content/calculo1-unidade1-20261017"


class UnitTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name)
        shutil.copytree(PACKET, self.root, dirs_exist_ok=True)

    def tearDown(self):
        self.temp.cleanup()

    def test_full_reviewed_unit(self):
        result = verify(self.root, ROOT)
        self.assertEqual(result["questions"], 180)
        self.assertEqual(result["worked_explanations"], 180)
        self.assertEqual(result["distractor_explanations"], 720)

    def test_rejects_failed_question_review(self):
        path = self.root / "reviews/unit1/topic06-final-review.json"
        data = json.loads(path.read_text())
        data["questions"][0].update(
            explanation_ok=False, distractors_ok=False, issues=["invalid branch"]
        )
        path.write_text(json.dumps(data))
        with self.assertRaisesRegex(ValueError, "Unresolved per-question"):
            verify(self.root, ROOT)

    def test_rejects_empty_review_hashes(self):
        path = self.root / "reviews/unit1/topic06-final-review.json"
        data = json.loads(path.read_text())
        data["sha256"] = {}
        path.write_text(json.dumps(data))
        with self.assertRaisesRegex(ValueError, "Incomplete review hashes"):
            verify(self.root, ROOT)

    def test_rejects_stale_review(self):
        path = self.root / "reviews/unit1/topic04-final-review.json"
        data = json.loads(path.read_text())
        key = next(iter(data["sha256"]))
        data["sha256"][key] = "stale"
        path.write_text(json.dumps(data))
        with self.assertRaisesRegex(ValueError, "Stale independent review"):
            verify(self.root, ROOT)

    def test_rejects_unresolved_review(self):
        path = self.root / "reviews/unit1/topic06-final-review.json"
        data = json.loads(path.read_text())
        data["unresolved"] = ["domain not checked"]
        path.write_text(json.dumps(data))
        with self.assertRaisesRegex(ValueError, "Unresolved independent"):
            verify(self.root, ROOT)

    def test_rejects_missing_student_feedback_in_manifest(self):
        path = self.root / "manifest.draft.json"
        data = json.loads(path.read_text())
        next(c for c in data["contents"] if c["kind"] == "question")["payload"][
            "explanation"
        ] = ""
        path.write_text(json.dumps(data))
        with self.assertRaisesRegex(ValueError, "Manifest content differs"):
            verify(self.root, ROOT)

    def test_rejects_blind_answer_disagreement(self):
        path = self.root / "reviews/unit1/topic03-blind-review.json"
        data = json.loads(path.read_text())
        data["questions"][0]["derived_answer"] = "X"
        path.write_text(json.dumps(data))
        with self.assertRaisesRegex(ValueError, "Independent answer mismatch"):
            verify(self.root, ROOT)


if __name__ == "__main__":
    unittest.main()
