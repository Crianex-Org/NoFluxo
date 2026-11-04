import unittest
import prepare_past_exam_occurrence as p


class HistoricalImport(unittest.TestCase):
    def test_rehearsal_is_default_and_identity_scope_is_explicit(self):
        s = p.sql(
            "9182acd6-c517-5043-9376-86356084b2d0",
            "13966598-7536-5b93-adf4-8cb2a70450db",
            182,
        )
        self.assertTrue(s.endswith("ROLLBACK;\n"))
        self.assertIn("PAST_EXAM_HEAD_CHANGED", s)
        self.assertIn("PAST_EXAM_SOURCE_INVENTORY_CHANGED", s)
        self.assertIn("'related_concurso','partial'", s)
        self.assertNotIn("UPDATE study.content_revisions", s)

    def test_rejects_invalid_ids_counts_and_implicit_relationship(self):
        for args in [
            ("bad", "bad", 1),
            (
                "9182acd6-c517-5043-9376-86356084b2d0",
                "13966598-7536-5b93-adf4-8cb2a70450db",
                0,
            ),
            (
                "9182acd6-c517-5043-9376-86356084b2d0",
                "13966598-7536-5b93-adf4-8cb2a70450db",
                182,
                "guess",
            ),
        ]:
            with self.assertRaises(ValueError):
                p.sql(*args)
