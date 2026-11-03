"""Controller integration with synthetic vectors/native-shaped responses only.

No provider calls or real accuracy/usage claims. In particular, a JSON model name
does not establish Jev provenance, and an attempt ID does not prove ledger usage.
"""

import copy
import json
import unittest

import test_transcription_classification as fixtures
import test_transcription_enrichment as enrichment_fixtures
import transcription_enrichment as flow


class ClassificationIntegration(unittest.TestCase):
    def setUp(self):
        self.case = enrichment_fixtures.EnrichmentTests()
        self.case.setUp()
        self.addCleanup(self.case.doCleanups)
        self.root = self.case.root
        self.archive = self.case.archive
        self.question = self.case.question
        self.taxonomy_path = self.root / "taxonomy.json"
        flow.write_once(self.taxonomy_path, fixtures.taxonomy(3))

    def vectors(self):
        return [
            {
                "question_id": flow.qid(self.question),
                "question_sha256": flow.question_fingerprint(
                    self.question, self.archive
                ),
                "embedding": [1, 0, 0],
                "profile": fixtures.profile(),
            }
        ]

    def plan(self, vectors=None):
        result = flow.plan_classifications(
            self.archive,
            self.root,
            self.taxonomy_path,
            self.vectors() if vectors is None else vectors,
        )
        return flow.read(result["packets"][0])

    def collect_classification(self, packet=None, raw=None, execution=None):
        packet = packet or self.plan()
        raw = raw or fixtures.response(packet["inputs"]["jev_envelope"])
        return flow.collect(
            packet,
            self.archive,
            self.case.envelope(packet, {"provider_response": raw}),
            self.root,
            "synthetic-classifier",
            execution=execution,
        )

    def complete_pedagogy(self):
        packet, result = self.case.review()
        flow.collect(packet, self.archive, result, self.root, "reviewer-two")

    def assembled(self):
        return flow.assemble(self.archive, self.case.key_rows(), self.root)[
            "questions"
        ][0]

    def test_plan_collect_reparse_preserves_pinned_mapping(self):
        packet = self.plan()
        self.assertEqual(packet["stage"], "classification_jev")
        self.assertEqual(len(packet["inputs"]["jev_envelope"]["headmap"]), 3)
        self.collect_classification(packet)
        assembled = self.assembled()
        classification = assembled["classification"]["decision"]
        self.assertEqual(classification["status"], "mapped")
        self.assertEqual(len(classification["decisions"]), 3)
        self.assertEqual(
            classification["suggestions"][0]["ref"]["revision_id"], "revision-1"
        )
        self.assertFalse(assembled["classification"]["decision"]["ready"])

    def test_native_no_becomes_explicit_abstention_and_hold(self):
        packet = self.plan()
        self.collect_classification(
            packet, fixtures.response(packet["inputs"]["jev_envelope"], "NO")
        )
        assembled = self.assembled()
        self.assertEqual(assembled["classification"]["decision"]["status"], "abstained")
        self.assertIn("classification_abstained_or_provisional", assembled["holds"])

    def test_proposed_taxonomy_never_readies_complete_pedagogy(self):
        proposed = fixtures.taxonomy(3, "proposed")
        self.taxonomy_path.write_text(json.dumps(proposed))
        self.complete_pedagogy()
        self.collect_classification()
        assembled = self.assembled()
        self.assertTrue(assembled["classification"]["decision"]["provisional"])
        self.assertEqual(assembled["status"], "held")
        self.assertIn("classification_abstained_or_provisional", assembled["holds"])

    def test_changed_taxonomy_revision_invalidates_current_artifact(self):
        self.collect_classification()
        taxonomy = flow.read(self.taxonomy_path)
        taxonomy["topics"][0]["revision_id"] = "revision-2"
        self.taxonomy_path.write_text(json.dumps(taxonomy))
        self.assertEqual(
            flow.artifacts(self.root, self.archive, "classification_jev"), {}
        )
        self.assertIn("missing_top60_jev_classification", self.assembled()["holds"])

    def test_source_passage_change_invalidates_classification(self):
        self.collect_classification()
        self.archive["passages"]["p1"]["body_markdown"] += " New relevant premise."
        self.assertEqual(
            flow.artifacts(self.root, self.archive, "classification_jev"), {}
        )

    def test_foreign_or_missing_native_heads_rejected(self):
        packet = self.plan()
        raw = fixtures.response(packet["inputs"]["jev_envelope"])
        raw["answers"]["foreign_fit1"] = raw["answers"].pop("q0_fit1")
        with self.assertRaisesRegex(ValueError, "HEADSET"):
            self.collect_classification(packet, raw)

    def test_candidate_ref_substitution_even_resealed_rejected(self):
        packet = self.plan()
        packet["inputs"]["jev_envelope"]["candidates"][0]["ref"]["topic_id"] = "foreign"
        packet["packet_sha256"] = flow.digest(
            {k: v for k, v in packet.items() if k != "packet_sha256"}
        )
        with self.assertRaises(ValueError):
            flow.current_packet(packet, self.archive)

    def test_profile_space_mismatch_prevents_packet(self):
        vectors = self.vectors()
        vectors[0]["profile"]["dimensions"] = 1024
        with self.assertRaisesRegex(ValueError, "SPACE_MISMATCH"):
            self.plan(vectors)

    def test_stale_query_embedding_prevents_packet(self):
        vectors = self.vectors()
        vectors[0]["question_sha256"] = "a" * 64
        with self.assertRaisesRegex(ValueError, "STALE_QUERY_EMBEDDING"):
            self.plan(vectors)

    def test_missing_embedding_and_empty_scope_hold_before_native_request(self):
        plan = flow.plan_classifications(
            self.archive, self.root, self.taxonomy_path, []
        )
        self.assertEqual(plan["packets"], [])
        self.assertEqual(plan["held"][0]["reason"], "missing_query_embedding")
        self.taxonomy_path.write_text(json.dumps(fixtures.taxonomy(0)))
        plan = flow.plan_classifications(
            self.archive, self.root, self.taxonomy_path, self.vectors()
        )
        self.assertEqual(plan["packets"], [])
        self.assertEqual(plan["held"][0]["reason"], "no_catalog_candidates")

    def test_embedding_input_list_scope_and_source_only_question(self):
        self.question["official_key"] = "E"
        self.question["explanation"] = "SOLUTION_LEAK"
        inputs = flow.embedding_inputs(self.archive, fixtures.taxonomy(1))
        self.assertIn("physics", inputs["documents"][0]["input"])
        self.assertNotIn("SOLUTION_LEAK", inputs["queries"][0]["input"])
        self.assertNotIn("official_key", inputs["queries"][0]["input"])

    def test_resealed_solver_prompt_and_output_schema_injection_reject(self):
        for field, value in (
            ("prompt", flow.SOLVER_PROMPT + " Official key:C."),
            ("output_schema", "unversioned"),
            ("dependencies", {"answer_key": "C"}),
        ):
            packet = copy.deepcopy(self.case.packet)
            packet[field] = value
            packet["packet_sha256"] = flow.digest(
                {k: v for k, v in packet.items() if k != "packet_sha256"}
            )
            with self.subTest(field=field), self.assertRaises(ValueError):
                flow.current_packet(packet, self.archive)

    def test_mutated_render_resource_blocks_current_packet(self):
        path = self.root / "resource.png"
        path.write_bytes(b"original synthetic render")
        self.archive["exams"]["exam"]["source_resources"] = [
            {"path": str(path), "source_render_sha256": flow.p.file_hash(path)}
        ]
        packet = flow.seal(
            "blind_solver",
            self.question,
            self.archive,
            flow.source_context(self.archive, self.question),
            {},
            flow.SOLVER_PROMPT,
        )
        path.write_bytes(b"changed synthetic render")
        with self.assertRaisesRegex(ValueError, "RESOURCE_CHANGED"):
            flow.current_packet(packet, self.archive)

    def test_missing_execution_identity_cannot_bypass_independence(self):
        packet, result = self.case.review()
        with self.assertRaises(ValueError):
            flow.collect(
                packet,
                self.archive,
                result,
                self.root,
                "author-one",
                execution={"executor": "direct"},
            )

    def test_own_visual_regions_survive_classification_context(self):
        self.question["visual_regions"] = [{"page": 1, "bbox": [0, 0, 1, 1]}]
        context = flow.classification_context(self.archive, self.question)
        self.assertTrue(
            any(
                owner.get("visual_regions") == self.question["visual_regions"]
                for owner in context["shared_context"]
            )
        )

    def test_direct_model_literal_cannot_certify_native_provider_provenance(self):
        self.complete_pedagogy()
        try:
            self.collect_classification()
        except ValueError as error:
            self.assertRegex(
                str(error).lower(), "classification|provenance|execution|ledger"
            )
            return
        assembled = self.assembled()
        self.assertEqual(
            assembled["status"],
            "held",
            "A direct task returning a JSON model literal must not certify native Jev origin",
        )
        self.assertTrue(any("classification" in hold for hold in assembled["holds"]))

    def test_unknown_usage_and_unverified_attempt_id_cannot_ready_classification(self):
        self.complete_pedagogy()
        packet = self.plan()
        raw = fixtures.response(packet["inputs"]["jev_envelope"])
        raw.pop("usage")
        execution = {
            "executor": "api",
            "actor_claim": "synthetic-classifier",
            "identity_attestation": "provider_response",
            "platform_cost": "unknown",
            "evidence": {"attempt_id": "synthetic-unverified-no-ledger"},
        }
        try:
            self.collect_classification(packet, raw, execution)
        except ValueError as error:
            self.assertRegex(
                str(error).lower(), "classification|provenance|execution|ledger|usage"
            )
            return
        assembled = self.assembled()
        self.assertEqual(
            assembled["status"],
            "held",
            "Attempt ID without a verified ledger/body/usage receipt is insufficient",
        )
        self.assertTrue(any("classification" in hold for hold in assembled["holds"]))


if __name__ == "__main__":
    unittest.main()
