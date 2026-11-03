"""Opt-in stage transport sharing the existing transcription campaign budget.

Nothing dispatches on import. Pricing/limits are caller-reviewed policy, never a live
pricing assertion. Jev/Voyage have no invented default prices. This runner serializes
its own calls per ledger; legacy runners must be stopped by the coordinator. It does
not establish a global lease across other tools. Direct stages do not use this bridge.
"""

from __future__ import annotations

from contextlib import closing, contextmanager
import base64
from datetime import date
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import sqlite3
import struct
import time
import urllib.error
import urllib.request

import transcription_pilot as p

ENDPOINTS = {
    "claude": "https://api.anthropic.com/v1/messages",
    "jev": "https://api.typesafe.ai/v1/systemone",
    "voyage": "https://api.voyageai.com/v1/embeddings",
    "openai": "https://api.openai.com/v1/responses",
    "gemini": "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent",
}
KEY_NAMES = {
    "claude": "ANTHROPIC_API_KEY",
    "jev": "TYPESAFE_API_KEY",
    "voyage": "VOYAGE_API_KEY",
    "openai": "OPENAI_API_KEY",
    "gemini": "PDF_IDENTIFICATION_GEMINI_API_KEY",
}
KEY_ALIASES = {
    "claude": ("ANTHROPIC_API_KEY",),
    "openai": ("OPENAI_API_KEY",),
    "jev": ("TYPESAFE_API_KEY", "PDF_IDENTIFICATION_JEV_API_KEY"),
    "voyage": ("VOYAGE_API_KEY", "PDF_IDENTIFICATION_VOYAGE_API_KEY"),
    "gemini": ("PDF_IDENTIFICATION_GEMINI_API_KEY", "GEMINI_API_KEY", "GOOGLE_API_KEY"),
}
POLICY_FIELDS = {
    "provider",
    "model",
    "max_input_tokens",
    "max_output_tokens",
    "input_nanousd_per_token",
    "output_nanousd_per_token",
    "verified_at",
    "pricing_source",
}
CLAUDE_POLICY = {
    "provider": "claude",
    "model": "claude-sonnet-5-5",
    "max_input_tokens": 1_000_000,
    "max_output_tokens": 6000,
    "input_nanousd_per_token": 2000,
    "output_nanousd_per_token": 10000,
    "verified_at": "2026-11-02",
    "pricing_source": "https://platform.claude.com/docs/en/about-claude/pricing",
}
GEMINI_POLICY = {
    "provider": "gemini",
    "model": "gemini-3.8-flash",
    "max_input_tokens": 1048576,
    "max_output_tokens": 8192,
    "input_nanousd_per_token": 750,
    "output_nanousd_per_token": 3750,
    "verified_at": "2026-11-03",
    "pricing_source": "https://ai.google.dev/gemini-api/docs/pricing",
}
OPENAI_POLICY = {
    "provider": "openai",
    "model": "gpt-6-luna",
    "max_input_tokens": 1050000,
    "max_output_tokens": 8192,
    "input_nanousd_per_token": 100,
    "output_nanousd_per_token": 500,
    "verified_at": "2026-11-03",
    "pricing_source": "https://developers.openai.com/api/docs/models/gpt-6-luna",
}
OPENAI_LONG_CONTEXT_THRESHOLD = 272000


class StageTransportError(ValueError):
    """Stable errors never contain provider bodies, headers or credential values."""


def canonical(value):
    return json.dumps(
        value,
        ensure_ascii=False,
        sort_keys=True,
        separators=(",", ":"),
        allow_nan=False,
    )


def _snapshot(value):
    return json.loads(canonical(value))


def _hash(raw):
    return hashlib.sha256(raw).hexdigest()


def _decode(raw):
    def unique(pairs):
        value = {}
        for key, item in pairs:
            if key in value:
                raise StageTransportError("DUPLICATE_RESPONSE_FIELD")
            value[key] = item
        return value

    return json.loads(
        raw,
        object_pairs_hook=unique,
        parse_constant=lambda _: (_ for _ in ()).throw(
            StageTransportError("NONFINITE_RESPONSE")
        ),
    )


def _rates(policy, input_tokens):
    """Pinned gross rates; Luna prices the full request higher above272K."""
    high = (
        policy["provider"] == "openai" and input_tokens > OPENAI_LONG_CONTEXT_THRESHOLD
    )
    return (
        policy["input_nanousd_per_token"] * (2 if high else 1),
        policy["output_nanousd_per_token"] * (3 if high else 2) // 2,
    )


def _reservation(policy):
    inputs, outputs = _rates(policy, policy["max_input_tokens"])
    if policy["provider"] == "openai":
        inputs = inputs * 5 // 2  # Full-context worst-case12h writes, total rate2.5x.
    return max(
        1,
        (
            policy["max_input_tokens"] * inputs
            + policy["max_output_tokens"] * outputs
            + 999
        )
        // 1000,
    )


def claude_input_bound(descriptor):
    """Conservative opt-in bound for this runner's text/static-PNG profile.

    Count every UTF-8 byte of the non-image JSON as one input token, including
    the complete output schema; add16,384 framing tokens and1,024/message.
    Inline images each reserve8,192 tokens, above the documented Sonnet5.5
    maximum4,784 visual tokens (28x28 patches) with ample framing margin.
    https://platform.claude.com/docs/en/build-with-claude/vision

    This is an admission bound, not a measured usage claim. Unknown request
    features are rejected rather than assigned an invented smaller bound.
    Accounting still records and halts on any provider bound violation.
    """
    if (
        not isinstance(descriptor, dict)
        or descriptor.get("provider") != "claude"
        or descriptor.get("url") != ENDPOINTS["claude"]
    ):
        raise StageTransportError("CLAUDE_BOUND_PROFILE_REQUIRED")
    body = _snapshot(descriptor.get("body"))
    allowed = {
        "model",
        "max_tokens",
        "service_tier",
        "inference_geo",
        "speed",
        "messages",
        "system",
        "output_config",
    }
    if (
        not isinstance(body, dict)
        or set(body) - allowed
        or body.get("model") != CLAUDE_POLICY["model"]
    ):
        raise StageTransportError("CLAUDE_BOUND_UNSUPPORTED_BODY")
    images = 0

    def content(value, allow_images):
        nonlocal images
        if isinstance(value, str):
            return
        if not isinstance(value, list) or not value:
            raise StageTransportError("CLAUDE_BOUND_UNSUPPORTED_CONTENT")
        for block in value:
            if not isinstance(block, dict):
                raise StageTransportError("CLAUDE_BOUND_UNSUPPORTED_CONTENT")
            if set(block) == {"type", "text"} and block["type"] == "text":
                if not isinstance(block["text"], str):
                    raise StageTransportError("CLAUDE_BOUND_UNSUPPORTED_CONTENT")
            elif (
                allow_images
                and set(block) == {"type", "source"}
                and block["type"] == "image"
            ):
                source = block["source"]
                if (
                    not isinstance(source, dict)
                    or set(source) != {"type", "media_type", "data"}
                    or source["type"] != "base64"
                    or source["media_type"] != "image/png"
                    or not isinstance(source["data"], str)
                ):
                    raise StageTransportError("CLAUDE_BOUND_INLINE_PNG_REQUIRED")
                try:
                    raw = base64.b64decode(source["data"], validate=True)
                    if (
                        raw[:16] != b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR"
                        or len(raw) < 33
                    ):
                        raise ValueError()
                    width, height = struct.unpack(">II", raw[16:24])
                    if not 0 < width <= 8000 or not 0 < height <= 8000:
                        raise ValueError()
                    # An animation is outside this deliberately narrow profile.
                    if b"acTL" in raw:
                        raise ValueError()
                except (ValueError, TypeError, struct.error):
                    raise StageTransportError("CLAUDE_BOUND_INVALID_PNG") from None
                source["data"] = ""
                images += 1
            else:
                raise StageTransportError("CLAUDE_BOUND_UNSUPPORTED_CONTENT")

    messages = body.get("messages")
    if not isinstance(messages, list) or not messages:
        raise StageTransportError("CLAUDE_BOUND_MESSAGES_REQUIRED")
    for message in messages:
        if (
            not isinstance(message, dict)
            or set(message) != {"role", "content"}
            or message["role"] not in {"user", "assistant"}
        ):
            raise StageTransportError("CLAUDE_BOUND_UNSUPPORTED_MESSAGE")
        content(message["content"], True)
    if "system" in body:
        content(body["system"], False)
    if "output_config" in body:
        config = body["output_config"]
        if (
            not isinstance(config, dict)
            or set(config) != {"format"}
            or not isinstance(config["format"], dict)
            or set(config["format"]) != {"type", "schema"}
            or config["format"]["type"] != "json_schema"
            or not isinstance(config["format"]["schema"], dict)
        ):
            raise StageTransportError("CLAUDE_BOUND_UNSUPPORTED_OUTPUT_CONFIG")
    return (
        len(canonical(body).encode("utf-8"))
        + 16384
        + 1024 * len(messages)
        + 8192 * images
    )


def bounded_claude_policy(descriptor):
    """Build a sealed per-request ceiling without changing any default/rate."""
    bound = claude_input_bound(descriptor)
    policy = _snapshot(CLAUDE_POLICY)
    policy["max_input_tokens"] = ((bound + 1023) // 1024) * 1024
    if policy["max_input_tokens"] > CLAUDE_POLICY["max_input_tokens"]:
        raise StageTransportError("CLAUDE_BOUND_EXCEEDS_VERIFIED_CONTEXT")
    return policy


def _validate(packet, descriptor, policy):
    if not isinstance(packet, dict) or packet.get("packet_sha256") != p.digest(
        {k: v for k, v in packet.items() if k != "packet_sha256"}
    ):
        raise StageTransportError("PACKET_HASH_MISMATCH")
    if not isinstance(descriptor, dict) or set(descriptor) != {
        "provider",
        "url",
        "body",
    }:
        raise StageTransportError("DESCRIPTOR_FIELDS")
    provider = descriptor["provider"]
    if provider not in ENDPOINTS or descriptor["url"] != ENDPOINTS[provider]:
        raise StageTransportError("ENDPOINT_NOT_ALLOWED")
    if not isinstance(policy, dict) or set(policy) != POLICY_FIELDS:
        raise StageTransportError("PINNED_BILLING_POLICY_REQUIRED")
    if (
        policy["provider"] != provider
        or not isinstance(policy["model"], str)
        or not policy["model"]
    ):
        raise StageTransportError("POLICY_PROVIDER_OR_MODEL")
    for field in (
        "max_input_tokens",
        "max_output_tokens",
        "input_nanousd_per_token",
        "output_nanousd_per_token",
    ):
        if type(policy[field]) is not int or policy[field] < 0:
            raise StageTransportError("POLICY_INTEGER_BOUNDS")
    if policy["max_input_tokens"] == 0:
        raise StageTransportError("POLICY_INPUT_BOUND_REQUIRED")
    try:
        date.fromisoformat(policy["verified_at"])
    except (ValueError, TypeError):
        raise StageTransportError("POLICY_VERIFICATION_DATE") from None
    if not isinstance(policy["pricing_source"], str) or not policy[
        "pricing_source"
    ].startswith("https://"):
        raise StageTransportError("POLICY_PRICING_SOURCE")
    body = descriptor["body"]
    if not isinstance(body, dict) or (
        provider != "gemini" and body.get("model") != policy["model"]
    ):
        raise StageTransportError("REQUEST_MODEL_MISMATCH")
    if provider == "gemini" and body.get("model", policy["model"]) not in {
        policy["model"],
        "models/" + policy["model"],
    }:
        raise StageTransportError("REQUEST_MODEL_MISMATCH")

    def forbidden(value):
        if isinstance(value, dict):
            return any(
                k
                in {
                    "tools",
                    "tool_choice",
                    "mcp_servers",
                    "cache_control",
                    "cachedContent",
                    "cached_content",
                    "toolConfig",
                    "tool_config",
                }
                or forbidden(v)
                for k, v in value.items()
            )
        return isinstance(value, list) and any(forbidden(v) for v in value)

    if forbidden(body):
        raise StageTransportError("TOOLS_AND_CACHE_NOT_ALLOWED")
    if provider == "claude":
        if (
            policy["model"] != CLAUDE_POLICY["model"]
            or not 0 < policy["max_input_tokens"] <= CLAUDE_POLICY["max_input_tokens"]
            or policy["input_nanousd_per_token"] != 2000
            or policy["output_nanousd_per_token"] != 10000
        ):
            raise StageTransportError("CLAUDE_POLICY_NOT_VERIFIED_PROFILE")
        if policy["max_input_tokens"] < CLAUDE_POLICY["max_input_tokens"] and policy[
            "max_input_tokens"
        ] < claude_input_bound(descriptor):
            raise StageTransportError("CLAUDE_INPUT_BOUND_BELOW_REQUEST")
        if (
            type(body.get("max_tokens")) is not int
            or not 0 < body["max_tokens"] <= policy["max_output_tokens"]
            or body.get("service_tier") != "standard_only"
            or body.get("inference_geo") != "global"
            or body.get("speed", "standard") != "standard"
        ):
            raise StageTransportError("CLAUDE_REQUEST_BOUNDS_OR_PROFILE")
    if provider == "voyage":
        if policy["max_output_tokens"] or policy["output_nanousd_per_token"]:
            raise StageTransportError("EMBEDDINGS_HAVE_NO_OUTPUT_TOKEN_CHARGE")
        inputs = body.get("input")
        if (
            not isinstance(inputs, list)
            or not 1 <= len(inputs) <= 128
            or any(not isinstance(x, str) or not x.strip() for x in inputs)
        ):
            raise StageTransportError("EMBEDDING_INPUT_BATCH")
    if provider == "gemini":
        for field in (
            "model",
            "max_input_tokens",
            "max_output_tokens",
            "input_nanousd_per_token",
            "output_nanousd_per_token",
        ):
            if policy[field] != GEMINI_POLICY[field]:
                raise StageTransportError("GEMINI_POLICY_NOT_VERIFIED_PROFILE")
        config = body.get("generationConfig", {})
        if (
            not isinstance(config, dict)
            or type(config.get("maxOutputTokens")) is not int
            or not 0 < config["maxOutputTokens"] <= policy["max_output_tokens"]
            or config.get("responseMimeType") != "application/json"
            or not isinstance(config.get("responseJsonSchema"), dict)
            or type(config.get("candidateCount", 1)) is not int
            or config.get("candidateCount", 1) != 1
            or config.get("responseModalities", ["TEXT"]) != ["TEXT"]
            or body.get("serviceTier", "standard") not in {"standard", "unspecified"}
        ):
            raise StageTransportError("GEMINI_REQUEST_BOUNDS_OR_PROFILE")
    if provider == "openai":
        for field in (
            "model",
            "max_input_tokens",
            "max_output_tokens",
            "input_nanousd_per_token",
            "output_nanousd_per_token",
        ):
            if policy[field] != OPENAI_POLICY[field]:
                raise StageTransportError("OPENAI_POLICY_NOT_VERIFIED_PROFILE")
        text_spec = body.get("text", {})
        format_spec = (
            text_spec.get("format", {}) if isinstance(text_spec, dict) else None
        )
        if (
            type(body.get("max_output_tokens")) is not int
            or not 0 < body["max_output_tokens"] <= policy["max_output_tokens"]
            or body.get("store") is not False
            or body.get("service_tier") != "default"
            or body.get("background", False) is not False
            or body.get("stream", False) is not False
            or body.get("truncation", "disabled") != "disabled"
            or any(
                k in body
                for k in (
                    "previous_response_id",
                    "conversation",
                    "prompt_cache_key",
                    "prompt_cache_retention",
                    "prompt_cache_options",
                )
            )
            or not isinstance(format_spec, dict)
            or format_spec.get("type") != "json_schema"
            or format_spec.get("strict") is not True
            or not isinstance(format_spec.get("schema"), dict)
            or not isinstance(format_spec.get("name"), str)
            or not re.fullmatch(r"[A-Za-z0-9_-]{1,64}", format_spec["name"])
        ):
            raise StageTransportError("OPENAI_REQUEST_BOUNDS_OR_PROFILE")
    return _reservation(policy)


DELIVERY_HALTS = {
    "STAGE_DELIVERY_UNKNOWN_RESERVATION_HELD",
    "STAGE_ORPHANED_DISPATCH_RESERVATION_HELD",
    "DELIVERY_UNKNOWN_RESERVATION_HELD",
}


def _acknowledgement(value):
    fields = {
        "operator",
        "reason",
        "evidence",
        "accept_uncertain_cost_upper_bound",
        "acknowledge_no_delivery_proof",
    }
    if (
        not isinstance(value, dict)
        or set(value) != fields
        or value["accept_uncertain_cost_upper_bound"] is not True
        or value["acknowledge_no_delivery_proof"] is not True
        or any(
            not isinstance(value[k], str) or not 1 <= len(value[k].strip()) <= 4000
            for k in ("operator", "reason")
        )
        or not isinstance(value["evidence"], list)
        or not 1 <= len(value["evidence"]) <= 20
        or any(
            not isinstance(x, str) or not 1 <= len(x.strip()) <= 4000
            for x in value["evidence"]
        )
    ):
        raise StageTransportError("EXPLICIT_UNCERTAIN_COST_ACKNOWLEDGEMENT_REQUIRED")
    return value


def _valid_quarantines(db):
    if not db.execute(
        "SELECT 1 FROM sqlite_master WHERE type='table' AND name='enrichment_unknown_quarantines'"
    ).fetchone():
        return {}
    valid = {}
    rows = db.execute(
        "SELECT attempt_id,request_sha,packet_sha,reserved,policy_sha,ack_json,ack_sha FROM enrichment_unknown_quarantines"
    ).fetchall()
    for aid, request, packet, reserved, policy_sha, ack_json, ack_sha in rows:
        try:
            _acknowledgement(_decode(ack_json))
            if p.digest(_decode(ack_json)) != ack_sha:
                continue
            row = db.execute(
                "SELECT state,request_hash,packet_hash,reserved,actual,response_sha FROM attempts WHERE id=?",
                (aid,),
            ).fetchone()
            policy = db.execute(
                "SELECT policy_json,policy_sha,exact_nanousd FROM enrichment_cost_policies WHERE attempt_id=?",
                (aid,),
            ).fetchone()
            if (
                row != ("unknown", request, packet, reserved, None, None)
                or not policy
                or policy[1] != policy_sha
                or policy[2] is not None
            ):
                continue
            sealed = _decode(policy[0])
            bound = _reservation(sealed)
            if p.digest(sealed) != policy_sha or reserved != bound:
                continue
            if db.execute(
                "SELECT 1 FROM responses WHERE attempt_id=?", (aid,)
            ).fetchone():
                continue
            valid[aid] = reserved
        except (KeyError, TypeError, ValueError):
            continue
    return valid


def quarantine_status(ledger_path):
    """Read-only held uncertainty; quarantined requests are never called settled."""
    path = Path(ledger_path).resolve()
    with closing(sqlite3.connect(path.as_uri() + "?mode=ro", uri=True)) as db:
        valid = _valid_quarantines(db)
        unsettled = [
            r[0] for r in db.execute("SELECT id FROM attempts WHERE actual IS NULL")
        ]
    return {
        "quarantined_attempt_ids": sorted(valid),
        "quarantined_unknown_upper_bound_microusd": sum(valid.values()),
        "unsettled_attempts": len(unsettled),
        "blocking_unsettled_attempts": sum(aid not in valid for aid in unsettled),
    }


def quarantine_unknown(ledger_path, attempt_id, acknowledgement):
    """Explicit bounded continuation, not billing reconciliation or a resend.

    Keep actual NULL and the unknown attempt's full reservation forever unless a
    real response is explicitly recovered. Identical request hashes remain blocked
    by Ledger.reserve. This administrative event cannot clear accounting halts.
    """
    ack = _snapshot(_acknowledgement(acknowledgement))
    with _locked_ledger(ledger_path) as (ledger, path):
        db = ledger.db
        db.execute("BEGIN IMMEDIATE")
        try:
            halted = db.execute("SELECT halted FROM campaign").fetchone()[0]
            if halted is not None and halted not in DELIVERY_HALTS:
                raise StageTransportError("QUARANTINE_CANNOT_CLEAR_NON_DELIVERY_HALT")
            row = db.execute(
                "SELECT state,request_hash,packet_hash,reserved,actual,response_sha FROM attempts WHERE id=?",
                (attempt_id,),
            ).fetchone()
            policy = db.execute(
                "SELECT policy_json,policy_sha,exact_nanousd FROM enrichment_cost_policies WHERE attempt_id=?",
                (attempt_id,),
            ).fetchone()
            if (
                not row
                or row[0] != "unknown"
                or row[4:] != (None, None)
                or not policy
                or policy[2] is not None
            ):
                raise StageTransportError("QUARANTINE_REQUIRES_UNPRICED_UNKNOWN")
            if db.execute(
                "SELECT 1 FROM responses WHERE attempt_id=?", (attempt_id,)
            ).fetchone():
                raise StageTransportError("KNOWN_RESPONSE_REQUIRES_RECOVERY")
            values = (
                attempt_id,
                row[1],
                row[2],
                row[3],
                policy[1],
                canonical(ack),
                p.digest(ack),
            )
            prior = db.execute(
                "SELECT attempt_id,request_sha,packet_sha,reserved,policy_sha,ack_json,ack_sha FROM enrichment_unknown_quarantines WHERE attempt_id=?",
                (attempt_id,),
            ).fetchone()
            if prior and prior != values:
                raise StageTransportError("IMMUTABLE_QUARANTINE_EVENT_CHANGED")
            if not prior:
                db.execute(
                    "INSERT INTO enrichment_unknown_quarantines VALUES(?,?,?,?,?,?,?,?)",
                    values + (time.time(),),
                )
            valid = _valid_quarantines(db)
            if attempt_id not in valid:
                raise StageTransportError("QUARANTINE_POLICY_OR_RESERVATION_MISMATCH")
            blocking = [
                r[0]
                for r in db.execute(
                    "SELECT id FROM attempts WHERE state IN ('dispatch_intent','unknown')"
                )
                if r[0] not in valid
            ]
            if not blocking and halted in DELIVERY_HALTS:
                db.execute("UPDATE campaign SET halted=NULL WHERE id=1")
            db.execute("COMMIT")
        except BaseException:
            db.execute("ROLLBACK")
            raise
        return {
            "attempt_id": attempt_id,
            "status": "quarantined_unknown",
            "actual_microusd": None,
            "reserved_upper_bound_microusd": row[3],
            "request_sha256": row[1],
            "acknowledgement_sha256": p.digest(ack),
            "ledger_path": str(path),
            "blocking_unknown_attempt_ids": blocking,
            "billing_reconciled": False,
        }


@contextmanager
def _locked_ledger(path):
    path = Path(path).resolve()
    # A new filename is not another authorized US$20 budget.
    if not path.is_file():
        raise StageTransportError("EXISTING_CAMPAIGN_LEDGER_REQUIRED")
    with closing(sqlite3.connect(path.as_uri() + "?mode=ro", uri=True)) as check:
        if check.execute("SELECT cap FROM campaign WHERE id=1").fetchone() != (p.CAP,):
            raise StageTransportError("CAMPAIGN_CAP_MISMATCH")
    fd = os.open(
        str(path) + ".enrichment.lock", os.O_CREAT | os.O_RDWR | os.O_NOFOLLOW, 0o600
    )
    try:
        try:
            fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            raise StageTransportError("STAGE_RUNNER_BUSY") from None
        ledger = p.Ledger(path)
        try:
            ledger.db.execute(
                """CREATE TABLE IF NOT EXISTS enrichment_cost_policies(
              attempt_id TEXT PRIMARY KEY, policy_json TEXT NOT NULL,
              policy_sha TEXT NOT NULL, exact_nanousd INTEGER,
              result_json TEXT, output_sha TEXT)"""
            )
            ledger.db.execute(
                """CREATE TABLE IF NOT EXISTS enrichment_validation_events(
                  attempt_id TEXT NOT NULL, old_state TEXT NOT NULL,
                  new_state TEXT NOT NULL, policy_name TEXT NOT NULL,
                  raw_sha TEXT NOT NULL, result_sha TEXT, created REAL NOT NULL)"""
            )
            ledger.db.execute(
                """CREATE TABLE IF NOT EXISTS enrichment_unknown_quarantines(
                  attempt_id TEXT PRIMARY KEY,request_sha TEXT NOT NULL,
                  packet_sha TEXT NOT NULL,reserved INTEGER NOT NULL,
                  policy_sha TEXT NOT NULL,ack_json TEXT NOT NULL,
                  ack_sha TEXT NOT NULL,created REAL NOT NULL)"""
            )
            ledger.db.execute(
                """CREATE TABLE IF NOT EXISTS enrichment_pricing_events(
                  attempt_id TEXT PRIMARY KEY,interpretation_json TEXT NOT NULL,
                  interpretation_sha TEXT NOT NULL,raw_sha TEXT NOT NULL,
                  policy_sha TEXT NOT NULL,exact_nanousd INTEGER NOT NULL,created REAL NOT NULL)"""
            )
            ledger.db.execute(
                """CREATE TABLE IF NOT EXISTS enrichment_financial_reconciliations(
                  attempt_id TEXT PRIMARY KEY,ack_json TEXT NOT NULL,ack_sha TEXT NOT NULL,
                  raw_sha TEXT NOT NULL,policy_sha TEXT NOT NULL,exact_nanousd INTEGER NOT NULL,
                  old_halt TEXT NOT NULL,created REAL NOT NULL)"""
            )
            # A dispatch_intent left between calls is a crashed/unknown delivery,
            # because this bridge holds its lock for the entire call. Do not admit
            # fresh work around it. Legacy runners must not run concurrently.
            quarantined = _valid_quarantines(ledger.db)
            blocking = [
                row[0]
                for row in ledger.db.execute(
                    "SELECT id FROM attempts WHERE state IN ('dispatch_intent','unknown')"
                )
                if row[0] not in quarantined
            ]
            if blocking:
                ledger.db.execute("BEGIN IMMEDIATE")
                ledger.db.execute(
                    "UPDATE attempts SET state='unknown' WHERE state='dispatch_intent'"
                )
                prior_halt = ledger.db.execute(
                    "SELECT halted FROM campaign"
                ).fetchone()[0]
                if prior_halt is None or prior_halt in DELIVERY_HALTS:
                    _halt(ledger, "STAGE_ORPHANED_DISPATCH_RESERVATION_HELD")
                ledger.db.execute("COMMIT")
            yield ledger, path
        finally:
            ledger.db.close()
    finally:
        os.close(fd)


def _key(path, provider):
    if provider == "gemini":
        # The app-specific key wins over unrelated shared Google credentials.
        # Duplicate definitions of the selected variable remain an error.
        lines = Path(path).read_text().splitlines()
        for alias in KEY_ALIASES[provider]:
            values = []
            for line in lines:
                match = re.fullmatch(
                    r"\s*(?:export\s+)?" + re.escape(alias) + r"\s*=\s*(.*?)\s*", line
                )
                if match:
                    values.append(match[1].strip().strip("\"'"))
            if values:
                if (
                    len(values) != 1
                    or not values[0]
                    or any(c.isspace() for c in values[0])
                ):
                    raise StageTransportError("ONE_PROVIDER_CREDENTIAL_REQUIRED")
                return values[0]
        raise StageTransportError("ONE_PROVIDER_CREDENTIAL_REQUIRED")
    found = []
    for line in Path(path).read_text().splitlines():
        match = re.fullmatch(
            r"\s*(?:export\s+)?(?:"
            + "|".join(KEY_ALIASES[provider])
            + r")\s*=\s*(.*?)\s*",
            line,
        )
        if match:
            value = match[1].strip().strip("\"'")
            if not value or any(c.isspace() for c in value):
                raise StageTransportError("INVALID_PROVIDER_CREDENTIAL")
            found.append(value)
    if len(found) != 1:
        raise StageTransportError("ONE_PROVIDER_CREDENTIAL_REQUIRED")
    return found[0]


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        raise StageTransportError("PROVIDER_REDIRECT_REJECTED")


def send(descriptor, credential):
    """One allowlisted POST. Patch this function for offline tests. No retries."""
    provider = descriptor["provider"]
    if descriptor["url"] != ENDPOINTS.get(provider):
        raise StageTransportError("ENDPOINT_NOT_ALLOWED")
    headers = {"content-type": "application/json"}
    if provider == "claude":
        headers.update({"x-api-key": credential, "anthropic-version": "2023-06-01"})
    elif provider == "gemini":
        headers["x-goog-api-key"] = credential
    else:
        headers["Authorization"] = "Bearer " + credential
    request = urllib.request.Request(
        descriptor["url"],
        method="POST",
        data=canonical(descriptor["body"]).encode(),
        headers=headers,
    )
    opener = urllib.request.build_opener(_NoRedirect())
    try:
        with opener.open(request, timeout=150) as response:
            if response.geturl() != descriptor["url"]:
                raise StageTransportError("PROVIDER_REDIRECT_REJECTED")
            return response.read()
    except Exception:
        raise StageTransportError("PROVIDER_TRANSPORT_FAILED") from None


def _halt(ledger, reason):
    ledger.db.execute("UPDATE campaign SET halted=? WHERE id=1", (reason,))


def _openai_price(data, policy):
    usage = data["usage"]
    inputs = usage["input_tokens"]
    outputs = usage["output_tokens"]
    details = usage.get("input_tokens_details", {})
    cached = details.get("cached_tokens", 0)
    writes = details.get("cache_write_tokens", 0)
    if type(writes) is not int or writes < 0 or cached + writes > inputs:
        raise ValueError("INVALID_CACHE_PARTITION")
    breakdown = details.get("cache_write_tokens_details")
    inference = None
    if breakdown is not None:
        if not isinstance(breakdown, dict) or set(breakdown) != {
            "ttl_30m_tokens",
            "ttl_12h_tokens",
        }:
            raise ValueError("UNKNOWN_CACHE_WRITE_BREAKDOWN")
        short, long = breakdown["ttl_30m_tokens"], breakdown["ttl_12h_tokens"]
        if (
            any(type(n) is not int or n < 0 for n in (short, long))
            or short + long != writes
        ):
            raise ValueError("CACHE_WRITE_BREAKDOWN_MISMATCH")
    else:
        options = data.get("prompt_cache_options") or {}
        ttl = options.get("ttl", "30m") if isinstance(options, dict) else None
        if ttl not in {"30m", "12h"}:
            raise ValueError("UNKNOWN_CACHE_WRITE_TTL")
        short, long = (writes, 0) if ttl == "30m" else (0, writes)
        if writes:
            inference = (
                "documented_default_30m"
                if "ttl" not in options
                else "native_ttl_" + ttl
            )
    ir, orate = _rates(policy, inputs)
    # Cached reads are deliberately gross-priced at uncached rate. Write rates
    # are TOTAL1.25x/2.5x, never a second full input-token charge.
    nano = inputs * ir + short * ir // 4 + long * ir * 3 // 2 + outputs * orate
    interpretation = {
        "version": "openai-cache-write-v1",
        "input_tokens": inputs,
        "output_tokens": outputs,
        "cached_read_tokens": cached,
        "cache_write_tokens": writes,
        "ttl_30m_tokens": short,
        "ttl_12h_tokens": long,
        "ttl_inference": inference,
        "input_nanousd_per_token": ir,
        "output_nanousd_per_token": orate,
        "read_basis": "gross_uncached_equivalent",
        "exact_nanousd": nano,
        "source": "https://developers.openai.com/api/docs/guides/prompt-caching",
    }
    return nano, interpretation


def _pricing_event(ledger, attempt, interpretation, raw_sha, policy_sha, nano):
    values = (
        attempt,
        canonical(interpretation),
        p.digest(interpretation),
        raw_sha,
        policy_sha,
        nano,
    )
    prior = ledger.db.execute(
        "SELECT attempt_id,interpretation_json,interpretation_sha,raw_sha,policy_sha,exact_nanousd FROM enrichment_pricing_events WHERE attempt_id=?",
        (attempt,),
    ).fetchone()
    if prior and prior != values:
        raise StageTransportError("IMMUTABLE_PRICING_INTERPRETATION_CHANGED")
    if not prior:
        ledger.db.execute(
            "INSERT INTO enrichment_pricing_events VALUES(?,?,?,?,?,?,?)",
            values + (time.time(),),
        )


def _account(ledger, attempt, policy):
    row = ledger.db.execute(
        "SELECT raw,sha FROM responses WHERE attempt_id=?", (attempt,)
    ).fetchone()
    info = ledger.db.execute(
        "SELECT policy_json,policy_sha,exact_nanousd FROM enrichment_cost_policies WHERE attempt_id=?",
        (attempt,),
    ).fetchone()
    state = ledger.db.execute(
        "SELECT actual,usage_json,reserved,response_sha FROM attempts WHERE id=?",
        (attempt,),
    ).fetchone()
    try:
        if (
            not row
            or not info
            or not state
            or _hash(row[0]) != row[1]
            or row[1] != state[3]
        ):
            raise ValueError()
        sealed = _decode(info[0])
        if p.digest(sealed) != info[1] or sealed != policy:
            raise ValueError()
        data = _decode(row[0])
        usage = (
            data["usageMetadata"] if policy["provider"] == "gemini" else data["usage"]
        )
        if not isinstance(usage, dict):
            raise ValueError()
        if policy["provider"] == "gemini":
            version = data.get("modelVersion", "")
            if not isinstance(version, str) or not re.fullmatch(
                re.escape(policy["model"]) + r"(?:-[0-9][A-Za-z0-9._-]*)?", version
            ):
                raise ValueError()
            inputs = usage["promptTokenCount"]
            counts = [
                usage.get(k, 0)
                for k in (
                    "candidatesTokenCount",
                    "thoughtsTokenCount",
                    "cachedContentTokenCount",
                    "toolUsePromptTokenCount",
                )
            ]
            if any(type(n) is not int or n < 0 for n in [inputs] + counts):
                raise ValueError()
            candidates, thoughts, cached, tools = counts
            outputs = candidates + thoughts
            if (
                cached > inputs
                or tools != 0
                or usage.get("serviceTier", "standard")
                not in {"standard", "unspecified"}
                or (
                    "totalTokenCount" in usage
                    and (
                        type(usage["totalTokenCount"]) is not int
                        or usage["totalTokenCount"] != inputs + outputs
                    )
                )
            ):
                raise ValueError()
        elif policy["provider"] == "openai":
            if (
                not isinstance(data.get("model"), str)
                or not re.fullmatch(
                    re.escape(policy["model"]) + r"(?:-[0-9]{4}-[0-9]{2}-[0-9]{2})?",
                    data["model"],
                )
                or data.get("service_tier", "default") != "default"
            ):
                raise ValueError()
            inputs, outputs = usage["input_tokens"], usage["output_tokens"]
            input_details = usage.get("input_tokens_details", {})
            output_details = usage.get("output_tokens_details", {})
            if not isinstance(input_details, dict) or not isinstance(
                output_details, dict
            ):
                raise ValueError()
            cached = input_details.get("cached_tokens", 0)
            reasoning = output_details.get("reasoning_tokens", 0)
            if (
                any(
                    type(n) is not int or n < 0
                    for n in (inputs, outputs, cached, reasoning)
                )
                or cached > inputs
                or reasoning > outputs
                or input_details.get("cache_creation_tokens", 0) != 0
                or (
                    "total_tokens" in usage
                    and (
                        type(usage["total_tokens"]) is not int
                        or usage["total_tokens"] != inputs + outputs
                    )
                )
            ):
                raise ValueError()
        elif policy["provider"] != "voyage" or "model" in data:
            if data.get("model") != policy["model"]:
                raise ValueError()
        if policy["provider"] == "voyage":
            inputs, outputs = usage["total_tokens"], 0
        elif policy["provider"] != "gemini":
            inputs, outputs = usage["input_tokens"], usage["output_tokens"]
        if any(type(n) is not int or n < 0 for n in (inputs, outputs)):
            raise ValueError()
        if policy["provider"] == "claude" and (
            any(
                usage.get(k) != v
                for k, v in (
                    ("service_tier", "standard"),
                    ("inference_geo", "global"),
                    ("speed", "standard"),
                )
            )
            or usage.get("cache_creation_input_tokens", 0) != 0
            or usage.get("cache_read_input_tokens", 0) != 0
        ):
            raise ValueError()
        input_rate, output_rate = _rates(policy, inputs)
        interpretation = None
        nano = inputs * input_rate + outputs * output_rate
        if policy["provider"] == "openai":
            nano, interpretation = _openai_price(data, policy)
        actual = (nano + 999) // 1000
    except Exception:
        _halt(ledger, "UNPRICEABLE_STAGE_RESPONSE_RESERVATION_HELD")
        raise StageTransportError(
            "UNPRICEABLE_STAGE_RESPONSE_RESERVATION_HELD"
        ) from None
    if state[0] is not None:
        if (state[0], state[1], info[2]) != (actual, canonical(usage), nano):
            _halt(ledger, "STAGE_SETTLEMENT_CHANGED")
            raise StageTransportError("STAGE_SETTLEMENT_CHANGED")
        if interpretation is not None:
            _pricing_event(ledger, attempt, interpretation, row[1], info[1], nano)
        return data, actual, nano
    anomaly = (
        inputs > policy["max_input_tokens"]
        or outputs > policy["max_output_tokens"]
        or actual > state[2]
    )
    ledger.db.execute("BEGIN IMMEDIATE")
    try:
        ledger.db.execute(
            "UPDATE attempts SET actual=?,usage_json=?,state=? WHERE id=?",
            (
                actual,
                canonical(usage),
                "accounting_anomaly" if anomaly else "usage_recorded",
                attempt,
            ),
        )
        ledger.db.execute(
            "UPDATE enrichment_cost_policies SET exact_nanousd=? WHERE attempt_id=?",
            (nano, attempt),
        )
        if interpretation is not None:
            _pricing_event(ledger, attempt, interpretation, row[1], info[1], nano)
        if anomaly:
            _halt(ledger, "STAGE_PROVIDER_BOUND_VIOLATION")
        ledger.db.execute("COMMIT")
    except BaseException:
        ledger.db.execute("ROLLBACK")
        raise
    if anomaly:
        raise StageTransportError("STAGE_PROVIDER_BOUND_VIOLATION")
    return data, actual, nano


def reconcile_unpriceable(ledger_path, attempt_id, acknowledgement):
    """Explicitly release ONLY an unpriceable-response halt after known settlement.

    This records pricing interpretation, not invoice reconciliation. Unknown
    delivery and bound/model/settlement halts cannot be cleared by this helper.
    """
    ack = _snapshot(acknowledgement)
    if (
        not isinstance(ack, dict)
        or set(ack)
        != {"operator", "reason", "evidence", "acknowledge_default_ttl_inference"}
        or ack["acknowledge_default_ttl_inference"] is not True
        or any(
            not isinstance(ack[k], str) or not 1 <= len(ack[k].strip()) <= 4000
            for k in ("operator", "reason")
        )
        or not isinstance(ack["evidence"], list)
        or not 1 <= len(ack["evidence"]) <= 20
        or any(
            not isinstance(x, str) or not 1 <= len(x.strip()) <= 4000
            for x in ack["evidence"]
        )
    ):
        raise StageTransportError("EXPLICIT_FINANCIAL_RECONCILIATION_ACK_REQUIRED")
    with _locked_ledger(ledger_path) as (ledger, path):
        db = ledger.db
        halted = db.execute("SELECT halted FROM campaign").fetchone()[0]
        prior = db.execute(
            "SELECT ack_json,ack_sha,raw_sha,policy_sha,exact_nanousd FROM enrichment_financial_reconciliations WHERE attempt_id=?",
            (attempt_id,),
        ).fetchone()
        if halted != "UNPRICEABLE_STAGE_RESPONSE_RESERVATION_HELD" and not (
            halted is None and prior
        ):
            raise StageTransportError("RECONCILIATION_CANNOT_CLEAR_OTHER_HALT")
        row = db.execute(
            "SELECT state,actual FROM attempts WHERE id=?", (attempt_id,)
        ).fetchone()
        if (
            not row
            or row[0] not in {"usage_recorded", "valid_candidate", "invalid_output"}
            or row[1] is None
        ):
            raise StageTransportError("KNOWN_FINANCIAL_SETTLEMENT_REQUIRED")
        policy_row = db.execute(
            "SELECT policy_json,policy_sha FROM enrichment_cost_policies WHERE attempt_id=?",
            (attempt_id,),
        ).fetchone()
        policy = _decode(policy_row[0])
        if policy["provider"] != "openai":
            raise StageTransportError("RECONCILIATION_PROFILE_NOT_SUPPORTED")
        _, actual, nano = _account(ledger, attempt_id, policy)
        raw_sha = db.execute(
            "SELECT response_sha FROM attempts WHERE id=?", (attempt_id,)
        ).fetchone()[0]
        if prior and prior != (
            canonical(ack),
            p.digest(ack),
            raw_sha,
            policy_row[1],
            nano,
        ):
            raise StageTransportError("IMMUTABLE_FINANCIAL_RECONCILIATION_CHANGED")
        db.execute("BEGIN IMMEDIATE")
        try:
            quarantine = _valid_quarantines(db)
            blocking = [
                r[0]
                for r in db.execute("SELECT id FROM attempts WHERE actual IS NULL")
                if r[0] not in quarantine
            ]
            if blocking:
                raise StageTransportError("OTHER_UNSETTLED_FINANCIAL_ATTEMPTS")
            if not prior:
                db.execute(
                    "INSERT INTO enrichment_financial_reconciliations VALUES(?,?,?,?,?,?,?,?)",
                    (
                        attempt_id,
                        canonical(ack),
                        p.digest(ack),
                        raw_sha,
                        policy_row[1],
                        nano,
                        "UNPRICEABLE_STAGE_RESPONSE_RESERVATION_HELD",
                        time.time(),
                    ),
                )
            if halted == "UNPRICEABLE_STAGE_RESPONSE_RESERVATION_HELD":
                db.execute("UPDATE campaign SET halted=NULL WHERE id=1")
            db.execute("COMMIT")
        except BaseException:
            db.execute("ROLLBACK")
            raise
        return {
            "attempt_id": attempt_id,
            "actual_microusd": actual,
            "exact_nanousd": nano,
            "status": "known_usage_pricing_reconciled",
            "invoice_reconciled": False,
            "acknowledgement_sha256": p.digest(ack),
            "ledger_path": str(path),
        }


def _write_once(path, value):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    if path.exists():
        if canonical(_decode(path.read_bytes())) != canonical(value):
            raise StageTransportError("IMMUTABLE_STAGE_OUTPUT_CHANGED")
        return
    try:
        with path.open("x", encoding="utf-8") as handle:
            handle.write(
                json.dumps(value, ensure_ascii=False, indent=2, allow_nan=False) + "\n"
            )
            handle.flush()
            os.fsync(handle.fileno())
    except FileExistsError:
        raise StageTransportError("IMMUTABLE_STAGE_OUTPUT_CHANGED") from None


def _complete(
    ledger,
    ledger_path,
    packet,
    descriptor,
    callback,
    attempt,
    output,
    policy,
    revalidation_policy=None,
):
    state = ledger.db.execute(
        "SELECT state,request_hash,packet_hash FROM attempts WHERE id=?", (attempt,)
    ).fetchone()
    if not state or state[1:] != (
        p.digest(descriptor["body"]),
        packet["packet_sha256"],
    ):
        raise StageTransportError("STAGE_ATTEMPT_BINDING_MISMATCH")
    allowed = {"response_recorded", "usage_recorded", "valid_candidate"}
    if revalidation_policy is not None:
        if not isinstance(revalidation_policy, str) or not re.fullmatch(
            r"[A-Za-z0-9][A-Za-z0-9_.:-]{0,199}", revalidation_policy
        ):
            raise StageTransportError("INVALID_REVALIDATION_POLICY")
        if state[0] != "invalid_output":
            raise StageTransportError("REVALIDATION_REQUIRES_INVALID_OUTPUT")
        allowed.add("invalid_output")
    if state[0] not in allowed:
        raise StageTransportError("STAGE_NOT_RECOVERABLE_WITHOUT_REDISPATCH")
    data, actual, nano = _account(ledger, attempt, policy)
    prior = ledger.db.execute(
        "SELECT result_json,output_sha FROM enrichment_cost_policies WHERE attempt_id=?",
        (attempt,),
    ).fetchone()
    if revalidation_policy is not None and prior != (None, None):
        raise StageTransportError("IMMUTABLE_STAGE_VALIDATION_RESULT_CHANGED")
    response_sha = ledger.db.execute(
        "SELECT response_sha FROM attempts WHERE id=?", (attempt,)
    ).fetchone()[0]
    try:
        if policy["provider"] == "openai" and data.get("status") != "completed":
            raise ValueError("INCOMPLETE_NATIVE_RESPONSE")
        result = callback(_snapshot(data))
        if not isinstance(result, dict):
            raise ValueError()
        canonical(result)
    except Exception:
        if state[0] != "valid_candidate":
            ledger.db.execute("BEGIN IMMEDIATE")
            try:
                old = ledger.db.execute(
                    "SELECT state FROM attempts WHERE id=?", (attempt,)
                ).fetchone()[0]
                if old == "usage_recorded":
                    ledger.finish(attempt, "invalid_output")
                ledger.db.execute(
                    "INSERT INTO enrichment_validation_events VALUES(?,?,?,?,?,?,?)",
                    (
                        attempt,
                        old,
                        "invalid_output",
                        revalidation_policy or "initial-validation",
                        response_sha,
                        None,
                        time.time(),
                    ),
                )
                ledger.db.execute("COMMIT")
            except BaseException:
                ledger.db.execute("ROLLBACK")
                raise
        raise StageTransportError("STAGE_VALIDATION_FAILED_COST_RECORDED") from None
    if prior[0] is not None:
        if canonical(result) != prior[0] or p.digest(result) != prior[1]:
            raise StageTransportError("IMMUTABLE_STAGE_VALIDATION_RESULT_CHANGED")
    else:
        ledger.db.execute("BEGIN IMMEDIATE")
        try:
            ledger.db.execute(
                "UPDATE enrichment_cost_policies SET result_json=?,output_sha=? WHERE attempt_id=?",
                (canonical(result), p.digest(result), attempt),
            )
            cur = ledger.db.execute(
                "UPDATE attempts SET state='valid_candidate' WHERE id=? AND state=?",
                (
                    attempt,
                    (
                        "invalid_output"
                        if revalidation_policy is not None
                        else "usage_recorded"
                    ),
                ),
            )
            if cur.rowcount != 1:
                raise StageTransportError("USAGE_MUST_PRECEDE_STAGE_ACCEPTANCE")
            if revalidation_policy is not None:
                ledger.db.execute(
                    "INSERT INTO enrichment_validation_events VALUES(?,?,?,?,?,?,?)",
                    (
                        attempt,
                        "invalid_output",
                        "valid_candidate",
                        revalidation_policy,
                        response_sha,
                        p.digest(result),
                        time.time(),
                    ),
                )
            ledger.db.execute("COMMIT")
        except BaseException:
            ledger.db.execute("ROLLBACK")
            raise
    _write_once(output, result)
    response_sha = ledger.db.execute(
        "SELECT response_sha FROM attempts WHERE id=?", (attempt,)
    ).fetchone()[0]
    validation_event = ledger.db.execute(
        "SELECT policy_name FROM enrichment_validation_events WHERE attempt_id=? "
        "AND old_state='invalid_output' AND new_state='valid_candidate' ORDER BY rowid DESC LIMIT 1",
        (attempt,),
    ).fetchone()
    return {
        "provider": policy["provider"],
        "model": policy["model"],
        "attempt_id": attempt,
        "revalidation_policy": validation_event[0] if validation_event else None,
        "ledger_path": str(ledger_path),
        "packet_sha256": packet["packet_sha256"],
        "request_sha256": p.digest(descriptor["body"]),
        "response_sha256": response_sha,
        "actual_microusd": actual,
        "exact_nanousd": nano,
        "output_sha256": p.digest(result),
        "usage": (
            data["usageMetadata"] if policy["provider"] == "gemini" else data["usage"]
        ),
        "response_id": (
            data.get("responseId") if policy["provider"] == "gemini" else data.get("id")
        ),
        **(
            {
                "cost_basis": "gross_list_price_including_cached_input",
                "model_version": data["modelVersion"],
                "metered_input_tokens": data["usageMetadata"]["promptTokenCount"],
                "metered_output_tokens": data["usageMetadata"].get(
                    "candidatesTokenCount", 0
                )
                + data["usageMetadata"].get("thoughtsTokenCount", 0),
            }
            if policy["provider"] == "gemini"
            else {}
        ),
        "state": "valid_candidate",
        "pricing_policy_sha256": p.digest(policy),
        "batch_api": False,
        **(
            {
                "cost_basis": "gross_list_price_including_cached_input",
                "metered_input_tokens": data["usage"]["input_tokens"],
                "metered_output_tokens": data["usage"]["output_tokens"],
                "cache_write_pricing": _openai_price(data, policy)[1],
                "effective_input_nanousd_per_token": _rates(
                    policy, data["usage"]["input_tokens"]
                )[0],
                "effective_output_nanousd_per_token": _rates(
                    policy, data["usage"]["input_tokens"]
                )[1],
            }
            if policy["provider"] == "openai"
            else {}
        ),
    }


def dispatch(
    packet,
    descriptor,
    validate_callback,
    ledger_path,
    attempt_id,
    credentials_file,
    output_path,
    billing_policy,
):
    """Explicit paid dispatch; existing attempts never resend, even if complete."""
    packet, descriptor, policy = map(_snapshot, (packet, descriptor, billing_policy))
    amount = _validate(packet, descriptor, policy)
    if not isinstance(attempt_id, str) or not attempt_id:
        raise StageTransportError("ATTEMPT_ID_REQUIRED")
    with _locked_ledger(ledger_path) as (ledger, path):
        if Path(output_path).exists():
            raise StageTransportError("EXISTING_OUTPUT_REQUIRES_EXPLICIT_RECOVERY")
        # Credentials are resolved before intent, but never persisted or returned.
        credential = _key(credentials_file, descriptor["provider"])
        ledger.reserve(
            attempt_id, p.digest(descriptor["body"]), packet["packet_sha256"], amount
        )
        ledger.db.execute(
            "INSERT INTO enrichment_cost_policies(attempt_id,policy_json,policy_sha) VALUES(?,?,?)",
            (attempt_id, canonical(policy), p.digest(policy)),
        )
        ledger.intent(attempt_id)
        try:
            raw = send(descriptor, credential)
            if not isinstance(raw, bytes):
                raise StageTransportError("RAW_PROVIDER_BYTES_REQUIRED")
        except BaseException:
            ledger.db.execute("BEGIN IMMEDIATE")
            ledger.unknown(attempt_id)
            _halt(ledger, "STAGE_DELIVERY_UNKNOWN_RESERVATION_HELD")
            ledger.db.execute("COMMIT")
            raise StageTransportError(
                "STAGE_DELIVERY_UNKNOWN_RESERVATION_HELD"
            ) from None
        ledger.response(attempt_id, raw)
        return _complete(
            ledger,
            path,
            packet,
            descriptor,
            validate_callback,
            attempt_id,
            output_path,
            policy,
        )


def recover(
    packet,
    descriptor,
    validate_callback,
    ledger_path,
    attempt_id,
    output_path,
    billing_policy,
    revalidation_policy=None,
):
    """Recover durable bytes without HTTP/keys. Invalid output needs a named policy.

    The caller owns that deterministic normalization policy; the bridge changes no
    provider bytes or settlement. An explicit invalid-to-valid transition is
    appended to enrichment_validation_events in the same commit as acceptance.
    """
    packet, descriptor, policy = map(_snapshot, (packet, descriptor, billing_policy))
    _validate(packet, descriptor, policy)
    with _locked_ledger(ledger_path) as (ledger, path):
        return _complete(
            ledger,
            path,
            packet,
            descriptor,
            validate_callback,
            attempt_id,
            output_path,
            policy,
            revalidation_policy=revalidation_policy,
        )
