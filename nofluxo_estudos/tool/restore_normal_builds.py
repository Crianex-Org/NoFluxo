#!/usr/bin/env python3
"""Build, audit, preserve-install and launch normal main.dart apps. Never runs on import."""
import argparse
import base64
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import queue
import re
import shlex
import subprocess
import threading
import time
from urllib.parse import unquote, urlsplit
import zipfile

spec = importlib.util.spec_from_file_location(
    "cold_host", Path(__file__).with_name("run_cold_proof.py")
)
cold = importlib.util.module_from_spec(spec)
spec.loader.exec_module(cold)

MARKERS = (
    "integration_test/journey_test.dart",
    "integration_test/cold_resume_test.dart",
    "integration_test/community_journey_test.dart",
    "integration_test/motion_journey_test.dart",
    ".env.integration.json",
    "STUDY_TEST_A_PASSWORD",
    "STUDY_TEST_B_PASSWORD",
    "STUDY_COLD_PHASE",
    "STUDY_COLD_RUN",
    "cold process prepare restores exact pending event",
)
PUBLIC_KEYS = {"SUPABASE_ANON_KEY", "SUPABASE_PUBLISHABLE_KEY"}
SECRET_KEY = re.compile(
    r"PASSWORD|SECRET|TOKEN|API_KEY|SERVICE_ROLE|SERVICE_KEY|EDITORIAL.*KEY|MCP.*KEY|DATABASE_URL|DB_URL|KEY$",
    re.I,
)
BUILTIN_DEFINES = {
    "FLUTTER_VERSION",
    "FLUTTER_CHANNEL",
    "FLUTTER_GIT_URL",
    "FLUTTER_FRAMEWORK_REVISION",
    "FLUTTER_ENGINE_REVISION",
    "FLUTTER_DART_VERSION",
    "dart.vm.product",
    "dart.vm.profile",
}


def env_values(path):
    stat = path.stat()
    if stat.st_uid != os.getuid() or stat.st_mode & 0o077:
        raise ValueError("Secret source must be owned and private0600")
    text = path.read_text()
    if path.suffix == ".json":
        value = json.loads(text)
        if not isinstance(value, dict):
            raise ValueError("Private JSON source must be an object")
        return value
    result = {}
    for line in text.splitlines():
        line = line.strip()
        if not line or line.startswith("#"):
            continue
        if line.startswith("export "):
            line = line[7:]
        key, separator, value = line.partition("=")
        if not separator or not re.fullmatch(r"[A-Za-z_][A-Za-z0-9_]*", key.strip()):
            raise ValueError("Private env source has an unsupported line")
        tokens = shlex.split(value, comments=True, posix=True)
        result[key.strip()] = " ".join(tokens)
    return result


def collect_secrets(paths):
    secrets = set()
    qa_passwords = 0
    for path in paths:
        for key, value in env_values(path).items():
            if (
                key.upper() in PUBLIC_KEYS
                or not SECRET_KEY.search(key)
                or not isinstance(value, str)
                or not value
            ):
                continue
            if len(value) < 8:
                raise ValueError("Secret too short for meaningful binary audit")
            secrets.add(value)
            if "PASSWORD" in key.upper() and (
                "STUDY_TEST" in key.upper() or "QA" in key.upper()
            ):
                qa_passwords += 1
            if "://" in value:
                password = urlsplit(value).password
                if password:
                    secrets.add(unquote(password))
    if qa_passwords < 2:
        raise ValueError(
            "Both known synthetic QA passwords must be supplied for the scan"
        )
    return secrets


def inspect_bytes(data, secrets):
    # Entire archive members/binaries are scanned, not just textual assets.
    secret_matches = 0
    marker_matches = 0
    for value in secrets:
        if any(
            value.encode(encoding) in data
            for encoding in ("utf-8", "utf-16-le", "utf-16-be")
        ):
            secret_matches += 1
    for marker in MARKERS:
        if any(
            marker.encode(encoding) in data
            for encoding in ("utf-8", "utf-16-le", "utf-16-be")
        ):
            marker_matches += 1
    return secret_matches, marker_matches


def audit_artifact(binary, platform, secrets):
    total_bytes = 0
    files = 0
    secret_matches = 0
    marker_matches = 0
    env_assets = 0
    kernel_assets = 0
    public_anon = set()

    def inspect(name, data):
        nonlocal total_bytes, files, secret_matches, marker_matches, env_assets, kernel_assets
        total_bytes += len(data)
        files += 1
        if ".env.integration" in name or "cold_resume_test" in name:
            raise ValueError("Test configuration/entry bundled in artifact")
        if name.endswith("flutter_assets/.env"):
            env_assets += 1
            fields = {}
            for line in data.decode("utf-8").splitlines():
                if line.strip() and not line.lstrip().startswith("#"):
                    key, separator, value = line.partition("=")
                    if not separator:
                        raise ValueError("Malformed public app env asset")
                    fields[key.strip()] = value.strip().strip("\"'")
            if set(fields) != {"SUPABASE_URL", "SUPABASE_ANON_KEY", "API_BASE_URL"}:
                raise ValueError("Unexpected bundled env keys/debug override")
            for key, port in (("SUPABASE_URL", 58421), ("API_BASE_URL", 58430)):
                url = urlsplit(fields[key])
                if (
                    url.scheme != "http"
                    or url.hostname not in {"localhost", "127.0.0.1", "10.0.2.2"}
                    or url.port != port
                    or url.username
                    or url.password
                    or url.query
                    or url.fragment
                ):
                    raise ValueError("App asset must target isolated local services")
            anon = fields["SUPABASE_ANON_KEY"]
            if anon.startswith(("sb_secret_", "sk-")):
                raise ValueError("Privileged value placed in public anon asset")
            if anon.count(".") == 2:
                encoded_claims = anon.split(".")[1]
                claims = json.loads(
                    base64.urlsafe_b64decode(
                        encoded_claims + "=" * (-len(encoded_claims) % 4)
                    )
                )
                if claims.get("role") != "anon":
                    raise ValueError("Bundled public JWT must have anon role")
            elif not anon.startswith("sb_publishable_"):
                raise ValueError("Unsupported public anon key representation")
            public_anon.add(anon)
        if name.endswith("flutter_assets/kernel_blob.bin"):
            kernel_assets += 1
            if b"lib/main.dart" not in data:
                raise ValueError(
                    "Debug kernel does not expose the expected normal entry URI"
                )
        found, markers = inspect_bytes(data, secrets)
        secret_matches += found
        marker_matches += markers

    if platform == "android":
        with zipfile.ZipFile(binary) as archive:
            for item in archive.infolist():
                if not item.is_dir():
                    inspect(item.filename, archive.read(item))
    else:
        for file in sorted(binary.rglob("*")):
            if file.is_symlink():
                raise ValueError("Unexpected symlink in simulator app audit")
            if file.is_file():
                inspect(str(file.relative_to(binary)), file.read_bytes())
    if (
        env_assets != 1
        or kernel_assets != 1
        or not public_anon
        or secret_matches
        or marker_matches
    ):
        raise ValueError(
            "Artifact audit failed: private/test material or missing normal app assets"
        )
    return {
        "files_scanned": files,
        "bytes_scanned": total_bytes,
        "encodings": ["UTF-8", "UTF-16LE", "UTF-16BE"],
        "secret_matches": 0,
        "qa_entry_marker_matches": 0,
        "public_env_assets": env_assets,
        "normal_kernel_assets": kernel_assets,
        "known_secret_value_count": len(secrets),
        "public_anon_allowed": True,
    }


class Restore(cold.Harness):
    def __init__(self, args):
        self.args = args
        self.root = args.worktree.resolve()
        self.cwd = self.root / "nofluxo_estudos"
        self.output = args.output.resolve()
        if not str(self.output).startswith("/private/tmp/") or self.output.exists():
            raise ValueError("Fresh private temporary output directory required")
        self.output.mkdir(mode=0o700, parents=True)
        self.children = []
        self.forward_ports = []
        self.log = self.output / "commands.jsonl"
        self.log.touch(mode=0o600)
        self.secrets = collect_secrets([path.resolve() for path in args.secret_file])
        self.command_index = 0

    def redact(self, text):
        if "DART_DEFINES=" in text or re.search(r"Authorization\s*[:=]", text, re.I):
            return "<sensitive configuration line redacted>\n"
        for secret in sorted(self.secrets, key=len, reverse=True):
            text = text.replace(secret, "<redacted>")
        return re.sub(
            r"https?://(?:127\.0\.0\.1|localhost):\d+/[^\s]+",
            "<local endpoint redacted>",
            text,
        )

    def command(self, stage, argv, timeout=30):
        self.command_index += 1
        self.note(stage, command=self.safe_args(argv), state="started")
        env = dict(os.environ)
        # Inherited defines/target must never reintroduce integration credentials.
        for key in (
            "DART_DEFINES",
            "FLUTTER_TARGET",
            "EXTRA_FRONT_END_OPTIONS",
            "EXTRA_GEN_SNAPSHOT_OPTIONS",
        ):
            env.pop(key, None)
        process = subprocess.Popen(
            [str(a) for a in argv],
            cwd=self.cwd,
            env=env,
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            text=True,
            errors="replace",
        )
        self.children.append(process)
        lines = queue.Queue(maxsize=256)

        def reader():
            for line in process.stdout:
                try:
                    lines.put(line[:16384], timeout=1)
                except queue.Full:
                    pass

        thread = threading.Thread(target=reader, daemon=True)
        thread.start()
        log_file = self.output / f"{self.command_index:03d}-command.log"
        fd = os.open(log_file, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        deadline = time.monotonic() + timeout
        heartbeat = time.monotonic()
        captured = []
        byte_count = 0
        with os.fdopen(fd, "w") as stream:
            while process.poll() is None or not lines.empty() or thread.is_alive():
                if time.monotonic() > deadline:
                    process.kill()
                    process.wait(timeout=10)
                    raise RuntimeError("Command timeout; no retry")
                try:
                    line = self.redact(lines.get(timeout=0.2))
                    byte_count += len(line)
                    if byte_count <= 16_000_000:
                        stream.write(line)
                        captured.append(line)
                except queue.Empty:
                    pass
                if time.monotonic() - heartbeat >= 20:
                    self.note(stage, state="running")
                    heartbeat = time.monotonic()
        code = process.wait(timeout=5)
        self.note(stage, state="finished", returncode=code, private_log=log_file.name)
        if code:
            raise RuntimeError("Command failed; inspect redacted private log; no retry")
        return "".join(captured)

    def check_generated(self, platform):
        if platform != "ios":
            return
        file = self.cwd / "ios/Flutter/Generated.xcconfig"
        fields = dict(
            line.split("=", 1) for line in file.read_text().splitlines() if "=" in line
        )
        if fields.get("FLUTTER_TARGET") not in {
            "lib/main.dart",
            str(self.cwd / "lib/main.dart"),
        }:
            raise ValueError("Generated iOS target is not normal main.dart")
        for encoded in fields.get("DART_DEFINES", "").split(","):
            if encoded:
                decoded = base64.b64decode(encoded, validate=True).decode()
                if decoded.partition("=")[0] not in BUILTIN_DEFINES:
                    raise ValueError(
                        "Non-framework define retained in normal iOS build"
                    )

    def run(self):
        # Move build intermediates into the private output; preserve rather than
        # deleting earlier journey artifacts. This forces fresh Dart compilation.
        for relative, name in (
            ("build", "previous-build"),
            (".dart_tool/flutter_build", "previous-flutter-build"),
        ):
            previous = self.cwd / relative
            if previous.exists():
                if previous.is_symlink():
                    raise ValueError("Build directory must not be a symlink")
                previous.rename(self.output / name)
        cold.write_private(
            self.output / "SOURCE-PINS.json",
            {
                "entry": "lib/main.dart",
                "entry_sha256": hashlib.sha256(
                    (self.cwd / "lib/main.dart").read_bytes()
                ).hexdigest(),
                "defines_supplied": False,
                "secret_source_count": len(self.args.secret_file),
                "known_secret_value_count": len(self.secrets),
            },
        )
        results = []
        platforms = (
            ["android", "ios"] if self.args.platform == "both" else [self.args.platform]
        )
        for platform in platforms:
            if platform == "ios" and not self.args.ios:
                raise ValueError("Explicit iOS simulator UUID required")
            baseline = self.container(platform, platform + "/baseline-container")
            self.terminate(platform)
            command = [
                self.args.flutter,
                "build",
                "apk" if platform == "android" else "ios",
                "--debug",
                "--no-pub",
                "--target=lib/main.dart",
            ]
            if platform == "ios":
                command.append("--simulator")
            self.command(platform + "/fresh-normal-build", command, timeout=1200)
            self.check_generated(platform)
            binary = self.cwd / (
                "build/app/outputs/flutter-apk/app-debug.apk"
                if platform == "android"
                else "build/ios/iphonesimulator/Runner.app"
            )
            self.note(platform + "/artifact-scan", state="started")
            audit = audit_artifact(binary, platform, self.secrets)
            artifact_sha = (
                hashlib.sha256(binary.read_bytes()).hexdigest()
                if platform == "android"
                else hashlib.sha256(
                    "\n".join(
                        str(f.relative_to(binary))
                        + ":"
                        + hashlib.sha256(f.read_bytes()).hexdigest()
                        for f in sorted(binary.rglob("*"))
                        if f.is_file()
                    ).encode()
                ).hexdigest()
            )
            self.note(
                platform + "/artifact-audit",
                outcome="pass",
                files_scanned=audit["files_scanned"],
                secret_matches=0,
                qa_entry_marker_matches=0,
            )
            if platform == "android":
                install = self.adb("install", "-r", "-t", str(binary))
            else:
                install = self.sim("install", self.args.ios, str(binary))
            after = self.install_preserving(
                platform, install, platform + "/normal", baseline
            )
            launch = (
                self.adb(
                    "shell", "am", "start", "-n", cold.ANDROID_APP + "/.MainActivity"
                )
                if platform == "android"
                else self.sim("launch", self.args.ios, cold.IOS_APP)
            )
            self.command(platform + "/launch-normal-without-driver", launch)
            deadline = time.monotonic() + 20
            pids = []
            while time.monotonic() < deadline:
                pids = self.pids(platform)
                if len(pids) == 1:
                    break
                time.sleep(0.5)
            if len(pids) != 1:
                raise RuntimeError("Normal app did not expose exactly one native PID")
            if not cold.same_container(
                platform,
                baseline,
                self.container(platform, platform + "/launched-container"),
            ):
                raise RuntimeError("Data container changed after normal launch")
            results.append(
                {
                    "platform": platform,
                    "entry": "lib/main.dart",
                    "defines_supplied": False,
                    "artifact_sha256": artifact_sha,
                    "audit": audit,
                    "container_before": baseline,
                    "container_after": after,
                    "pid": pids[0],
                    "driver_attached": False,
                    "outcome": "pass",
                }
            )
            self.note(platform + "/normal-restored", outcome="pass")
        cold.write_private(
            self.output / "RESULT.json",
            {
                "schema": 1,
                "outcome": "pass",
                "results": results,
                "limits": "Build/install/launch and artifact scans do not establish rendered UI or authenticated runtime acceptance. Secret scan covers supplied known values in three encodings, not unknown secrets.",
            },
        )


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--platform", choices=["android", "ios", "both"], default="both"
    )
    parser.add_argument("--worktree", required=True, type=Path)
    parser.add_argument("--output", required=True, type=Path)
    parser.add_argument("--secret-file", required=True, action="append", type=Path)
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
    harness = None
    try:
        harness = Restore(args)
        harness.run()
    except Exception as error:
        if harness:
            harness.note(
                "failed",
                error_type=type(error).__name__,
                message="Failed closed. No retry or uninstall. Inspect private redacted command stages.",
            )
        raise SystemExit(
            "Normal restoration failed closed; no retry or uninstall."
        ) from None
    finally:
        if harness:
            harness.cleanup()


if __name__ == "__main__":
    main()
