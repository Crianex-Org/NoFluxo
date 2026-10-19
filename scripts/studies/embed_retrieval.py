#!/usr/bin/env python3
"""Embed fixed editorial retrieval inputs; never reads a database or evaluates labels.

Local inference defaults to pinned Voyage Nano. --hosted is an explicit paid run:
fixed Voyage endpoint, ignored 0600 credential file, $1 maximum cumulative budget
per output-directory ledger across reruns (not an account-wide spending limit),
no redirects/retries, durable per-request receipts and unknown-delivery fencing.
Vectors/receipts live only under /private/tmp. Preflight makes no network calls.
"""
import argparse
import fcntl
import hashlib
import importlib.metadata
import json
import math
import os
import platform
import stat
import subprocess
import sys
import time
import urllib.error
import urllib.request
import uuid
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
NANO = ("voyageai/voyage-4-nano", "67fabc9bef010dabc5f6024aa1b1b6b93410426f")
QWEN = ("Qwen/Qwen3-Embedding-0.6B", "97b0c614be4d77ee51c0cef4e5f07c00f9eb65b3")
PRICES = {"voyage-4": 0.06, "voyage-4-large": 0.12, "voyage-4-lite": 0.02}
ENDPOINT = "https://api.voyageai.com/v1/embeddings"


class SafeError(Exception):
    """Messages constructed here never include transport payloads or credentials."""


def canonical(value):
    return json.dumps(
        value, ensure_ascii=False, sort_keys=True, separators=(",", ":")
    ).encode("utf-8")


def digest(value):
    return hashlib.sha256(canonical(value)).hexdigest()


def read_json(path):
    return json.loads(Path(path).read_text(encoding="utf-8"))


def private_write(path, value):
    path = Path(path)
    temporary = path.with_name("." + path.name + "." + uuid.uuid4().hex)
    fd = os.open(temporary, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as stream:
            json.dump(
                value,
                stream,
                ensure_ascii=False,
                separators=(",", ":"),
                allow_nan=False,
            )
            stream.write("\n")
            stream.flush()
            os.fsync(stream.fileno())
        os.replace(temporary, path)
        os.chmod(path, 0o600)
    finally:
        if temporary.exists():
            temporary.unlink()


def inputs(corpus_path, gold_dir):
    corpus = read_json(corpus_path)
    documents = {row["id"]: row["text"] for row in corpus["documents"]}
    query_map = {}
    for path in sorted(Path(gold_dir).glob("gold-*.json")):
        # Only IDs and query text cross the embedding boundary. Labels are not used.
        for row in read_json(path)["queries"]:
            if row["id"] in query_map:
                raise SafeError("Duplicate query ID")
            query_map[row["id"]] = row["query"]
    if len(documents) != len(corpus["documents"]):
        raise SafeError("Duplicate document ID")
    if len(documents) != 110 or len(query_map) != 400:
        raise SafeError(
            "Only the fixed 110-document / 400-query editorial benchmark is authorized"
        )
    if any(
        not isinstance(text, str) or not text.strip()
        for text in [*documents.values(), *query_map.values()]
    ):
        raise SafeError("Empty or invalid embedding input")
    return (
        corpus["projection_version"],
        dict(sorted(documents.items())),
        dict(sorted(query_map.items())),
    )


def profile(
    name, doc_model, query_model, dimension, revision, projection, docs, queries
):
    return {
        "name": name,
        "model_document": doc_model,
        "model_query": query_model,
        "dimension": dimension,
        "dimensions": dimension,
        "revision": revision,
        "projection_version": projection,
        "document_inputs_sha256": digest(docs),
        "query_inputs_sha256": digest(queries),
        "normalization": "l2",
        "precision": "float32",
    }


def valid_cache(path, expected, docs, queries):
    if not path.exists():
        return False
    result = read_json(path)
    if result.get("profile") != expected:
        return False
    if set(result.get("documents", {})) != set(docs) or set(
        result.get("queries", {})
    ) != set(queries):
        return False
    dimension = expected["dimension"]
    for vector in [*result["documents"].values(), *result["queries"].values()]:
        if len(vector) != dimension or not all(
            isinstance(v, (int, float)) and math.isfinite(v) for v in vector
        ):
            return False
        if not any(vector):
            return False
    return True


def normalize(vector, dimension):
    values = [float(v) for v in vector[:dimension]]
    if len(values) != dimension or not all(math.isfinite(v) for v in values):
        raise SafeError("Invalid embedding dimensions or numeric values")
    norm = math.sqrt(sum(v * v for v in values))
    if norm == 0:
        raise SafeError("Zero embedding refused")
    return [v / norm for v in values]


def versions():
    result = {"python": platform.python_version()}
    for package in ["torch", "transformers", "sentence-transformers", "numpy"]:
        try:
            result[package] = importlib.metadata.version(package)
        except importlib.metadata.PackageNotFoundError:
            result[package] = None
    return result


def hardware():
    return {
        "system": platform.system(),
        "machine": platform.machine(),
        "processor": platform.processor(),
        "cpu_count": os.cpu_count(),
    }


def local_run(args, projection, docs, queries, output):
    model_name, revision = NANO if args.local_model == "nano" else QWEN
    name = "voyage-4-nano" if args.local_model == "nano" else "qwen3-embedding-0.6b"
    profiles = {
        d: profile(
            name + "-" + str(d),
            model_name,
            model_name,
            d,
            revision,
            projection,
            docs,
            queries,
        )
        for d in (512, 1024)
    }
    for p in profiles.values():
        p["embedding_space_family"] = (
            "voyage-4" if args.local_model == "nano" else "qwen3-embedding"
        )
    if all(
        valid_cache(output / (p["name"] + ".json"), p, docs, queries)
        for p in profiles.values()
    ):
        print("Local profiles already complete; no inference repeated")
        return
    import torch
    from sentence_transformers import SentenceTransformer

    device = args.device
    if device == "auto":
        device = "mps" if torch.backends.mps.is_available() else "cpu"
    if device == "mps" and not torch.backends.mps.is_available():
        raise SafeError("MPS requested but unavailable")
    started = time.perf_counter()
    model = SentenceTransformer(
        model_name,
        revision=revision,
        token=False,
        trust_remote_code=args.local_model == "nano",
        truncate_dim=1024,
        device=device,
        model_kwargs={"dtype": torch.float32, "attn_implementation": "sdpa"},
    )
    load_seconds = time.perf_counter() - started
    # The only custom model code allowed here is the explicitly pinned Nano revision.
    prompts = {kind: model.prompts.get(kind, "") for kind in ("document", "query")}
    if not prompts["query"]:
        raise SafeError("Required retrieval query prompt missing")
    limit = model.max_seq_length
    token_counts = {}
    for kind, rows in [("document", docs), ("query", queries)]:
        counts = [
            len(model.tokenizer(prompts[kind] + text, truncation=False)["input_ids"])
            for text in rows.values()
        ]
        if any(count > limit for count in counts):
            raise SafeError("Local context exceeded; silent truncation refused")
        token_counts[kind] = {
            "total": sum(counts),
            "maximum": max(counts),
            "context_limit": limit,
        }
    embeddings, latencies = {}, []
    for kind, rows in [("document", docs), ("query", queries)]:
        pairs = list(rows.items())
        # First input is a genuine singleton observation, not an extra repeated call.
        batches = [pairs[:1]] + [
            pairs[i : i + args.batch_size]
            for i in range(1, len(pairs), args.batch_size)
        ]
        vectors = {}
        for batch in batches:
            if device == "mps":
                torch.mps.synchronize()
            begin = time.perf_counter()
            encode = model.encode_document if kind == "document" else model.encode_query
            encoded = encode(
                [text for _, text in batch],
                batch_size=args.batch_size,
                normalize_embeddings=True,
                convert_to_numpy=True,
                show_progress_bar=False,
                truncate_dim=1024,
            )
            if device == "mps":
                torch.mps.synchronize()
            elapsed = (time.perf_counter() - begin) * 1000
            latencies.append(
                {
                    "kind": kind,
                    "batch_size": len(batch),
                    "milliseconds": elapsed,
                    "sample": "singleton" if len(batch) == 1 else "batch",
                    "includes_tokenization": True,
                }
            )
            for (identity, _), vector in zip(batch, encoded):
                vectors[identity] = normalize(vector.tolist(), 1024)
        embeddings[kind] = vectors
    measurements = {
        "embedding_latencies": latencies,
        "tokens": token_counts,
        "cost_estimate": {"provider_usd": 0, "local_energy_cost": "not measured"},
        "hardware": {**hardware(), "device": device, "dtype": "float32"},
        "versions": versions(),
        "model_load_seconds": load_seconds,
        "prompts": prompts,
        "inference_dimension": 1024,
        "dimension_reuse": "512 uses the same 1024 inference, prefix truncation then L2 normalization",
    }
    for dimension, p in profiles.items():
        private_write(
            output / (p["name"] + ".json"),
            {
                "profile": p,
                "documents": {
                    key: normalize(v, dimension)
                    for key, v in embeddings["document"].items()
                },
                "queries": {
                    key: normalize(v, dimension)
                    for key, v in embeddings["query"].items()
                },
                "measurements": measurements,
            },
        )
    print(
        "Local profiles completed: " + ", ".join(p["name"] for p in profiles.values())
    )


def load_key():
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
            or name not in ("VOYAGE_API_KEY", "GOOGLE_API_KEY")
            or name in values
        ):
            raise SafeError("Unexpected or duplicated credential field")
        value = value.strip()
        if len(value) >= 2 and value[0] == value[-1] and value[0] in ('"', "'"):
            value = value[1:-1]
        if not value or any(character.isspace() for character in value):
            raise SafeError("Invalid credential encoding")
        values[name] = value
    if "VOYAGE_API_KEY" not in values:
        raise SafeError("Voyage credential is missing")
    return values["VOYAGE_API_KEY"]


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        raise SafeError("Provider redirect refused")


def upper_tokens(texts):
    # UTF-8 bytes bound text tokens conservatively; reserve additional task-prefix tokens.
    return sum(len(text.encode("utf-8")) + 128 for text in texts)


def hosted_request(output, model, dimension, kind, batch, key, budget):
    request = {
        "model": model,
        "output_dimension": dimension,
        "input_type": kind,
        "output_dtype": "float",
        "truncation": False,
        "input": [text for _, text in batch],
    }
    identity = digest({"request": request, "ids": [name for name, _ in batch]})
    receipt_path = output / ("request-" + identity + ".json")
    if receipt_path.exists():
        receipt = read_json(receipt_path)
        if receipt.get("state") != "completed":
            raise SafeError(
                "Previous provider request incomplete or delivery unknown; reconcile before proceeding"
            )
        return receipt
    ledger_path = output / "budget-ledger.json"
    ledger = (
        read_json(ledger_path)
        if ledger_path.exists()
        else {"reserved_usd": 0, "actual_estimated_usd": 0, "requests": 0}
    )
    reservation = upper_tokens(request["input"]) * PRICES[model] / 1_000_000
    if ledger["reserved_usd"] + reservation > budget:
        raise SafeError("Provider budget reservation exceeded; no request sent")
    ledger["reserved_usd"] += reservation
    ledger["requests"] += 1
    private_write(ledger_path, ledger)
    private_write(
        receipt_path,
        {
            "state": "started",
            "model": model,
            "dimension": dimension,
            "input_type": kind,
            "reservation_usd": reservation,
        },
    )
    transport = urllib.request.Request(
        ENDPOINT,
        data=canonical(request),
        method="POST",
        headers={"Authorization": "Bearer " + key, "Content-Type": "application/json"},
    )
    opener = urllib.request.build_opener(NoRedirect())
    begin = time.perf_counter()
    try:
        with opener.open(transport, timeout=60) as response:
            payload = json.loads(response.read())
    except urllib.error.HTTPError as error:
        private_write(
            receipt_path,
            {
                "state": "failed_http",
                "http_status": error.code,
                "reservation_usd": reservation,
            },
        )
        raise SafeError(
            "Provider returned HTTP status " + str(error.code) + "; no retry"
        ) from None
    except Exception:
        private_write(
            receipt_path, {"state": "delivery_unknown", "reservation_usd": reservation}
        )
        raise SafeError("Provider delivery unknown; stopped without retry") from None
    elapsed = (time.perf_counter() - begin) * 1000
    try:
        records = payload["data"]
        tokens = payload["usage"]["total_tokens"]
        if isinstance(tokens, bool) or not isinstance(tokens, int) or tokens < 0:
            raise ValueError()
        if len(records) != len(batch) or {r["index"] for r in records} != set(
            range(len(batch))
        ):
            raise ValueError()
        vectors = {
            batch[r["index"]][0]: normalize(r["embedding"], dimension) for r in records
        }
        if any(len(r["embedding"]) != dimension for r in records):
            raise ValueError()
    except Exception:
        private_write(
            receipt_path,
            {"state": "invalid_provider_response", "reservation_usd": reservation},
        )
        raise SafeError(
            "Provider completed but response failed validation; no retry"
        ) from None
    actual = tokens * PRICES[model] / 1_000_000
    receipt = {
        "state": "completed",
        "model": model,
        "dimension": dimension,
        "input_type": kind,
        "vectors": vectors,
        "total_tokens": tokens,
        "gross_estimated_usd": actual,
        "reservation_usd": reservation,
        "milliseconds": elapsed,
        "batch_size": len(batch),
    }
    private_write(receipt_path, receipt)
    ledger["actual_estimated_usd"] += actual
    private_write(ledger_path, ledger)
    return receipt


def reconcile_actual_cost(receipts_dir):
    """Repair the receipt-completed / actual-ledger-write crash window.

    Reservation counters are retained: completion is evidence for actual cost,
    not permission to free reservations or issue another request.
    """
    ledger_path = receipts_dir / "budget-ledger.json"
    completed = [
        read_json(path)
        for path in receipts_dir.glob("request-*.json")
        if read_json(path).get("state") == "completed"
    ]
    if not ledger_path.exists():
        if completed:
            raise SafeError(
                "Completed receipts lack a reservation ledger; reconcile manually"
            )
        return
    ledger = read_json(ledger_path)
    costs = [receipt.get("gross_estimated_usd") for receipt in completed]
    if any(
        isinstance(cost, bool)
        or not isinstance(cost, (int, float))
        or not math.isfinite(cost)
        or cost < 0
        for cost in costs
    ):
        raise SafeError("Invalid completed receipt cost; reconcile manually")
    actual = math.fsum(costs)
    if ledger.get("actual_estimated_usd") != actual:
        ledger["actual_estimated_usd"] = actual
        private_write(ledger_path, ledger)


def hosted_run(args, projection, docs, queries, output):
    configurations = [
        ("voyage-4-512", "voyage-4", "voyage-4", 512),
        ("voyage-4-1024", "voyage-4", "voyage-4", 1024),
        (
            "voyage-4-large-docs-lite-queries-512",
            "voyage-4-large",
            "voyage-4-lite",
            512,
        ),
    ]
    receipts_dir = output / "receipts"
    receipts_dir.mkdir(mode=0o700, exist_ok=True)
    os.chmod(receipts_dir, 0o700)
    # Never let the evaluator mistake transport receipts for vector profiles.
    # Migrate any previous private receipts without repeating a provider request.
    for prior in [*output.glob("request-*.json"), *output.glob("budget-ledger.json")]:
        destination = receipts_dir / prior.name
        if destination.exists():
            raise SafeError(
                "Ambiguous duplicate receipt location; manual reconciliation required"
            )
        os.replace(prior, destination)
        os.chmod(destination, 0o600)
    # A crash or ambiguous transport outcome fences the whole output ledger, even
    # if a caller subsequently changes its input text or profile configuration.
    for receipt_path in receipts_dir.glob("request-*.json"):
        if read_json(receipt_path).get("state") != "completed":
            raise SafeError(
                "Unreconciled provider request exists; no further request sent"
            )
    reconcile_actual_cost(receipts_dir)
    key = None
    for name, doc_model, query_model, dimension in configurations:
        p = profile(
            name,
            doc_model,
            query_model,
            dimension,
            "hosted-model-name-unversioned",
            projection,
            docs,
            queries,
        )
        p["embedding_space_family"] = "voyage-4"
        p["dimension_reuse"] = "separate hosted dimension requests"
        path = output / (name + ".json")
        if valid_cache(path, p, docs, queries):
            print("Cached profile: " + name)
            continue
        if key is None:
            key = load_key()
        results, receipts = {}, []
        for kind, rows, model in [
            ("document", docs, doc_model),
            ("query", queries, query_model),
        ]:
            pairs = list(rows.items())
            batches = [pairs[:1]] + [
                pairs[i : i + 32] for i in range(1, len(pairs), 32)
            ]
            result = {}
            for batch in batches:
                receipt = hosted_request(
                    receipts_dir, model, dimension, kind, batch, key, args.budget_usd
                )
                result.update(receipt["vectors"])
                receipts.append(
                    {
                        k: receipt[k]
                        for k in [
                            "model",
                            "input_type",
                            "total_tokens",
                            "gross_estimated_usd",
                            "reservation_usd",
                            "milliseconds",
                            "batch_size",
                        ]
                    }
                )
            results[kind] = result
        private_write(
            path,
            {
                "profile": p,
                "documents": results["document"],
                "queries": results["query"],
                "measurements": {
                    "embedding_latencies": receipts,
                    "tokens": {"total": sum(r["total_tokens"] for r in receipts)},
                    "cost_estimate": {
                        "gross_provider_usd": sum(
                            r["gross_estimated_usd"] for r in receipts
                        ),
                        "free_allocation": "unknown; not assumed",
                        "prices_usd_per_million": PRICES,
                        "budget_reservations_are_cumulative": True,
                    },
                    "hardware": hardware(),
                    "versions": versions(),
                    "endpoint": ENDPOINT,
                    "retry_policy": "none; delivery-unknown requires reconciliation",
                },
            },
        )
        print("Completed hosted profile: " + name)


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
    parser.add_argument("--local-model", choices=["nano", "qwen"], default="nano")
    parser.add_argument("--hosted", action="store_true")
    parser.add_argument("--preflight", action="store_true")
    parser.add_argument("--device", choices=["auto", "cpu", "mps"], default="auto")
    parser.add_argument("--batch-size", type=int, choices=[8, 16], default=8)
    parser.add_argument(
        "--budget-usd",
        type=float,
        default=1.0,
        help=(
            "Maximum cumulative reservations for this output directory across reruns; "
            "at most $1, not an account-wide cap"
        ),
    )
    args = parser.parse_args()
    if not math.isfinite(args.budget_usd) or not 0 < args.budget_usd <= 1:
        raise SafeError("Budget must be greater than zero and at most one USD")
    projection, docs, queries = inputs(args.corpus, args.gold_dir)
    if args.preflight:
        upper = upper_tokens(list(docs.values()) + list(queries.values()))
        gross = (
            upper * 0.06 * 2
            + upper_tokens(list(docs.values())) * 0.12
            + upper_tokens(list(queries.values())) * 0.02
        ) / 1_000_000
        print(
            json.dumps(
                {
                    "documents": len(docs),
                    "queries": len(queries),
                    "projection_version": projection,
                    "document_inputs_sha256": digest(docs),
                    "query_inputs_sha256": digest(queries),
                    "hosted_all_profiles_upper_reservation_usd": gross,
                    "local_model_pins": {"nano": NANO, "qwen": QWEN},
                    "versions": versions(),
                },
                indent=2,
            )
        )
        return
    output = args.output_dir.resolve()
    if Path("/private/tmp") not in output.parents:
        raise SafeError("Embedding outputs must be outside Git under /private/tmp")
    output.mkdir(parents=True, exist_ok=True, mode=0o700)
    os.chmod(output, 0o700)
    # One process owns the durable receipt/budget transaction for the entire run.
    lock_path = output / ".run.lock"
    fd = os.open(lock_path, os.O_RDWR | os.O_CREAT, 0o600)
    with os.fdopen(fd, "r+") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        if args.hosted:
            hosted_run(args, projection, docs, queries, output)
        else:
            local_run(args, projection, docs, queries, output)


if __name__ == "__main__":
    try:
        main()
    except SafeError as error:
        print("ERROR: " + str(error), file=sys.stderr)
        sys.exit(1)
    except Exception as error:
        # Library/network exceptions can contain headers, URLs or input text.
        print(
            "ERROR: benchmark stopped ("
            + type(error).__name__
            + "); no automatic retry",
            file=sys.stderr,
        )
        sys.exit(1)
