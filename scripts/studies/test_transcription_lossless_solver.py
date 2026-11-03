import copy
import unittest
import transcription_enrichment as f


class VersionedSolverRepair(unittest.TestCase):
    def candidate(self):
        return {
            "stage": "blind_solver",
            "result": {
                "answer": "C",
                "steps": [
                    {"title": "Concluir", "body_markdown": "Resposta C", "concepts": []}
                ],
                "distractor_explanations": {k: "Texto " + k for k in "ABCDE"},
                "uncertainties": ["Uma dúvida real"],
            },
        }

    def test_only_opt_in_v2_moves_correct_option_without_deleting_text(self):
        raw = self.candidate()
        before = copy.deepcopy(raw)
        self.assertEqual(f.normalize_model_envelope(raw), raw)
        out = f.normalize_model_envelope(raw, f.NORMALIZATION_POLICY_V2)
        self.assertEqual(raw, before)
        self.assertEqual(out["result"]["answer"], "C")
        self.assertEqual(
            out["result"]["distractor_explanations"], {k: "Texto " + k for k in "ABDE"}
        )
        self.assertEqual(
            out["result"]["steps"][-1]["concepts"][0]["body_markdown"], "Texto C"
        )
        self.assertEqual(out["result"]["uncertainties"], ["Uma dúvida real"])
        self.assertEqual(
            f.normalize_model_envelope(out, f.NORMALIZATION_POLICY_V2), out
        )

    def test_no_repair_of_unknown_label_or_missing_extra_alternatives(self):
        for answer in ["undetermined", "Z"]:
            raw = self.candidate()
            raw["result"]["answer"] = answer
            self.assertEqual(
                f.normalize_model_envelope(raw, f.NORMALIZATION_POLICY_V2), raw
            )
        raw = self.candidate()
        raw["result"]["distractor_explanations"]["X"] = "Extra"
        self.assertEqual(
            f.normalize_model_envelope(raw, f.NORMALIZATION_POLICY_V2), raw
        )
        raw = self.candidate()
        raw["result"]["steps"][-1]["concepts"] = [
            {"title": "T", "body_markdown": "B"}
        ] * 10
        self.assertEqual(
            f.normalize_model_envelope(raw, f.NORMALIZATION_POLICY_V2), raw
        )

    def test_empty_correct_option_placeholder_does_not_create_empty_concept(self):
        raw = self.candidate()
        raw["result"]["distractor_explanations"]["C"] = ""
        out = f.normalize_model_envelope(raw, f.NORMALIZATION_POLICY_V2)
        self.assertEqual(set(out["result"]["distractor_explanations"]), set("ABDE"))
        self.assertEqual(out["result"]["steps"][-1]["concepts"], [])

    def test_unknown_policy_fails_closed(self):
        with self.assertRaisesRegex(ValueError, "UNKNOWN_NORMALIZATION_POLICY"):
            f.normalize_model_envelope(self.candidate(), "invented")


if __name__ == "__main__":
    unittest.main()
