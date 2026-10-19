"""Lossless provider-format binding tests; synthetic bodies are never review evidence."""

import copy
import hashlib
import json
from pathlib import Path
import tempfile
import unittest

from verify_calculo1_course import provider_body


FIELDS = ("topic_key", "theory_ok", "questions", "unresolved")


class ProviderEncodingTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name)
        self.path = self.root / "reviews/provider/synthetic.response.json"
        self.path.parent.mkdir(parents=True)
        self.mapping = {
            "%02d"
            % index: {
                "key": "%02d" % index,
                "explanation_ok": index != 7,
                "distractors_ok": index != 9,
                "issues": ["SYNTHETIC finding"] if index == 7 else [],
            }
            for index in range(1, 31)
        }
        self.body = {
            "topic_key": "synthetic-topic",
            "theory_ok": False,
            "questions_by_key": self.mapping,
            "unresolved": ["SYNTHETIC THEORY FINDING"],
        }
        self.receipt = {
            "topic_key": "synthetic-topic",
            "theory_ok": False,
            "questions": [
                copy.deepcopy(self.mapping[key]) for key in sorted(self.mapping)
            ],
            "unresolved": ["SYNTHETIC THEORY FINDING"],
            "provider_question_encoding": "keyed-object-v1",
            "provider_response_file": "reviews/provider/synthetic.response.json",
            "request_sha256": "a" * 64,
            "model": "synthetic-fixture",
            "message_id": "msg_synthetic",
        }
        self.save()

    def tearDown(self):
        self.temp.cleanup()

    def save(self, body=None, text=None):
        response = {
            "id": "msg_synthetic",
            "model": "synthetic-fixture",
            "content": [
                {
                    "type": "text",
                    "text": text if text is not None else json.dumps(body or self.body),
                }
            ],
        }
        self.path.write_text(json.dumps(response))
        self.receipt["provider_response_file_sha256"] = hashlib.sha256(
            self.path.read_bytes()
        ).hexdigest()

    def check(self):
        return provider_body(self.root, self.receipt, FIELDS)

    def test_exact_map_normalizes_without_approving_failed_verdicts(self):
        before = self.path.read_bytes()
        result = self.check()
        self.assertEqual(result["questions"], self.receipt["questions"])
        self.assertFalse(result["questions"][6]["explanation_ok"])
        self.assertFalse(result["questions"][8]["distractors_ok"])
        self.assertFalse(result["theory_ok"])
        self.assertEqual(self.path.read_bytes(), before)
        self.assertNotIn("questions_by_key", result)

    def test_missing_or_extra_outer_key_is_rejected(self):
        for replacement in (
            {k: v for k, v in self.mapping.items() if k != "01"},
            {**self.mapping, "31": {"key": "31"}},
        ):
            self.save({**self.body, "questions_by_key": replacement})
            with self.assertRaisesRegex(ValueError, "exactly 30"):
                self.check()

    def test_wrong_outer_key_with_same_count_is_rejected(self):
        bad = dict(self.mapping)
        bad["31"] = bad.pop("01")
        self.save({**self.body, "questions_by_key": bad})
        with self.assertRaisesRegex(ValueError, "coverage mismatch"):
            self.check()

    def test_inner_key_mismatch_is_rejected(self):
        self.mapping["01"]["key"] = "02"
        self.save()
        with self.assertRaisesRegex(ValueError, "inner key mismatch"):
            self.check()

    def test_changed_receipt_flags_or_issues_cannot_change_provider_verdict(self):
        for field, value in (("explanation_ok", True), ("issues", [])):
            prior = copy.deepcopy(self.receipt)
            self.receipt["questions"][6][field] = value
            with self.assertRaisesRegex(ValueError, "differs from actual"):
                self.check()
            self.receipt = prior

    def test_explicit_known_encoding_is_required(self):
        del self.receipt["provider_question_encoding"]
        with self.assertRaisesRegex(ValueError, "explicit encoding"):
            self.check()
        self.receipt["provider_question_encoding"] = "keyed-object-v2"
        with self.assertRaisesRegex(ValueError, "Unknown provider"):
            self.check()

    def test_mixed_array_and_map_provider_or_receipt_is_rejected(self):
        self.save({**self.body, "questions": self.receipt["questions"]})
        with self.assertRaisesRegex(ValueError, "Mixed provider"):
            self.check()
        self.save()
        self.receipt["questions_by_key"] = self.mapping
        with self.assertRaisesRegex(ValueError, "Mixed provider"):
            self.check()

    def test_duplicate_json_keys_are_rejected_before_normalization(self):
        text = json.dumps(self.body)
        text = text.replace(
            '"theory_ok": false', '"theory_ok": true, "theory_ok": false'
        )
        self.save(text=text)
        with self.assertRaisesRegex(ValueError, "complete JSON"):
            self.check()

    def compact(self):
        verdicts = {key: "pass" for key in self.mapping}
        verdicts["07"] = "fail"
        body = {
            "topic_key": "synthetic-topic",
            "theory_ok": False,
            "question_verdicts": verdicts,
            "findings": [{"key": "07", "issue": "SYNTHETIC incorrect worked solution"}],
            "unresolved": ["SYNTHETIC THEORY FINDING"],
        }
        self.receipt["provider_question_encoding"] = "verdict-map-v1"
        self.receipt["questions"] = [
            {
                "key": key,
                "explanation_ok": key != "07",
                "distractors_ok": key != "07",
                "issues": (
                    ["SYNTHETIC incorrect worked solution"] if key == "07" else []
                ),
            }
            for key in sorted(verdicts)
        ]
        self.save(body)
        return body

    def test_compact_verdicts_preserve_real_fail_findings_without_approving(self):
        self.compact()
        before = self.path.read_bytes()
        result = self.check()
        self.assertEqual(result["questions"], self.receipt["questions"])
        self.assertFalse(result["questions"][6]["explanation_ok"])
        self.assertFalse(result["questions"][6]["distractors_ok"])
        self.assertEqual(
            result["questions"][6]["issues"], ["SYNTHETIC incorrect worked solution"]
        )
        self.assertEqual(self.path.read_bytes(), before)

    def test_compact_missing_extra_wrong_keys_and_invalid_verdicts_fail(self):
        for mutation in ("missing", "extra", "wrong-key", "state", "boolean"):
            body = self.compact()
            if mutation == "missing":
                del body["question_verdicts"]["01"]
            elif mutation == "extra":
                body["question_verdicts"]["31"] = "pass"
            elif mutation == "wrong-key":
                body["question_verdicts"]["31"] = body["question_verdicts"].pop("01")
            elif mutation == "state":
                body["question_verdicts"]["01"] = "PASS"
            else:
                body["question_verdicts"]["01"] = True
            self.save(body)
            with self.assertRaises(ValueError):
                self.check()

    def test_compact_fail_needs_identified_finding_and_pass_cannot_hide_findings(self):
        for findings in (
            [],
            [{"key": "31", "issue": "unknown question"}],
            [{"key": "07", "issue": " "}],
            [{"key": "07", "issue": "bad", "extra": "discard me"}],
            [{"key": "01", "issue": "passed question has unresolved error"}],
        ):
            body = self.compact()
            body["findings"] = findings
            self.save(body)
            with self.assertRaises(ValueError):
                self.check()

    def test_compact_requires_encoding_and_rejects_mixed_fields(self):
        body = self.compact()
        del self.receipt["provider_question_encoding"]
        with self.assertRaisesRegex(ValueError, "explicit encoding"):
            self.check()
        for field in ("questions", "questions_by_key"):
            body = self.compact()
            body[field] = []
            self.save(body)
            with self.assertRaisesRegex(ValueError, "Mixed provider"):
                self.check()

    def test_compact_receipt_cannot_flip_fail_to_pass_or_remove_real_issue(self):
        for mutation in ("flags", "issue"):
            self.compact()
            row = self.receipt["questions"][6]
            if mutation == "flags":
                row["explanation_ok"] = row["distractors_ok"] = True
            else:
                row["issues"] = []
            with self.assertRaisesRegex(ValueError, "differs from actual"):
                self.check()

    def test_compact_all_pass_expands_only_explicit_provider_certifications(self):
        body = self.compact()
        body["question_verdicts"]["07"] = "pass"
        body["findings"] = []
        self.receipt["questions"][6].update(
            explanation_ok=True, distractors_ok=True, issues=[]
        )
        self.save(body)
        result = self.check()
        self.assertEqual(len(result["questions"]), 30)
        self.assertTrue(
            all(
                row["explanation_ok"] and row["distractors_ok"] and row["issues"] == []
                for row in result["questions"]
            )
        )

    def test_compact_nested_duplicate_verdict_key_rejected_before_conversion(self):
        body = self.compact()
        text = json.dumps(body).replace('"01": "pass"', '"01": "fail", "01": "pass"')
        self.save(text=text)
        with self.assertRaisesRegex(ValueError, "complete JSON"):
            self.check()

    def test_compact_unexpected_findings_types_and_mixed_receipt_rejected(self):
        for findings in ({}, None, [False], [{"key": "07", "issue": 123}]):
            body = self.compact()
            body["findings"] = findings
            self.save(body)
            with self.assertRaises(ValueError):
                self.check()
        self.compact()
        self.receipt["question_verdicts"] = {"01": "pass"}
        with self.assertRaisesRegex(ValueError, "Mixed provider"):
            self.check()

    def test_provider_necessary_fix_cannot_be_omitted_or_rewritten(self):
        body = self.compact()
        body["suggested_fixes"] = [
            {
                "key": "01",
                "problem": "SYNTHETIC necessary correction",
                "correction": "Fix the sign",
            }
        ]
        self.save(body)
        with self.assertRaisesRegex(ValueError, "suggested fixes"):
            self.check()
        self.receipt["suggested_fixes"] = []
        with self.assertRaisesRegex(ValueError, "suggested fixes"):
            self.check()
        self.receipt["suggested_fixes"] = copy.deepcopy(body["suggested_fixes"])
        self.assertEqual(self.check()["suggested_fixes"], body["suggested_fixes"])

    def test_explicit_empty_suggested_fixes_must_still_be_bound(self):
        body = self.compact()
        body["suggested_fixes"] = []
        self.save(body)
        with self.assertRaisesRegex(ValueError, "suggested fixes"):
            self.check()
        self.receipt["suggested_fixes"] = []
        self.check()

    def blind_map(self):
        reason = " Confira a expressão |x-1| e as cinco alternativas explicitamente."
        values = {key: "A | unique |" + reason for key in self.mapping}
        values["07"] = (
            "NONE | nonunique | Duas alternativas coincidem após a simplificação algébrica."
        )
        self.receipt["provider_question_encoding"] = "blind-solutions-map-v1"
        self.receipt["questions"] = [
            {
                "key": key,
                "derived_answer": "NONE" if key == "07" else "A",
                "unique": key != "07",
                "reasoning": values[key].split("|", 2)[2],
            }
            for key in sorted(values)
        ]
        body = {
            "topic_key": "synthetic-topic",
            "theory_ok": False,
            "solutions_by_key": values,
            "unresolved": ["SYNTHETIC THEORY FINDING"],
        }
        self.save(body)
        return body

    def test_blind_literal_derivations_preserve_absolute_bars_and_nonuniqueness(self):
        self.blind_map()
        before = self.path.read_bytes()
        result = self.check()
        self.assertEqual(result["questions"], self.receipt["questions"])
        self.assertIn("|x-1|", result["questions"][0]["reasoning"])
        self.assertTrue(result["questions"][0]["reasoning"].startswith(" "))
        self.assertFalse(result["questions"][6]["unique"])
        self.assertEqual(result["questions"][6]["derived_answer"], "NONE")
        self.assertEqual(self.path.read_bytes(), before)

    def test_blind_rejects_malformed_prefix_tokens_empty_reason_and_nonstring(self):
        for value in (
            "A",
            "A | unique",
            "F | unique | This is a long concrete derivation.",
            "a | unique | This is a long concrete derivation.",
            "A | true | This is a long concrete derivation.",
            "A | UNIQUE | This is a long concrete derivation.",
            "A | unique | short",
            "A | unique | ",
            True,
            None,
            {},
        ):
            body = self.blind_map()
            body["solutions_by_key"]["01"] = value
            self.save(body)
            with self.assertRaises(ValueError):
                self.check()

    def test_blind_requires_complete_exact_keys_encoding_and_no_mixed_fields(self):
        body = self.blind_map()
        del self.receipt["provider_question_encoding"]
        with self.assertRaisesRegex(ValueError, "explicit encoding"):
            self.check()
        for field in ("questions", "questions_by_key", "question_verdicts"):
            body = self.blind_map()
            body[field] = []
            self.save(body)
            with self.assertRaisesRegex(ValueError, "Mixed provider"):
                self.check()
        for count in (29, 31):
            body = self.blind_map()
            body["solutions_by_key"] = {
                "%02d" % n: "A | unique | Concrete independent derivation here."
                for n in range(1, count + 1)
            }
            self.save(body)
            with self.assertRaisesRegex(ValueError, "exactly 30"):
                self.check()

    def test_blind_receipt_cannot_change_letter_uniqueness_or_reasoning(self):
        for field, value in (
            ("derived_answer", "B"),
            ("unique", False),
            ("reasoning", "Fabricated replacement derivation"),
        ):
            self.blind_map()
            self.receipt["questions"][0][field] = value
            with self.assertRaisesRegex(ValueError, "differs from actual"):
                self.check()

    def test_blind_duplicate_nested_solution_key_fails_before_normalization(self):
        body = self.blind_map()
        text = json.dumps(body)
        literal = json.dumps(body["solutions_by_key"]["01"])
        text = text.replace(
            '"01": ' + literal, '"01": ' + literal + ', "01": ' + literal
        )
        self.save(text=text)
        with self.assertRaisesRegex(ValueError, "complete JSON"):
            self.check()

    def test_existing_plain_array_receipts_keep_same_binding(self):
        self.save({key: value for key, value in self.receipt.items() if key in FIELDS})
        del self.receipt["provider_question_encoding"]
        self.assertEqual(self.check()["questions"], self.receipt["questions"])

    def test_model_message_response_hash_and_request_hash_stay_required(self):
        for field, value, message in (
            ("model", "other", "model mismatch"),
            ("message_id", "other", "identity mismatch"),
            ("provider_response_file_sha256", "b" * 64, "response hash"),
            ("request_sha256", "unknown", "request hash"),
        ):
            prior = self.receipt[field]
            self.receipt[field] = value
            with self.assertRaisesRegex(ValueError, message):
                self.check()
            self.receipt[field] = prior


if __name__ == "__main__":
    unittest.main()
