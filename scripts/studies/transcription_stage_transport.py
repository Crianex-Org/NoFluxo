"""Opt-in stage transport sharing the existing transcription campaign budget.

Nothing dispatches on import. Pricing/limits are caller-reviewed policy, never a live
pricing assertion. Jev/Voyage have no invented default prices. This runner serializes
its own calls per ledger; legacy runners must be stopped by the coordinator. It does
not establish a global lease across other tools. Direct stages do not use this bridge.
"""

from __future__ import annotations

from contextlib import closing, contextmanager
from datetime import date
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import sqlite3
import urllib.error
import urllib.request

import transcription_pilot as p

ENDPOINTS = {
    "claude": "https://api.anthropic.com/v1/messages",
    "jev": "https://api.typesafe.ai/v1/systemone",
    "voyage": "https://api.voyageai.com/v1/embeddings",
}
KEY_NAMES = {
    "claude": "ANTHROPIC_API_KEY",
    "jev": "TYPESAFE_API_KEY",
    "voyage": "VOYAGE_API_KEY",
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
    if not isinstance(body, dict) or body.get("model") != policy["model"]:
        raise StageTransportError("REQUEST_MODEL_MISMATCH")

    def forbidden(value):
        if isinstance(value, dict):
            return any(
                k in {"tools", "tool_choice", "mcp_servers", "cache_control"}
                or forbidden(v)
                for k, v in value.items()
            )
        return isinstance(value, list) and any(forbidden(v) for v in value)

    if forbidden(body):
        raise StageTransportError("TOOLS_AND_CACHE_NOT_ALLOWED")
    if provider == "claude":
        if (
            policy["model"] != CLAUDE_POLICY["model"]
            or policy["max_input_tokens"] != CLAUDE_POLICY["max_input_tokens"]
            or policy["input_nanousd_per_token"] != 2000
            or policy["output_nanousd_per_token"] != 10000
        ):
            raise StageTransportError("CLAUDE_POLICY_NOT_VERIFIED_PROFILE")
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
    return max(
        1,
        (
            policy["max_input_tokens"] * policy["input_nanousd_per_token"]
            + policy["max_output_tokens"] * policy["output_nanousd_per_token"]
            + 999
        )
        // 1000,
    )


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
            # A dispatch_intent left between calls is a crashed/unknown delivery,
            # because this bridge holds its lock for the entire call. Do not admit
            # fresh work around it. Legacy runners must not run concurrently.
            if ledger.db.execute(
                "SELECT 1 FROM attempts WHERE state IN ('dispatch_intent','unknown')"
            ).fetchone():
                ledger.db.execute("BEGIN IMMEDIATE")
                ledger.db.execute(
                    "UPDATE attempts SET state='unknown' WHERE state='dispatch_intent'"
                )
                _halt(ledger, "STAGE_ORPHANED_DISPATCH_RESERVATION_HELD")
                ledger.db.execute("COMMIT")
            yield ledger, path
        finally:
            ledger.db.close()
    finally:
        os.close(fd)


def _key(path, provider):
    found = []
    for line in Path(path).read_text().splitlines():
        match = re.fullmatch(
            r"\s*(?:export\s+)?" + KEY_NAMES[provider] + r"\s*=\s*(.*?)\s*", line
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
        usage = data["usage"]
        if not isinstance(usage, dict):
            raise ValueError()
        if policy["provider"] != "voyage" or "model" in data:
            if data.get("model") != policy["model"]:
                raise ValueError()
        if policy["provider"] == "voyage":
            inputs, outputs = usage["total_tokens"], 0
        else:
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
        nano = (
            inputs * policy["input_nanousd_per_token"]
            + outputs * policy["output_nanousd_per_token"]
        )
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
        if anomaly:
            _halt(ledger, "STAGE_PROVIDER_BOUND_VIOLATION")
        ledger.db.execute("COMMIT")
    except BaseException:
        ledger.db.execute("ROLLBACK")
        raise
    if anomaly:
        raise StageTransportError("STAGE_PROVIDER_BOUND_VIOLATION")
    return data, actual, nano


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
    ledger, ledger_path, packet, descriptor, callback, attempt, output, policy
):
    state = ledger.db.execute(
        "SELECT state,request_hash,packet_hash FROM attempts WHERE id=?", (attempt,)
    ).fetchone()
    if not state or state[1:] != (
        p.digest(descriptor["body"]),
        packet["packet_sha256"],
    ):
        raise StageTransportError("STAGE_ATTEMPT_BINDING_MISMATCH")
    if state[0] not in {"response_recorded", "usage_recorded", "valid_candidate"}:
        raise StageTransportError("STAGE_NOT_RECOVERABLE_WITHOUT_REDISPATCH")
    data, actual, nano = _account(ledger, attempt, policy)
    try:
        result = callback(_snapshot(data))
        if not isinstance(result, dict):
            raise ValueError()
        canonical(result)
    except Exception:
        if state[0] != "valid_candidate":
            ledger.finish(attempt, "invalid_output")
        raise StageTransportError("STAGE_VALIDATION_FAILED_COST_RECORDED") from None
    prior = ledger.db.execute(
        "SELECT result_json,output_sha FROM enrichment_cost_policies WHERE attempt_id=?",
        (attempt,),
    ).fetchone()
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
                "UPDATE attempts SET state='valid_candidate' WHERE id=? AND state='usage_recorded'",
                (attempt,),
            )
            if cur.rowcount != 1:
                raise StageTransportError("USAGE_MUST_PRECEDE_STAGE_ACCEPTANCE")
            ledger.db.execute("COMMIT")
        except BaseException:
            ledger.db.execute("ROLLBACK")
            raise
    _write_once(output, result)
    response_sha = ledger.db.execute(
        "SELECT response_sha FROM attempts WHERE id=?", (attempt,)
    ).fetchone()[0]
    return {
        "provider": policy["provider"],
        "model": policy["model"],
        "attempt_id": attempt,
        "ledger_path": str(ledger_path),
        "packet_sha256": packet["packet_sha256"],
        "request_sha256": p.digest(descriptor["body"]),
        "response_sha256": response_sha,
        "actual_microusd": actual,
        "exact_nanousd": nano,
        "output_sha256": p.digest(result),
        "usage": data["usage"],
        "response_id": data.get("id"),
        "state": "valid_candidate",
        "pricing_policy_sha256": p.digest(policy),
        "batch_api": False,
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
):
    """Explicit local recovery from durable bytes. Never reads keys or sends HTTP."""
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
        )
