"""Editorial provenance consumer tests: real sealed overlays, no API or DB."""

import copy
import unittest
from unittest.mock import patch

import test_transcription_enrichment as fixtures
import transcription_editorial as editorial
import transcription_enrichment as flow
import transcription_keys as official
import transcription_provenance as provenance


class EditorialProvenanceTests(unittest.TestCase):
    def setUp(self):
        self.fixture = fixtures.EnrichmentTests()
        self.fixture.setUp()
        self.addCleanup(self.fixture.doCleanups)
        self.root, self.archive = self.fixture.root, self.fixture.archive
        pages = patch.object(provenance, "pdf_page_count", return_value=4)
        pages.start()
        self.addCleanup(pages.stop)
        self.fixture.solver["result"]["uncertainties"] = [
            "The supplied condition is explicit in the source.",
            "The displayed notation needs an explanatory note.",
        ]
        self.fixture.collect_solver()
        q = self.archive["questions"][0]
        exam = self.archive["exams"][q["exam"]]
        self.key_bundle = {
            "schema_version": "official-key-bundle-v1",
            "bundle_id": "synthetic-final-key",
            "exam_id": q["exam"],
            "exam_identity": exam["identity"],
            "exam_source": exam["source"],
            "key_source": {
                **exam["source"],
                "label": "Synthetic final key",
                "url": "https://example.test/synthetic-key.pdf",
            },
            "version": {"id": "synthetic-final", "kind": "final", "supersedes": []},
            "entries": [
                {
                    "question_id": q["id"],
                    "printed_number": q["printed_number"],
                    "kind": q["kind"],
                    "question_sha256": flow.question_fingerprint(q, self.archive),
                    "answer": "C",
                    "evidence": {
                        "source_label": "Synthetic final key",
                        "page": 1,
                        "snippet": "Synthetic 1 C",
                    },
                }
            ],
        }
        self.keys = official.reconcile(self.archive, [self.key_bundle])
        self.assertEqual(self.keys["questions"][0]["status"], "reconciled")
        self.base = flow.assemble(self.archive, self.keys, self.root)
        self.base_row = self.base["questions"][0]
        self.decision = {
            "number": 1,
            "disposition": "accept_existing_with_notes",
            "rationale": "The conditions are supplied explicitly; retain both explanations as notes.",
            "resolved_uncertainty_indexes": [0, 1],
            "remaining_blockers": [],
            "notes": ["Keep the explicit source convention beside the solution."],
        }

    def overlay(self, decision=None, review=True):
        revision_packet = editorial.plan_revision(
            self.archive, self.keys, self.base_row, decision or self.decision
        )
        revision = editorial.collect_revision(
            revision_packet,
            self.archive,
            self.keys,
            self.base_row,
            self.root,
            "editorial-author",
        )
        if review:
            packet = editorial.plan_review(
                self.archive, self.keys, self.base_row, revision
            )
            result = {
                "verdict": "pass",
                "checks": {
                    k: {
                        "verdict": "pass",
                        "evidence": "The synthetic source explicitly supplies x=1 and the transformation preserves its domain.",
                    }
                    for k in editorial.CHECKS
                },
                "findings": [],
                "uncertainty_adjudications": [
                    {
                        "index": i,
                        "verdict": "resolved",
                        "evidence": "This exact source condition is preserved in the editorial explanation.",
                    }
                    for i in [0, 1]
                ],
            }
            editorial.collect_review(
                packet,
                self.archive,
                self.keys,
                self.base_row,
                result,
                self.root,
                "independent-editorial-reviewer",
            )
        return editorial.assemble_overlay(self.archive, self.keys, self.base, self.root)

    def bundle(self, assembly, **kwargs):
        return provenance.provenance_bundle(
            [self.archive],
            assemblies=[assembly],
            key_bundles=[self.key_bundle],
            editorial_bases=[self.base],
            **kwargs,
        )

    def metadata(self, assembly):
        return self.bundle(assembly)["content_revisions"][0]["generation_metadata"]

    def test_accepted_notes_clear_only_adjudicated_solution_holds(self):
        original = copy.deepcopy(self.base)
        overlay = self.overlay()
        meta = self.metadata(overlay)
        e = meta["enrichment"]
        self.assertEqual(
            e["blind_solver"], self.base_row["blind_solver"]["output"]["result"]
        )
        self.assertEqual(len(e["blind_solver"]["uncertainties"]), 2)
        self.assertEqual(e["effective_solution"]["uncertainties"], [])
        self.assertNotIn("blind_solver:uncertainty", e["validation_holds"])
        self.assertNotIn(
            "solution_review:missing_required_artifact", e["validation_holds"]
        )
        self.assertIn("blind_solver:uncertainty", e["original_validation_holds"])
        self.assertIn("classification:missing_required_artifact", e["validation_holds"])
        self.assertEqual(meta["workflow"]["status"], "held")
        self.assertEqual(meta["workflow"]["solution_status"], "editorially_reviewed")
        self.assertEqual(e["effective_generation_mode"], "key_aware_editorial")
        self.assertFalse(e["answer_blind"])
        self.assertEqual(
            e["artifact_bindings"]["editorial_revision"]["execution_validation"],
            "direct_coordinator_claim_only",
        )
        self.assertEqual(
            e["artifact_bindings"]["editorial_review"]["executor"], "direct"
        )
        self.assertEqual(
            e["artifact_bindings"]["editorial_review"]["platform_cost"], "unknown"
        )
        self.assertEqual(len(e["editorial_review"]["uncertainty_adjudications"]), 2)
        self.assertEqual(self.base, original)

    def test_no_editorial_baseline_is_byte_stable(self):
        first = provenance.provenance_bundle(
            [self.archive], assemblies=[self.base], key_bundles=[self.key_bundle]
        )
        second = self.bundle(self.base)
        self.assertEqual(first, second)
        self.assertNotIn(
            "editorial_revision",
            first["content_revisions"][0]["generation_metadata"]["enrichment"],
        )

    def test_correction_preserves_original_answer_and_appends_same_item_revision(self):
        # Isolate a different original answer without overwriting the fixture
        # artifact or pretending the correction was another blind solve.
        wrong = copy.deepcopy(self.fixture.solver)
        wrong["result"]["answer"] = "E"
        self.root = self.root / "wrong-original"
        flow.collect(
            self.fixture.packet, self.archive, wrong, self.root, "original-author"
        )
        self.base = flow.assemble(self.archive, self.keys, self.root)
        self.base_row = self.base["questions"][0]
        original = provenance.provenance_bundle(
            [self.archive], assemblies=[self.base], key_bundles=[self.key_bundle]
        )
        decision = copy.deepcopy(self.decision)
        proposed = copy.deepcopy(self.base_row["blind_solver"]["output"]["result"])
        proposed["uncertainties"] = []
        proposed["answer"] = "C"
        proposed["steps"][0][
            "body_markdown"
        ] = "The independently corrected public derivation gives $x=1$."
        decision.update(disposition="correct_solution", proposed_solution=proposed)
        overlay = self.overlay(decision)
        revised = self.bundle(overlay)
        self.assertEqual(original["content_items"], revised["content_items"])
        self.assertEqual(original["sources"], revised["sources"])
        self.assertNotEqual(
            original["content_revisions"][0]["id"],
            revised["content_revisions"][0]["id"],
        )
        e = revised["content_revisions"][0]["generation_metadata"]["enrichment"]
        self.assertEqual(e["original_explanation"], self.base_row["explanation"])
        self.assertEqual(e["explanation"], flow.render_steps(proposed["steps"]))
        self.assertEqual(
            e["blind_solver"], self.base_row["blind_solver"]["output"]["result"]
        )
        self.assertEqual(e["effective_answer"], "C")
        self.assertEqual(e["blind_solver"]["answer"], "E")
        self.assertNotIn("blind_solver:key_disagreement", e["validation_holds"])

    def test_retained_scientific_hold_stays_blocking_after_a_review(self):
        decision = copy.deepcopy(self.decision)
        decision["disposition"] = "retain_hold"
        overlay = self.overlay(decision)
        meta = self.metadata(overlay)
        self.assertFalse(meta["enrichment"]["editorial_accepted"])
        self.assertEqual(meta["workflow"]["status"], "held")
        self.assertIn("editorial_retain_hold", meta["workflow"]["holds"])
        self.assertIn(
            "blind_solver:uncertainty", meta["enrichment"]["validation_holds"]
        )

    def test_missing_review_or_retain_hold_cannot_clear_native_uncertainty(self):
        overlay = self.overlay(review=False)
        e = self.metadata(overlay)["enrichment"]
        self.assertFalse(e["editorial_accepted"])
        self.assertIn("blind_solver:uncertainty", e["validation_holds"])
        self.assertIn("editorial_review_not_passed", e["validation_holds"])
        self.assertEqual(
            e["effective_solution"]["uncertainties"],
            self.fixture.solver["result"]["uncertainties"],
        )

    def test_editorial_overlay_requires_explicit_base_and_verified_key_snapshot(self):
        overlay = self.overlay()
        with self.assertRaisesRegex(ValueError, "AUTHORITATIVE_BASE_AND_KEYS_REQUIRED"):
            provenance.provenance_bundle(
                [self.archive], assemblies=[overlay], key_bundles=[self.key_bundle]
            )
        with self.assertRaisesRegex(ValueError, "AUTHORITATIVE_BASE_AND_KEYS_REQUIRED"):
            provenance.provenance_bundle(
                [self.archive], assemblies=[overlay], editorial_bases=[self.base]
            )

    def test_forged_effective_projection_fields_are_rejected(self):
        overlay = self.overlay()
        for field, value in (
            ("effective_answer", "E"),
            ("effective_explanation", "Forged explanation"),
            ("explanation", "Forged effective explanation"),
            ("effective_solution", {"answer": "E"}),
            ("editorial_notes", []),
            ("holds", []),
            ("editorial_accepted", False),
            ("answer_blind", True),
            ("base_row_sha256", "a" * 64),
        ):
            changed = copy.deepcopy(overlay)
            changed["questions"][0][field] = value
            with self.subTest(field=field):
                with self.assertRaises(ValueError):
                    self.bundle(changed)

    def test_self_review_and_missing_uncertainty_adjudication_are_rejected(self):
        overlay = self.overlay()
        changed = copy.deepcopy(overlay)
        changed["questions"][0]["editorial_review"]["execution"][
            "actor_claim"
        ] = "editorial-author"
        with self.assertRaises(ValueError):
            self.bundle(changed)
        changed = copy.deepcopy(overlay)
        artifact = changed["questions"][0]["editorial_review"]
        artifact["result"]["uncertainty_adjudications"].pop()
        artifact["output_sha256"] = flow.digest(artifact["result"])
        with self.assertRaisesRegex(ValueError, "COVERAGE"):
            self.bundle(changed)

    def test_changed_source_key_and_original_solver_cannot_rebind_editorial(self):
        overlay = self.overlay()
        row = overlay["questions"][0]
        q = self.archive["questions"][0]
        changed = copy.deepcopy(self.archive)
        changed["passages"]["p1"]["body_markdown"] += " Changed source."
        with self.assertRaises(ValueError):
            provenance.enrichment_snapshot(
                changed,
                changed["questions"][0],
                row,
                self.keys["questions"][0],
                self.base_row,
                self.keys,
            )
        changed_keys = copy.deepcopy(self.keys)
        changed_keys["questions"][0]["answer"] = "E"
        with self.assertRaises(ValueError):
            provenance.enrichment_snapshot(
                self.archive,
                q,
                row,
                changed_keys["questions"][0],
                self.base_row,
                changed_keys,
            )
        changed_base = copy.deepcopy(self.base)
        changed_base["questions"][0]["blind_solver"]["output"]["result"]["steps"][0][
            "body_markdown"
        ] += " Changed derivation."
        with self.assertRaises(ValueError):
            provenance.provenance_bundle(
                [self.archive],
                assemblies=[overlay],
                key_bundles=[self.key_bundle],
                editorial_bases=[changed_base],
            )

    def test_editorial_cannot_claim_native_claude_execution(self):
        overlay = self.overlay()
        changed = copy.deepcopy(overlay)
        changed["questions"][0]["editorial_revision"]["execution"].update(
            executor="api", identity_attestation="provider_response", platform_cost="0"
        )
        with self.assertRaisesRegex(ValueError, "OVERCLAIM"):
            self.bundle(changed)


if __name__ == "__main__":
    unittest.main()
