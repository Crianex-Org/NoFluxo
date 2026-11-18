import copy
import unittest
from transcription_source_normalization import (
    fold_exclusive_empty_stems as fold,
    validate_graphical_options,
    source_review_can_accept,
)


class LosslessStemRepair(unittest.TestCase):
    def fixture(self):
        return {
            "questions": [
                {
                    "printed_number": 53,
                    "stem_markdown": "",
                    "passage_ids": ["p53"],
                    "visual_regions": [],
                    "uncertainties": ["q-note"],
                    "options": [
                        {"label": "A", "body_markdown": "Texto errado original"}
                    ],
                }
            ],
            "passages": [
                {
                    "id": "p53",
                    "body_markdown": r"Com base no ciclo $Q<W$, o gás",
                    "visual_regions": [
                        {
                            "page": 4,
                            "bbox": [0, 0, 1, 1],
                            "description": "Figura original",
                        }
                    ],
                    "uncertainties": ["p-note"],
                }
            ],
            "warnings": [],
        }

    def test_exact_text_figures_notes_and_alternatives_preserved_without_input_mutation(
        self,
    ):
        value = self.fixture()
        before = copy.deepcopy(value)
        fixed = fold(value)
        self.assertEqual(value, before)
        self.assertEqual(
            fixed["questions"][0]["stem_markdown"],
            before["passages"][0]["body_markdown"],
        )
        self.assertEqual(
            fixed["questions"][0]["visual_regions"],
            before["passages"][0]["visual_regions"],
        )
        self.assertEqual(fixed["questions"][0]["uncertainties"], ["p-note", "q-note"])
        self.assertEqual(
            fixed["questions"][0]["options"], before["questions"][0]["options"]
        )
        self.assertEqual(fixed["passages"], [])
        self.assertEqual(fold(fixed), fixed)

    def test_shared_passage_cannot_be_folded(self):
        value = self.fixture()
        other = copy.deepcopy(value["questions"][0])
        other["stem_markdown"] = "Outro comando"
        value["questions"].append(other)
        with self.assertRaisesRegex(ValueError, "EXCLUSIVE_PASSAGE"):
            fold(value)

    def test_nonempty_stem_and_shared_context_are_unchanged(self):
        value = self.fixture()
        value["questions"][0]["stem_markdown"] = "Julgue a afirmação"
        self.assertEqual(fold(value), value)

    def test_no_text_invented_for_empty_or_unreferenced_context(self):
        for refs in [[], ["missing"], ["p53", "other"]]:
            value = self.fixture()
            value["questions"][0]["passage_ids"] = refs
            with self.assertRaisesRegex(ValueError, "EXCLUSIVE_PASSAGE"):
                fold(value)
        value = self.fixture()
        value["passages"][0]["body_markdown"] = ""
        with self.assertRaisesRegex(ValueError, "EMPTY_EXCLUSIVE_PASSAGE"):
            fold(value)


class GraphicalOptionContract(unittest.TestCase):
    def fixture(self):
        return {
            "questions": [
                {
                    "options": [{"label": k, "body_markdown": ""} for k in "ABCDE"],
                    "visual_regions": [
                        {
                            "page": 6,
                            "bbox": [0, i / 10, 1, (i + 1) / 10],
                            "description": "Alternativa " + k + ": gráfico original",
                        }
                        for i, k in enumerate("ABCDE")
                    ],
                }
            ]
        }

    def test_empty_graph_options_remain_empty_and_input_is_not_mutated(self):
        raw = self.fixture()
        before = copy.deepcopy(raw)
        checked = []

        def validator(packet, value):
            self.assertTrue(
                all(o["body_markdown"] for o in value["questions"][0]["options"])
            )
            checked.append(value)

        output = validate_graphical_options({}, raw, validator)
        self.assertEqual(output, before)
        self.assertEqual(raw, before)
        self.assertEqual(len(checked), 1)

    def test_missing_ambiguous_or_reused_region_cannot_replace_text(self):
        raw = self.fixture()
        raw["questions"][0]["visual_regions"].pop()
        with self.assertRaisesRegex(ValueError, "LABELLED_FIGURE"):
            validate_graphical_options({}, raw, lambda p, v: None)
        raw = self.fixture()
        raw["questions"][0]["visual_regions"].append(
            copy.deepcopy(raw["questions"][0]["visual_regions"][0])
        )
        with self.assertRaisesRegex(ValueError, "LABELLED_FIGURE"):
            validate_graphical_options({}, raw, lambda p, v: None)
        raw = self.fixture()
        raw["questions"][0]["visual_regions"][1]["bbox"] = raw["questions"][0][
            "visual_regions"
        ][0]["bbox"]
        with self.assertRaisesRegex(ValueError, "DISTINCT_FIGURES"):
            validate_graphical_options({}, raw, lambda p, v: None)


class SharedSourceContextAcceptance(unittest.TestCase):
    def test_explicit_missing_cross_page_reference_is_not_approved_by_text_only_pass(
        self,
    ):
        review = {
            "fidelity": "pass",
            "findings": [
                {
                    "field": "passage_ids / vínculo com texto-base",
                    "reason": "O texto 5A3BBB não está no pacote; vínculo deve ser tratado fora deste pacote.",
                    "severity": "warning",
                }
            ],
        }
        before = copy.deepcopy(review)
        self.assertFalse(source_review_can_accept(review))
        self.assertEqual(review, before)

    def test_complete_context_and_nonblocking_metadata_notes_remain_acceptable(self):
        self.assertTrue(source_review_can_accept({"fidelity": "pass", "findings": []}))
        self.assertTrue(
            source_review_can_accept(
                {
                    "fidelity": "pass",
                    "findings": [
                        {
                            "field": "warnings",
                            "reason": "Aviso obsoleto após reorganização sem alteração do conteúdo.",
                            "severity": "warning",
                        }
                    ],
                }
            )
        )
        self.assertFalse(source_review_can_accept({"fidelity": "fail", "findings": []}))
        self.assertFalse(
            source_review_can_accept({"fidelity": "uncertain", "findings": []})
        )


if __name__ == "__main__":
    unittest.main()
