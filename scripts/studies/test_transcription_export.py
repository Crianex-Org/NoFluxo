import unittest

from export_transcription_enrichment import markdown


class ArchivalRenderTests(unittest.TestCase):
    def test_gas_constant_and_currency_keep_distinct_delimiters(self):
        self.assertEqual(markdown("$R$ e R$ 5"), "$R$ e R\\$ 5")
        self.assertEqual(markdown("$C_{P,m}=5R$"), "$C_{P,m}=5R$")
        self.assertEqual(markdown("$$E=R$$ e US$ 2"), "$$E=R$$ e US\\$ 2")

    def test_original_emphasis_is_balanced_without_allowing_html(self):
        self.assertEqual(markdown("<u>trecho"), "<u>trecho</u>")
        self.assertEqual(markdown("<u><sup>x</u>"), "<u><sup>x</sup></u>")
        self.assertIn("&lt;script&gt;", markdown("<script>alert(1)</script>"))


if __name__ == "__main__":
    unittest.main()
