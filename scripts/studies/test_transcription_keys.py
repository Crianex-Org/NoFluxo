"""Offline synthetic acceptance tests; fixture letters are not real exam keys."""

import copy
import hashlib
from pathlib import Path
import tempfile
import unittest

from transcription_keys import question_fingerprint, reconcile


class KeyReconciliationTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.exam = self.pdf("exam.pdf", b"\n\n%PDF-1.4\nsynthetic exam")
        self.key = self.pdf("key.pdf", b"%PDF-1.4\nsynthetic official key")
        self.identity = dict(
            institution="PCDF",
            board="IADES",
            edition="2016",
            role="Perito Criminal",
            area="fisica",
            booklet="A",
            section="specific-objective",
        )
        self.question = dict(
            exam="physics-A",
            id="physics-A-objective-1",
            printed_number=1,
            kind="multiple_choice",
            stem_markdown="Enunciado sintético.",
            options=[{"label": label, "body_markdown": label} for label in "ABCDE"],
        )
        self.archive = {
            "questions": [self.question],
            "exams": {"physics-A": {"identity": self.identity, "source": self.exam}},
            "passages": {},
            "assets": {},
        }

    def pdf(self, name, data):
        path = Path(self.temp.name) / name
        path.write_bytes(data)
        return {"path": str(path), "sha256": hashlib.sha256(data).hexdigest()}

    def bundle(self, version="v1", kind="final", answer="B", supersedes=None):
        return {
            "schema_version": "official-key-bundle-v1",
            "bundle_id": f"key-{version}",
            "exam_id": "physics-A",
            "exam_identity": copy.deepcopy(self.identity),
            "exam_source": copy.deepcopy(self.exam),
            "key_source": {
                **self.key,
                "label": "Official synthetic key",
                "url": "https://example.org/key.pdf",
            },
            "version": {"id": version, "kind": kind, "supersedes": supersedes or []},
            "entries": [
                {
                    "question_id": self.question["id"],
                    "printed_number": 1,
                    "kind": self.question["kind"],
                    "question_sha256": question_fingerprint(
                        self.question, self.archive
                    ),
                    "answer": answer,
                    "evidence": {
                        "source_label": "Official synthetic key",
                        "page": 1,
                        "snippet": f"1 {answer}",
                    },
                }
            ],
        }

    def row(self, bundles):
        return reconcile(self.archive, bundles)["questions"][0]

    def test_single_final_and_input_immutability(self):
        bundle = self.bundle()
        before = copy.deepcopy((self.archive, bundle))
        result = reconcile(self.archive, [bundle])
        self.assertEqual(result["questions"][0]["status"], "reconciled")
        self.assertEqual(result["questions"][0]["answer"], "B")
        self.assertEqual(result["bundle_receipts"][0]["status"], "verified_bytes")
        result["questions"][0]["candidates"][0]["version"]["kind"] = "changed"
        self.assertEqual((self.archive, bundle), before)

    def test_provisional_never_normal_scorable(self):
        row = self.row([self.bundle(kind="provisional")])
        self.assertEqual((row["status"], row["answer"]), ("provisional", "B"))

    def test_final_does_not_implicitly_override_provisional_even_when_same(self):
        for answer in ("B", "C"):
            with self.subTest(answer=answer):
                row = self.row(
                    [self.bundle("p", "provisional"), self.bundle("f", "final", answer)]
                )
                self.assertEqual(row["status"], "conflict_review")
                self.assertIsNone(row["answer"])

    def test_explicit_final_supersedes_provisional(self):
        row = self.row(
            [self.bundle("p", "provisional"), self.bundle("f", "final", "C", ["p"])]
        )
        self.assertEqual((row["status"], row["answer"]), ("reconciled", "C"))
        self.assertEqual(len(row["candidates"]), 2)

    def test_rectification_can_annul_and_retains_predecessor(self):
        row = self.row(
            [self.bundle(), self.bundle("fix", "rectification", "annulled", ["v1"])]
        )
        self.assertEqual((row["status"], row["answer"]), ("annulled", "annulled"))
        self.assertEqual(row["candidates"][0]["answer"], "B")

    def test_rectification_requires_explicit_chain(self):
        for bundle in (
            self.bundle("fix", "rectification"),
            self.bundle("fix", "rectification", "B", ["absent"]),
        ):
            with self.subTest(bundle=bundle):
                self.assertEqual(self.row([bundle])["status"], "conflict_review")

    def test_supersedes_cycles_and_duplicate_versions_hold(self):
        pairs = [
            [self.bundle("a", supersedes=["b"]), self.bundle("b", supersedes=["a"])],
            [self.bundle(), {**self.bundle(), "bundle_id": "distinct-bundle"}],
            [self.bundle(), self.bundle()],
        ]
        for bundles in pairs:
            with self.subTest(bundles=bundles):
                self.assertEqual(self.row(bundles)["status"], "conflict_review")

    def test_same_printed_one_essay_is_distinct(self):
        essay = {
            **self.question,
            "id": "physics-A-essay-1",
            "kind": "essay",
            "options": [],
        }
        self.archive["questions"].append(essay)
        rows = reconcile(self.archive, [self.bundle()])["questions"]
        self.assertEqual([r["status"] for r in rows], ["reconciled", "not_applicable"])
        self.assertIsNone(rows[1]["answer"])
        bundle = self.bundle()
        bundle["entries"][0]["question_id"] = essay["id"]
        self.assertEqual(self.row([bundle])["status"], "conflict_review")

    def test_true_false_CE_and_unknown_label(self):
        self.question.update(kind="true_false", options=[])
        for answer in ("C", "E", "annulled"):
            with self.subTest(answer=answer):
                self.assertEqual(
                    self.row([self.bundle(answer=answer)])["answer"], answer
                )
        self.assertEqual(
            self.row([self.bundle(answer="A")])["status"], "conflict_review"
        )

    def test_missing_key_and_empty_coverage(self):
        self.assertEqual(self.row([])["status"], "missing")
        bundle = self.bundle()
        bundle["entries"] = []
        self.assertEqual(self.row([bundle])["status"], "missing")

    def test_unknown_label_and_unsupported_option_set(self):
        self.assertEqual(
            self.row([self.bundle(answer="Z")])["status"], "conflict_review"
        )
        self.question["options"].reverse()
        self.assertEqual(self.row([self.bundle()])["status"], "conflict_review")

    def test_four_option_question_keeps_original_label_set(self):
        self.question["options"] = self.question["options"][:4]
        self.assertEqual(self.row([self.bundle(answer="D")])["status"], "reconciled")
        self.assertEqual(
            self.row([self.bundle(answer="E")])["status"], "conflict_review"
        )

    def test_unknown_question_and_cross_booklet_never_join(self):
        bundle = self.bundle()
        bundle["entries"][0]["question_id"] = "unknown"
        self.assertEqual(self.row([bundle])["status"], "conflict_review")
        bundle = self.bundle()
        bundle["exam_identity"]["booklet"] = "B"
        self.assertEqual(self.row([bundle])["status"], "conflict_review")
        bundle = self.bundle()
        bundle["exam_identity"]["section"] = "essay"
        self.assertEqual(self.row([bundle])["status"], "conflict_review")

    def test_actual_exam_and_key_hashes_checked_even_with_matching_declarations(self):
        for source in (self.exam, self.key):
            with self.subTest(source=source):
                bundle = self.bundle()
                path = Path(source["path"])
                original = path.read_bytes()
                path.write_bytes(original + b"changed")
                self.assertEqual(self.row([bundle])["status"], "conflict_review")
                path.write_bytes(original)

    def test_html_not_pdf_and_header_whitespace_boundary(self):
        self.assertEqual(self.row([self.bundle()])["status"], "reconciled")
        for data in (b"<html>%PDF-1.4</html>", b" " * 1024 + b"%PDF-1.4"):
            self.key = self.pdf("key.pdf", data)
            self.assertEqual(self.row([self.bundle()])["status"], "conflict_review")

    def test_provenance_and_evidence_strictness(self):
        mutations = [
            lambda b: b["key_source"].update(url="http://example.org/key.pdf"),
            lambda b: b["key_source"].update(url="https://secret@example.org/key.pdf"),
            lambda b: b["entries"][0]["evidence"].update(source_label="different"),
            lambda b: b["entries"][0]["evidence"].update(page=0),
            lambda b: b["entries"][0]["evidence"].update(snippet=""),
            lambda b: b.update(extra="unrecognized"),
        ]
        for mutation in mutations:
            bundle = self.bundle()
            mutation(bundle)
            with self.subTest(bundle=bundle):
                self.assertEqual(self.row([bundle])["status"], "conflict_review")

    def test_stale_question_option_and_asset_passage_bindings(self):
        self.archive["passages"]["p"] = {"body_markdown": "Shared text", "assets": []}
        self.archive["assets"]["a"] = {
            "file": "figure.png",
            "sha256": "a" * 64,
            "bbox": [0.1, 0.1, 0.3, 0.3],
        }
        self.question.update(passage_ids=["p"], asset_ids=["a"])
        mutations = [
            lambda: self.question.update(stem_markdown="Changed text"),
            lambda: self.question["options"][0].update(body_markdown="Changed option"),
            lambda: self.archive["passages"]["p"].update(
                body_markdown="Changed passage"
            ),
            lambda: self.archive["assets"]["a"].update(sha256="b" * 64),
            lambda: self.archive["assets"]["a"].update(bbox=[0.1, 0.1, 0.4, 0.4]),
        ]
        for mutation in mutations:
            bundle = self.bundle()
            mutation()
            self.assertEqual(self.row([bundle])["status"], "conflict_review")

    def test_enrichment_metadata_does_not_invalidate_content_fingerprint(self):
        self.archive["passages"]["p"] = {
            "body_markdown": "Source text",
            "asset_ids": ["a"],
        }
        self.archive["assets"]["a"] = {"file": "f.png", "sha256": "a" * 64}
        self.question["passage_ids"] = ["p"]
        before = question_fingerprint(self.question, self.archive)
        self.question.update(
            candidate={"attempt": 3},
            review={"passed": True},
            topics=["topic"],
            solution={"text": "Enriched"},
            key_reconciliation={"status": "pending"},
        )
        self.archive["passages"]["p"]["review"] = {"status": "passed"}
        self.archive["assets"]["a"]["execution"] = {"attempt": 5}
        self.question["options"][0]["review"] = {"status": "passed"}
        self.assertEqual(before, question_fingerprint(self.question, self.archive))

    def test_assets_referenced_from_shared_passage_are_bound(self):
        self.archive["assets"]["a"] = {"file": "f.png", "sha256": "a" * 64}
        self.archive["passages"]["p"] = {
            "body_markdown": "Source text",
            "asset_ids": ["a"],
        }
        self.question["passage_ids"] = ["p"]
        bundle = self.bundle()
        self.archive["assets"]["a"]["sha256"] = "b" * 64
        self.assertEqual(self.row([bundle])["status"], "conflict_review")

    def test_unresolved_reference_blocks_even_without_key(self):
        self.question["passage_ids"] = ["absent"]
        self.assertEqual(self.row([])["status"], "conflict_review")

    def test_invalid_bundle_cannot_fall_back_to_valid_answer(self):
        invalid = self.bundle("bad")
        invalid["key_source"]["sha256"] = "0" * 64
        row = self.row([self.bundle(), invalid])
        self.assertEqual(row["status"], "conflict_review")
        self.assertIsNone(row["answer"])

    def test_archive_rejects_duplicate_question_ids_and_unknown_kinds(self):
        self.archive["questions"].append(copy.deepcopy(self.question))
        with self.assertRaisesRegex(ValueError, "duplicate question"):
            reconcile(self.archive, [])
        self.archive["questions"].pop()
        self.question["kind"] = "guessed"
        with self.assertRaisesRegex(ValueError, "canonical kind"):
            reconcile(self.archive, [])

    def test_local_ids_may_repeat_across_exams_without_cross_join(self):
        second = {**copy.deepcopy(self.question), "exam": "physics-B"}
        self.archive["questions"].append(second)
        self.archive["exams"]["physics-B"] = {
            "identity": {**self.identity, "booklet": "B"},
            "source": copy.deepcopy(self.exam),
        }
        bundle_a = self.bundle()
        rows = reconcile(self.archive, [bundle_a])["questions"]
        self.assertEqual([r["status"] for r in rows], ["reconciled", "missing"])
        self.assertIsNone(rows[1]["answer"])
        bundle_b = copy.deepcopy(bundle_a)
        bundle_b.update(bundle_id="key-b", exam_id="physics-B")
        bundle_b["exam_identity"]["booklet"] = "B"
        bundle_b["entries"][0]["question_sha256"] = question_fingerprint(
            second, self.archive
        )
        bundle_b["entries"][0]["answer"] = "D"
        rows = reconcile(self.archive, [bundle_a, bundle_b])["questions"]
        self.assertEqual([r["answer"] for r in rows], ["B", "D"])
        bundle_b["entries"][0]["question_sha256"] = bundle_a["entries"][0][
            "question_sha256"
        ]
        rows = reconcile(self.archive, [bundle_a, bundle_b])["questions"]
        self.assertEqual([r["status"] for r in rows], ["reconciled", "conflict_review"])
        self.assertIsNone(rows[1]["answer"])

    def test_identity_pending_review_holds_without_changing_content_hash(self):
        bundle = self.bundle()
        before = question_fingerprint(self.question, self.archive)
        exam = self.archive["exams"]["physics-A"]
        exam["identity_requires_source_review"] = True
        row = self.row([bundle])
        self.assertEqual(row["status"], "conflict_review")
        self.assertIsNone(row["answer"])
        self.assertEqual(before, question_fingerprint(self.question, self.archive))
        exam["identity_requires_source_review"] = False
        self.assertEqual(self.row([bundle])["status"], "reconciled")
        self.assertEqual(before, question_fingerprint(self.question, self.archive))


if __name__ == "__main__":
    unittest.main()
