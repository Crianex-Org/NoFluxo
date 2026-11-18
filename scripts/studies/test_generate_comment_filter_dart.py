#!/usr/bin/env python3
"""Tests for the comment filter Dart generator: normalization, collisions, tables, determinism, --check."""
from contextlib import redirect_stderr, redirect_stdout
import hashlib
import io
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import generate_comment_filter_dart as gen


def lexicon(**overrides):
    base = json.loads(gen.LEXICON.read_text(encoding="utf-8"))
    base.update(overrides)
    return base


class NormalizationTests(unittest.TestCase):
    def setUp(self):
        self.conf = lexicon()["confusables"]

    def test_entries_use_the_same_steps_as_the_server(self):
        self.assertEqual(gen.normalize_entry("porra", self.conf), "pora")
        self.assertEqual(
            gen.normalize_entry("Você vai morrer", self.conf), "voce vai morer"
        )
        self.assertEqual(gen.normalize_entry("PÚTA", self.conf), "puta")
        self.assertEqual(
            gen.normalize_entry("рutа", self.conf), "puta"
        )  # Cyrillic er/a

    def test_context_words_are_not_collapsed(self):
        self.assertEqual(gen.context_entry("número", self.conf), "numero")
        self.assertEqual(gen.context_entry("whatsapp", self.conf), "whatsapp")

    def test_ascii_lowercase_only(self):
        self.assertEqual(gen.ascii_lower("AbCÉ"), "abcÉ")


class CollisionTests(unittest.TestCase):
    def run_checks(self, **overrides):
        lex = lexicon(**overrides)
        return gen.check_collisions(lex, gen.normalize_lists(lex))

    def test_shipped_lexicon_has_no_errors_or_warnings(self):
        self.assertEqual(self.run_checks(), ([], []))

    def test_two_block_entries_collapsing_together_is_a_warning(self):
        warnings, errors = self.run_checks(block=["porra", "porrra"])
        self.assertEqual(errors, [])
        self.assertEqual(len(warnings), 1)
        self.assertIn("collapse", warnings[0])

    def test_block_equal_to_allow_is_an_error(self):
        _, errors = self.run_checks(block=["porra"], allow=["PORRA"])
        self.assertEqual(len(errors), 1)
        _, errors = self.run_checks(
            block_phrases=["seu arrombado"], allow=["seu  arrombado"]
        )
        self.assertEqual(len(errors), 1)

    def test_short_substring_and_empty_entries_are_errors(self):
        _, errors = self.run_checks(block_substring=["abc"])
        self.assertEqual(len(errors), 1)
        _, errors = self.run_checks(block=["!!!"])
        self.assertEqual(len(errors), 1)

    def test_build_fails_on_errors(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "lex.json"
            path.write_text(
                json.dumps(lexicon(block=["x"], allow=["x"])), encoding="utf-8"
            )
            with self.assertRaises(ValueError):
                gen.build(path, gen.VECTORS)


class TableTests(unittest.TestCase):
    def setUp(self):
        self.nfkc, self.nfkd, self.compose = gen.unicode_tables(
            lexicon()["confusables"]
        )

    def test_compatibility_maps_cover_the_planned_ranges(self):
        self.assertEqual(self.nfkc[0xFF50], "p")  # fullwidth p
        self.assertEqual(self.nfkc[0x1D429], "p")  # mathematical bold p
        self.assertEqual(self.nfkc[0x24C5], "P")  # circled P
        self.assertEqual(self.nfkc[0x1D58], "u")  # modifier letter small u
        self.assertEqual(self.nfkc[0xFFA0], "ᅠ")  # halfwidth Hangul filler
        self.assertEqual(self.nfkd[0x00E9], "é")
        self.assertEqual(self.nfkd[0x00C7], "Ç")
        self.assertEqual(self.nfkd[0x0130], "İ")
        self.assertEqual(self.nfkd[0x017F], "s")  # long s

    def test_composition_pairs_are_canonical(self):
        self.assertEqual(self.compose[(ord("e") << 21) | 0x0301], 0x00E9)
        self.assertEqual(self.compose[(0x00FC << 21) | 0x0301], 0x01D8)
        for key, composed in self.compose.items():
            self.assertEqual(
                chr(composed),
                __import__("unicodedata").normalize(
                    "NFC", chr(key >> 21) + chr(key & 0x1FFFFF)
                ),
            )

    def test_dart_string_escapes_specials(self):
        self.assertEqual(gen.dart_string("a'b$c\\d"), "'a\\u{27}b\\u{24}c\\u{5C}d'")
        self.assertEqual(gen.dart_string("é"), "'e\\u{301}'")


class RenderTests(unittest.TestCase):
    def test_render_is_deterministic_and_records_the_sources(self):
        first = gen.build()
        second = gen.build()
        self.assertEqual(first, second)
        dart, vectors, _ = first
        sha = hashlib.sha256(gen.LEXICON.read_bytes()).hexdigest()
        self.assertIn("// Lexicon SHA256: " + sha, dart)
        self.assertIn(
            "// Unicode data: " + __import__("unicodedata").unidata_version, dart
        )
        copy = json.loads(vectors)
        self.assertEqual(copy["lexicon_sha256"], sha)
        self.assertEqual(
            copy["vectors_sha256"], hashlib.sha256(gen.VECTORS.read_bytes()).hexdigest()
        )
        self.assertEqual(
            copy["vectors"], json.loads(gen.VECTORS.read_text(encoding="utf-8"))
        )

    def test_lists_are_sorted_and_deduplicated(self):
        dart = gen.build()[0]
        block = dart.split("const Set<String> kBlock = {")[1].split("};")[0]
        entries = [line.strip().rstrip(",") for line in block.strip().splitlines()]
        self.assertEqual(entries, sorted(set(entries)))


class CheckModeTests(unittest.TestCase):
    def run_main(self, *argv):
        out, err = io.StringIO(), io.StringIO()
        with redirect_stdout(out), redirect_stderr(err):
            gen.main(list(argv))
        return out.getvalue()

    def test_check_passes_on_the_committed_files(self):
        self.assertIn("verified", self.run_main("--check"))

    def test_check_fails_on_divergence_or_missing_files(self):
        with tempfile.TemporaryDirectory() as tmp:
            dart, vectors, _ = gen.build()
            target, copy = Path(tmp) / "t.g.dart", Path(tmp) / "v.g.json"
            with patch.object(gen, "TARGET", target), patch.object(
                gen, "VECTORS_COPY", copy
            ), patch.object(gen, "ROOT", Path(tmp)):
                with self.assertRaises(SystemExit):
                    gen.main(["--check"])
                target.write_text(dart, encoding="utf-8")
                copy.write_text(vectors, encoding="utf-8")
                self.assertIn("verified", self.run_main("--check"))
                target.write_text(dart + "// drift\n", encoding="utf-8")
                with self.assertRaises(SystemExit):
                    gen.main(["--check"])
                target.write_text(dart, encoding="utf-8")
                copy.write_text(vectors.replace('"terms"', '"ok"', 1), encoding="utf-8")
                with self.assertRaises(SystemExit):
                    gen.main(["--check"])


if __name__ == "__main__":
    unittest.main()
