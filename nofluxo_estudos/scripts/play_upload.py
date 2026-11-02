#!/usr/bin/env python3
"""NoFluxo AAB upload to an INTERNAL DRAFT only. Never publishes a release."""
from __future__ import annotations

import argparse
import json
import sys
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

from release import PACKAGE, require, save_receipt, store_configuration, validate_aab

API = "https://androidpublisher.googleapis.com"
SCOPE = "https://www.googleapis.com/auth/androidpublisher"


def token(path):
    try:
        from google.oauth2 import service_account
        from google.auth.transport.requests import Request
    except ImportError as exc:
        raise ValueError(
            "Install scripts/requirements-store.txt in a venv and set PYTHON_BIN"
        ) from exc
    credentials = service_account.Credentials.from_service_account_file(
        path, scopes=[SCOPE]
    )
    credentials.refresh(Request())
    return credentials.token


def request(method, url, access_token, body=None, content_type="application/json"):
    if isinstance(body, dict):
        body = json.dumps(body).encode()
    headers = {"Authorization": "Bearer " + access_token}
    if body is not None:
        headers["Content-Type"] = content_type
    req = urllib.request.Request(url, data=body, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=600) as response:
            raw = response.read()
            return response.status, json.loads(raw) if raw else {}
    except urllib.error.HTTPError as exc:
        # Do not print response bodies, headers, credential values or bearer tokens.
        return exc.code, {"error": "Play rejected request"}


def draft_track(track, version_code, name, existing):
    require(
        track == "internal", "Only the internal track is supported by this uploader"
    )
    require(
        not any(r.get("status") in ("draft", "inProgress", "halted") for r in existing),
        "An existing unfinished release needs review in Console before upload",
    )
    require(
        not any(str(version_code) in r.get("versionCodes", []) for r in existing),
        "Version code is already on the track",
    )
    return {
        "track": track,
        "releases": [
            *existing,
            {
                "name": name,
                "versionCodes": [str(version_code)],
                "status": "draft",
                "releaseNotes": [
                    {
                        "language": "pt-BR",
                        "text": "Primeira versão do NoFluxo dos Estudos: teoria, questões explicadas, revisões e progresso.",
                    }
                ],
            },
        ],
    }


def upload(aab, store, dry_run=False, *, call=request, get_token=token):
    identity = validate_aab(aab, store)
    key = Path(store["GOOGLE_PLAY_SERVICE_ACCOUNT_JSON"]).expanduser()
    require(
        key.is_file(),
        "GOOGLE_PLAY_SERVICE_ACCOUNT_JSON must point to an existing service-account key",
    )
    if dry_run:
        print(
            json.dumps(
                {
                    **identity,
                    "package": PACKAGE,
                    "track": "internal",
                    "status": "draft",
                    "network_calls": 0,
                }
            )
        )
        return
    access_token = get_token(key)
    base = f"{API}/androidpublisher/v3/applications/{PACKAGE}"
    code, edit = call("POST", base + "/edits", access_token, {})
    require(
        code == 200,
        f"Play edits.insert HTTP {code}. Check permission on NoFluxo; first bundle may require Console upload.",
    )
    edit_id = edit["id"]
    committed = False
    committing = False
    receipt = {
        **identity,
        "package": PACKAGE,
        "track": "internal",
        "status": "started",
        "edit_id": edit_id,
    }
    receipt_path = aab.with_suffix(aab.suffix + ".upload.json")
    save_receipt(receipt_path, receipt)
    try:
        code, state = call(
            "GET", base + f"/edits/{edit_id}/tracks/internal", access_token
        )
        require(code == 200, f"Play tracks.get HTTP {code}")
        payload = draft_track(
            "internal",
            identity["version_code"],
            f"NoFluxo build {identity['version_code']}",
            state.get("releases", []),
        )
        url = f"{API}/upload/androidpublisher/v3/applications/{PACKAGE}/edits/{edit_id}/bundles?uploadType=media"
        code, bundle = call(
            "POST", url, access_token, aab.read_bytes(), "application/octet-stream"
        )
        require(
            code == 200,
            f"Play bundle upload HTTP {code}; check package, certificate and versionCode in Console",
        )
        require(
            int(bundle["versionCode"]) == identity["version_code"],
            "Play returned a different version code",
        )
        if bundle.get("sha256"):
            require(
                bundle["sha256"].lower() == identity["artifact_sha256"],
                "Play artifact digest differs",
            )
        code, _ = call(
            "PUT", base + f"/edits/{edit_id}/tracks/internal", access_token, payload
        )
        require(code == 200, f"Play tracks.update HTTP {code}")
        code, _ = call("POST", base + f"/edits/{edit_id}:validate", access_token)
        require(code == 200, f"Play edits.validate HTTP {code}")
        receipt["status"] = "commit_started"
        save_receipt(receipt_path, receipt)
        committing = True
        code, _ = call(
            "POST",
            base + f"/edits/{edit_id}:commit?changesNotSentForReview=true",
            access_token,
        )
        require(
            code == 200,
            f"Play edits.commit HTTP {code}; inspect Console before retrying",
        )
        committed = True
        receipt["status"] = "committed_internal_draft"
        save_receipt(receipt_path, receipt)
        print(
            f"Uploaded build {identity['version_code']} as an internal DRAFT. Not sent for review or released."
        )
    finally:
        if not committed and not committing:
            call("DELETE", base + f"/edits/{edit_id}", access_token)
        elif not committed:
            # A timeout or failed commit response is not proof of no side effect.
            receipt["status"] = "commit_outcome_requires_console_check"
            save_receipt(receipt_path, receipt)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--aab", type=Path, required=True)
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Local artifact validation only; zero network calls",
    )
    args = parser.parse_args()
    upload(args.aab.resolve(), store_configuration(), args.dry_run)


if __name__ == "__main__":
    try:
        main()
    except (ValueError, OSError) as exc:
        print(f"Upload failed: {exc}", file=sys.stderr)
        sys.exit(1)
