#!/usr/bin/env python3
"""Text-only, synchronous Anthropic runner for the 2026-10-19 Cálculo campaign.

No SDK retries. One fixed, private, process-locked ledger across all CLI runs.
Default is estimate only; --execute sends one paid request. Completed requests
resume by exact canonical request hash, without a second provider call. Unknown
outcomes keep their full reservation and cannot be retried by this runner.
Prices verified 2026-10-19 at https://platform.claude.com/docs/en/about-claude/pricing
and https://platform.claude.com/docs/en/models/sonnet-5-5/overview .
These are API usage estimates before taxes; they do not meter other processes
using the same key. Do not remove/reset the task ledger during this campaign.
"""
import argparse
from contextlib import contextmanager
import fcntl
import hashlib
import json
import os
import re
from pathlib import Path
import sys
import time
import urllib.error
import urllib.request
import uuid

ROOT = Path(__file__).resolve().parents[2]
STATE = Path("/private/tmp/nofluxo-calculo-course-api-20261019")
ENDPOINT = "https://api.anthropic.com/v1/messages"
CEILING_NANOUSD = 45_000_000_000
# USD per million tokens; dateless 4.6+ IDs are pinned model snapshots.
PRICES = {
    "claude-sonnet-5-5": (2, 10, 2.5, 4, 0.1),
    "claude-sonnet-4-6": (3, 15, 3.75, 6, 0.3),
}
PRICE_SOURCE = "https://platform.claude.com/docs/en/about-claude/pricing"


class SafeError(Exception):
    """Only authored, credential-free messages may reach the CLI."""


def canonical(value):
    return json.dumps(
        value,
        ensure_ascii=False,
        sort_keys=True,
        separators=(",", ":"),
        allow_nan=False,
    ).encode("utf-8")


def sha(value):
    return hashlib.sha256(canonical(value)).hexdigest()


def atomic_json(path, value):
    path = Path(path)
    if path.is_symlink():
        raise SafeError("Refusing symlink output")
    temporary = path.with_name("." + path.name + "." + uuid.uuid4().hex)
    fd = os.open(temporary, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
    try:
        with os.fdopen(fd, "wb") as stream:
            stream.write(canonical(value) + b"\n")
            stream.flush()
            os.fsync(stream.fileno())
        os.replace(temporary, path)
        # Persist directory entry as well as file contents before sending a POST.
        directory = os.open(path.parent, os.O_RDONLY)
        try:
            os.fsync(directory)
        finally:
            os.close(directory)
    finally:
        if temporary.exists():
            temporary.unlink()


def text_content(value):
    if isinstance(value, str):
        if not value.strip():
            raise SafeError("Empty text input")
        return
    if not isinstance(value, list) or not 1 <= len(value) <= 64:
        raise SafeError("Only bounded text blocks are supported")
    for block in value:
        if not isinstance(block, dict) or set(block) - {
            "type",
            "text",
            "cache_control",
        }:
            raise SafeError("Only text blocks are supported; no media or tools")
        if block.get("type") != "text" or not isinstance(block.get("text"), str):
            raise SafeError("Only text blocks are supported; no media or tools")
        if "cache_control" in block:
            cache_control(block["cache_control"])


def cache_control(value):
    if (
        not isinstance(value, dict)
        or set(value) - {"type", "ttl"}
        or value.get("type") != "ephemeral"
        or value.get("ttl", "5m") not in ("5m", "1h")
    ):
        raise SafeError("Unsupported cache configuration")


def validate_output_schema(schema, depth=0):
    """Bound the documented JSON-schema subset; external references are forbidden."""
    if not isinstance(schema, dict) or depth > 24:
        raise SafeError("Output schema must be a bounded object schema")
    allowed = {
        "type",
        "properties",
        "items",
        "required",
        "additionalProperties",
        "enum",
        "const",
        "anyOf",
        "allOf",
        "$ref",
        "$defs",
        "definitions",
        "description",
        "title",
        "default",
        "format",
        "minItems",
    }
    if set(schema) - allowed:
        raise SafeError(
            "Unsupported output schema constraints; maxItems and numeric/string bounds are not supported"
        )
    if "$ref" in schema and (
        not isinstance(schema["$ref"], str) or not schema["$ref"].startswith("#/")
    ):
        raise SafeError("External schema references are forbidden")
    if "minItems" in schema and (
        type(schema["minItems"]) is not int or schema["minItems"] not in (0, 1)
    ):
        raise SafeError(
            "Anthropic schema minItems only supports 0 or 1; use required named properties for exact counts"
        )
    kinds = schema.get("type", [])
    if isinstance(kinds, str):
        kinds = [kinds]
    if not isinstance(kinds, list) or any(
        k not in ("object", "array", "string", "integer", "number", "boolean", "null")
        for k in kinds
    ):
        raise SafeError("Unsupported JSON schema type")
    if ("object" in kinds or "properties" in schema) and schema.get(
        "additionalProperties"
    ) is not False:
        raise SafeError("Structured output objects require additionalProperties:false")
    if "required" in schema and (
        not isinstance(schema["required"], list)
        or any(not isinstance(x, str) for x in schema["required"])
    ):
        raise SafeError("Output schema required must be a list of strings")
    for field in ("properties", "$defs", "definitions"):
        if field in schema:
            children = schema[field]
            if not isinstance(children, dict) or len(children) > 256:
                raise SafeError("Output schema property map must be bounded")
            for child in children.values():
                validate_output_schema(child, depth + 1)
    if "items" in schema:
        validate_output_schema(schema["items"], depth + 1)
    for field in ("anyOf", "allOf"):
        if field in schema:
            children = schema[field]
            if not isinstance(children, list) or not 1 <= len(children) <= 64:
                raise SafeError("Output schema union must be bounded")
            for child in children:
                validate_output_schema(child, depth + 1)


def validate_request(request):
    allowed = {
        "model",
        "max_tokens",
        "system",
        "messages",
        "thinking",
        "output_config",
        "cache_control",
        "stop_sequences",
    }
    if not isinstance(request, dict) or set(request) - allowed:
        raise SafeError(
            "Unsupported request fields: only standard text Messages requests"
        )
    if request.get("model") not in PRICES:
        raise SafeError("Unknown or unpriced model; request refused")
    tokens = request.get("max_tokens")
    if type(tokens) is not int or not 1 <= tokens <= 64000:
        raise SafeError("max_tokens must be an integer from 1 to 64000")
    if "system" in request:
        text_content(request["system"])
    messages = request.get("messages")
    if not isinstance(messages, list) or not 1 <= len(messages) <= 64:
        raise SafeError("One to 64 text messages are required")
    for message in messages:
        if (
            not isinstance(message, dict)
            or set(message) != {"role", "content"}
            or message["role"] not in ("user", "assistant")
        ):
            raise SafeError("Unsupported message fields or role")
        text_content(message["content"])
    if "cache_control" in request:
        cache_control(request["cache_control"])
    if "thinking" in request:
        value = request["thinking"]
        allowed_thinking = [
            {"type": "adaptive"},
            {"type": "adaptive", "display": "omitted"},
        ]
        if request["model"] == "claude-sonnet-5-5":
            allowed_thinking.append({"type": "between_tools"})
        else:
            allowed_thinking.append({"type": "disabled"})
        manual = (
            request["model"] == "claude-sonnet-4-6"
            and isinstance(value, dict)
            and set(value) == {"type", "budget_tokens"}
            and value.get("type") == "enabled"
        )
        if manual:
            budget = value["budget_tokens"]
            if (
                type(budget) is not int
                or not 1024 <= budget <= 8192
                or budget >= tokens
            ):
                raise SafeError(
                    "Sonnet4.6 manual thinking budget must be integer 1024..8192 and less than max_tokens"
                )
        elif value not in allowed_thinking:
            raise SafeError(
                "Unsupported thinking mode: manual budgets only on Sonnet4.6; Sonnet5.5 uses between_tools, not disabled"
            )
    if "output_config" in request:
        value = request["output_config"]
        if (
            not isinstance(value, dict)
            or not value
            or set(value) - {"effort", "format"}
        ):
            raise SafeError("Only output effort and JSON schema format supported")
        if "effort" in value and value["effort"] not in ("low", "medium", "high"):
            raise SafeError("Only low/medium/high output effort supported")
        if "format" in value:
            fmt = value["format"]
            if (
                not isinstance(fmt, dict)
                or set(fmt) != {"type", "schema"}
                or fmt["type"] != "json_schema"
            ):
                raise SafeError("Only explicit json_schema output format supported")
            if len(canonical(fmt["schema"])) > 100000:
                raise SafeError("Output schema too large")
            validate_output_schema(fmt["schema"])
    stops = request.get("stop_sequences", [])
    if (
        not isinstance(stops, list)
        or len(stops) > 8
        or any(not isinstance(x, str) or len(x) > 256 for x in stops)
    ):
        raise SafeError("Unsupported stop sequences")
    blocks = sum(
        len(m["content"]) if isinstance(m["content"], list) else 1 for m in messages
    )
    system = request.get("system", "")
    blocks += len(system) if isinstance(system, list) else 1
    if blocks > 128:
        raise SafeError("At most 128 text blocks supported")
    # Serialized UTF-8 bytes bound raw text tokens conservatively; 8192 covers
    # message/block special-token overhead for the strictly bounded text shape.
    # Always reserve maximum (1h) cache-write pricing, even without caching.
    input_upper = len(canonical(request)) + 8192
    if input_upper > 900000:
        raise SafeError("Request too large for conservative text accounting")
    price = PRICES[request["model"]]
    return int(input_upper * price[3] * 1000 + tokens * price[1] * 1000)


def nonnegative_int(value):
    if type(value) is not int or value < 0:
        raise SafeError("Invalid or missing provider usage; reservation retained")
    return value


def actual_cost(model, usage):
    if not isinstance(usage, dict):
        raise SafeError("Invalid or missing provider usage; reservation retained")
    prices = PRICES[model]
    tokens = [
        nonnegative_int(usage.get("input_tokens")),
        nonnegative_int(usage.get("output_tokens")),
        nonnegative_int(usage.get("cache_creation_input_tokens", 0)),
        nonnegative_int(usage.get("cache_read_input_tokens", 0)),
    ]
    server_tools = usage.get("server_tool_use", {})
    if server_tools and any(server_tools.values()):
        raise SafeError("Unexpected billable server tools; reservation retained")
    creation = usage.get("cache_creation")
    if creation is not None:
        five = nonnegative_int(creation.get("ephemeral_5m_input_tokens", 0))
        hour = nonnegative_int(creation.get("ephemeral_1h_input_tokens", 0))
        if five + hour != tokens[2]:
            raise SafeError("Cache usage mismatch; reservation retained")
        cache_nano = int((five * prices[2] + hour * prices[3]) * 1000)
    else:
        # Older response shapes omit duration. Charge maximum, never assume 5m.
        cache_nano = int(tokens[2] * prices[3] * 1000)
    return (
        int(
            (tokens[0] * prices[0] + tokens[1] * prices[1] + tokens[3] * prices[4])
            * 1000
        )
        + cache_nano
    )


class Ledger:
    def __init__(self, state=STATE):
        self.state = Path(state)
        if self.state.is_symlink():
            raise SafeError("Refusing symlink state directory")
        self.state.mkdir(mode=0o700, parents=True, exist_ok=True)
        os.chmod(self.state, 0o700)
        self.path = self.state / "ledger.json"

    @contextmanager
    def locked(self):
        lock_path = self.state / "ledger.lock"
        fd = os.open(lock_path, os.O_RDWR | os.O_CREAT | os.O_NOFOLLOW, 0o600)
        with os.fdopen(fd, "r+") as lock:
            fcntl.flock(lock, fcntl.LOCK_EX)
            if self.path.exists():
                if self.path.is_symlink():
                    raise SafeError("Refusing symlink ledger")
                data = json.loads(self.path.read_text())
                if (
                    data.get("campaign") != "calculo-course-20261019"
                    or data.get("ceiling_nanousd") != CEILING_NANOUSD
                    or not isinstance(data.get("requests"), dict)
                ):
                    raise SafeError("Invalid campaign ledger; no request sent")
            else:
                data = {
                    "campaign": "calculo-course-20261019",
                    "ceiling_nanousd": CEILING_NANOUSD,
                    "requests": {},
                }
            for identity, entry in data["requests"].items():
                if (
                    len(identity) != 64
                    or not isinstance(entry, dict)
                    or entry.get("status")
                    not in (
                        "reserved",
                        "completed",
                        "truncated",
                        "uncertain",
                        "http_error_held",
                        "invalid_response_held",
                    )
                    or type(entry.get("reserved_nanousd")) is not int
                    or entry["reserved_nanousd"] <= 0
                    or type(entry.get("actual_nanousd", 0)) is not int
                    or not 0
                    <= entry.get("actual_nanousd", 0)
                    <= entry["reserved_nanousd"]
                    or (
                        entry["status"] in ("completed", "truncated")
                        and "actual_nanousd" not in entry
                    )
                ):
                    raise SafeError("Corrupt budget entry; no request sent")
            yield data

    def summary(self, data=None):
        if data is None:
            with self.locked() as current:
                return self.summary(current)
        entries = data["requests"].values()
        actual = sum(e.get("actual_nanousd", 0) for e in entries)
        held = sum(
            e["reserved_nanousd"]
            for e in data["requests"].values()
            if e["status"] not in ("completed", "truncated")
        )
        return {
            "ceiling_usd": CEILING_NANOUSD / 1e9,
            "actual_estimated_usd": actual / 1e9,
            "held_reservations_usd": held / 1e9,
            "committed_usd": (actual + held) / 1e9,
            "remaining_usd": (CEILING_NANOUSD - actual - held) / 1e9,
            "requests": len(data["requests"]),
        }

    def reserve(self, request, label):
        amount = validate_request(request)
        identity = sha(request)
        with self.locked() as data:
            prior = data["requests"].get(identity)
            if prior:
                if prior["status"] in ("completed", "truncated"):
                    receipt = json.loads(
                        (self.state / (identity + ".response.json")).read_text()
                    )
                    if sha(receipt) != prior["response_sha256"]:
                        raise SafeError("Stored response checksum mismatch")
                    return identity, receipt
                raise SafeError(
                    "Prior request is pending or uncertain; no automatic retry"
                )
            committed = sum(
                e.get("actual_nanousd", e["reserved_nanousd"])
                for e in data["requests"].values()
            )
            if committed + amount > CEILING_NANOUSD:
                raise SafeError(
                    "US$45 campaign ceiling would be exceeded; no request sent"
                )
            data["requests"][identity] = {
                "label": label,
                "model": request["model"],
                "request_sha256": identity,
                "reserved_nanousd": amount,
                "status": "reserved",
                "created_unix": time.time(),
                "price_source": PRICE_SOURCE,
                "price_verified_date": "2026-10-19",
            }
            atomic_json(self.path, data)
        return identity, None

    def mark(self, identity, **changes):
        with self.locked() as data:
            data["requests"][identity].update(changes)
            atomic_json(self.path, data)


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def api_key():
    # Parse one key assignment as inert text; never source a shell env file.
    path = ROOT / ".env.production"
    found = {}
    for raw in path.read_text().splitlines():
        line = raw.strip().removeprefix("export ")
        if "=" not in line or line.startswith("#"):
            continue
        name, value = line.split("=", 1)
        if name.strip() in ("ANTHROPIC_API_KEY", "CLAUDE_API_KEY"):
            value = value.strip()
            if value[:1] in ('"', "'") and value[-1:] == value[:1]:
                value = value[1:-1]
            else:
                value = value.split(" #", 1)[0].strip()
            found[name.strip()] = value
    key = found.get("ANTHROPIC_API_KEY") or found.get("CLAUDE_API_KEY")
    if not key or "\n" in key or "\r" in key:
        raise SafeError("Anthropic key missing or invalid in root .env.production")
    return key


def sanitized_rate_limits(headers, key):
    """Allowlist only rate-limit metadata; never retain general HTTP headers."""
    names = {"retry-after"}
    for resource in ("requests", "input-tokens", "output-tokens", "tokens"):
        for field in ("limit", "remaining", "reset"):
            names.add("anthropic-ratelimit-" + resource + "-" + field)
    result = {}
    for name in sorted(names):
        value = headers.get(name) if headers is not None else None
        if value is None:
            continue
        value = str(value)
        if key in value:
            continue
        if re.fullmatch(r"[0-9A-Za-z:+., /_-]{1,128}", value):
            result[name] = value
    return result


def sanitized_http_error(error, key):
    """Keep only bounded API error type/message; never headers, keys or raw body."""
    fallback = {"type": "unparsed_http_error", "message": "Provider error body omitted"}
    try:
        body = json.loads(error.read(65536))
        detail = body.get("error", {})
        kind = detail.get("type", "unknown_error")
        allowed = (
            "invalid_request_error",
            "authentication_error",
            "permission_error",
            "not_found_error",
            "request_too_large",
            "rate_limit_error",
            "api_error",
            "overloaded_error",
        )
        if kind not in allowed:
            kind = "unknown_error"
        message = detail.get("message", "")
        if not isinstance(message, str):
            return fallback
        message = message.replace(key, "[REDACTED]")
        message = re.sub(r"sk-ant-[A-Za-z0-9_-]+", "[REDACTED]", message)
        message = "".join(c for c in message if c.isprintable())[:1000]
        return {"type": kind, "message": message}
    except Exception:
        return fallback


def execute(request, output, label="", ledger=None, transport=None, key=None):
    ledger = ledger or Ledger()
    output = Path(output)
    if not output.parent.is_dir() or output.is_symlink():
        raise SafeError("Output parent must exist and output cannot be a symlink")
    key = key or api_key()
    identity, cached = ledger.reserve(request, label)
    reused = cached is not None
    with ledger.locked() as data:
        rate_limits = data["requests"][identity].get("rate_limits", {})
    if cached is None:
        transport = transport or urllib.request.build_opener(NoRedirect()).open
        req = urllib.request.Request(
            ENDPOINT,
            data=canonical(request),
            method="POST",
            headers={
                "x-api-key": key,
                "anthropic-version": "2023-06-01",
                "content-type": "application/json",
            },
        )
        start = time.monotonic()
        try:
            with transport(req, timeout=900) as response:
                rate_limits = sanitized_rate_limits(
                    getattr(response, "headers", {}), key
                )
                cached = json.loads(response.read())
        except urllib.error.HTTPError as error:
            detail = sanitized_http_error(error, key)
            rate_limits = sanitized_rate_limits(error.headers, key)
            ledger.mark(
                identity,
                status="http_error_held",
                http_status=error.code,
                provider_error=detail,
                rate_limits=rate_limits,
            )
            atomic_json(
                output.with_name(output.name + ".report.json"),
                {
                    "request_sha256": identity,
                    "status": "http_error_held",
                    "http_status": error.code,
                    "provider_error": detail,
                    "rate_limits": rate_limits,
                    **ledger.summary(),
                },
            )
            raise SafeError(
                "Provider HTTP "
                + str(error.code)
                + ": "
                + detail["type"]
                + ": "
                + detail["message"]
                + "; reservation held, no retry"
            ) from None
        except Exception:
            ledger.mark(
                identity, status="uncertain", error="transport_or_response_error"
            )
            raise SafeError(
                "Uncertain provider outcome; reservation held, no retry"
            ) from None
        # Preserve full response before validation; no secret-bearing HTTP bodies
        # are ever logged. Only a successful Messages payload is stored here.
        atomic_json(ledger.state / (identity + ".response.json"), cached)
        try:
            if (
                cached.get("type") != "message"
                or cached.get("model") != request["model"]
            ):
                raise SafeError("Unexpected provider model/type; reservation held")
            cost = actual_cost(request["model"], cached.get("usage"))
            if cost > validate_request(request):
                raise SafeError(
                    "Provider usage exceeded reservation; manual reconciliation required"
                )
            if cached.get("stop_reason") not in (
                "end_turn",
                "stop_sequence",
                "max_tokens",
            ):
                raise SafeError("Unexpected stop reason; reservation held")
            if not isinstance(cached.get("content"), list):
                raise SafeError("Missing provider content; reservation held")
        except Exception:
            ledger.mark(
                identity, status="invalid_response_held", response_sha256=sha(cached)
            )
            raise SafeError(
                "Provider response failed accounting/shape checks; reservation held, no retry"
            ) from None
        ledger.mark(
            identity,
            status=(
                "truncated" if cached["stop_reason"] == "max_tokens" else "completed"
            ),
            actual_nanousd=cost,
            usage=cached["usage"],
            rate_limits=rate_limits,
            response_sha256=sha(cached),
            provider_message_id=cached.get("id"),
            duration_seconds=round(time.monotonic() - start, 3),
        )
    # An exact rerun can recover output even after a crash following ledger commit.
    atomic_json(output, cached)
    report = {
        "request_sha256": identity,
        "model": request["model"],
        "reused": reused,
        "stop_reason": cached["stop_reason"],
        "usage": cached["usage"],
        "response_sha256": sha(cached),
        "rate_limits": rate_limits,
        "output": str(output),
        **ledger.summary(),
    }
    atomic_json(output.with_name(output.name + ".report.json"), report)
    if cached["stop_reason"] == "max_tokens":
        raise SafeError(
            "Output truncated at max_tokens; full partial response and cost saved; no retry"
        )
    return report


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", type=Path)
    parser.add_argument("--output", type=Path)
    parser.add_argument("--label", default="")
    parser.add_argument("--execute", action="store_true")
    parser.add_argument("--status", action="store_true")
    args = parser.parse_args()
    try:
        if args.status:
            print(json.dumps(Ledger().summary(), sort_keys=True))
            return 0
        if not args.input:
            raise SafeError("--input is required")
        request = json.loads(args.input.read_text())
        reservation = validate_request(request)
        if not args.execute:
            print(
                json.dumps(
                    {
                        "request_sha256": sha(request),
                        "reservation_upper_usd": reservation / 1e9,
                        "no_network_request": True,
                        **Ledger().summary(),
                    },
                    sort_keys=True,
                )
            )
            return 0
        if not args.output:
            raise SafeError("--output is required with --execute")
        print(json.dumps(execute(request, args.output, args.label), sort_keys=True))
        return 0
    except SafeError as error:
        print(str(error), file=sys.stderr)
        return 2
    except Exception:
        print(
            "Local runner failure; inspect private ledger before retrying",
            file=sys.stderr,
        )
        return 2


if __name__ == "__main__":
    sys.exit(main())
