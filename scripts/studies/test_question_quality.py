"""Synthetic tests for offline bank triage. No database or provider calls."""

import contextlib
import importlib.util
import io
import json
import tempfile
import unittest
from pathlib import Path
from unittest import mock

SCRIPT = Path(__file__).with_name("audit_cgu_question_quality.py")
spec = importlib.util.spec_from_file_location("cgu_quality_audit", SCRIPT)
audit = importlib.util.module_from_spec(spec)
spec.loader.exec_module(audit)


def question(
    number, stem="Exemplo curto.", answer=True, topic="topic", node="leaf", format="CE"
):
    payload = {
        "format": format,
        "stem": stem,
        "difficulty": 3,
        "explanation": "Explicação.",
        "difficulty_rationale": "Aplicação.",
    }
    if format == "CE":
        payload["correct_boolean"] = answer
    else:
        payload.update(
            {
                "correct_option_id": answer,
                "options": [{"id": x, "text": "Alternativa " + x} for x in "ABCD"],
                "distractor_explanations": {
                    x: "Explicação." for x in "ABCD" if x != answer
                },
            }
        )
    return {
        "item_id": "item-" + str(number),
        "revision_id": "revision-" + str(number),
        "family_id": "family-" + str(number),
        "payload": payload,
        "generation_metadata": {},
        "placements": [{"node_id": node, "purpose": "guided"}],
        "alignments": [{"role": "primary", "topic_revision_id": topic}],
        "sources": [{"source_revision_id": "source"}],
    }


def context(questions):
    return {
        "date": "2026-10-14",
        "subject_id": "subject",
        "release_id": "release",
        "bank": questions,
        "nodes": [
            {"id": "group", "parent_id": None, "title": "Conhecimentos básicos"},
            {"id": "branch", "parent_id": "group", "title": "Parte"},
            {"id": "leaf", "parent_id": "branch", "title": "Tema"},
        ],
        "topics": [{"id": "topic", "title": "Tema"}, {"id": "other", "title": "Outro"}],
        "blueprint": {"groups": [{"id": "basic", "node_ids": ["group"]}]},
    }


class QualityAuditTests(unittest.TestCase):
    def test_arbitrary_ancestor_classification_and_format_aggregates(self):
        data = context([question(1), question(2, format="ABCD", answer="B")])
        result = audit.audit_context(data)
        self.assertEqual(result["by_block"]["basic"]["total"], 2)
        self.assertEqual(result["by_format"]["CE"]["total"], 1)
        self.assertEqual(result["by_format"]["ABCD"]["correct_answers"]["ABCD"]["B"], 1)
        self.assertEqual(result["overall"]["total"], 2)

    def test_named_block_fallback_and_cycle_termination(self):
        q = question(1)
        data = context([q])
        data["blueprint"]["groups"] = []
        result = audit.audit_context(data)
        self.assertEqual(result["questions"][0]["block"], "basic")
        data["nodes"][0].update({"title": "Agrupamento", "parent_id": "leaf"})
        result = audit.audit_context(data)
        self.assertEqual(result["questions"][0]["block"], "unmapped")

    def test_overlapping_flags_count_each_item_once(self):
        result = audit.audit_context(context([question(1)]))
        flags = result["overall"]["flags"]
        self.assertGreater(sum(flags.values()), 1)
        self.assertEqual(result["overall"]["style_flagged_unique"], 1)
        self.assertEqual(
            result["overall"]["flagged_unique_including_provenance_gap"], 1
        )
        self.assertEqual(result["by_topic"][0]["style_flagged_unique"], 1)
        self.assertEqual(len(result["review_queue"]), 1)

    def test_provenance_only_does_not_inflate_style_unique(self):
        q = question(
            1,
            stem="Uma proposição sintética suficientemente longa contém aqui exatamente os termos necessários para avaliação somente estrutural.",
            answer=True,
        )
        q["payload"].update(
            {
                "difficulty": 2,
                "explanation": "Esta explicação sintética contém detalhes suficientes para ultrapassar o mínimo arbitrário de palavras estabelecido pela heurística offline.",
                "difficulty_rationale": "A aplicação sintética demanda reconhecer uma regra simples previamente estudada em contexto definido.",
            }
        )
        # Avoid absolute-language cue; this is a structural synthetic test.
        q["payload"]["stem"] = q["payload"]["stem"].replace("somente", "meramente")
        result = audit.audit_context(context([q]))
        self.assertEqual(result["questions"][0]["flags"], [audit.PROVENANCE_FLAG])
        self.assertEqual(result["overall"]["style_flagged_unique"], 0)
        self.assertEqual(
            result["overall"]["flagged_unique_including_provenance_gap"], 1
        )

    def test_absolute_correct_fact_is_cue_not_semantic_failure(self):
        qs = [
            question(1, "Todo triângulo plano euclidiano tem três lados.", True),
            question(
                2,
                "Todo protocolo de rede dispensa autenticação em qualquer situação.",
                False,
            ),
            question(3, "Triângulos planos euclidianos possuem três lados.", True),
            question(
                4, "A cooperação pode eliminar a necessidade de controles.", False
            ),
        ]
        result = audit.audit_context(context(qs))
        association = result["ce_absolute_language_association"]
        self.assertEqual(
            association["evidence"], "stored_answer_key_association_not_semantic_truth"
        )
        absolute, ordinary = association["groups"]
        self.assertEqual(
            (absolute["true_count"], absolute["false_count"], absolute["false_rate"]),
            (1, 1, 0.5),
        )
        self.assertEqual((ordinary["true_count"], ordinary["false_count"]), (1, 1))
        self.assertFalse(
            result["questions"][0]["details"]["ABSOLUTE_STEM"]["incorrect_ce"]
        )
        self.assertTrue(
            result["questions"][1]["details"]["ABSOLUTE_STEM"]["incorrect_ce"]
        )
        self.assertNotIn("semantic_decision", result["questions"][0])

    def test_exact_duplicates_normalize_accent_case_and_punctuation(self):
        result = audit.audit_context(
            context([question(1, "Ação, TESTE!"), question(2, "acao teste.")])
        )
        self.assertEqual(len(result["duplicates"]["exact_normalized_stem_groups"]), 1)
        self.assertEqual(
            len(result["duplicates"]["exact_normalized_full_question_groups"]), 1
        )
        self.assertEqual(
            result["duplicates"]["exact_normalized_stem_groups"][0][
                "distinct_families"
            ],
            2,
        )
        self.assertEqual(result["duplicates"]["near_identical_within_topic_pairs"], [])

    def test_near_similarity_exact_threshold_min_tokens_and_ratio(self):
        eight = "alpha bravo charlie delta echo foxtrot golf hotel"
        ten = eight + " india juliet"
        self.assertAlmostEqual(audit.near_stem_similarity(eight, ten), 0.8)
        self.assertIsNone(audit.near_stem_similarity(eight, ten + " kilo"))
        self.assertIsNone(
            audit.near_stem_similarity(
                "alpha bravo charlie delta echo foxtrot golf", eight
            )
        )
        self.assertIsNone(audit.near_stem_similarity(eight, eight.upper() + "."))

    def test_near_search_scope_is_same_primary_topic(self):
        stem = "alpha bravo charlie delta echo foxtrot golf hotel"
        qs = [
            question(1, stem),
            question(2, stem + " india juliet"),
            question(3, stem + " india juliet", topic="other"),
        ]
        result = audit.audit_context(context(qs))
        pairs = result["duplicates"]["near_identical_within_topic_pairs"]
        self.assertEqual(len(pairs), 1)
        self.assertEqual(
            {x["item_id"] for x in pairs[0]["items"]}, {"item-1", "item-2"}
        )
        self.assertEqual(result["duplicates"]["searched_near_same_topic_pairs"], 1)

    def test_expected_count_is_optional_and_explicit(self):
        data = context([question(1)])
        self.assertEqual(audit.audit_context(data)["overall"]["total"], 1)
        with self.assertRaisesRegex(ValueError, "Expected 2 questions, received 1"):
            audit.audit_context(data, expected_count=2)

    def test_empty_association_has_no_division_or_false_rate_claim(self):
        result = audit.audit_context(context([]))
        self.assertEqual(result["overall"]["total"], 0)
        self.assertTrue(
            all(
                x["false_rate"] is None
                for x in result["ce_absolute_language_association"]["groups"]
            )
        )

    def test_cli_deterministic_output_and_no_input_mutation(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            source = root / "context.json"
            output = root / "audit.json"
            source.write_text(json.dumps(context([question(1)])))
            original = source.read_bytes()
            args = [
                "--context",
                str(source),
                "--output",
                str(output),
                "--expected-count",
                "1",
            ]
            with contextlib.redirect_stdout(io.StringIO()):
                audit.main(args)
                first = output.read_bytes()
                audit.main(args)
            self.assertEqual(first, output.read_bytes())
            self.assertEqual(original, source.read_bytes())
            with contextlib.redirect_stderr(io.StringIO()), self.assertRaises(
                SystemExit
            ):
                audit.main(["--context", str(source), "--output", str(source)])

    def test_import_defines_functions_without_export_io(self):
        fresh = importlib.util.module_from_spec(spec)
        with mock.patch.object(
            Path, "read_bytes", side_effect=AssertionError("No export reads on import")
        ), mock.patch.object(
            Path, "write_text", side_effect=AssertionError("No writes on import")
        ):
            spec.loader.exec_module(fresh)
        self.assertTrue(callable(fresh.audit_context))


if __name__ == "__main__":
    unittest.main()
