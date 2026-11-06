"""Offline editorial overlay tests. No provider, real key or live state."""

import copy
import unittest

import transcription_editorial as editorial
import transcription_enrichment as flow
import test_transcription_enrichment as fixtures


class EditorialTests(unittest.TestCase):
    def setUp(self):
        self.fixture = fixtures.EnrichmentTests()
        self.fixture.setUp()
        self.addCleanup(self.fixture.doCleanups)
        self.root, self.archive = self.fixture.root, self.fixture.archive
        self.fixture.solver["result"]["uncertainties"] = [
            "This is an explanatory note",
            "A supplied condition was explicitly used",
        ]
        self.fixture.collect_solver()
        self.keys = self.fixture.key_rows()
        self.base = flow.assemble(self.archive, self.keys, self.root)
        self.row = self.base["questions"][0]
        self.decision = {
            "number": 1,
            "disposition": "accept_existing_with_notes",
            "rationale": "Both flags restate explicit source conditions; they are not unresolved scientific claims.",
            "resolved_uncertainty_indexes": [0, 1],
            "remaining_blockers": [],
            "notes": ["Preserve the original conditions beside the explanation."],
        }

    def revision(self, decision=None, actor="editor-author"):
        packet = editorial.plan_revision(
            self.archive, self.keys, self.row, decision or self.decision, self.root
        )
        return editorial.collect_revision(
            packet, self.archive, self.keys, self.row, self.root, actor
        )

    def review_result(self):
        return {
            "verdict": "pass",
            "checks": {
                k: {
                    "verdict": "pass",
                    "evidence": "Specific source and derivation checked against x=1.",
                }
                for k in editorial.CHECKS
            },
            "findings": [],
            "uncertainty_adjudications": [
                {
                    "index": i,
                    "verdict": "resolved",
                    "evidence": "The source states this condition explicitly; it is retained as an editorial note.",
                }
                for i in range(2)
            ],
        }

    def reviewed(self, decision=None):
        revision = self.revision(decision)
        packet = editorial.plan_review(
            self.archive, self.keys, self.row, revision, self.root
        )
        review = editorial.collect_review(
            packet,
            self.archive,
            self.keys,
            self.row,
            self.review_result(),
            self.root,
            "independent-reviewer",
        )
        return revision, review

    def test_notes_need_fresh_independent_review_and_original_is_immutable(self):
        original = copy.deepcopy(self.base)
        self.revision()
        before = editorial.assemble_overlay(
            self.archive, self.keys, self.base, self.root
        )["questions"][0]
        self.assertIn("editorial_review_not_passed", before["holds"])
        self.assertIn("solver_uncertainty", before["holds"])
        self.assertEqual(
            before["effective_solution"]["uncertainties"],
            self.fixture.solver["result"]["uncertainties"],
        )
        self.reviewed()
        after = editorial.assemble_overlay(
            self.archive, self.keys, self.base, self.root
        )["questions"][0]
        self.assertNotIn("solver_uncertainty", after["holds"])
        self.assertNotIn("solution_review_not_passed", after["holds"])
        self.assertIn("missing_top60_jev_classification", after["holds"])
        self.assertEqual(after["effective_solution"]["uncertainties"], [])
        self.assertEqual(after["blind_solver"], self.row["blind_solver"])
        self.assertEqual(after["original_holds"], self.row["holds"])
        self.assertEqual(after["effective_generation_mode"], "key_aware_editorial")
        self.assertFalse(after["answer_blind"])
        self.assertEqual(
            after["editorial_revision"]["execution"]["platform_cost"], "unknown"
        )
        self.assertEqual(self.base, original)

    def test_original_diagnostic_pass_alone_is_not_editorial_review(self):
        self.revision()
        out = editorial.assemble_overlay(self.archive, self.keys, self.base, self.root)[
            "questions"
        ][0]
        self.assertEqual(out["status"], "held")
        self.assertIn("editorial_review_not_passed", out["holds"])

    def test_accept_existing_requires_every_original_uncertainty_index(self):
        for indexes in ([0], [0, 0], [0, 2], [True, 1]):
            decision = copy.deepcopy(self.decision)
            decision["resolved_uncertainty_indexes"] = indexes
            with self.assertRaises(ValueError):
                editorial.plan_revision(self.archive, self.keys, self.row, decision)

    def test_moved_notes_without_individual_adjudication_cannot_pass(self):
        revision = self.revision()
        packet = editorial.plan_review(self.archive, self.keys, self.row, revision)
        result = self.review_result()
        result["uncertainty_adjudications"].pop()
        with self.assertRaisesRegex(ValueError, "COVERAGE"):
            editorial.collect_review(
                packet, self.archive, self.keys, self.row, result, self.root, "reviewer"
            )

    def test_same_author_review_rejected_even_if_forged_artifact_written(self):
        revision = self.revision()
        packet = editorial.plan_review(self.archive, self.keys, self.row, revision)
        with self.assertRaisesRegex(ValueError, "CANNOT_REVIEW_SELF"):
            editorial.collect_review(
                packet,
                self.archive,
                self.keys,
                self.row,
                self.review_result(),
                self.root,
                "editor-author",
            )
        fake = {
            "packet": packet,
            "result": self.review_result(),
            "output_sha256": flow.digest(self.review_result()),
            "execution": copy.deepcopy(revision["execution"]),
        }
        flow.write_once(
            self.root / "editorial_results" / (packet["packet_sha256"] + ".json"), fake
        )
        out = editorial.assemble_overlay(self.archive, self.keys, self.base, self.root)[
            "questions"
        ][0]
        self.assertIn("editorial_same_author_and_reviewer", out["holds"])
        self.assertIn("solver_uncertainty", out["holds"])

    def test_real_remaining_uncertainty_and_blockers_stay_held(self):
        decision = copy.deepcopy(self.decision)
        decision.update(
            disposition="correct_solution",
            remaining_blockers=["Need a missing physical quantity"],
            proposed_solution=copy.deepcopy(self.fixture.solver["result"]),
        )
        self.reviewed(decision)
        out = editorial.assemble_overlay(self.archive, self.keys, self.base, self.root)[
            "questions"
        ][0]
        self.assertIn("editorial_remaining_blockers", out["holds"])
        self.assertEqual(out["effective_generation_mode"], "original_blind_solver")

    def test_retain_hold_cannot_be_cleared_by_a_pass(self):
        decision = copy.deepcopy(self.decision)
        decision["disposition"] = "retain_hold"
        self.reviewed(decision)
        out = editorial.assemble_overlay(self.archive, self.keys, self.base, self.root)[
            "questions"
        ][0]
        self.assertIn("editorial_retain_hold", out["holds"])

    def test_corrected_solution_uses_public_schema_and_must_match_key(self):
        decision = copy.deepcopy(self.decision)
        proposed = copy.deepcopy(self.fixture.solver["result"])
        proposed.update(answer="E", uncertainties=[])
        decision.update(disposition="correct_solution", proposed_solution=proposed)
        self.reviewed(decision)
        out = editorial.assemble_overlay(self.archive, self.keys, self.base, self.root)[
            "questions"
        ][0]
        self.assertIn("editorial_key_disagreement", out["holds"])
        self.assertEqual(out["effective_answer"], "C")

    def test_corrected_schema_unknown_fields_and_invalid_answer_rejected(self):
        for mutation in (
            lambda p: p.update(answer="Z"),
            lambda p: p.update(invented="extra"),
        ):
            decision = copy.deepcopy(self.decision)
            proposed = copy.deepcopy(self.fixture.solver["result"])
            mutation(proposed)
            decision.update(disposition="correct_solution", proposed_solution=proposed)
            with self.assertRaises(ValueError):
                editorial.plan_revision(self.archive, self.keys, self.row, decision)

    def test_stale_source_solver_and_key_reject_revision(self):
        packet = editorial.plan_revision(
            self.archive, self.keys, self.row, self.decision
        )
        altered = copy.deepcopy(self.archive)
        altered["passages"]["p1"]["body_markdown"] = "Changed source context"
        with self.assertRaises(ValueError):
            editorial.collect_revision(
                packet, altered, self.keys, self.row, self.root, "author"
            )
        changed = copy.deepcopy(self.row)
        changed["blind_solver"]["output"]["result"]["steps"][0][
            "body_markdown"
        ] = "Changed derivation"
        with self.assertRaises(ValueError):
            editorial.collect_revision(
                packet, self.archive, self.keys, changed, self.root, "author"
            )
        keys = copy.deepcopy(self.keys)
        keys["questions"][0]["answer"] = "E"
        with self.assertRaises(ValueError):
            editorial.collect_revision(
                packet, self.archive, keys, self.row, self.root, "author"
            )

    def test_bad_aggregate_and_bad_decision_rejected(self):
        decision = copy.deepcopy(self.decision)
        decision["disposition"] = "accept_all"
        with self.assertRaises(ValueError):
            editorial.plan_revision(self.archive, self.keys, self.row, decision)
        revision = self.revision()
        packet = editorial.plan_review(self.archive, self.keys, self.row, revision)
        result = self.review_result()
        result["checks"]["derivation"]["verdict"] = "fail"
        with self.assertRaisesRegex(ValueError, "CONTRADICTORY"):
            editorial.collect_review(
                packet, self.archive, self.keys, self.row, result, self.root, "reviewer"
            )

    def test_forged_base_ready_and_deleted_holds_do_not_make_overlay_ready(self):
        self.reviewed()
        fake = copy.deepcopy(self.base)
        fake["questions"][0].update(
            holds=[], status="ready_for_editorial_review", solution_status="reviewed"
        )
        out = editorial.assemble_overlay(self.archive, self.keys, fake, self.root)[
            "questions"
        ][0]
        self.assertEqual(out["status"], "held")
        self.assertIn("missing_top60_jev_classification", out["holds"])
        fake = copy.deepcopy(self.base)
        fake["questions"][0].update(holds=[], status="ready_for_editorial_review")
        # No editorial results available: original uncertainty is re-derived.
        out = editorial.assemble_overlay(
            self.archive, self.keys, fake, self.root / "empty"
        )["questions"][0]
        self.assertIn("solver_uncertainty", out["holds"])

    def test_claimed_native_editorial_identity_is_rejected(self):
        revision = self.revision()
        revision["execution"].update(
            executor="api", identity_attestation="provider_response", platform_cost="0"
        )
        with self.assertRaisesRegex(ValueError, "OVERCLAIM"):
            editorial.plan_review(self.archive, self.keys, self.row, revision)

    def test_revision_storage_is_immutable(self):
        revision = self.revision()
        self.assertEqual(self.revision(), revision)
        with self.assertRaisesRegex(ValueError, "IMMUTABLE"):
            self.revision(actor="different-author")

    def test_public_overlay_validator_reconstructs_without_work_path(self):
        self.reviewed()
        row = editorial.assemble_overlay(self.archive, self.keys, self.base, self.root)[
            "questions"
        ][0]
        self.assertEqual(
            editorial.validate_row_overlay(self.archive, self.keys, self.row, row), row
        )
        for field, value in (
            ("holds", []),
            ("status", "ready_for_editorial_review"),
            ("effective_answer", "E"),
            ("explanation", "Forged display"),
            ("distractor_explanations", {"A": "invented"}),
            ("answer_blind", True),
        ):
            forged = copy.deepcopy(row)
            forged[field] = value
            with self.assertRaisesRegex(ValueError, "PROJECTION_CHANGED"):
                editorial.validate_row_overlay(
                    self.archive, self.keys, self.row, forged
                )

    def test_no_revision_keeps_authoritative_base_row_unchanged(self):
        row = editorial.assemble_overlay(self.archive, self.keys, self.base, self.root)[
            "questions"
        ][0]
        self.assertEqual(row, self.row)
        self.assertEqual(
            editorial.validate_row_overlay(self.archive, self.keys, self.row, row),
            self.row,
        )
        self.assertNotIn("editorial_revision", row)

    def test_corrected_public_projection_and_original_explanation_are_separate(self):
        decision = copy.deepcopy(self.decision)
        solution = copy.deepcopy(self.fixture.solver["result"])
        solution["uncertainties"] = []
        solution["steps"][0][
            "body_markdown"
        ] = "Corrected public calculation: $x=1$ with the explicitly supplied domain."
        decision.update(disposition="correct_solution", proposed_solution=solution)
        self.reviewed(decision)
        row = editorial.assemble_overlay(self.archive, self.keys, self.base, self.root)[
            "questions"
        ][0]
        self.assertTrue(row["editorial_accepted"])
        self.assertEqual(row["effective_solution"], solution)
        self.assertEqual(row["explanation"], flow.render_steps(solution["steps"]))
        self.assertEqual(row["effective_explanation"], row["explanation"])
        self.assertEqual(row["original_explanation"], self.row["explanation"])
        self.assertEqual(row["blind_solver"], self.row["blind_solver"])
        self.assertEqual(
            editorial.validate_row_overlay(self.archive, self.keys, self.row, row), row
        )

    def test_review_adjudicated_genuine_uncertainty_keeps_all_science_holds(self):
        revision = self.revision()
        packet = editorial.plan_review(self.archive, self.keys, self.row, revision)
        result = self.review_result()
        result["uncertainty_adjudications"][0]["verdict"] = "blocker"
        result["verdict"] = "fail"
        result["findings"] = ["The condition is not actually present in source."]
        editorial.collect_review(
            packet,
            self.archive,
            self.keys,
            self.row,
            result,
            self.root,
            "independent-reviewer",
        )
        row = editorial.assemble_overlay(self.archive, self.keys, self.base, self.root)[
            "questions"
        ][0]
        self.assertIn("editorial_review_not_passed", row["holds"])
        self.assertIn("solver_uncertainty", row["holds"])
        self.assertFalse(row["editorial_accepted"])
        self.assertEqual(row["editorial_notes"], [])

    def test_forged_base_explanation_or_nested_overlay_cannot_be_authority(self):
        forged = copy.deepcopy(self.row)
        forged["explanation"] = "Unbound public rewrite"
        with self.assertRaisesRegex(ValueError, "BASE_SOLUTION_PROJECTION"):
            editorial.plan_revision(self.archive, self.keys, forged, self.decision)
        self.reviewed()
        row = editorial.assemble_overlay(self.archive, self.keys, self.base, self.root)[
            "questions"
        ][0]
        with self.assertRaisesRegex(ValueError, "ORIGINAL_ASSEMBLY"):
            editorial.validate_row_overlay(self.archive, self.keys, row, row)


if __name__ == "__main__":
    unittest.main()
