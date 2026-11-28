#!/usr/bin/env python3
"""Send a silent wake signal to the NoFluxo iPhone development pilot."""
import argparse
import base64
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import re
import stat
import subprocess
import uuid

from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec, utils

APNS_HOST = "api.sandbox.push.apple.com"
TOPIC = "br.unb.nofluxo.noFluxoApp"
TEAM = "RMASD3RQXB"
TTL_SECONDS = 4 * 60 * 60


def read_private_file(path):
    with path.open("rb") as file:
        info = os.fstat(file.fileno())
        if (
            not stat.S_ISREG(info.st_mode)
            or info.st_uid != os.getuid()
            or info.st_mode & 0o077
        ):
            raise ValueError("APNs inputs must be owned by the sender and private (0600)")
        return file.read()


def base64url(raw):
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")


def provider_token(key_bytes, key_id, issued_at):
    key = serialization.load_pem_private_key(key_bytes, password=None)
    if not isinstance(key, ec.EllipticCurvePrivateKey) or key.curve.name != "secp256r1":
        raise ValueError("APNs requires a P-256 private key")
    header = base64url(json.dumps({"alg": "ES256", "kid": key_id}).encode())
    claims = base64url(json.dumps({"iss": TEAM, "iat": issued_at}).encode())
    signed = f"{header}.{claims}"
    der = key.sign(signed.encode(), ec.ECDSA(hashes.SHA256()))
    r, s = utils.decode_dss_signature(der)
    return f"{signed}.{base64url(r.to_bytes(32, 'big') + s.to_bytes(32, 'big'))}"


def send(device, authorization, now):
    notification_id = str(uuid.uuid4())
    headers = [
        f"authorization: bearer {authorization}",
        f"apns-topic: {TOPIC}",
        "apns-push-type: background",
        "apns-priority: 5",
        "apns-collapse-id: portal_refresh",
        f"apns-expiration: {int(now.timestamp()) + TTL_SECONDS}",
        f"apns-id: {notification_id}",
        "content-type: application/json",
    ]
    payload = {
        "aps": {"content-available": 1},
        "type": "portal_refresh",
        "v": "1",
        "requested_at": now.isoformat(timespec="seconds").replace("+00:00", "Z"),
    }
    # Keep the device and authorization tokens out of curl's process arguments.
    options = [
        ("url", f"https://{APNS_HOST}/3/device/{device}"),
        *[("header", header) for header in headers],
        ("data-binary", json.dumps(payload)),
    ]
    config = "\n".join(f"{option} = {json.dumps(value)}" for option, value in options)
    response = subprocess.run(
        [
            "/usr/bin/curl", "--disable", "--silent", "--http2", "--proto", "=https",
            "--tlsv1.2", "--connect-timeout", "10", "--max-time", "25",
            "--write-out", "\n%{http_code}\n%header{apns-id}\n%header{apns-unique-id}",
            "--config", "-",
        ],
        input=config, text=True, capture_output=True, timeout=30, check=False,
    )
    if response.returncode:
        raise ValueError(f"APNs connection failed (curl exit {response.returncode})")
    body, status, receipt, delivery_id = response.stdout.rsplit("\n", 3)
    if status != "200":
        try:
            reason = json.loads(body).get("reason", "")
        except (ValueError, AttributeError):
            reason = ""
        detail = f", {reason}" if re.fullmatch(r"[A-Za-z][A-Za-z0-9]{0,63}", str(reason)) else ""
        raise ValueError(f"APNs rejected the request (HTTP {int(status)}{detail})")
    if receipt.lower() != notification_id:
        raise ValueError("APNs returned an unexpected acceptance receipt")
    delivery = ""
    if re.fullmatch(r"[A-Za-z0-9-]{1,128}", delivery_id):
        delivery = f" apns_unique_id={delivery_id}"
    print(f"{now.isoformat(timespec='seconds')} apns=accepted apns_id={receipt}{delivery}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--token-file", required=True, type=Path)
    parser.add_argument("--key-file", required=True, type=Path)
    parser.add_argument("--key-id", required=True)
    parser.add_argument("--check", action="store_true", help="Validate inputs without sending")
    args = parser.parse_args()
    if not re.fullmatch(r"[A-Z0-9]{10}", args.key_id):
        parser.error("Invalid APNs key ID")
    try:
        token = read_private_file(args.token_file).decode("ascii").strip()
        if not re.fullmatch(r"(?:[A-Fa-f0-9]{2}){16,256}", token):
            raise ValueError("Invalid APNs device token")
        now = datetime.now(timezone.utc)
        try:
            authorization = provider_token(
                read_private_file(args.key_file), args.key_id, int(now.timestamp())
            )
        except (TypeError, ValueError):
            raise ValueError("Unable to load the private P-256 APNs key") from None
        if args.check:
            print("APNs pilot inputs validated locally")
        else:
            send(token, authorization, now)
    except (ValueError, OSError, subprocess.TimeoutExpired) as error:
        raise SystemExit(str(error)) from None


if __name__ == "__main__":
    main()
