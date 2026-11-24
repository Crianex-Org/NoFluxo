"""Regression tests for the offline Cálculo 1 mathematical/authoring checks."""

import json
import shutil
import tempfile
import unittest
from pathlib import Path

from verify_calculo1_pilot import question_fingerprint, verify

ROOT = Path(__file__).resolve().parents[2]
PILOT = ROOT / "supabase/study-content/calculo1-unidade1-20261017"


class CalculoPilotTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name)
        shutil.copytree(PILOT, self.root, dirs_exist_ok=True)

    def tearDown(self):
        self.temp.cleanup()

    def mutate(self, change, refresh_fingerprint=False):
        path = self.root / "topic-01.questions.json"
        bank = json.loads(path.read_text())
        change(bank["questions"])
        path.write_text(json.dumps(bank, ensure_ascii=False))
        if refresh_fingerprint:
            (self.root / "statement-fingerprints.json").write_text(
                json.dumps(
                    {q["key"]: question_fingerprint(q) for q in bank["questions"]}
                )
            )

    def test_all_30_keys_and_six_theories(self):
        result = verify(self.root)
        self.assertEqual(len(result["checks"]), 30)
        self.assertEqual(result["theory_topics"], 6)
        self.assertEqual(result["mc_keys"], dict.fromkeys("ABCDE", 6))
        self.assertEqual(result["formats"], {"ABCDE": 30})

    def test_rejects_a_31st_question(self):
        self.mutate(lambda q: q.append(q[0]))
        with self.assertRaisesRegex(ValueError, "exactly 30"):
            verify(self.root)

    def test_detects_wrong_mc_key(self):
        def change(qs):
            p = qs[4]["payload"]
            p["correct_option_id"] = next(
                k for k in "ABCDE" if k != p["correct_option_id"]
            )
            p["distractor_explanations"] = {
                k: "Negative test." for k in "ABCDE" if k != p["correct_option_id"]
            }

        self.mutate(change)
        with self.assertRaisesRegex(ValueError, "funcoes-05: computed"):
            verify(self.root)

    def test_rejects_unplanned_ce_adapter(self):
        self.mutate(
            lambda q: q[3]["payload"].update(format="CE", correct_boolean=True),
            refresh_fingerprint=True,
        )
        with self.assertRaisesRegex(ValueError, "reference-calibrated ABCDE"):
            verify(self.root)

    def test_detects_stale_mathematical_inputs(self):
        self.mutate(lambda q: q[4]["payload"].update(stem="Enunciado mudou."))
        with self.assertRaisesRegex(ValueError, "must be rechecked"):
            verify(self.root)

    def test_detects_wrong_boundary_even_with_refreshed_fingerprint(self):
        def change(qs):
            p = qs[10]["payload"]
            for option in p["options"]:
                if option["id"] == p["correct_option_id"]:
                    option["text"] = r"$(-\infty,1]\cup[3,\infty)$"

        self.mutate(change, refresh_fingerprint=True)
        with self.assertRaisesRegex(ValueError, "funcoes-11: expected exactly one"):
            verify(self.root)

    def test_rejects_missing_distractor_explanation(self):
        self.mutate(lambda q: q[0]["payload"]["distractor_explanations"].pop("B"))
        with self.assertRaisesRegex(ValueError, "Missing distractor"):
            verify(self.root)

    def test_rejects_unknown_objective(self):
        self.mutate(lambda q: q[0].update(objective_keys=["limites"]))
        with self.assertRaisesRegex(ValueError, "Unknown objective"):
            verify(self.root)

    def test_rejects_unknown_math_even_in_a_distractor(self):
        def change(qs):
            p = qs[0]["payload"]
            next(o for o in p["options"] if o["id"] != p["correct_option_id"])[
                "text"
            ] = "$undefined$"

        self.mutate(change, refresh_fingerprint=True)
        with self.assertRaisesRegex(ValueError, "Unrecognized mathematical scalar"):
            verify(self.root)

    def test_rejects_equivalent_options_with_different_tex(self):
        def change(qs):
            p = qs[9]["payload"]
            next(o for o in p["options"] if o["id"] != p["correct_option_id"])[
                "text"
            ] = r"$(-\infty,4]\cup\varnothing$"

        self.mutate(change, refresh_fingerprint=True)
        with self.assertRaisesRegex(ValueError, "Mathematically equivalent"):
            verify(self.root)

    def test_rejects_stale_reference_calibration(self):
        self.mutate(
            lambda q: q[0]["university_authoring"].update(
                reference_style_evidence_sha256="stale"
            )
        )
        with self.assertRaisesRegex(ValueError, "Stale reference"):
            verify(self.root)

    def test_final_independent_review_receipts_match_artifacts(self):
        from verify_calculo1_unit import verify as verify_unit

        result = verify_unit(self.root, ROOT)
        self.assertEqual(result["independently_reviewed_answers"], 180)

    def test_rejects_control_characters_in_explanations(self):
        self.mutate(lambda q: q[0]["payload"].update(explanation="Texto\x01inválido"))
        with self.assertRaisesRegex(ValueError, "Control character"):
            verify(self.root)

    def test_written_sheet_contains_same_30_exercises(self):
        sheet = (self.root / "worksheets/01-exercicios.md").read_text()
        solutions = (self.root / "worksheets/01-resolucoes.md").read_text()
        self.assertEqual(sheet.count("## Questão "), 30)
        self.assertEqual(solutions.count("## Questão "), 30)
        self.assertNotIn("são:", sheet)
        self.assertIn("Determine o valor de $a$ e a imagem da função.", sheet)


if __name__ == "__main__":
    unittest.main()
