import copy
from html.parser import HTMLParser
import unittest

from export_transcription_enrichment import enrichment_details, markdown


class ArchivalRenderTests(unittest.TestCase):
    def test_gas_constant_and_currency_keep_distinct_delimiters(self):
        self.assertEqual(markdown("$R$ e R$ 5"), "$R$ e R\\$ 5")
        self.assertEqual(markdown("$C_{P,m}=5R$"), "$C_{P,m}=5R$")
        self.assertEqual(markdown("$$E=R$$ e US$ 2"), "$$E=R$$ e US\\$ 2")

    def test_original_emphasis_is_balanced_without_allowing_html(self):
        self.assertEqual(markdown("<u>trecho"), "<u>trecho</u>")
        self.assertEqual(markdown("<u><sup>x</u>"), "<u><sup>x</sup></u>")
        self.assertIn("&lt;script&gt;", markdown("<script>alert(1)</script>"))

    def diagnostic_fixture(self):
        return {
            "blind_solver": {
                "output": {
                    "result": {
                        "uncertainties": [
                            "Hipótese não demonstrada: <script>bad()</script>"
                        ]
                    }
                }
            },
            "holds": ["solver_key_disagreement", "<img src=x onerror=bad()>"],
            "classification": {
                "decision": {
                    "status": "mapped",
                    "provisional": False,
                    "reason": None,
                    "suggestions": [{"path": "Física > Óptica <img src=x>"}],
                    "decisions": [
                        {"path": "Física > Óptica <img src=x>", "chosen": "DIRECT"}
                    ],
                }
            },
            "solution_review": None,
            "diagnostic_review": {
                "output": {
                    "result": {
                        "verdict": "fail",
                        "checks": {
                            "answer_consistency": {
                                "verdict": "fail",
                                "evidence": "Cálculo $1+1=2$ contradiz <script>key</script>.",
                            }
                        },
                        "findings": ["Resposta contraditória <img src=x>."],
                    }
                }
            },
        }

    def test_diagnostic_findings_checks_topics_and_holds_visible_without_promotion(
        self,
    ):
        item = self.diagnostic_fixture()
        before = copy.deepcopy(item)
        rendered = enrichment_details(item)
        for text in (
            "Incertezas da resolução",
            "Impedimentos do item",
            "solver_key_disagreement",
            "Tópicos sugeridos",
            "Física &gt; Óptica",
            "Auditoria diagnóstica · fail",
            "não constitui revisão de aceite",
            "answer_consistency · fail",
            "Resposta contraditória",
        ):
            self.assertIn(text, rendered)
        self.assertNotIn("Revisão independente de aceite · pass", rendered)
        self.assertEqual(item, before)

    def test_untrusted_diagnostic_topic_hold_and_uncertainty_cannot_create_active_tags(
        self,
    ):
        class Tags(HTMLParser):
            def __init__(self):
                super().__init__()
                self.active = []

            def handle_starttag(self, tag, attrs):
                if tag in {"script", "img", "iframe"}:
                    self.active.append(tag)

        rendered = enrichment_details(self.diagnostic_fixture())
        parsed = Tags()
        parsed.feed(rendered)
        self.assertEqual(parsed.active, [])
        self.assertIn("&lt;script&gt;", rendered)
        self.assertIn("&lt;img", rendered)

    def test_explicit_abstention_has_reason_and_never_claims_topic_assignment(self):
        item = self.diagnostic_fixture()
        item["classification"]["decision"].update(
            status="abstained",
            reason="no_suitable_topic",
            suggestions=[],
            decisions=[{"path": "Catálogo > Tema", "chosen": "INSUFFICIENT"}],
        )
        rendered = enrichment_details(item)
        self.assertIn("Abstenção explícita de classificação", rendered)
        self.assertIn("no_suitable_topic", rendered)
        self.assertIn("INSUFFICIENT", rendered)
        self.assertNotIn("Tópicos sugeridos pela classificação", rendered)

    def test_normal_review_and_diagnostic_are_distinct_even_when_both_present(self):
        item = self.diagnostic_fixture()
        item["solution_review"] = copy.deepcopy(item["diagnostic_review"])
        item["solution_review"]["output"]["result"]["verdict"] = "pass"
        item["solution_review"]["output"]["result"]["checks"]["answer_consistency"][
            "verdict"
        ] = "pass"
        item["solution_review"]["output"]["result"]["findings"] = []
        rendered = enrichment_details(item)
        self.assertIn("Revisão independente de aceite · pass", rendered)
        self.assertIn("Auditoria diagnóstica · fail", rendered)
        self.assertIn("Nenhum achado registrado", rendered)

    def test_missing_and_provisional_classification_stay_explicit(self):
        item = self.diagnostic_fixture()
        item["classification"]["decision"]["provisional"] = True
        self.assertIn("classificação provisória", enrichment_details(item))
        item["classification"] = None
        self.assertIn("Classificação pendente", enrichment_details(item))


if __name__ == "__main__":
    unittest.main()
