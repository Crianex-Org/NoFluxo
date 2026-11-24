import copy
import unittest
from prepare_transcription_publication import project, figures


class PublicationProjectionTest(unittest.TestCase):
    def draft(self):
        return {
            "id": "draft",
            "payload": {
                "transcript": {
                    "kind": "multiple_choice",
                    "stem_markdown": "$x$?",
                    "options": [{"label": x, "body_markdown": x} for x in "ABCDE"],
                    "assets": [],
                },
                "passages": [],
            },
            "generation_metadata": {
                "workflow": {
                    "status": "ready_for_editorial_review",
                    "holds": [],
                    "official_key": {"status": "reconciled", "answer": "A"},
                    "solution_status": "reviewed",
                },
                "enrichment": {
                    "validation_holds": [],
                    "explanation": "### Passo\n\n$x=1$.",
                    "distractor_explanations": {x: "Incorreta: " + x for x in "BCDE"},
                    "classification": {
                        "status": "mapped",
                        "provisional": False,
                        "suggestions": [{"ref": {"revision_id": "topic"}}],
                    },
                },
                "source_pdf_bytes_verified": True,
                "source_asset_bytes_verified": True,
                "occurrence": {
                    "identity": {
                        "institution": "PF",
                        "edition": "2025",
                        "area": "Física",
                    },
                    "printed_number": 42,
                },
            },
        }

    def test_lossless_projection_and_provenance(self):
        d = self.draft()
        before = copy.deepcopy(d)
        p, refs, evidence = project(d)
        self.assertEqual(p["correct_option_id"], "A")
        self.assertEqual(
            p["explanation"], d["generation_metadata"]["enrichment"]["explanation"]
        )
        self.assertIn("PF · 2025 · Física · Questão 42", p["stem"])
        self.assertIn("$x$?", p["stem"])
        self.assertEqual(d, before)
        self.assertEqual(evidence["fresh_provider_calls"], 0)
        self.assertEqual(refs, [{"revision_id": "topic"}])

    def test_preserves_shared_context_before_question(self):
        d = self.draft()
        d["payload"]["passages"] = [{"body_markdown": "Texto comum", "assets": []}]
        self.assertTrue(project(d)[0]["stem"].startswith("Texto comum\n\n$x$?"))

    def test_holds_missing_proof_and_provisional_mapping_refused(self):
        for mutation in [
            lambda d: d["generation_metadata"]["workflow"].update(holds=["uncertain"]),
            lambda d: d["generation_metadata"]["enrichment"].update(
                validation_holds=["unverified"]
            ),
            lambda d: d["generation_metadata"].update(source_pdf_bytes_verified=False),
            lambda d: d["generation_metadata"]["enrichment"]["classification"].update(
                provisional=True
            ),
            lambda d: d["generation_metadata"]["workflow"]["official_key"].update(
                status="annulled"
            ),
            lambda d: d["generation_metadata"]["enrichment"][
                "distractor_explanations"
            ].pop("B"),
        ]:
            d = self.draft()
            mutation(d)
            with self.assertRaises(ValueError):
                project(d)

    def test_ce_preserves_false_key(self):
        d = self.draft()
        d["payload"]["transcript"]["kind"] = "true_false"
        d["generation_metadata"]["workflow"]["official_key"]["answer"] = "E"
        p = project(d)[0]
        self.assertIs(p["correct_boolean"], False)
        self.assertNotIn("correct_option_id", p)

    def test_empty_figures(self):
        self.assertEqual(figures([]), [])


if __name__ == "__main__":
    unittest.main()
