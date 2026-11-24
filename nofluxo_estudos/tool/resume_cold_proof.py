#!/usr/bin/env python3
"""Continue an independently pinned successful prepare; never run prepare again."""
import argparse
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import re
import socket
import subprocess
import time

spec = importlib.util.spec_from_file_location(
    "cold_host", Path(__file__).with_name("run_cold_proof.py")
)
cold = importlib.util.module_from_spec(spec)
spec.loader.exec_module(cold)


def private_bytes(path):
    stat = path.stat()
    if path.is_symlink() or stat.st_uid != os.getuid() or stat.st_mode & 0o077:
        raise ValueError(
            "Continuation source files must be owned/private and not symlinks"
        )
    return path.read_bytes()


def checkpoint_recovery_source(
    args, source, marker, marker_raw, commands, commands_raw
):
    recovery_raw = private_bytes(args.recovery_evidence.resolve())
    if hashlib.sha256(recovery_raw).hexdigest() != args.recovery_evidence_sha256:
        raise ValueError("Owner recovery evidence bytes changed")
    recovery = json.loads(recovery_raw)
    if (
        recovery.get("schema") != "cold-checkpoint-recovery-v1"
        or recovery.get("cause") != "vm_discovery_timeout_before_driver_attach"
        or recovery.get("prepare_driver_result") != "unavailable"
        or recovery.get("observed_process_ids") != []
        or recovery.get("checkpoint_is_final_prepare_step") is not True
    ):
        raise ValueError(
            "Recovery evidence is outside the reviewed checkpoint-sufficient case"
        )
    if (
        recovery.get("checkpoint_sha256") != args.checkpoint_sha256
        or recovery.get("source_commands_sha256")
        != hashlib.sha256(commands_raw).hexdigest()
    ):
        raise ValueError("Recovery checkpoint/command-file hashes do not match files")
    if args.platform != "ios" or getattr(args, "failed_resume_pid", None) is not None:
        raise ValueError(
            "Checkpoint-only recovery is scoped to absent iOS prepared process"
        )
    if any(
        "/attach-driver" in row.get("stage", "")
        or row.get("stage", "").startswith("ios/resume")
        for row in commands
    ):
        raise ValueError(
            "Checkpoint-only recovery cannot inherit any driver or resume stage"
        )
    if (
        not commands
        or commands[-1].get("stage") != "failed"
        or commands[-1].get("error_type") != "RuntimeError"
    ):
        raise ValueError(
            "Original source lacks the expected discovery failure boundary"
        )
    inspection_raw = private_bytes(args.database_inspection.resolve())
    absence_raw = private_bytes(args.native_absence_evidence.resolve())
    if (
        recovery.get("database_inspection_sha256")
        != hashlib.sha256(inspection_raw).hexdigest()
        or recovery.get("native_absence_evidence_sha256")
        != hashlib.sha256(absence_raw).hexdigest()
    ):
        raise ValueError("Readonly database/native evidence file hash mismatch")
    inspection = json.loads(inspection_raw)
    absence = json.loads(absence_raw)
    expected_pending = {
        "owner": marker["owner"],
        "event": marker["event"],
        "body_sha256": marker["body_sha256"],
        "state": "queued",
        "ack": None,
    }
    if (
        recovery.get("observed_pending") != expected_pending
        or inspection.get("checkpoint_sha256") != args.checkpoint_sha256
        or inspection.get("outcome") != "pass"
        or inspection.get("pending_attempt_count") != 1
        or inspection.get("exam_slots") != 170
    ):
        raise ValueError(
            "Readonly pending/exam evidence does not bind original checkpoint"
        )
    for field in (
        "deadline_matches",
        "device_matches",
        "exam_fingerprint_matches",
        "no_queue_mutation",
        "pending_body_matches",
        "persisted_marker_exact",
        "question_matches",
        "read_only_sqlite_uri",
    ):
        if inspection.get(field) is not True:
            raise ValueError("Readonly checkpoint inspection gate not satisfied")
    if (
        absence.get("bundle") != cold.IOS_APP
        or absence.get("simulator") != args.ios
        or absence.get("original_prepare_pid") != marker["prepare_pid"]
        or absence.get("observed_process_ids") != []
        or absence.get("explicit_termination_by_host") is not False
    ):
        raise ValueError("Native absence evidence differs from original iOS process")
    if not re.fullmatch(r"[0-9a-f]{64}", str(absence.get("process_listing_sha256"))):
        raise ValueError("Native absence evidence lacks listing fingerprint")
    prepared_source = (
        args.worktree.resolve()
        / "nofluxo_estudos/integration_test/cold_resume_test.dart"
    )
    if hashlib.sha256(prepared_source.read_bytes()).hexdigest() != recovery.get(
        "prepared_test_source_sha256"
    ):
        raise ValueError(
            "Checkpoint final-step source hash does not match reviewed source file"
        )
    install_raw = private_bytes(source / "ios-prepare-install-preservation.json")
    install = json.loads(install_raw)
    container = install["container_after"]
    if (
        container.get("database_identity") != recovery.get("database_identity")
        or inspection.get("database_identity") != recovery.get("database_identity")
        or install.get("exact_stopped_database_and_sidecars_preserved") is not True
        or install.get("app_launched_before_checks") is not False
    ):
        raise ValueError(
            "Original preserved database identity/install evidence mismatch"
        )
    return {
        "checkpoint": marker,
        "checkpoint_raw": marker_raw,
        "container": container,
        "source": str(source),
        "source_commands_sha256": hashlib.sha256(commands_raw).hexdigest(),
        "source_checkpoint_sha256": hashlib.sha256(marker_raw).hexdigest(),
        "source_container_sha256": hashlib.sha256(install_raw).hexdigest(),
        "source_failure_log_sha256": None,
        "checkpoint_sufficient_recovery": True,
        "prepare_driver_result": "unavailable",
        "recovery_evidence_sha256": hashlib.sha256(recovery_raw).hexdigest(),
        "database_inspection_sha256": hashlib.sha256(inspection_raw).hexdigest(),
        "native_absence_evidence_sha256": hashlib.sha256(absence_raw).hexdigest(),
        "original_prepare_source_manifest": {
            "status": "reviewed_source_file_hash_verified",
            "source_sha256": {
                "integration_test/cold_resume_test.dart": recovery[
                    "prepared_test_source_sha256"
                ]
            },
        },
        "original_prepared_process_termination": {
            "kind": "owner_observed_process_absence",
            "original_prepare_pid": marker["prepare_pid"],
            "observed_process_ids": [],
            "explicit_termination_by_host": False,
            "process_listing_sha256": absence["process_listing_sha256"],
            "full_listing_retained": False,
        },
        "recovery_evidence": recovery,
        "readonly_database_inspection": inspection,
        "native_absence_evidence": absence,
    }


def source_evidence(args):
    source = args.source.resolve()
    if not str(source).startswith("/private/tmp/"):
        raise ValueError("Original proof must be private temporary evidence")
    if not re.fullmatch(r"[a-zA-Z0-9_-]{8,64}", args.run):
        raise ValueError("Explicit original run ID required")
    marker_path = source / "protocol" / f"{args.run}-{args.platform}-prepare.json"
    marker_raw = private_bytes(marker_path)
    if hashlib.sha256(marker_raw).hexdigest() != args.checkpoint_sha256:
        raise ValueError("Original prepare checkpoint bytes changed")
    marker = json.loads(marker_raw)
    if (
        marker["run"] != args.run
        or marker["platform"] != args.platform
        or marker["subject"] != args.subject
        or marker["release"] != args.release
    ):
        raise ValueError("Original checkpoint run/platform/subject/release mismatch")
    if (source / "protocol" / f"{args.run}-{args.platform}-resume.json").exists():
        raise ValueError(
            "Original run already has a completed resume; refuse continuation"
        )
    commands_raw = private_bytes(source / "commands.jsonl")
    commands = [json.loads(line) for line in commands_raw.decode().splitlines() if line]
    if getattr(args, "recovery_evidence", None):
        return checkpoint_recovery_source(
            args, source, marker, marker_raw, commands, commands_raw
        )
    prepare = [
        r
        for r in commands
        if r.get("stage") == args.platform + "/prepare/attach-driver"
        and r.get("state") == "finished"
    ]
    resume = [
        r
        for r in commands
        if r.get("stage") == args.platform + "/resume/attach-driver"
        and r.get("state") == "finished"
    ]
    if (
        len(prepare) != 1
        or prepare[0].get("returncode") != 0
        or len(resume) != 1
        or resume[0].get("returncode") != 1
    ):
        raise ValueError(
            "Source must contain exactly one passed prepare and one failed resume"
        )
    prepare_index = commands.index(prepare[0])
    resume_index = commands.index(resume[0])
    terminations = [
        r
        for r in commands[prepare_index + 1 : resume_index]
        if r.get("stage") == args.platform + "/termination-proof"
        and r.get("old_pids") == [marker["prepare_pid"]]
        and r.get("remaining_pids") == []
    ]
    if len(terminations) != 1:
        raise ValueError(
            "Original prepared OS process lacks exact termination evidence"
        )
    container_raw = private_bytes(source / f"{args.platform}-prepare-container.json")
    container = json.loads(container_raw)
    if args.platform == "android":
        process_rows = [
            r
            for r in commands[:resume_index]
            if r.get("stage") == "android/process-list" and r.get("state") == "finished"
        ]
        process_file = source / process_rows[-1]["private_log"]
        actual = [
            int(line.split()[0])
            for line in private_bytes(process_file).decode().splitlines()
            if len(line.split()) == 2 and line.split()[1] == cold.ANDROID_APP
        ]
        if actual != [args.failed_resume_pid]:
            raise ValueError(
                "Expected failed-resume native PID does not match original evidence"
            )
    # This continuation is narrowly authorized for the known pending-tile failure,
    # before the test releases offline transport. Other failures need a new review.
    failure_log = private_bytes(source / resume[0]["private_log"])
    if (
        b"atividades aguardando envio" not in failure_log
        or b"Found 0 widgets" not in failure_log
    ):
        raise ValueError(
            "Source failure is outside the reviewed pre-online UI checkpoint"
        )
    prepare_sources = {
        "status": "not_available_in_original_run",
        "compiled_test_identity": "not_assumed",
    }
    if getattr(args, "prepare_source_manifest", None):
        manifest_raw = private_bytes(args.prepare_source_manifest.resolve())
        manifest = json.loads(manifest_raw)
        pins = manifest.get("source_sha256") if isinstance(manifest, dict) else None
        if (
            not isinstance(pins, dict)
            or not pins
            or not all(
                isinstance(k, str)
                and not k.startswith("/")
                and ".." not in k
                and re.fullmatch(r"[a-zA-Z0-9_./-]+", k)
                and isinstance(v, str)
                and re.fullmatch(r"[0-9a-f]{64}", v)
                for k, v in pins.items()
            )
        ):
            raise ValueError(
                "Original source manifest must supply only valid source_sha256 pins"
            )
        prepare_sources = {
            "status": "owner_supplied_original_manifest",
            "raw_sha256": hashlib.sha256(manifest_raw).hexdigest(),
            "source_sha256": pins,
        }
    return {
        "checkpoint": marker,
        "checkpoint_raw": marker_raw,
        "container": container,
        "original_prepare_source_manifest": prepare_sources,
        "source": str(source),
        "source_commands_sha256": hashlib.sha256(commands_raw).hexdigest(),
        "source_checkpoint_sha256": hashlib.sha256(marker_raw).hexdigest(),
        "source_container_sha256": hashlib.sha256(container_raw).hexdigest(),
        "source_failure_log_sha256": hashlib.sha256(failure_log).hexdigest(),
        "original_prepared_process_termination": terminations[0],
    }


class Continuation(cold.Harness):
    def __init__(self, args):
        self.original = source_evidence(args)
        super().__init__(args)
        self.run_id = self.original["checkpoint"]["run"]

    def phase(self, platform, phase, original_container):
        if phase != "resume":
            raise ValueError("Continuation may execute only resume")
        return super().phase(platform, phase, original_container)

    def snapshot_resume_sources(self):
        files = [
            "integration_test/cold_resume_test.dart",
            "integration_test/support/public_question_answer.dart",
            "integration_test/support/reveal_account_sync.dart",
            "test_driver/integration_test.dart",
            "pubspec.yaml",
            "pubspec.lock",
        ]
        pins = {}
        snapshot = self.output / "harness-sources"
        snapshot.mkdir(mode=0o700)
        for relative in files:
            source = self.cwd / relative
            if not source.is_file():
                raise ValueError("Required current resume harness source absent")
            raw = source.read_bytes()
            pins[relative] = hashlib.sha256(raw).hexdigest()
            target = snapshot / relative
            target.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
            fd = os.open(target, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
            with os.fdopen(fd, "wb") as stream:
                stream.write(raw)
        host_pins = {}
        for name in (
            "run_cold_proof.py",
            "resume_cold_proof.py",
            "test_run_cold_proof.py",
            "test_resume_cold_proof.py",
            "restore_normal_builds.py",
            "test_restore_normal_builds.py",
        ):
            source = Path(__file__).with_name(name)
            if source.is_file():
                raw = source.read_bytes()
                host_pins[name] = hashlib.sha256(raw).hexdigest()
                fd = os.open(
                    snapshot / name, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600
                )
                with os.fdopen(fd, "wb") as stream:
                    stream.write(raw)
        return {
            "current_resume_sources": pins,
            "host_scripts": host_pins,
            "prepare_and_resume_compiled_harness_identical": False,
            "revision_note": "Resume-only continuation retains exact inherited event/body/content/release assertions. Source hashes are recorded explicitly; original and resumed compiled binaries are not claimed identical.",
        }

    def run(self):
        platform = self.args.platform
        baseline = self.original["container"]
        if not cold.same_container(
            platform,
            baseline,
            self.container(platform, platform + "/continuation-current-container"),
        ):
            raise RuntimeError(
                "Current data container differs from original prepared container"
            )
        recovery = self.original.get("checkpoint_sufficient_recovery", False)
        expected_pids = [] if recovery else [self.args.failed_resume_pid]
        if self.pids(platform) != expected_pids:
            raise RuntimeError(
                "Current native process state differs from authorized recovery boundary"
            )
        # Validate the full checkpoint with the exact coordinator contract before
        # touching a native process. Import is source-only, not a running server.
        coordinator_spec = importlib.util.spec_from_file_location(
            "cold_protocol", self.cwd / "tool/cold_resume_coordinator.py"
        )
        coordinator_module = importlib.util.module_from_spec(coordinator_spec)
        coordinator_spec.loader.exec_module(coordinator_module)
        coordinator_module.validate_marker(
            self.original["checkpoint"], self.run_id, platform
        )
        protocol = self.output / "protocol"
        protocol.mkdir(mode=0o700)
        copied = protocol / f"{self.run_id}-{platform}-prepare.json"
        fd = os.open(copied, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        with os.fdopen(fd, "wb") as stream:
            stream.write(self.original["checkpoint_raw"])
        if (
            hashlib.sha256(copied.read_bytes()).hexdigest()
            != self.original["source_checkpoint_sha256"]
        ):
            raise RuntimeError("Exact original checkpoint copy failed")
        provenance = {
            k: v
            for k, v in self.original.items()
            if k not in {"checkpoint_raw", "checkpoint"}
        }
        provenance.update(
            {
                "schema": 1,
                "continuation": True,
                "fresh_prepare_performed": False,
                "original_run": self.run_id,
                "original_prepare_pid": self.original["checkpoint"]["prepare_pid"],
                "authorized_failed_resume_pid": self.args.failed_resume_pid,
                "inherited_event_id": self.original["checkpoint"]["event"],
                "inherited_body_sha256": self.original["checkpoint"]["body_sha256"],
            }
        )
        cold.write_private(self.output / "CONTINUATION-SOURCE.json", provenance)
        cold.require_free_loopback_port()
        coordinator = subprocess.Popen(
            [
                "python3",
                str(self.cwd / "tool/cold_resume_coordinator.py"),
                "--output",
                str(protocol),
            ],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        self.children.append(coordinator)
        deadline = time.monotonic() + 10
        while time.monotonic() < deadline:
            if coordinator.poll() is not None:
                raise RuntimeError("Continuation coordinator failed to start")
            try:
                with socket.create_connection(("127.0.0.1", 58432), timeout=0.2):
                    break
            except OSError:
                time.sleep(0.1)
        else:
            raise RuntimeError("Continuation coordinator startup timeout")
        source_pins = self.snapshot_resume_sources()
        cold.write_private(self.output / "RESUME-HARNESS-SOURCE-PINS.json", source_pins)
        if recovery:
            if self.pids(platform):
                raise RuntimeError(
                    "Original process is no longer absent; refuse recovery"
                )
            stopped = {
                "performed": False,
                "reason": "prepared process already absent",
                "observed_process_ids": [],
            }
            self.note(
                platform + "/checkpoint-recovery-no-termination",
                fresh_prepare_performed=False,
            )
        else:
            stopped = self.terminate(platform, self.args.failed_resume_pid)
        if not cold.same_container(
            platform,
            baseline,
            self.container(platform, platform + "/continuation-stopped-container"),
        ):
            raise RuntimeError(
                "Container changed after stopping only failed-resume process"
            )
        if platform == "android":
            for port in (58421, 58430, 58432):
                self.command(
                    "android/reverse-continuation-local-port",
                    self.adb("reverse", f"tcp:{port}", f"tcp:{port}"),
                )
        result = self.phase(platform, "resume", baseline)
        for relative, pinned in source_pins["current_resume_sources"].items():
            if hashlib.sha256((self.cwd / relative).read_bytes()).hexdigest() != pinned:
                raise RuntimeError("Resume source changed during compilation/proof")
        if result["checkpoint"] != self.original["checkpoint"] or result[
            "resume_pid"
        ] in {self.original["checkpoint"]["prepare_pid"], self.args.failed_resume_pid}:
            raise RuntimeError(
                "Continuation checkpoint changed or native PID was reused"
            )
        if self.pids(platform) != [result["resume_pid"]]:
            raise RuntimeError("Native continuation PID differs from Dart proof")
        coordinator_module.validate_proof(result, self.original["checkpoint"])
        cold.write_private(
            self.output / "RESULT.json",
            {
                "schema": 1,
                "outcome": "pass",
                **provenance,
                "release": self.args.release,
                "subject": self.args.subject,
                "platform": platform,
                "failed_resume_process_termination": stopped,
                "continuation_resume_pid": result["resume_pid"],
                "container": baseline,
                "resume_harness_sources": source_pins,
                "offline_restored": result["offline_restored"],
                "sent_once": result["sent_once"],
                "acked_once": result["acked_once"],
                "history_once": result["history_once"],
                "no_spoiler": result["no_spoiler"],
                "exam_restored": result["exam_restored"],
            },
        )
        self.note(
            platform + "/continuation-complete",
            outcome="pass",
            fresh_prepare_performed=False,
        )


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", required=True, type=Path)
    parser.add_argument("--run", required=True)
    parser.add_argument("--prepare-source-manifest", type=Path)
    parser.add_argument("--checkpoint-sha256", required=True)
    parser.add_argument("--failed-resume-pid", type=int)
    parser.add_argument("--recovery-evidence", type=Path)
    parser.add_argument("--recovery-evidence-sha256")
    parser.add_argument("--database-inspection", type=Path)
    parser.add_argument("--native-absence-evidence", type=Path)
    parser.add_argument("--platform", choices=["android", "ios"], required=True)
    parser.add_argument("--release", required=True)
    parser.add_argument("--subject", required=True)
    parser.add_argument("--worktree", required=True, type=Path)
    parser.add_argument("--defines", required=True, type=Path)
    parser.add_argument("--output", required=True, type=Path)
    parser.add_argument("--android", default="emulator-5554")
    parser.add_argument("--ios")
    parser.add_argument(
        "--flutter",
        type=Path,
        default=Path("/opt/homebrew/Caskroom/flutter/3.29.0/flutter/bin/flutter"),
    )
    parser.add_argument(
        "--adb",
        type=Path,
        default=Path("/opt/homebrew/share/android-commandlinetools/platform-tools/adb"),
    )
    parser.add_argument("--xcrun", type=Path, default=Path("/usr/bin/xcrun"))
    args = parser.parse_args()
    if (
        not cold.UUID.fullmatch(args.release)
        or not cold.UUID.fullmatch(args.subject)
        or not re.fullmatch(r"[0-9a-f]{64}", args.checkpoint_sha256)
    ):
        parser.error("Exact UUIDs and checkpoint SHA256 required")
    if args.recovery_evidence:
        if (
            not args.recovery_evidence_sha256
            or not re.fullmatch(r"[0-9a-f]{64}", args.recovery_evidence_sha256)
            or not args.database_inspection
            or not args.native_absence_evidence
        ):
            parser.error(
                "Checkpoint recovery requires pinned recovery/readonly database/native evidence files"
            )
    elif args.failed_resume_pid is None:
        parser.error("Normal continuation requires an explicit failed-resume PID")
    harness = None
    try:
        harness = Continuation(args)
        harness.run()
    except Exception as error:
        if harness:
            harness.note(
                "failed",
                error_type=type(error).__name__,
                message="Continuation failed closed. Original checkpoint/queue not cleared; no prepare or retry.",
            )
        raise SystemExit(
            "Continuation failed closed; preserve original proof and pending queue."
        ) from None
    finally:
        if harness:
            harness.cleanup()


if __name__ == "__main__":
    main()
