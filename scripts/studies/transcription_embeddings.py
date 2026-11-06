#!/usr/bin/env python3
"""Immutable Voyage plans and shared-ledger evidence; no default network access.

Only explicit run() dispatches through the campaign transport. Planning, finalize
and evidence verification never discover keys, create ledgers or contact providers.
"""
from __future__ import annotations

import copy
from contextlib import closing
import hashlib
import json
from pathlib import Path
import sqlite3

import transcription_classification as classification

SCHEMA = "transcription-embeddings-v1"
ENDPOINT = "https://api.voyageai.com/v1/embeddings"
PROFILE = {
    "document_model": "voyage-4-large",
    "query_model": "voyage-4-lite",
    "dimensions": 1024,
}
canonical = classification.canonical
digest = classification.digest


def require(ok, message):
    if not ok:
        raise ValueError(message)


def read(path):
    return json.loads(Path(path).read_text(encoding="utf-8"))


def file_hash(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def write_once(path, value):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    if path.exists():
        require(read(path) == value, "IMMUTABLE_EMBEDDING_ARTIFACT_CHANGED")
    else:
        with path.open("x", encoding="utf-8") as out:
            out.write(
                json.dumps(value, ensure_ascii=False, indent=2, allow_nan=False) + "\n"
            )
    return str(path.resolve())


def document_text(topic):
    scope = topic["scope"]
    return (
        topic["path"] + "\n" + ("\n".join(scope) if isinstance(scope, list) else scope)
    )


def _template(taxonomy):
    require(
        isinstance(taxonomy, dict)
        and set(taxonomy) == {"release_id", "status", "embedding_profile", "topics"},
        "INVALID_TAXONOMY_TEMPLATE",
    )
    require(
        taxonomy["embedding_profile"] == PROFILE
        and taxonomy["status"] in ("approved", "proposed")
        and classification._text(taxonomy["release_id"], 200),
        "INCOMPATIBLE_EMBEDDING_PROFILE",
    )
    require(
        isinstance(taxonomy["topics"], list) and len(taxonomy["topics"]) <= 10000,
        "INVALID_TOPIC_COUNT",
    )
    out, seen = copy.deepcopy(taxonomy), set()
    for topic in out["topics"]:
        require(
            isinstance(topic, dict)
            and set(topic)
            == {
                "topic_id",
                "revision_id",
                "category_id",
                "title",
                "path",
                "scope",
                "objective_keys",
                "embedding",
            },
            "INVALID_TOPIC",
        )
        require(
            all(
                classification._text(topic[k], 1000 if k == "path" else 200)
                for k in ("topic_id", "revision_id", "category_id", "title", "path")
            ),
            "INVALID_TOPIC_IDENTITY",
        )
        require(topic["topic_id"] not in seen, "DUPLICATE_TOPIC_ID")
        seen.add(topic["topic_id"])
        classification._objectives(topic["objective_keys"])
        scope = topic["scope"]
        require(
            classification._text(scope)
            or isinstance(scope, list)
            and bool(scope)
            and all(classification._text(v) for v in scope),
            "INVALID_TOPIC_SCOPE",
        )
        topic["embedding"] = None
    return out


def request_descriptor(packet):
    kind = packet["kind"]
    require(kind in ("document", "query"), "INVALID_EMBEDDING_KIND")
    entries = packet["entries"]
    require(
        isinstance(entries, list) and 1 <= len(entries) <= 128,
        "INVALID_EMBEDDING_BATCH",
    )
    cap = 120000 if kind == "document" else 65536
    inputs = [entry["input"] for entry in entries]
    require(
        all(
            isinstance(text, str) and text.strip() and len(text.encode()) + 256 <= 32000
            for text in inputs
        )
        and sum(len(text.encode()) + 256 for text in inputs) <= cap,
        "EMBEDDING_CONTEXT_EXCEEDS",
    )
    return {
        "provider": "voyage",
        "url": ENDPOINT,
        "body": {
            "model": (
                PROFILE[kind + "_model"]
                if kind == "document"
                else PROFILE["query_model"]
            ),
            "input": inputs,
            "input_type": kind,
            "output_dimension": 1024,
            "output_dtype": "float",
            "truncation": False,
        },
    }


def validate_response(packet, response):
    descriptor = request_descriptor(packet)
    # Voyage may omit model in a native response. The exact requested model is
    # authenticated by the ledger-bound request; a returned conflicting one fails.
    require(
        isinstance(response, dict)
        and response.get("model", descriptor["body"]["model"])
        == descriptor["body"]["model"]
        and response.get("object") == "list",
        "VOYAGE_MODEL_OR_OBJECT_MISMATCH",
    )
    rows = response.get("data")
    require(
        isinstance(rows, list) and len(rows) == len(packet["entries"]),
        "VOYAGE_VECTOR_COUNT_MISMATCH",
    )
    vectors = [None] * len(rows)
    for row in rows:
        require(
            isinstance(row, dict)
            and row.get("object") == "embedding"
            and type(row.get("index")) is int
            and 0 <= row["index"] < len(rows)
            and vectors[row["index"]] is None,
            "VOYAGE_VECTOR_INDEX_MISMATCH",
        )
        classification._vector(row.get("embedding"), 1024)
        vectors[row["index"]] = copy.deepcopy(row["embedding"])
    # Usage is interpreted and charged by shared transport before this callback.
    return vectors


def plan(archive, taxonomy_path, work, selected=None):
    import transcription_enrichment as flow

    path = Path(taxonomy_path).resolve()
    template = _template(read(path))
    inputs = flow.embedding_inputs(archive, template, selected)
    packets = []
    for kind, entries in (
        ("document", inputs["documents"]),
        ("query", inputs["queries"]),
    ):
        require(
            len({entry["id"] for entry in entries}) == len(entries),
            "DUPLICATE_EMBEDDING_ID",
        )
        batch = []
        for entry in entries:
            proposed = {"kind": kind, "entries": batch + [entry]}
            try:
                request_descriptor(proposed)
            except ValueError:
                require(bool(batch), "EMBEDDING_SINGLE_INPUT_EXCEEDS")
                packets.append({"kind": kind, "entries": batch})
                batch = []
                request_descriptor({"kind": kind, "entries": [entry]})
            batch.append(entry)
        if batch:
            packets.append({"kind": kind, "entries": batch})
    identity = digest({"template": template, "inputs": inputs})
    for index, packet in enumerate(packets):
        packet.update(
            schema_version=SCHEMA,
            stage="embedding_" + packet["kind"],
            plan_id=identity,
            batch=index + 1,
        )
        packet["packet_sha256"] = digest(packet)
    value = {
        "schema_version": SCHEMA,
        "id": identity,
        "taxonomy_template": template,
        "taxonomy_source_path": str(path),
        "taxonomy_source_sha256": file_hash(path),
        "profile": copy.deepcopy(PROFILE),
        "embedding_inputs": inputs,
        "packets": packets,
    }
    value["plan_sha256"] = digest(value)
    write_once(Path(work) / ("embedding-plan-" + value["plan_sha256"] + ".json"), value)
    return value


def _validate_plan(value):
    require(
        value["schema_version"] == SCHEMA
        and value["profile"] == PROFILE
        and digest({k: v for k, v in value.items() if k != "plan_sha256"})
        == value["plan_sha256"],
        "EMBEDDING_PLAN_CHANGED",
    )
    require(
        file_hash(value["taxonomy_source_path"]) == value["taxonomy_source_sha256"]
        and _template(read(value["taxonomy_source_path"]))
        == value["taxonomy_template"],
        "STALE_TAXONOMY_TEMPLATE",
    )
    require(
        value["id"]
        == digest(
            {
                "template": value["taxonomy_template"],
                "inputs": value["embedding_inputs"],
            }
        ),
        "EMBEDDING_INPUT_CHANGED",
    )
    expected = {
        "document": value["embedding_inputs"]["documents"],
        "query": value["embedding_inputs"]["queries"],
    }
    require(
        value["embedding_inputs"]["embedding_profile"] == PROFILE
        and value["embedding_inputs"]["taxonomy_sha256"]
        == digest(value["taxonomy_template"])
        and expected["document"]
        == [
            {"id": t["topic_id"], "input": document_text(t)}
            for t in value["taxonomy_template"]["topics"]
        ]
        and all(
            len({e["id"] for e in entries}) == len(entries)
            for entries in expected.values()
        ),
        "EMBEDDING_SOURCE_INPUT_MISMATCH",
    )
    flattened = {"document": [], "query": []}
    for packet in value["packets"]:
        require(
            packet["plan_id"] == value["id"]
            and packet["schema_version"] == SCHEMA
            and packet["stage"] == "embedding_" + packet["kind"]
            and packet["packet_sha256"]
            == digest({k: v for k, v in packet.items() if k != "packet_sha256"}),
            "EMBEDDING_PACKET_CHANGED",
        )
        request_descriptor(packet)
        flattened[packet["kind"]].extend(packet["entries"])
    require(flattened == expected, "EMBEDDING_PLAN_COVERAGE_MISMATCH")


def _native(artifact):
    """Read existing journal only. Declared metadata never proves provider origin."""
    try:
        packet, receipt = artifact["packet"], artifact["receipt"]
        descriptor = request_descriptor(packet)
        require(
            artifact["request_descriptor"] == descriptor, "REQUEST_DESCRIPTOR_CHANGED"
        )
        require(
            receipt["provider"] == "voyage"
            and receipt["model"] == descriptor["body"]["model"]
            and receipt["request_sha256"] == digest(descriptor["body"]),
            "UNBOUND_PROVIDER_RECEIPT",
        )
        database = Path(artifact["ledger_path"]).resolve()
        require(database.is_file(), "MISSING_SHARED_LEDGER")
        with closing(sqlite3.connect(database.as_uri() + "?mode=ro", uri=True)) as db:
            row = db.execute(
                "SELECT state,actual,packet_hash,request_hash,response_sha FROM attempts WHERE id=?",
                (receipt["attempt_id"],),
            ).fetchone()
            raw = db.execute(
                "SELECT raw,sha FROM responses WHERE attempt_id=?",
                (receipt["attempt_id"],),
            ).fetchone()
        require(
            row
            and raw
            and row[0] == "valid_candidate"
            and type(row[1]) is int
            and row[1] >= 0
            and row[1] == receipt["actual_microusd"]
            and row[2:]
            == (
                packet["packet_sha256"],
                digest(descriptor["body"]),
                receipt["response_sha256"],
            ),
            "UNVERIFIED_EMBEDDING_ATTEMPT",
        )
        require(
            hashlib.sha256(raw[0]).hexdigest() == raw[1] == receipt["response_sha256"]
            and json.loads(raw[0]) == artifact["response"],
            "EMBEDDING_RAW_RESPONSE_CHANGED",
        )
        usage = artifact["response"].get("usage", {})
        require(
            type(usage.get("total_tokens")) is int
            and 0
            <= usage["total_tokens"]
            <= (120000 if packet["kind"] == "document" else 65536),
            "UNKNOWN_EMBEDDING_USAGE",
        )
        validate_response(packet, artifact["response"])
        return True
    except (KeyError, TypeError, ValueError, OSError, sqlite3.Error):
        return False


def _materialize(value, artifacts):
    _validate_plan(value)
    require(
        isinstance(artifacts, list) and len(artifacts) == len(value["packets"]),
        "EMBEDDING_ARTIFACT_COVERAGE_MISMATCH",
    )
    planned = {packet["packet_sha256"]: packet for packet in value["packets"]}
    seen, documents, queries = set(), {}, []
    for artifact in artifacts:
        packet = artifact["packet"]
        key = packet["packet_sha256"]
        require(
            key not in seen
            and key in planned
            and packet == planned[key]
            and artifact["request_descriptor"] == request_descriptor(packet),
            "FOREIGN_EMBEDDING_ARTIFACT",
        )
        seen.add(key)
        vectors = validate_response(packet, artifact["response"])
        for entry, vector in zip(packet["entries"], vectors):
            if packet["kind"] == "document":
                documents[entry["id"]] = vector
            else:
                queries.append(
                    {
                        "question_id": entry["id"],
                        "question_sha256": entry["question_sha256"],
                        "embedding": vector,
                        "profile": copy.deepcopy(PROFILE),
                    }
                )
    taxonomy = copy.deepcopy(value["taxonomy_template"])
    require(
        set(documents) == {topic["topic_id"] for topic in taxonomy["topics"]},
        "DOCUMENT_CORPUS_INCOMPLETE",
    )
    for topic in taxonomy["topics"]:
        topic["embedding"] = documents[topic["topic_id"]]
    return taxonomy, sorted(queries, key=lambda row: row["question_id"])


def finalize(value, native_artifacts, work):
    taxonomy, queries = _materialize(value, native_artifacts)
    registry = {
        "schema_version": SCHEMA,
        "plan": value,
        "artifacts": copy.deepcopy(native_artifacts),
        "taxonomy_sha256": digest(taxonomy),
        "query_records_sha256": digest(queries),
        "native_verified": all(_native(a) for a in native_artifacts),
    }
    prefix = Path(work) / ("embedding-corpus-" + digest(registry))
    registry_path = write_once(str(prefix) + "-registry.json", registry)
    evidence_sha = file_hash(registry_path)
    for query in queries:
        query["embedding_evidence"] = {
            "registry_path": registry_path,
            "registry_sha256": evidence_sha,
            "query_id": query["question_id"],
        }
    return {
        "taxonomy": write_once(str(prefix) + "-taxonomy.json", taxonomy),
        "vectors": write_once(str(prefix) + "-vectors.json", queries),
        "registry": registry_path,
    }


def verify_evidence(
    evidence, taxonomy, expected_query_text, question_sha256, query_vector, profile
):
    try:
        require(
            isinstance(evidence, dict)
            and set(evidence) == {"registry_path", "registry_sha256", "query_id"},
            "INVALID_EMBEDDING_EVIDENCE",
        )
        require(
            profile == PROFILE
            and file_hash(evidence["registry_path"]) == evidence["registry_sha256"],
            "EMBEDDING_EVIDENCE_CHANGED",
        )
        registry = read(evidence["registry_path"])
        require(
            registry["schema_version"] == SCHEMA
            and registry["native_verified"] is True,
            "EMBEDDINGS_NOT_NATIVE_VERIFIED",
        )
        reconstructed, queries = _materialize(registry["plan"], registry["artifacts"])
        require(
            all(_native(a) for a in registry["artifacts"])
            and reconstructed == taxonomy
            and digest(taxonomy) == registry["taxonomy_sha256"]
            and digest(queries) == registry["query_records_sha256"],
            "STALE_DOCUMENT_CORPUS",
        )
        documents = registry["plan"]["embedding_inputs"]["documents"]
        require(
            documents
            == [
                {"id": t["topic_id"], "input": document_text(t)}
                for t in taxonomy["topics"]
            ],
            "STALE_DOCUMENT_TEXT",
        )
        selected = [q for q in queries if q["question_id"] == evidence["query_id"]]
        source = [
            q
            for q in registry["plan"]["embedding_inputs"]["queries"]
            if q["id"] == evidence["query_id"]
        ]
        require(
            len(selected) == len(source) == 1
            and source[0]["input"] == expected_query_text
            and source[0]["question_sha256"] == question_sha256
            and selected[0]["question_sha256"] == question_sha256
            and selected[0]["embedding"] == query_vector,
            "STALE_QUERY_EMBEDDING",
        )
        return True
    except (KeyError, TypeError, ValueError, OSError, sqlite3.Error):
        return False


def run(
    value, work, ledger_path, credentials_file, attempt_prefix, policies, recover=False
):
    """Explicit paid entry point; all calls use the existing cumulative ledger.

    Existing attempts are never recovered by repeating dispatch. Shared transport
    holds unknown delivery and rejects attempt reuse; this function propagates it.
    """
    import transcription_stage_transport as transport

    if recover:
        require(
            digest({k: v for k, v in value.items() if k != "plan_sha256"})
            == value["plan_sha256"],
            "EMBEDDING_PLAN_CHANGED",
        )
    else:
        _validate_plan(value)
    artifacts = []
    not_dispatched = []
    for packet in value["packets"]:
        kind = packet["kind"]
        policy = policies[kind]
        require(
            policy["provider"] == "voyage"
            and policy["model"] == PROFILE[kind + "_model"]
            and policy["max_output_tokens"] == 0,
            "INCOMPATIBLE_EMBEDDING_BILLING_POLICY",
        )
        descriptor = request_descriptor(packet)
        attempt = attempt_prefix + "-" + kind + "-" + str(packet["batch"])
        output = Path(work) / "api" / (attempt + ".json")
        if recover:
            with closing(
                sqlite3.connect(
                    Path(ledger_path).resolve().as_uri() + "?mode=ro", uri=True
                )
            ) as journal:
                exists = journal.execute(
                    "SELECT 1 FROM attempts WHERE id=?", (attempt,)
                ).fetchone()
            if not exists:
                not_dispatched.append(packet["packet_sha256"])
                continue

        def validate(raw):
            validate_response(packet, raw)
            return raw

        if recover:
            receipt = transport.recover(
                packet, descriptor, validate, ledger_path, attempt, output, policy
            )
        else:
            receipt = transport.dispatch(
                packet,
                descriptor,
                validate,
                ledger_path,
                attempt,
                credentials_file,
                output,
                policy,
            )
        receipt = dict(receipt, attempt_id=attempt)
        artifact = {
            "packet": packet,
            "request_descriptor": descriptor,
            "response": read(output),
            "receipt": receipt,
            "ledger_path": str(Path(ledger_path).resolve()),
        }
        write_once(Path(work) / "native-embeddings" / (attempt + ".json"), artifact)
        artifacts.append(artifact)
    if not_dispatched:
        return {
            "status": "partial_recovery",
            "recovered_batches": len(artifacts),
            "not_dispatched_packets": not_dispatched,
            "note": "No missing batch was sent. Native per-batch artifacts are durable; explicit remaining dispatch is required.",
        }
    return finalize(value, artifacts, work)
