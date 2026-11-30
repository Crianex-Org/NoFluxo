"""Scope, target, snapshot and failure guards for provenance persistence."""

import copy
import json
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest.mock import patch

import apply_transcription_provenance as apply
import transcription_enrichment as flow
import transcription_provenance as provenance


class ApplyTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        source = "00000000-0000-5000-8000-000000000001"
        item = "00000000-0000-5000-8000-000000000002"
        source_rev = "00000000-0000-5000-8000-000000000003"
        revision = "00000000-0000-5000-8000-000000000004"
        self.bundle = {
            "format": provenance.FORMAT,
            "publication_authorized": False,
            "sources": [
                {
                    "id": source,
                    "source_key": "transcribed-exam:" + "a" * 64,
                    "title": "Synthetic exam",
                    "url": None,
                    "kind": "official_exam",
                }
            ],
            "source_revisions": [
                {
                    "id": source_rev,
                    "source_id": source,
                    "revision_no": 1,
                    "checksum": "a" * 64,
                    "checksum_kind": "legacy_metadata",
                    "locator": "Synthetic",
                    "reference_date": None,
                    "excerpt": None,
                    "rights_notes": "Synthetic fixture",
                }
            ],
            "content_items": [
                {
                    "id": item,
                    "kind": "question",
                    "origin": "official",
                    "source_identity": "transcribed-question:" + "b" * 64,
                }
            ],
            "content_revisions": [
                {
                    "id": revision,
                    "item_id": item,
                    "kind": "question",
                    "payload": {
                        "format": "transcription_draft_v1",
                        "stem": "Synthetic",
                    },
                    "family_id": None,
                    "author_label": "Synthetic",
                    "generation_metadata": {
                        "format": provenance.FORMAT,
                        "publication_authorized": False,
                        "occurrence": {"source_pdf_sha256": "a" * 64},
                    },
                }
            ],
            "content_sources": [
                {
                    "content_revision_id": revision,
                    "source_revision_id": source_rev,
                    "locator": "Synthetic item 1",
                }
            ],
        }

    def snapshot(self, found=True):
        return {
            "database": apply.DATABASE,
            "role": "postgres",
            "read_only": "on",
            "runtime": {"project_ref": apply.REF},
            "catalogue_clock": 17,
            "published_revisions": 10,
            "fingerprints": {"published": "a" * 64},
            "counts": {
                table: 10 + (len(self.bundle[table]) if found else 0)
                for table in apply.TABLE_FIELDS
            },
            "manifest": {
                table: {
                    "expected": len(self.bundle[table]),
                    "found": len(self.bundle[table]) if found else 0,
                    "matching": len(self.bundle[table]) if found else 0,
                    "non_draft": 0,
                }
                for table in apply.TABLE_FIELDS
            },
        }

    def test_new_connection_postflight_requires_all_fields_and_exact_deltas(self):
        before, after = self.snapshot(False), self.snapshot(True)
        apply.verify_snapshot(before, self.bundle)
        apply.verify_postflight(before, after, self.bundle)
        after["manifest"]["sources"]["matching"] = 0
        with self.assertRaisesRegex(ValueError, "EXISTING_ROWS_DIFFER"):
            apply.verify_postflight(before, after, self.bundle)

    def test_existing_matching_rows_allow_idempotent_replay(self):
        before = self.snapshot(True)
        apply.verify_postflight(before, copy.deepcopy(before), self.bundle)

    def test_missing_draft_published_change_or_extra_rows_fail(self):
        before, after = self.snapshot(False), self.snapshot(True)
        after["manifest"]["content_items"]["found"] = 0
        after["manifest"]["content_items"]["matching"] = 0
        with self.assertRaisesRegex(ValueError, "ROWS_MISSING"):
            apply.verify_postflight(before, after, self.bundle)
        after = self.snapshot(True)
        after["fingerprints"]["published"] = "b" * 64
        with self.assertRaisesRegex(ValueError, "PUBLISHED_CATALOGUE_CHANGED"):
            apply.verify_postflight(before, after, self.bundle)
        after = self.snapshot(True)
        after["counts"]["content_items"] += 1
        with self.assertRaisesRegex(ValueError, "UNEXPECTED_TABLE_DELTA"):
            apply.verify_postflight(before, after, self.bundle)
        after = self.snapshot(True)
        after["manifest"]["source_revisions"]["non_draft"] = 1
        with self.assertRaisesRegex(ValueError, "EXISTING_ROWS_DIFFER"):
            apply.verify_postflight(before, after, self.bundle)

    def test_target_requires_exact_project_and_read_only_observation(self):
        observed = self.snapshot()
        observed["runtime"]["project_ref"] = "wrong"
        with self.assertRaisesRegex(ValueError, "OBSERVED_TARGET_MISMATCH"):
            apply.verify_snapshot(observed, self.bundle)
        observed = self.snapshot()
        observed["read_only"] = "off"
        with self.assertRaisesRegex(ValueError, "OBSERVED_TARGET_MISMATCH"):
            apply.verify_snapshot(observed, self.bundle)

    def test_compiled_bundle_and_scope_are_sealed(self):
        flow.write_once(self.root / "provenance-drafts.json", self.bundle)
        sql = provenance.import_sql(self.bundle)
        (self.root / "load.psql").write_text(sql)
        bsha, ssha = flow.digest(self.bundle), flow.p.file_hash(self.root / "load.psql")
        self.assertEqual(
            apply.sealed_bundle(self.root, bsha, ssha, 1, 1)[0], self.bundle
        )
        with self.assertRaisesRegex(ValueError, "EXPECTED_SCOPE_MISMATCH"):
            apply.sealed_bundle(self.root, bsha, ssha, 761, 10)
        (self.root / "load.psql").write_text(sql + "SELECT 1;\n")
        with self.assertRaisesRegex(ValueError, "REVIEWED_BUNDLE_CHANGED"):
            apply.sealed_bundle(self.root, bsha, ssha, 1, 1)

    def test_credentials_are_runtime_only_and_tls_verification_is_required(self):
        dotenv = self.root / ".env"
        dotenv.write_text(
            "PROD_DIRECT_URL='postgresql://postgres."
            + apply.REF
            + ":synthetic%21@"
            + apply.HOST
            + ":5432/postgres'\nSUPABASE_URL=https://"
            + apply.REF
            + ".supabase.co\n"
        )
        ca = self.root / "ca.crt"
        ca.write_text("Synthetic CA fixture")
        env, target = apply.connection_env(dotenv, ca)
        self.assertEqual(env["PGPASSWORD"], "synthetic!")
        self.assertEqual(env["PGSSLMODE"], "verify-full")
        self.assertNotIn("synthetic!", json.dumps(target))
        self.assertNotIn("postgresql://", json.dumps(target))
        dotenv.write_text(dotenv.read_text().replace(apply.HOST, "other.example"))
        with self.assertRaisesRegex(ValueError, "EXACT_PRODUCTION_TARGET_REQUIRED"):
            apply.connection_env(dotenv, ca)

    def test_psql_arguments_never_include_password_or_dsn_and_no_retry(self):
        response = subprocess.CompletedProcess([], 0, "{}\n", "")
        with patch.object(apply.subprocess, "run", return_value=response) as run:
            transport, _ = apply.run_psql(
                "psql", {"PGPASSWORD": "fixture-secret"}, "SELECT 1", self.root, "read"
            )
        self.assertEqual(transport["returncode"], 0)
        argv = run.call_args.args[0]
        self.assertNotIn("fixture-secret", str(argv))
        self.assertNotIn("postgresql://", str(argv))
        self.assertEqual(run.call_count, 1)
        with patch.object(
            apply.subprocess, "run", side_effect=subprocess.TimeoutExpired("psql", 1)
        ) as run:
            transport, _ = apply.run_psql("psql", {}, "SELECT 1", self.root, "timeout")
        self.assertTrue(transport["timed_out"])
        self.assertIsNone(transport["returncode"])
        self.assertEqual(run.call_count, 1)

    def test_native_hash_manifest_is_sealed_and_bound_to_exact_scope(self):
        hashes = {
            "format": "postgres-jsonb-text-sha256-v1",
            "bundle_sha256": flow.digest(self.bundle),
            "postgres_version": "170006",
            "tables": {
                table: [
                    (
                        {
                            name: row[name]
                            for name in (
                                ["id"]
                                if table != "content_sources"
                                else apply.TABLE_FIELDS[table]
                            )
                        }
                        | {"row_sha256": "a" * 64}
                    )
                    for row in self.bundle[table]
                ]
                for table in apply.TABLE_FIELDS
            },
        }
        path = self.root / "expected-row-hashes.json"
        path.write_text(json.dumps(hashes))
        self.assertEqual(
            apply.sealed_row_hashes(path, flow.p.file_hash(path), self.bundle), hashes
        )
        with self.assertRaisesRegex(ValueError, "NATIVE_HASH_MANIFEST_CHANGED"):
            apply.sealed_row_hashes(path, "0" * 64, self.bundle)
        hashes["tables"]["content_items"][0][
            "id"
        ] = "00000000-0000-5000-8000-000000000099"
        path.write_text(json.dumps(hashes))
        with self.assertRaisesRegex(ValueError, "NATIVE_HASH_SCOPE_MISMATCH"):
            apply.sealed_row_hashes(path, flow.p.file_hash(path), self.bundle)
        query = apply.expected_row_hash_sql(self.bundle)
        self.assertIn("BEGIN READ ONLY", query)
        self.assertIn("x.doc::text", query)
        self.assertNotIn("study.hash_json", query)
        self.assertNotIn("INSERT INTO", query)

    def test_duplicate_primary_keys_and_unclosed_references_are_rejected(self):
        for table in apply.TABLE_FIELDS:
            wrong = copy.deepcopy(self.bundle)
            wrong[table].append(copy.deepcopy(wrong[table][0]))
            with self.subTest(table=table):
                with self.assertRaisesRegex(ValueError, "DUPLICATE_PRIMARY_KEY"):
                    apply.validate_bundle_rows(wrong)
        wrong = copy.deepcopy(self.bundle)
        wrong["content_revisions"][0][
            "item_id"
        ] = "00000000-0000-5000-8000-000000000099"
        with self.assertRaisesRegex(ValueError, "REFERENTIAL_COVERAGE"):
            apply.validate_bundle_rows(wrong)
        wrong = copy.deepcopy(self.bundle)
        wrong["content_items"][0]["extra"] = "unexpected"
        with self.assertRaisesRegex(ValueError, "ROW_FIELDS"):
            apply.validate_bundle_rows(wrong)

    def test_native_verifier_does_not_trust_claimed_hashes(self):
        chunks = apply.native_verifier_chunks(self.bundle)

        def native_rows(chunk, char):
            return {
                table: [
                    (
                        {
                            name: row[name]
                            for name in (
                                ["id"]
                                if table != "content_sources"
                                else apply.TABLE_FIELDS[table]
                            )
                        }
                        | {"row_sha256": char * 64}
                    )
                    for row in chunk[table]
                ]
                for table in apply.TABLE_FIELDS
            }

        claimed = {
            "format": "postgres-jsonb-text-sha256-v1",
            "bundle_sha256": flow.digest(self.bundle),
            "postgres_version": "170006",
            "tables": native_rows(self.bundle, "a"),
        }

        def recompute(psql, env, sql, receipts, label):
            index = int(label.rsplit("-", 1)[-1])
            chunk = chunks[index]
            return {"returncode": 0, "timed_out": False}, json.dumps(
                {
                    "format": "postgres-jsonb-text-sha256-v1",
                    "bundle_sha256": flow.digest(chunk),
                    "postgres_version": "170006",
                    "tables": native_rows(chunk, "b"),
                }
            )

        with patch.object(apply, "run_psql", side_effect=recompute) as execute:
            with self.assertRaisesRegex(
                ValueError, "NATIVE_HASHES_DIFFER_FROM_EXACT_BUNDLE"
            ):
                apply.verify_native_manifest(
                    "psql", {}, self.bundle, claimed, self.root
                )
        self.assertEqual(execute.call_count, len(chunks))
        self.assertFalse((self.root / "execution-intent.json").exists())
        proof = json.loads((self.root / "native-hash-verification.json").read_text())
        self.assertEqual(proof["status"], "failed")
        for chunk in chunks:
            self.assertLessEqual(
                len(apply.expected_row_hash_sql(chunk).encode()), 512000
            )

    def test_baseline_lock_and_changed_clock_refusal_precede_mutations(self):
        sql = apply.guarded_sql(
            provenance.import_sql(self.bundle), self.snapshot(False)
        )
        self.assertLess(sql.index("FOR SHARE"), sql.index("INSERT INTO study"))
        self.assertIn("PROVENANCE_CATALOG_CHANGED_SINCE_PREFLIGHT", sql)
        self.assertIn("IS DISTINCT FROM 17", sql)
        query = apply.snapshot_sql({"tables": {k: [] for k in apply.TABLE_FIELDS}})
        self.assertIn("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY", query)
        self.assertNotIn("INSERT INTO", query)
        for table in apply.TABLE_FIELDS:
            self.assertIn("study." + table, query)
        self.assertIn("published_source_revisions", query)
        self.assertIn("published_content_revisions", query)


if __name__ == "__main__":
    unittest.main()
