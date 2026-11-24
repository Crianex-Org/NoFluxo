"""Offline direct curation contract tests; no providers or live database writes."""

import copy
import unittest
from unittest import mock

import transcription_enrichment as flow
import transcription_editorial as science
import transcription_topic_curation as topic
import test_transcription_enrichment as fixtures


class TopicCurationTests(unittest.TestCase):
    def setUp(self):
        self.fixture = fixtures.EnrichmentTests()
        self.fixture.setUp()
        self.addCleanup(self.fixture.doCleanups)
        self.archive, self.root = self.fixture.archive, self.fixture.root
        packet, result = self.fixture.review()
        flow.collect(
            packet, self.archive, result, self.root, "original-independent-reviewer"
        )
        self.keys = self.fixture.key_rows()
        self.base = flow.assemble(self.archive, self.keys, self.root)
        self.row = self.base["questions"][0]
        # A conservative original abstention marker may accompany a missing-native
        # branch. Curation must clear ONLY this marker, never fabricate that proof.
        self.row["holds"].append("classification_abstained_or_provisional")
        self.taxonomy = {
            "release_id": "catalog-original",
            "status": "approved",
            "embedding_profile": {
                "document_model": "voyage-4-large",
                "query_model": "voyage-4-lite",
                "dimensions": 1024,
            },
            "topics": [
                {
                    "topic_id": "mechanics",
                    "revision_id": "r1",
                    "category_id": "physics",
                    "title": "Mechanics",
                    "path": "Study > Physics > Mechanics",
                    "scope": ["Motion and forces"],
                    "objective_keys": ["source:motion"],
                    "embedding": None,
                }
            ],
        }
        self.ref = {
            "topic_id": "mechanics",
            "revision_id": "r1",
            "category_id": "physics",
            "taxonomy_release_id": "catalog-original",
            "objective_keys": ["source:motion"],
        }
        self.proposal = {
            "question_id": self.row["question_id"],
            "disposition": "map",
            "rationale": "The original statement requires the specified mechanics condition.",
            "selections": [
                {
                    "ref": copy.deepcopy(self.ref),
                    "rationale": "Scope explicitly covers this statement.",
                    "source_evidence": ["Original source statement and x=1 condition."],
                }
            ],
            "notes": [],
        }

    def proposal_artifact(
        self,
        proposal=None,
        base=None,
        additions=None,
        original=None,
        actor="direct-topic-author",
    ):
        base = base or self.row
        packet = topic.plan_proposal(
            self.archive,
            self.keys,
            base,
            self.taxonomy,
            proposal or self.proposal,
            additions,
            self.root,
            original,
        )
        return topic.collect_proposal(
            packet,
            self.archive,
            self.keys,
            base,
            self.taxonomy,
            self.root,
            actor,
            additions,
            original,
        )

    def review_result(self, artifact):
        return {
            "verdict": "pass",
            "checks": {
                k: {
                    "verdict": "pass",
                    "evidence": "Specific source scope and exact frozen reference verified.",
                }
                for k in topic.CHECKS
            },
            "topic_reviews": [
                {
                    "ref_sha256": flow.digest(s["ref"]),
                    "verdict": "pass",
                    "evidence": "This exact topic includes the source condition and no invented provider score.",
                }
                for s in artifact["packet"]["inputs"]["selected_topics"]
            ],
            "findings": [],
        }

    def reviewed(self, proposal=None, base=None, additions=None, original=None):
        base = base or self.row
        artifact = self.proposal_artifact(proposal, base, additions, original)
        packet = topic.plan_review(
            self.archive,
            self.keys,
            base,
            self.taxonomy,
            artifact,
            additions,
            self.root,
            original,
        )
        result = self.review_result(artifact)
        review = topic.collect_review(
            packet,
            self.archive,
            self.keys,
            base,
            self.taxonomy,
            result,
            self.root,
            "independent-topic-reviewer",
            additions,
            original,
        )
        return artifact, review

    def overlay(self, additions=None):
        return topic.assemble_overlay(
            self.archive, self.keys, self.base, self.taxonomy, self.root, additions
        )["questions"][0]

    def additions(self):
        return {
            "base_taxonomy_sha256": flow.digest(self.taxonomy),
            "base_release_id": "catalog-original",
            "local_release_id": "local-leaf-release",
            "topics": [
                {
                    "topic_id": "local-specialty",
                    "revision_id": "lr1",
                    "category_id": "physics",
                    "title": "Source-specific condition",
                    "path": "Study > Physics > Source-specific condition",
                    "scope": ["A scope explicitly required by this source question."],
                    "objective_keys": ["manual-source:fixture1"],
                    "parent_topic_id": None,
                    "source_question_ids": [self.row["question_id"]],
                    "rationale": "Existing scope is insufficient; the original source explicitly requires this condition.",
                }
            ],
        }

    def test_independent_curation_clears_only_abstention_and_preserves_native_history(
        self,
    ):
        before = copy.deepcopy(self.base)
        self.reviewed()
        row = self.overlay()
        self.assertTrue(row["topic_curation_accepted"])
        self.assertNotIn("classification_abstained_or_provisional", row["holds"])
        self.assertIn("missing_top60_jev_classification", row["holds"])
        self.assertEqual(row["status"], "held")
        self.assertEqual(row["classification"], self.row["classification"])
        self.assertEqual(row["original_classification"], self.row["classification"])
        self.assertEqual(row["blind_solver"], self.row["blind_solver"])
        self.assertEqual(row["explanation"], self.row["explanation"])
        self.assertEqual(row["original_holds"], self.row["holds"])
        self.assertEqual(row["classification_origin"], "direct_reviewed_curation")
        self.assertFalse(
            row["effective_classification"]["production_taxonomy_published"]
        )
        self.assertFalse(row["effective_classification"]["publication_authorized"])
        self.assertEqual(self.base, before)
        self.assertEqual(
            topic.validate_row_overlay(
                self.archive, self.keys, self.row, row, self.taxonomy
            ),
            row,
        )

    def test_no_proposal_preserves_authoritative_rows_exactly(self):
        row = self.overlay()
        self.assertEqual(row, self.row)
        self.assertNotIn("effective_classification", row)

    def test_author_proposal_alone_cannot_clear_abstention(self):
        self.proposal_artifact()
        row = self.overlay()
        self.assertIn("classification_abstained_or_provisional", row["holds"])
        self.assertIn("topic_curation_review_not_passed", row["holds"])
        self.assertFalse(row["topic_curation_accepted"])

    def test_same_actor_and_forged_review_remain_held(self):
        proposal = self.proposal_artifact()
        packet = topic.plan_review(
            self.archive, self.keys, self.row, self.taxonomy, proposal
        )
        result = self.review_result(proposal)
        with self.assertRaisesRegex(ValueError, "CANNOT_REVIEW_SELF"):
            topic.collect_review(
                packet,
                self.archive,
                self.keys,
                self.row,
                self.taxonomy,
                result,
                self.root,
                "direct-topic-author",
            )
        fake = {
            "packet": packet,
            "result": result,
            "output_sha256": flow.digest(result),
            "execution": copy.deepcopy(proposal["execution"]),
        }
        flow.write_once(
            self.root / "topic_curation_results" / (packet["packet_sha256"] + ".json"),
            fake,
        )
        row = self.overlay()
        self.assertIn("topic_curation_same_author_and_reviewer", row["holds"])
        self.assertIn("classification_abstained_or_provisional", row["holds"])

    def test_per_reference_review_and_aggregate_are_exact(self):
        proposal = self.proposal_artifact()
        packet = topic.plan_review(
            self.archive, self.keys, self.row, self.taxonomy, proposal
        )
        for modify in (
            lambda r: r.update(topic_reviews=[]),
            lambda r: r["topic_reviews"][0].update(ref_sha256="foreign"),
            lambda r: r["checks"]["topic_scope"].update(verdict="fail"),
        ):
            result = self.review_result(proposal)
            modify(result)
            with self.assertRaises(ValueError):
                topic.collect_review(
                    packet,
                    self.archive,
                    self.keys,
                    self.row,
                    self.taxonomy,
                    result,
                    self.root,
                    "reviewer",
                )

    def test_new_local_leaf_is_source_grounded_and_remains_unpublished(self):
        additions = self.additions()
        proposal = copy.deepcopy(self.proposal)
        item = additions["topics"][0]
        proposal["selections"][0]["ref"] = {
            k: copy.deepcopy(item[k])
            for k in ("topic_id", "revision_id", "category_id", "objective_keys")
        }
        proposal["selections"][0]["ref"]["taxonomy_release_id"] = "local-leaf-release"
        self.reviewed(proposal, additions=additions)
        row = self.overlay(additions)
        selected = row["effective_classification"]["selected_topics"][0]
        self.assertEqual(selected["origin"], "new_local_leaf")
        self.assertNotIn("embedding", selected["topic"])
        self.assertEqual(len(self.taxonomy["topics"]), 1)
        self.assertEqual(
            topic.validate_row_overlay(
                self.archive, self.keys, self.row, row, self.taxonomy, additions
            ),
            row,
        )

    def test_new_leaf_cannot_mutate_original_release_or_fake_embedding(self):
        for mutate in (
            lambda a: a.update(local_release_id="catalog-original"),
            lambda a: a["topics"][0].update(topic_id="mechanics"),
            lambda a: a["topics"][0].update(embedding=[1, 0]),
        ):
            additions = self.additions()
            mutate(additions)
            with self.assertRaises(ValueError):
                topic.plan_proposal(
                    self.archive,
                    self.keys,
                    self.row,
                    self.taxonomy,
                    self.proposal,
                    additions,
                )

    def test_new_leaf_revision_cannot_collide_with_existing_snapshot(self):
        additions = self.additions()
        additions["topics"][0]["revision_id"] = self.taxonomy["topics"][0][
            "revision_id"
        ]
        with self.assertRaisesRegex(ValueError, "LOCAL_TOPIC_REVISION_COLLISION"):
            topic.plan_proposal(
                self.archive,
                self.keys,
                self.row,
                self.taxonomy,
                self.proposal,
                additions,
            )

    def test_new_local_leaves_cannot_share_global_revision_identity(self):
        additions = self.additions()
        duplicate = copy.deepcopy(additions["topics"][0])
        duplicate["topic_id"] = "second-distinct-local-topic"
        additions["topics"].append(duplicate)
        with self.assertRaisesRegex(ValueError, "LOCAL_TOPIC_REVISION_COLLISION"):
            topic.plan_proposal(
                self.archive,
                self.keys,
                self.row,
                self.taxonomy,
                self.proposal,
                additions,
            )

    def test_shared_cross_exam_leaf_requires_current_source_without_claiming_foreign_verification(
        self,
    ):
        additions = self.additions()
        additions["topics"][0]["source_question_ids"].append(
            "different-exam:objective-52"
        )
        proposal = copy.deepcopy(self.proposal)
        item = additions["topics"][0]
        proposal["selections"][0]["ref"] = {
            k: copy.deepcopy(item[k])
            for k in ("topic_id", "revision_id", "category_id", "objective_keys")
        }
        proposal["selections"][0]["ref"]["taxonomy_release_id"] = "local-leaf-release"
        packet = topic.plan_proposal(
            self.archive, self.keys, self.row, self.taxonomy, proposal, additions
        )
        self.assertEqual(
            packet["inputs"]["selected_topics"][0]["topic"]["source_question_ids"],
            item["source_question_ids"],
        )
        additions["topics"][0]["source_question_ids"] = ["different-exam:objective-52"]
        with self.assertRaisesRegex(ValueError, "NOT_GROUNDED_IN_THIS_QUESTION"):
            topic.plan_proposal(
                self.archive, self.keys, self.row, self.taxonomy, proposal, additions
            )

    def test_native_catalog_definitions_are_frozen_even_for_fresh_proposals(self):
        native = copy.deepcopy(self.taxonomy)
        native["topics"][0]["embedding"] = [1, 0]
        path = self.root / "native-taxonomy.json"
        flow.write_once(path, native)
        row = copy.deepcopy(self.row)
        row["classification"] = {
            "packet": {
                "inputs": {
                    "taxonomy_path": str(path),
                    "taxonomy_sha256": flow.digest(native),
                }
            }
        }
        self.assertEqual(
            topic._bind_native_catalog(row, self.taxonomy), flow.digest(native)
        )
        context = (None, {"source": "frozen"}, {"answer": "C"}, {})
        with mock.patch.object(topic, "_base", return_value=context):
            topic.plan_proposal(
                self.archive, self.keys, row, self.taxonomy, self.proposal
            )
            for field, value in (
                ("title", "Same ID with invented title"),
                ("scope", ["Changed meaning"]),
                ("path", "Changed > Path"),
                ("revision_id", "rewritten-r1"),
            ):
                changed = copy.deepcopy(self.taxonomy)
                changed["topics"][0][field] = value
                with self.assertRaisesRegex(ValueError, "NOT_NATIVE_SNAPSHOT"):
                    topic.plan_proposal(
                        self.archive, self.keys, row, changed, self.proposal
                    )
        changed = copy.deepcopy(self.taxonomy)
        changed["topics"][0]["embedding"] = [0, 1]
        with self.assertRaisesRegex(ValueError, "VECTOR_CHANGED"):
            topic._bind_native_catalog(row, changed)
        row["classification"]["packet"]["inputs"]["taxonomy_sha256"] = "0" * 64
        with self.assertRaisesRegex(ValueError, "STALE_NATIVE"):
            topic._bind_native_catalog(row, self.taxonomy)

    def test_ref_revision_category_objectives_and_scores_are_not_invented(self):
        for change in (
            {"revision_id": "other"},
            {"category_id": "other"},
            {"objective_keys": ["invented"]},
            {"score": 0.99},
        ):
            proposal = copy.deepcopy(self.proposal)
            proposal["selections"][0]["ref"].update(change)
            with self.assertRaises(ValueError):
                topic.plan_proposal(
                    self.archive, self.keys, self.row, self.taxonomy, proposal
                )

    def test_stale_base_key_source_and_catalog_reject_sealed_proposal(self):
        packet = topic.plan_proposal(
            self.archive, self.keys, self.row, self.taxonomy, self.proposal
        )
        row = copy.deepcopy(self.row)
        row["holds"].append("source_requires_review")
        with self.assertRaises(ValueError):
            topic.collect_proposal(
                packet, self.archive, self.keys, row, self.taxonomy, self.root, "author"
            )
        taxonomy = copy.deepcopy(self.taxonomy)
        taxonomy["topics"][0]["scope"] = ["Changed scope"]
        with self.assertRaises(ValueError):
            topic.collect_proposal(
                packet, self.archive, self.keys, self.row, taxonomy, self.root, "author"
            )
        keys = copy.deepcopy(self.keys)
        keys["questions"][0]["answer"] = "E"
        with self.assertRaises(ValueError):
            topic.collect_proposal(
                packet, self.archive, keys, self.row, self.taxonomy, self.root, "author"
            )
        archive = copy.deepcopy(self.archive)
        archive["passages"]["p1"]["body_markdown"] = "Changed shared source"
        with self.assertRaises(ValueError):
            topic.collect_proposal(
                packet, archive, self.keys, self.row, self.taxonomy, self.root, "author"
            )

    def test_deleted_base_holds_cannot_bypass_missing_provider_evidence(self):
        forged = copy.deepcopy(self.row)
        forged.update(holds=[], status="ready_for_editorial_review")
        with self.assertRaises(ValueError):
            topic.plan_proposal(
                self.archive, self.keys, forged, self.taxonomy, self.proposal
            )

    def test_full_overlay_validator_rejects_changed_status_effective_ref_or_science(
        self,
    ):
        self.reviewed()
        row = self.overlay()
        for change in (
            {"holds": []},
            {"status": "ready_for_editorial_review"},
            {"explanation": "Unreviewed rewrite"},
            {"original_classification": {"model": "fake-Jev"}},
            {"topic_curation_accepted": False},
        ):
            forged = copy.deepcopy(row)
            forged.update(change)
            with self.assertRaisesRegex(ValueError, "OVERLAY_CHANGED"):
                topic.validate_row_overlay(
                    self.archive, self.keys, self.row, forged, self.taxonomy
                )
        forged = copy.deepcopy(row)
        forged["effective_classification"]["selected_topics"][0]["ref"][
            "revision_id"
        ] = "other"
        with self.assertRaisesRegex(ValueError, "OVERLAY_CHANGED"):
            topic.validate_row_overlay(
                self.archive, self.keys, self.row, forged, self.taxonomy
            )

    def test_provider_and_scientific_holds_are_not_classification_abstention(self):
        for hold in (
            "classification_provider_evidence_unverified",
            "embedding_provider_evidence_unverified",
            "solver_uncertainty",
            "source_review_failed",
            "official_key:conflict_review",
        ):
            self.row["holds"].append(hold)
        self.reviewed()
        row = self.overlay()
        for hold in self.row["holds"]:
            if hold != "classification_abstained_or_provisional":
                self.assertIn(hold, row["holds"])

    def test_claiming_native_execution_or_zero_direct_cost_is_rejected(self):
        proposal = self.proposal_artifact()
        proposal["execution"].update(platform_cost="0")
        with self.assertRaisesRegex(ValueError, "OVERCLAIM"):
            topic.plan_review(
                self.archive, self.keys, self.row, self.taxonomy, proposal
            )

    def test_scientific_editorial_base_requires_separate_original_and_is_preserved(
        self,
    ):
        decision = {
            "number": 1,
            "disposition": "correct_solution",
            "rationale": "A clarified public derivation is needed.",
            "resolved_uncertainty_indexes": [],
            "remaining_blockers": [],
            "notes": [],
            "proposed_solution": copy.deepcopy(self.fixture.solver["result"]),
        }
        decision["proposed_solution"]["steps"][0][
            "body_markdown"
        ] = "Clarified public condition $x=1$."
        revision_packet = science.plan_revision(
            self.archive, self.keys, self.row, decision
        )
        revision = science.collect_revision(
            revision_packet,
            self.archive,
            self.keys,
            self.row,
            self.root,
            "science-author",
        )
        review_packet = science.plan_review(self.archive, self.keys, self.row, revision)
        result = {
            "verdict": "pass",
            "checks": {
                k: {
                    "verdict": "pass",
                    "evidence": "Specific x=1 public derivation checked.",
                }
                for k in science.CHECKS
            },
            "findings": [],
            "uncertainty_adjudications": [],
        }
        science.collect_review(
            review_packet,
            self.archive,
            self.keys,
            self.row,
            result,
            self.root,
            "science-reviewer",
        )
        base = science.assemble_overlay(self.archive, self.keys, self.base, self.root)[
            "questions"
        ][0]
        with self.assertRaisesRegex(ValueError, "SEPARATE_ORIGINAL"):
            topic.plan_proposal(
                self.archive, self.keys, base, self.taxonomy, self.proposal
            )
        self.reviewed(base=base, original=self.row)
        overlay = topic.assemble_overlay(
            self.archive,
            self.keys,
            {"questions": [base]},
            self.taxonomy,
            self.root,
            original_bases={base["question_id"]: self.row},
        )["questions"][0]
        self.assertEqual(overlay["editorial_revision"], base["editorial_revision"])
        self.assertEqual(overlay["original_holds"], base["original_holds"])
        self.assertEqual(overlay["explanation"], base["explanation"])
        self.assertEqual(overlay["effective_solution"], base["effective_solution"])
        self.assertEqual(
            topic.validate_row_overlay(
                self.archive,
                self.keys,
                base,
                overlay,
                self.taxonomy,
                original_base_row=self.row,
            ),
            overlay,
        )


if __name__ == "__main__":
    unittest.main()
