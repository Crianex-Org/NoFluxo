#!/usr/bin/env python3
"""Compose two Voyage-4/Nano retrieval profiles from completed private caches.

No inference, provider, model loading or database calls. Both halves retain their
original measurement provenance. Historical source measurements are reused, not
newly measured, and must not be summed as additional provider spend.
"""
import argparse
import hashlib
import json
import math
import sys
from pathlib import Path

from embed_retrieval import digest, inputs, private_write

ROOT = Path(__file__).resolve().parents[2]
CACHE = Path("/private/tmp/nofluxo-retrieval/embeddings")
NANO_NAME = "voyage-4-nano-512"
DOCUMENT_SOURCES = (
    ("voyage-4-512", "voyage-4", "voyage-4-docs-nano-queries-512"),
    (
        "voyage-4-large-docs-lite-queries-512",
        "voyage-4-large",
        "voyage-4-large-docs-nano-queries-512",
    ),
)
COMPATIBILITY = [
    "https://docs.voyageai.com/docs/embeddings",
    "https://huggingface.co/voyageai/voyage-4-nano#shared-embedding-space-with-voyage-4-series",
]


def private_path(path):
    resolved = Path(path).resolve()
    if Path("/private/tmp") not in resolved.parents:
        raise ValueError("Composition inputs/outputs must remain under /private/tmp")
    return resolved


def load_source(
    directory, name, document_model, query_model, projection, docs, queries
):
    path = private_path(directory / (name + ".json"))
    raw = path.read_bytes()
    data = json.loads(raw)
    profile = data.get("profile", {})
    expected = {
        "name": name,
        "model_document": document_model,
        "model_query": query_model,
        "dimension": 512,
        "dimensions": 512,
        "normalization": "l2",
        "precision": "float32",
        "embedding_space_family": "voyage-4",
        "projection_version": projection,
        "document_inputs_sha256": digest(docs),
        "query_inputs_sha256": digest(queries),
    }
    if any(profile.get(key) != value for key, value in expected.items()):
        raise ValueError("Source profile metadata/input hash mismatch: " + name)
    if not isinstance(profile.get("revision"), str) or not profile["revision"]:
        raise ValueError("Source model revision missing: " + name)
    if not isinstance(data.get("measurements"), dict):
        raise ValueError("Source measurements missing: " + name)
    for kind, ids in (("documents", docs), ("queries", queries)):
        vectors = data.get(kind)
        if not isinstance(vectors, dict) or set(vectors) != set(ids):
            raise ValueError("Source vector IDs mismatch: " + name)
        for vector in vectors.values():
            if (
                not isinstance(vector, list)
                or len(vector) != 512
                or any(
                    isinstance(value, bool)
                    or not isinstance(value, (int, float))
                    or not math.isfinite(value)
                    for value in vector
                )
            ):
                raise ValueError("Invalid source vector dimension/value: " + name)
            if not math.isclose(
                math.sqrt(math.fsum(value * value for value in vector)),
                1.0,
                rel_tol=1e-5,
                abs_tol=1e-5,
            ):
                raise ValueError("Source vector is not L2 normalized: " + name)
    provenance = {
        "profile_name": name,
        "path": str(path),
        "file_sha256": hashlib.sha256(raw).hexdigest(),
        "profile_sha256": digest(profile),
        "revision": profile["revision"],
        "document_inputs_sha256": profile["document_inputs_sha256"],
        "query_inputs_sha256": profile["query_inputs_sha256"],
    }
    return data, provenance


def measurements_for(data, provenance, kind):
    original = data["measurements"]
    samples = original.get("embedding_latencies")
    if not isinstance(samples, list):
        raise ValueError("Source latency samples missing")
    selected = [
        row for row in samples if row.get("input_type", row.get("kind")) == kind
    ]
    if not selected:
        raise ValueError("Required source measurement component missing: " + kind)
    return {
        "reused": True,
        "component": kind,
        "source": provenance,
        "source_measurement_json_pointer": "/measurements",
        "selection": "embedding_latencies filtered to input_type/kind=" + kind,
        "embedding_latencies": selected,
        "hardware": original.get("hardware", {}),
        "versions": original.get("versions", {}),
        "source_inference_dimension": original.get("inference_dimension", 512),
        "dimension_reuse": original.get("dimension_reuse", "hosted 512 request"),
        "cost_note": "Historical samples belong to the source run; composition incurred no additional charge or inference.",
    }


def compose(document_data, document_source, nano_data, nano_source, name):
    doc = document_data["profile"]
    nano = nano_data["profile"]
    # Explicit pairwise checks also protect callers invoking this pure function.
    for key in (
        "projection_version",
        "document_inputs_sha256",
        "query_inputs_sha256",
        "dimension",
        "dimensions",
        "normalization",
        "precision",
        "embedding_space_family",
    ):
        if doc.get(key) != nano.get(key):
            raise ValueError("Incompatible composition metadata: " + key)
    if set(document_data["documents"]) != set(nano_data["documents"]) or set(
        document_data["queries"]
    ) != set(nano_data["queries"]):
        raise ValueError("Incompatible composition IDs")
    profile = {
        "name": name,
        "model_document": doc["model_document"],
        "model_query": nano["model_query"],
        "dimension": 512,
        "dimensions": 512,
        "revision": "composed:document="
        + doc["revision"]
        + ";query="
        + nano["revision"],
        "model_document_revision": doc["revision"],
        "model_query_revision": nano["revision"],
        "projection_version": doc["projection_version"],
        "document_inputs_sha256": doc["document_inputs_sha256"],
        "query_inputs_sha256": nano["query_inputs_sha256"],
        "normalization": "l2",
        "precision": "float32",
        "embedding_space_family": "voyage-4",
        "composition": "reuse completed document/query caches without inference",
        "source_profiles": {"document": document_source, "query": nano_source},
        "compatibility_documentation": COMPATIBILITY,
    }
    return {
        "profile": profile,
        "documents": document_data["documents"],
        "queries": nano_data["queries"],
        "measurements": {
            "composition_only": True,
            "new_inference_calls": 0,
            "new_provider_calls": 0,
            "cost_estimate": {
                "incremental_provider_usd": 0,
                "local_energy_cost": "not measured",
                "historical_source_costs": "See component source references; do not add source charges again for derived profiles.",
            },
            "document_measurement_reference": measurements_for(
                document_data, document_source, "document"
            ),
            "query_measurement_reference": measurements_for(
                nano_data, nano_source, "query"
            ),
            "latency_note": "No mixed-model end-to-end inference timing was measured. Each component reuses samples from its original run.",
        },
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cache-dir", type=Path, default=CACHE)
    parser.add_argument(
        "--corpus",
        type=Path,
        default=Path("/private/tmp/nofluxo-retrieval/corpus.json"),
    )
    parser.add_argument(
        "--gold-dir", type=Path, default=ROOT / "supabase/fixtures/studies-retrieval"
    )
    args = parser.parse_args()
    directory = private_path(args.cache_dir)
    projection, docs, queries = inputs(private_path(args.corpus), args.gold_dir)
    nano, nano_source = load_source(
        directory,
        NANO_NAME,
        "voyageai/voyage-4-nano",
        "voyageai/voyage-4-nano",
        projection,
        docs,
        queries,
    )
    outputs = []
    for source_name, model, name in DOCUMENT_SOURCES:
        query_model = "voyage-4-lite" if model == "voyage-4-large" else model
        source, provenance = load_source(
            directory, source_name, model, query_model, projection, docs, queries
        )
        result = compose(source, provenance, nano, nano_source, name)
        path = private_path(directory / (name + ".json"))
        if path.exists() and json.loads(path.read_text()) != result:
            raise ValueError("Existing composed profile differs; refusing replacement")
        outputs.append((path, result))
    # Validate both complete sources/destinations before writing either profile.
    for path, result in outputs:
        if not path.exists():
            private_write(path, result)
        print(
            json.dumps(
                {
                    "profile": result["profile"]["name"],
                    "path": str(path),
                    "documents": len(docs),
                    "queries": len(queries),
                    "additional_provider_usd": 0,
                    "new_inference_calls": 0,
                }
            )
        )


if __name__ == "__main__":
    try:
        main()
    except (ValueError, KeyError, TypeError, OSError) as exc:
        print("Cache composition refused: " + str(exc), file=sys.stderr)
        sys.exit(1)
