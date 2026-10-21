import copy
import unittest
from verify_calculo_steps_pilot import load, validate


class PilotGuards(unittest.TestCase):
    def setUp(self):
        self.args = copy.deepcopy(load())

    def test_actual_reviewed_pilot_passes(self):
        self.assertEqual(
            validate(*self.args)["wrong_option_explanations_unchanged"], 120
        )

    def rejects(self, reason):
        with self.assertRaisesRegex(ValueError, reason):
            validate(*self.args)

    def test_wrong_option_changes_fail(self):
        q = self.args[0]["items"][0]["original_payload"]
        k = next(iter(q["distractor_explanations"]))
        q["distractor_explanations"][k] = "Altered wrong explanation"
        self.rejects("SOURCE_PAYLOAD_CHANGED")

    def test_stem_changes_fail(self):
        self.args[0]["items"][0]["original_payload"]["stem"] += " extra"
        self.rejects("SOURCE_PAYLOAD_CHANGED")

    def test_solution_changes_after_review_fail(self):
        self.args[0]["items"][0]["proposed_explanation"] += " extra"
        self.rejects("SOLUTION_HASH_MISMATCH")

    def test_missing_review_item_fails(self):
        self.args[2]["items"].pop()
        self.rejects("REVIEW_COVERAGE_MISMATCH")

    def test_stale_review_hash_fails(self):
        self.args[2]["candidate_sha256"] = "0" * 64
        self.rejects("REVIEW_HASH_MISMATCH")

    def test_failed_render_fails(self):
        self.args[4]["math_errors"] = 1
        self.rejects("RENDER_ERRORS")

    def test_missing_dark_large_text_case_fails(self):
        self.args[4]["cases"].pop()
        self.rejects("RENDER_CASE_COUNT_MISMATCH")

    def test_old_first_round_review_is_not_final(self):
        self.args[2]["phase"] = "independent-candidate-quality-review"
        self.rejects("FINAL_REVIEW_REQUIRED")


if __name__ == "__main__":
    unittest.main()
