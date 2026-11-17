import tempfile
from pathlib import Path
import unittest
import transcription_budget as b
import transcription_pilot as p
import transcription_enrichment as f


class SupplementalBudget(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.path = Path(self.tmp.name) / "ledger.sqlite"
        self.ledger = p.Ledger(self.path, 100)
        self.authority = {
            "kind": "user_explicit_budget_extension",
            "limit_microusd": 15,
            "request": "At most 15 more",
            "scope": "perito remaining provas",
        }

    def tearDown(self):
        self.ledger.db.close()
        self.tmp.cleanup()

    def grant(self):
        return b.authorize(self.ledger.db, "explicit-user-request", 15, self.authority)

    def test_no_automatic_expansion_and_original_cap_stays_immutable(self):
        self.ledger.reserve("old", "old", "packet", 90)
        with self.assertRaisesRegex(p.PilotError, "BUDGET_EXHAUSTED"):
            self.ledger.reserve("blocked", "new", "packet", 11)
        self.grant()
        self.assertEqual(
            self.ledger.db.execute("SELECT cap FROM campaign").fetchone()[0], 100
        )
        with self.assertRaisesRegex(p.PilotError, "CAP_IMMUTABLE"):
            p.Ledger(self.path, 115)

    def test_incremental_cap_excludes_unused_original_balance_and_survives_reopen(self):
        self.ledger.reserve("old", "old", "packet", 80)
        self.grant()
        self.ledger.reserve("new", "new", "packet", 15)
        other = p.Ledger(self.path, 100)
        with self.assertRaisesRegex(p.PilotError, "BUDGET_EXHAUSTED"):
            other.reserve("extra", "extra", "packet", 1)
        other.db.close()
        self.assertEqual(
            f.budget_status(self.path)["remaining_after_reservations_usd"], 0
        )

    def test_old_unknown_is_preserved_and_new_unknown_consumes_new_allowance(self):
        self.ledger.reserve("old", "old", "packet", 80)
        self.ledger.intent("old")
        self.ledger.unknown("old")
        self.grant()
        self.ledger.reserve("new", "new", "packet", 15)
        self.ledger.intent("new")
        self.ledger.unknown("new")
        with self.assertRaisesRegex(p.PilotError, "BUDGET_EXHAUSTED"):
            self.ledger.reserve("blocked", "different", "packet", 1)
        with self.assertRaisesRegex(p.PilotError, "DELIVERY_UNRESOLVED"):
            self.ledger.reserve("retry", "old", "packet", 1)
        self.assertEqual(self.ledger.summary()["accounted_or_reserved_microusd"], 95)

    def test_authorization_cannot_repeat_expand_or_clear_halt(self):
        self.grant()
        self.ledger.reserve("new", "new", "packet", 2)
        self.assertEqual(self.grant()["incremental_accounted_microusd"], 2)
        with self.assertRaisesRegex(ValueError, "IMMUTABLE"):
            b.authorize(self.ledger.db, "another", 15, self.authority)
        self.ledger.db.execute("UPDATE campaign SET halted='USAGE_MISMATCH'")
        with self.assertRaisesRegex(p.PilotError, "HALTED"):
            self.ledger.reserve("blocked", "blocked", "packet", 1)

    def test_settling_an_old_reservation_does_not_refill_new_allowance(self):
        self.ledger.reserve("old", "old", "packet", 80)
        self.grant()
        self.ledger.reserve("new", "new", "packet", 15)
        self.ledger.db.execute("UPDATE attempts SET actual=20 WHERE id='old'")
        self.assertEqual(b.limits(self.ledger.db)["incremental_remaining_microusd"], 0)
        with self.assertRaisesRegex(p.PilotError, "BUDGET_EXHAUSTED"):
            self.ledger.reserve("extra", "extra", "packet", 1)

    def test_parallel_workers_cannot_race_incremental_cap(self):
        from concurrent.futures import ThreadPoolExecutor
        from threading import Barrier

        self.ledger.reserve("old", "old", "packet", 80)
        self.grant()
        barrier = Barrier(3)

        def worker(n):
            ledger = p.Ledger(self.path, 100)
            barrier.wait()
            try:
                ledger.reserve(str(n), str(n), "packet", 10)
                return True
            except p.PilotError as error:
                self.assertEqual(str(error), "BUDGET_EXHAUSTED")
                return False
            finally:
                ledger.db.close()

        with ThreadPoolExecutor(3) as pool:
            outcomes = list(pool.map(worker, range(3)))
        self.assertEqual(sum(outcomes), 1)
        self.assertEqual(b.limits(self.ledger.db)["incremental_accounted_microusd"], 10)

    def test_tampered_baseline_or_authority_fails_closed(self):
        self.ledger.reserve("old", "old", "packet", 80)
        self.grant()
        self.ledger.db.execute(
            "UPDATE attempts SET request_hash='changed' WHERE id='old'"
        )
        with self.assertRaisesRegex(ValueError, "BASELINE_IDENTITY_CHANGED"):
            self.ledger.reserve("blocked", "blocked", "packet", 1)


if __name__ == "__main__":
    unittest.main()
