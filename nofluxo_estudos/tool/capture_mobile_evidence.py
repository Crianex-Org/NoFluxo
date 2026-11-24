"""Bounded local simulator evidence coordinator; importing performs no operations."""

from __future__ import annotations

import argparse
from contextlib import contextmanager
from dataclasses import dataclass
import hashlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import math
import os
from pathlib import Path
import re
import signal
import shlex
import subprocess
import threading
import tempfile
import time
import uuid

PORT = 58431
COMMAND_TIMEOUT = 15
BODY_TIMEOUT = 5
MAX_BODY = 2048
MAX_TRACE = 512
MAX_IMAGE_BYTES = 32 * 1024 * 1024
APPEARANCE = {"dark", "large-text", "restore"}
STOP_NAMES = {"offline-pending", "account-restored"}
NAMES = {
    "login",
    "account",
    "motion-keyboard",
    "navigation-back",
    "subjects",
    "comments",
    "exam",
    "exam-result",
    "devices",
    "tree",
    "topic",
    "theory",
    "after-read",
    "question",
    "result",
    "progress",
    "dark",
    "large-text",
    "restore",
    "math-offline",
    "offline-pending",
    "diagnostic",
    "general",
    "review",
    "account-restored",
}


class CaptureError(RuntimeError):
    """Only fixed, non-sensitive codes may cross the coordinator boundary."""


@dataclass(frozen=True)
class CaptureConfig:
    output_dir: Path
    ios: str
    android: str
    adb: str


def validate_config(config: CaptureConfig) -> None:
    if not re.fullmatch(
        r"[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}", config.ios
    ):
        raise CaptureError("EXPLICIT_IOS_SIMULATOR_UUID_REQUIRED")
    match = re.fullmatch(r"emulator-([0-9]{4})", config.android)
    if not match or not 5554 <= int(match[1]) <= 5682 or int(match[1]) % 2:
        raise CaptureError("EXPLICIT_ANDROID_EMULATOR_REQUIRED")
    adb = Path(config.adb)
    if (
        not adb.is_absolute()
        or adb.name != "adb"
        or not adb.is_file()
        or not os.access(adb, os.X_OK)
    ):
        raise CaptureError("EXPLICIT_ADB_EXECUTABLE_REQUIRED")
    root = config.output_dir
    if (
        not root.is_absolute()
        or root == Path(root.anchor)
        or root.is_symlink()
        or ".." in root.parts
    ):
        raise CaptureError("DEDICATED_OUTPUT_DIRECTORY_REQUIRED")
    # Standard macOS /tmp aliases may resolve, but a supplied directory itself
    # and all evidence children must never be symlinks.
    for parent in root.parents:
        if parent.is_symlink() and str(parent) not in {"/tmp", "/var", "/var/run"}:
            raise CaptureError("UNSAFE_OUTPUT_PARENT")
    if root.exists() and (not root.is_dir() or root.stat().st_uid != os.getuid()):
        raise CaptureError("OWNED_OUTPUT_DIRECTORY_REQUIRED")


@dataclass
class Recorder:
    path: Path
    process: object | None = None
    remote_path: str | None = None
    remote_pid: str | None = None
    remote_starttime: int | None = None


class CaptureCoordinator:
    def __init__(
        self,
        config: CaptureConfig,
        *,
        run=subprocess.run,
        popen=subprocess.Popen,
        sleep=time.sleep,
        timer=threading.Timer,
    ):
        validate_config(config)
        self.config = config
        self.root = config.output_dir.resolve()
        self.root.mkdir(parents=True, exist_ok=True, mode=0o700)
        self.run_command, self.popen, self.sleep = run, popen, sleep
        self.timer = timer
        self.timers: dict[str, object] = {}
        self.lock = threading.RLock()
        self.recorders: dict[str, Recorder] = {}
        self.pending: dict[str, dict] = {}
        self.original_settings: dict[str, dict] = {}
        self.trace: list[dict] = []
        self.closed = False
        self.session = uuid.uuid4().hex
        # Native tools receive OS/toolchain environment, not provider/Auth keys.
        self.env = {
            k: v
            for k, v in os.environ.items()
            if k
            in {
                "PATH",
                "HOME",
                "TMPDIR",
                "USER",
                "LOGNAME",
                "LANG",
                "LC_ALL",
                "DEVELOPER_DIR",
                "SDKROOT",
                "ANDROID_HOME",
                "ANDROID_SDK_ROOT",
                "JAVA_HOME",
            }
        }

    @contextmanager
    def operation(self):
        if not self.lock.acquire(timeout=1):
            raise CaptureError("CAPTURE_BUSY")
        try:
            if self.closed:
                raise CaptureError("COORDINATOR_CLOSED")
            if len(self.trace) >= MAX_TRACE:
                raise CaptureError("TRACE_LIMIT")
            yield
        finally:
            self.lock.release()

    def path(self, platform: str, filename: str) -> Path:
        if platform not in {"ios", "android"} or filename not in {
            "flow.mp4",
            *(name + ".png" for name in NAMES),
        }:
            raise CaptureError("INVALID_CAPTURE_PATH")
        folder = self.root / platform
        if folder.is_symlink() or (folder.exists() and not folder.is_dir()):
            raise CaptureError("UNSAFE_OUTPUT_PATH")
        folder.mkdir(exist_ok=True, mode=0o700)
        target = folder / filename
        if (
            target.is_symlink()
            or (
                target.exists()
                and (not target.is_file() or target.stat().st_nlink != 1)
            )
            or target.resolve().parent != folder
        ):
            raise CaptureError("UNSAFE_OUTPUT_PATH")
        return target

    def run(self, argv):
        return self.run_command(
            argv,
            check=True,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            timeout=COMMAND_TIMEOUT,
            env=self.env,
        )

    def adb(self, *argv):
        return self.run([self.config.adb, "-s", self.config.android, *argv])

    def os_settings(self, platform):
        if platform == "ios":
            prefix = ["xcrun", "simctl", "ui", self.config.ios]
            return {
                "appearance": self.run(prefix + ["appearance"])
                .stdout.decode()
                .strip()
                .lower(),
                "content_size": self.run(prefix + ["content_size"])
                .stdout.decode()
                .strip()
                .lower(),
            }
        return {
            "appearance": self.adb("shell", "cmd", "uimode", "night")
            .stdout.decode()
            .strip()
            .lower(),
            "text_scale": float(
                self.adb("shell", "settings", "get", "system", "font_scale")
                .stdout.decode()
                .strip()
            ),
        }

    def verify_os(self, platform, name, observed):
        if platform == "ios":
            valid = (name != "dark" or observed["appearance"] == "dark") and (
                name != "restore" or observed["appearance"] == "light"
            )
            if name == "large-text":
                valid = (
                    valid
                    and observed["content_size"]
                    == "accessibility-extra-extra-extra-large"
                )
            if name == "restore":
                valid = valid and observed["content_size"] == "large"
        else:
            valid = (
                name != "dark" or observed["appearance"] in {"night mode: yes", "yes"}
            ) and (
                name != "restore" or observed["appearance"] in {"night mode: no", "no"}
            )
            if name == "large-text":
                valid = valid and math.isclose(
                    observed["text_scale"], 1.5, abs_tol=0.01
                )
            if name == "restore":
                valid = valid and math.isclose(
                    observed["text_scale"], 1.0, abs_tol=0.01
                )
        if not valid:
            raise CaptureError("OS_SETTINGS_NOT_CONFIRMED")

    def record(self, entry):
        path = self.root / "trace.json"
        if path.is_symlink() or (
            path.exists() and (not path.is_file() or path.stat().st_nlink != 1)
        ):
            raise CaptureError("UNSAFE_OUTPUT_PATH")
        updated = [*self.trace, entry]
        fd, temporary = tempfile.mkstemp(
            prefix="capture-trace-", suffix=".json", dir=self.root
        )
        try:
            with os.fdopen(fd, "w") as stream:
                stream.write(json.dumps(updated, indent=2) + "\n")
            os.replace(temporary, path)
        finally:
            if os.path.exists(temporary):
                os.unlink(temporary)
        self.trace = updated
        return entry

    def settings(self, platform, name):
        # A failed journey may leave authentication fields filled.
        # Fail before paths, recorder startup or any native operation.
        if name in {"login", "motion-keyboard"}:
            raise CaptureError("AUTH_SCREEN_CAPTURE_FORBIDDEN")
        with self.operation():
            self.path(platform, name + ".png")
            observed = {}
            if name in APPEARANCE:
                if platform not in self.original_settings:
                    self.original_settings[platform] = self.os_settings(platform)
                if platform == "ios":
                    prefix = ["xcrun", "simctl", "ui", self.config.ios]
                    if name in {"dark", "restore"}:
                        self.run(
                            prefix
                            + ["appearance", "dark" if name == "dark" else "light"]
                        )
                    if name in {"large-text", "restore"}:
                        self.run(
                            prefix
                            + [
                                "content_size",
                                (
                                    "accessibility-extra-extra-extra-large"
                                    if name == "large-text"
                                    else "large"
                                ),
                            ]
                        )
                else:
                    if name in {"dark", "restore"}:
                        self.adb(
                            "shell",
                            "cmd",
                            "uimode",
                            "night",
                            "yes" if name == "dark" else "no",
                        )
                    if name in {"large-text", "restore"}:
                        self.adb(
                            "shell",
                            "settings",
                            "put",
                            "system",
                            "font_scale",
                            "1.5" if name == "large-text" else "1.0",
                        )
                observed = self.os_settings(platform)
                self.verify_os(platform, name, observed)
            ticket = uuid.uuid4().hex
            entry = {
                "platform": platform,
                "name": name,
                "phase": "/settings",
                "accepted": True,
                "settings_id": ticket,
                "os_settings": observed,
            }
            result = self.record(entry)
            self.pending[platform] = entry
            return result

    def start_recording(self, platform):
        path = self.path(platform, "flow.mp4")
        if path.exists():
            raise CaptureError("RECORDING_OUTPUT_ALREADY_EXISTS")
        if platform == "ios":
            process = self.popen(
                [
                    "xcrun",
                    "simctl",
                    "io",
                    self.config.ios,
                    "recordVideo",
                    "--codec=h264",
                    str(path),
                ],
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                env=self.env,
            )
            self.recorders[platform] = Recorder(path, process=process)
        else:
            remote = "/sdcard/nofluxo-study-flow-" + self.session + ".mp4"
            # Remote path contains only our generated hex session, never input.
            command = f"nohup screenrecord --time-limit 180 {remote} >/dev/null 2>&1 </dev/null & echo $!"
            pid = (
                self.adb("shell", "sh", "-c", shlex.quote(command))
                .stdout.decode()
                .strip()
            )
            if not re.fullmatch(r"[1-9][0-9]{0,9}", pid) or pid == "1":
                raise CaptureError("RECORDER_PID_UNVERIFIED")
            recorder = Recorder(path, remote_path=remote, remote_pid=pid)
            self.recorders[platform] = recorder
            recorder.remote_starttime, _, _ = self.remote_identity(recorder.remote_pid)
            if not self.remote_owned(recorder):
                raise CaptureError("RECORDER_OWNERSHIP_LOST")
        recorder = self.recorders[platform]
        timer = self.timer(180, self.expire_recording, args=(platform, recorder))
        timer.daemon = True
        self.timers[platform] = timer
        timer.start()

    def expire_recording(self, platform, recorder):
        with self.lock:
            if self.recorders.get(platform) is recorder:
                try:
                    self.stop_recording(platform)
                except (CaptureError, subprocess.SubprocessError, OSError):
                    # Retain ownership for explicit close() retry; no false success.
                    pass

    def remote_identity(self, pid):
        if not re.fullmatch(r"[1-9][0-9]{0,9}", pid or "") or pid == "1":
            raise CaptureError("RECORDER_PID_UNVERIFIED")
        raw = self.adb("shell", "cat", f"/proc/{pid}/stat").stdout.decode().strip()
        # comm may contain spaces or parentheses; greedily bind its final closing
        # delimiter, then read Linux field22 (starttime) independently of args.
        match = re.fullmatch(r"([0-9]+) \((.*)\) ([A-Z]) (.*)", raw)
        if not match or match[1] != pid:
            raise CaptureError("RECORDER_BIRTH_UNVERIFIED")
        fields = [match[3], *match[4].split()]
        if len(fields) < 20 or not fields[19].isdigit() or int(fields[19]) <= 0:
            raise CaptureError("RECORDER_BIRTH_UNVERIFIED")
        return int(fields[19]), fields[0], match[2]

    def remote_owned(self, recorder, *, recheck_exit=True):
        try:
            output = self.adb(
                "shell", "ps", "-p", recorder.remote_pid, "-o", "PID,ARGS"
            ).stdout.decode()
        except subprocess.CalledProcessError as error:
            # Android toybox ps returns 1 + just its header after the selected
            # PID exits. Permission/device/command failures remain failures.
            if (
                error.returncode == 1
                and not error.stderr
                and (error.stdout or b"").decode().split() == ["PID", "ARGS"]
            ):
                return False
            raise
        rows = [line.strip().split(None, 1) for line in output.splitlines()]
        for row in rows:
            if row and row[0] == recorder.remote_pid:
                try:
                    birth, state, name = self.remote_identity(recorder.remote_pid)
                except subprocess.CalledProcessError as error:
                    missing = (
                        f"cat: /proc/{recorder.remote_pid}/stat: No such file or directory\n"
                    ).encode()
                    # The recorder can exit between ps and /proc. Recheck once,
                    # still verifying birth/path if this PID has been reused.
                    if (
                        recheck_exit
                        and error.returncode == 1
                        and error.stderr == missing
                    ):
                        return self.remote_owned(recorder, recheck_exit=False)
                    raise
                if (
                    recorder.remote_starttime is None
                    or birth != recorder.remote_starttime
                ):
                    raise CaptureError("RECORDER_OWNERSHIP_LOST")
                # A verified zombie has exited and cannot flush or be signalled.
                # Never infer this from stripped ps args alone (PID reuse).
                if state == "Z" and name == "screenrecord":
                    return False
                if (
                    len(row) != 2
                    or "screenrecord" not in row[1].split()
                    or recorder.remote_path not in row[1].split()
                ):
                    raise CaptureError("RECORDER_OWNERSHIP_LOST")
                return True
        return False

    def stop_recording(self, platform):
        recorder = self.recorders.get(platform)
        if recorder is None:
            return
        if platform == "ios":
            process = recorder.process
            if process.poll() is None:
                process.send_signal(signal.SIGINT)
                try:
                    process.wait(timeout=5)
                except subprocess.TimeoutExpired:
                    process.terminate()
                    try:
                        process.wait(timeout=1)
                    except subprocess.TimeoutExpired:
                        process.kill()
                        process.wait(timeout=1)
        else:
            for sig in ["-2", "-15", "-9"]:
                if not self.remote_owned(recorder):
                    break
                self.adb("shell", "kill", sig, recorder.remote_pid)
                for _ in range(5):
                    if not self.remote_owned(recorder):
                        break
                    self.sleep(0.1)
                else:
                    continue
                break
            if self.remote_owned(recorder):
                raise CaptureError("RECORDER_STOP_TIMEOUT")
            self.path(platform, "flow.mp4")
            self.adb("pull", recorder.remote_path, str(recorder.path))
            self.adb("shell", "rm", "--", recorder.remote_path)
        self.recorders.pop(platform, None)
        timer = self.timers.pop(platform, None)
        if timer is not None:
            timer.cancel()

    def capture(self, platform, name, rendered=None, settings_id=None):
        # A failed journey may leave authentication fields filled.
        # Fail before paths, recorder startup or any native operation.
        if name in {"login", "motion-keyboard"}:
            raise CaptureError("AUTH_SCREEN_CAPTURE_FORBIDDEN")
        with self.operation():
            path = self.path(platform, name + ".png")
            confirmed = {}
            if name in APPEARANCE:
                pending = self.pending.get(platform)
                if (
                    not pending
                    or pending["name"] != name
                    or pending["settings_id"] != settings_id
                ):
                    raise CaptureError("SETTINGS_ORDER_REQUIRED")
                if not isinstance(rendered, dict) or set(rendered) != {
                    "brightness",
                    "text_scale",
                }:
                    raise CaptureError("RENDERED_METRICS_REQUIRED")
                brightness, scale = rendered["brightness"], rendered["text_scale"]
                if (
                    brightness not in {"dark", "light"}
                    or isinstance(scale, bool)
                    or not isinstance(scale, (int, float))
                    or not math.isfinite(scale)
                    or not 0.5 <= scale <= 5
                ):
                    raise CaptureError("INVALID_RENDERED_METRICS")
                if (
                    (name == "dark" and brightness != "dark")
                    or (name == "large-text" and scale <= 1.4)
                    or (
                        name == "restore"
                        and (
                            brightness != "light"
                            or not math.isclose(scale, 1, abs_tol=0.01)
                        )
                    )
                ):
                    raise CaptureError("RENDERED_SETTINGS_NOT_CONFIRMED")
                confirmed = self.os_settings(platform)
                self.verify_os(platform, name, confirmed)
            if name in {"login", "subjects", "tree"} and platform not in self.recorders:
                self.start_recording(platform)
            if platform == "ios":
                self.run(
                    ["xcrun", "simctl", "io", self.config.ios, "screenshot", str(path)]
                )
            else:
                pixels = self.adb("exec-out", "screencap", "-p").stdout
                fd = os.open(
                    path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC | os.O_NOFOLLOW, 0o600
                )
                with os.fdopen(fd, "wb") as stream:
                    stream.write(pixels)
            if (
                not path.is_file()
                or path.is_symlink()
                or not 0 < path.stat().st_size <= MAX_IMAGE_BYTES
            ):
                raise CaptureError("EMPTY_CAPTURE")
            pixels = path.read_bytes()
            if (
                pixels[:8] != b"\x89PNG\r\n\x1a\n"
                or pixels[-12:] != b"\x00\x00\x00\x00IEND\xaeB\x60\x82"
            ):
                raise CaptureError("INVALID_PNG_CAPTURE")
            if name in {"progress", "account-restored"}:
                self.stop_recording(platform)
            entry = {
                "platform": platform,
                "name": name,
                "phase": "/capture",
                "accepted": True,
                "bytes": path.stat().st_size,
                "sha256": hashlib.sha256(pixels).hexdigest(),
            }
            if name in APPEARANCE:
                entry.update(
                    settings_id=settings_id, rendered=rendered, os_settings=confirmed
                )
            result = self.record(entry)
            if name in APPEARANCE:
                self.pending.pop(platform, None)
            return result

    def finish(self, platform, name="account-restored"):
        if name not in STOP_NAMES:
            raise CaptureError("INVALID_REQUEST")
        with self.operation():
            self.stop_recording(platform)
            return self.record(
                {"platform": platform, "name": name, "phase": "/stop", "accepted": True}
            )

    def restore_original_settings(self, platform, original):
        if platform == "ios":
            if original["appearance"] not in {"light", "dark"} or not re.fullmatch(
                r"[a-z][a-z-]{0,79}", original["content_size"]
            ):
                raise CaptureError("INVALID_ORIGINAL_OS_SETTINGS")
            prefix = ["xcrun", "simctl", "ui", self.config.ios]
            self.run(prefix + ["appearance", original["appearance"]])
            self.run(prefix + ["content_size", original["content_size"]])
        else:
            mode = original["appearance"].rsplit(":", 1)[-1].strip()
            scale = original["text_scale"]
            if mode not in {
                "yes",
                "no",
                "auto",
                "custom_schedule",
                "custom_bedtime",
            } or not (math.isfinite(scale) and 0.5 <= scale <= 5):
                raise CaptureError("INVALID_ORIGINAL_OS_SETTINGS")
            self.adb("shell", "cmd", "uimode", "night", mode)
            self.adb("shell", "settings", "put", "system", "font_scale", str(scale))
        if self.os_settings(platform) != original:
            raise CaptureError("ORIGINAL_OS_SETTINGS_NOT_RESTORED")

    def close(self):
        # Shutdown operates only on stored Popen handles / exact verified remote PIDs.
        with self.lock:
            self.closed = True
            failures = []
            for platform in list(self.recorders):
                try:
                    self.stop_recording(platform)
                except (CaptureError, subprocess.SubprocessError, OSError):
                    failures.append(platform)
            for platform, original in list(self.original_settings.items()):
                try:
                    self.restore_original_settings(platform, original)
                    self.original_settings.pop(platform, None)
                except (CaptureError, subprocess.SubprocessError, OSError):
                    failures.append("settings:" + platform)
            if failures:
                raise CaptureError("RECORDER_OR_SETTINGS_CLEANUP_FAILED")


def create_handler(coordinator):
    class Handler(BaseHTTPRequestHandler):
        def log_message(self, format, *args):
            pass

        def response(self, status, body):
            data = json.dumps(body).encode()
            self.send_response(status)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(data)))
            self.send_header("Connection", "close")
            self.end_headers()
            self.wfile.write(data)
            self.close_connection = True

        def do_GET(self):
            self.response(
                200 if self.path == "/" else 404, {"ready": not coordinator.closed}
            )

        def do_POST(self):
            try:
                if self.headers.get("Origin") or self.headers.get("Host") not in {
                    f"127.0.0.1:{PORT}",
                    f"localhost:{PORT}",
                }:
                    return self.response(
                        403,
                        {"accepted": False, "code": "LOCAL_NATIVE_REQUEST_REQUIRED"},
                    )
                size = self.headers.get("Content-Length", "")
                if (
                    not re.fullmatch(r"[0-9]{1,4}", size)
                    or not 0 < int(size) <= MAX_BODY
                    or self.path not in {"/settings", "/capture", "/stop"}
                    or self.headers.get("Transfer-Encoding")
                ):
                    return self.response(
                        400, {"accepted": False, "code": "INVALID_REQUEST"}
                    )
                raw = self.rfile.read(int(size))
                if len(raw) != int(size):
                    raise CaptureError("INCOMPLETE_BODY")
                body = json.loads(raw)
                if not isinstance(body, dict) or set(body) - {
                    "platform",
                    "name",
                    "rendered",
                    "settings_id",
                }:
                    raise CaptureError("INVALID_REQUEST")
                platform, name = body.get("platform"), body.get("name")
                if (
                    not isinstance(platform, str)
                    or platform not in {"ios", "android"}
                    or not isinstance(name, str)
                    or name not in NAMES
                ):
                    raise CaptureError("INVALID_REQUEST")
                if self.path == "/stop":
                    if set(body) != {"platform", "name"} or name not in STOP_NAMES:
                        raise CaptureError("INVALID_REQUEST")
                    return self.response(200, coordinator.finish(platform, name))
                result = (
                    coordinator.settings(platform, name)
                    if self.path == "/settings"
                    else coordinator.capture(
                        platform, name, body.get("rendered"), body.get("settings_id")
                    )
                )
                self.response(200, result)
            except (CaptureError, ValueError, TypeError, KeyError) as error:
                code = (
                    str(error) if isinstance(error, CaptureError) else "INVALID_REQUEST"
                )
                self.response(
                    (
                        503
                        if code in {"CAPTURE_BUSY", "TRACE_LIMIT", "COORDINATOR_CLOSED"}
                        else 400
                    ),
                    {"accepted": False, "code": code},
                )
            except (TimeoutError, OSError, subprocess.SubprocessError):
                self.response(503, {"accepted": False, "code": "CAPTURE_FAILED"})

    return Handler


class BoundedServer(ThreadingHTTPServer):
    daemon_threads = True
    block_on_close = False

    def __init__(self, address, handler):
        self.slots = threading.BoundedSemaphore(8)
        super().__init__(address, handler)

    def get_request(self):
        request, address = super().get_request()
        request.settimeout(BODY_TIMEOUT)
        return request, address

    def process_request(self, request, client_address):
        if not self.slots.acquire(blocking=False):
            self.shutdown_request(request)
            return
        try:
            super().process_request(request, client_address)
        except Exception:
            self.slots.release()
            raise

    def process_request_thread(self, request, client_address):
        try:
            super().process_request_thread(request, client_address)
        finally:
            self.slots.release()


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ["output-dir", "ios", "android", "adb"]:
        parser.add_argument(
            "--" + name, required=True, type=Path if name == "output-dir" else str
        )
    args = parser.parse_args(argv)
    coordinator = CaptureCoordinator(
        CaptureConfig(args.output_dir, args.ios, args.android, args.adb)
    )
    server = BoundedServer(("127.0.0.1", PORT), create_handler(coordinator))

    def shutdown(_signum, _frame):
        raise KeyboardInterrupt

    signal.signal(signal.SIGINT, shutdown)
    signal.signal(signal.SIGTERM, shutdown)
    print(f"Local native capture coordinator ready on 127.0.0.1:{PORT}", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
        coordinator.close()


if __name__ == "__main__":
    try:
        main()
    except (CaptureError, OSError, subprocess.SubprocessError):
        print(
            "Native capture coordinator failed; no private subprocess output emitted.",
            flush=True,
        )
        raise SystemExit(1)
