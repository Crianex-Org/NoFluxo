import unittest
from generate_flutter_tokens import SOURCE, TARGET, extract, render


class TokenContractTests(unittest.TestCase):
    def test_checked_in_mapping_matches_authoritative_website(self):
        self.assertEqual(TARGET.read_text(), render(extract(SOURCE.read_text())))

    def test_brand_change_is_detected_for_both_platform_themes(self):
        css = SOURCE.read_text()
        changed = css.replace("--primary: 258 77% 56%;", "--primary: 258 77% 55%;")
        self.assertNotEqual(render(extract(css)), render(extract(changed)))
        self.assertEqual(extract(changed)["dark"], extract(css)["dark"])

    def test_missing_ambiguous_and_unsafe_tokens_fail_closed(self):
        css = SOURCE.read_text()
        for replacement in (
            "",
            "--primary: var(--secret);",
            "--primary: 400 77% 56%;",
            "--primary: 258 77% 56%; --primary: 258 77% 55%;",
        ):
            with self.subTest(replacement=replacement):
                with self.assertRaises(ValueError):
                    extract(css.replace("--primary: 258 77% 56%;", replacement))


if __name__ == "__main__":
    unittest.main()
