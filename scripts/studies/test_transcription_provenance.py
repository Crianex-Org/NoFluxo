"""Provenance identity, evidence preservation and insert-only SQL contracts."""

import copy
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import transcription_enrichment as flow
import transcription_provenance as provenance


class ProvenanceTests(unittest.TestCase):
    def setUp(self):
        page_count = patch.object(provenance, "pdf_page_count", return_value=8)
        page_count.start()
        self.addCleanup(page_count.stop)
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        pdf = Path(self.tmp.name) / "exam.pdf"
        pdf.write_bytes(b"%PDF-1.4\nsynthetic source")
        self.archive = {
            "exams": {
                "test-2026-fisica": {
                    "identity": {
                        "institution": "Synthetic",
                        "board": "Test",
                        "edition": "2026",
                        "role": "Perito",
                        "area": "Física",
                        "booklet": "A",
                        "section": "specific",
                    },
                    "title": "Synthetic physics paper",
                    "source": {"path": str(pdf), "sha256": flow.p.file_hash(pdf)},
                    "identity_requires_source_review": False,
                }
            },
            "questions": [
                {
                    "exam": "test-2026-fisica",
                    "id": "objective-1",
                    "printed_number": 1,
                    "kind": "true_false",
                    "stem_markdown": "Synthetic proposition $1=1$.",
                    "options": [],
                    "passage_ids": ["p1"],
                    "assets": [],
                    "visual_regions": [],
                    "fidelity_evidence": {"candidate_sha256": "a" * 64},
                }
            ],
            "passages": {"p1": {"body_markdown": "Synthetic context", "assets": []}},
            "assets": {},
        }

    def bundle(self, **kwargs):
        return provenance.provenance_bundle([self.archive], **kwargs)

    def test_held_question_has_queryable_exam_source_and_printed_number(self):
        b = self.bundle()
        self.assertEqual(len(b["sources"]), 1)
        self.assertEqual(len(b["content_items"]), 1)
        row = b["content_revisions"][0]
        m = row["generation_metadata"]
        self.assertEqual(m["occurrence"]["identity"]["area"], "Física")
        self.assertEqual(m["occurrence"]["printed_number"], 1)
        self.assertEqual(m["physical_pdf_pages_status"], "not_recorded")
        self.assertEqual(m["physical_pdf_pages"], [])
        self.assertEqual(m["workflow"]["status"], "held")
        self.assertFalse(m["publication_authorized"])
        self.assertEqual(row["payload"]["format"], "transcription_draft_v1")
        self.assertEqual(
            row["payload"]["passages"][0]["body_markdown"], "Synthetic context"
        )
        self.assertEqual(
            b["content_sources"][0]["source_revision_id"],
            b["source_revisions"][0]["id"],
        )

    def test_same_archive_is_idempotent_and_order_independent(self):
        first = self.bundle()
        self.assertEqual(first, self.bundle())
        self.assertEqual(
            first, provenance.provenance_bundle([self.archive, self.archive])
        )

    def test_correction_appends_revision_without_replacing_occurrence(self):
        first = self.bundle()
        changed = copy.deepcopy(self.archive)
        changed["questions"][0]["stem_markdown"] += " Corrected text."
        second = provenance.provenance_bundle([changed])
        both = provenance.provenance_bundle([self.archive, changed])
        self.assertEqual(first["content_items"], second["content_items"])
        self.assertNotEqual(
            first["content_revisions"][0]["id"], second["content_revisions"][0]["id"]
        )
        self.assertEqual(len(both["content_revisions"]), 2)
        self.assertEqual(len(both["content_items"]), 1)

    def test_same_number_other_paper_or_essay_is_distinct_occurrence(self):
        other = copy.deepcopy(self.archive)
        other["exams"]["test-2026-fisica"]["identity"]["booklet"] = "B"
        both = provenance.provenance_bundle([self.archive, other])
        self.assertEqual(len(both["content_items"]), 2)
        essay = copy.deepcopy(self.archive["questions"][0])
        essay.update(id="essay-1", kind="essay")
        self.archive["questions"].append(essay)
        self.assertEqual(len(self.bundle()["content_items"]), 2)

    def test_modified_source_or_unreviewed_identity_is_rejected(self):
        source = self.archive["exams"]["test-2026-fisica"]
        source["source"]["sha256"] = "0" * 64
        with self.assertRaisesRegex(ValueError, "actual file hash mismatch"):
            self.bundle()
        source["source"]["sha256"] = flow.p.file_hash(source["source"]["path"])
        source["identity_requires_source_review"] = True
        with self.assertRaisesRegex(ValueError, "IDENTITY_REVIEW_REQUIRED"):
            self.bundle()

    def test_source_mismatch_rejected_before_persistence(self):
        self.archive["questions"][0]["source_sha256"] = "b" * 64
        with self.assertRaisesRegex(ValueError, "QUESTION_SOURCE_MISMATCH"):
            self.bundle()

    def test_catalog_uses_real_physical_pages_and_credential_free_url(self):
        catalog = {
            "test-2026-fisica": {
                "url": "https://example.test/paper.pdf",
                "source_pdf_sha256": self.archive["exams"]["test-2026-fisica"][
                    "source"
                ]["sha256"],
                "question_pages": {"objective-1": [3, 4]},
            }
        }
        m = self.bundle(catalog=catalog)["content_revisions"][0]["generation_metadata"]
        self.assertEqual(m["physical_pdf_pages"], [3, 4])
        self.assertEqual(m["physical_pdf_pages_status"], "provided_unverified")
        catalog["test-2026-fisica"]["url"] = "https://secret@example.test/paper.pdf"
        with self.assertRaisesRegex(ValueError, "PUBLIC_HTTPS"):
            self.bundle(catalog=catalog)
        catalog["test-2026-fisica"]["url"] = None
        catalog["test-2026-fisica"]["question_pages"]["objective-1"] = [0]
        with self.assertRaisesRegex(ValueError, "PHYSICAL_PAGES"):
            self.bundle(catalog=catalog)

    def test_enrichment_keys_and_holds_remain_evidence(self):
        q = self.archive["questions"][0]
        assembly = {
            "questions": [
                {
                    "question_id": flow.qid(q),
                    "question_sha256": flow.question_fingerprint(q, self.archive),
                    "transcript": copy.deepcopy(q),
                    "status": "held",
                    "holds": ["solver_key_disagreement"],
                    "solution_status": "unreviewed",
                    "official_key": {
                        "answer": "C",
                        "status": "reconciled",
                        "question_sha256": flow.question_fingerprint(q, self.archive),
                    },
                }
            ]
        }
        meta = self.bundle(assemblies=[assembly])["content_revisions"][0][
            "generation_metadata"
        ]
        self.assertEqual(meta["workflow"]["official_key"]["answer"], "C")
        self.assertIn("solver_key_disagreement", meta["workflow"]["holds"])
        self.assertFalse(meta["publication_authorized"])

    def test_stale_assembly_does_not_attach_to_changed_transcript(self):
        q = self.archive["questions"][0]
        assembly = {
            "questions": [{"question_id": flow.qid(q), "question_sha256": "0" * 64}]
        }
        meta = self.bundle(assemblies=[assembly])["content_revisions"][0][
            "generation_metadata"
        ]
        self.assertEqual(meta["workflow"]["holds"], ["enrichment_not_imported"])

    def test_untrusted_source_text_cannot_escape_sql_payload(self):
        self.archive["questions"][0][
            "stem_markdown"
        ] = "'); DELETE FROM study.content_items; -- $provenance$"
        sql = provenance.import_sql(self.bundle())
        self.assertNotIn("'); DELETE", sql)
        self.assertNotIn("-- $provenance$", sql)
        self.assertIn("decode('", sql)
        self.assertNotIn("UPDATE study", sql)
        self.assertNotIn("DELETE FROM study", sql)
        self.assertNotIn("publish_content_revision", sql)
        self.assertNotIn("adopt_content", sql)
        self.assertIn("PROVENANCE_CATALOG_MUST_REMAIN_UNCHANGED", sql)
        self.assertIn("PROVENANCE_WRONG_DATABASE_TARGET", sql)
        self.assertIn("PROVENANCE_TRANSCRIPT_CONFLICT", sql)
        self.assertTrue(sql.endswith("COMMIT;\n"))

    def test_out_of_range_page_rejected_and_source_pages_unverified(self):
        self.archive["questions"][0]["source_pages"] = [9999]
        with self.assertRaisesRegex(ValueError, "PAGE_OUTSIDE_VERIFIED_PDF"):
            self.bundle()
        self.archive["questions"][0]["source_pages"] = [3]
        meta = self.bundle()["content_revisions"][0]["generation_metadata"]
        self.assertEqual(meta["physical_pdf_pages"], [3])
        self.assertEqual(meta["physical_pdf_pages_status"], "provided_unverified")

    def test_nested_key_url_credentials_are_rejected(self):
        q = self.archive["questions"][0]
        exam = self.archive["exams"][q["exam"]]
        bundle = {
            "schema_version": "official-key-bundle-v1",
            "bundle_id": "synthetic-key",
            "exam_id": q["exam"],
            "exam_identity": exam["identity"],
            "exam_source": exam["source"],
            "key_source": {
                **exam["source"],
                "label": "Synthetic key",
                "url": "https://example.test/key.pdf?token=private",
            },
            "version": {"id": "final", "kind": "final", "supersedes": []},
            "entries": [
                {
                    "question_id": q["id"],
                    "printed_number": q["printed_number"],
                    "kind": q["kind"],
                    "question_sha256": flow.question_fingerprint(q, self.archive),
                    "answer": "C",
                    "evidence": {
                        "source_label": "Synthetic key",
                        "page": 1,
                        "snippet": "Synthetic C",
                    },
                }
            ],
        }
        with self.assertRaisesRegex(ValueError, "PUBLIC_HTTPS"):
            self.bundle(key_bundles=[bundle])
        bundle["key_source"]["url"] = "https://example.test/key.pdf?go=download"
        meta = self.bundle(key_bundles=[bundle])["content_revisions"][0][
            "generation_metadata"
        ]
        self.assertEqual(meta["workflow"]["official_key"]["answer"], "C")
        self.assertEqual(len(meta["official_key_sources"]), 1)

    def test_changed_inline_and_referenced_assets_are_rejected(self):
        asset = Path(self.tmp.name) / "figure.png"
        asset.write_bytes(b"synthetic figure")
        q = self.archive["questions"][0]
        ref = {"path": str(asset), "sha256": flow.p.file_hash(asset)}
        q["assets"] = [ref]
        self.bundle()
        asset.write_bytes(b"changed figure")
        with self.assertRaisesRegex(ValueError, "SOURCE_ASSET_CHANGED"):
            self.bundle()
        q["assets"] = []
        q["asset_ids"] = ["figure"]
        self.archive["assets"]["figure"] = ref
        with self.assertRaisesRegex(ValueError, "SOURCE_ASSET_CHANGED"):
            self.bundle()

    def test_assembly_claimed_hash_cannot_attach_changed_transcript(self):
        q = self.archive["questions"][0]
        wrong = copy.deepcopy(q)
        wrong["stem_markdown"] = "Foreign question"
        assembly = {
            "questions": [
                {
                    "question_id": flow.qid(q),
                    "question_sha256": flow.question_fingerprint(q, self.archive),
                    "transcript": wrong,
                    "status": "ready_for_editorial_review",
                    "holds": [],
                }
            ]
        }
        with self.assertRaisesRegex(ValueError, "ASSEMBLY_TRANSCRIPT_MISMATCH"):
            self.bundle(assemblies=[assembly])

    def test_source_packet_binds_pages_to_question_and_preserved_image(self):
        image = Path(self.tmp.name) / "page.png"
        image.write_bytes(b"synthetic page")
        q = self.archive["questions"][0]
        exam = self.archive["exams"][q["exam"]]
        packet = {
            "id": q["exam"] + ":unit-1",
            "source_pdf": exam["source"]["path"],
            "source_sha256": exam["source"]["sha256"],
            "question_kind": "CE",
            "owned_numbers": [1],
            "pages": [
                {
                    "page": 3,
                    "image_path": str(image),
                    "image_sha256": flow.p.file_hash(image),
                }
            ],
        }
        packet["packet_sha256"] = flow.p.digest(packet)
        path = Path(self.tmp.name) / "packet.json"
        path.write_text(json.dumps(packet))
        catalog = {
            q["exam"]: {
                "source_pdf_sha256": exam["source"]["sha256"],
                "question_pages": {q["id"]: [3]},
                "question_page_evidence": {
                    q["id"]: {
                        "kind": "source-packet",
                        "path": str(path),
                        "sha256": flow.p.file_hash(path),
                    }
                },
            }
        }
        meta = self.bundle(catalog=catalog)["content_revisions"][0][
            "generation_metadata"
        ]
        self.assertEqual(meta["physical_pdf_pages_status"], "source_packet_bound")
        image.write_bytes(b"changed render")
        with self.assertRaisesRegex(flow.p.PilotError, "RENDER_BYTES_CHANGED"):
            self.bundle(catalog=catalog)

    def test_public_pedagogy_is_preserved_and_legacy_prompt_stays_held(self):
        q = self.archive["questions"][0]
        packet = flow.seal(
            "blind_solver",
            q,
            self.archive,
            flow.source_context(self.archive, q),
            {},
            flow.SOLVER_PROMPT,
        )
        result = {
            "answer": "C",
            "steps": [
                {
                    "title": "Synthetic derivation",
                    "body_markdown": "$1=1$.",
                    "concepts": [],
                }
            ],
            "distractor_explanations": {},
            "uncertainties": [],
        }

        def row():
            output = {
                k: packet[k]
                for k in ("schema_version", "stage", "question_id", "packet_sha256")
            } | {"result": copy.deepcopy(result)}
            return {
                "question_id": flow.qid(q),
                "question_sha256": flow.question_fingerprint(q, self.archive),
                "transcript": copy.deepcopy(q),
                "status": "held",
                "holds": ["missing_classification"],
                "solution_status": "unreviewed",
                "official_key": None,
                "explanation": flow.render_steps(result["steps"]),
                "distractor_explanations": {},
                "blind_solver": {
                    "packet": copy.deepcopy(packet),
                    "output": output,
                    "output_sha256": flow.digest(output),
                    "execution": {
                        "executor": "direct",
                        "actor_claim": "synthetic author",
                        "identity_attestation": "coordinator_claim_only",
                        "platform_cost": "unknown",
                    },
                },
            }

        normal = self.bundle(assemblies=[{"questions": [row()]}])["content_revisions"][
            0
        ]["generation_metadata"]
        self.assertEqual(normal["enrichment"]["blind_solver"]["steps"], result["steps"])
        self.assertEqual(
            normal["enrichment"]["artifact_bindings"]["blind_solver"][
                "contract_validation"
            ],
            "current_contract_validated",
        )
        packet["prompt"] += "Historical prompt variant."
        packet["packet_sha256"] = flow.digest(
            {k: v for k, v in packet.items() if k != "packet_sha256"}
        )
        legacy = self.bundle(assemblies=[{"questions": [row()]}])["content_revisions"][
            0
        ]["generation_metadata"]
        self.assertEqual(legacy["workflow"]["status"], "held")
        self.assertIn(
            "blind_solver:historical_contract_not_revalidated",
            legacy["workflow"]["holds"],
        )
        self.assertEqual(legacy["enrichment"]["blind_solver"]["steps"], result["steps"])

    def test_ready_claim_without_required_artifacts_is_held(self):
        q = self.archive["questions"][0]
        assembly = {
            "questions": [
                {
                    "question_id": flow.qid(q),
                    "question_sha256": flow.question_fingerprint(q, self.archive),
                    "transcript": copy.deepcopy(q),
                    "status": "ready_for_editorial_review",
                    "solution_status": "reviewed",
                    "holds": [],
                    "official_key": None,
                }
            ]
        }
        meta = self.bundle(assemblies=[assembly])["content_revisions"][0][
            "generation_metadata"
        ]
        self.assertEqual(meta["workflow"]["status"], "held")
        self.assertEqual(
            meta["workflow"]["reported_status"], "ready_for_editorial_review"
        )
        self.assertEqual(meta["workflow"]["solution_status"], "missing")
        self.assertIn(
            "blind_solver:missing_required_artifact", meta["workflow"]["holds"]
        )

    def test_control_and_common_credential_query_urls_are_rejected(self):
        for url in [
            "https://example.test/a\n.pdf",
            "https://example.test/a\t.pdf",
            "https://example.test/key.pdf?api_key=synthetic",
            "https://example.test/key.pdf?apikey=synthetic",
            "https://example.test/key.pdf?access_key=synthetic",
            "https://example.test/key.pdf?auth=synthetic",
            "https://example.test/key.pdf?to%09ken=synthetic",
        ]:
            with self.subTest(url=url):
                with self.assertRaisesRegex(ValueError, "PUBLIC_HTTPS"):
                    provenance.public_url(url)

    def test_bundle_json_contains_exact_pdf_hash_and_source_identity(self):
        b = self.bundle()
        serialized = json.dumps(b)
        self.assertIn(
            self.archive["exams"]["test-2026-fisica"]["source"]["sha256"], serialized
        )
        self.assertTrue(
            b["content_items"][0]["source_identity"].startswith("transcribed-question:")
        )
        self.assertTrue(b["sources"][0]["source_key"].startswith("transcribed-exam:"))


if __name__ == "__main__":
    unittest.main()
