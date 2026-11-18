"""Offline synthetic Voyage response/journal proofs; no provider or key access."""

import copy
from contextlib import closing
import hashlib
import json
from pathlib import Path
import sqlite3
import unittest
from unittest.mock import patch
import types
import sys

import test_transcription_enrichment as source_fixtures
import transcription_embeddings as e


class EmbeddingEvidenceTests(unittest.TestCase):
    def setUp(self):
        self.fixture = source_fixtures.EnrichmentTests()
        self.fixture.setUp()
        self.addCleanup(self.fixture.doCleanups)
        self.root, self.archive = self.fixture.root, self.fixture.archive
        self.template = {
            "release_id": "physics-draft",
            "status": "proposed",
            "embedding_profile": copy.deepcopy(e.PROFILE),
            "topics": [
                {
                    "topic_id": f"t{i}",
                    "revision_id": "r1",
                    "category_id": "physics",
                    "title": f"Topic{i}",
                    "path": f"PCDF > Física > Topic{i}",
                    "scope": ["physics", "specific"],
                    "objective_keys": ["edital-1"],
                    "embedding": None,
                }
                for i in range(3)
            ],
        }
        self.template_path = self.root / "template.json"
        self.template_path.write_text(json.dumps(self.template))
        self.ledger = self.root / "synthetic-shared-ledger.sqlite"
        with closing(sqlite3.connect(self.ledger, isolation_level=None)) as db:
            db.executescript(
                """
                CREATE TABLE attempts(id TEXT PRIMARY KEY,state TEXT,actual INTEGER,
                    packet_hash TEXT,request_hash TEXT,response_sha TEXT);
                CREATE TABLE responses(attempt_id TEXT PRIMARY KEY,raw BLOB,sha TEXT);
            """
            )

    def plan(self):
        return e.plan(self.archive, self.template_path, self.root)

    def raw(self, packet):
        rows = []
        for index in range(len(packet["entries"])):
            vector = [0] * 1024
            vector[index % 1024] = 1
            rows.append({"object": "embedding", "index": index, "embedding": vector})
        return {
            "model": e.request_descriptor(packet)["body"]["model"],
            "object": "list",
            "usage": {"total_tokens": 11},
            "data": list(reversed(rows)),
        }

    def artifacts(self, value, verified=True):
        artifacts = []
        for index, packet in enumerate(value["packets"]):
            descriptor = e.request_descriptor(packet)
            raw = self.raw(packet)
            encoded = e.canonical(raw).encode()
            sha = hashlib.sha256(encoded).hexdigest()
            attempt = "synthetic-" + str(index)
            receipt = {
                "attempt_id": attempt,
                "provider": "voyage",
                "model": raw["model"],
                "request_sha256": e.digest(descriptor["body"]),
                "response_sha256": sha,
                "actual_microusd": 7,
            }
            if verified:
                with closing(sqlite3.connect(self.ledger, isolation_level=None)) as db:
                    db.execute(
                        "INSERT INTO attempts VALUES(?,?,?,?,?,?)",
                        (
                            attempt,
                            "valid_candidate",
                            7,
                            packet["packet_sha256"],
                            receipt["request_sha256"],
                            sha,
                        ),
                    )
                    db.execute(
                        "INSERT INTO responses VALUES(?,?,?)", (attempt, encoded, sha)
                    )
            artifacts.append(
                {
                    "packet": packet,
                    "request_descriptor": descriptor,
                    "response": raw,
                    "receipt": receipt,
                    "ledger_path": str(self.ledger),
                }
            )
        return artifacts

    def materialized(self, verified=True):
        value = self.plan()
        paths = e.finalize(value, self.artifacts(value, verified), self.root)
        taxonomy, vectors = e.read(paths["taxonomy"]), e.read(paths["vectors"])
        return value, paths, taxonomy, vectors

    def verify(self, value, taxonomy, query, **overrides):
        kwargs = {
            "evidence": query["embedding_evidence"],
            "taxonomy": taxonomy,
            "expected_query_text": value["embedding_inputs"]["queries"][0]["input"],
            "question_sha256": query["question_sha256"],
            "query_vector": query["embedding"],
            "profile": query["profile"],
        }
        kwargs.update(overrides)
        return e.verify_evidence(**kwargs)

    def test_plan_null_template_exact_inputs_profile_and_no_mutation(self):
        before = self.template_path.read_bytes()
        value = self.plan()
        self.assertEqual(value["profile"], e.PROFILE)
        self.assertEqual([p["kind"] for p in value["packets"]], ["document", "query"])
        self.assertEqual(
            value["embedding_inputs"]["documents"][0]["input"],
            "PCDF > Física > Topic0\nphysics\nspecific",
        )
        self.assertNotIn(
            str(self.root), value["embedding_inputs"]["queries"][0]["input"]
        )
        self.assertEqual(self.template_path.read_bytes(), before)
        self.assertEqual(e.plan(self.archive, self.template_path, self.root), value)

    def test_provider_wire_models_indices_and_float_contract(self):
        value = self.plan()
        for packet in value["packets"]:
            descriptor = e.request_descriptor(packet)
            self.assertEqual(
                descriptor["url"], "https://api.voyageai.com/v1/embeddings"
            )
            body = descriptor["body"]
            self.assertEqual(
                body["model"],
                "voyage-4-large" if packet["kind"] == "document" else "voyage-4-lite",
            )
            self.assertEqual(
                (body["output_dimension"], body["output_dtype"], body["truncation"]),
                (1024, "float", False),
            )
            ordered = e.validate_response(packet, self.raw(packet))
            self.assertEqual(ordered[0][0], 1)
            if len(ordered) > 1:
                self.assertEqual(ordered[1][1], 1)

    def test_finalize_registry_and_verified_evidence(self):
        value, paths, taxonomy, vectors = self.materialized()
        self.assertTrue(e.read(paths["registry"])["native_verified"])
        self.assertEqual(taxonomy["status"], "proposed")
        self.assertEqual(len(vectors), 1)
        self.assertTrue(self.verify(value, taxonomy, vectors[0]))
        self.assertEqual(
            e.file_hash(paths["registry"]),
            vectors[0]["embedding_evidence"]["registry_sha256"],
        )

    def test_unverified_artifacts_materialize_without_native_claim(self):
        value, paths, taxonomy, vectors = self.materialized(False)
        self.assertFalse(e.read(paths["registry"])["native_verified"])
        self.assertFalse(self.verify(value, taxonomy, vectors[0]))

    def test_stale_query_text_fingerprint_vector_and_profile_reject(self):
        value, paths, taxonomy, vectors = self.materialized()
        query = vectors[0]
        other_vector = copy.deepcopy(query["embedding"])
        other_vector[1] = 1
        for override in (
            {"expected_query_text": "unrelated query"},
            {"question_sha256": "a" * 64},
            {"query_vector": other_vector},
            {"profile": dict(e.PROFILE, query_model="voyage-4-large")},
        ):
            with self.subTest(override=list(override)):
                self.assertFalse(self.verify(value, taxonomy, query, **override))

    def test_stale_document_path_scope_revision_and_vector_reject(self):
        value, paths, taxonomy, vectors = self.materialized()
        for field, replacement in (
            ("path", "foreign"),
            ("scope", ["chemistry"]),
            ("revision_id", "revision2"),
            ("embedding", [1] * 1024),
        ):
            altered = copy.deepcopy(taxonomy)
            altered["topics"][0][field] = replacement
            with self.subTest(field=field):
                self.assertFalse(self.verify(value, altered, vectors[0]))

    def test_missing_ledger_never_created_by_verifier(self):
        value, paths, taxonomy, vectors = self.materialized()
        self.ledger.unlink()
        self.assertFalse(self.verify(value, taxonomy, vectors[0]))
        self.assertFalse(self.ledger.exists())

    def test_changed_ledger_state_raw_response_and_actual_cost_reject(self):
        value, paths, taxonomy, vectors = self.materialized()
        with closing(sqlite3.connect(self.ledger, isolation_level=None)) as db:
            db.execute("UPDATE attempts SET state='unknown' WHERE id='synthetic-0'")
        self.assertFalse(self.verify(value, taxonomy, vectors[0]))
        with closing(sqlite3.connect(self.ledger, isolation_level=None)) as db:
            db.execute(
                "UPDATE attempts SET state='valid_candidate',actual=8 WHERE id='synthetic-0'"
            )
        self.assertFalse(self.verify(value, taxonomy, vectors[0]))
        with closing(sqlite3.connect(self.ledger, isolation_level=None)) as db:
            db.execute("UPDATE attempts SET actual=7 WHERE id='synthetic-0'")
            db.execute(
                "UPDATE responses SET raw=? WHERE attempt_id='synthetic-0'", (b"{}",)
            )
        self.assertFalse(self.verify(value, taxonomy, vectors[0]))

    def test_changed_registry_file_and_query_id_reject(self):
        value, paths, taxonomy, vectors = self.materialized()
        altered = dict(vectors[0]["embedding_evidence"], query_id="foreign")
        self.assertFalse(self.verify(value, taxonomy, vectors[0], evidence=altered))
        Path(paths["registry"]).write_text("{}")
        self.assertFalse(self.verify(value, taxonomy, vectors[0]))

    def test_invalid_response_dimensions_zero_nonfinite_indices_and_model(self):
        packet = self.plan()["packets"][0]
        for mutation in (
            "dimensions",
            "zero",
            "nan",
            "duplicate_index",
            "unknown_index",
            "count",
            "model",
        ):
            raw = self.raw(packet)
            if mutation == "dimensions":
                raw["data"][0]["embedding"] = [1]
            elif mutation == "zero":
                raw["data"][0]["embedding"] = [0] * 1024
            elif mutation == "nan":
                raw["data"][0]["embedding"][0] = float("nan")
            elif mutation == "duplicate_index":
                raw["data"][0]["index"] = raw["data"][1]["index"]
            elif mutation == "unknown_index":
                raw["data"][0]["index"] = 100
            elif mutation == "count":
                raw["data"].pop()
            else:
                raw["model"] = "voyage-4"
            with self.subTest(mutation=mutation), self.assertRaises(ValueError):
                e.validate_response(packet, raw)

    def test_missing_usage_or_receipt_cannot_be_native(self):
        value = self.plan()
        artifacts = self.artifacts(value)
        artifacts[0]["receipt"].pop("response_sha256")
        paths = e.finalize(value, artifacts, self.root)
        self.assertFalse(e.read(paths["registry"])["native_verified"])

    def test_model_omission_uses_bound_request_but_conflict_rejects(self):
        packet = self.plan()["packets"][0]
        raw = self.raw(packet)
        raw.pop("model")
        self.assertEqual(len(e.validate_response(packet, raw)), len(packet["entries"]))
        raw["model"] = "voyage-4"
        with self.assertRaisesRegex(ValueError, "MODEL"):
            e.validate_response(packet, raw)

    def test_genuine_raw_without_usage_cannot_verify(self):
        value = self.plan()
        artifacts = self.artifacts(value)
        artifact = artifacts[0]
        artifact["response"].pop("usage")
        raw = e.canonical(artifact["response"]).encode()
        sha = hashlib.sha256(raw).hexdigest()
        artifact["receipt"]["response_sha256"] = sha
        with closing(sqlite3.connect(self.ledger, isolation_level=None)) as db:
            db.execute(
                "UPDATE attempts SET response_sha=? WHERE id='synthetic-0'", (sha,)
            )
            db.execute(
                "UPDATE responses SET raw=?,sha=? WHERE attempt_id='synthetic-0'",
                (raw, sha),
            )
        paths = e.finalize(value, artifacts, self.root)
        self.assertFalse(e.read(paths["registry"])["native_verified"])

    def test_run_unknown_delivery_is_propagated_without_second_dispatch(self):
        value = self.plan()
        calls = []

        def dispatch(*args):
            calls.append(args[4])
            raise ValueError("DELIVERY_UNKNOWN_HOLD_NO_RESEND")

        policies = {
            kind: {
                "provider": "voyage",
                "model": e.PROFILE[kind + "_model"],
                "max_output_tokens": 0,
            }
            for kind in ("document", "query")
        }
        with patch.dict(
            sys.modules,
            {"transcription_stage_transport": types.SimpleNamespace(dispatch=dispatch)},
        ):
            with self.assertRaisesRegex(ValueError, "DELIVERY_UNKNOWN"):
                e.run(value, self.root, self.ledger, "unused", "test", policies)
        self.assertEqual(len(calls), 1)

    def test_duplicate_missing_foreign_or_changed_artifact_reject(self):
        value = self.plan()
        artifacts = self.artifacts(value, False)
        for changed in (artifacts[:1], [artifacts[0], artifacts[0]]):
            with self.assertRaises(ValueError):
                e.finalize(value, changed, self.root)
        changed = copy.deepcopy(artifacts)
        changed[0]["request_descriptor"]["body"]["input"][0] = "foreign"
        with self.assertRaises(ValueError):
            e.finalize(value, changed, self.root)

    def test_changed_source_template_blocks_finalize(self):
        value = self.plan()
        artifacts = self.artifacts(value, False)
        changed = copy.deepcopy(self.template)
        changed["topics"][0]["revision_id"] = "r2"
        self.template_path.write_text(json.dumps(changed))
        with self.assertRaisesRegex(ValueError, "STALE_TAXONOMY"):
            e.finalize(value, artifacts, self.root)

    def test_batches_at_most128_and_long_single_input_rejected(self):
        self.template["topics"] = [
            dict(copy.deepcopy(self.template["topics"][0]), topic_id=f"t{i}")
            for i in range(129)
        ]
        self.template_path.write_text(json.dumps(self.template))
        self.archive["questions"] = [
            dict(
                copy.deepcopy(self.archive["questions"][0]),
                id=f"objective-{i}",
                printed_number=i + 1,
            )
            for i in range(129)
        ]
        value = self.plan()
        self.assertTrue(
            all(len(packet["entries"]) <= 128 for packet in value["packets"])
        )
        self.assertEqual(
            sum(len(p["entries"]) for p in value["packets"] if p["kind"] == "query"),
            129,
        )
        self.archive["questions"][0]["stem_markdown"] = "x" * 32000
        with self.assertRaisesRegex(ValueError, "SINGLE_INPUT_EXCEEDS"):
            self.plan()

    def test_production_dimensions_required(self):
        self.template["embedding_profile"]["dimensions"] = 3
        self.template_path.write_text(json.dumps(self.template))
        with self.assertRaisesRegex(ValueError, "PROFILE"):
            self.plan()

    def test_explicit_run_only_uses_injected_shared_transport(self):
        value = self.plan()
        calls = []

        def dispatch(
            packet, descriptor, validate, ledger, attempt, credentials, output, policy
        ):
            self.assertEqual(Path(ledger), self.ledger)
            self.assertEqual(policy["max_output_tokens"], 0)
            raw = self.raw(packet)
            validate(raw)
            output.parent.mkdir(parents=True, exist_ok=True)
            output.write_text(json.dumps(raw))
            calls.append(attempt)
            return {
                "provider": "voyage",
                "model": raw["model"],
                "request_sha256": e.digest(descriptor["body"]),
                "response_sha256": e.digest(raw),
                "actual_microusd": 0,
            }

        policies = {
            kind: {
                "provider": "voyage",
                "model": e.PROFILE[kind + "_model"],
                "max_output_tokens": 0,
            }
            for kind in ("document", "query")
        }
        module = types.SimpleNamespace(dispatch=dispatch)
        with patch.dict(sys.modules, {"transcription_stage_transport": module}):
            paths = e.run(
                value,
                self.root,
                self.ledger,
                "/does/not/read/credentials",
                "test",
                policies,
            )
        self.assertEqual(len(calls), 2)
        self.assertFalse(e.read(paths["registry"])["native_verified"])

    def test_real_shared_transport_with_mock_http_has_verifiable_journal_and_no_resend(
        self,
    ):
        import transcription_stage_transport as transport
        import transcription_pilot as pilot

        ledger = self.root / "real-schema-synthetic-ledger.sqlite"
        pilot.Ledger(ledger).db.close()
        value = self.plan()
        policies = {
            kind: {
                "provider": "voyage",
                "model": e.PROFILE[kind + "_model"],
                "max_input_tokens": 1000,
                "max_output_tokens": 0,
                "input_nanousd_per_token": 100,
                "output_nanousd_per_token": 0,
                "pricing_source": "https://synthetic.invalid/test-only-not-a-price-claim",
                "verified_at": "2026-11-02",
            }
            for kind in ("document", "query")
        }

        def send(descriptor, unused_key):
            body = descriptor["body"]
            packet = {
                "kind": body["input_type"],
                "entries": [{"input": text} for text in body["input"]],
            }
            return e.canonical(self.raw(packet)).encode()

        with patch.object(transport, "send", side_effect=send) as http, patch.object(
            transport, "_key", return_value="synthetic-not-a-key"
        ):
            paths = e.run(
                value, self.root, ledger, "never-read", "realbridge", policies
            )
            taxonomy, query = e.read(paths["taxonomy"]), e.read(paths["vectors"])[0]
            self.assertTrue(self.verify(value, taxonomy, query))
            self.assertEqual(http.call_count, 2)
        with patch.object(
            transport, "send", side_effect=AssertionError("recovery cannot send")
        ), patch.object(
            transport, "_key", side_effect=AssertionError("recovery cannot read keys")
        ):
            recovered = e.run(
                value, self.root, ledger, None, "realbridge", policies, recover=True
            )
        self.assertEqual(recovered, paths)

    def test_explicit_recovery_does_not_send_never_dispatched_batches(self):
        value = self.plan()
        policies = {
            kind: {
                "provider": "voyage",
                "model": e.PROFILE[kind + "_model"],
                "max_output_tokens": 0,
            }
            for kind in ("document", "query")
        }
        result = e.run(
            value,
            self.root,
            self.ledger,
            None,
            "never-dispatched",
            policies,
            recover=True,
        )
        self.assertEqual(result["status"], "partial_recovery")
        self.assertEqual(result["recovered_batches"], 0)
        self.assertEqual(len(result["not_dispatched_packets"]), 2)

    def test_malformed_vector_is_charged_before_domain_validation(self):
        import transcription_stage_transport as transport
        import transcription_pilot as pilot

        ledger = self.root / "invalid-vector-synthetic-ledger.sqlite"
        pilot.Ledger(ledger).db.close()
        value = self.plan()
        policies = {
            kind: {
                "provider": "voyage",
                "model": e.PROFILE[kind + "_model"],
                "max_input_tokens": 1000,
                "max_output_tokens": 0,
                "input_nanousd_per_token": 100,
                "output_nanousd_per_token": 0,
                "pricing_source": "https://synthetic.invalid/test-only-not-a-price-claim",
                "verified_at": "2026-11-02",
            }
            for kind in ("document", "query")
        }
        raw = self.raw(value["packets"][0])
        raw["data"][0]["embedding"] = [0] * 1024
        with patch.object(
            transport, "send", return_value=e.canonical(raw).encode()
        ) as http, patch.object(transport, "_key", return_value="synthetic-not-a-key"):
            with self.assertRaisesRegex(ValueError, "VALIDATION_FAILED_COST_RECORDED"):
                e.run(value, self.root, ledger, "never-read", "invalidbridge", policies)
            self.assertEqual(http.call_count, 1)
        with closing(sqlite3.connect(ledger)) as db:
            self.assertEqual(
                db.execute("SELECT state,actual FROM attempts").fetchone(),
                ("invalid_output", 2),
            )
            self.assertEqual(
                db.execute("SELECT count(*) FROM responses").fetchone(), (1,)
            )


if __name__ == "__main__":
    unittest.main()
