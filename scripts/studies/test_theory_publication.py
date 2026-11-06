import unittest
import prepare_theory_publication as t


class PublicationTests(unittest.TestCase):
    def sample(self):
        return {"partial_rehearsal_only": False, "lessons": [{} for _ in range(60)]}

    def test_partial_cannot_generate_commit(self):
        for value in [
            dict(self.sample(), partial_rehearsal_only=True),
            dict(self.sample(), lessons=[{}]),
        ]:
            with self.assertRaisesRegex(
                ValueError, "PARTIAL_THEORY_PUBLICATION_FORBIDDEN"
            ):
                t.sql(value, True)

    def test_sql_preserves_guards_and_uses_bound_review(self):
        sql = t.sql(self.sample(), True)
        for guard in [
            "THEORY_EXACT_TARGET_REQUIRED",
            "THEORY_CATALOG_CHANGED",
            "THEORY_SUBJECT_HEAD_CHANGED",
            "THEORY_CURRICULUM_CHANGED",
            "THEORY_QUESTION_INVENTORY_CHANGED",
            "THEORY_QUESTIONS_CHANGED",
            "study.record_theory_validation",
            "study.initialize_adoption_release",
        ]:
            self.assertIn(guard, sql)
        self.assertNotIn("study.record_local_validation", sql)
        self.assertNotIn("study.environment='local'", sql)
        self.assertTrue(sql.endswith("COMMIT;\n"))

    def test_string_data_is_sql_quoted_not_interpreted(self):
        value = self.sample()
        value["title"] = "x'); DELETE FROM study.content_items; --"
        sql = t.sql(value)
        self.assertIn("x''); DELETE", sql)
        self.assertTrue(sql.endswith("ROLLBACK;\n"))
        self.assertEqual(t.uid("same"), t.uid("same"))
        self.assertNotEqual(t.uid("same"), t.uid("different"))

    def test_presentation_keeps_science_and_legal_dates(self):
        for domain in ["Física", "Legislação"]:
            lesson = {
                "lesson": {"normative_note": "Nota de edição."},
                "payload": {
                    "summary": "Resumo científico.",
                    "body_markdown": "Conceito. Exemplo calculado. \\(p<R/2\\).\n\n## Recorte e data de referência\n\nNota de edição.\n\n## Fontes e leitura complementar\n\nFonte.\n\nMaterial didático original em português, elaborado e revisado com IA. Os exemplos são didáticos; as referências não tornam esta aula material oficial da PCDF.\n",
                },
            }
            result = t.learner_payload(lesson, {"domain": domain})
            self.assertIn("Conceito. Exemplo calculado.", result["body_markdown"])
            self.assertEqual(
                "Nota de edição." in result["body_markdown"], domain == "Legislação"
            )
            self.assertIn("elaborado e revisado com IA", result["body_markdown"])
            self.assertIn(r"p \lt R/2", result["body_markdown"])
            self.assertNotIn("<R/2", result["body_markdown"])


if __name__ == "__main__":
    unittest.main()
