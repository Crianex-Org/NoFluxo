"""Consumer boundaries for explicit direct curation; synthetic offline fixtures."""

import copy
import unittest

import test_transcription_topic_curation as fixtures
import transcription_editorial as science
import transcription_provenance as provenance
import transcription_topic_curation as topic
import export_transcription_enrichment as export


class TopicConsumerTests(unittest.TestCase):
    def setUp(self):
        self.f = fixtures.TopicCurationTests()
        self.f.setUp()
        self.addCleanup(self.f.doCleanups)

    def snapshot(self, row, base=None, original=None, **overrides):
        values = {
            "editorial_base": original or self.f.row,
            "key_snapshot": self.f.keys,
            "topic_base": base or self.f.row,
            "topic_taxonomy": self.f.taxonomy,
        }
        values.update(overrides)
        return provenance.enrichment_snapshot(
            self.f.archive,
            self.f.archive["questions"][0],
            row,
            self.f.keys["questions"][0],
            **values,
        )

    def test_direct_mapping_cannot_manufacture_missing_native_classification(self):
        self.f.reviewed()
        row = self.f.overlay()
        result = self.snapshot(row)
        self.assertIsNone(result["classification"])
        self.assertIsNone(result["original_classification"])
        self.assertEqual(
            result["effective_classification"]["classification_method"],
            "direct_reviewed_curation",
        )
        self.assertIn(
            "classification:missing_required_artifact", result["validation_holds"]
        )
        self.assertEqual(result["classification_origin"], "direct_reviewed_curation")
        proof = result["artifact_bindings"]["topic_curation_review"]
        self.assertEqual(proof["execution_validation"], "direct_coordinator_claim_only")
        self.assertEqual(proof["platform_cost"], "unknown")
        self.assertEqual(self.f.row["classification"], row["classification"])

    def test_external_base_catalog_and_keys_are_required(self):
        self.f.reviewed()
        row = self.f.overlay()
        for field in ("topic_base", "topic_taxonomy", "key_snapshot"):
            with self.subTest(field=field):
                with self.assertRaisesRegex(
                    ValueError, "AUTHORITATIVE_BASE_AND_CATALOG"
                ):
                    self.snapshot(row, **{field: None})

    def test_provenance_rejects_forged_projection_or_detached_catalog(self):
        self.f.reviewed()
        row = self.f.overlay()
        altered = copy.deepcopy(row)
        altered["explanation"] += "\nUnreviewed change"
        with self.assertRaisesRegex(ValueError, "OVERLAY_CHANGED"):
            self.snapshot(altered)
        wrong = copy.deepcopy(self.f.taxonomy)
        wrong["topics"][0]["scope"] = ["Different subject"]
        with self.assertRaises(ValueError):
            self.snapshot(row, topic_taxonomy=wrong)

    def test_scientific_and_topic_layers_reconstruct_from_separate_original(self):
        original = copy.deepcopy(self.f.row)
        decision = {
            "number": 1,
            "disposition": "accept_existing_with_notes",
            "rationale": "The source condition is explicit and preserved.",
            "resolved_uncertainty_indexes": [],
            "remaining_blockers": [],
            "notes": ["Scope remains the source model."],
        }
        packet = science.plan_revision(self.f.archive, self.f.keys, original, decision)
        revision = science.collect_revision(
            packet, self.f.archive, self.f.keys, original, self.f.root, "science-author"
        )
        packet = science.plan_review(self.f.archive, self.f.keys, original, revision)
        result = {
            "verdict": "pass",
            "checks": {
                key: {
                    "verdict": "pass",
                    "evidence": "The exact source and derivation are consistent.",
                }
                for key in science.CHECKS
            },
            "findings": [],
            "uncertainty_adjudications": [],
        }
        review = science.collect_review(
            packet,
            self.f.archive,
            self.f.keys,
            original,
            result,
            self.f.root,
            "science-reviewer",
        )
        base = science._overlay_row(
            self.f.archive, self.f.keys, original, revision, review
        )
        proposal, review = self.f.reviewed(base=base, original=original)
        row = topic.validate_row_overlay(
            self.f.archive,
            self.f.keys,
            base,
            topic._overlay(
                self.f.archive,
                self.f.keys,
                base,
                self.f.taxonomy,
                None,
                original,
                proposal,
                review,
            ),
            self.f.taxonomy,
            original_base_row=original,
        )
        snapshot = self.snapshot(row, base, original)
        self.assertTrue(snapshot["editorial_accepted"])
        self.assertTrue(snapshot["topic_curation_accepted"])
        self.assertEqual(snapshot["effective_generation_mode"], "key_aware_editorial")
        self.assertEqual(snapshot["effective_explanation"], base["explanation"])
        self.assertEqual(row["blind_solver"], original["blind_solver"])
        with self.assertRaisesRegex(ValueError, "SEPARATE_ORIGINAL"):
            self.snapshot(row, base, original, editorial_base=None)

    def test_export_displays_direct_mapping_and_preserves_native_history(self):
        self.f.reviewed()
        row = self.f.overlay()
        rendered = export.enrichment_details(row)
        self.assertIn("Curadoria direta de conteúdo", rendered)
        self.assertIn("Histórico da classificação nativa Jev", rendered)
        self.assertIn("Study &gt; Physics &gt; Mechanics", rendered)
        self.assertIn("source_alignment", rendered)
        self.assertIn("Referências adjudicadas", rendered)
        self.assertIn("custo de plataforma desconhecido", rendered)

    def test_export_escapes_curation_notes_and_review_evidence(self):
        self.f.reviewed()
        row = self.f.overlay()
        row["topic_curation_proposal"]["result"]["notes"].append(
            "<script>bad()</script>"
        )
        row["topic_curation_review"]["result"]["findings"] = [
            "<img src=x onerror=bad()>"
        ]
        rendered = export.enrichment_details(row)
        self.assertNotIn("<script>", rendered)
        self.assertNotIn("<img src=x", rendered)
        self.assertIn("&lt;script&gt;", rendered)
        self.assertIn("&lt;img", rendered)


if __name__ == "__main__":
    unittest.main()
