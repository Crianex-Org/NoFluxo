"""Whole-controller API/direct parity with mocked HTTP; no real provider calls."""

import copy
import json
import unittest
from unittest.mock import patch

import transcription_enrichment as flow
import transcription_stage_transport as transport
import transcription_embeddings as embeddings
import test_transcription_enrichment as fixture_module
from test_transcription_classification import taxonomy, profile, response


class ControllerTransportTests(unittest.TestCase):
    def setUp(self):
        fixture = fixture_module.EnrichmentTests()
        fixture.setUp()
        self.addCleanup(fixture.doCleanups)
        self.root, self.archive, self.packet, self.solver = (
            fixture.root,
            fixture.archive,
            fixture.packet,
            fixture.solver,
        )
        self.ledger = self.root / "budget.sqlite"
        journal = flow.p.Ledger(self.ledger)
        journal.db.close()

    def native_solver(self):
        return {
            "id": "synthetic-msg",
            "model": transport.CLAUDE_POLICY["model"],
            "stop_reason": "end_turn",
            "content": [{"type": "text", "text": json.dumps(self.solver)}],
            "usage": {
                "input_tokens": 50,
                "output_tokens": 90,
                "service_tier": "standard",
                "inference_geo": "global",
                "speed": "standard",
                "cache_creation_input_tokens": 0,
                "cache_read_input_tokens": 0,
            },
        }

    def test_real_controller_dispatch_collect_and_network_free_recovery(self):
        with patch.object(
            transport, "_key", return_value="synthetic-key"
        ), patch.object(
            transport, "send", return_value=json.dumps(self.native_solver()).encode()
        ) as send:
            artifact = flow.run_api(
                self.packet,
                self.archive,
                self.root,
                self.ledger,
                "synthetic-solver",
                "/unused",
                transport.CLAUDE_POLICY,
            )
            self.assertEqual(send.call_count, 1)
        self.assertEqual(artifact["output"], self.solver)
        self.assertEqual(artifact["execution"]["executor"], "api")
        with patch.object(
            transport, "send", side_effect=AssertionError("recovery must not send")
        ), patch.object(
            transport, "_key", side_effect=AssertionError("recovery must not read keys")
        ):
            recovered = flow.run_api(
                self.packet,
                self.archive,
                self.root,
                self.ledger,
                "synthetic-solver",
                None,
                transport.CLAUDE_POLICY,
                recover=True,
            )
        self.assertEqual(recovered, artifact)

    def test_native_jev_result_is_bound_to_actual_shared_transport_record(self):
        snapshot = taxonomy(3)
        file = self.root / "taxonomy.json"
        file.write_text(json.dumps(snapshot))
        q = self.archive["questions"][0]
        vectors = [
            {
                "question_id": flow.qid(q),
                "question_sha256": flow.question_fingerprint(q, self.archive),
                "embedding": [1, 0, 0],
                "profile": profile(),
            }
        ]
        plan = flow.plan_classifications(self.archive, self.root, file, vectors)
        packet = flow.read(plan["packets"][0])
        native = response(packet["inputs"]["jev_envelope"])
        policy = {
            "provider": "jev",
            "model": "jev-1.14.0",
            "max_input_tokens": 1000,
            "max_output_tokens": 10,
            "input_nanousd_per_token": 1000,
            "output_nanousd_per_token": 1000,
            "verified_at": "2026-11-02",
            "pricing_source": "https://synthetic.example/pricing",
        }
        with patch.object(
            transport,
            "send",
            side_effect=AssertionError("unverified embeddings must not dispatch"),
        ):
            with self.assertRaisesRegex(ValueError, "NATIVE_EMBEDDING_EVIDENCE"):
                flow.run_api(
                    packet,
                    self.archive,
                    self.root,
                    self.ledger,
                    "refused-jev",
                    "/unused",
                    policy,
                )
        with patch.object(
            embeddings, "verify_evidence", return_value=True
        ), patch.object(transport, "_key", return_value="synthetic-key"), patch.object(
            transport, "send", return_value=json.dumps(native).encode()
        ):
            artifact = flow.run_api(
                packet,
                self.archive,
                self.root,
                self.ledger,
                "synthetic-jev",
                "/unused",
                policy,
            )
        self.assertTrue(flow.verified_native_jev_execution(artifact))
        tampered = copy.deepcopy(artifact)
        tampered["output"]["result"]["provider_response"]["answers"]["q0_fit1"][
            "choice"
        ] = "NO"
        self.assertFalse(flow.verified_native_jev_execution(tampered))


if __name__ == "__main__":
    unittest.main()
