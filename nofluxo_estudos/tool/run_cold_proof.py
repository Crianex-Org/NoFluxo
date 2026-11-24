#!/usr/bin/env python3
"""Explicitly invoked native cold-process proof. Importing never runs devices/SDKs.

No shell, uninstall, app-data clearing, retry, hosted API or provider operations.
VM service URLs and define-file contents remain in memory/private files only.
"""
import argparse
import base64
import hashlib
import json
import os
from pathlib import Path
import queue
import re
import socket
import stat
import subprocess
import threading
import time
from urllib.parse import urlsplit, urlunsplit
import uuid


VM = re.compile(r"https?://(?:127\.0\.0\.1|localhost):\d+/[^\s\x1b]+")
UUID = re.compile(r"[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\Z")
ANDROID_APP = "com.crianex.nofluxo_estudos"
IOS_APP = "com.crianex.nofluxoEstudos"


def write_private(path, value):
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(fd, "w") as stream:
        json.dump(value, stream, indent=2, sort_keys=True)
        stream.write("\n")


def require_free_loopback_port(port=58432):
    """Match HTTPServer.allow_reuse_address, while rejecting a live listener.

    TIME_WAIT is closed-connection state, not an active coordinator. SO_REUSEADDR
    permits the same address reuse as HTTPServer without SO_REUSEPORT, so another
    active listener still fails bind. There is no sleep or automatic retry.
    """
    with socket.socket() as probe:
        probe.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        probe.bind(("127.0.0.1", port))


def ios_database_identity(container_path):
    root = Path(container_path)
    database = root / "Documents/nofluxo_studies_v1.db"
    for component in (root, root / "Documents", database):
        if component.is_symlink():
            raise RuntimeError("Symlink in iOS database path")
    info = database.stat()
    if not stat.S_ISREG(info.st_mode):
        raise RuntimeError("Required iOS SQLite database is not a regular file")
    return f"{info.st_dev}:{info.st_ino}"


def same_container(platform, before, after):
    if platform == "android":
        return before == after
    old = before.get("database_identity")
    new = after.get("database_identity")
    return bool(
        isinstance(old, str) and re.fullmatch(r"[0-9]+:[0-9]+", old) and old == new
    )


def local_database_snapshot(container_path):
    root = Path(container_path)
    identity = ios_database_identity(root)
    database = root / "Documents/nofluxo_studies_v1.db"

    def snapshot(file):
        if file.is_symlink():
            raise RuntimeError("SQLite sidecar must not be a symlink")
        fd = os.open(file, os.O_RDONLY | os.O_NOFOLLOW)
        with os.fdopen(fd, "rb") as stream:
            before = os.fstat(stream.fileno())
            if not stat.S_ISREG(before.st_mode):
                raise RuntimeError("SQLite snapshot requires regular files")
            digest = hashlib.sha256()
            for chunk in iter(lambda: stream.read(1024 * 1024), b""):
                digest.update(chunk)
            after = os.fstat(stream.fileno())
        if (before.st_dev, before.st_ino, before.st_size, before.st_mtime_ns) != (
            after.st_dev,
            after.st_ino,
            after.st_size,
            after.st_mtime_ns,
        ):
            raise RuntimeError("SQLite file changed during stopped-app snapshot")
        return {
            "identity": f"{before.st_dev}:{before.st_ino}",
            "bytes": before.st_size,
            "sha256": digest.hexdigest(),
        }

    main = snapshot(database)
    if main["identity"] != identity:
        raise RuntimeError("SQLite identity changed while snapshotting")
    sidecars = {}
    for suffix in ("-wal", "-shm", "-journal"):
        file = database.with_name(database.name + suffix)
        if file.exists() or file.is_symlink():
            sidecars[suffix] = snapshot(file)
    return {"main": main, "sidecars": sidecars}


def require_same_install_snapshot(before, after):
    if before != after:
        raise RuntimeError(
            "Install changed SQLite identity/content/sidecars; refusing launch"
        )


def ios_unified_log_command(xcrun, device):
    # Mirrors installed Flutter simulators.dart::launchDeviceUnifiedLogging.
    predicate = (
        'eventType = logEvent AND processImagePath ENDSWITH "Runner" AND '
        '(senderImagePath ENDSWITH "/Flutter" OR senderImagePath ENDSWITH "/libswiftCore.dylib" OR processImageUUID == senderImageUUID) AND '
        'NOT(eventMessage CONTAINS ": could not find icon for representation -> com.apple.") AND '
        'NOT(eventMessage BEGINSWITH "assertion failed: ") AND NOT(eventMessage CONTAINS " libxpc.dylib ")'
    )
    return [
        xcrun,
        "simctl",
        "spawn",
        device,
        "log",
        "stream",
        "--style",
        "json",
        "--predicate",
        predicate,
    ]


def vm_event_message(line):
    match = re.search(r'"eventMessage"\s*:\s*("(?:[^"\\]|\\.)*")', line)
    if match:
        value = json.loads(match.group(1))
        return value if isinstance(value, str) else ""
    return line


class Harness:
    def __init__(self, args):
        self.args = args
        self.root = args.worktree.resolve()
        self.cwd = self.root / "nofluxo_estudos"
        self.output = args.output.resolve()
        if not str(self.output).startswith("/private/tmp/") or self.output.exists():
            raise ValueError("Output must be a fresh directory beneath /private/tmp")
        self.output.mkdir(mode=0o700, parents=True)
        self.run_id = "cold_" + uuid.uuid4().hex
        self.children = []
        self.forward_ports = []
        self.command_index = 0
        self.log = self.output / "commands.jsonl"
        self.log.touch(mode=0o600)
        self.defines = args.defines.resolve()
        info = self.defines.stat()
        if info.st_uid != os.getuid() or info.st_mode & 0o077:
            raise ValueError("Private define file must be owner-only")
        self.base_defines = json.loads(self.defines.read_text())
        if not isinstance(self.base_defines, dict):
            raise ValueError("Define file must contain an object")
        for key in ("STUDY_TEST_A_EMAIL", "STUDY_TEST_A_PASSWORD"):
            if not self.base_defines.get(key):
                raise ValueError("Required synthetic QA-A definition absent")
        self.sdk_evidence()

    def note(self, stage, **values):
        event = {
            "at_utc": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
            "stage": stage,
            **values,
        }
        with self.log.open("a") as stream:
            stream.write(json.dumps(event, sort_keys=True) + "\n")
        print("COLD_STAGE " + json.dumps(event, sort_keys=True), flush=True)

    def sdk_evidence(self):
        sdk = self.args.flutter.resolve().parent.parent
        drive = sdk / "packages/flutter_tools/lib/src/commands/drive.dart"
        android = sdk / "packages/flutter_tools/lib/src/android/android_device.dart"
        drive_text = drive.read_text()
        if (
            "use-existing-app" not in drive_text
            or "application will not be automatically started" not in drive_text
        ):
            raise ValueError(
                "Installed Flutter source does not confirm existing-app attachment"
            )
        write_private(
            self.output / "sdk-source-contract.json",
            {
                "drive_source": str(drive),
                "drive_sha256": hashlib.sha256(drive.read_bytes()).hexdigest(),
                "android_source": str(android),
                "android_sha256": hashlib.sha256(android.read_bytes()).hexdigest(),
                "flags": [
                    "--use-existing-app=<private VM service URL>",
                    "--keep-app-running",
                ],
                "source_contract": "Existing-app option does not start the application. keep-app-running preserves it after driver completion.",
                "install_hazard": "Android installApp can uninstall after failed install. This script never invokes Flutter's installation path.",
                "vm_discovery": {
                    "android": "adb logcat --pid=<fresh app PID>, Dart VM service URL, explicit adb forward",
                    "ios": "Flutter SDK unified log stream started before ordinary simctl launch; decode JSON eventMessage",
                },
            },
        )

    def redact(self, text):
        # Known QA/config values never enter logs, even JSON/base64 representations.
        values = set()
        for key, value in getattr(self, "base_defines", {}).items():
            if isinstance(value, str) and len(value) >= 4:
                values.update(
                    (
                        value,
                        json.dumps(value)[1:-1],
                        base64.b64encode(value.encode()).decode(),
                        base64.b64encode((key + "=" + value).encode()).decode(),
                    )
                )
        for value in getattr(self, "private_vm_values", set()):
            values.add(value)
        for value in sorted(values, key=len, reverse=True):
            text = text.replace(value, "<redacted>")
        if re.search(
            r"DART_DEFINES|Authorization\s*[:=]|(?:auth(?:entication)?[ _-]?code)\s*[:=]",
            text,
            re.I,
        ):
            return "<sensitive configuration line redacted>\n"
        text = re.sub(
            r"(?:https?|wss?)://(?:127\.0\.0\.1|localhost):[0-9]+/[^\s\x1b]*",
            "<private VM/local URL redacted>",
            text,
        )
        text = re.sub(
            r"eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}",
            "<JWT redacted>",
            text,
        )
        return text

    def safe_args(self, argv):
        return [
            (
                "--use-existing-app=<redacted>"
                if str(a).startswith("--use-existing-app=")
                else self.redact(str(a))
            )
            for a in argv
        ]

    def command(self, stage, argv, timeout=30):
        self.command_index = getattr(self, "command_index", 0) + 1
        stage_name = re.sub(r"[^a-zA-Z0-9_-]", "-", stage)[:100]
        log_file = self.output / f"{self.command_index:03d}-{stage_name}.log"
        self.note(
            stage,
            command=self.safe_args(argv),
            state="started",
            private_log=log_file.name,
        )
        process = subprocess.Popen(
            [str(a) for a in argv],
            cwd=self.cwd,
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            text=True,
            errors="replace",
        )
        self.children.append(process)
        lines = queue.Queue(maxsize=256)

        def read():
            for line in process.stdout:
                try:
                    # Oversized lines are never partially logged: a truncation may
                    # expose a credential prefix or split a known redaction token.
                    lines.put(
                        (
                            line
                            if len(line) <= 65536
                            else "<oversized output line omitted>\n"
                        ),
                        timeout=1,
                    )
                except queue.Full:
                    pass

        thread = threading.Thread(target=read, daemon=True)
        thread.start()
        deadline = time.monotonic() + timeout
        heartbeat = time.monotonic()
        output = []
        size = 0
        fd = os.open(log_file, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        with os.fdopen(fd, "w") as diagnostic:
            while process.poll() is None or not lines.empty() or thread.is_alive():
                if time.monotonic() > deadline:
                    process.kill()
                    process.wait(timeout=10)
                    diagnostic.write("<command timed out; no retry>\n")
                    raise RuntimeError(
                        stage
                        + ": timeout; inspect redacted private stage log; no retry"
                    )
                try:
                    line = lines.get(timeout=0.2)
                    size += len(line)
                    if size <= 8_000_000:
                        output.append(line)
                        diagnostic.write(self.redact(line))
                        diagnostic.flush()
                except queue.Empty:
                    pass
                if time.monotonic() - heartbeat > 20:
                    self.note(stage, state="running", private_log=log_file.name)
                    heartbeat = time.monotonic()
        code = process.wait(timeout=5)
        self.note(stage, state="finished", returncode=code, private_log=log_file.name)
        if code:
            raise RuntimeError(
                stage + ": command failed; inspect redacted private stage log; no retry"
            )
        return "".join(output)

    def adb(self, *args):
        return [self.args.adb, "-s", self.args.android, *args]

    def sim(self, *args):
        return [self.args.xcrun, "simctl", *args]

    def container(self, platform, stage):
        if platform == "android":
            path = self.command(
                stage + "/path", self.adb("shell", "run-as", ANDROID_APP, "pwd")
            ).strip()
            inode = self.command(
                stage + "/inode",
                self.adb("shell", "run-as", ANDROID_APP, "stat", "-c", "%d:%i", "."),
            ).strip()
            if not path.startswith(
                ("/data/user/0/", "/data/data/")
            ) or not re.fullmatch(r"\d+:\d+", inode):
                raise RuntimeError("Unexpected Android data container")
            return {"path": path, "device_inode": inode}
        path = self.command(
            stage, self.sim("get_app_container", self.args.ios, IOS_APP, "data")
        ).strip()
        if "/Containers/Data/Application/" not in path:
            raise RuntimeError("Unexpected iOS data container")
        return {"path": path, "database_identity": ios_database_identity(path)}

    def database_snapshot(self, platform, container, stage):
        if platform != "ios":
            raise ValueError("Exact install database snapshots are scoped to iOS")
        return local_database_snapshot(container["path"])

    def install_preserving(self, platform, command, stage, original_container):
        if platform == "android":
            # Preserve the already native-verified Android protocol unchanged.
            self.command(stage + "/install-preserve", command, timeout=120)
            after = self.container(platform, stage + "/container")
            if not same_container(platform, original_container, after):
                raise RuntimeError(
                    "Android path/directory inode changed during install"
                )
            return after
        if self.pids(platform):
            raise RuntimeError("App must be stopped before install snapshot")
        before = self.container(platform, stage + "/before-container")
        if not same_container(platform, original_container, before):
            raise RuntimeError("Container identity changed before install")
        original = self.database_snapshot(platform, before, stage + "/before-snapshot")
        if self.pids(platform):
            raise RuntimeError("App started during pre-install snapshot")
        self.command(stage + "/install-preserve", command, timeout=120)
        after = self.container(platform, stage + "/after-container")
        if self.pids(platform):
            raise RuntimeError("App unexpectedly started during installation")
        observed = self.database_snapshot(platform, after, stage + "/after-snapshot")
        require_same_install_snapshot(original, observed)
        if not same_container(platform, original_container, after):
            raise RuntimeError(
                "Stable database/container identity changed during install"
            )
        file_name = re.sub(r"[^a-zA-Z0-9_-]", "-", stage) + "-install-preservation.json"
        write_private(
            self.output / file_name,
            {
                "platform": platform,
                "container_before": before,
                "container_after": after,
                "container_path_relocated": before["path"] != after["path"],
                "database_before": original,
                "database_after": observed,
                "exact_stopped_database_and_sidecars_preserved": True,
                "app_launched_before_checks": False,
            },
        )
        self.note(
            stage + "/install-preservation",
            outcome="pass",
            path_relocated=before["path"] != after["path"],
            private_evidence=file_name,
        )
        return after

    def pids(self, platform):
        if platform == "android":
            # shell pidof returns 1 when absent; use process listing instead.
            text = self.command(
                "android/process-list", self.adb("shell", "ps", "-A", "-o", "PID,NAME")
            )
            return [
                int(line.split()[0])
                for line in text.splitlines()
                if len(line.split()) == 2 and line.split()[1] == ANDROID_APP
            ]
        text = self.command(
            "ios/process-list", self.sim("spawn", self.args.ios, "launchctl", "list")
        )
        found = []
        for line in text.splitlines():
            cells = line.split()
            if (
                len(cells) == 3
                and cells[0].isdigit()
                and IOS_APP in cells[2]
                and ".RunnerTests" not in cells[2]
            ):
                found.append(int(cells[0]))
        return found

    def terminate(self, platform, expected=None):
        before = self.pids(platform)
        if expected is not None and before != [expected]:
            raise RuntimeError("Native PID does not match persisted Dart process PID")
        if before:
            argv = (
                self.adb("shell", "am", "force-stop", ANDROID_APP)
                if platform == "android"
                else self.sim("terminate", self.args.ios, IOS_APP)
            )
            self.command(platform + "/terminate", argv)
        after = self.pids(platform)
        if after:
            raise RuntimeError("Native process survived termination")
        self.note(
            platform + "/termination-proof", old_pids=before, remaining_pids=after
        )
        return {"before": before, "after": after}

    def marker(self, platform, phase):
        file = self.output / "protocol" / f"{self.run_id}-{platform}-{phase}.json"
        if not file.exists():
            raise RuntimeError("Expected strict coordinator checkpoint absent")
        return json.loads(file.read_text())

    def start_stream(self, argv):
        process = subprocess.Popen(
            [str(a) for a in argv],
            cwd=self.cwd,
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            text=True,
            bufsize=1,
        )
        self.children.append(process)
        lines = queue.Queue(maxsize=256)

        def reader():
            for line in process.stdout:
                try:
                    lines.put(line[:16384], timeout=1)
                except queue.Full:
                    pass

        threading.Thread(target=reader, daemon=True).start()
        return process, lines

    def launch_vm(self, platform):
        if platform == "android":
            self.command(
                "android/launch",
                self.adb("shell", "am", "start", "-n", ANDROID_APP + "/.MainActivity"),
            )
            pids = self.pids(platform)
            if len(pids) != 1:
                raise RuntimeError("Expected exactly one fresh Android PID")
            process, lines = self.start_stream(
                self.adb("logcat", "--pid=" + str(pids[0]), "-v", "raw")
            )
        else:
            # Subscribe before launch, as Flutter's simulator ProtocolDiscovery
            # does. Console-PTY is neither reliable for engine log announcements
            # nor safe to kill during host cleanup (it can terminate the app).
            process, lines = self.start_stream(
                ios_unified_log_command(self.args.xcrun, self.args.ios)
            )
            self.command(
                "ios/launch-with-unified-log-discovery",
                self.sim("launch", self.args.ios, IOS_APP),
            )
            if len(self.pids(platform)) != 1:
                raise RuntimeError(
                    "Expected exactly one newly launched iOS app process"
                )
        stream_index = getattr(self, "stream_index", 0) + 1
        self.stream_index = stream_index
        stream_file = self.output / f"{platform}-vm-discovery-{stream_index}.log"
        self.note(platform + "/vm-stream-diagnostics", private_log=stream_file.name)
        fd = os.open(stream_file, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        with os.fdopen(fd, "w") as diagnostic:
            deadline = time.monotonic() + 90
            while time.monotonic() < deadline:
                try:
                    line = lines.get(timeout=0.5)
                except queue.Empty:
                    if process.poll() is not None:
                        raise RuntimeError(
                            "VM discovery process ended before service discovery"
                        )
                    continue
                line = vm_event_message(line)
                diagnostic.write(self.redact(line))
                diagnostic.flush()
                if (
                    "Dart VM service" not in line
                    and "Observatory listening" not in line
                ):
                    continue
                match = VM.search(line)
                if not match:
                    continue
                uri = urlsplit(match.group(0).rstrip(".,)"))
                if not uri.port or uri.scheme != "http":
                    raise RuntimeError("Unexpected VM service endpoint")
                if platform == "android":
                    with socket.socket() as sock:
                        sock.bind(("127.0.0.1", 0))
                        port = sock.getsockname()[1]
                    self.command(
                        "android/forward-vm",
                        self.adb("forward", f"tcp:{port}", f"tcp:{uri.port}"),
                    )
                    self.forward_ports.append(port)
                    uri = uri._replace(netloc=f"127.0.0.1:{port}")
                self.note(platform + "/vm-discovered", endpoint="<kept in memory>")
                return urlunsplit(uri)
            raise RuntimeError("VM discovery timeout; no retry")

    def phase(self, platform, phase, original_container):
        defines = {
            **self.base_defines,
            "STUDY_COLD_PHASE": phase,
            "STUDY_COLD_RUN": self.run_id,
            "STUDY_EXPECTED_RELEASE": self.args.release,
            "STUDY_TEST_SUBJECT": self.args.subject,
            "STUDY_COLD_EXAM": True,
            "STUDY_EXAM_FIXTURE": False,
        }
        define_file = self.output / f"{platform}-{phase}-defines.json"
        write_private(define_file, defines)
        build = [
            self.args.flutter,
            "build",
            "apk" if platform == "android" else "ios",
            "--debug",
            "--no-pub",
            "--target=integration_test/cold_resume_test.dart",
            "--dart-define-from-file=" + str(define_file),
        ]
        if platform == "ios":
            build.append("--simulator")
        self.command(platform + "/" + phase + "/build", build, timeout=1200)
        if platform == "android":
            binary = self.cwd / "build/app/outputs/flutter-apk/app-debug.apk"
            install = self.adb("install", "-r", "-t", str(binary))
        else:
            binary = self.cwd / "build/ios/iphonesimulator/Runner.app"
            install = self.sim("install", self.args.ios, str(binary))
        preserved = self.install_preserving(
            platform, install, platform + "/" + phase, original_container
        )
        vm_uri = self.launch_vm(platform)
        self.private_vm_values = {vm_uri}
        self.private_vm_values.update(
            segment for segment in urlsplit(vm_uri).path.split("/") if len(segment) > 4
        )
        # This exact flag bypasses Flutter startup/installation. Never remove it.
        drive = [
            self.args.flutter,
            "drive",
            "--no-pub",
            "--driver=test_driver/integration_test.dart",
            "--target=integration_test/cold_resume_test.dart",
            "--use-existing-app=" + vm_uri,
            "--keep-app-running",
            "--device-id="
            + (self.args.android if platform == "android" else self.args.ios),
            "--dart-define-from-file=" + str(define_file),
        ]
        self.command(platform + "/" + phase + "/attach-driver", drive, timeout=420)
        marker = self.marker(platform, "prepare" if phase == "prepare" else "resume")
        checkpoint = marker if phase == "prepare" else marker["checkpoint"]
        if (
            checkpoint["release"] != self.args.release
            or checkpoint["subject"] != self.args.subject
        ):
            raise RuntimeError("Checkpoint release/subject mismatch")
        write_private(self.output / f"{platform}-{phase}-container.json", preserved)
        return marker

    def run(self):
        protocol = self.output / "protocol"
        protocol.mkdir(mode=0o700)
        # Refuse an occupied port; do not attach to another run's coordinator.
        require_free_loopback_port()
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
                raise RuntimeError("Coordinator failed to start")
            try:
                with socket.create_connection(("127.0.0.1", 58432), timeout=0.2):
                    break
            except OSError:
                time.sleep(0.1)
        else:
            raise RuntimeError("Coordinator startup timeout")
        results = []
        platforms = (
            ["android", "ios"] if self.args.platform == "both" else [self.args.platform]
        )
        for platform in platforms:
            if platform == "ios" and not self.args.ios:
                raise ValueError("Explicit iOS simulator UUID required")
            baseline = self.container(platform, platform + "/baseline-container")
            self.terminate(platform)
            if platform == "android":
                for port in (58421, 58430, 58432):
                    self.command(
                        "android/reverse-local-port",
                        self.adb("reverse", f"tcp:{port}", f"tcp:{port}"),
                    )
            prepare = self.phase(platform, "prepare", baseline)
            termination = self.terminate(platform, prepare["prepare_pid"])
            if not same_container(
                platform,
                baseline,
                self.container(platform, platform + "/terminated-container"),
            ):
                raise RuntimeError("Data container changed after termination")
            resume = self.phase(platform, "resume", baseline)
            if (
                resume["checkpoint"] != prepare
                or resume["resume_pid"] == prepare["prepare_pid"]
            ):
                raise RuntimeError("Cold process checkpoint/PID mismatch")
            if self.pids(platform) != [resume["resume_pid"]]:
                raise RuntimeError("Resumed native PID differs from test PID")
            results.append(
                {
                    "platform": platform,
                    "release": self.args.release,
                    "run": self.run_id,
                    "container": baseline,
                    "prepare_pid": prepare["prepare_pid"],
                    "resume_pid": resume["resume_pid"],
                    "termination": termination,
                    "event_id": prepare["event"],
                    "body_sha256": prepare["body_sha256"],
                    "exam_id": prepare["exam"],
                    "deadline": prepare["deadline"],
                    "outcome": "pass",
                }
            )
            self.note(platform + "/complete", outcome="pass")
        write_private(
            self.output / "RESULT.json",
            {"schema": 1, "outcome": "pass", "results": results},
        )

    def cleanup(self):
        # Only host processes created here are stopped. App data/binaries are retained.
        for child in reversed(self.children):
            if child.poll() is None:
                child.terminate()
                try:
                    child.wait(timeout=5)
                except subprocess.TimeoutExpired:
                    child.kill()
                    child.wait(timeout=5)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--platform", choices=["android", "ios", "both"], default="both"
    )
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
    if not UUID.fullmatch(args.release) or not UUID.fullmatch(args.subject):
        parser.error("Exact release and subject UUIDs are required")
    harness = None
    try:
        harness = Harness(args)
        harness.run()
    except Exception as error:
        if harness:
            harness.note(
                "failed",
                error_type=type(error).__name__,
                message="Failed closed; inspect last safe stage. No automatic retry or uninstall.",
            )
        raise SystemExit(
            "Cold proof failed closed; no automatic retry. Inspect private command stages."
        ) from None
    finally:
        if harness:
            harness.cleanup()


if __name__ == "__main__":
    main()
