#!/usr/bin/env python3
"""Project Agave store builds. No review submission or production rollout."""
from __future__ import annotations

import argparse
import base64
import contextlib
from datetime import datetime, timezone
import fcntl
import hashlib
import json
import os
from pathlib import Path
import plistlib
import re
import shutil
import stat
import struct
import subprocess
import sys
import tempfile
import xml.etree.ElementTree as ET
import zipfile

APP = Path(__file__).resolve().parent.parent
PACKAGE = "com.crianex.nofluxo_estudos"
BUNDLE = "com.crianex.nofluxoEstudos"
TEAM = "76MU4893XR"
ORIGINS = {
    "SUPABASE_URL": "https://lijmhbstgdinsukovyfl.supabase.co",
    "API_BASE_URL": "https://no-fluxo-api-estudos.crianex.com",
}
PUBLIC_KEYS = (*ORIGINS, "SUPABASE_ANON_KEY")
STORE_KEYS = (
    "GOOGLE_PLAY_SERVICE_ACCOUNT_JSON",
    "ASC_KEY_ID",
    "ASC_ISSUER_ID",
    "ASC_KEY_PATH",
    "TRANSPORTER_BIN",
    "BUNDLETOOL_JAR",
    "JAVA_HOME",
)


def require(ok, message):
    if not ok:
        raise ValueError(message)


def read_env(path):
    """Literal dotenv values only: never source a credential file as shell code."""
    result = {}
    if not path.exists():
        return result
    for number, line in enumerate(path.read_text().splitlines(), 1):
        line = line.strip()
        if not line or line.startswith("#"):
            continue
        if line.startswith("export "):
            line = line[7:]
        match = re.fullmatch(r"([A-Za-z_][A-Za-z0-9_]*)=(.*)", line)
        require(match, f"Invalid dotenv syntax on line {number} of {path.name}")
        key, value = match.groups()
        value = value.strip()
        if value[:1] in ("'", '"'):
            require(len(value) >= 2 and value[-1] == value[0], "Unclosed dotenv quote")
            value = value[1:-1]
        require("\n" not in value and "\r" not in value, "Multiline values unsupported")
        result[key] = value
    return result


def configuration(app=APP, environ=None):
    environ = os.environ if environ is None else environ
    values = read_env(app / ".env.production")
    for key in PUBLIC_KEYS:
        if key in environ:
            values[key] = environ[key]
    require(
        set(values) <= set(PUBLIC_KEYS),
        ".env.production may contain only the three PUBLIC app configuration keys",
    )
    for key, expected in ORIGINS.items():
        require(
            values.get(key, "").rstrip("/") == expected,
            f"{key} must identify the approved Project Agave production origin",
        )
        values[key] = expected
    key = values.get("SUPABASE_ANON_KEY", "")
    valid = key.startswith("sb_publishable_")
    if key.count(".") == 2:
        try:
            payload = key.split(".")[1]
            valid = (
                json.loads(
                    base64.urlsafe_b64decode(payload + "=" * (-len(payload) % 4))
                )["role"]
                == "anon"
            )
        except (ValueError, KeyError, TypeError):
            valid = False
    require(valid, "Only a public Supabase anon/publishable key may be bundled")
    return {key: values[key] for key in PUBLIC_KEYS}


def store_configuration(app=APP, environ=None):
    environ = os.environ if environ is None else environ
    values = read_env(app / ".env.store")
    require(set(values) <= set(STORE_KEYS), "Unknown variable in .env.store")
    return {key: environ.get(key, values.get(key, "")) for key in STORE_KEYS}


def version(app=APP, build_number=None):
    match = re.search(
        r"^version:\s*(\d+\.\d+\.\d+)\+(\d+)\s*$",
        (app / "pubspec.yaml").read_text(),
        re.M,
    )
    require(match, "pubspec.yaml needs version: X.Y.Z+N")
    name, number = match.groups()
    number = int(number if build_number is None else build_number)
    require(
        0 < number <= 2100000000,
        "Build number must be a positive Play-compatible integer",
    )
    return name, number


def run(args, *, capture=False, env=None, cwd=None):
    result = subprocess.run(
        [str(a) for a in args],
        cwd=cwd or APP,
        env=env,
        text=True,
        capture_output=capture,
        check=False,
    )
    require(
        result.returncode == 0,
        f"{Path(str(args[0])).name} failed (exit {result.returncode}); inspect build output",
    )
    return result.stdout if capture else ""


def sha(path):
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


@contextlib.contextmanager
def bundled_environment(app, values):
    """Keep store credentials out of .env and restore the developer file on failure."""
    destination, backup = app / ".env", app / ".release-backup.env"
    require(
        not destination.is_symlink() and not backup.exists(),
        "Unsafe .env or interrupted build: recover .release-backup.env before retrying",
    )
    existed = destination.exists()
    original_mode = stat.S_IMODE(destination.stat().st_mode) if existed else 0o600
    if existed:
        backup.write_bytes(destination.read_bytes())
        backup.chmod(0o600)
    try:
        with tempfile.NamedTemporaryFile(
            dir=app, prefix=".env.release-", delete=False
        ) as f:
            temporary = Path(f.name)
            f.write(
                (
                    "\n".join(f"{key}={values[key]}" for key in PUBLIC_KEYS) + "\n"
                ).encode()
            )
        os.replace(temporary, destination)
        destination.chmod(0o600)
        yield
    finally:
        if existed:
            os.replace(backup, destination)
            destination.chmod(original_mode)
        else:
            destination.unlink(missing_ok=True)


def android_signing(app=APP):
    path = app / "android/key.properties"
    require(
        path.is_file() and not path.is_symlink(),
        "android/key.properties is required; debug signing is forbidden",
    )
    values = read_env(path)
    require(
        set(values) >= {"storeFile", "storePassword", "keyAlias", "keyPassword"},
        "Incomplete upload signing properties",
    )
    require(
        all(
            values[k] for k in ("storeFile", "storePassword", "keyAlias", "keyPassword")
        ),
        "Empty signing property",
    )
    require(
        values["keyAlias"].lower() != "androiddebugkey", "Debug upload key forbidden"
    )
    store = Path(values["storeFile"]).expanduser()
    if not store.is_absolute():
        store = app / "android/app" / store
    require(store.is_file(), "Upload keystore not found")
    return values, store


def tool(store):
    path = Path(os.path.expandvars(store.get("BUNDLETOOL_JAR", ""))).expanduser()
    require(
        path.is_file(),
        "Set BUNDLETOOL_JAR to the official bundletool-all JAR (see README.md, builds e upload para as lojas)",
    )
    return ["java", "-jar", path]


def manifest_identity(xml):
    root = ET.fromstring(xml)
    ns = "{http://schemas.android.com/apk/res/android}"
    sdk = root.find("uses-sdk")
    require(
        root.get("package") == PACKAGE,
        "AAB package does not match the existing Play app",
    )
    require(
        sdk is not None and int(sdk.get(ns + "targetSdkVersion", "0")) >= 36,
        "AAB targetSdk must be at least 36",
    )
    name = root.get(ns + "versionName", "")
    require(bool(name.strip()), "AAB marketing version is missing")
    application = root.find("application")
    require(
        application is not None
        and application.get(ns + "debuggable", "false") == "false",
        "Debuggable release forbidden",
    )
    return {
        "package": PACKAGE,
        "version_code": int(root.get(ns + "versionCode")),
        "version_name": name,
        "target_sdk": int(sdk.get(ns + "targetSdkVersion")),
    }


def elf_16kb(data):
    require(
        data[:4] == b"\x7fELF" and data[4] in (1, 2) and data[5] in (1, 2),
        "Invalid native ELF",
    )
    endian = "<" if data[5] == 1 else ">"
    is64 = data[4] == 2
    phoff = struct.unpack_from(
        endian + ("Q" if is64 else "I"), data, 32 if is64 else 28
    )[0]
    size, count = struct.unpack_from(endian + "HH", data, 54 if is64 else 42)
    loads = 0
    for index in range(count):
        offset = phoff + index * size
        kind = struct.unpack_from(endian + "I", data, offset)[0]
        if kind == 1:
            align = struct.unpack_from(
                endian + ("Q" if is64 else "I"), data, offset + (48 if is64 else 28)
            )[0]
            require(
                align >= 16384, "Native ELF has a PT_LOAD segment below 16 KB alignment"
            )
            loads += 1
    require(loads, "ELF has no loadable segments")


def validate_aab(path, store, app=APP):
    require(path.is_file(), "AAB not found")
    cmd = tool(store)
    run(cmd + ["validate", f"--bundle={path}"], capture=True)
    identity = manifest_identity(
        run(
            cmd + ["dump", "manifest", f"--bundle={path}", "--module=base"],
            capture=True,
        )
    )
    run(["jarsigner", "-verify", path], capture=True)
    cert = run(["keytool", "-printcert", "-jarfile", path], capture=True)
    props, keystore = android_signing(app)
    key_env = {**os.environ, "NOFLUXO_STOREPASS": props["storePassword"]}
    expected = run(
        [
            "keytool",
            "-list",
            "-v",
            "-keystore",
            keystore,
            "-alias",
            props["keyAlias"],
            "-storepass:env",
            "NOFLUXO_STOREPASS",
        ],
        capture=True,
        env=key_env,
    )

    def fingerprint(value):
        return re.search(r"SHA256:\s*([A-Fa-f0-9:]+)", value)

    actual, wanted = fingerprint(cert), fingerprint(expected)
    require(
        actual and wanted and actual[1].lower() == wanted[1].lower(),
        "AAB is not signed with the configured upload certificate",
    )
    require("Android Debug" not in cert, "Debug-signed AAB forbidden")
    with zipfile.ZipFile(path) as archive:
        require(
            archive.read("base/assets/flutter_assets/.env").decode().strip()
            == "\n".join(f"{k}={v}" for k, v in configuration(app).items()),
            "Bundled environment differs from approved production configuration",
        )
        libraries = [
            n
            for n in archive.namelist()
            if n.startswith(("base/lib/arm64-v8a/", "base/lib/x86_64/"))
            and n.endswith(".so")
        ]
        require(libraries, "64-bit native libraries missing")
        for name in libraries:
            elf_16kb(archive.read(name))
    return {
        **identity,
        "native_64bit_elf_16kb_libraries_checked": len(libraries),
        "upload_certificate_sha256": actual[1],
        "artifact_sha256": sha(path),
    }


def app_store_profile(profile):
    require(profile.get("TeamIdentifier") == [TEAM], "IPA provisioning team mismatch")
    entitlements = profile.get("Entitlements", {})
    require(
        entitlements.get("application-identifier") == TEAM + "." + BUNDLE,
        "IPA profile belongs to another application",
    )
    require(
        entitlements.get("get-task-allow") is False,
        "Development provisioning profile forbidden in App Store IPA",
    )
    require(
        not profile.get("ProvisionedDevices")
        and not profile.get("ProvisionsAllDevices"),
        "Ad hoc/enterprise provisioning profile forbidden",
    )
    expires = profile.get("ExpirationDate")
    require(
        isinstance(expires, datetime)
        and expires.replace(tzinfo=timezone.utc) > datetime.now(timezone.utc),
        "App Store provisioning profile is expired or invalid",
    )
    return {"team_id": TEAM, "profile_uuid": profile.get("UUID")}


def ipa_identity(path):
    with zipfile.ZipFile(path) as archive:
        names = [
            n
            for n in archive.namelist()
            if re.fullmatch(r"Payload/[^/]+\.app/Info.plist", n)
        ]
        require(len(names) == 1, "IPA needs exactly one application")
        info = plistlib.loads(archive.read(names[0]))
        require(
            info.get("CFBundleIdentifier") == BUNDLE, "IPA bundle identifier mismatch"
        )
        require(info.get("DTPlatformName") == "iphoneos", "Simulator IPA forbidden")
        profile_path = names[0].removesuffix("Info.plist") + "embedded.mobileprovision"
        with tempfile.NamedTemporaryFile(suffix=".mobileprovision") as temporary:
            temporary.write(archive.read(profile_path))
            temporary.flush()
            profile = app_store_profile(
                plistlib.loads(
                    run(
                        ["security", "cms", "-D", "-i", temporary.name], capture=True
                    ).encode()
                )
            )
        env_path = (
            names[0].removesuffix("Info.plist")
            + "Frameworks/App.framework/flutter_assets/.env"
        )
        require(
            archive.read(env_path).decode().strip()
            == "\n".join(f"{k}={v}" for k, v in configuration().items()),
            "IPA production environment mismatch",
        )
    return {
        **profile,
        "bundle_id": BUNDLE,
        "minimum_os_version": info.get("MinimumOSVersion"),
        "version_code": int(info["CFBundleVersion"]),
        "version_name": info["CFBundleShortVersionString"],
        "artifact_sha256": sha(path),
    }


def require_apple_sign_in(entitlements):
    require(
        entitlements.get("com.apple.developer.applesignin") == ["Default"],
        "New Project Agave iOS builds require the Sign in with Apple entitlement",
    )


def validate_archive(archive):
    app = archive / "Products/Applications/Runner.app"
    info = plistlib.loads((app / "Info.plist").read_bytes())
    minimum = str(info.get("MinimumOSVersion", "0"))
    require(
        int(minimum.split(".")[0]) >= 15,
        "New iOS archives must target iOS 15 or later (ITMS-90068)",
    )
    run(["codesign", "--verify", "--deep", "--strict", app], capture=True)
    signed = plistlib.loads(
        run(
            ["codesign", "-d", "--entitlements", "-", "--xml", app], capture=True
        ).encode()
    )
    require_apple_sign_in(signed)
    profile = plistlib.loads(
        run(
            ["security", "cms", "-D", "-i", app / "embedded.mobileprovision"],
            capture=True,
        ).encode()
    )
    require_apple_sign_in(profile.get("Entitlements", {}))
    for framework in (app / "Frameworks").rglob("*.framework"):
        binary = framework / framework.stem
        if binary.is_file():
            require(
                "IOSSIMULATOR"
                not in run(
                    ["xcrun", "vtool", "-show-build", binary], capture=True
                ).upper(),
                "Simulator framework in device archive",
            )


def save_receipt(path, data):
    path.write_text(json.dumps(data, indent=2) + "\n")


def upload_ipa(path, store, dry_run=False):
    identity = ipa_identity(path)
    require(
        store["ASC_KEY_ID"] and store["ASC_ISSUER_ID"],
        "ASC_KEY_ID and ASC_ISSUER_ID required",
    )
    key_id = store["ASC_KEY_ID"]
    require(re.fullmatch(r"[A-Za-z0-9]+", key_id), "Invalid ASC key identifier")
    key = (
        Path(store["ASC_KEY_PATH"]).expanduser()
        if store["ASC_KEY_PATH"]
        else Path.home() / f".appstoreconnect/private_keys/AuthKey_{key_id}.p8"
    )
    require(key.is_file(), "App Store Connect private key not found")
    transporter = Path(
        store["TRANSPORTER_BIN"]
        or "/Applications/Transporter.app/Contents/itms/bin/iTMSTransporter"
    )
    require(transporter.is_file(), "Install Apple's Transporter or set TRANSPORTER_BIN")
    if dry_run:
        print(
            json.dumps(
                {
                    **identity,
                    "action": "upload_to_App_Store_Connect_only",
                    "network_calls": 0,
                }
            )
        )
        return
    # A temporary lookup directory avoids persisting another copy of a private key.
    with tempfile.TemporaryDirectory(prefix="nofluxo-transporter-") as work:
        keys = Path(work) / "private_keys"
        keys.mkdir(mode=0o700)
        target = keys / f"AuthKey_{key_id}.p8"
        target.write_bytes(key.read_bytes())
        target.chmod(0o600)
        run(
            [
                transporter,
                "-m",
                "upload",
                "-assetFile",
                path,
                "-apiKey",
                key_id,
                "-apiIssuer",
                store["ASC_ISSUER_ID"],
                "-v",
                "informational",
            ],
            cwd=work,
        )
    print("Uploaded for processing. Not submitted to App Review or released.")


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("platform", choices=["android", "ios"])
    parser.add_argument(
        "--build-number", type=int, help="Override +N; does not edit pubspec.yaml"
    )
    parser.add_argument(
        "--build-name", help="Override X.Y.Z without editing pubspec.yaml"
    )
    parser.add_argument(
        "--check", action="store_true", help="Preflight only; no build/upload"
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Validate plan/artifact locally; no build or upload",
    )
    parser.add_argument("--clean", action="store_true")
    parser.add_argument(
        "--upload",
        action="store_true",
        help="Upload artifact only; Play draft internal release",
    )
    parser.add_argument("--upload-only", type=Path)
    parser.add_argument(
        "--bundle-library-only",
        action="store_true",
        help="Android upload only: keep all release tracks unchanged",
    )
    args = parser.parse_args(argv)
    values, store = configuration(), store_configuration()
    require(
        not args.bundle_library_only
        or (args.platform == "android" and (args.upload_only or args.upload)),
        "--bundle-library-only requires an Android upload",
    )
    name, number = version(build_number=args.build_number)
    name = args.build_name or name
    require(re.fullmatch(r"\d+\.\d+\.\d+", name), "Build name must be X.Y.Z")
    if args.platform == "android":
        android_signing()
        tool(store)
    if args.upload_only:
        require(not args.check, "--check and --upload-only cannot be combined")
        if args.platform == "ios":
            upload_ipa(args.upload_only.resolve(), store, args.dry_run)
        else:
            from play_upload import upload

            upload(
                args.upload_only.resolve(),
                store,
                dry_run=args.dry_run,
                library_only=args.bundle_library_only,
            )
        return 0
    command = [
        "flutter",
        "build",
        "appbundle" if args.platform == "android" else "ipa",
        "--release",
        "--no-tree-shake-icons",
        f"--build-name={name}",
        f"--build-number={number}",
    ]
    if args.platform == "ios":
        command.append("--export-method=app-store")
    print(
        json.dumps(
            {
                "platform": args.platform,
                "version": f"{name}+{number}",
                "origins": ORIGINS,
                "command": command,
                "upload": args.upload,
                "play_release_status": (
                    ("bundle_library_only" if args.bundle_library_only else "draft")
                    if args.platform == "android"
                    else None
                ),
            }
        )
    )
    if args.check or args.dry_run:
        if args.platform == "ios" and not args.dry_run:
            identities = run(
                ["security", "find-identity", "-v", "-p", "codesigning"], capture=True
            )
            require(
                re.search(r'"Apple Distribution:', identities),
                "No local Apple Distribution identity; resolve signing in Xcode first",
            )
        return 0
    require(shutil.which("flutter"), "Flutter is not on PATH")
    with (APP / ".release.lock").open("a") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError as exc:
            raise ValueError("Another store build is using this checkout") from exc
        with bundled_environment(APP, values):
            if args.clean or args.platform == "ios":
                run(["flutter", "clean"])
            run(["flutter", "pub", "get"])
            run(command)
            folder = APP / f".releases/{name}+{number}/{args.platform}"
            folder.mkdir(parents=True, exist_ok=True)
            if args.platform == "android":
                artifact = APP / "build/app/outputs/bundle/release/app-release.aab"
                identity = validate_aab(artifact, store)
            else:
                archive = APP / "build/ios/archive/Runner.xcarchive"
                require(archive.is_dir(), "Device archive not found")
                validate_archive(archive)
                candidates = list((APP / "build/ios/ipa").glob("*.ipa"))
                require(len(candidates) == 1, "Expected exactly one exported IPA")
                artifact = candidates[0]
                identity = ipa_identity(artifact)
            require(
                identity["version_code"] == number,
                "Built versionCode does not match requested build number",
            )
            if args.platform == "ios":
                require(
                    identity["version_name"] == name,
                    "IPA marketing version differs from requested version",
                )
            destination = folder / artifact.name
            shutil.copy2(artifact, destination)
            head = run(["git", "rev-parse", "HEAD"], capture=True).strip()
            receipt = {
                "platform": args.platform,
                "version_name": name,
                "build_number": number,
                "git_head": head,
                "git_diff_sha256": hashlib.sha256(
                    run(
                        ["git", "diff", "HEAD", "--", "nofluxo_estudos"],
                        capture=True,
                        cwd=APP.parent,
                    ).encode()
                ).hexdigest(),
                **identity,
            }
            save_receipt(destination.with_suffix(destination.suffix + ".json"), receipt)
            print(f"Validated artifact: {destination}")
    if args.upload:
        if args.platform == "ios":
            upload_ipa(destination, store)
        else:
            from play_upload import upload

            upload(destination, store, library_only=args.bundle_library_only)
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (ValueError, OSError, zipfile.BadZipFile, ET.ParseError) as exc:
        print(f"Release failed: {exc}", file=sys.stderr)
        sys.exit(1)
