import copy
import unittest
from pathlib import Path
import json
import tempfile
import sqlite3
import time
from concurrent.futures import ThreadPoolExecutor
from unittest.mock import patch

import theory_lessons as t


class TheoryTests(unittest.TestCase):
    def setUp(self):
        self.packet = {
            "topic_revision_id": "topic-a",
            "title": "Cinemática",
            "domain": "Física",
            "requirements": [{"id": "r1"}],
            "sources": [
                {
                    "id": "mit",
                    "title": "MIT",
                    "url": "https://ocw.mit.edu/",
                    "locator": "Chapter 4",
                }
            ],
        }
        self.lesson = {
            "topic_revision_id": "topic-a",
            "title": "Cinemática",
            "summary": "Aula de cinemática.",
            "objectives": ["Um", "Dois", "Três"],
            "prerequisites": ["Álgebra"],
            "concepts_markdown": "conceito " * 570,
            "formulas_markdown": r"\(v=\Delta x/\Delta t\)",
            "worked_examples": [
                {
                    "problem": "Determine v.",
                    "steps": ["x=10 m", "t=2 s", "v=10/2"],
                    "answer": "5 m/s",
                }
                for _ in range(2)
            ],
            "common_mistakes": [
                {"mistake": "Confundir grandezas", "correction": "Compare as unidades."}
                for _ in range(3)
            ],
            "recap": ["Posição", "Velocidade", "Aceleração"],
            "source_ids": ["mit"],
            "normative_note": "",
            "scope_coverage": [
                {"requirement_id": "r1", "explanation": "Seção conceitual."}
            ],
        }
        self.audit = {
            "topic_revision_id": "topic-a",
            "decision": "pass",
            "reason": "Revisão científica concluída.",
            "checks": [
                {"criterion": c, "passed": True, "evidence": "Conferido."}
                for c in t.CRITERIA
            ],
            "issues": [],
            "independent_example_answers": ["5 m/s", "5 m/s"],
            "covered_requirement_ids": ["r1"],
        }

    def test_unknown_source_and_missing_scope_are_rejected(self):
        t.validate_lesson(self.lesson, self.packet)
        bad = copy.deepcopy(self.lesson)
        bad["source_ids"] = ["invented"]
        with self.assertRaisesRegex(ValueError, "SOURCE_ID"):
            t.validate_lesson(bad, self.packet)
        bad = copy.deepcopy(self.lesson)
        bad["scope_coverage"] = []
        with self.assertRaisesRegex(ValueError, "SCOPE_COVERAGE"):
            t.validate_lesson(bad, self.packet)

    def test_review_cannot_pass_with_failed_check_or_open_issue(self):
        t.validate_audit(self.audit, self.packet)
        for mutation in ["check", "issue", "coverage"]:
            bad = copy.deepcopy(self.audit)
            if mutation == "check":
                bad["checks"][0]["passed"] = False
            elif mutation == "issue":
                bad["issues"] = [
                    {"field": "example", "problem": "Erro", "correction": "Corrigir"}
                ]
            else:
                bad["covered_requirement_ids"] = []
            with self.assertRaisesRegex(ValueError, "INCONSISTENT_REVIEW"):
                t.validate_audit(bad, self.packet)

    def test_topic_reassignment_and_missing_independent_answers_fail(self):
        bad = copy.deepcopy(self.lesson)
        bad["topic_revision_id"] = "other-topic"
        with self.assertRaisesRegex(ValueError, "IDENTITY"):
            t.validate_lesson(bad, self.packet)
        bad = copy.deepcopy(self.audit)
        bad["independent_example_answers"] = []
        with self.assertRaisesRegex(ValueError, "RECALCULATED"):
            t.validate_audit(bad, self.packet)

    def test_renderer_uses_verified_links_and_preserves_math(self):
        body = t.render(self.lesson, self.packet)
        self.assertIn("[MIT](https://ocw.mit.edu/)", body)
        self.assertIn(r"\(v=\Delta x/\Delta t\)", body)
        self.assertIn("Exemplo resolvido 2", body)
        self.assertIn("elaborado e revisado com IA", body)

    def test_generated_links_markup_and_undated_law_fail(self):
        for value in ["https://invented.invalid", "<script>alert(1)</script>"]:
            bad = copy.deepcopy(self.lesson)
            bad["summary"] = value
            with self.assertRaises(ValueError):
                t.validate_lesson(bad, self.packet)
        with self.assertRaisesRegex(ValueError, "NORMATIVE_EDITION"):
            t.validate_lesson(self.lesson, {**self.packet, "domain": "Legislação"})

    def test_math_comparisons_are_not_joined_into_html_tags(self):
        self.assertFalse(t.unsafe_markup([r"\(p<R/2\)", r"\(p'>0\)"]))
        self.assertTrue(t.unsafe_markup(r"\(<script/>\)"))
        self.assertTrue(t.unsafe_markup(r"\(<img src=x>\)"))
        self.assertTrue(t.unsafe_markup(r"\(<svg/onload=alert(1)>\)"))
        self.assertTrue(t.unsafe_markup(r"\(<script/2>alert(1)</script>\)"))

    def test_parallel_native_calls_share_one_durable_budget(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            journal = t.pilot.Ledger(root / "budget.sqlite")
            # Leave enough for one worst-case reservation, not two. While that
            # call is in flight, the second must be denied before any HTTP.
            journal.reserve("prior-cost", "old", "old", 19_800_000)
            journal.db.close()
            keys = root / "fixture.env"
            keys.write_text("ANTHROPIC_API_KEY=fake-test-only\n")
            sent = []

            def send(descriptor, credential):
                sent.append(descriptor)
                time.sleep(0.15)
                return json.dumps(
                    {
                        "id": "fixture-response",
                        "model": t.transport.CLAUDE_POLICY["model"],
                        "stop_reason": "end_turn",
                        "content": [{"type": "text", "text": json.dumps(self.lesson)}],
                        "usage": {
                            "input_tokens": 100,
                            "output_tokens": 200,
                            "service_tier": "standard",
                            "inference_geo": "global",
                            "speed": "standard",
                        },
                    }
                ).encode()

            def invoke(i):
                try:
                    return t.call(
                        root,
                        keys,
                        self.packet,
                        f"test-{i}",
                        t.AUTHOR_SYSTEM,
                        t.LESSON_SCHEMA,
                        {"instruction": str(i)},
                        t.validate_lesson,
                    )
                except ValueError as exc:
                    return str(exc)

            with t.transport._locked_ledger(root / "budget.sqlite"):
                with patch.object(t.transport, "send", side_effect=send):
                    with ThreadPoolExecutor(max_workers=2) as pool:
                        result = list(pool.map(invoke, [1, 2]))
            self.assertEqual(len(sent), 1)
            self.assertTrue(any(isinstance(r, str) and "BUDGET" in r for r in result))
            with sqlite3.connect(root / "budget.sqlite") as db:
                self.assertEqual(
                    db.execute("SELECT count(*) FROM responses").fetchone()[0], 1
                )
                self.assertLessEqual(
                    db.execute(
                        "SELECT sum(coalesce(actual,reserved)) FROM attempts"
                    ).fetchone()[0],
                    20_000_000,
                )


if __name__ == "__main__":
    unittest.main()
