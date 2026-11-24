import argparse
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import tempfile
import unittest

spec = importlib.util.spec_from_file_location(
    "cold_continuation", Path(__file__).with_name("resume_cold_proof.py")
)
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


class ContinuationGateTest(unittest.TestCase):
    def fixture(self, directory):
        root = Path(directory)
        (root / "protocol").mkdir()
        marker = {
            "run": "cold_fixture_001",
            "platform": "android",
            "subject": "subject",
            "release": "release",
            "prepare_pid": 111,
            "event": "event",
            "body_sha256": "a" * 64,
        }
        marker_file = root / "protocol/cold_fixture_001-android-prepare.json"

        def write(file, value):
            file.write_text(value)
            os.chmod(file, 0o600)

        write(marker_file, json.dumps(marker, indent=2) + "\n")
        write(
            root / "android-prepare-container.json",
            json.dumps({"path": "same", "device_inode": "1:2"}),
        )
        write(root / "process.log", "6743 com.crianex.nofluxo_estudos\n")
        write(
            root / "failure.log",
            "Found 0 widgets containing atividades aguardando envio.",
        )
        commands = [
            {
                "stage": "android/prepare/attach-driver",
                "state": "finished",
                "returncode": 0,
            },
            {
                "stage": "android/termination-proof",
                "old_pids": [111],
                "remaining_pids": [],
            },
            {
                "stage": "android/process-list",
                "state": "finished",
                "private_log": "process.log",
            },
            {
                "stage": "android/resume/attach-driver",
                "state": "finished",
                "returncode": 1,
                "private_log": "failure.log",
            },
        ]
        write(root / "commands.jsonl", "\n".join(json.dumps(row) for row in commands))
        return argparse.Namespace(
            source=root,
            run=marker["run"],
            platform="android",
            subject="subject",
            release="release",
            checkpoint_sha256=hashlib.sha256(marker_file.read_bytes()).hexdigest(),
            failed_resume_pid=6743,
        )

    def test_exact_raw_checkpoint_and_original_termination_retained(self):
        with tempfile.TemporaryDirectory(dir="/private/tmp") as directory:
            args = self.fixture(directory)
            proof = module.source_evidence(args)
            self.assertEqual(
                hashlib.sha256(proof["checkpoint_raw"]).hexdigest(),
                args.checkpoint_sha256,
            )
            self.assertEqual(
                proof["original_prepared_process_termination"]["old_pids"], [111]
            )

    def test_wrong_head_hash_or_failed_resume_pid_rejected(self):
        with tempfile.TemporaryDirectory(dir="/private/tmp") as directory:
            args = self.fixture(directory)
            for field, wrong in (
                ("release", "wrong-release"),
                ("checkpoint_sha256", "b" * 64),
                ("failed_resume_pid", 6744),
            ):
                candidate = argparse.Namespace(**vars(args))
                setattr(candidate, field, wrong)
                with self.assertRaises(ValueError):
                    module.source_evidence(candidate)

    def test_missing_original_native_termination_rejected(self):
        with tempfile.TemporaryDirectory(dir="/private/tmp") as directory:
            args = self.fixture(directory)
            path = args.source / "commands.jsonl"
            rows = [json.loads(line) for line in path.read_text().splitlines()]
            rows[1]["remaining_pids"] = [111]
            path.write_text("\n".join(json.dumps(row) for row in rows))
            with self.assertRaises(ValueError):
                module.source_evidence(args)

    def test_changed_container_stops_before_any_native_mutation(self):
        harness = object.__new__(module.Continuation)
        harness.args = argparse.Namespace(platform="android")
        harness.original = {"container": {"path": "original"}}
        harness.container = lambda *args: {"path": "changed"}
        harness.terminate = lambda *args: self.fail(
            "Must not terminate after container mismatch"
        )
        with self.assertRaises(RuntimeError):
            harness.run()

    def recovery_fixture(self, directory):
        args = self.fixture(directory)
        root = Path(directory)
        args.platform = "ios"
        args.ios = "simulator"
        args.failed_resume_pid = None
        args.worktree = root
        marker = json.loads(
            (root / "protocol/cold_fixture_001-android-prepare.json").read_text()
        )
        marker.update(platform="ios", owner="owner")

        def write(name, value):
            file = root / name
            file.parent.mkdir(parents=True, exist_ok=True)
            file.write_text(json.dumps(value))
            os.chmod(file, 0o600)
            return file

        marker_file = write("protocol/cold_fixture_001-ios-prepare.json", marker)
        args.checkpoint_sha256 = hashlib.sha256(marker_file.read_bytes()).hexdigest()
        source_file = root / "nofluxo_estudos/integration_test/cold_resume_test.dart"
        source_file.parent.mkdir(parents=True)
        source_file.write_text("reviewed final checkpoint fixture source")
        commands = [
            {"stage": "ios/prepare/install-preservation", "outcome": "pass"},
            {"stage": "failed", "error_type": "RuntimeError"},
        ]
        command_file = root / "commands.jsonl"
        command_file.write_text("\n".join(json.dumps(row) for row in commands))
        write(
            "ios-prepare-install-preservation.json",
            {
                "container_after": {"path": "container", "database_identity": "1:2"},
                "exact_stopped_database_and_sidecars_preserved": True,
                "app_launched_before_checks": False,
            },
        )
        inspection = {
            "checkpoint_sha256": args.checkpoint_sha256,
            "outcome": "pass",
            "pending_attempt_count": 1,
            "exam_slots": 170,
            "database_identity": "1:2",
        }
        inspection.update(
            {
                k: True
                for k in (
                    "deadline_matches",
                    "device_matches",
                    "exam_fingerprint_matches",
                    "no_queue_mutation",
                    "pending_body_matches",
                    "persisted_marker_exact",
                    "question_matches",
                    "read_only_sqlite_uri",
                )
            }
        )
        args.database_inspection = write("inspection.json", inspection)
        args.native_absence_evidence = write(
            "absence.json",
            {
                "bundle": module.cold.IOS_APP,
                "simulator": args.ios,
                "original_prepare_pid": marker["prepare_pid"],
                "observed_process_ids": [],
                "explicit_termination_by_host": False,
                "process_listing_sha256": "a" * 64,
            },
        )
        recovery = {
            "schema": "cold-checkpoint-recovery-v1",
            "cause": "vm_discovery_timeout_before_driver_attach",
            "prepare_driver_result": "unavailable",
            "observed_process_ids": [],
            "checkpoint_is_final_prepare_step": True,
            "checkpoint_sha256": args.checkpoint_sha256,
            "source_commands_sha256": hashlib.sha256(
                command_file.read_bytes()
            ).hexdigest(),
            "database_inspection_sha256": hashlib.sha256(
                args.database_inspection.read_bytes()
            ).hexdigest(),
            "native_absence_evidence_sha256": hashlib.sha256(
                args.native_absence_evidence.read_bytes()
            ).hexdigest(),
            "observed_pending": {
                "owner": marker["owner"],
                "event": marker["event"],
                "body_sha256": marker["body_sha256"],
                "state": "queued",
                "ack": None,
            },
            "prepared_test_source_sha256": hashlib.sha256(
                source_file.read_bytes()
            ).hexdigest(),
            "database_identity": "1:2",
        }
        args.recovery_evidence = write("recovery.json", recovery)
        args.recovery_evidence_sha256 = hashlib.sha256(
            args.recovery_evidence.read_bytes()
        ).hexdigest()
        return args

    def test_checkpoint_only_recovery_preserves_unavailable_driver_no_termination_claim(
        self,
    ):
        with tempfile.TemporaryDirectory(dir="/private/tmp") as directory:
            args = self.recovery_fixture(directory)
            evidence = module.source_evidence(args)
            self.assertTrue(evidence["checkpoint_sufficient_recovery"])
            self.assertEqual(evidence["prepare_driver_result"], "unavailable")
            self.assertFalse(
                evidence["original_prepared_process_termination"][
                    "explicit_termination_by_host"
                ]
            )

    def test_checkpoint_recovery_binds_actual_inspection_file_bytes(self):
        with tempfile.TemporaryDirectory(dir="/private/tmp") as directory:
            args = self.recovery_fixture(directory)
            value = json.loads(args.database_inspection.read_text())
            value["question_matches"] = False
            args.database_inspection.write_text(json.dumps(value))
            with self.assertRaises(ValueError):
                module.source_evidence(args)

    def test_checkpoint_recovery_rejects_changed_prepared_source(self):
        with tempfile.TemporaryDirectory(dir="/private/tmp") as directory:
            args = self.recovery_fixture(directory)
            (
                args.worktree / "nofluxo_estudos/integration_test/cold_resume_test.dart"
            ).write_text("changed")
            with self.assertRaises(ValueError):
                module.source_evidence(args)

    def test_checkpoint_recovery_rejects_semantic_inspection_failure_even_if_repinned(
        self,
    ):
        with tempfile.TemporaryDirectory(dir="/private/tmp") as directory:
            args = self.recovery_fixture(directory)
            inspection = json.loads(args.database_inspection.read_text())
            inspection["pending_attempt_count"] = 2
            args.database_inspection.write_text(json.dumps(inspection))
            recovery = json.loads(args.recovery_evidence.read_text())
            recovery["database_inspection_sha256"] = hashlib.sha256(
                args.database_inspection.read_bytes()
            ).hexdigest()
            args.recovery_evidence.write_text(json.dumps(recovery))
            args.recovery_evidence_sha256 = hashlib.sha256(
                args.recovery_evidence.read_bytes()
            ).hexdigest()
            with self.assertRaises(ValueError):
                module.source_evidence(args)

    def test_checkpoint_recovery_rejects_postcheckpoint_resume_stage_even_if_repinned(
        self,
    ):
        with tempfile.TemporaryDirectory(dir="/private/tmp") as directory:
            args = self.recovery_fixture(directory)
            file = args.source / "commands.jsonl"
            rows = [json.loads(line) for line in file.read_text().splitlines()]
            rows.insert(1, {"stage": "ios/resume/build", "state": "started"})
            file.write_text("\n".join(json.dumps(row) for row in rows))
            recovery = json.loads(args.recovery_evidence.read_text())
            recovery["source_commands_sha256"] = hashlib.sha256(
                file.read_bytes()
            ).hexdigest()
            args.recovery_evidence.write_text(json.dumps(recovery))
            args.recovery_evidence_sha256 = hashlib.sha256(
                args.recovery_evidence.read_bytes()
            ).hexdigest()
            with self.assertRaises(ValueError):
                module.source_evidence(args)

    def test_prepare_phase_is_never_permitted(self):
        harness = object.__new__(module.Continuation)
        with self.assertRaises(ValueError):
            harness.phase("android", "prepare", {})


if __name__ == "__main__":
    unittest.main()
