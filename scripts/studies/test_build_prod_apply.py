"""Static tests of the generated apply bundle (no database, no network).

Run: python -m unittest discover -s scripts/studies -p 'test_build_prod_apply.py'
"""

from contextlib import redirect_stderr, redirect_stdout
import hashlib
import io
from pathlib import Path
import re
import tempfile
import unittest
from unittest.mock import patch

import build_prod_apply as bpa

REVOKE_ALL = "REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA study FROM PUBLIC, anon, "
LOCAL_CODES = (
    "STUDY_INVALID_LOCAL_MODE",
    "STUDY_LOCAL_HOST_REQUIRED",
    "STUDY_LOCAL_RUNTIME_REQUIRED",
)
MARKERS = (
    "release_adoption_epochs",
    "HISTORICAL_ADOPTION_IMMUTABLE",
    "newer.revision_no>rel.revision_no",
    "telemetry_daily_section_check",
    "simulado",
)
PENDING_TOKENS = (
    "RETURN false",
    "RETURN true",
    "STUDY_MIGRATION_SHA_MISMATCH",
    "STUDY_MIGRATION_PREDECESSOR_MISSING",
    "STUDY_SCHEMA_WITHOUT_LEDGER",
)
PRELUDE_TOKENS = (
    "current_user <> 'postgres'",
    "150000",
    "STUDY_PRELUDE_PGCRYPTO_NOT_IN_EXTENSIONS",
    "STUDY_PRELUDE_UNSUPPORTED_VECTOR_SCHEMA",
)
PROBES = (
    "accepted_seq",
    "'blueprint'",
    "supersedes_event_id",
    "study.agent_review_runs",
    "study.content_imports",
    "study.import_content_bundle",
)
OK_BODY = "BEGIN;\nSELECT 1;\nCOMMIT;\n"


def run_main(argv):
    out, err = io.StringIO(), io.StringIO()
    with redirect_stdout(out), redirect_stderr(err):
        code = bpa.main(argv)
    return code, err.getvalue()


class BundleTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.migs = bpa.load_migrations()
        cls.sha12, cls.text = bpa.build(cls.migs)

    def migration(self, version):
        return next(m for m in self.migs if m.version == version)

    # --- header and local-mode guards -------------------------------------------
    def test_on_error_stop_is_the_first_line(self):
        self.assertEqual(self.text.split("\n", 1)[0], "\\set ON_ERROR_STOP on")

    def test_local_mode_given_defaults_before_the_defined_test(self):
        t = self.text
        default = t.index("\\set local_mode_given false")
        defined = t.index("\\if :{?local_mode}")
        self.assertLess(default, defined)
        self.assertLess(defined, t.index("\\set local_mode_given true"))

    def test_refusals_are_sql_errors_before_any_ddl(self):
        t = self.text
        self.assertNotIn("\\quit", t)
        ddl = t.index("CREATE SCHEMA IF NOT EXISTS study_ops")
        for code in LOCAL_CODES:
            with self.subTest(code=code):
                self.assertIn(f"THEN '0' ELSE '{code}' END)::int", t)
                self.assertLess(t.index(code), ddl)
        self.assertIn("IN ('127.0.0.1', 'localhost') AND :'PORT' = '58422'", t)
        self.assertIn("project_id = 'nofluxo-studies-local-20261012'", t)

    def test_schema_migrations_inserts_only_under_local_mode(self):
        t = self.text
        pattern = r"INSERT INTO supabase_migrations\.schema_migrations"
        inserts = [m.start() for m in re.finditer(pattern, t)]
        self.assertEqual(len(inserts), len(self.migs))
        for pos in inserts:
            before = t[:pos]
            self.assertGreater(
                before.rfind("\\if :local_mode_given"), before.rfind("\\endif")
            )

    # --- order, shas, ledger ------------------------------------------------------
    def test_order_shas_and_predecessors(self):
        pattern = r"migration_pending\('(\d+)','([0-9a-f]{64})',(NULL|'\d+')\) AS"
        found = re.findall(pattern, self.text)
        self.assertEqual([f[0] for f in found], [m.version for m in self.migs])
        prev = "NULL"
        for (version, sha, previous), m in zip(found, self.migs):
            with self.subTest(version=version):
                self.assertEqual(sha, hashlib.sha256(m.path.read_bytes()).hexdigest())
                self.assertEqual(previous, prev)
            prev = f"'{version}'"
        claims = re.findall(r"claim_migration\('(\d+)','([0-9a-f]{64})'", self.text)
        self.assertEqual(claims, [(m.version, m.sha256) for m in self.migs])

    def test_every_file_runs_in_its_own_guarded_transaction(self):
        pattern = r"\\if :pending\n.*?\n\\endif\n(?=-- ----|DO \$complete\$)"
        blocks = re.findall(pattern, self.text, flags=re.S)
        self.assertEqual(len(blocks), len(self.migs))
        for b in blocks:
            self.assertIn("BEGIN;\nSET LOCAL lock_timeout = '3s'", b)
            self.assertTrue(b.rstrip().endswith("COMMIT;\n\\endif"))

    def test_completeness_assertion_counts_and_shas(self):
        n = len(self.migs)
        counted = f"(SELECT count(*) FROM study_ops.migration_ledger) <> {n}"
        self.assertIn(counted, self.text)
        tail = self.text[self.text.index("DO $complete$") :]
        self.assertEqual(len(re.findall(r"\('\d{12}','[0-9a-f]{64}'\)", tail)), n)
        self.assertIn("SELECT study_ops.verify_chain('full')", tail)

    def test_verify_chain_has_a_single_body(self):
        create = "CREATE OR REPLACE FUNCTION study_ops."
        self.assertEqual(self.text.count(create + "verify_chain"), 1)
        for fn in ("migration_pending", "claim_migration"):
            self.assertEqual(self.text.count(create + fn), 1)
        for marker in MARKERS:
            self.assertIn(marker, self.text)

    def test_migration_pending_never_returns_null(self):
        start = self.text.index("FUNCTION study_ops.migration_pending")
        end = self.text.index("FUNCTION study_ops.claim_migration")
        body = self.text[start:end]
        for token in PENDING_TOKENS:
            self.assertIn(token, body)
        self.assertNotIn("RETURN NULL", body)

    def test_prelude_asserts(self):
        for token in PRELUDE_TOKENS:
            self.assertIn(token, self.text)
        self.assertIn("SET LOCAL lock_timeout = '3s'", self.text)

    def test_baseline_vector_schema_is_updated_inside_the_0014_transaction(self):
        start = self.text.index("claim_migration('202610120014'")
        block = self.text[start : self.text.index("COMMIT;", start)]
        self.assertIn("UPDATE study_ops.baseline SET vector_schema", block)
        created = block.index("CREATE EXTENSION vector")
        self.assertLess(created, block.index("UPDATE study_ops.baseline"))

    def test_adopt_ledgered_blocks(self):
        t = self.text
        for code in (
            "STUDY_UNSUPPORTED_LOCAL_HISTORY",
            "STUDY_ADOPT_LEDGER_NOT_EMPTY",
            "STUDY_LEDGER_EMPTY",
        ):
            self.assertIn(code, t)
        stage = "CASE WHEN v_case = 'A' THEN 'pre_hardening' ELSE 'full' END"
        self.assertIn(f"verify_chain({stage})", t)
        for probe in PROBES:
            self.assertIn(probe, t)

    # --- hardening of the prelude, verify_chain and the importer ------------------------
    def verify_body(self):
        start = self.text.index("FUNCTION study_ops.verify_chain")
        return self.text[
            start : self.text.index(
                "REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA study_ops", start
            )
        ]

    def prelude_text(self):
        return self.text[: self.text.index("CREATE SCHEMA IF NOT EXISTS study_ops")]

    def test_scratch_marker_counts_only_in_a_scratch_named_database(self):
        like = "current_database() LIKE 'study\\_scratch\\_%'"
        scratch = f"scratch := {like} AND to_regclass('study_ops.scratch_marker') IS NOT NULL;"
        self.assertIn(scratch, self.verify_body())
        body = self.migration("202610120021").body
        importer = f"v_scratch:={like} AND to_regclass('study_ops.scratch_marker') IS NOT NULL;"
        self.assertIn(importer, body)
        self.assertNotIn(
            "IF to_regclass('study_ops.scratch_marker') IS NULL THEN RAISE", body
        )

    def test_prod_mode_prelude_refuses_before_any_ddl(self):
        pre = self.prelude_text()
        branches = pre[pre.index("\\if :local_mode_given\n\\elif :bare_given") :]
        for code in (
            "STUDY_PRELUDE_SCRATCH_MARKER_PRESENT",
            "STUDY_PRELUDE_ADMINS_MISSING",
            "STUDY_PRELUDE_ADMINS_WITHOUT_RLS",
            "STUDY_PRELUDE_VECTOR_NOT_IN_PUBLIC",
        ):
            with self.subTest(code=code):
                self.assertIn(code, branches[branches.index("\\else") :])
        self.assertIn("relrowsecurity", branches)
        self.assertIn("IS DISTINCT FROM 'public'", branches)
        # local modes keep their own guards: the prod requirements sit in the \else branch only
        self.assertTrue(branches.rstrip().endswith("\\endif"))

    def test_allow_bare_is_a_scratch_only_escape_hatch(self):
        pre = self.prelude_text()
        self.assertIn("\\if :{?allow_bare}", pre)
        bare = pre[pre.index("DO $bare$") : pre.index("$bare$;")]
        self.assertIn("current_database() NOT LIKE 'study\\_scratch\\_%'", bare)
        self.assertIn("STUDY_PRELUDE_ALLOW_BARE_REQUIRES_SCRATCH_DATABASE", bare)

    def test_ledger_with_unknown_versions_is_refused_before_any_ddl(self):
        pre = self.prelude_text()
        self.assertIn("STUDY_PRELUDE_LEDGER_NEWER_THAN_BUNDLE", pre)
        known = "ARRAY[" + ",".join(f"'{m.version}'" for m in self.migs) + "]::text[]"
        self.assertIn(f"l.version <> ALL ({known})", pre)
        self.assertNotIn("@@", self.text)

    def test_verify_chain_full_denies_service_role_the_importer_functions(self):
        body = self.verify_body()
        self.assertIn("p_stage = 'full'", body)
        for sig in (
            "study.import_content_bundle(text,jsonb,text)",
            "study.verify_content_import(text)",
            "study.record_agent_validation(uuid,uuid)",
        ):
            with self.subTest(sig=sig):
                self.assertIn(f"'{sig}'", body)
        self.assertIn("has_function_privilege('service_role'", body)
        self.assertIn("'function_executable:service_role:'", body)

    def test_importer_refuses_placeholder_runs_by_their_own_fields(self):
        body = self.migration("202610120021").body
        check = body[body.index("The staged review_run is bound") :]
        check = check[: check.index("END IF;")]
        for token in (
            "NOT v_scratch",
            "s.entity='review_run'",
            "unvalidated_dry'='true'",
            "rubric_version' LIKE 'UNVALIDATED%'",
            "model_resolved'='none'",
            "STUDY_IMPORT_UNVALIDATED_BUNDLE_REFUSED",
        ):
            with self.subTest(token=token):
                self.assertIn(token, check)
        # the run check comes after the staged shas are bound to the manifest
        self.assertLess(
            body.index("BUNDLE_STAGING_MISMATCH"),
            body.index("The staged review_run is bound"),
        )

    def test_scratch_helpers_refuse_outside_scratch_databases(self):
        gen = (
            bpa.REPO_ROOT / "scripts/studies/ci/build_synthetic_bundle.ts"
        ).read_text()
        self.assertIn("STUDY_SCRATCH_CONSTANTS_REFUSED", gen)
        self.assertIn("current_database() NOT LIKE 'study\\\\_scratch\\\\_%'", gen)
        sql = (bpa.REPO_ROOT / "scripts/studies/ci/synthetic_staging.sql").read_text()
        self.assertIn("current_database() NOT LIKE 'study\\_scratch\\_%'", sql)
        for name in ("rehearse_prod_import.sh", "ci/scratch_checks.sh"):
            with self.subTest(name=name):
                text = (bpa.REPO_ROOT / "scripts/studies" / name).read_text()
                self.assertIn("STUDY_SCRATCH_MARK_REFUSED", text)

    # --- migration sources ----------------------------------------------------------
    def test_0020_0021_0027_and_0029_end_with_the_blanket_revoke(self):
        for version in ("202610120020", "202610120021", "202610120027", "202610120029"):
            lines = self.migration(version).body.rstrip().split("\n")
            code = [x for x in lines if x.strip() and not x.lstrip().startswith("--")]
            self.assertEqual(code[-1], REVOKE_ALL + "authenticated;", version)

    def test_study_ops_is_only_referenced_by_plpgsql_in_the_migrations(self):
        # SQL-language functions are validated at creation; the CLI path never
        # creates study_ops.
        pattern = (
            r"CREATE (?:OR REPLACE )?FUNCTION[^;$]*?LANGUAGE\s+sql"
            r"[^$]*\$\$(.*?)\$\$"
        )
        for m in self.migs:
            for fn in re.finditer(pattern, m.body, flags=re.S | re.I):
                self.assertNotIn("study_ops", fn.group(1), m.version)

    def test_0014_resolves_the_vector_schema_dynamically(self):
        body = self.migration("202610120014").body
        self.assertNotIn("extensions.vector(512)", body)
        self.assertIn("UNSUPPORTED_VECTOR_SCHEMA", body)
        self.assertIn("embedding %I.vector(512)", body)

    def test_cgu_constants_match_the_blueprint_file(self):
        body = self.migration("202610120021").body
        self.assertIn(f"SELECT '{bpa.blueprint_hash()}'::text", body)
        self.assertIn(f"SELECT '{bpa.CGU_SUBJECT_ID}'::uuid", body)
        self.assertIn(bpa.blueprint_hash(), self.text)

    def test_importer_does_not_join_staging_with_large_target_tables(self):
        # A join on a document expression degrades 300x when the planner statistics of
        # the target are stale (rolled-back dry run + autovacuum): hashes are checked
        # from the staged fields instead.
        body = self.migration("202610120021").body
        self.assertNotIn("IS DISTINCT FROM t.payload_hash", body)
        self.assertNotIn("IS DISTINCT FROM t.contract_hash", body)
        self.assertIn("study.hash_json(x.payload)", body)
        self.assertIn("study.topic_contract_hash(x.title", body)

    def test_blueprint_drift_fails_the_build(self):
        wrong = patch.object(bpa, "blueprint_hash", return_value="0" * 64)
        with wrong, self.assertRaisesRegex(bpa.BuildError, "BLUEPRINT_CONSTANT_DRIFT"):
            bpa.build(self.migs)

    def test_jsonb_text_matches_postgres_canonical_form(self):
        # Reference strings produced by PostgreSQL 17 `'...'::jsonb::text`.
        value = {"b": 1, "aa": [True, None, 'x"y'], "a": {"z": 2, "y": 3}}
        expected = '{"a": {"y": 3, "z": 2}, "b": 1, "aa": [true, null, "x\\"y"]}'
        self.assertEqual(bpa.jsonb_text(value), expected)
        self.assertEqual(bpa.jsonb_text("tab\té\u0001"), '"tab\\té\\u0001"')

    # --- adopt: probes, prefixes, fingerprints (plans 2026-10-18 section 7.1 and 2026-10-19 addendum v2.1) --------------------
    def adopt_text(self):
        start = self.text.index("DO $adopt$")
        return self.text[start : self.text.index("$adopt$;", start + 10)]

    def test_every_source_above_case_b_has_a_probe_and_the_build_fails_without_it(self):
        above = [m.version for m in self.migs if m.version > bpa.ADOPT_CASE_B_LAST]
        self.assertIn("202610120027", above)
        # a probe for a version that is not in the sources (yet) is harmless; a source without a probe is not
        self.assertLessEqual(set(above), set(bpa.ADOPT_PROBES))
        for version in above:
            with self.subTest(version=version):
                missing = {k: v for k, v in bpa.ADOPT_PROBES.items() if k != version}
                with patch.object(bpa, "ADOPT_PROBES", missing):
                    with self.assertRaisesRegex(bpa.BuildError, "ADOPT_PROBE_MISSING"):
                        bpa.build(self.migs)
        # the probe text is generated for every version, guarded by the prefix end
        adopt = self.adopt_text()
        for version in above:
            self.assertIn(
                f"v_last >= '{version}' AND NOT ({bpa.ADOPT_PROBES[version]})", adopt
            )
            self.assertIn(
                f"STUDY_ADOPT_PROBE_FAILED ({version[-4:]} objects missing)", adopt
            )
        self.assertIn(
            "pg_trigger WHERE tgname = 'study_erase_learner_before_auth_delete'", adopt
        )

    def test_any_source_prefix_from_case_b_is_adoptable_and_the_ledger_gets_exactly_that_prefix(
        self,
    ):
        adopt = self.adopt_text()
        versions = [m.version for m in self.migs]
        first = len([v for v in versions if v <= bpa.ADOPT_CASE_B_LAST])
        for k in range(first, len(versions) + 1):
            with self.subTest(prefix=versions[k - 1]):
                hist = bpa.text_array(versions[:k])
                self.assertIn(
                    f"ELSIF hist = {hist} THEN v_case := 'B'; v_last := '{versions[k - 1]}';",
                    adopt,
                )
        for k in range(len(versions) + 1, len(versions) + 2):
            self.assertNotIn(bpa.text_array(versions + ["x"]), adopt)
        # a shorter history (0001-0020) is not adoptable
        self.assertNotIn(bpa.text_array(versions[: first - 1]), adopt)
        self.assertIn("WHERE v.version <= v_last", adopt)
        for m in self.migs:
            self.assertIn(f"('{m.version}','{m.sha256}')", adopt)

    def test_verify_chain_never_requires_the_existence_of_a_later_migration_object(
        self,
    ):
        body = self.verify_body()
        anchor = "IF to_regclass('study.comment_blocks') IS NOT NULL THEN"
        self.assertIn(anchor, body)
        before, after = body.split(anchor, 1)
        for token in (
            "comment_",
            "user_erasure",
            "erase_learner",
            "_erase_",
            "authorship",
            "study_private",
            "production_runtime",
            "university",
        ):
            with self.subTest(token=token):
                self.assertNotIn(token, before)
        self.assertNotIn("function_missing:study.comment", body)
        # the checks behind the anchor: guard and erasure function
        for token in (
            "to_regprocedure('study._comment_update_guard()')",
            "position('user_erasure' IN",
            "to_regprocedure('study.erase_learner_on_auth_delete()')",
            "'search_path=\"\"' = ANY",
            "erasure_function_incomplete:",
        ):
            with self.subTest(token=token):
                self.assertIn(token, after)
        for table in (
            "comment_blocks",
            "comment_block_actions",
            "community_terms_acceptances",
            "comment_suspensions",
        ):
            self.assertIn(f"'{table}'", after)
        # function_missing only for the three importer functions that exist since 0021
        self.assertEqual(body.count("'function_missing:'"), 1)

    def test_verify_chain_erasure_checks_follow_the_0029_body_only_when_it_exists(
        self,
    ):
        # addendum v2 row 1: with study._erase_learner present the tables must be in ITS body and the trigger function must
        # delegate; without it (prefix 0027/0028) the 0027 check on the trigger body stays. The 0029 anchor sits INSIDE the
        # comment_blocks anchor, so it never precedes it and never requires existence.
        body = self.verify_body()
        outer = body.index("IF to_regclass('study.comment_blocks') IS NOT NULL THEN")
        inner_anchor = (
            "IF to_regprocedure('study._erase_learner(uuid)') IS NOT NULL THEN"
        )
        self.assertEqual(body.count(inner_anchor), 1)
        inner = body.index(inner_anchor)
        self.assertGreater(inner, outer)
        tables = body.index("FOR tbl IN SELECT u FROM unnest(ARRAY['comment_blocks'")
        self.assertGreater(tables, inner)
        delegating = "position('study._erase_learner' IN coalesce(g_src, '')) = 0"
        self.assertIn(delegating, body[inner:tables])
        self.assertIn("'erasure_trigger_not_delegating'", body)
        self.assertIn("'erasure_body_unsafe'", body)
        # g_src is re-read from _erase_learner BEFORE the table loop and AFTER the delegation check
        reread = body.index(
            "WHERE p.oid = to_regprocedure('study._erase_learner(uuid)')"
        )
        self.assertLess(body.index(delegating), reread)
        self.assertLess(reread, tables)
        # maintainer-only functions: never executable by service_role / study_learner when they exist
        for sig in (
            "study._erase_refusal(uuid)",
            "study._erase_learner(uuid)",
            "study.erase_learner_on_auth_delete()",
            "study.apagar_dados_da_conta(uuid)",
            "study.apagar_lote_de_estudo(uuid,integer,integer)",
            "study._content_revision_sealed()",
            "study.transferir_autoria_editorial(uuid,uuid)",
        ):
            with self.subTest(sig=sig):
                self.assertIn(f"'{sig}'", body[inner:tables])
        self.assertIn("WHERE to_regprocedure(u.sig) IS NOT NULL", body)
        self.assertIn("'authorship_transfer_table_exposed'", body)
        self.assertIn("'content_revision_sealed_unsafe'", body)

    def test_function_body_extractor_handles_both_dollar_tags(self):
        text = (
            "CREATE FUNCTION study.a() RETURNS int LANGUAGE sql AS $$ SELECT 1 $$;\n"
            "CREATE OR REPLACE FUNCTION study.b(x int) RETURNS int LANGUAGE plpgsql\n SET search_path = '' AS $fn$\nBEGIN RETURN $$q$$; END\n$fn$;\n"
        )
        self.assertEqual(bpa.function_body(text, "study.a()"), " SELECT 1 ")
        self.assertEqual(
            bpa.function_body(text, "study.b(integer)"), "\nBEGIN RETURN $$q$$; END\n"
        )
        self.assertIsNone(bpa.function_body(text, "study.c()"))
        with self.assertRaisesRegex(bpa.BuildError, "unterminated"):
            bpa.function_body(
                "CREATE FUNCTION study.d() RETURNS int AS $fn$ x", "study.d()"
            )

    def test_fingerprints_use_the_highest_source_that_defines_the_function(self):
        prints = bpa.fingerprints(self.migs)
        self.assertEqual(sorted(prints), sorted(bpa.FINGERPRINT_FUNCTIONS))
        texts = {m.version: m.path.read_text() for m in self.migs}
        ends = [m.version for m in self.migs if m.version >= bpa.FINGERPRINT_FROM]
        for sig in bpa.FINGERPRINT_FUNCTIONS:
            with self.subTest(sig=sig):
                expected = {}
                current = None
                for m in self.migs:
                    body = bpa.function_body(texts[m.version], sig)
                    if body is not None:
                        current = hashlib.md5(body.encode()).hexdigest()
                    if current is not None and m.version in ends:
                        expected[m.version] = current
                self.assertEqual(prints[sig], expected)
        # a function born in 0029 is expected only by prefixes that end at 0029 (addendum v2 row 2 / v2.1 item 3)
        for sig in (
            "study._erase_refusal(uuid)",
            "study._erase_learner(uuid)",
            "study.apagar_dados_da_conta(uuid)",
            "study.apagar_lote_de_estudo(uuid,integer,integer)",
            "study._content_revision_sealed()",
            "study.transferir_autoria_editorial(uuid,uuid)",
        ):
            self.assertEqual(
                sorted(prints[sig]),
                [m.version for m in self.migs if m.version >= "202610120029"],
                sig,
            )
        # the guard and the trigger function keep the 0027 body for prefixes 0027 and 0028 and take the 0029 body (trigger only) after
        guard = prints["study._comment_update_guard()"]
        self.assertEqual(len(set(guard.values())), 1)
        trigger = prints["study.erase_learner_on_auth_delete()"]
        self.assertEqual(trigger["202610120027"], trigger["202610120028"])
        self.assertNotEqual(trigger["202610120027"], trigger["202610120029"])
        body29 = bpa.function_body(
            texts["202610120029"], "study.erase_learner_on_auth_delete()"
        )
        self.assertIn("PERFORM study._erase_learner(OLD.id)", body29)
        # the 0026 body of the erasure function is NOT the expected one for a prefix that contains 0027
        old = bpa.function_body(
            texts["202610120026"], "study.erase_learner_on_auth_delete()"
        )
        self.assertNotIn(hashlib.md5(old.encode()).hexdigest(), self.text)
        adopt = self.adopt_text()
        self.assertIn("STUDY_ADOPT_FINGERPRINT_MISMATCH (recrie o banco local)", adopt)
        for sig, by_end in prints.items():
            for end, md5 in by_end.items():
                self.assertIn(f"WHEN '{end}' THEN '{md5}'", adopt)
            # gated by the first prefix end that expects the function
            first = min(by_end)
            self.assertIn(f"v_last >= '{first}' AND md5(", adopt)
        # 0024-0026 prefixes are probe-only: the comparison starts at FINGERPRINT_FROM
        self.assertEqual(bpa.FINGERPRINT_FROM, "202610120027")
        self.assertIn(f"v_last >= '{bpa.FINGERPRINT_FROM}' AND md5(", adopt)
        # prefixes 0027 and 0028 (sources run up to 0029) must not look for a 0029 function body
        for sig in ("study._erase_learner(uuid)", "study._content_revision_sealed()"):
            gate = re.search(
                r"IF v_case = 'B' AND v_last >= '(\d+)' AND md5\(coalesce\(\(SELECT p\.prosrc FROM pg_proc p "
                r"WHERE p\.oid = to_regprocedure\('" + re.escape(sig) + r"'\)\)",
                adopt,
            )
            self.assertIsNotNone(gate, sig)
            self.assertEqual(gate.group(1), "202610120029")

    def test_adopt_fingerprints_exist_for_prefixes_0027_and_0028_with_sources_up_to_0029(
        self,
    ):
        adopt = self.adopt_text()
        for end in ("202610120027", "202610120028", "202610120029"):
            self.assertIn(
                f"ELSIF hist = {bpa.text_array([m.version for m in self.migs if m.version <= end])} THEN v_case := 'B'; v_last := '{end}';",
                adopt,
            )
        trigger = bpa.fingerprints(self.migs)["study.erase_learner_on_auth_delete()"]
        case = (
            "CASE v_last "
            + " ".join(
                f"WHEN '{version}' THEN '{value}'" for version, value in trigger.items()
            )
            + " END"
        )
        self.assertIn(case, adopt)

    def test_completeness_checks_the_required_objects_of_the_0027_after_the_last_file(
        self,
    ):
        self.assertEqual(
            sorted(bpa.REQUIRED_OBJECTS),
            [
                "202610120027",
                "202610120029",
                "202610120030",
                "202610120032",
                "202610120033",
            ],
        )
        body = self.migration("202610120027").body
        labels = [label for label, _ in bpa.REQUIRED_OBJECTS["202610120027"]]
        for name in re.findall(r"CREATE POLICY (production_\w+) ON study\.(\w+)", body):
            self.assertIn(f"policy {name[1]}.{name[0]}", labels)
        for name in re.findall(
            r"CREATE (?:OR REPLACE )?FUNCTION (study\.\w+)\(([^)]*)\)", body
        ):
            if name[0] == "study.erase_learner_on_auth_delete":
                continue
            signature = (
                name[0]
                + "("
                + ",".join(a.split()[-1] for a in name[1].split(",") if a.strip())
                + ")"
            )
            self.assertIn(signature, labels)
        for table in re.findall(r"CREATE TABLE study\.(\w+)", body):
            self.assertIn(table, labels)
        self.assertIn("trigger study_comments_guard", labels)
        tail = self.text[self.text.index("DO $complete$") :]
        self.assertLess(tail.index("DO $complete$"), tail.index("DO $objects$"))
        self.assertLess(
            tail.index("DO $objects$"),
            tail.index("SELECT study_ops.verify_chain('full')"),
        )
        self.assertIn("STUDY_CHAIN_INCOMPLETE (missing %)", tail)
        # existence is never part of verify_chain
        self.assertNotIn("production_comment_select", self.verify_body())

    def test_completeness_checks_every_object_created_by_0029(self):
        body = self.migration("202610120029").body
        labels = [label for label, _ in bpa.REQUIRED_OBJECTS["202610120029"]]
        created = re.findall(r"CREATE FUNCTION (study\.\w+)\(([^)]*)\)", body)
        self.assertEqual(len(created), 6)
        for name, args in created:
            sig = (
                name
                + "("
                + ",".join(
                    {"int": "integer"}.get(a.split()[-1], a.split()[-1])
                    for a in args.split(",")
                    if a.strip()
                )
                + ")"
            )
            self.assertIn(sig, labels)
        self.assertEqual(
            sorted(bpa.FUNCTIONS_0029),
            sorted(l for l in labels if l.startswith("study.") and "(" in l),
        )
        for table in re.findall(r"CREATE TABLE ([\w.]+)", body):
            self.assertIn(table, labels)
        indexes = re.findall(r"CREATE INDEX (\w+) ON study\.", body)
        self.assertEqual(sorted(indexes), sorted(bpa.INDEXES_0029))
        self.assertEqual(len(indexes), 15)
        for name in indexes:
            self.assertIn(f"index study.{name}", labels)
        self.assertIn(
            "trigger content_revision_sealed uses _content_revision_sealed", labels
        )
        tail = self.text[self.text.index("DO $objects$") :]
        self.assertIn("to_regprocedure('study._erase_learner(uuid)') IS NOT NULL", tail)

    def test_0029_is_a_plain_transaction_with_safe_function_bodies(self):
        m = self.migration("202610120029")
        raw = m.path.read_text()
        self.assertNotIn("\r", raw)
        code = [
            x for x in raw.split("\n") if x.strip() and not x.lstrip().startswith("--")
        ]
        self.assertEqual(code[0], "BEGIN;")
        self.assertEqual(
            code[-2],
            "REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA study FROM PUBLIC, anon, authenticated;",
        )
        self.assertEqual(code[-1], "COMMIT;")
        self.assertEqual(
            sum(
                1
                for x in raw.split("\n")
                if x.strip() in ("BEGIN;", "COMMIT;", "END;", "ROLLBACK;")
            ),
            2,
        )
        bodies = re.findall(r"\$fn\$(.*?)\$fn\$", m.body, flags=re.S)
        self.assertEqual(len(bodies), 7)
        checked = 0
        for fn in bodies:
            stripped = "\n".join(line.split("--")[0] for line in fn.split("\n"))
            for stmt in stripped.split(";"):
                for hit in re.finditer(
                    r"(?<!DO )\b(UPDATE\s+[\w.]+\s+SET|DELETE\s+FROM\s+[\w.]+)", stmt
                ):
                    checked += 1
                    self.assertIn("WHERE", stmt[hit.start() :], stmt.strip()[:120])
        self.assertGreaterEqual(checked, 35)
        # every function: SECURITY DEFINER with an empty search_path, owned by postgres, revoked from the client roles
        for fn in (
            "study._erase_refusal(uuid)",
            "study._erase_learner(uuid)",
            "study.erase_learner_on_auth_delete()",
            "study.apagar_dados_da_conta(uuid)",
            "study.apagar_lote_de_estudo(uuid, int, int)",
            "study._content_revision_sealed()",
            "study.transferir_autoria_editorial(uuid, uuid)",
        ):
            self.assertIn(f"ALTER FUNCTION {fn} OWNER TO postgres;", m.body)
        self.assertEqual(m.body.count("SECURITY DEFINER SET search_path = ''"), 7)
        self.assertIn("service_role, study_learner;", m.body)
        # lock keys of the batches: the trigger keys 714007 and 17 (not the comment-section key)
        batch = bpa.function_body(
            raw, "study.apagar_lote_de_estudo(uuid,integer,integer)"
        )
        self.assertIn("714007", batch)
        self.assertIn("17)", batch)
        self.assertNotIn("812041", batch)
        self.assertIn("ORDER BY accepted_seq DESC", batch)
        refusal = bpa.function_body(raw, "study._erase_refusal(uuid)")
        for token in (
            "content_revisions",
            "admin_actions",
            "comment_moderations",
            "comment_suspensions",
        ):
            self.assertIn(token, refusal)
        learner = bpa.function_body(raw, "study._erase_learner(uuid)")
        for table in (
            "comment_blocks",
            "comment_block_actions",
            "community_terms_acceptances",
            "comment_suspensions",
        ):
            self.assertIn(table, learner)
        # the generated STORED columns are read from the catalogue by the SQL tests; the function excludes exactly these
        sealed = bpa.function_body(raw, "study._content_revision_sealed()")
        for col in ("created_by", "payload_hash", "search_text", "search_fts"):
            self.assertIn(f"'{col}'", sealed)

    def test_0027_function_bodies_filter_every_delete_and_update(self):
        body = self.migration("202610120027").body
        bodies = re.findall(r"\$fn\$(.*?)\$fn\$", body, flags=re.S)
        self.assertGreaterEqual(len(bodies), 12)
        checked = 0
        for fn in bodies:
            code = "\n".join(line.split("--")[0] for line in fn.split("\n"))
            for stmt in code.split(";"):
                for hit in re.finditer(
                    r"(?<!DO )\b(UPDATE\s+[\w.]+\s+SET|DELETE\s+FROM\s+[\w.]+)", stmt
                ):
                    checked += 1
                    self.assertIn("WHERE", stmt[hit.start() :], stmt.strip()[:120])
        self.assertGreaterEqual(checked, 20)

    def test_0027_reuses_the_erasure_marker_and_declares_security_definer_everywhere(
        self,
    ):
        body = self.migration("202610120027").body
        self.assertIn("ON CONFLICT DO NOTHING RETURNING true INTO v_marked", body)
        self.assertIn("IF v_marked THEN", body)
        self.assertEqual(body.count("SECURITY DEFINER SET search_path = ''"), 12)
        for code in (
            "MODERATOR_ERASURE_REQUIRES_MAINTAINER",
            "EDITORIAL_AUTHOR_ERASURE_REQUIRES_MAINTAINER",
            "COMMENT_ALREADY_DELETED",
            "SUSPENSION_ALREADY_ACTIVE",
            "INVALID_OWN_COMMENT_TARGET",
        ):
            self.assertIn(code, body)
        # the study_learner grants come before the blanket revoke, which never touches study_learner or service_role
        self.assertLess(
            body.index("TO study_learner;"),
            body.rindex("REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA study"),
        )

    def test_migration_sources_use_lf_line_endings(self):
        for m in self.migs:
            with self.subTest(version=m.version):
                self.assertNotIn(b"\r", m.path.read_bytes())

    # --- source validation ---------------------------------------------------
    def write(self, directory, name, body):
        path = Path(directory) / name
        path.write_text(body)
        return path

    def test_sources_with_transaction_control_or_meta_commands_are_refused(self):
        cases = {
            "202610120001_study_a.sql": "SELECT 1;\n",
            "202610120002_study_b.sql": OK_BODY + "SELECT 2;\nCOMMIT;\n",
            "202610120003_study_c.sql": "BEGIN;\nSELECT 1;\nBEGIN;\nCOMMIT;\n",
            "202610120004_study_d.sql": "BEGIN;\n\\i other.sql\nCOMMIT;\n",
        }
        with tempfile.TemporaryDirectory() as d:
            for name, body in cases.items():
                with self.subTest(name=name):
                    path = self.write(d, name, body)
                    with self.assertRaises(bpa.BuildError):
                        bpa.Migration(path)

    def test_duplicate_versions_are_refused(self):
        with tempfile.TemporaryDirectory() as d:
            self.write(d, "202610120001_study_a.sql", OK_BODY)
            self.write(d, "202610120001_study_b.sql", OK_BODY)
            with self.assertRaisesRegex(bpa.BuildError, "duplicate"):
                bpa.load_migrations(Path(d))

    def test_symlinks_are_refused(self):
        with tempfile.TemporaryDirectory() as d:
            real = self.write(d, "real.sql", OK_BODY)
            Path(d, "202610120001_study_a.sql").symlink_to(real)
            with self.assertRaisesRegex(bpa.BuildError, "symlink"):
                bpa.load_migrations(Path(d))

    def test_unexpected_file_names_are_refused(self):
        with tempfile.TemporaryDirectory() as d:
            path = self.write(d, "20261012x_study_a.sql", "BEGIN;\nCOMMIT;\n")
            with self.assertRaises(bpa.BuildError):
                bpa.Migration(path)

    # --- drift detection -----------------------------------------------------
    def test_check_detects_drift_missing_and_stale_bundles(self):
        with tempfile.TemporaryDirectory() as d:
            out = Path(d) / "prod-apply"
            out.mkdir()
            target = out / f"study_chain_{self.sha12}.psql"
            with patch.object(bpa, "OUT_DIR", out):
                code, err = run_main(["--check"])
                self.assertEqual(code, 1)
                self.assertIn("missing", err)
                self.assertEqual(run_main([])[0], 0)
                self.assertEqual(target.read_text(encoding="utf-8"), self.text)
                self.assertEqual(run_main(["--check"])[0], 0)
                target.write_text(self.text + "-- edited by hand\n")
                code, err = run_main(["--check"])
                self.assertEqual(code, 1)
                self.assertIn("differs", err)
                target.write_text(self.text)
                (out / "study_chain_000000000000.psql").write_text("stale")
                code, err = run_main(["--check"])
                self.assertEqual(code, 1)
                self.assertIn("stale", err)
                self.assertEqual(run_main([])[0], 1)
                self.assertEqual(run_main(["--prune-stale"])[0], 0)
                self.assertEqual(run_main(["--check"])[0], 0)

    def test_correct_solution_completeness_binds_frozen_function_bodies_and_acls(self):
        text = bpa.correct_solution_completeness(self.migs)
        self.assertIn("SOLUTION_TABLE_GUARDS_MISSING", text)
        self.assertIn("SOLUTION_TABLE_EXPOSED", text)
        self.assertIn("SOLUTION_FUNCTION_ACL_CHANGED", text)
        self.assertIn("SOLUTION_FUNCTION_UNSAFE", text)
        for signature in (
            "study.learning_payload_hash(uuid)",
            "study.record_correct_solution_validation(uuid,uuid,uuid,text,text,text)",
            "study.seal_correct_solution_release(uuid,uuid,text,jsonb)",
            "study._university_release_is_reviewed_pre_steps(uuid)",
        ):
            self.assertIn("SOLUTION_FUNCTION_CHANGED: " + signature, text)
        self.assertIn(
            "role_name='study_learner' AND signature='study.learning_payload_hash(uuid)'",
            text,
        )

    def test_correct_solution_prefix_probe_and_final_completeness_are_included(self):
        self.assertIn("202610120030", bpa.ADOPT_PROBES)
        self.assertIn("SOLUTION_FUNCTION_ACL_CHANGED", self.text)
        self.assertIn(
            "study.correct_solution_publications", bpa.ADOPT_PROBES["202610120030"]
        )
        old = [m for m in self.migs if m.version < "202610120030"]
        self.assertEqual(bpa.correct_solution_completeness(old), "")

    def test_batched_hash_migration_keeps_review_and_learning_gates_unchanged(self):
        body = self.migration("202610120031").body
        self.assertIn("202610120031", bpa.ADOPT_PROBES)
        self.assertEqual(body.count("CREATE OR REPLACE FUNCTION"), 2)
        for signature in (
            "study.university_release_hash(uuid)",
            "study.university_release_hash_with_context(uuid,jsonb)",
        ):
            self.assertIn(signature, bpa.FINGERPRINT_FUNCTIONS)
            self.assertIn(signature, bpa.UNIVERSITY_COURSE_FUNCTIONS[:-1])
            prints = bpa.fingerprints(self.migs)[signature]
            self.assertNotEqual(prints["202610120030"], prints["202610120031"])
            self.assertIn("STUDY_COURSE_FUNCTION_CHANGED: " + signature, self.text)
        self.assertEqual(body.count("STABLE SECURITY DEFINER SET search_path=''"), 2)
        self.assertIn("study.content_review_doc(", body)
        self.assertIn("LEFT JOIN proofs h ON h.id=a.revision_id", body)
        self.assertIn("RELEASE_HASH_BATCH_UNEXPECTED_BODY", body)
        self.assertNotIn(
            "CREATE OR REPLACE FUNCTION study.university_release_is_reviewed", body
        )
        self.assertNotIn("CREATE OR REPLACE FUNCTION study.learning_payload_hash", body)
        self.assertNotIn("GRANT ", body)
        old = [m for m in self.migs if m.version < "202610120031"]
        self.assertIn(
            "STUDY_COURSE_FUNCTION_CHANGED: study.university_release_hash(uuid)",
            bpa.university_course_completeness(old),
        )

    def test_committed_bundle_is_current(self):
        files = sorted(bpa.OUT_DIR.glob("study_chain_*.psql"))
        names = [f.name for f in files]
        self.assertEqual(names, [f"study_chain_{self.sha12}.psql"])
        self.assertEqual(files[0].read_text(encoding="utf-8"), self.text)

    def test_generation_is_deterministic(self):
        again = bpa.build(bpa.load_migrations())
        self.assertEqual(again, (self.sha12, self.text))


if __name__ == "__main__":
    unittest.main()
