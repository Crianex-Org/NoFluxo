"""Explicit direct topic curation, independent from native Jev classification.

No provider calls, credentials, billing or database mutations. Existing source and
native proof checks are read-only. Callers supply authoritative base rows/catalogs;
scientific editorial bases additionally require their separate original base row.
Nothing publishes a taxonomy. Existing native scores/vectors remain historical.
Shared local leaves may cite cross-exam source IDs as unverified pointers; the
selected current question must be present and its actual source is bound here.

API: plan_proposal / collect_proposal / plan_review / collect_review;
assemble_overlay(archive, keys, baseassembly, taxonomy, work, additions=None,
                 original_bases=None);
validate_row_overlay(archive, keys, base_row, overlay_row, taxonomy,
                     additions=None, original_base_row=None).
All artifacts are immutable local JSON. Identities are direct coordinator claims
with unknown platform cost. Only classification_abstained_or_provisional can clear.
"""

from __future__ import annotations

import copy
from pathlib import Path

import transcription_enrichment as flow
import transcription_editorial as scientific

SCHEMA = "transcription-topic-curation-v1"
CHECKS = {"source_alignment", "topic_scope", "references"}
REMOVABLE_HOLDS = {"classification_abstained_or_provisional"}
REF_FIELDS = {
    "topic_id",
    "revision_id",
    "category_id",
    "taxonomy_release_id",
    "objective_keys",
}
ROW_FIELDS = {
    "topic_curation_proposal",
    "topic_curation_review",
    "topic_curation_base_row_sha256",
    "topic_curation_original_holds",
    "topic_curation_accepted",
    "effective_classification",
    "classification_origin",
    "original_classification",
}


def _text(value, limit=12000):
    flow.text(value, limit)
    flow.authored_text(value)


def _strings(value, maximum=100, required=False):
    if not isinstance(value, list) or len(value) > maximum or (required and not value):
        raise ValueError("INVALID_CURATION_STRING_LIST")
    for text in value:
        _text(text, 5000)


def _execution(actor):
    _text(actor, 300)
    return {
        "executor": "direct",
        "actor_claim": actor,
        "identity_attestation": "coordinator_claim_only",
        "platform_cost": "unknown",
    }


def _base(archive, keys, base_row, original_base_row=None):
    if set(base_row) & ROW_FIELDS:
        raise ValueError("CURATION_BASE_ALREADY_CURATED")
    if "editorial_revision" in base_row:
        if original_base_row is None:
            raise ValueError("SEPARATE_ORIGINAL_SCIENTIFIC_BASE_REQUIRED")
        scientific.validate_row_overlay(archive, keys, original_base_row, base_row)
    else:
        scientific.validate_row_overlay(archive, keys, base_row, base_row)
        if original_base_row is not None and original_base_row != base_row:
            raise ValueError("UNEXPECTED_ORIGINAL_BASE")
    question = flow.question_by_id(archive, base_row["question_id"])
    key = next(
        row
        for row in keys["questions"]
        if (row["exam_id"], row["question_id"]) == (question["exam"], question["id"])
    )
    source = flow.source_context(archive, question)
    classification = base_row.get("classification")
    inputs = classification["packet"]["inputs"] if classification else {}
    bindings = {
        "authoritative_base_sha256": flow.digest(base_row),
        "original_scientific_base_sha256": (
            flow.digest(original_base_row) if original_base_row is not None else None
        ),
        "question_sha256": flow.question_fingerprint(question, archive),
        "source_context_sha256": flow.digest(source),
        "official_key_sha256": flow.digest(key),
        "original_classification_sha256": flow.digest(classification),
        "original_embedding_evidence_sha256": flow.digest(
            inputs.get("embedding_evidence")
        ),
        "original_query_vector_sha256": flow.digest(inputs.get("query_embedding")),
        "original_native_request_sha256": flow.digest(inputs.get("jev_envelope")),
    }
    return question, source, key, bindings


def _topic(topic):
    for field in ("topic_id", "revision_id", "category_id", "title", "path"):
        _text(topic[field], 1200)
    scope = topic["scope"]
    if isinstance(scope, str):
        _text(scope)
    else:
        _strings(scope, required=True)
    _strings(topic["objective_keys"], maximum=50, required=True)
    if len(set(topic["objective_keys"])) != len(topic["objective_keys"]):
        raise ValueError("DUPLICATE_CURATION_OBJECTIVE")


def _catalog(archive, taxonomy, additions):
    flow.require_fields(
        taxonomy, {"release_id", "status", "embedding_profile", "topics"}
    )
    _text(taxonomy["release_id"], 300)
    if (
        taxonomy["status"] not in {"approved", "proposed"}
        or not isinstance(taxonomy["topics"], list)
        or not taxonomy["topics"]
    ):
        raise ValueError("INVALID_CURATION_TAXONOMY")
    catalog, existing = {}, {}
    for item in taxonomy["topics"]:
        _topic(item)
        if item["topic_id"] in existing:
            raise ValueError("DUPLICATE_CATALOG_TOPIC")
        existing[item["topic_id"]] = item
        catalog[(taxonomy["release_id"], item["topic_id"])] = (
            item,
            "existing_snapshot",
        )
    if additions is not None:
        flow.require_fields(
            additions,
            {"base_taxonomy_sha256", "base_release_id", "local_release_id", "topics"},
        )
        if (
            additions["base_taxonomy_sha256"] != flow.digest(taxonomy)
            or additions["base_release_id"] != taxonomy["release_id"]
        ):
            raise ValueError("STALE_LOCAL_TOPIC_CATALOG")
        _text(additions["local_release_id"], 300)
        if (
            additions["local_release_id"] == taxonomy["release_id"]
            or not isinstance(additions["topics"], list)
            or len(additions["topics"]) > 100
        ):
            raise ValueError("LOCAL_TOPIC_RELEASE_REQUIRED")
        categories = {item["category_id"] for item in existing.values()}
        local = set()
        revisions = {item["revision_id"] for item in existing.values()}
        for item in additions["topics"]:
            flow.require_fields(
                item,
                {
                    "topic_id",
                    "revision_id",
                    "category_id",
                    "title",
                    "path",
                    "scope",
                    "objective_keys",
                    "parent_topic_id",
                    "source_question_ids",
                    "rationale",
                },
            )
            _topic(item)
            _text(item["rationale"])
            _strings(item["source_question_ids"], required=True)
            if (
                item["topic_id"] in existing
                or item["topic_id"] in local
                or item["category_id"] not in categories
                or len(set(item["source_question_ids"]))
                != len(item["source_question_ids"])
            ):
                raise ValueError("LOCAL_TOPIC_IDENTITY_OR_SOURCE")
            if item["revision_id"] in revisions:
                raise ValueError("LOCAL_TOPIC_REVISION_COLLISION")
            revisions.add(item["revision_id"])
            parent = item["parent_topic_id"]
            if parent is not None and (
                parent not in existing
                or existing[parent]["category_id"] != item["category_id"]
            ):
                raise ValueError("LOCAL_TOPIC_PARENT_MISMATCH")
            local.add(item["topic_id"])
            catalog[(additions["local_release_id"], item["topic_id"])] = (
                item,
                "new_local_leaf",
            )
    return catalog


def _bind_native_catalog(base_row, taxonomy):
    """Pin definitions to the native packet, allowing only absent corpus vectors.

    The manually reviewed catalog is the same native metadata snapshot. It may
    omit document vectors; no existing definition, identifier or profile may
    change under its original release. Native proof gates remain independent.
    """
    classification = base_row.get("classification")
    if classification is None:
        return None
    try:
        inputs = classification["packet"]["inputs"]
        native = flow.read(inputs["taxonomy_path"])
        native_hash = flow.digest(native)
        if native_hash != inputs["taxonomy_sha256"]:
            raise ValueError("STALE_NATIVE_CURATION_CATALOG")

        def definitions(catalog):
            return {
                **catalog,
                "topics": [
                    {k: v for k, v in item.items() if k != "embedding"}
                    for item in catalog["topics"]
                ],
            }

        if definitions(native) != definitions(taxonomy):
            raise ValueError("CURATION_CATALOG_NOT_NATIVE_SNAPSHOT")
        for supplied, frozen in zip(taxonomy["topics"], native["topics"]):
            if supplied.get("embedding") is not None and supplied[
                "embedding"
            ] != frozen.get("embedding"):
                raise ValueError("CURATION_CATALOG_VECTOR_CHANGED")
        return native_hash
    except (KeyError, TypeError, OSError) as error:
        raise ValueError("CURATION_NATIVE_CATALOG_UNAVAILABLE") from error


def _selections(archive, taxonomy, additions, proposal):
    flow.require_fields(
        proposal, {"question_id", "disposition", "rationale", "selections", "notes"}
    )
    _text(proposal["question_id"], 300)
    _text(proposal["rationale"])
    _strings(proposal["notes"])
    if proposal["disposition"] not in {"map", "retain_hold"}:
        raise ValueError("UNKNOWN_CURATION_DISPOSITION")
    selections = proposal["selections"]
    if (
        not isinstance(selections, list)
        or len(selections) > 5
        or (proposal["disposition"] == "map" and not selections)
    ):
        raise ValueError("CURATION_SELECTION_COVERAGE")
    catalog = _catalog(archive, taxonomy, additions)
    seen, selected = set(), []
    for selection in selections:
        flow.require_fields(selection, {"ref", "rationale", "source_evidence"})
        ref = selection["ref"]
        flow.require_fields(ref, REF_FIELDS)
        _text(selection["rationale"])
        _strings(selection["source_evidence"], required=True)
        identity = (ref["taxonomy_release_id"], ref["topic_id"])
        if identity not in catalog or identity in seen:
            raise ValueError("FOREIGN_OR_DUPLICATE_CURATION_TOPIC")
        item, origin = catalog[identity]
        expected = {
            k: copy.deepcopy(item[k])
            for k in ("topic_id", "revision_id", "category_id", "objective_keys")
        }
        expected["taxonomy_release_id"] = identity[0]
        if ref != expected:
            raise ValueError("CURATION_TOPIC_REVISION_MISMATCH")
        if (
            origin == "new_local_leaf"
            and proposal["question_id"] not in item["source_question_ids"]
        ):
            raise ValueError("LOCAL_TOPIC_NOT_GROUNDED_IN_THIS_QUESTION")
        seen.add(identity)
        selected.append(
            {
                **copy.deepcopy(selection),
                "topic": {
                    k: copy.deepcopy(v) for k, v in item.items() if k != "embedding"
                },
                "origin": origin,
            }
        )
    return selected


def _seal(stage, question_id, dependencies, inputs):
    packet = {
        "schema_version": SCHEMA,
        "stage": stage,
        "question_id": question_id,
        "dependencies": dependencies,
        "inputs": inputs,
    }
    packet["packet_sha256"] = flow.digest(packet)
    return packet


def _store(work, packet):
    if work is not None:
        flow.write_once(
            Path(work) / "topic_curation_packets" / (packet["packet_sha256"] + ".json"),
            packet,
        )
    return packet


def plan_proposal(
    archive,
    keys,
    base_row,
    taxonomy,
    proposal,
    additions=None,
    work=None,
    original_base_row=None,
):
    """Seal externally supplied source, base, catalogs and direct selections."""
    _, source, key, dependencies = _base(archive, keys, base_row, original_base_row)
    native_catalog_hash = _bind_native_catalog(base_row, taxonomy)
    selected = _selections(archive, taxonomy, additions, proposal)
    if proposal["question_id"] != base_row["question_id"]:
        raise ValueError("FOREIGN_CURATION_QUESTION")
    dependencies.update(
        taxonomy_sha256=flow.digest(taxonomy),
        local_additions_sha256=flow.digest(additions),
        native_taxonomy_sha256=native_catalog_hash,
    )
    return _store(
        work,
        _seal(
            "topic_curation_proposal",
            base_row["question_id"],
            dependencies,
            {
                "source": source,
                "official_key": key,
                "proposal": copy.deepcopy(proposal),
                "selected_topics": selected,
            },
        ),
    )


def _packet(packet, stage):
    flow.require_fields(
        packet,
        {
            "schema_version",
            "stage",
            "question_id",
            "dependencies",
            "inputs",
            "packet_sha256",
        },
    )
    if (
        packet["schema_version"] != SCHEMA
        or packet["stage"] != stage
        or flow.digest({k: v for k, v in packet.items() if k != "packet_sha256"})
        != packet["packet_sha256"]
    ):
        raise ValueError("CURATION_PACKET_CHANGED")


def _proposal_artifact(
    artifact, archive, keys, base_row, taxonomy, additions, original_base_row
):
    packet = artifact["packet"]
    _packet(packet, "topic_curation_proposal")
    expected = plan_proposal(
        archive,
        keys,
        base_row,
        taxonomy,
        packet["inputs"]["proposal"],
        additions,
        original_base_row=original_base_row,
    )
    if (
        packet != expected
        or artifact["result"] != expected["inputs"]["proposal"]
        or artifact["output_sha256"] != flow.digest(artifact["result"])
    ):
        raise ValueError("STALE_CURATION_PROPOSAL")
    if artifact["execution"] != _execution(artifact["execution"]["actor_claim"]):
        raise ValueError("CURATION_EXECUTION_OVERCLAIM")
    return artifact


def collect_proposal(
    packet,
    archive,
    keys,
    base_row,
    taxonomy,
    work,
    actor,
    additions=None,
    original_base_row=None,
):
    artifact = {
        "packet": copy.deepcopy(packet),
        "result": copy.deepcopy(packet["inputs"]["proposal"]),
        "output_sha256": flow.digest(packet["inputs"]["proposal"]),
        "execution": _execution(actor),
    }
    _proposal_artifact(
        artifact, archive, keys, base_row, taxonomy, additions, original_base_row
    )
    flow.write_once(
        Path(work) / "topic_curation_results" / (packet["packet_sha256"] + ".json"),
        artifact,
    )
    return artifact


def plan_review(
    archive,
    keys,
    base_row,
    taxonomy,
    proposal_artifact,
    additions=None,
    work=None,
    original_base_row=None,
):
    _proposal_artifact(
        proposal_artifact,
        archive,
        keys,
        base_row,
        taxonomy,
        additions,
        original_base_row,
    )
    packet = proposal_artifact["packet"]
    return _store(
        work,
        _seal(
            "topic_curation_review",
            base_row["question_id"],
            {
                **packet["dependencies"],
                "proposal_artifact_sha256": flow.digest(proposal_artifact),
            },
            {
                "proposal": copy.deepcopy(proposal_artifact),
                "required_checks": sorted(CHECKS),
                "instruction": "Independent direct curation. Review every exact reference and source-grounded local scope; do not manufacture Jev probabilities, embeddings, provider origin or taxonomy publication.",
            },
        ),
    )


def _review(packet, result):
    flow.require_fields(result, {"verdict", "checks", "topic_reviews", "findings"})
    flow.require_fields(result["checks"], CHECKS)
    verdicts = []
    for check in result["checks"].values():
        flow.require_fields(check, {"verdict", "evidence"})
        if check["verdict"] not in {"pass", "fail", "uncertain"}:
            raise ValueError("INVALID_CURATION_REVIEW")
        _text(check["evidence"], 5000)
        verdicts.append(check["verdict"])
    expected = {
        flow.digest(s["ref"])
        for s in packet["inputs"]["proposal"]["packet"]["inputs"]["selected_topics"]
    }
    rows = result["topic_reviews"]
    if not isinstance(rows, list) or len(rows) != len(expected):
        raise ValueError("CURATION_REFERENCE_REVIEW_COVERAGE")
    seen = set()
    for row in rows:
        flow.require_fields(row, {"ref_sha256", "verdict", "evidence"})
        if (
            row["ref_sha256"] not in expected
            or row["ref_sha256"] in seen
            or row["verdict"] not in {"pass", "fail", "uncertain"}
        ):
            raise ValueError("CURATION_REFERENCE_REVIEW_COVERAGE")
        seen.add(row["ref_sha256"])
        _text(row["evidence"], 5000)
        verdicts.append(row["verdict"])
    _strings(result["findings"])
    aggregate = (
        "fail"
        if "fail" in verdicts
        else ("uncertain" if "uncertain" in verdicts else "pass")
    )
    if result["verdict"] != aggregate or (
        aggregate != "pass" and not result["findings"]
    ):
        raise ValueError("CONTRADICTORY_CURATION_REVIEW")
    return result


def _review_artifact(
    artifact, archive, keys, base_row, taxonomy, additions, original_base_row, proposal
):
    _packet(artifact["packet"], "topic_curation_review")
    if artifact["packet"] != plan_review(
        archive,
        keys,
        base_row,
        taxonomy,
        proposal,
        additions,
        original_base_row=original_base_row,
    ):
        raise ValueError("STALE_CURATION_REVIEW")
    _review(artifact["packet"], artifact["result"])
    if artifact["output_sha256"] != flow.digest(artifact["result"]) or artifact[
        "execution"
    ] != _execution(artifact["execution"]["actor_claim"]):
        raise ValueError("CURATION_REVIEW_CHANGED")
    return artifact


def collect_review(
    packet,
    archive,
    keys,
    base_row,
    taxonomy,
    result,
    work,
    actor,
    additions=None,
    original_base_row=None,
):
    proposal = packet["inputs"]["proposal"]
    artifact = {
        "packet": copy.deepcopy(packet),
        "result": copy.deepcopy(result),
        "output_sha256": flow.digest(result),
        "execution": _execution(actor),
    }
    _review_artifact(
        artifact,
        archive,
        keys,
        base_row,
        taxonomy,
        additions,
        original_base_row,
        proposal,
    )
    if actor == proposal["execution"]["actor_claim"]:
        raise ValueError("CURATION_AUTHOR_CANNOT_REVIEW_SELF")
    flow.write_once(
        Path(work) / "topic_curation_results" / (packet["packet_sha256"] + ".json"),
        artifact,
    )
    return artifact


def _overlay(
    archive, keys, base, taxonomy, additions, original, proposal=None, review=None
):
    question, _, key, _ = _base(archive, keys, base, original)
    if proposal is None:
        if review is not None:
            raise ValueError("ORPHAN_CURATION_REVIEW")
        return copy.deepcopy(base)
    _proposal_artifact(proposal, archive, keys, base, taxonomy, additions, original)
    if review is not None:
        _review_artifact(
            review, archive, keys, base, taxonomy, additions, original, proposal
        )
    holds = set(base["holds"])
    holds.update(
        scientific._classification_holds(archive, question, base.get("classification"))
    )
    if key["status"] != "reconciled":
        holds.add("official_key:" + key["status"])
    accepted = proposal["result"]["disposition"] == "map"
    if not accepted:
        holds.add("topic_curation_retain_hold")
    if review is None or review["result"]["verdict"] != "pass":
        holds.add("topic_curation_review_not_passed")
        accepted = False
    elif review["execution"]["actor_claim"] == proposal["execution"]["actor_claim"]:
        holds.add("topic_curation_same_author_and_reviewer")
        accepted = False
    if accepted:
        holds -= REMOVABLE_HOLDS
    effective = None
    if accepted:
        effective = {
            "status": "mapped",
            "classification_method": "direct_reviewed_curation",
            "selected_topics": copy.deepcopy(
                proposal["packet"]["inputs"]["selected_topics"]
            ),
            "publication_authorized": False,
            "production_taxonomy_published": False,
        }
    row = copy.deepcopy(base)
    if "original_holds" not in row:
        row["original_holds"] = list(base["holds"])
    row.update(
        original_classification=copy.deepcopy(base.get("classification")),
        topic_curation_base_row_sha256=flow.digest(base),
        topic_curation_original_holds=list(base["holds"]),
        topic_curation_proposal=copy.deepcopy(proposal),
        topic_curation_review=copy.deepcopy(review),
        topic_curation_accepted=accepted,
        effective_classification=effective,
        classification_origin=(
            "direct_reviewed_curation" if accepted else "original_native"
        ),
        holds=sorted(holds),
        status="held" if holds else "ready_for_editorial_review",
    )
    return row


def validate_row_overlay(
    archive,
    keys,
    base_row,
    overlay_row,
    taxonomy,
    additions=None,
    original_base_row=None,
):
    """Reconstruct every field using external authoritative base/catalogs, not an embedded original."""
    expected = _overlay(
        archive,
        keys,
        base_row,
        taxonomy,
        additions,
        original_base_row,
        overlay_row.get("topic_curation_proposal"),
        overlay_row.get("topic_curation_review"),
    )
    if expected != overlay_row:
        raise ValueError("TOPIC_CURATION_OVERLAY_CHANGED")
    return expected


def assemble_overlay(
    archive, keys, baseassembly, taxonomy, work, additions=None, original_bases=None
):
    rows = baseassembly["questions"]
    if sorted(r["question_id"] for r in rows) != sorted(
        flow.qid(q) for q in archive["questions"]
    ):
        raise ValueError("CURATION_BASE_COVERAGE")
    originals = (
        {r["question_id"]: r for r in original_bases["questions"]}
        if isinstance(original_bases, dict) and "questions" in original_bases
        else (original_bases or {})
    )
    artifacts = [
        flow.read(p)
        for p in sorted((Path(work) / "topic_curation_results").glob("*.json"))
    ]
    result = []
    for base in rows:
        original = originals.get(base["question_id"])
        proposals = []
        for artifact in artifacts:
            if (
                artifact["packet"]["stage"] != "topic_curation_proposal"
                or artifact["packet"]["question_id"] != base["question_id"]
            ):
                continue
            try:
                _proposal_artifact(
                    artifact, archive, keys, base, taxonomy, additions, original
                )
                proposals.append(artifact)
            except (ValueError, KeyError, TypeError, OSError):
                continue
        if len(proposals) > 1:
            raise ValueError("MULTIPLE_CURATION_PROPOSALS_REQUIRE_SELECTION")
        proposal = proposals[0] if proposals else None
        reviews = []
        if proposal:
            for artifact in artifacts:
                if (
                    artifact["packet"]["stage"] != "topic_curation_review"
                    or artifact["packet"]["question_id"] != base["question_id"]
                ):
                    continue
                try:
                    _review_artifact(
                        artifact,
                        archive,
                        keys,
                        base,
                        taxonomy,
                        additions,
                        original,
                        proposal,
                    )
                    reviews.append(artifact)
                except (ValueError, KeyError, TypeError, OSError):
                    continue
        if len(reviews) > 1:
            raise ValueError("MULTIPLE_CURATION_REVIEWS_REQUIRE_SELECTION")
        result.append(
            _overlay(
                archive,
                keys,
                base,
                taxonomy,
                additions,
                original,
                proposal,
                reviews[0] if reviews else None,
            )
        )
    return {
        **copy.deepcopy(baseassembly),
        "schema_version": SCHEMA,
        "questions": result,
        "summary": {
            "total": len(result),
            "ready_for_editorial_review": sum(
                r["status"] == "ready_for_editorial_review" for r in result
            ),
        },
        "production_imported": False,
        "publication_authorized_by_this_export": False,
    }
