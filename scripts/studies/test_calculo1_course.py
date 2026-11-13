"""Offline negative tests use synthetic receipts; these are never publication evidence."""

import copy
import json
import shutil
import tempfile
import unittest
from pathlib import Path
from assemble_calculo1_course import (
    assemble,
    digest,
    freeze_projection,
    read,
    write,
    source_records,
)
import hashlib
from verify_calculo1_course import verify

REPO = Path(__file__).resolve().parents[2]
PACKAGE = REPO / "supabase/study-content/calculo1-curso-20261019"
OLD = REPO / "supabase/study-content/calculo1-unidade1-20261017"


class CourseTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name) / "course"
        self.root.mkdir()
        self.blueprint = read(PACKAGE / "course-blueprint.json")
        write(self.root / "course-blueprint.json", self.blueprint)
        old = self.root.parent / self.blueprint["existing_unit1_package"]
        old.mkdir()
        for filename in [
            "manifest.draft.json",
            "manifest.part-02.draft.json",
            "unit-01.json",
        ] + ["topic-%02d.questions.json" % i for i in range(1, 7)]:
            shutil.copy2(OLD / filename, old / filename)
        sources = read(OLD / "manifest.draft.json")["sources"]
        source = sources[0]["key"]
        references = {}
        sample = read(OLD / "topic-02.questions.json")["questions"]
        self.keys = []
        for unit in self.blueprint["units"]:
            for topic in unit["topics"]:
                key = topic["key"]
                self.keys.append(key)
                references[key] = [
                    {"source_key": source, "locator": "Synthetic fixture only"}
                ]
                questions = []
                for i, original in enumerate(sample):
                    q = copy.deepcopy(original)
                    q["key"] = key + "-%02d" % (i + 1)
                    q["payload"]["stem"] += (
                        " Caso sintético " + key + "-%02d." % (i + 1)
                    )
                    q["objective_keys"] = [topic["objectives"][i % 4]["key"]]
                    q["source_locators"] = references[key]
                    q["university_authoring"] = {
                        "written_work_expected": "Apresentar o procedimento algébrico com as restrições pertinentes.",
                        "design_alternatives": [
                            {
                                "design": "Fixture design A",
                                "reason_rejected": "Fixture reason A",
                            },
                            {
                                "design": "Fixture design B",
                                "reason_rejected": "Fixture reason B",
                            },
                        ],
                    }
                    questions.append(q)
                write(
                    self.root / "topics" / (key + ".json"),
                    {
                        "topic_key": key,
                        "theory": {
                            "summary": "Synthetic theory fixture for structural regression tests only.",
                            "body_markdown": "Synthetic theory fixture. " * 60,
                        },
                        "questions": questions,
                    },
                )
        write(
            self.root / "source-index.json",
            {"sources": sources, "topic_references": references},
        )
        assemble(self.root)
        self.receipts()

    def tearDown(self):
        self.tmp.cleanup()

    def provenance(self, key, stage, body):
        relative = "reviews/provider/" + key + "." + stage + ".response.json"
        response = {
            "id": "test-message-" + key + stage,
            "model": "synthetic-unit-test-fixture",
            "content": [{"type": "text", "text": json.dumps(body)}],
        }
        write(self.root / relative, response)
        return {
            "provider_response_file": relative,
            "provider_response_file_sha256": digest(self.root / relative),
            "request_sha256": hashlib.sha256((key + stage).encode()).hexdigest(),
            "model": response["model"],
            "message_id": response["id"],
        }

    def receipts(self):
        for key in self.keys:
            raw_path = self.root / "topics" / (key + ".json")
            raw = read(raw_path)
            blind_path = self.root / "reviews" / (key + ".blind.json")
            blind = {
                "topic_key": key,
                "input_sha256": digest(
                    self.root / "reviews" / (key + ".projection.json")
                ),
                "questions": [
                    {
                        "key": q["key"],
                        "derived_answer": q["payload"]["correct_option_id"],
                        "unique": True,
                        "reasoning": "SYNTHETIC TEST RECEIPT: copied key, not independent mathematical evidence.",
                    }
                    for q in raw["questions"]
                ],
                "unresolved": [],
            }
            blind.update(self.provenance(key, "blind", blind))
            write(blind_path, blind)
            final = {
                "topic_key": key,
                "bank_sha256": digest(raw_path),
                "blind_sha256": digest(blind_path),
                "theory_ok": True,
                "provider": "synthetic-fixture-never-publish",
                "questions": [
                    {
                        "key": q["key"],
                        "explanation_ok": True,
                        "distractors_ok": True,
                        "issues": [],
                    }
                    for q in raw["questions"]
                ],
                "unresolved": [],
            }
            final.update(self.provenance(key, "review", final))
            write(self.root / "reviews" / (key + ".review.json"), final)

    def test_complete_fixture_and_draft_status_are_distinct(self):
        self.assertEqual(verify(self.root)["status"], "passed-independent-review")
        self.assertEqual(
            verify(self.root, draft=True)["independently_reviewed_new_questions"], 0
        )
        self.assertEqual(
            verify(self.root, draft=True)["status"], "draft-structural-only"
        )

    def test_necessary_suggested_fix_blocks_even_if_all_flags_claim_pass(self):
        key = self.keys[0]
        finalfile = self.root / "reviews" / (key + ".review.json")
        final = read(finalfile)
        final["suggested_fixes"] = [
            {
                "key": final["questions"][0]["key"],
                "problem": "SYNTHETIC necessary correction",
                "correction": "Fix the sign",
            }
        ]
        final.update(self.provenance(key, "review", final))
        write(finalfile, final)
        with self.assertRaisesRegex(ValueError, "suggested fixes"):
            verify(self.root)

    def test_missing_receipt_fails_closed_but_draft_is_explicit(self):
        (self.root / "reviews" / (self.keys[0] + ".review.json")).unlink()
        with self.assertRaisesRegex(ValueError, "Missing independent review"):
            verify(self.root)
        self.assertEqual(
            verify(self.root, draft=True)["status"], "draft-structural-only"
        )

    def test_optional_source_url_is_omitted_when_reference_is_local(self):
        record = source_records(
            {
                "sources": [
                    {
                        "key": "local-reference",
                        "url": None,
                        "sha256": "private-fingerprint",
                    }
                ]
            }
        )
        self.assertEqual(record, [{"key": "local-reference"}])

    def test_question_keys_are_scoped_to_their_topic(self):
        for key in self.keys:
            path = self.root / "topics" / (key + ".json")
            raw = read(path)
            for number, question in enumerate(raw["questions"], 1):
                question["key"] = "%02d" % number
            write(path, raw)
            freeze_projection(self.root, key, replace=True)
        assemble(self.root)
        self.receipts()
        self.assertEqual(verify(self.root)["status"], "passed-independent-review")

    def test_duplicate_question_key_within_topic_is_rejected(self):
        path = self.root / "topics" / (self.keys[0] + ".json")
        raw = read(path)
        raw["questions"][1]["key"] = raw["questions"][0]["key"]
        write(path, raw)
        freeze_projection(self.root, self.keys[0], replace=True)
        assemble(self.root)
        with self.assertRaisesRegex(
            ValueError, "Duplicate content identity|Duplicate question key"
        ):
            verify(self.root, draft=True)

    def test_stale_bank_review_hash(self):
        path = self.root / "reviews" / (self.keys[0] + ".review.json")
        receipt = read(path)
        receipt["bank_sha256"] = "stale"
        write(path, receipt)
        with self.assertRaisesRegex(ValueError, "Stale independent bank hash"):
            verify(self.root)

    def test_wrong_independent_answer_even_after_receipt_rehash(self):
        path = self.root / "reviews" / (self.keys[0] + ".blind.json")
        receipt = read(path)
        receipt["questions"][0]["derived_answer"] = "X"
        receipt.update(self.provenance(self.keys[0], "blind", receipt))
        write(path, receipt)
        final_path = self.root / "reviews" / (self.keys[0] + ".review.json")
        final = read(final_path)
        final["blind_sha256"] = digest(path)
        write(final_path, final)
        with self.assertRaisesRegex(ValueError, "Independent answer mismatch"):
            verify(self.root)

    def test_missing_student_explanation(self):
        path = self.root / "topics" / (self.keys[0] + ".json")
        raw = read(path)
        raw["questions"][0]["payload"]["explanation"] = ""
        write(path, raw)
        assemble(self.root)
        with self.assertRaisesRegex(ValueError, "Missing worked explanation"):
            verify(self.root, draft=True)

    def test_broken_batch_chain(self):
        index = read(self.root / "question-banks.index.json")
        path = self.root / index["manifests"][1]["file"]
        manifest = read(path)
        manifest["expected_release_id"] = self.blueprint[
            "expected_production_release_id"
        ]
        write(path, manifest)
        index["manifests"][1]["sha256"] = digest(path)
        write(self.root / "question-banks.index.json", index)
        with self.assertRaisesRegex(ValueError, "Broken batch chain"):
            verify(self.root)

    def test_changed_stem_requires_new_blind_projection(self):
        path = self.root / "topics" / (self.keys[0] + ".json")
        raw = read(path)
        raw["questions"][0]["payload"]["stem"] += " Changed."
        write(path, raw)
        with self.assertRaisesRegex(ValueError, "Frozen blind projection differs"):
            freeze_projection(self.root, self.keys[0])

    def test_worksheet_answer_leak_rejected(self):
        path = self.root / "worksheets" / (self.keys[0] + ".exercicios.md")
        path.write_text(path.read_text() + "\nResposta: B\n")
        with self.assertRaisesRegex(ValueError, "Worksheet differs or leaks"):
            verify(self.root)

    def test_receipt_cannot_claim_flags_absent_from_actual_response(self):
        path = self.root / "reviews" / (self.keys[0] + ".review.json")
        final = read(path)
        final["questions"][0]["issues"] = ["Detached claimed review flag"]
        write(path, final)
        with self.assertRaisesRegex(
            ValueError, "Receipt differs from actual provider review"
        ):
            verify(self.root)

    def test_incomplete_distractor_review_rejected(self):
        path = self.root / "reviews" / (self.keys[0] + ".review.json")
        final = read(path)
        final["questions"][0]["distractors_ok"] = False
        final.update(self.provenance(self.keys[0], "review", final))
        write(path, final)
        with self.assertRaisesRegex(ValueError, "Unresolved per-question"):
            verify(self.root)


if __name__ == "__main__":
    unittest.main()
