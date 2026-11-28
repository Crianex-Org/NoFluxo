#!/usr/bin/env python3
"""Send one data-only wake signal to a single enrolled pilot device."""
import argparse
import datetime
import json
from pathlib import Path
import re
import subprocess
from urllib.error import HTTPError
from urllib.request import Request, urlopen


def message(device_token, now):
    return {
        "message": {
            "token": device_token,
            "data": {
                "type": "portal_refresh",
                "v": "1",
                "requested_at": now.isoformat(timespec="seconds").replace("+00:00", "Z"),
            },
            "android": {
                "priority": "NORMAL",
                "ttl": "14400s",
                "collapse_key": "portal_refresh",
                "restricted_package_name": "br.unb.nofluxo.no_fluxo_app",
            },
            "apns": {
                "headers": {
                    "apns-push-type": "background",
                    "apns-priority": "5",
                    "apns-collapse-id": "portal_refresh",
                    "apns-expiration": str(int(now.timestamp()) + 14400),
                },
                "payload": {"aps": {"content-available": 1}},
            },
        }
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--token-file", required=True, type=Path)
    parser.add_argument("--gcloud", default="gcloud")
    parser.add_argument("--account", required=True)
    parser.add_argument("--project", default="nofluxo-portal-pilot")
    parser.add_argument("--validate-only", action="store_true")
    args = parser.parse_args()
    if not re.fullmatch(r"[a-z][a-z0-9-]{4,28}[a-z0-9]", args.project):
        parser.error("Invalid Firebase project ID")
    if args.token_file.stat().st_mode & 0o077:
        parser.error("Use a private device token file (0600)")
    target = args.token_file.read_text().strip()
    if not re.fullmatch(r"[A-Za-z0-9_:.~-]{32,4096}", target):
        parser.error("The device token file does not contain one FCM token")
    try:
        auth = subprocess.run(
            [
                args.gcloud, "--quiet", "--verbosity=error", "auth",
                "print-access-token", "--account", args.account,
            ],
            check=False, text=True, capture_output=True, timeout=75,
        )
    except subprocess.TimeoutExpired:
        raise SystemExit("Google CLI authorization timed out") from None
    if auth.returncode or not auth.stdout.strip():
        raise SystemExit("Google CLI needs an active sign-in for the sender account")
    now = datetime.datetime.now(datetime.timezone.utc)
    payload = message(target, now)
    if args.validate_only:
        payload["validate_only"] = True
    request = Request(
        f"https://fcm.googleapis.com/v1/projects/{args.project}/messages:send",
        data=json.dumps(payload).encode(),
        headers={
            "Authorization": f"Bearer {auth.stdout.strip()}",
            "Content-Type": "application/json; charset=UTF-8",
            "X-Goog-User-Project": args.project,
        },
        method="POST",
    )
    try:
        with urlopen(request, timeout=25) as response:
            accepted = json.load(response).get("name", "").startswith(
                f"projects/{args.project}/messages/",
            )
    except HTTPError as error:
        raise SystemExit(f"FCM rejected the request (HTTP {error.code})") from None
    if not accepted and not args.validate_only:
        raise SystemExit("FCM returned no message acceptance receipt")
    result = "validated" if args.validate_only else "accepted"
    print(f"{now.isoformat(timespec='seconds')} fcm={result}")


if __name__ == "__main__":
    main()
