import copy
import json
from html.parser import HTMLParser
import unittest

from export_transcription_enrichment import (
    enrichment_details,
    head,
    markdown,
    solution_summary,
)


class ArchivalRenderTests(unittest.TestCase):
    def test_salinity_units_keep_the_original_thresholds_in_archival_view(self):
        original = r"$\leq 0{,}5\,\text{\textperthousand}$ e $\geq 30\,\text{\textperthousand}$"
        rendered = markdown(original)
        self.assertIn(r"\leq 0{,}5\,\text{‰}", rendered)
        self.assertIn(r"\geq 30\,\text{‰}", rendered)
        self.assertNotIn(r"\textperthousand", rendered)
        self.assertIn(r"\textperthousand", original)

    def test_closed_integral_display_macros_keep_exact_source_tex(self):
        original = r"$\oiint_S \vec E\cdot d\vec S$"
        self.assertEqual(markdown(original), original)
        rendered = head("Revisão <script>")
        config = json.loads(
            rendered.split("window.MathJax=", 1)[1].split(";</script>", 1)[0]
        )
        self.assertEqual(config["tex"]["macros"]["oiint"], r"\mathop{\unicode{x222F}}")
        self.assertEqual(config["tex"]["macros"]["oiiint"], r"\mathop{\unicode{x2230}}")
        self.assertEqual(config["tex"]["macros"]["sen"], r"\operatorname{sen}")
        self.assertIn([r"\(", r"\)"], config["tex"]["inlineMath"])
        self.assertIn("Revisão &lt;script&gt;", rendered)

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

    def test_editorial_solution_uses_current_review_and_retains_original_notes(self):
        item = self.diagnostic_fixture()
        item["blind_solver"]["output"]["result"]["answer"] = "E"
        item.update(
            editorial_accepted=True,
            effective_solution={"answer": "C", "uncertainties": []},
            editorial_revision={"result": {"rationale": "Correção <script>x</script>"}},
            editorial_notes=[{"text": "Escopo <img src=x>"}],
            editorial_review={
                "result": {
                    "verdict": "pass",
                    "checks": {},
                    "uncertainty_adjudications": [],
                    "findings": ["Achado atual <script>x</script>"],
                }
            },
            holds=[],
        )
        before = copy.deepcopy(item)
        rendered = enrichment_details(item)
        self.assertNotIn("Incertezas da resolução", rendered)
        self.assertIn("Histórico da solução original", rendered)
        self.assertIn("Conclusão original: E", rendered)
        self.assertIn("Hipótese não demonstrada", rendered)
        self.assertIn("Notas de escopo preservadas", rendered)
        self.assertIn("Revisão editorial independente · pass", rendered)
        self.assertIn("Achados da revisão editorial", rendered)
        self.assertIn("Achado atual &lt;script&gt;", rendered)
        self.assertNotIn("<script>", rendered)
        self.assertNotIn("<img", rendered)
        summary = solution_summary(item, item["effective_solution"])
        self.assertIn("Conclusão editorial revisada: C", summary)
        self.assertIn("independente: pass", summary)
        self.assertNotIn("diagnóstica", summary)
        self.assertNotIn("solver original", summary)
        self.assertEqual(item, before)

    def test_held_editorial_revision_keeps_original_uncertainty_active(self):
        item = self.diagnostic_fixture()
        item["blind_solver"]["output"]["result"]["answer"] = "E"
        item.update(
            editorial_accepted=False,
            editorial_revision={"result": {"rationale": "Ambiguidade real"}},
            effective_solution={"answer": "C", "uncertainties": []},
        )
        rendered = enrichment_details(item)
        self.assertIn("Revisão editorial local · retida", rendered)
        self.assertIn("Incertezas da resolução", rendered)
        self.assertIn("solver_key_disagreement", rendered)
        summary = solution_summary(item, item["blind_solver"]["output"]["result"])
        self.assertIn("solver original: E", summary)
        self.assertIn("pendente", summary)


if __name__ == "__main__":
    unittest.main()
