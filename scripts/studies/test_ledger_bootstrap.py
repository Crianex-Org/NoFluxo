"""local_database.py on an EXISTING database: never the CLI, always the bundle.

Pure unit tests (plan 3.4): sql()/run()/docker are mocked; no Docker, network or
migrations are involved.
"""

import hashlib
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from local_database import Bootstrap, LOCAL_TMP_ROOT, REPO_ROOT

SOURCES = sorted((REPO_ROOT / "supabase/migrations").glob("20261012*_study*.sql"))
VERSIONS = [p.name.split("_", 1)[0] for p in SOURCES]
SHA = {v: hashlib.sha256(p.read_bytes()).hexdigest() for v, p in zip(VERSIONS, SOURCES)}


def status(study=True, history=True, ledger=False):
    return json.dumps({"study": study, "history": history, "ledger": ledger})


def ledger_rows(versions):
    return "\n".join(f"{v}:{SHA[v]}" for v in versions)


class ExistingChainTests(unittest.TestCase):
    def setUp(self):
        prefix = "study-ledger-tests-"
        tmp = tempfile.TemporaryDirectory(prefix=prefix, dir=LOCAL_TMP_ROOT)
        self.addCleanup(tmp.cleanup)
        self.db = Bootstrap(Path(tmp.name))
        self.enterContext(patch.object(self.db, "docker_preflight"))
        self.enterContext(patch.object(self.db, "prepare", return_value=SOURCES))
        self.emit = self.enterContext(patch("local_database.emit"))
        self.run_cli = self.enterContext(patch.object(self.db, "run"))
        self.run_cli.return_value = (0, "")

    def bootstrap(self, replies, inspected=({"running": True},)):
        inspect = patch.object(self.db, "inspect_database", side_effect=list(inspected))
        sql = patch.object(self.db, "sql", side_effect=replies)
        with inspect, sql:
            try:
                self.db.bootstrap(start_only=False)
            except RuntimeError as exc:
                return str(exc)
        return None

    def assert_no_cli(self):
        # the Supabase CLI is NEVER called for an existing study schema
        self.run_cli.assert_not_called()

    def test_sources_cover_the_ledgered_chain(self):
        self.assertGreaterEqual(len(VERSIONS), 21)
        self.assertEqual(VERSIONS[17], "202610120018")
        self.assertEqual(VERSIONS[20], "202610120021")

    def test_history_0001_0018_without_ledger_requires_the_adopt_bundle(self):
        error = self.bootstrap([status(), "\n".join(VERSIONS[:18])])
        self.assertIn("STUDY_USE_ADOPT_BUNDLE", error)
        self.assertIn("local_mode=adopt", error)
        self.assert_no_cli()
        self.emit.assert_not_called()

    def test_history_0001_0021_without_ledger_requires_the_adopt_bundle(self):
        error = self.bootstrap([status(), "\n".join(VERSIONS[:21])])
        self.assertIn("STUDY_USE_ADOPT_BUNDLE", error)
        self.assert_no_cli()

    def test_any_source_prefix_from_0001_0021_requires_the_adopt_bundle(self):
        for k in range(21, len(VERSIONS) + 1):
            with self.subTest(prefix=VERSIONS[k - 1]):
                error = self.bootstrap([status(), "\n".join(VERSIONS[:k])])
                self.assertIn("STUDY_USE_ADOPT_BUNDLE", error)
                self.assertIn("local_mode=adopt", error)
        self.assert_no_cli()
        self.emit.assert_not_called()

    def test_history_0001_0026_without_ledger_requires_the_adopt_bundle(self):
        end = VERSIONS.index("202610120026") + 1
        error = self.bootstrap([status(), "\n".join(VERSIONS[:end])])
        self.assertIn("STUDY_USE_ADOPT_BUNDLE", error)
        self.assert_no_cli()

    def test_non_prefix_or_short_histories_without_ledger_are_unsupported(self):
        cases = {
            "0001-0020": VERSIONS[:20],
            "0001-0019": VERSIONS[:19],
            "0001-0021 plus a gap-skipping 0027": VERSIONS[:21] + VERSIONS[-1:],
            "0001-0018 plus 0020": VERSIONS[:18] + [VERSIONS[19]],
            "empty": [],
        }
        for label, history in cases.items():
            with self.subTest(label=label):
                error = self.bootstrap([status(), "\n".join(history)])
                self.assertIn("STUDY_UNSUPPORTED_LOCAL_HISTORY", error)
                self.assertIn("prefix of the sources", error)
        self.assert_no_cli()

    def test_unsupported_history_without_ledger_is_reported(self):
        error = self.bootstrap([status(), "\n".join(VERSIONS[:5])])
        self.assertIn("STUDY_UNSUPPORTED_LOCAL_HISTORY", error)
        self.assertIn(VERSIONS[0], error)
        self.assert_no_cli()

    def test_ledger_with_nothing_pending_is_ready_without_the_cli(self):
        replies = [status(ledger=True), "\n".join(VERSIONS), ledger_rows(VERSIONS)]
        self.assertIsNone(self.bootstrap(replies))
        self.assert_no_cli()
        self.assertEqual(self.emit.call_args.args[0], "ready")
        self.assertTrue(self.emit.call_args.kwargs["ledger_verified"])
        self.assertFalse(self.emit.call_args.kwargs["cli_applied"])

    def test_ledger_with_a_pending_version_requires_the_bundle(self):
        done = VERSIONS[:-1]
        replies = [status(ledger=True), "\n".join(done), ledger_rows(done)]
        error = self.bootstrap(replies)
        self.assertIn("STUDY_USE_BUNDLE", error)
        self.assertIn(VERSIONS[-1], error)
        self.assertIn("local_mode=ledgered", error)
        self.assert_no_cli()
        self.emit.assert_not_called()

    def test_ledger_sha_differing_from_the_source_is_refused(self):
        rows = ledger_rows(VERSIONS).split("\n")
        rows[6] = f"{VERSIONS[6]}:{'0' * 64}"
        replies = [status(ledger=True), "\n".join(VERSIONS), "\n".join(rows)]
        self.assertIn("STUDY_LEDGER_SHA_MISMATCH", self.bootstrap(replies))
        self.assert_no_cli()

    def test_history_must_match_a_complete_ledger(self):
        replies = [status(ledger=True), "\n".join(VERSIONS[:-1]), ledger_rows(VERSIONS)]
        self.assertIn("STUDY_LEDGER_HISTORY_MISMATCH", self.bootstrap(replies))
        self.assert_no_cli()

    def test_new_database_goes_through_the_cli_and_copies_untracked_versions(self):
        active = self.db.workdir / "supabase/migrations"
        active.mkdir(parents=True)
        empty = json.dumps({"study": False, "history": False})
        complete = json.dumps({"study": True, "history": True})
        replies = [
            status(study=False, history=False),  # existing_study_state
            empty,  # check_history before `supabase start`
            empty,  # check_history before copying
            complete,  # completeness check
            "\n".join(VERSIONS),
        ]
        self.assertIsNone(self.bootstrap(replies, inspected=({"running": True},) * 2))
        command = self.run_cli.call_args.args[0]
        self.assertEqual(command[:3], ["supabase", "migration", "up"])
        copied = sorted(p.name for p in active.iterdir())
        self.assertEqual(copied, [p.name for p in SOURCES])
        self.assertEqual(self.emit.call_args.args[0], "ready")

    def test_sql_only_reaches_the_study_or_rehearsal_databases(self):
        self.run_cli.return_value = (0, "1")
        with patch.object(self.db, "inspect_database"):
            self.db.sql("SELECT 1;", database="study_scratch_pl")
            self.assertIn("study_scratch_pl", self.run_cli.call_args.args[0])
            for bad in ("postgres2", "template1", "study_prod", "x; DROP"):
                with self.subTest(bad=bad), self.assertRaises(RuntimeError):
                    self.db.sql("SELECT 1;", database=bad)

    def test_long_statements_travel_through_stdin(self):
        self.run_cli.return_value = (0, "ok")
        with patch.object(self.db, "inspect_database"):
            self.db.sql("SELECT 1;")
            short = self.run_cli.call_args
            self.db.sql("SELECT '" + "x" * 70_000 + "';")
            long = self.run_cli.call_args
        self.assertEqual(short.args[0][-2:], ["-c", "SELECT 1;"])
        self.assertIn("-i", long.args[0])
        self.assertEqual(long.args[0][-2:], ["-f", "-"])
        self.assertIsNotNone(long.kwargs["input_text"])


if __name__ == "__main__":
    unittest.main()
