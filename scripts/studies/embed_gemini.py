#!/usr/bin/env python3
"""Gemini-only editorial embedding benchmark with a fixed cumulative US$0.50 cap.

No database access. Preflight is offline and does not read credentials. All runs,
models and output directories share one fixed private reservation ledger/lock.
Any failed, interrupted or ambiguous request blocks future Gemini calls. There
are no automatic retries, redirects, countTokens calls or ledger-reset flags.
"""
import argparse
import fcntl
import json
import math
import os
import re
import stat
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

import embed_retrieval as common

ROOT = common.ROOT
RECEIPTS_DIR = Path("/private/tmp/nofluxo-retrieval/gemini-receipts")
CAP_USD = 0.50
WINDOW_SECONDS = 60
MAX_WINDOW_INPUTS = 90
MAX_WINDOW_TOKENS = 25_000
MODELS = {
    "gemini-embedding-001": {
        "dimension": 768,
        "derived": (512, 768),
        "context": 2048,
        "price": 0.15,
    },
    "gemini-embedding-2": {
        "dimension": 1024,
        "derived": (512, 768, 1024),
        "context": 8192,
        "price": 0.20,
    },
}
BASE_URL = "https://generativelanguage.googleapis.com/v1beta/models/"
PROMPTS = {"query": "task: search result | query: ", "document": "title: none | text: "}
SafeError = common.SafeError
TRANSPORT_CONTRACT_VERSION = "gemini-rest-v3-001-mirror-2-singleton"


class ResponseValidationError(SafeError):
    def __init__(self, code):
        super().__init__(code)
        self.code = code


def load_key():
    """Select Google only; never print any .env contents or exception details."""
    path = ROOT / ".env.local"
    info = path.lstat()
    if (
        not stat.S_ISREG(info.st_mode)
        or stat.S_IMODE(info.st_mode) != 0o600
        or info.st_uid != os.getuid()
    ):
        raise SafeError("Credential file must be an owned regular file with mode 0600")
    ignored = subprocess.run(
        ["git", "check-ignore", "-q", ".env.local"],
        cwd=ROOT,
        capture_output=True,
        check=False,
    )
    if ignored.returncode != 0:
        raise SafeError("Credential file is not Git ignored")
    values = {}
    for line in path.read_text().splitlines():
        line = line.strip()
        if not line or line.startswith("#"):
            continue
        name, separator, value = line.partition("=")
        if (
            not separator
            or name not in ("GOOGLE_API_KEY", "VOYAGE_API_KEY")
            or name in values
        ):
            raise SafeError("Unexpected or duplicated credential field")
        value = value.strip()
        if len(value) >= 2 and value[0] == value[-1] and value[0] in ('"', "'"):
            value = value[1:-1]
        if not value or any(character.isspace() for character in value):
            raise SafeError("Invalid credential encoding")
        values[name] = value
    if "GOOGLE_API_KEY" not in values:
        raise SafeError("Google credential is missing")
    return values["GOOGLE_API_KEY"]


def bundle(model, kind, batch):
    if model not in MODELS or kind not in ("document", "query"):
        raise SafeError("Unsupported model or input type")
    if model == "gemini-embedding-2" and len(batch) != 1:
        raise SafeError("Gemini Embedding 2 supports singleton embedContent only")
    if (
        not batch
        or len(batch) > 32
        or len({identity for identity, _ in batch}) != len(batch)
    ):
        raise SafeError("Invalid or oversized embedding batch")
    config = MODELS[model]
    requests, upper = [], 0
    for _, text in batch:
        if not isinstance(text, str) or not text.strip():
            raise SafeError("Empty embedding input")
        actual_text = PROMPTS[kind] + text if model == "gemini-embedding-2" else text
        token_bound = len(actual_text.encode("utf-8")) + 128
        if token_bound > config["context"]:
            raise SafeError(
                "Conservative input bound exceeds context; truncation refused"
            )
        upper += token_bound
        settings = {"outputDimensionality": config["dimension"], "autoTruncate": False}
        if model == "gemini-embedding-001":
            settings["taskType"] = (
                "RETRIEVAL_DOCUMENT" if kind == "document" else "RETRIEVAL_QUERY"
            )
        request = {
            "model": "models/" + model,
            "content": {"parts": [{"text": actual_text}]},
            "embedContentConfig": settings,
        }
        # Deprecated top-level fields remain in the official REST contract.
        # Mirror them for the older 001 serving parser; values agree exactly.
        if model == "gemini-embedding-001":
            request["taskType"] = settings["taskType"]
            request["outputDimensionality"] = settings["outputDimensionality"]
        requests.append(request)
    single = len(requests) == 1
    payload = requests[0] if single else {"requests": requests}
    endpoint = BASE_URL + model + (":embedContent" if single else ":batchEmbedContents")
    identity = common.digest(
        {
            "endpoint": endpoint,
            "payload": payload,
            "ids": [identity for identity, _ in batch],
        }
    )
    return payload, endpoint, identity, upper


def read_ledger():
    path = RECEIPTS_DIR / "budget-ledger.json"
    if not path.exists():
        if list(RECEIPTS_DIR.glob("request-*.json")):
            raise SafeError(
                "Receipts lack the shared reservation ledger; manual reconciliation required"
            )
        return {
            "reserved_usd": 0.0,
            "actual_estimated_usd": 0.0,
            "requests": 0,
            "cap_usd": CAP_USD,
        }
    ledger = common.read_json(path)
    reserved = ledger.get("reserved_usd")
    if (
        isinstance(reserved, bool)
        or not isinstance(reserved, (int, float))
        or not math.isfinite(reserved)
        or not 0 <= reserved <= CAP_USD
    ):
        raise SafeError("Invalid shared reservation ledger")
    if ledger.get("cap_usd") != CAP_USD:
        raise SafeError("Unexpected shared budget cap")
    return ledger


def global_fence():
    ledger = read_ledger()
    completed_costs = []
    for path in RECEIPTS_DIR.glob("request-*.json"):
        receipt = common.read_json(path)
        state = receipt.get("state")
        if state in ("reconciled_invalid_response", "reconciled_rate_limit"):
            expected_status = 200 if state == "reconciled_invalid_response" else 429
            expected_original = (
                "invalid_provider_response"
                if state == "reconciled_invalid_response"
                else "failed_http"
            )
            # Written explicitly by the parent/operator under the user-authorized
            # benchmark; this is transport reconciliation, not content validation.
            # No command or transport path automatically reconciles a failure.
            if (
                receipt.get("http_status") != expected_status
                or receipt.get("original_state") != expected_original
                or receipt.get("original_request_sha256")
                != path.stem.removeprefix("request-")
                or receipt.get("manually_reconciled") is not True
                or not isinstance(receipt.get("reconciliation_note"), str)
                or not receipt["reconciliation_note"].strip()
                or (
                    state == "reconciled_invalid_response"
                    and not isinstance(receipt.get("validation_failure"), dict)
                )
                or receipt.get("gross_estimated_usd") != receipt.get("reservation_usd")
            ):
                raise SafeError("Invalid manual response reconciliation")
        elif state != "completed":
            raise SafeError(
                "Unreconciled Gemini request; no further provider calls allowed"
            )
        cost = receipt.get("gross_estimated_usd")
        if (
            isinstance(cost, bool)
            or not isinstance(cost, (int, float))
            or not math.isfinite(cost)
            or cost < 0
        ):
            raise SafeError("Invalid completed receipt cost")
        completed_costs.append(cost)
    actual = math.fsum(completed_costs)
    if ledger["actual_estimated_usd"] != actual:
        ledger["actual_estimated_usd"] = actual
        common.private_write(RECEIPTS_DIR / "budget-ledger.json", ledger)
    return ledger


def checked_vector(values, dimension):
    if (
        not isinstance(values, list)
        or len(values) != dimension
        or any(
            isinstance(value, bool)
            or not isinstance(value, (int, float))
            or not math.isfinite(value)
            for value in values
        )
    ):
        raise SafeError("Provider vector has invalid values or dimension")
    # Avoid squaring overflow on finite but unexpectedly large provider values.
    norm = math.hypot(*values)
    if not math.isfinite(norm) or norm == 0:
        raise SafeError("Provider vector norm is zero or nonfinite")
    return [value / norm for value in values]


def safe_response_diagnostics(result):
    """Whitelist types/counts/dimensions only: no text, values, headers or unknown keys."""
    details = {"response_type": type(result).__name__}
    if not isinstance(result, dict):
        return details
    details["top_level_key_count"] = len(result)
    for field in ("embedding", "embeddings", "usageMetadata"):
        details[field + "_present"] = field in result
        details[field + "_type"] = type(result.get(field)).__name__
    records = result.get("embeddings")
    if not isinstance(records, list):
        records = [result["embedding"]] if "embedding" in result else []
    details["reported_count"] = len(records)
    details["reported_dimensions"] = [
        (
            len(record["values"])
            if isinstance(record, dict) and isinstance(record.get("values"), list)
            else None
        )
        for record in records[:32]
    ]
    usage = result.get("usageMetadata")
    if isinstance(usage, dict):
        tokens = usage.get("promptTokenCount")
        details["usage_token_type"] = type(tokens).__name__
        if (
            isinstance(tokens, int)
            and not isinstance(tokens, bool)
            and 0 <= tokens <= 1_000_000_000
        ):
            details["reported_tokens"] = tokens
    return details


def validate_response(result, batch, model, upper):
    if not isinstance(result, dict):
        raise ResponseValidationError("invalid_response_type")
    field = "embedding" if len(batch) == 1 else "embeddings"
    if field not in result:
        raise ResponseValidationError("missing_embedding_field")
    records = [result[field]] if len(batch) == 1 else result[field]
    if not isinstance(records, list) or len(records) != len(batch):
        raise ResponseValidationError("wrong_embedding_count")
    vectors = {}
    for (identity, _), record in zip(batch, records):
        if not isinstance(record, dict) or not isinstance(record.get("values"), list):
            raise ResponseValidationError("invalid_vector_type")
        values = record["values"]
        if len(values) != MODELS[model]["dimension"]:
            raise ResponseValidationError("wrong_dimension")
        if any(
            isinstance(value, bool)
            or not isinstance(value, (int, float))
            or not math.isfinite(value)
            for value in values
        ):
            raise ResponseValidationError("invalid_numeric_value")
        try:
            vectors[identity] = checked_vector(values, MODELS[model]["dimension"])
        except SafeError:
            raise ResponseValidationError("invalid_vector_norm") from None
    usage = result.get("usageMetadata")
    if usage is not None and not isinstance(usage, dict):
        raise ResponseValidationError("invalid_usage_type")
    reported = usage.get("promptTokenCount") if usage is not None else None
    if reported is not None:
        if isinstance(reported, bool) or not isinstance(reported, int) or reported < 0:
            raise ResponseValidationError("invalid_usage_tokens")
        if reported > upper:
            raise ResponseValidationError("usage_exceeds_reserved_bound")
    return vectors, reported


def safe_http_diagnostics(error):
    """Discard messages/headers: retain only known numeric quota/retry facts."""
    diagnostics = {"response_parseable": False}
    try:
        body = json.loads(error.read(262_144))
        details = body.get("error", {}).get("details", [])
        if not isinstance(details, list):
            return diagnostics
        diagnostics["response_parseable"] = True
        quotas = []
        violations = 0
        for detail in details:
            if not isinstance(detail, dict):
                continue
            if detail.get("@type") == "type.googleapis.com/google.rpc.QuotaFailure":
                rows = detail.get("violations", [])
                if isinstance(rows, list):
                    violations += len(rows)
                    for row in rows[:32]:
                        value = row.get("quotaValue") if isinstance(row, dict) else None
                        if (
                            isinstance(value, int)
                            and not isinstance(value, bool)
                            and 0 <= value <= 1_000_000_000_000
                        ):
                            quotas.append(value)
                        elif isinstance(value, str) and re.fullmatch(
                            r"[0-9]{1,12}", value
                        ):
                            quotas.append(int(value))
            elif detail.get("@type") == "type.googleapis.com/google.rpc.RetryInfo":
                delay = detail.get("retryDelay")
                if isinstance(delay, str) and re.fullmatch(
                    r"[0-9]{1,6}(?:\.[0-9]{1,9})?s", delay
                ):
                    seconds = float(delay[:-1])
                    if seconds <= 86400:
                        diagnostics["retry_delay_seconds"] = seconds
        diagnostics["quota_violation_count"] = violations
        diagnostics["quota_values"] = quotas
    except Exception:
        pass
    return diagnostics


def pace_batch(input_count, tokens):
    """Shared lock is held throughout admission/wait/persist/send by run()."""
    if input_count > MAX_WINDOW_INPUTS or tokens > MAX_WINDOW_TOKENS:
        raise SafeError("Batch exceeds pacing window; split before admission")
    announced = False
    begin = time.perf_counter()
    while True:
        now = time.time()
        active = []
        for path in RECEIPTS_DIR.glob("request-*.json"):
            row = common.read_json(path)
            timestamp = row.get("started_at", path.stat().st_mtime)
            if (
                isinstance(timestamp, bool)
                or not isinstance(timestamp, (int, float))
                or not math.isfinite(timestamp)
                or timestamp > now
            ):
                timestamp = now
            if now - timestamp >= WINDOW_SECONDS:
                continue
            count = row.get("batch_size", MAX_WINDOW_INPUTS)
            if isinstance(count, bool) or not isinstance(count, int) or count < 1:
                count = MAX_WINDOW_INPUTS
            bound = row.get("reserved_token_bound")
            if isinstance(bound, bool) or not isinstance(bound, int) or bound < 0:
                bound = math.ceil(
                    row.get("reservation_usd", 0)
                    * 1_000_000
                    / min(config["price"] for config in MODELS.values())
                )
            active.append((timestamp, count, bound))
        admitted = (
            sum(row[1] for row in active) + input_count <= MAX_WINDOW_INPUTS
            and sum(row[2] for row in active) + tokens <= MAX_WINDOW_TOKENS
        )
        if admitted:
            return time.perf_counter() - begin
        if not announced:
            print(
                "Gemini pacing: waiting for shared 60-second input/token window",
                flush=True,
            )
            announced = True
        # One-second sleeps keep the benchmark interruptible and progress observable.
        time.sleep(1)


def combine_split_receipts(model, kind, identity, parts, extra_cost=0):
    known_usage = all(part["reported_tokens"] is not None for part in parts)
    return {
        "state": "completed",
        "model": model,
        "input_type": kind,
        "dimension": MODELS[model]["dimension"],
        "vectors": {
            name: value for part in parts for name, value in part["vectors"].items()
        },
        "reported_tokens": (
            sum(part["reported_tokens"] for part in parts) if known_usage else None
        ),
        "reserved_token_bound": sum(part["reserved_token_bound"] for part in parts),
        "token_cost_basis": (
            "provider-reported" if known_usage else "conservative UTF-8 bound"
        ),
        "gross_estimated_usd": math.fsum(
            [extra_cost, *[part["gross_estimated_usd"] for part in parts]]
        ),
        "milliseconds": sum(part["milliseconds"] for part in parts),
        "batch_size": sum(part["batch_size"] for part in parts),
        "request_sha256": identity,
        "split_request_sha256s": [part["request_sha256"] for part in parts],
        "resumed_split": extra_cost > 0,
    }


def request_embeddings(
    model, kind, batch, key_provider, resume_reconciled_rate_limits=False
):
    payload, endpoint, identity, upper = bundle(model, kind, batch)
    receipt_path = RECEIPTS_DIR / ("request-" + identity + ".json")
    ledger = global_fence()
    if receipt_path.exists():
        receipt = common.read_json(receipt_path)
        if receipt.get("state") == "reconciled_rate_limit":
            if not resume_reconciled_rate_limits or len(batch) < 2:
                raise SafeError(
                    "Reconciled 429 needs explicit split resume; original identity is never replayed"
                )
            midpoint = len(batch) // 2
            parts = [
                request_embeddings(
                    model, kind, chunk, key_provider, resume_reconciled_rate_limits=True
                )
                for chunk in (batch[:midpoint], batch[midpoint:])
            ]
            return combine_split_receipts(
                model, kind, identity, parts, receipt["gross_estimated_usd"]
            )
        if receipt.get("state") != "completed":
            raise SafeError("Reconciled failed request cannot be replayed or reused")
        if set(receipt.get("vectors", {})) != {name for name, _ in batch}:
            raise SafeError("Cached receipt inputs disagree")
        for vector in receipt["vectors"].values():
            checked_vector(vector, MODELS[model]["dimension"])
        return receipt
    if upper > MAX_WINDOW_TOKENS:
        if len(batch) < 2:
            raise SafeError("Single input exceeds token pacing allowance")
        midpoint = len(batch) // 2
        parts = [
            request_embeddings(
                model,
                kind,
                chunk,
                key_provider,
                resume_reconciled_rate_limits=resume_reconciled_rate_limits,
            )
            for chunk in (batch[:midpoint], batch[midpoint:])
        ]
        return combine_split_receipts(model, kind, identity, parts)
    price = MODELS[model]["price"]
    reservation = upper * price / 1_000_000
    if ledger["reserved_usd"] + reservation > CAP_USD:
        raise SafeError(
            "Fixed shared US$0.50 reservation exhausted; no key read or request sent"
        )
    pacing_wait = pace_batch(len(batch), upper)
    key = key_provider()
    context = {
        "model": model,
        "input_type": kind,
        "dimension": MODELS[model]["dimension"],
        "batch_size": len(batch),
        "started_at": time.time(),
        "reserved_token_bound": upper,
        "reservation_usd": reservation,
        "request_sha256": identity,
        "pacing_wait_seconds": pacing_wait,
    }
    ledger["reserved_usd"] += reservation
    ledger["requests"] += 1
    common.private_write(RECEIPTS_DIR / "budget-ledger.json", ledger)
    common.private_write(
        receipt_path,
        {**context, "state": "started"},
    )
    transport = urllib.request.Request(
        endpoint,
        data=common.canonical(payload),
        method="POST",
        headers={"x-goog-api-key": key, "Content-Type": "application/json"},
    )
    opener = urllib.request.build_opener(common.NoRedirect())
    started = time.perf_counter()
    try:
        with opener.open(transport, timeout=60) as response:
            result = json.loads(response.read())
    except urllib.error.HTTPError as error:
        common.private_write(
            receipt_path,
            {
                **context,
                "state": "failed_http",
                "http_status": error.code,
                "http_diagnostics": safe_http_diagnostics(error),
            },
        )
        raise SafeError(
            "Gemini returned HTTP status " + str(error.code) + "; stopped without retry"
        ) from None
    except Exception:
        common.private_write(receipt_path, {**context, "state": "delivery_unknown"})
        raise SafeError("Gemini delivery unknown; stopped without retry") from None
    elapsed = (time.perf_counter() - started) * 1000
    try:
        vectors, reported_tokens = validate_response(result, batch, model, upper)
    except Exception as error:
        reason = (
            error.code
            if isinstance(error, ResponseValidationError)
            else "internal_validation_error"
        )
        details = safe_response_diagnostics(result)
        details.update(
            {
                "reason_code": reason,
                "expected_dimension": MODELS[model]["dimension"],
                "expected_count": len(batch),
            }
        )
        common.private_write(
            receipt_path,
            {
                **context,
                "state": "invalid_provider_response",
                "reservation_usd": reservation,
                "http_status": 200,
                "validation_failure": details,
            },
        )
        raise SafeError(
            "Gemini response failed validation (" + reason + "); no retry"
        ) from None
    actual = (
        (reported_tokens if reported_tokens is not None else upper) * price / 1_000_000
    )
    receipt = {
        **context,
        "state": "completed",
        "model": model,
        "input_type": kind,
        "dimension": MODELS[model]["dimension"],
        "vectors": vectors,
        "reported_tokens": reported_tokens,
        "reserved_token_bound": upper,
        "token_cost_basis": (
            "provider-reported"
            if reported_tokens is not None
            else "conservative UTF-8 bound"
        ),
        "gross_estimated_usd": actual,
        "reservation_usd": reservation,
        "milliseconds": elapsed,
        "batch_size": len(batch),
        "request_sha256": identity,
    }
    common.private_write(receipt_path, receipt)
    ledger["actual_estimated_usd"] += actual
    common.private_write(RECEIPTS_DIR / "budget-ledger.json", ledger)
    return receipt


def expected_profile(model, dimension, projection, docs, queries):
    value = common.profile(
        model + "-" + str(dimension),
        model,
        model,
        dimension,
        "hosted-model-name-unversioned",
        projection,
        docs,
        queries,
    )
    value["transport_contract_version"] = TRANSPORT_CONTRACT_VERSION
    value["embedding_space_family"] = model
    value["inference_dimension"] = MODELS[model]["dimension"]
    value["dimension_reuse"] = "same inference, prefix truncation then L2 normalization"
    value["prompts"] = (
        PROMPTS
        if model == "gemini-embedding-2"
        else {"document": "RETRIEVAL_DOCUMENT", "query": "RETRIEVAL_QUERY"}
    )
    return value


def run_locked(
    models, output, projection, docs, queries, resume_reconciled_rate_limits=False
):
    global_fence()
    key = None

    def key_provider():
        nonlocal key
        if key is None:
            key = load_key()
        return key

    for model in models:
        profiles = [
            expected_profile(model, dim, projection, docs, queries)
            for dim in MODELS[model]["derived"]
        ]
        if all(
            common.valid_cache(
                output / (profile["name"] + ".json"), profile, docs, queries
            )
            for profile in profiles
        ):
            print("Cached Gemini profiles: " + model)
            continue
        vectors, measurements = {}, []
        for kind, rows in [("document", docs), ("query", queries)]:
            pairs = list(rows.items())
            batches = (
                [[pair] for pair in pairs]
                if model == "gemini-embedding-2"
                else [pairs[:1]]
                + [pairs[index : index + 32] for index in range(1, len(pairs), 32)]
            )
            collection = {}
            for batch in batches:
                receipt = request_embeddings(
                    model,
                    kind,
                    batch,
                    key_provider,
                    resume_reconciled_rate_limits=resume_reconciled_rate_limits,
                )
                collection.update(receipt["vectors"])
                measurements.append(
                    {
                        key: receipt[key]
                        for key in [
                            "model",
                            "input_type",
                            "reported_tokens",
                            "reserved_token_bound",
                            "token_cost_basis",
                            "gross_estimated_usd",
                            "milliseconds",
                            "batch_size",
                        ]
                    }
                )
            vectors[kind] = collection
        for profile in profiles:
            dimension = profile["dimension"]
            common.private_write(
                output / (profile["name"] + ".json"),
                {
                    "profile": profile,
                    "documents": {
                        name: common.normalize(value, dimension)
                        for name, value in vectors["document"].items()
                    },
                    "queries": {
                        name: common.normalize(value, dimension)
                        for name, value in vectors["query"].items()
                    },
                    "measurements": {
                        "embedding_latencies": measurements,
                        "tokens": {
                            "reported": sum(
                                row["reported_tokens"] or 0 for row in measurements
                            ),
                            "has_unreported_usage": any(
                                row["reported_tokens"] is None for row in measurements
                            ),
                            "conservative_upper": sum(
                                row["reserved_token_bound"] for row in measurements
                            ),
                        },
                        "cost_estimate": {
                            "gross_provider_usd": math.fsum(
                                row["gross_estimated_usd"] for row in measurements
                            ),
                            "free_allocation": "unknown; not assumed",
                            "price_usd_per_million": MODELS[model]["price"],
                            "hard_cap_usd": CAP_USD,
                            "ledger_scope": "one fixed Gemini ledger across all models, output directories and reruns",
                        },
                        "hardware": common.hardware(),
                        "versions": common.versions(),
                        "request_contract": "one Content per input; separate ordered embeddings",
                        "retry_policy": "none; every failure fences subsequent Gemini requests",
                    },
                },
            )
        print("Completed Gemini profiles: " + model)


def run(models, output, projection, docs, queries, resume_reconciled_rate_limits=False):
    if (
        not models
        or any(model not in MODELS for model in models)
        or len(set(models)) != len(models)
    ):
        raise SafeError(
            "Only the two allowlisted Gemini embedding models are supported"
        )
    output = Path(output).resolve()
    if (
        Path("/private/tmp") not in output.parents
        or output == RECEIPTS_DIR
        or RECEIPTS_DIR in output.parents
    ):
        raise SafeError(
            "Profiles must be under /private/tmp and separate from the fixed shared ledger"
        )
    RECEIPTS_DIR.mkdir(parents=True, exist_ok=True, mode=0o700)
    os.chmod(RECEIPTS_DIR, 0o700)
    output.mkdir(parents=True, exist_ok=True, mode=0o700)
    os.chmod(output, 0o700)
    fd = os.open(RECEIPTS_DIR / ".run.lock", os.O_RDWR | os.O_CREAT, 0o600)
    with os.fdopen(fd, "r+") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        run_locked(
            models,
            output,
            projection,
            docs,
            queries,
            resume_reconciled_rate_limits=resume_reconciled_rate_limits,
        )


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--corpus",
        type=Path,
        default=Path("/private/tmp/nofluxo-retrieval/corpus.json"),
    )
    parser.add_argument(
        "--gold-dir", type=Path, default=ROOT / "supabase/fixtures/studies-retrieval"
    )
    parser.add_argument(
        "--output-dir",
        type=Path,
        default=Path("/private/tmp/nofluxo-retrieval/embeddings"),
    )
    parser.add_argument(
        "--models", nargs="+", choices=list(MODELS), default=list(MODELS)
    )
    parser.add_argument("--preflight", action="store_true")
    parser.add_argument(
        "--resume-reconciled-rate-limits",
        action="store_true",
        help="Explicitly split only operator-reconciled 429 batches into new request identities; never retry a fresh failure",
    )
    args = parser.parse_args()
    projection, docs, queries = common.inputs(args.corpus, args.gold_dir)
    estimates = {}
    for model in args.models:
        total = 0
        for kind, rows in [("document", docs), ("query", queries)]:
            for pair in rows.items():
                total += bundle(model, kind, [pair])[3]
        estimates[model] = {
            "upper_tokens": total,
            "upper_reservation_usd": total * MODELS[model]["price"] / 1_000_000,
        }
    if args.preflight:
        print(
            json.dumps(
                {
                    "documents": len(docs),
                    "queries": len(queries),
                    "document_inputs_sha256": common.digest(docs),
                    "query_inputs_sha256": common.digest(queries),
                    "models": estimates,
                    "hard_cap_usd": CAP_USD,
                    "ledger_scope": "fixed across all output choices and reruns",
                    "no_provider_or_credential_access": True,
                },
                indent=2,
            )
        )
        return
    run(
        args.models,
        args.output_dir,
        projection,
        docs,
        queries,
        resume_reconciled_rate_limits=args.resume_reconciled_rate_limits,
    )


if __name__ == "__main__":
    try:
        main()
    except SafeError as error:
        print("ERROR: " + str(error), file=sys.stderr)
        sys.exit(1)
    except Exception as error:
        print(
            "ERROR: Gemini benchmark stopped ("
            + type(error).__name__
            + "); no automatic retry",
            file=sys.stderr,
        )
        sys.exit(1)
