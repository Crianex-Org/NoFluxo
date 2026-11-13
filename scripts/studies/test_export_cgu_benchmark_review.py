import copy
import json
import pathlib
import tempfile
import types
import unittest
import export_cgu_benchmark_review as e
from build_cgu_benchmark_review import freeze_record


class ExportTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(
            prefix="cgu-export-fixture-", dir="/private/tmp"
        )
        self.root = pathlib.Path(self.temp.name)

    def tearDown(self):
        self.temp.cleanup()

    def put(self, p, v):
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(json.dumps(v, ensure_ascii=False, indent=2) + "\n")
        return p

    def fixture(self):
        c = self.root / "campaign"
        a = self.root / "assembly"
        p = self.root / "prior"
        d = c / "packets/test/topic-00"
        rd = c / "reviews/test"
        topic = {
            "id": "topic-original",
            "contract_hash": "frozen-contract",
            "title": "Conteúdo sintético",
            "objectives": [
                {"key": "literal", "description": "Reconhecer a premissa informada."}
            ],
        }
        bank = []
        records = []
        for i in range(20):
            payload = {
                "stem": f"Caso hipotético {i}: o valor é informado.",
                "format": "CE",
                "correct_boolean": True,
                "difficulty": 1,
                "explanation": "Reconhecimento do valor informado.",
                "difficulty_rationale": "Estimativa editorial de reconhecimento.",
            }
            original = {
                "revision_id": f"r{i}",
                "item_id": f"i{i}",
                "family_id": f"f{i}",
                "payload": payload,
                "origin": "ai_generated",
                "alignments": [
                    {
                        "role": "assesses",
                        "topic_revision_id": topic["id"],
                        "objective_keys": ["literal"],
                    }
                ],
                "sources": [],
                "placements": [],
                "generation_metadata": {},
            }
            bank.append(original)
            candidate = copy.deepcopy(payload)
            if i == 0:
                candidate["stem"] = "Caso revisto hipotético: o valor é informado."
            records.append(
                {
                    "original_revision_id": f"r{i}",
                    "item_id": f"i{i}",
                    "family_id": f"f{i}",
                    "payload": candidate,
                    "decision": "revise" if i == 0 else "retain",
                    "benchmark_ids": [],
                    "reference_mode": "current_syllabus_gap",
                    "reasoning_before": "R0",
                    "reasoning_after": "R0",
                    "learning_impact": "payload_changed" if i == 0 else "none",
                    "change_reason": (
                        "Revisão do caso."
                        if i == 0
                        else "Manter reconhecimento conciso."
                    ),
                    "independent_author_answer": True,
                    "original_scores": {
                        k: (None if k == "distractors" else 2) for k in e.DIMENSIONS
                    },
                    "candidate_scores": {
                        k: (None if k == "distractors" else 2) for k in e.DIMENSIONS
                    },
                    "original_payload_sha256": e.digest(payload),
                    "final_payload_sha256": e.digest(candidate),
                }
            )
        context = {
            "date": "2026-10-14",
            "subject_id": "synthetic-subject",
            "release_id": "synthetic-release",
            "nodes": [],
            "topics": [topic],
            "bank": bank,
            "blueprint": {},
        }
        ctx = self.put(self.root / "context.json", context)
        author = self.put(
            c / "authors/test/topic-00.json",
            {"shard": "test", "topic_revision_id": topic["id"], "records": records},
        )
        records = [freeze_record(r, bank[i], topic, {}) for i, r in enumerate(records)]
        frozen = {
            "shard": "test",
            "topic": topic,
            "records": records,
            "author_file_sha256": e.file_hash(author),
        }
        f = self.put(d / "unblind.json", frozen)
        visible = {
            "topic": topic,
            "items": [
                {
                    "original_revision_id": r["original_revision_id"],
                    "final_payload_sha256": r["final_payload_sha256"],
                    "question": {k: r["payload"][k] for k in ["stem", "format"]},
                    "alignments": bank[i]["alignments"],
                }
                for i, r in enumerate(records)
            ],
        }
        v = self.put(d / "blind.json", visible)
        blind = {
            "items": [
                {
                    "original_revision_id": r["original_revision_id"],
                    "final_payload_sha256": r["final_payload_sha256"],
                    "answer": True,
                    "reasoning": "Literal da hipótese; nenhuma ambiguidade.",
                    "ambiguity": False,
                }
                for r in records
            ]
        }
        bl = self.put(rd / "topic-00-blind.json", blind)
        revealed = rd / "topic-00-revealed.json"
        revealed.write_bytes(f.read_bytes())
        proof = self.put(
            rd / "topic-00-revealed.reveal-proof.json",
            {
                "packet_dir": str(d),
                "blind_checkpoint": str(bl),
                "revealed_output": str(revealed),
                "valid_records": 20,
                "record_hashes": {
                    r["original_revision_id"]: e.digest(r) for r in records
                },
                "reviewed_blind_sha256": e.file_hash(v),
                "reviewed_unblind_sha256": e.file_hash(f),
                "blind_checkpoint_sha256": e.file_hash(bl),
            },
        )
        quality = {
            "items": [
                {
                    "original_revision_id": r["original_revision_id"],
                    "final_payload_sha256": r["final_payload_sha256"],
                    "reviewed_record_sha256": e.digest(r),
                    "verdict": "pass",
                    "objective_alignment_check": {"pass": True},
                    "reference_mode_check": {"pass": True},
                    "scores": {
                        k: (None if k == "distractors" else 2) for k in e.DIMENSIONS
                    },
                }
                for r in records
            ],
            "reviewed_blind_sha256": e.file_hash(v),
            "reviewed_unblind_sha256": e.file_hash(f),
            "blind_checkpoint_sha256": e.file_hash(bl),
            "reveal_proof": str(proof),
        }
        q = self.put(rd / "topic-00-quality.json", quality)
        self.put(
            c / "PLAN.json",
            {
                "expected_questions": 20,
                "shards": {"test": {"topics": 1, "questions": 20}},
            },
        )
        self.put(
            c / "canonical-anchors.json",
            {"context_sha256": e.file_hash(ctx), "anchors": []},
        )
        for name in [
            "APPROVED.json",
            "packet-index.json",
            "review-index.json",
            "benchmark-general-original.json",
            "benchmark-infra-original.json",
            "benchmark-rubric-original.json",
            "BENCHMARK-NORMALIZATION.json",
        ]:
            self.put(c / name, {})
        ledger = [
            {
                **{k: val for k, val in r.items() if k != "payload"},
                "shard": "test",
                "independent_review": quality["items"][i],
                "evidence_files": {},
            }
            for i, r in enumerate(records)
        ]
        self.put(a / "decision-ledger.json", ledger)
        self.put(
            a / "SUMMARY.json", {"originals": 999999, "whole_bank_completion": True}
        )
        manifest = {
            "subject_id": context["subject_id"],
            "expected_release_id": context["release_id"],
            "release_id": e.identity("synthetic-batch"),
            "topics": [],
            "nodes": [],
            "sources": [],
            "adoptions": [],
            "contents": [
                {
                    "id": "i0",
                    "revision_id": e.identity(
                        "r0:" + records[0]["final_payload_sha256"]
                    ),
                    "kind": "question",
                    "origin": "ai_generated",
                    "expected_library_revision_id": "r0",
                    "payload": records[0]["payload"],
                    "family_id": "f0",
                    "alignments": bank[0]["alignments"],
                    "sources": [],
                    "placements": [],
                }
            ],
        }
        manifest["contents"][0]["generation_metadata"] = e.expected_metadata(
            bank[0], records[0], quality["items"][0], ledger[0]
        )
        mf = self.put(a / "manifests/synthetic-batch.json", manifest)
        self.put(
            a / "batch-index.json",
            {
                "subject_id": context["subject_id"],
                "expected_release_id": context["release_id"],
                "preview_policy": "delta",
                "batches": [
                    {
                        "name": "synthetic-batch",
                        "file": mf.name,
                        "sha256": e.file_hash(mf),
                        "idempotency_key": e.identity(
                            "synthetic-batch:" + e.file_hash(mf)
                        ),
                    }
                ],
            },
        )
        changes = [
            {
                "existing_revision_id": f"r{i}",
                "item_id": f"i{i}",
                "revision_id": f"prior{i}",
                "review_key": f"prior-{i}",
                "after_payload": bank[i]["payload"],
            }
            for i in range(2)
        ]
        self.put(p / "changes.json", changes)
        self.put(p / "SUMMARY.json", {"total": 2})
        audit = self.put(
            c / "reviews/source-support-audit.json",
            {"historical_current_claim_support": None, "scope": "Synthetic audit"},
        )
        chrono = self.put(
            c / "reviews/review-chronology-audit.json",
            {"scope": "Synthetic chronology"},
        )
        hi = self.put(
            self.root / "history-index.json",
            {
                "files": [
                    {
                        "path": str(audit),
                        "sha256": e.file_hash(audit),
                        "roles": ["source_support_audit"],
                    },
                    {
                        "path": str(chrono),
                        "sha256": e.file_hash(chrono),
                        "roles": ["review_chronology_audit"],
                    },
                ]
            },
        )
        args = types.SimpleNamespace(
            history_index=hi,
            campaign=c,
            assembly=a,
            context=ctx,
            prior=p,
            output=self.root / "export",
            expected=20,
            expected_overlaps=2,
            overlap_policy=None,
            history=[],
        )
        return args, d, bl, q

    def test_exact_ids_required(self):
        with self.assertRaises(ValueError):
            e.coverage([{"original_revision_id": "b"}], {"a": {}}, 1)

    def test_duplicate_rejected(self):
        with self.assertRaises(ValueError):
            e.coverage(
                [{"original_revision_id": "a"}, {"original_revision_id": "a"}],
                {"a": {}},
                1,
            )

    def test_private_baseline_rejected(self):
        with self.assertRaises(ValueError):
            e.validate_baseline({"bank": [], "topics": [], "nodes": [], "attempts": []})

    def test_export_byte_preserved_and_counts_derived(self):
        args, d, bl, q = self.fixture()
        data = e.prepare(args)
        summary = e.export(args, data)
        self.assertEqual(summary["originals"], 20)
        self.assertEqual(summary["independent_final_passes"], 20)
        self.assertFalse(summary["overlap_resolution_complete"])
        mapping = e.read(args.output / "PORTABLE-PATH-MAP.json")
        proof = d / "unblind.json"
        self.assertEqual(
            proof.read_bytes(),
            (args.output / mapping[str(proof)]["portable_path"]).read_bytes(),
        )
        self.assertIn(str(self.root), e.read(q)["reveal_proof"])
        self.assertTrue((args.output / "REVIEW-synthetic-batch.md").exists())
        md = (args.output / "REVIEW-synthetic-batch.md").read_text()
        self.assertIn("Conteúdo sintético", md)
        self.assertIn("Reconhecer a premissa informada.", md)
        self.assertIn("Veredito independente", md)
        audit = pathlib.Path(e.read(args.history_index)["files"][0]["path"])
        self.assertEqual(
            audit.read_bytes(),
            (args.output / mapping[str(audit)]["portable_path"]).read_bytes(),
        )
        with self.assertRaises(ValueError):
            e.export(args, data)

    def test_wrong_answer_refused(self):
        args, d, bl, q = self.fixture()
        b = e.read(bl)
        b["items"][0]["answer"] = False
        self.put(bl, b)
        # Rebind checkpoint hashes to ensure semantic mismatch, not merely file mismatch, blocks export.
        quality = e.read(q)
        quality["blind_checkpoint_sha256"] = e.file_hash(bl)
        self.put(q, quality)
        with self.assertRaisesRegex(ValueError, "Independent answer differs"):
            e.prepare(args)

    def test_failed_quality_refused(self):
        args, d, bl, q = self.fixture()
        quality = e.read(q)
        quality["items"][0]["verdict"] = "revise"
        self.put(q, quality)
        with self.assertRaisesRegex(ValueError, "not passed"):
            e.prepare(args)

    def test_metadata_hash_refused(self):
        args, d, bl, q = self.fixture()
        quality = e.read(q)
        quality["items"][0]["reviewed_record_sha256"] = "stale"
        self.put(q, quality)
        with self.assertRaisesRegex(ValueError, "metadata hash stale"):
            e.prepare(args)

    def test_foreign_batch_revision_refused(self):
        args, d, bl, q = self.fixture()
        index = e.read(args.assembly / "batch-index.json")
        mf = args.assembly / "manifests/synthetic-batch.json"
        m = e.read(mf)
        m["contents"][0]["expected_library_revision_id"] = "foreign"
        self.put(mf, m)
        index["batches"][0]["sha256"] = e.file_hash(mf)
        index["batches"][0]["idempotency_key"] = e.identity(
            "synthetic-batch:" + e.file_hash(mf)
        )
        self.put(args.assembly / "batch-index.json", index)
        with self.assertRaisesRegex(ValueError, "Duplicate/foreign"):
            e.prepare(args)

    def test_revealed_path_escape_refused(self):
        args, d, bl, q = self.fixture()
        quality = e.read(q)
        proof = pathlib.Path(quality["reveal_proof"])
        pr = e.read(proof)
        outside = self.root / "outside-reveal.json"
        outside.write_bytes((d / "unblind.json").read_bytes())
        pr["revealed_output"] = str(outside)
        self.put(proof, pr)
        with self.assertRaisesRegex(ValueError, "escapes"):
            e.prepare(args)

    def test_revealed_symlink_refused(self):
        args, d, bl, q = self.fixture()
        quality = e.read(q)
        proof = pathlib.Path(quality["reveal_proof"])
        pr = e.read(proof)
        current = pathlib.Path(pr["revealed_output"])
        link = current.with_name("link.json")
        link.symlink_to(current)
        pr["revealed_output"] = str(link)
        self.put(proof, pr)
        with self.assertRaisesRegex(ValueError, "Symlink"):
            e.prepare(args)

    def test_history_hash_refused(self):
        args, d, bl, q = self.fixture()
        audit = pathlib.Path(e.read(args.history_index)["files"][0]["path"])
        audit.write_text("{}")
        with self.assertRaisesRegex(ValueError, "history changed"):
            e.prepare(args)

    def mutate_manifest(self, args, mutation):
        p = args.assembly / "manifests/synthetic-batch.json"
        m = e.read(p)
        mutation(m["contents"][0])
        self.put(p, m)
        index = e.read(args.assembly / "batch-index.json")
        index["batches"][0]["sha256"] = e.file_hash(p)
        index["batches"][0]["idempotency_key"] = e.identity(
            "synthetic-batch:" + e.file_hash(p)
        )
        self.put(args.assembly / "batch-index.json", index)

    def test_manifest_item_identity_refused(self):
        args, d, bl, q = self.fixture()
        self.mutate_manifest(args, lambda item: item.update(id="foreign"))
        with self.assertRaisesRegex(ValueError, "identity"):
            e.prepare(args)

    def test_manifest_metadata_refused(self):
        args, d, bl, q = self.fixture()
        self.mutate_manifest(
            args,
            lambda item: item.update(
                generation_metadata={"claude_api_validation": "passed"}
            ),
        )
        with self.assertRaisesRegex(ValueError, "metadata differs"):
            e.prepare(args)

    def test_source_mutated_after_prepare_refused(self):
        args, d, bl, q = self.fixture()
        data = e.prepare(args)
        f = d / "unblind.json"
        x = e.read(f)
        x["records"][0]["payload"]["stem"] = "Different"
        self.put(f, x)
        with self.assertRaisesRegex(ValueError, "Source changed after prepare"):
            e.export(args, data)

    def test_extra_history_escape_refused(self):
        args, d, bl, q = self.fixture()
        args.history = [pathlib.Path("/etc/hosts")]
        with self.assertRaisesRegex(ValueError, "outside authorized"):
            e.prepare(args)

    def test_uppercase_credentials_refused(self):
        with self.assertRaises(ValueError):
            e.reject_private_rows({"generation_metadata": {"API_KEY": "secret"}})

    def test_duplicate_item_id_refused(self):
        args, d, bl, q = self.fixture()
        context = e.read(args.context)
        context["bank"][1]["item_id"] = context["bank"][0]["item_id"]
        with self.assertRaisesRegex(ValueError, "Duplicate baseline item"):
            e.validate_baseline(context)

    def rebind_outer_frozen(self, args, d, q):
        f = d / "unblind.json"
        quality = e.read(q)
        quality["reviewed_unblind_sha256"] = e.file_hash(f)
        self.put(q, quality)
        proof = pathlib.Path(quality["reveal_proof"])
        pr = e.read(proof)
        pr["reviewed_unblind_sha256"] = e.file_hash(f)
        pathlib.Path(pr["revealed_output"]).write_bytes(f.read_bytes())
        self.put(proof, pr)

    def test_author_payload_mismatch_refused(self):
        args, d, bl, q = self.fixture()
        author = args.campaign / "authors/test/topic-00.json"
        raw = e.read(author)
        raw["records"][0]["payload"]["stem"] = "Other authored stem"
        self.put(author, raw)
        f = d / "unblind.json"
        frozen = e.read(f)
        frozen["author_file_sha256"] = e.file_hash(author)
        self.put(f, frozen)
        self.rebind_outer_frozen(args, d, q)
        with self.assertRaisesRegex(ValueError, "freeze regeneration differs"):
            e.prepare(args)

    def test_retain_changed_payload_refused(self):
        args, d, bl, q = self.fixture()
        f = d / "unblind.json"
        frozen = e.read(f)
        frozen["records"][0]["decision"] = "retain"
        self.put(f, frozen)
        quality = e.read(q)
        quality["items"][0]["reviewed_record_sha256"] = e.digest(frozen["records"][0])
        self.put(q, quality)
        self.rebind_outer_frozen(args, d, q)
        originals = e.validate_baseline(e.read(args.context))
        with self.assertRaisesRegex(ValueError, "Retained payload differs"):
            e.verify_packet(d, bl, q, originals)

    def test_learning_impact_refused(self):
        args, d, bl, q = self.fixture()
        f = d / "unblind.json"
        frozen = e.read(f)
        frozen["records"][0]["learning_impact"] = "none"
        self.put(f, frozen)
        quality = e.read(q)
        quality["items"][0]["reviewed_record_sha256"] = e.digest(frozen["records"][0])
        self.put(q, quality)
        self.rebind_outer_frozen(args, d, q)
        originals = e.validate_baseline(e.read(args.context))
        with self.assertRaisesRegex(ValueError, "Learning impact differs"):
            e.verify_packet(d, bl, q, originals)

    def test_documented_metadata_only_normalization_passes(self):
        args, d, bl, q = self.fixture()
        original = e.read(args.context)["bank"][0]
        author = args.campaign / "authors/test/topic-00.json"
        auth = e.read(author)
        raw = auth["records"][0]
        raw["payload"] = copy.deepcopy(original["payload"])
        raw["notes"] = {"metadata_only_revision": True}
        raw["learning_impact"] = "payload_changed"
        raw["final_payload_sha256"] = e.digest(raw["payload"])
        self.put(author, auth)
        f = d / "unblind.json"
        frozen = e.read(f)
        frozen["records"][0] = freeze_record(raw, original, frozen["topic"], {})
        frozen["author_file_sha256"] = e.file_hash(author)
        self.put(f, frozen)
        visible = e.read(d / "blind.json")
        visible["items"][0]["question"] = {
            k: raw["payload"][k] for k in ["stem", "format"]
        }
        visible["items"][0]["final_payload_sha256"] = raw["final_payload_sha256"]
        self.put(d / "blind.json", visible)
        solve = e.read(bl)
        solve["items"][0]["final_payload_sha256"] = raw["final_payload_sha256"]
        self.put(bl, solve)
        quality = e.read(q)
        quality["items"][0].update(
            final_payload_sha256=raw["final_payload_sha256"],
            reviewed_record_sha256=e.digest(frozen["records"][0]),
        )
        quality.update(
            reviewed_blind_sha256=e.file_hash(d / "blind.json"),
            reviewed_unblind_sha256=e.file_hash(f),
            blind_checkpoint_sha256=e.file_hash(bl),
        )
        self.put(q, quality)
        proof = pathlib.Path(quality["reveal_proof"])
        pr = e.read(proof)
        pr.update(
            reviewed_blind_sha256=quality["reviewed_blind_sha256"],
            reviewed_unblind_sha256=quality["reviewed_unblind_sha256"],
            blind_checkpoint_sha256=quality["blind_checkpoint_sha256"],
            record_hashes={
                r["original_revision_id"]: e.digest(r) for r in frozen["records"]
            },
        )
        pathlib.Path(pr["revealed_output"]).write_bytes(f.read_bytes())
        self.put(proof, pr)
        ledger = e.read(args.assembly / "decision-ledger.json")
        ledger[0] = {
            **{k: v for k, v in frozen["records"][0].items() if k != "payload"},
            "shard": "test",
            "independent_review": quality["items"][0],
            "evidence_files": {},
        }
        self.put(args.assembly / "decision-ledger.json", ledger)
        mpath = args.assembly / "manifests/synthetic-batch.json"
        manifest = e.read(mpath)
        manifest["contents"][0]["payload"] = raw["payload"]
        manifest["contents"][0]["revision_id"] = e.identity(
            "r0:" + frozen["records"][0]["final_payload_sha256"]
        )
        manifest["contents"][0]["generation_metadata"] = e.expected_metadata(
            original, frozen["records"][0], quality["items"][0], ledger[0]
        )
        self.put(mpath, manifest)
        index = e.read(args.assembly / "batch-index.json")
        index["batches"][0]["sha256"] = e.file_hash(mpath)
        index["batches"][0]["idempotency_key"] = e.identity(
            "synthetic-batch:" + e.file_hash(mpath)
        )
        self.put(args.assembly / "batch-index.json", index)
        self.assertEqual(e.prepare(args)["frozen"]["r0"]["learning_impact"], "none")

    def test_unlisted_temporary_history_refused(self):
        args, d, bl, q = self.fixture()
        p = self.put(self.root / "unlisted.json", {"scope": "Not selected history"})
        args.history = [p]
        with self.assertRaisesRegex(ValueError, "also be explicitly pinned"):
            e.prepare(args)

    def rewrite_manifest_container(self, args, mutation):
        p = args.assembly / "manifests/synthetic-batch.json"
        m = e.read(p)
        mutation(m)
        self.put(p, m)
        i = e.read(args.assembly / "batch-index.json")
        i["batches"][0]["sha256"] = e.file_hash(p)
        i["batches"][0]["idempotency_key"] = e.identity(
            "synthetic-batch:" + e.file_hash(p)
        )
        self.put(args.assembly / "batch-index.json", i)

    def test_manifest_foreign_subject_refused(self):
        args, d, bl, q = self.fixture()
        self.rewrite_manifest_container(args, lambda m: m.update(subject_id="foreign"))
        with self.assertRaisesRegex(ValueError, "subject/head"):
            e.prepare(args)

    def test_manifest_foreign_nodes_refused(self):
        args, d, bl, q = self.fixture()
        self.rewrite_manifest_container(
            args, lambda m: m.update(nodes=[{"id": "foreign"}])
        )
        with self.assertRaisesRegex(ValueError, "nodes differ"):
            e.prepare(args)

    def test_manifest_foreign_proposed_revision_refused(self):
        args, d, bl, q = self.fixture()
        self.mutate_manifest(args, lambda item: item.update(revision_id="foreign"))
        with self.assertRaisesRegex(ValueError, "Proposed revision"):
            e.prepare(args)

    def test_manifest_cap_refused(self):
        args, d, bl, q = self.fixture()
        self.rewrite_manifest_container(
            args, lambda m: m.update(contents=m["contents"] * 101)
        )
        with self.assertRaisesRegex(ValueError, "batch cap"):
            e.prepare(args)

    def test_overlap_policy_privacy_refused(self):
        args, d, bl, q = self.fixture()
        args.overlap_policy = self.put(
            self.root / "bad-policy.json",
            [
                {"original_revision_id": "r0", "API_KEY": "synthetic-sentinel"},
                {"original_revision_id": "r1"},
            ],
        )
        with self.assertRaisesRegex(ValueError, "credential keys"):
            e.prepare(args)

    def test_unselected_author_symlink_refused_before_read(self):
        args, d, bl, q = self.fixture()
        outside = self.put(
            self.root / "outside.json", {"sentinel": "Not read as author"}
        )
        (args.campaign / "authors/test/outside.json").symlink_to(outside)
        with self.assertRaisesRegex(ValueError, "escapes"):
            e.prepare(args)

    def test_overlap_policy_bytes_preserved(self):
        args, d, bl, q = self.fixture()
        args.overlap_policy = self.put(
            self.root / "policy.json",
            [
                {
                    "original_revision_id": f"r{i}",
                    "status": "supersede_prior_proposal_for_review",
                    "resolved": True,
                }
                for i in range(2)
            ],
        )
        data = e.prepare(args)
        summary = e.export(args, data)
        self.assertTrue(summary["overlap_resolution_complete"])
        mapping = e.read(args.output / "PORTABLE-PATH-MAP.json")
        self.assertEqual(
            args.overlap_policy.read_bytes(),
            (
                args.output / mapping[str(args.overlap_policy)]["portable_path"]
            ).read_bytes(),
        )


if __name__ == "__main__":
    unittest.main()
