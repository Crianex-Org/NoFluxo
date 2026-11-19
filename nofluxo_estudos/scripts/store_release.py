#!/usr/bin/env python3
"""Project Agave store production workflow. Read/plan by default; mutations need --execute."""
from __future__ import annotations
import argparse
import fcntl
from contextlib import contextmanager
import json
import os
from pathlib import Path
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import release
import play_upload

APP_ID = "6823291030"
APPLE = "https://api.appstoreconnect.apple.com/v1/"
GOOGLE = f"https://androidpublisher.googleapis.com/androidpublisher/v3/applications/{release.PACKAGE}"
REVIEW_STATES = {
    "WAITING_FOR_REVIEW",
    "IN_REVIEW",
    "PENDING_DEVELOPER_RELEASE",
    "READY_FOR_SALE",
    "PROCESSING_FOR_APP_STORE",
}


class StoreError(RuntimeError):
    def __init__(self, status, operation):
        super().__init__(
            f"{operation}: HTTP {status}. Credentials and response bodies are not logged."
        )
        self.status = status
        self.operation = operation


def request(method, url, token, body=None, content_type="application/json"):
    if isinstance(body, dict):
        body = json.dumps(body).encode()
    headers = {"Authorization": "Bearer " + token}
    if body is not None:
        headers["Content-Type"] = content_type
    req = urllib.request.Request(url, data=body, headers=headers, method=method)
    try:
        with urllib.request.urlopen(
            req,
            timeout=(
                600
                if isinstance(body, bytes) and content_type != "application/json"
                else 45
            ),
        ) as r:
            raw = r.read()
            return json.loads(raw) if raw else {}
    except urllib.error.HTTPError as e:
        raise StoreError(
            e.code, method + " " + urllib.parse.urlsplit(url).path
        ) from None
    except (urllib.error.URLError, TimeoutError, OSError):
        raise StoreError(
            0, method + " " + urllib.parse.urlsplit(url).path + " (outcome uncertain)"
        ) from None


def receipt(path, **values):
    path.parent.mkdir(parents=True, exist_ok=True)
    previous = json.loads(path.read_text()) if path.exists() else {}
    data = {**previous, **values}
    temporary = path.with_suffix(".tmp")
    temporary.write_text(json.dumps(data, indent=2) + "\n")
    os.replace(temporary, path)
    return data


def stamp_version(app, name, number):
    """Change only the two version literals; preserve unrelated working-tree edits."""
    pubspec = app / "pubspec.yaml"
    source = app / "lib/data/app_version.dart"
    before = {pubspec: pubspec.read_text(), source: source.read_text()}
    old_name, _ = release.version(app)
    match = re.search(r"const appVersion = '([^']+)';", before[source])
    release.require(
        match is not None and match[1] == old_name,
        "Source telemetry and pubspec versions disagree; resolve before releasing",
    )
    updated = {
        pubspec: re.sub(
            r"^version:[ \t]*\d+\.\d+\.\d+\+\d+[ \t]*$",
            f"version: {name}+{number}",
            before[pubspec],
            count=1,
            flags=re.M,
        ),
        source: before[source][: match.start(1)]
        + name
        + before[source][match.end(1) :],
    }
    try:
        for path, text in updated.items():
            path.write_text(text)
    except OSError:
        for path, text in before.items():
            path.write_text(text)
        raise


class Apple:
    def __init__(self, store):
        self.store = store

    def call(self, method, path, body=None):
        import jwt

        s = self.store
        token = jwt.encode(
            {
                "iss": s["ASC_ISSUER_ID"],
                "iat": int(time.time()),
                "exp": int(time.time()) + 600,
                "aud": "appstoreconnect-v1",
            },
            Path(s["ASC_KEY_PATH"]).expanduser().read_text(),
            algorithm="ES256",
            headers={"kid": s["ASC_KEY_ID"]},
        )
        return request(method, APPLE + path, token, body)

    def versions(self):
        app = self.call("GET", f"apps/{APP_ID}?fields%5Bapps%5D=bundleId")["data"]
        release.require(
            app["attributes"]["bundleId"] == release.BUNDLE,
            "Apple app identity mismatch",
        )
        return self.call("GET", f"apps/{APP_ID}/appStoreVersions?limit=200")["data"]

    def build(self, number, name):
        q = urllib.parse.urlencode(
            {
                "filter[app]": APP_ID,
                "filter[version]": str(number),
                "include": "preReleaseVersion",
                "limit": 200,
            }
        )
        response = self.call("GET", "builds?" + q)
        names = {
            x["id"]: x["attributes"]["version"]
            for x in response.get("included", [])
            if x["type"] == "preReleaseVersions"
        }
        matches = [
            x
            for x in response["data"]
            if names.get(x["relationships"]["preReleaseVersion"]["data"]["id"]) == name
        ]
        release.require(len(matches) <= 1, "Ambiguous Apple build identity")
        return matches[0] if matches else None


class Play:
    def __init__(self, store):
        self.token = play_upload.token(
            Path(store["GOOGLE_PLAY_SERVICE_ACCOUNT_JSON"]).expanduser()
        )

    def call(self, method, path, body=None):
        return request(method, GOOGLE + path, self.token, body)

    @contextmanager
    def edit(self):
        eid = self.call("POST", "/edits", {})["id"]
        uncertain_commit = False
        try:
            yield eid
        except StoreError as error:
            uncertain_commit = ":commit" in error.operation and (
                error.status == 0 or error.status >= 500
            )
            raise
        finally:
            if not uncertain_commit:
                try:
                    self.call("DELETE", "/edits/" + eid)
                except StoreError:
                    pass  # A committed/expired edit is already gone; never mask the result.

    def track(self, eid):
        return self.call("GET", f"/edits/{eid}/tracks/production")

    def upload(self, eid, artifact):
        url = f"https://androidpublisher.googleapis.com/upload/androidpublisher/v3/applications/{release.PACKAGE}/edits/{eid}/bundles?uploadType=media"
        return request(
            "POST", url, self.token, artifact.read_bytes(), "application/octet-stream"
        )


def production_track(number, name, notes, current):
    releases = current.get("releases", [])
    release.require(
        not any(x.get("status") in {"draft", "inProgress", "halted"} for x in releases),
        "An unfinished production release needs resolution before replacing it",
    )
    previous = [int(n) for x in releases for n in x.get("versionCodes", [])]
    release.require(
        not previous or number > max(previous),
        "Target build must be newer than the configured production build; do not resubmit an existing release",
    )
    return {
        "track": "production",
        "releases": [
            {
                "name": f"{number} ({name})",
                "versionCodes": [str(number)],
                "status": "completed",
                "releaseNotes": [{"language": "pt-BR", "text": notes}],
            }
        ],
    }


def commit_path(eid):
    # Google otherwise defaults to canceling an existing review. Never do that.
    return f"/edits/{eid}:commit?changesNotSentForReview=false&changesInReviewBehavior=ERROR_IF_IN_REVIEW"


def android_flow(api, artifact, identity, notes, path):
    previous = json.loads(path.read_text()) if path.exists() else {}
    release.require(
        previous.get("phase") not in {"commit_started", "commit_outcome_unknown"},
        "An earlier commit has uncertain outcome. Run status and inspect the saved receipt before retrying",
    )
    if previous.get("phase") == "submitted_for_review":
        return {
            "phase": "already_submitted_by_this_script",
            "version_code": identity["version_code"],
        }
    with api.edit() as eid:
        current = api.track(eid)
        payload = production_track(
            identity["version_code"], identity["version_name"], notes, current
        )
        bundles = api.call("GET", f"/edits/{eid}/bundles").get("bundles", [])
        existing = next(
            (b for b in bundles if int(b["versionCode"]) == identity["version_code"]),
            None,
        )
        if existing:
            release.require(
                existing.get("sha256", "").lower() == identity["artifact_sha256"],
                "Existing Play bundle digest differs; refusing reuse",
            )
        else:
            uploaded = api.upload(eid, artifact)
            release.require(
                int(uploaded["versionCode"]) == identity["version_code"],
                "Play returned a different build",
            )
            release.require(
                uploaded.get("sha256", "").lower() == identity["artifact_sha256"],
                "Play bundle digest differs",
            )
        api.call("PUT", f"/edits/{eid}/tracks/production", payload)
        api.call("POST", f"/edits/{eid}:validate")
        receipt(
            path,
            **identity,
            edit_id=eid,
            phase="commit_started",
        )
        try:
            api.call("POST", commit_path(eid))
        except StoreError as e:
            receipt(
                path,
                phase=(
                    "commit_outcome_unknown"
                    if e.status == 0 or e.status >= 500
                    else "commit_rejected"
                ),
                http_status=e.status,
            )
            raise
        return receipt(
            path,
            phase="submitted_for_review",
            managed_publishing="unchanged",
            availability="not verified; store approval is separate",
        )


def apple_release(api, version, path):
    state = version["attributes"]["appStoreState"]
    if state in {"READY_FOR_SALE", "PROCESSING_FOR_APP_STORE"}:
        return {"phase": "already_released_or_processing", "state": state}
    release.require(
        state == "PENDING_DEVELOPER_RELEASE",
        "Apple release requires PENDING_DEVELOPER_RELEASE; an unapproved version cannot be released",
    )
    previous = json.loads(path.read_text()) if path.exists() else {}
    release.require(
        previous.get("phase") != "release_started",
        "Prior release outcome uncertain. Check Apple status before retrying",
    )
    receipt(path, phase="release_started", version_id=version["id"])
    api.call(
        "POST",
        "appStoreVersionReleaseRequests",
        {
            "data": {
                "type": "appStoreVersionReleaseRequests",
                "relationships": {
                    "appStoreVersion": {
                        "data": {"type": "appStoreVersions", "id": version["id"]}
                    }
                },
            }
        },
    )
    result = api.call("GET", "appStoreVersions/" + version["id"])["data"]
    return receipt(
        path, phase="release_requested", state=result["attributes"]["appStoreState"]
    )


def apple_submit(api, version, path):
    vid = version["id"]
    state = version["attributes"]["appStoreState"]
    if state in REVIEW_STATES:
        return receipt(
            path,
            platform="ios",
            phase="already_submitted_or_approved",
            version_id=vid,
            state=state,
        )
    release.require(
        state
        in {
            "PREPARE_FOR_SUBMISSION",
            "DEVELOPER_REJECTED",
            "REJECTED",
            "METADATA_REJECTED",
        },
        "Apple version is not editable for review",
    )
    reviews = api.call(
        "GET",
        f"reviewSubmissions?filter%5Bapp%5D={APP_ID}&filter%5Bplatform%5D=IOS&limit=200",
    )["data"]
    release.require(
        not any(
            r["attributes"]["state"]
            in {"WAITING_FOR_REVIEW", "IN_REVIEW", "UNRESOLVED_ISSUES"}
            for r in reviews
        ),
        "Another Apple review is active; it will not be canceled or replaced",
    )
    draft = next(
        (r for r in reviews if r["attributes"]["state"] == "READY_FOR_REVIEW"), None
    )
    if draft:
        existing = api.call(
            "GET", "reviewSubmissions/" + draft["id"] + "/items?include=appStoreVersion"
        )["data"]
        release.require(
            all(
                i.get("relationships", {})
                .get("appStoreVersion", {})
                .get("data", {})
                .get("id")
                == vid
                for i in existing
            ),
            "An unrelated draft review contains other items",
        )
    else:
        draft = api.call(
            "POST",
            "reviewSubmissions",
            {
                "data": {
                    "type": "reviewSubmissions",
                    "attributes": {"platform": "IOS"},
                    "relationships": {"app": {"data": {"type": "apps", "id": APP_ID}}},
                }
            },
        )["data"]
        existing = []
    rid = draft["id"]
    if not existing:
        api.call(
            "POST",
            "reviewSubmissionItems",
            {
                "data": {
                    "type": "reviewSubmissionItems",
                    "relationships": {
                        "reviewSubmission": {
                            "data": {"type": "reviewSubmissions", "id": rid}
                        },
                        "appStoreVersion": {
                            "data": {"type": "appStoreVersions", "id": vid}
                        },
                    },
                }
            },
        )
    receipt(
        path,
        platform="ios",
        version_id=vid,
        review_submission_id=rid,
        phase="submit_started",
    )
    api.call(
        "PATCH",
        "reviewSubmissions/" + rid,
        {
            "data": {
                "type": "reviewSubmissions",
                "id": rid,
                "attributes": {"submitted": True},
            }
        },
    )
    actual = api.call("GET", "appStoreVersions/" + vid)["data"]
    return receipt(
        path,
        phase="submitted_for_review",
        state=actual["attributes"]["appStoreState"],
        release_type=actual["attributes"]["releaseType"],
    )


def ipa_artifact(folder):
    """Use the validated artifact regardless of its display-name-derived filename."""
    candidates = sorted(folder.glob("*.ipa"))
    release.require(
        len(candidates) == 1, "Expected exactly one exported IPA in release folder"
    )
    return candidates[0]


def ios_flow(api, args, store, notes, path):
    versions = api.versions()
    version = next(
        (v for v in versions if v["attributes"]["versionString"] == args.version), None
    )
    if args.release_approved:
        release.require(version is not None, "Apple version does not exist")
        return apple_release(api, version, path)
    if version and version["attributes"]["appStoreState"] in REVIEW_STATES:
        attached = api.call("GET", "appStoreVersions/" + version["id"] + "/build")[
            "data"
        ]
        release.require(
            int(attached["attributes"]["version"]) == args.build_number,
            "Apple version is locked to a different build; use a new marketing version",
        )
        return {
            "phase": "already_submitted_or_approved",
            "state": version["attributes"]["appStoreState"],
            "version_id": version["id"],
        }
    build = api.build(args.build_number, args.version)
    if build is None:
        artifact = args.artifact or ipa_artifact(
            release.APP / ".releases" / f"{args.version}+{args.build_number}" / "ios"
        )
        identity = release.ipa_identity(artifact)
        release.require(
            identity["version_name"] == args.version
            and identity["version_code"] == args.build_number,
            "IPA version mismatch",
        )
        release.upload_ipa(artifact, store)
    deadline = time.monotonic() + args.wait_seconds
    while build is None or build["attributes"]["processingState"] == "PROCESSING":
        release.require(
            time.monotonic() < deadline,
            "Apple build is still processing. Rerun this command later; it reuses the uploaded build",
        )
        print("Waiting for Apple build processing...", flush=True)
        time.sleep(min(15, max(0, deadline - time.monotonic())))
        build = api.build(args.build_number, args.version)
    release.require(
        build["attributes"]["processingState"] == "VALID",
        "Apple build processing failed; inspect TestFlight",
    )
    if not version:
        version = api.call(
            "POST",
            "appStoreVersions",
            {
                "data": {
                    "type": "appStoreVersions",
                    "attributes": {
                        "platform": "IOS",
                        "versionString": args.version,
                        "releaseType": "MANUAL",
                        "copyright": "2026 Crianex",
                    },
                    "relationships": {"app": {"data": {"type": "apps", "id": APP_ID}}},
                }
            },
        )["data"]
    vid = version["id"]
    release.require(
        version["attributes"]["releaseType"] == "MANUAL",
        "This workflow requires manual Apple release",
    )
    if build["attributes"].get("usesNonExemptEncryption") is None:
        release.require(
            args.exempt_encryption,
            "Set --exempt-encryption only after confirming the unchanged exempt encryption declaration",
        )
        api.call(
            "PATCH",
            "builds/" + build["id"],
            {
                "data": {
                    "type": "builds",
                    "id": build["id"],
                    "attributes": {"usesNonExemptEncryption": False},
                }
            },
        )
    api.call(
        "PATCH",
        f"appStoreVersions/{vid}/relationships/build",
        {"data": {"type": "builds", "id": build["id"]}},
    )
    locales = api.call("GET", f"appStoreVersions/{vid}/appStoreVersionLocalizations")[
        "data"
    ]
    release.require(
        any(l["attributes"]["locale"] == "pt-BR" for l in locales),
        "pt-BR localization must exist",
    )
    for locale in locales:
        if locale["attributes"]["locale"] == "pt-BR":
            api.call(
                "PATCH",
                "appStoreVersionLocalizations/" + locale["id"],
                {
                    "data": {
                        "type": "appStoreVersionLocalizations",
                        "id": locale["id"],
                        "attributes": {"whatsNew": notes},
                    }
                },
            )
        sets = api.call(
            "GET", "appStoreVersionLocalizations/" + locale["id"] + "/appScreenshotSets"
        )["data"]
        release.require(bool(sets), "No screenshots copied to new Apple version")
        for group in sets:
            shots = api.call(
                "GET", "appScreenshotSets/" + group["id"] + "/appScreenshots"
            )["data"]
            release.require(
                bool(shots)
                and all(
                    s["attributes"]["assetDeliveryState"]["state"] == "COMPLETE"
                    for s in shots
                ),
                "Apple screenshots incomplete",
            )
    detail = api.call("GET", f"appStoreVersions/{vid}/appStoreReviewDetail")["data"][
        "attributes"
    ]
    release.require(
        bool(detail.get("contactEmail"))
        and bool(detail.get("demoAccountName"))
        and bool(detail.get("demoAccountPassword")),
        "Review contact/demo access must exist; credentials are never printed",
    )
    receipt(
        path,
        platform="ios",
        version_id=vid,
        build_id=build["id"],
        phase="prepared",
        release_type="MANUAL",
    )
    return (
        apple_submit(api, version, path)
        if args.submit_review
        else {"phase": "prepared", "version_id": vid}
    )


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("platform", choices=["status", "permissions", "android", "ios"])
    parser.add_argument("--version")
    parser.add_argument("--build-number", type=int)
    parser.add_argument("--notes-file", type=Path)
    parser.add_argument("--artifact", type=Path)
    parser.add_argument(
        "--build",
        action="store_true",
        help="Run the existing signed local builder first",
    )
    parser.add_argument("--submit-review", action="store_true")
    parser.add_argument(
        "--release-approved",
        action="store_true",
        help="Apple only: release an already approved version",
    )
    parser.add_argument(
        "--exempt-encryption",
        action="store_true",
        help="Apple: confirm that non-exempt encryption is not used",
    )
    parser.add_argument("--wait-seconds", type=int, default=600)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument(
        "--execute",
        action="store_true",
        help="Perform writes; absent means a network-free plan",
    )
    mode.add_argument(
        "--dry-run",
        action="store_true",
        help="Explicit network-free plan (the default)",
    )
    args = parser.parse_args(argv)
    store = release.store_configuration()
    if args.platform == "status":
        apple = Apple(store)
        versions = apple.versions()
        output = {
            "apple": [
                {
                    "version": v["attributes"]["versionString"],
                    "state": v["attributes"]["appStoreState"],
                    "id": v["id"],
                    "release_type": v["attributes"]["releaseType"],
                }
                for v in versions
            ]
        }
        play = Play(store)
        with play.edit() as eid:
            output["google"] = {
                "configured_production_track": play.track(eid),
                "review_and_public_availability": "not exposed by the tracks API; completed is rollout configuration, not proof of approval",
            }
        print(json.dumps(output, indent=2))
        return 0
    if args.platform == "permissions":
        release.require(
            args.execute,
            "permissions creates/discards an uncommitted edit; pass --execute to run the probe",
        )
        play = Play(store)
        with play.edit() as eid:
            current = play.track(eid)
            try:
                play.call("PUT", f"/edits/{eid}/tracks/production", current)
                play.call("POST", f"/edits/{eid}:validate")
            except StoreError as e:
                if e.status == 403:
                    raise ValueError(
                        "Google production permission missing. Grant this existing service account Release to production (CAN_MANAGE_PUBLIC_APKS) for Project Agave only. This script never grants access."
                    ) from None
                raise
        print(
            "Uncommitted production-track write and validation accepted; edit discarded. Production commit/publication was not attempted."
        )
        return 0
    release.require(
        bool(args.version and re.fullmatch(r"\d+\.\d+\.\d+", args.version)),
        "--version X.Y.Z is required",
    )
    release.require(
        not args.release_approved or args.platform == "ios",
        "--release-approved is Apple-only; Google publishes automatically after review when managed publishing is off",
    )
    release.require(
        not args.release_approved or not (args.build or args.submit_review),
        "--release-approved is separate from build/submission",
    )
    release.require(
        args.release_approved
        or (args.build_number is not None and 0 < args.build_number <= 2100000000),
        "--build-number must be a positive store-compatible integer",
    )
    notes = (
        ""
        if args.release_approved
        else (args.notes_file.read_text().strip() if args.notes_file else "")
    )
    release.require(
        args.release_approved
        or (0 < len(notes) <= (500 if args.platform == "android" else 4000)),
        "Provide --notes-file with pt-BR release notes (Android <=500, Apple <=4000 characters)",
    )
    release.require(
        args.platform != "android" or args.submit_review,
        "Production Android workflow requires --submit-review; existing build_aab.sh still supports build/internal-upload only",
    )
    plan = {
        "platform": args.platform,
        "version": args.version,
        "build_number": args.build_number,
        "build": args.build,
        "submit_review": args.submit_review,
        "release_approved": args.release_approved,
        "apple_release": "manual",
        "google_track": "production",
        "cancel_existing_review": False,
        "network_calls": 0 if not args.execute else "authorized API workflow",
    }
    if not args.execute:
        print(json.dumps(plan, indent=2))
        return 0
    with (release.APP / ".store-release.lock").open("a") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            raise ValueError(
                "Another store workflow is running; run Android and iOS sequentially"
            ) from None
        if args.build:
            stamp_version(release.APP, args.version, args.build_number)
            release.run(["flutter", "analyze", "--no-pub"])
            release.run(["flutter", "test", "--no-pub"])
            release.run(
                [
                    sys.executable,
                    str(release.APP / "scripts/release.py"),
                    args.platform,
                    "--build-name",
                    args.version,
                    "--build-number",
                    str(args.build_number),
                ]
            )
        folder = (
            release.APP
            / ".releases"
            / (
                args.version
                + ("+" + str(args.build_number) if not args.release_approved else "")
            )
        )
        path = folder / (args.platform + "-production.json")
        if args.platform == "android":
            artifact = args.artifact or folder / "android/app-release.aab"
            identity = release.validate_aab(artifact, store)
            release.require(
                identity["version_name"] == args.version
                and identity["version_code"] == args.build_number,
                "AAB version mismatch",
            )
            result = android_flow(Play(store), artifact, identity, notes, path)
        else:
            result = ios_flow(Apple(store), args, store, notes, path)
        print(json.dumps(result, indent=2))
        return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except (ValueError, StoreError, KeyError, FileNotFoundError) as error:
        print(f"Store workflow stopped: {error}", file=sys.stderr)
        raise SystemExit(1)
