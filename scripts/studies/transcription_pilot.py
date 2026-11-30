#!/usr/bin/env python3
"""Bounded, local transcription experiment. Never imports or publishes content.

The benchmark projection is intentionally smaller than the proposed production AST.
Only the coordinator writes the SQLite journal. Provider responses are charged before
JSON interpretation; uncertain delivery remains reserved and is never retried here.
"""
from __future__ import annotations

import argparse
import base64
import hashlib
import json
from pathlib import Path
import re
import sqlite3
import time
import urllib.error
import urllib.request

MODEL = "claude-sonnet-5-5"
MAX_INPUT = 1_000_000
MAX_OUTPUT = 6000
INPUT_RATE = 2  # integer microUSD per token; no prompt cache or tools
OUTPUT_RATE = 10
HARD_RESERVATION = MAX_INPUT * INPUT_RATE + MAX_OUTPUT * OUTPUT_RATE
CAP = 20_000_000


def canonical(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"))


def digest(value):
    return hashlib.sha256(canonical(value).encode()).hexdigest()


def file_hash(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


class PilotError(ValueError):
    pass


class Ledger:
    def __init__(self, path, cap=CAP):
        self.db = sqlite3.connect(path, timeout=20, isolation_level=None)
        self.db.execute("PRAGMA synchronous=FULL")
        self.db.execute("PRAGMA journal_mode=WAL")
        self.db.executescript(
            """
          CREATE TABLE IF NOT EXISTS campaign(id INTEGER PRIMARY KEY CHECK(id=1),cap INTEGER NOT NULL);
          CREATE TABLE IF NOT EXISTS attempts(
            id TEXT PRIMARY KEY,request_hash TEXT NOT NULL,packet_hash TEXT NOT NULL,
            state TEXT NOT NULL,reserved INTEGER NOT NULL,actual INTEGER,
            response_sha TEXT,usage_json TEXT,created REAL NOT NULL);
          CREATE TABLE IF NOT EXISTS responses(
            attempt_id TEXT PRIMARY KEY,raw BLOB NOT NULL,sha TEXT NOT NULL);
          CREATE TABLE IF NOT EXISTS direct_results(
            id TEXT PRIMARY KEY,packet_hash TEXT NOT NULL,result_hash TEXT NOT NULL,
            actor_claim TEXT NOT NULL,raw BLOB NOT NULL,created REAL NOT NULL);
        """
        )
        self.db.execute("BEGIN IMMEDIATE")
        if "halted" not in [
            r[1] for r in self.db.execute("PRAGMA table_info(campaign)")
        ]:
            self.db.execute("ALTER TABLE campaign ADD COLUMN halted TEXT")
        self.db.execute("INSERT OR IGNORE INTO campaign(id,cap) VALUES(1,?)", (cap,))
        self.db.execute("COMMIT")
        if self.db.execute("SELECT cap FROM campaign").fetchone()[0] != cap:
            self.db.close()
            raise PilotError("CAMPAIGN_CAP_IMMUTABLE")

    def reserve(self, attempt_id, request_hash, packet_hash, amount=HARD_RESERVATION):
        if amount <= 0:
            raise PilotError("INVALID_RESERVATION")
        self.db.execute("BEGIN IMMEDIATE")
        try:
            if self.db.execute("SELECT halted FROM campaign").fetchone()[0]:
                raise PilotError("CAMPAIGN_ADMISSION_HALTED")
            if self.db.execute(
                "SELECT 1 FROM attempts WHERE id=?", (attempt_id,)
            ).fetchone():
                raise PilotError("ATTEMPT_EXISTS_NO_AUTOMATIC_RETRY")
            if self.db.execute(
                "SELECT 1 FROM attempts WHERE request_hash=? AND state IN ('dispatch_intent','unknown')",
                (request_hash,),
            ).fetchone():
                raise PilotError("IDENTICAL_REQUEST_DELIVERY_UNRESOLVED")
            used = self.db.execute(
                "SELECT coalesce(sum(coalesce(actual,reserved)),0) FROM attempts"
            ).fetchone()[0]
            from transcription_budget import limits

            cap = limits(self.db)["effective_cap_microusd"]
            if used + amount > cap:
                raise PilotError("BUDGET_EXHAUSTED")
            self.db.execute(
                "INSERT INTO attempts VALUES(?,?,?,'reserved',?,NULL,NULL,NULL,?)",
                (attempt_id, request_hash, packet_hash, amount, time.time()),
            )
            self.db.execute("COMMIT")
        except BaseException:
            self.db.execute("ROLLBACK")
            raise

    def intent(self, attempt_id):
        # This commit precedes network I/O. A crash immediately after it is unknown.
        cur = self.db.execute(
            "UPDATE attempts SET state='dispatch_intent' WHERE id=? AND state='reserved'",
            (attempt_id,),
        )
        if cur.rowcount != 1:
            raise PilotError("DISPATCH_NOT_RESERVED_OR_ALREADY_STARTED")

    def response(self, attempt_id, raw):
        sha = hashlib.sha256(raw).hexdigest()
        self.db.execute("BEGIN IMMEDIATE")
        try:
            state = self.db.execute(
                "SELECT state FROM attempts WHERE id=?", (attempt_id,)
            ).fetchone()
            if not state or state[0] not in ("dispatch_intent", "unknown"):
                raise PilotError("RESPONSE_NOT_EXPECTED")
            self.db.execute(
                "INSERT INTO responses VALUES(?,?,?)", (attempt_id, raw, sha)
            )
            self.db.execute(
                "UPDATE attempts SET state='response_recorded',response_sha=? WHERE id=?",
                (sha, attempt_id),
            )
            self.db.execute("COMMIT")
        except BaseException:
            self.db.execute("ROLLBACK")
            raise

    def account(self, attempt_id):
        row = self.db.execute(
            "SELECT raw FROM responses WHERE attempt_id=?", (attempt_id,)
        ).fetchone()
        if not row:
            raise PilotError("NO_DURABLE_RESPONSE")
        try:
            data = json.loads(row[0])
            usage = data["usage"]
            input_tokens, output_tokens = usage["input_tokens"], usage["output_tokens"]
            if (
                type(input_tokens) is not int
                or type(output_tokens) is not int
                or input_tokens < 0
                or output_tokens < 0
                or usage.get("cache_creation_input_tokens", 0) != 0
                or usage.get("cache_read_input_tokens", 0) != 0
                or data["model"] != MODEL
                or usage.get("service_tier") != "standard"
                or usage.get("inference_geo") != "global"
                or usage.get("speed") != "standard"
            ):
                self.db.execute("UPDATE campaign SET halted='USAGE_OR_MODEL_MISMATCH'")
                self.db.execute(
                    "UPDATE attempts SET usage_json=? WHERE id=?",
                    (canonical(usage), attempt_id),
                )
                raise PilotError("USAGE_OR_MODEL_MISMATCH")
            actual = input_tokens * INPUT_RATE + output_tokens * OUTPUT_RATE
            reserved = self.db.execute(
                "SELECT reserved FROM attempts WHERE id=?", (attempt_id,)
            ).fetchone()[0]
            if (
                input_tokens > MAX_INPUT
                or output_tokens > MAX_OUTPUT
                or actual > reserved
            ):
                self.db.execute("BEGIN IMMEDIATE")
                self.db.execute(
                    "UPDATE attempts SET actual=?,usage_json=?,state='accounting_anomaly' WHERE id=?",
                    (actual, canonical(usage), attempt_id),
                )
                self.db.execute("UPDATE campaign SET halted='PROVIDER_BOUND_VIOLATION'")
                self.db.execute("COMMIT")
                raise PilotError("PROVIDER_BOUND_VIOLATION")
            current = self.db.execute(
                "SELECT actual,usage_json FROM attempts WHERE id=?", (attempt_id,)
            ).fetchone()
            if current[0] is not None:
                if current != (actual, canonical(usage)):
                    self.db.execute("UPDATE campaign SET halted='SETTLEMENT_CHANGED'")
                    raise PilotError("SETTLEMENT_CHANGED")
                return data, actual  # Idempotent recovery preserves terminal state.
            self.db.execute(
                "UPDATE attempts SET actual=?,usage_json=?,state='usage_recorded' WHERE id=?",
                (actual, canonical(usage), attempt_id),
            )
            return data, actual
        except (KeyError, TypeError, json.JSONDecodeError) as exc:
            self.db.execute("UPDATE campaign SET halted='UNREADABLE_USAGE'")
            raise PilotError("UNREADABLE_USAGE_RESERVATION_HELD") from exc

    def finish(self, attempt_id, state):
        if state not in ("valid_candidate", "invalid_output"):
            raise PilotError("INVALID_TERMINAL_STATE")
        cur = self.db.execute(
            "UPDATE attempts SET state=? WHERE id=? AND state='usage_recorded'",
            (state, attempt_id),
        )
        if cur.rowcount != 1:
            raise PilotError("USAGE_MUST_PRECEDE_INTERPRETATION")

    def unknown(self, attempt_id):
        self.db.execute(
            "UPDATE attempts SET state='unknown' WHERE id=? AND state='dispatch_intent'",
            (attempt_id,),
        )

    def collect_direct(self, execution_id, packet, candidate, actor):
        validate_packet(packet)
        validate_candidate(packet, candidate)
        if not execution_id or not actor or len(actor) > 500:
            raise PilotError("DIRECT_EXECUTION_AND_ACTOR_REQUIRED")
        result_hash = digest(candidate)
        try:
            self.db.execute(
                "INSERT INTO direct_results VALUES(?,?,?,?,?,?)",
                (
                    execution_id,
                    packet["packet_sha256"],
                    result_hash,
                    actor,
                    canonical(candidate).encode(),
                    time.time(),
                ),
            )
        except sqlite3.IntegrityError as exc:
            raise PilotError("DIRECT_EXECUTION_IMMUTABLE") from exc
        return {
            "execution_id": execution_id,
            "packet_sha256": packet["packet_sha256"],
            "result_sha256": result_hash,
            "actor_claim": actor,
            "identity_evidence": "coordinator_assertion_not_attestation",
            "platform_cost": "unknown",
            "state": "structurally_valid_fidelity_pending",
        }

    def summary(self):
        rows = self.db.execute(
            "SELECT id,state,reserved,actual,response_sha FROM attempts ORDER BY created,id"
        ).fetchall()
        return {
            "cap_microusd": self.db.execute("SELECT cap FROM campaign").fetchone()[0],
            "admission_halted": self.db.execute(
                "SELECT halted FROM campaign"
            ).fetchone()[0],
            "accounted_or_reserved_microusd": sum(
                r[3] if r[3] is not None else r[2] for r in rows
            ),
            "actual_known_microusd": sum(r[3] or 0 for r in rows),
            "attempts": [
                dict(zip(["id", "state", "reserved", "actual", "response_sha"], r))
                for r in rows
            ],
        }


def validate_packet(packet):
    expected = packet["packet_sha256"]
    unhashed = {k: v for k, v in packet.items() if k != "packet_sha256"}
    if digest(unhashed) != expected:
        raise PilotError("PACKET_HASH_CHANGED")
    if file_hash(packet["source_pdf"]) != packet["source_sha256"]:
        raise PilotError("SOURCE_BYTES_CHANGED")
    for page in packet["pages"]:
        if file_hash(page["image_path"]) != page["image_sha256"]:
            raise PilotError("RENDER_BYTES_CHANGED")
    if len(set(packet["owned_numbers"])) != len(packet["owned_numbers"]):
        raise PilotError("DUPLICATE_OWNERSHIP")


def validate_candidate(packet, value):
    if not isinstance(value, dict) or set(value) != {
        "packet_id",
        "packet_sha256",
        "questions",
        "warnings",
    }:
        raise PilotError("INVALID_RESULT_FIELDS")
    if (
        value["packet_id"] != packet["id"]
        or value["packet_sha256"] != packet["packet_sha256"]
    ):
        raise PilotError("STALE_OR_FOREIGN_PACKET")
    if (
        not isinstance(value["warnings"], list)
        or len(value["warnings"]) > 100
        or any(
            not isinstance(w, str) or not 1 <= len(w) <= 2000 for w in value["warnings"]
        )
    ):
        raise PilotError("INVALID_WARNINGS")
    questions = value["questions"]
    if not isinstance(questions, list) or sorted(
        q["printed_number"] for q in questions
    ) != sorted(packet["owned_numbers"]):
        raise PilotError("TARGET_COVERAGE_MISMATCH")
    for q in questions:
        if set(q) != {
            "printed_number",
            "stem_markdown",
            "options",
            "visual_regions",
            "uncertainties",
        }:
            raise PilotError("INVALID_QUESTION_FIELDS")
        if (
            not isinstance(q["stem_markdown"], str)
            or not 1 <= len(q["stem_markdown"]) <= 20000
        ):
            raise PilotError("INVALID_STEM")
        if [o["label"] for o in q["options"]] != list("ABCDE"):
            raise PilotError("OPTION_LABELS_OR_ORDER")
        for option in q["options"]:
            if (
                set(option) != {"label", "body_markdown"}
                or not isinstance(option["body_markdown"], str)
                or not option["body_markdown"]
            ):
                raise PilotError("INVALID_OPTION")
        if not isinstance(q["visual_regions"], list) or not isinstance(
            q["uncertainties"], list
        ):
            raise PilotError("INVALID_VISUAL_OR_UNCERTAINTY")
        if (
            len(q["uncertainties"]) > 100
            or any(
                not isinstance(u, str) or not 1 <= len(u) <= 2000
                for u in q["uncertainties"]
            )
            or len(q["visual_regions"]) > 100
        ):
            raise PilotError("UNBOUNDED_UNCERTAINTY_OR_VISUAL")
        for region in q["visual_regions"]:
            if set(region) != {"page", "bbox", "description"} or region["page"] not in [
                p["page"] for p in packet["pages"]
            ]:
                raise PilotError("FOREIGN_VISUAL_PAGE")
            if (
                not isinstance(region["description"], str)
                or not 1 <= len(region["description"]) <= 2000
            ):
                raise PilotError("INVALID_VISUAL_DESCRIPTION")
            bbox = region["bbox"]
            if (
                not isinstance(bbox, list)
                or len(bbox) != 4
                or not all(type(x) in (int, float) and 0 <= x <= 1 for x in bbox)
                or not (bbox[0] < bbox[2] and bbox[1] < bbox[3])
            ):
                raise PilotError("INVALID_VISUAL_REGION")
    return value


def validate_review(packet, target, value):
    fields = {
        "packet_id",
        "packet_sha256",
        "target_output_sha256",
        "fidelity",
        "coverage",
        "findings",
    }
    if not isinstance(value, dict) or set(value) != fields:
        raise PilotError("INVALID_REVIEW_FIELDS")
    if (
        value["packet_id"] != packet["id"]
        or value["packet_sha256"] != packet["packet_sha256"]
        or value["target_output_sha256"] != digest(target)
    ):
        raise PilotError("REVIEW_BINDING_MISMATCH")
    if (
        value["fidelity"] not in ("pass", "fail", "uncertain")
        or not isinstance(value["coverage"], list)
        or any(type(n) is not int for n in value["coverage"])
        or sorted(value["coverage"]) != sorted(packet["owned_numbers"])
    ):
        raise PilotError("REVIEW_COVERAGE_OR_DECISION")
    if not isinstance(value["findings"], list):
        raise PilotError("INVALID_REVIEW_FINDINGS")
    for finding in value["findings"]:
        if (
            not isinstance(finding, dict)
            or set(finding) != {"printed_number", "severity", "field", "reason"}
            or finding["printed_number"] not in packet["owned_numbers"]
            or finding["severity"] not in ("blocker", "warning")
            or not isinstance(finding["reason"], str)
            or not finding["reason"]
            or not isinstance(finding["field"], str)
            or not finding["field"]
        ):
            raise PilotError("INVALID_REVIEW_FINDING")
    if value["fidelity"] == "pass" and any(
        f["severity"] == "blocker" for f in value["findings"]
    ):
        raise PilotError("CONTRADICTORY_REVIEW")
    if value["fidelity"] != "pass" and not value["findings"]:
        raise PilotError("NONPASS_REQUIRES_FINDING")
    return value


def key_from_env(path):
    # Read literal dotenv; never source it or print the value.
    for line in Path(path).read_text().splitlines():
        m = re.match(r"^(?:export\s+)?ANTHROPIC_API_KEY\s*=\s*(.+?)\s*$", line)
        if m:
            return m[1].strip().strip("\"'")
    raise PilotError("ANTHROPIC_KEY_NOT_FOUND")


def api(path, key, body=None):
    req = urllib.request.Request(
        "https://api.anthropic.com/v1/" + path,
        data=None if body is None else canonical(body).encode(),
        headers={
            "x-api-key": key,
            "anthropic-version": "2023-06-01",
            "content-type": "application/json",
        },
    )
    with urllib.request.urlopen(req, timeout=150) as response:
        return response.read()


def payload(packet, target=None):
    validate_packet(packet)
    if target is not None and (
        packet.get("author_packet_sha256") != target.get("packet_sha256")
        or packet.get("target_output_sha256") != digest(target)
    ):
        raise PilotError("REVIEW_PACKET_MUST_PIN_AUTHOR_AND_TARGET")
    prompt_bytes = Path(packet["prompt_path"]).read_bytes()
    if hashlib.sha256(prompt_bytes).hexdigest() != packet["prompt_sha256"]:
        raise PilotError("PROMPT_CHANGED")
    prompt = prompt_bytes.decode("utf-8")
    content = []
    for page in packet["pages"]:
        image_bytes = Path(page["image_path"]).read_bytes()
        if hashlib.sha256(image_bytes).hexdigest() != page["image_sha256"]:
            raise PilotError("RENDER_BYTES_CHANGED")
        content.append(
            {
                "type": "image",
                "source": {
                    "type": "base64",
                    "media_type": "image/png",
                    "data": base64.b64encode(image_bytes).decode(),
                },
            }
        )
    metadata = {
        k: packet[k]
        for k in ("id", "packet_sha256", "owned_numbers", "section", "exam_identity")
    }
    metadata["image_pages_in_attachment_order"] = [
        {
            k: page[k]
            for k in ("page", "printed_page_label", "coordinate_frame", "image_sha256")
        }
        for page in packet["pages"]
    ]
    metadata["page_rule"] = (
        "visual_regions.page MUST use the physical PDF page above, never the attachment ordinal"
    )
    if target is not None:
        metadata["author_packet_sha256"] = packet["author_packet_sha256"]
        metadata["target_output_sha256"] = packet["target_output_sha256"]
        metadata["review_binding_rule"] = (
            "This is a distinct REVIEW packet. Candidate.packet_sha256 must equal author_packet_sha256, "
            "NOT this review packet_sha256. Return this REVIEW packet_sha256 in your review receipt. "
            "Assess decoded LaTeX rendering and whether each visual bbox preserves complete diagram, labels and caption."
        )
    text = prompt + "\nFROZEN PACKET:\n" + canonical(metadata)
    if target is not None:
        text += (
            "\nCANDIDATE SHA256: "
            + digest(target)
            + "\nCANDIDATE:\n"
            + canonical(target)
        )
    content.append({"type": "text", "text": text})
    return {
        "model": MODEL,
        "max_tokens": MAX_OUTPUT,
        "messages": [{"role": "user", "content": content}],
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "command", choices=["quote", "run", "status", "validate", "collect-direct"]
    )
    parser.add_argument("--packet", type=Path)
    parser.add_argument("--candidate", type=Path)
    parser.add_argument("--ledger", type=Path, required=True)
    parser.add_argument("--credentials-env", type=Path)
    parser.add_argument("--attempt")
    parser.add_argument("--actor")
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    ledger = Ledger(args.ledger)
    if args.command == "status":
        print(json.dumps(ledger.summary(), indent=2))
        return
    packet = json.loads(args.packet.read_text())
    target = json.loads(args.candidate.read_text()) if args.candidate else None
    if args.command == "collect-direct":
        receipt = ledger.collect_direct(args.attempt, packet, target, args.actor)
        if args.output:
            args.output.write_text(
                json.dumps(receipt, ensure_ascii=False, indent=2) + "\n"
            )
        print(json.dumps(receipt, indent=2))
        return
    if args.command == "validate":
        validate_packet(packet)
        validate_candidate(packet, target)
        print("Structurally valid candidate; fidelity is NOT certified.")
        return
    body = payload(packet, target)
    key = key_from_env(args.credentials_env)
    if args.command == "quote":
        model = json.loads(api("models/" + MODEL, key))
        if (
            model["id"] != MODEL
            or model["max_input_tokens"] != MAX_INPUT
            or model["max_tokens"] < MAX_OUTPUT
        ):
            raise PilotError("MODEL_LIMIT_CHANGED")
        count = json.loads(
            api(
                "messages/count_tokens",
                key,
                {k: v for k, v in body.items() if k != "max_tokens"},
            )
        )
        print(
            json.dumps(
                {
                    "model": MODEL,
                    "counted_input": count["input_tokens"],
                    "request_sha256": digest(body),
                    "hard_reservation_microusd": HARD_RESERVATION,
                    "planning_max_microusd": count["input_tokens"] * INPUT_RATE
                    + MAX_OUTPUT * OUTPUT_RATE,
                },
                indent=2,
            )
        )
        return
    if not args.attempt or not args.output:
        raise PilotError("ATTEMPT_AND_OUTPUT_REQUIRED")
    # Metadata is refreshed before any paid intent. Pricing is pinned by the pilot manifest.
    model = json.loads(api("models/" + MODEL, key))
    if model["id"] != MODEL or model["max_input_tokens"] != MAX_INPUT:
        raise PilotError("MODEL_LIMIT_CHANGED")
    ledger.reserve(args.attempt, digest(body), packet["packet_sha256"])
    ledger.intent(args.attempt)
    try:
        raw = api("messages", key, body)  # No HTTP or SDK retries.
    except (urllib.error.URLError, TimeoutError, OSError):
        ledger.unknown(args.attempt)
        raise PilotError("DELIVERY_UNKNOWN_RESERVATION_HELD") from None
    ledger.response(
        args.attempt, raw
    )  # fsync-equivalent SQLite commit before parsing content.
    response, actual = ledger.account(args.attempt)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    text = "".join(
        b["text"] for b in response.get("content", []) if b["type"] == "text"
    )
    args.output.with_suffix(".raw.txt").write_text(text)
    try:
        if response.get("stop_reason") != "end_turn":
            raise PilotError("INCOMPLETE_PROVIDER_RESPONSE")
        value = json.loads(text)
        if target is None:
            validate_candidate(packet, value)
        else:
            validate_review(packet, target, value)
        args.output.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n")
        ledger.finish(args.attempt, "valid_candidate")
    except (ValueError, KeyError, TypeError):
        ledger.finish(args.attempt, "invalid_output")
        raise
    print(
        json.dumps(
            {
                "attempt": args.attempt,
                "actual_microusd": actual,
                "usage": response["usage"],
                "request_id": response["id"],
                "output_sha256": digest(value),
            },
            indent=2,
        )
    )


if __name__ == "__main__":
    main()
