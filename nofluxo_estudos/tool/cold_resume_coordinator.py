"""Loopback-only, bounded cold-process checkpoint protocol; no auth/body capture."""

import argparse
import json
import os
from pathlib import Path
import re
from http.server import BaseHTTPRequestHandler, HTTPServer

FIELDS = {
    "schema",
    "run",
    "platform",
    "owner",
    "subject",
    "release",
    "session",
    "slot",
    "event",
    "body_sha256",
    "question_sha256",
    "device_sha256",
    "prepare_pid",
    "prepare_nonce",
    "exam",
    "deadline",
    "exam_slot",
    "exam_fingerprint",
}
PROOF = {
    "checkpoint",
    "resume_pid",
    "resume_nonce",
    "offline_restored",
    "no_spoiler",
    "sent_once",
    "acked_once",
    "history_once",
    "exam_restored",
}
UUID = re.compile(r"[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\Z")
HASH = re.compile(r"[0-9a-f]{64}\Z")
RUN = re.compile(r"[a-zA-Z0-9_-]{8,64}\Z")


def validate_marker(value, run, platform):
    if not isinstance(value, dict) or set(value) != FIELDS:
        raise ValueError("marker_fields")
    if value["schema"] != 1 or value["run"] != run or value["platform"] != platform:
        raise ValueError("marker_identity")
    for key in ("owner", "subject", "release", "session", "slot", "event"):
        if not isinstance(value[key], str) or not UUID.fullmatch(value[key]):
            raise ValueError("marker_uuid")
    for key in ("body_sha256", "question_sha256", "device_sha256"):
        if not isinstance(value[key], str) or not HASH.fullmatch(value[key]):
            raise ValueError("marker_hash")
    if type(value["prepare_pid"]) is not int or not 1 <= value["prepare_pid"] < 2**31:
        raise ValueError("marker_pid")
    if not isinstance(value["prepare_nonce"], str) or not re.fullmatch(
        r"[0-9]{10,24}", value["prepare_nonce"]
    ):
        raise ValueError("marker_nonce")
    if value["exam"] is None:
        if any(
            value[k] is not None for k in ("deadline", "exam_slot", "exam_fingerprint")
        ):
            raise ValueError("exam_partial")
    else:
        if (
            not UUID.fullmatch(str(value["exam"]))
            or not UUID.fullmatch(str(value["exam_slot"]))
            or not HASH.fullmatch(str(value["exam_fingerprint"]))
        ):
            raise ValueError("exam_identity")
        if not isinstance(value["deadline"], str) or not re.fullmatch(
            r"[0-9TZ:.+\-]{20,40}", value["deadline"]
        ):
            raise ValueError("exam_deadline")


def validate_proof(value, marker):
    if (
        not isinstance(value, dict)
        or set(value) != PROOF
        or value["checkpoint"] != marker
    ):
        raise ValueError("proof_fields")
    if (
        type(value["resume_pid"]) is not int
        or not 1 <= value["resume_pid"] < 2**31
        or value["resume_pid"] == marker["prepare_pid"]
    ):
        raise ValueError("process_not_replaced")
    if (
        not isinstance(value["resume_nonce"], str)
        or not re.fullmatch(r"[0-9]{10,24}", value["resume_nonce"])
        or value["resume_nonce"] == marker["prepare_nonce"]
    ):
        raise ValueError("instance_not_replaced")
    for key in (
        "offline_restored",
        "no_spoiler",
        "sent_once",
        "acked_once",
        "history_once",
    ):
        if value[key] is not True:
            raise ValueError("proof_failed")
    if value["exam_restored"] is not (marker["exam"] is not None):
        raise ValueError("exam_proof")


def private_write(file, value):
    # Exclusive creation: reruns cannot silently overwrite earlier evidence.
    fd = os.open(file, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(fd, "w") as stream:
        json.dump(value, stream, sort_keys=True, indent=2)
        stream.write("\n")
        stream.flush()
        os.fsync(stream.fileno())


def handler(output):
    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *_):
            pass  # Never log request bodies/headers.

        def send_json(self, status, value):
            encoded = json.dumps(value).encode()
            self.send_response(status)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(encoded)))
            self.end_headers()
            self.wfile.write(encoded)

        def perform(self, method):
            try:
                route = re.fullmatch(
                    r"/(prepare|checkpoint|resume)/([a-zA-Z0-9_-]{8,64})/(android|ios)",
                    self.path,
                )
                if not route:
                    raise ValueError("route")
                phase, run, platform = route.groups()
                if (method == "GET") != (phase == "checkpoint"):
                    raise ValueError("method")
                file = output / f"{run}-{platform}-prepare.json"
                if method == "GET":
                    marker = json.loads(file.read_text())
                    validate_marker(marker, run, platform)
                    self.send_json(200, {"accepted": True, "checkpoint": marker})
                    return
                if self.headers.get(
                    "Content-Type"
                ) != "application/json" or self.headers.get("Transfer-Encoding"):
                    raise ValueError("content_type")
                length = int(self.headers.get("Content-Length", "0"))
                if not 1 <= length <= 8192:
                    raise ValueError("length")
                value = json.loads(self.rfile.read(length))
                if phase == "prepare":
                    validate_marker(value, run, platform)
                    private_write(file, value)
                else:
                    marker = json.loads(file.read_text())
                    validate_marker(marker, run, platform)
                    validate_proof(value, marker)
                    private_write(output / f"{run}-{platform}-resume.json", value)
                self.send_json(200, {"accepted": True})
            except (ValueError, OSError, TypeError, KeyError):
                self.send_json(400, {"accepted": False, "code": "INVALID_COLD_PROOF"})

        def do_GET(self):
            self.perform("GET")

        def do_POST(self):
            self.perform("POST")

    return Handler


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--output", required=True, type=Path)
    args = parser.parse_args()
    output = args.output.resolve()
    if not str(output).startswith(("/private/tmp/", "/tmp/")):
        parser.error("private temporary output required")
    output.mkdir(mode=0o700, parents=True, exist_ok=True)
    if output.is_symlink() or output.stat().st_mode & 0o077:
        parser.error("output must be private0700")
    HTTPServer(("127.0.0.1", 58432), handler(output)).serve_forever()


if __name__ == "__main__":
    main()
