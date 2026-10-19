"""Offline frozen-input contracts for CGU review. No database or provider access."""

import argparse
import hashlib
import json
from pathlib import Path

DIMENSIONS = (
    "wording",
    "conditions",
    "reasoning_fidelity",
    "distractors",
    "ce_logic",
    "explanation",
    "difficulty_rationale",
    "provenance_mapping",
)
ALIASES = {
    "explanations": "explanation",
    "difficulty_justification": "difficulty_rationale",
    "provenance_objectives": "provenance_mapping",
    "provenance_objective_mapping": "provenance_mapping",
}
MODES = {"direct_concept", "reasoning_transfer", "current_syllabus_gap"}


def digest(value):
    return hashlib.sha256(
        json.dumps(
            value, sort_keys=True, ensure_ascii=False, separators=(",", ":")
        ).encode()
    ).hexdigest()


def answer(payload):
    if payload["format"] == "CE":
        if type(payload.get("correct_boolean")) is not bool:
            raise ValueError("CE key must be boolean")
        return payload["correct_boolean"]
    ids = [o["id"] for o in payload["options"]]
    expected = list(payload["format"])
    if ids != expected or len(set(ids)) != len(ids):
        raise ValueError("Options must match original format")
    key = payload.get("correct_option_id")
    if key not in ids:
        raise ValueError("MC key missing")
    return key


def normalize_scores(scores, fmt, acceptance=False):
    result = {}
    for key, val in scores.items():
        normalized = ALIASES.get(key, key)
        if normalized in result:
            raise ValueError("Duplicate score alias")
        result[normalized] = val
    if set(result) != set(DIMENSIONS):
        raise ValueError("Incomplete score dimensions")
    for key, val in result.items():
        na = (key == "distractors" and fmt == "CE") or (
            key == "ce_logic" and fmt != "CE"
        )
        if na:
            if val is not None:
                raise ValueError("Nonapplicable score must be null")
        elif type(val) is not int or not 0 <= val <= 3 or (acceptance and val < 2):
            raise ValueError("Deficient applicable score")
    return result


def freeze_record(record, original, topic, anchors):
    if (
        record["original_revision_id"] != original["revision_id"]
        or record["item_id"] != original["item_id"]
    ):
        raise ValueError("Original identity changed")
    assessed = [
        x
        for x in original["alignments"]
        if x["role"] == "assesses" and x["topic_revision_id"] == topic["id"]
    ]
    primaries = [
        x["topic_revision_id"] for x in original["alignments"] if x["role"] == "primary"
    ]
    if not assessed or (primaries and primaries != [topic["id"]]):
        raise ValueError("Original must assess the declared frozen topic")
    decision = record["decision"]
    if decision not in {"retain", "revise", "hold"}:
        raise ValueError("Unknown decision")
    payload = record.get("payload") if decision == "revise" else original["payload"]
    if (
        not isinstance(payload, dict)
        or payload["format"] != original["payload"]["format"]
    ):
        raise ValueError("Question format changed")
    key = answer(payload)
    if (
        type(record.get("independent_author_answer")) is not type(key)
        or record.get("independent_author_answer") != key
    ):
        raise ValueError("Author solve differs from candidate key")
    payload_changed = digest(payload) != digest(original["payload"])
    metadata_only = decision == "revise" and not payload_changed
    if metadata_only and not isinstance(record.get("notes"), dict):
        raise ValueError("Unchanged revision requires explicit provenance-only note")
    if metadata_only and record["notes"].get("metadata_only_revision") is not True:
        raise ValueError("Unchanged revision requires explicit provenance-only note")
    if decision == "retain" and record.get("payload") not in (
        None,
        original["payload"],
    ):
        raise ValueError("Retained payload changed")
    if not record.get("change_reason", "").strip():
        raise ValueError("Missing actual decision rationale")
    if record.get("reference_mode") not in MODES:
        raise ValueError("Unknown reference mode")
    refs = record.get("benchmark_ids", [])
    if len(refs) != len(set(refs)) or any(ref not in anchors for ref in refs):
        raise ValueError("Invalid historical anchor")
    if record["reference_mode"] == "current_syllabus_gap" and refs:
        raise ValueError("Gap cannot imply confirmed reference")
    if record["reference_mode"] != "current_syllabus_gap" and not refs:
        raise ValueError("Reference mode without historical anchor")
    if record["reference_mode"] == "direct_concept":
        if not any(
            anchors[ref]["reference_mode"] == "direct_concept"
            and anchors[ref]["topic_mapping"]["topic_revision_id"] == topic["id"]
            for ref in refs
        ):
            raise ValueError("Direct match not established for this exact topic")
    impact = "payload_changed" if payload_changed else "none"
    if record.get("learning_impact") != impact and not metadata_only:
        raise ValueError("Incorrect runtime learning impact")
    objectives = {o["key"] for o in topic["objectives"]}
    for alignment in original["alignments"]:
        if (
            alignment["topic_revision_id"] == topic["id"]
            and not set(alignment["objective_keys"]) <= objectives
        ):
            raise ValueError("Original objective mapping invalid")
    frozen = dict(record)
    frozen["learning_impact"] = impact
    if metadata_only:
        frozen["change_kind"] = "provenance_only"
        frozen["normalization_note"] = (
            "Root compared exact baseline payload: provenance metadata only; unchanged payload/placements/alignments/contracts preserve current learner evidence hash."
        )
    frozen.update(
        payload=payload,
        original_payload_sha256=digest(original["payload"]),
        final_payload_sha256=digest(payload),
        topic_revision_id=topic["id"],
        topic_contract_hash=topic["contract_hash"],
        family_id=original["family_id"],
    )
    frozen["original_scores"] = normalize_scores(
        record["original_scores"], payload["format"]
    )
    frozen["candidate_scores"] = normalize_scores(
        record["candidate_scores"], payload["format"], decision != "hold"
    )
    return frozen


def make_packet(records, topic, originals):
    blind = []
    for record in records:
        payload = record["payload"]
        visible = {
            key: payload[key] for key in ("stem", "format", "options") if key in payload
        }
        blind.append(
            {
                "original_revision_id": record["original_revision_id"],
                "final_payload_sha256": record["final_payload_sha256"],
                "question": visible,
                "alignments": originals[record["original_revision_id"]]["alignments"],
            }
        )
    return {
        "topic": topic,
        "items": blind,
        "protocol": "Solve every final item before reading unblind packet. Return key, decisive reasoning, assumptions/ambiguity per item. No original bank or author files.",
    }


def validate_blind(packet, report):
    expected = {x["original_revision_id"]: x for x in packet["items"]}
    seen = set()
    for result in report["items"]:
        rid = result["original_revision_id"]
        if rid in seen or rid not in expected:
            raise ValueError("Blind review duplicate or foreign item")
        seen.add(rid)
        if result["final_payload_sha256"] != expected[rid]["final_payload_sha256"]:
            raise ValueError("Blind review stale hash")
        if not result.get("reasoning", "").strip():
            raise ValueError("Blind solve lacks reasoning")
        visible = expected[rid]["question"]
        if visible["format"] == "CE":
            if type(result.get("answer")) is not bool:
                raise ValueError("Blind CE answer must be boolean")
        elif result.get("answer") not in {x["id"] for x in visible["options"]}:
            raise ValueError("Blind MC answer not an offered option")
    if seen != set(expected):
        raise ValueError("Blind review incomplete")
    return True


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--context", type=Path, required=True)
    parser.add_argument("--canonical", type=Path, required=True)
    parser.add_argument("--author-topic", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    if not all(
        p.is_absolute()
        for p in (args.context, args.canonical, args.author_topic, args.output)
    ):
        raise ValueError("Absolute paths required")
    context = json.loads(args.context.read_text())
    canonical = json.loads(args.canonical.read_text())
    if (
        hashlib.sha256(args.context.read_bytes()).hexdigest()
        != canonical["context_sha256"]
    ):
        raise ValueError("Frozen context changed")
    author = json.loads(args.author_topic.read_text())
    topic = next(t for t in context["topics"] if t["id"] == author["topic_revision_id"])
    originals = {x["revision_id"]: x for x in context["bank"]}
    anchors = {x["id"]: x for x in canonical["anchors"]}
    expected_ids = {
        rid
        for rid, item in originals.items()
        if any(
            a["role"] == "assesses" and a["topic_revision_id"] == topic["id"]
            for a in item["alignments"]
        )
    }
    actual_ids = [item["original_revision_id"] for item in author["records"]]
    if (
        len(expected_ids) != 20
        or len(actual_ids) != 20
        or set(actual_ids) != expected_ids
    ):
        raise ValueError(
            "Campaign requires exactly all twenty original topic decisions"
        )
    records = [
        freeze_record(x, originals[x["original_revision_id"]], topic, anchors)
        for x in author["records"]
    ]
    if len({x["original_revision_id"] for x in records}) != len(records):
        raise ValueError("Duplicate original decision")
    args.output.mkdir(parents=True, exist_ok=True)
    frozen = {
        "shard": author["shard"],
        "topic": topic,
        "records": records,
        "author_file_sha256": hashlib.sha256(
            args.author_topic.read_bytes()
        ).hexdigest(),
    }
    values = [
        ("blind.json", make_packet(records, topic, originals)),
        ("unblind.json", frozen),
    ]
    for name, value in values:
        path = args.output / name
        if path.exists() and json.loads(path.read_text()) != value:
            raise ValueError(
                "Immutable packet already exists; use a new revision directory"
            )
    for name, value in values:
        (args.output / name).write_text(
            json.dumps(value, ensure_ascii=False, indent=2) + "\n"
        )
    print(
        json.dumps(
            {"topic": topic["title"], "items": len(records), "packet": str(args.output)}
        )
    )


if __name__ == "__main__":
    main()
