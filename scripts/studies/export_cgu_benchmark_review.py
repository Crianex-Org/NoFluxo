"""Offline export of selected CGU editorial evidence; never stages or publishes.

Prepare with --check-only. Actual export requires --export and a new empty output
path. Originals, selected evidence and assembly are read-only. Preserved evidence
keeps its original absolute paths; PORTABLE-PATH-MAP.json resolves those paths.
No database connection, subprocess, network or provider client is used.
"""

import argparse
from collections import Counter
import hashlib
import json
from pathlib import Path
import shutil
import tempfile
import uuid

ASSEMBLY_NAMESPACE = uuid.UUID("a6c20eb3-f3ac-5a83-a211-1f62487d01a3")


def identity(value):
    return str(uuid.uuid5(ASSEMBLY_NAMESPACE, value))


DIMENSIONS = {
    "wording",
    "conditions",
    "reasoning_fidelity",
    "distractors",
    "ce_logic",
    "explanation",
    "difficulty_rationale",
    "provenance_mapping",
}
BASELINE_KEYS = {
    "date",
    "subject_id",
    "release_id",
    "nodes",
    "topics",
    "bank",
    "blueprint",
}
BANK_KEYS = {
    "alignments",
    "author_label",
    "family_id",
    "generation_metadata",
    "item_id",
    "origin",
    "payload",
    "placements",
    "revision_id",
    "revision_no",
    "source_identity",
    "sources",
}
PRIVATE_ROW_KEYS = {
    "user_id",
    "student_id",
    "learner_id",
    "email",
    "password",
    "access_token",
    "refresh_token",
    "api_key",
    "attempts",
    "attempt_history",
    "analytics_events",
    "comments",
    "profiles",
    "auth_users",
    "session_id",
}


READ_PINS = None


def pinned_bytes(path):
    path = Path(path).absolute()
    raw = path.read_bytes()
    if READ_PINS is not None:
        hashed = hashlib.sha256(raw).hexdigest()
        require(
            str(path) not in READ_PINS or READ_PINS[str(path)] == hashed,
            "Source mutated during prepare",
        )
        READ_PINS[str(path)] = hashed
    return raw


def read(path):
    return json.loads(pinned_bytes(path))


def file_hash(path):
    return hashlib.sha256(pinned_bytes(path)).hexdigest()


def digest(value):
    return hashlib.sha256(
        json.dumps(
            value, ensure_ascii=False, sort_keys=True, separators=(",", ":")
        ).encode()
    ).hexdigest()


def require(condition, message):
    if not condition:
        raise ValueError(message)


def reject_private_rows(value):
    if isinstance(value, dict):
        require(
            not PRIVATE_ROW_KEYS.intersection(str(k).casefold() for k in value),
            "Student/credential keys in proposed export",
        )
        for item in value.values():
            reject_private_rows(item)
    elif isinstance(value, list):
        for item in value:
            reject_private_rows(item)


def validate_baseline(context):
    require(
        set(context) <= BASELINE_KEYS and {"bank", "topics", "nodes"} <= set(context),
        "Baseline must be the known content-only context, not a database dump",
    )
    reject_private_rows(context)
    for question in context["bank"]:
        require(
            set(question) <= BANK_KEYS,
            "Unknown baseline question fields need explicit review",
        )
        require(
            question["origin"] == "ai_generated",
            "Official/reproduced baseline prose requires separate export authorization",
        )
    ids = [row["revision_id"] for row in context["bank"]]
    require(len(ids) == len(set(ids)), "Duplicate baseline question revisions")
    item_ids = [row["item_id"] for row in context["bank"]]
    require(len(item_ids) == len(set(item_ids)), "Duplicate baseline item identity")
    return {row["revision_id"]: row for row in context["bank"]}


def confined_file(path, root):
    path, root = Path(path).absolute(), Path(root).resolve()
    require(
        path.resolve().is_relative_to(root), "Evidence path escapes allowed source root"
    )
    require(path.is_file(), "Evidence file is missing")
    for component in (path, *path.parents):
        require(not component.is_symlink(), "Symlink in evidence path")
        if component == root:
            break
    return path


def explicit_pass(value):
    return value is True or (
        isinstance(value, dict)
        and value.get("pass") is not False
        and value.get("pass_check") is not False
        and (value.get("pass") is True or value.get("pass_check") is True)
    )


def key(payload):
    if payload["format"] == "CE":
        require(type(payload.get("correct_boolean")) is bool, "Nonboolean CE key")
        return payload["correct_boolean"]
    require(
        payload.get("correct_option_id") in [x["id"] for x in payload["options"]],
        "Invalid MC key",
    )
    return payload["correct_option_id"]


def unique_rows(rows, label):
    indexed = {r["original_revision_id"]: r for r in rows}
    require(len(indexed) == len(rows), "Duplicate identities in " + label)
    return indexed


def verify_packet(packet_dir, blind_path, quality_path, originals):
    packet_dir, blind_path, quality_path = map(
        Path, (packet_dir, blind_path, quality_path)
    )
    visible_path, frozen_path = packet_dir / "blind.json", packet_dir / "unblind.json"
    visible, frozen, solve, quality = map(
        read, (visible_path, frozen_path, blind_path, quality_path)
    )
    records, questions, solves, results = [
        unique_rows(x, label)
        for x, label in (
            (frozen["records"], "frozen"),
            (visible["items"], "visible"),
            (solve["items"], "solve"),
            (quality["items"], "quality"),
        )
    ]
    require(
        set(records) == set(questions) == set(solves) == set(results),
        "Selected evidence coverage differs",
    )
    require(len(records) == 20, "Expected all twenty original topic decisions")
    hashes = {
        "reviewed_blind_sha256": file_hash(visible_path),
        "reviewed_unblind_sha256": file_hash(frozen_path),
        "blind_checkpoint_sha256": file_hash(blind_path),
    }
    for field, expected in hashes.items():
        require(
            quality.get(field) == expected,
            "Quality file does not bind selected packet: " + field,
        )
    for rid, record in records.items():
        require(rid in originals, "Foreign original revision")
        require(record["item_id"] == originals[rid]["item_id"], "Item identity changed")
        payload = record["payload"]
        require(
            payload["format"] == originals[rid]["payload"]["format"],
            "Original question format changed",
        )
        require(
            questions[rid]["alignments"] == originals[rid]["alignments"],
            "Answer-hidden objective mapping changed",
        )
        require(
            digest(payload) == record["final_payload_sha256"],
            "Frozen payload hash mismatch",
        )
        require(
            record.get("original_payload_sha256") == digest(originals[rid]["payload"]),
            "Original payload mismatch",
        )
        expected_visible = {
            k: payload[k] for k in ("stem", "format", "options") if k in payload
        }
        require(
            questions[rid]["question"] == expected_visible,
            "Answer-hidden question differs",
        )
        for row in (questions[rid], solves[rid], results[rid]):
            require(
                row["final_payload_sha256"] == record["final_payload_sha256"],
                "Stale reviewed payload hash",
            )
        require(
            results[rid].get("reviewed_record_sha256") == digest(record),
            "Quality metadata hash stale",
        )
        require(
            results[rid]["verdict"] == "pass", "Selected independent review not passed"
        )
        require(
            explicit_pass(results[rid].get("objective_alignment_check")),
            "No explicit objective pass",
        )
        require(
            explicit_pass(results[rid].get("reference_mode_check")),
            "No explicit reference pass",
        )
        scores = results[rid]["scores"]
        require(set(scores) == DIMENSIONS, "Incomplete normalized scores")
        for name, score in scores.items():
            na = name == ("distractors" if payload["format"] == "CE" else "ce_logic")
            require(
                score is None if na else type(score) is int and 2 <= score <= 3,
                "Deficient/invalid score",
            )
        candidate_key = key(payload)
        require(
            type(solves[rid]["answer"]) is type(candidate_key)
            and solves[rid]["answer"] == candidate_key,
            "Independent answer differs",
        )
        require(
            not solves[rid].get("ambiguity")
            and bool(solves[rid].get("reasoning", "").strip()),
            "Missing/ambiguous independent solve",
        )
        require(
            record["decision"] in {"retain", "revise"}, "Unresolved author disposition"
        )
        changed = payload != originals[rid]["payload"]
        require(
            record.get("learning_impact") == ("payload_changed" if changed else "none"),
            "Learning impact differs from exact payload change",
        )
        if record["decision"] == "retain":
            require(not changed, "Retained payload differs from baseline")
        elif not changed:
            require(
                isinstance(record.get("notes"), dict)
                and record["notes"].get("metadata_only_revision") is True,
                "Provenance-only revision lacks explicit author note",
            )
    default_proof = blind_path.with_name(
        blind_path.name.replace("-blind.json", "-revealed.reveal-proof.json")
    )
    proof_path = Path(quality.get("reveal_proof", default_proof))
    proof_path = confined_file(proof_path, blind_path.parent)
    proof = read(proof_path)
    require(
        Path(proof["packet_dir"]).resolve() == packet_dir.resolve(),
        "Reveal proof targets wrong packet",
    )
    require(
        Path(proof["blind_checkpoint"]).resolve() == blind_path.resolve(),
        "Reveal proof targets wrong checkpoint",
    )
    for name, expected in hashes.items():
        require(proof.get(name) == expected, "Reveal proof file hash mismatch")
    require(
        proof.get("record_hashes")
        == {rid: digest(record) for rid, record in records.items()},
        "Reveal proof metadata set differs",
    )
    require(
        proof.get("valid_records") == len(records), "Reveal proof record count differs"
    )
    revealed_path = confined_file(Path(proof["revealed_output"]), blind_path.parent)
    require(
        file_hash(revealed_path) == hashes["reviewed_unblind_sha256"],
        "Revealed copy bytes differ",
    )
    return (
        frozen,
        quality,
        [
            visible_path,
            frozen_path,
            blind_path,
            quality_path,
            proof_path,
            revealed_path,
        ],
    )


def coverage(ledger, originals, expected):
    ids = [r["original_revision_id"] for r in ledger]
    require(len(ids) == len(set(ids)), "Duplicate campaign decisions")
    require(
        len(originals) == expected and set(ids) == set(originals),
        "Exact original cohort not covered",
    )


def describe_key(payload):
    value = key(payload)
    return ("Certo" if value else "Errado") if type(value) is bool else str(value)


def question_markdown(payload):
    parts = [payload["stem"]]
    if payload["format"] != "CE":
        parts += [""] + [f"- **{o['id']})** {o['text']}" for o in payload["options"]]
    parts += [
        "",
        "**Gabarito:** " + describe_key(payload),
        "",
        "**Explicação:** " + payload.get("explanation", ""),
        "",
        "**Dificuldade:** "
        + str(payload.get("difficulty"))
        + "/5 — "
        + payload.get("difficulty_rationale", ""),
    ]
    return "\n".join(parts)


def _prepare(args):
    campaign, assembly, context_path, prior = map(
        Path, (args.campaign, args.assembly, args.context, args.prior)
    )
    global READ_PINS
    READ_PINS = {}
    context = read(confined_file(context_path, context_path.parent))
    originals = validate_baseline(context)
    plan, canonical = read(confined_file(campaign / "PLAN.json", campaign)), read(
        confined_file(campaign / "canonical-anchors.json", campaign)
    )
    require(
        file_hash(context_path) == canonical["context_sha256"],
        "Canonical baseline bytes changed",
    )
    require(
        plan["expected_questions"] == args.expected,
        "Expected cohort disagrees with campaign plan",
    )
    ledger = read(confined_file(assembly / "decision-ledger.json", assembly))
    coverage(ledger, originals, args.expected)
    ledger_by = unique_rows(ledger, "assembly ledger")
    packet_index, review_index = read(
        confined_file(campaign / "packet-index.json", campaign)
    ), read(confined_file(campaign / "review-index.json", campaign))
    selected_files, frozen_by, review_by, author_hashes = set(), {}, {}, set()
    author_groups, authors_by_hash = [], {}
    for shard, spec in plan["shards"].items():
        for number in range(spec["topics"]):
            logical = f"topic-{number:02}"
            stem = packet_index.get(shard, {}).get(logical, logical)
            bind = review_index.get(shard, {}).get(logical, shard)
            directory = bind.get("directory", shard) if isinstance(bind, dict) else bind
            directory = campaign / "reviews" / directory
            blind = (
                Path(bind.get("blind_file", stem + "-blind.json"))
                if isinstance(bind, dict)
                else Path(stem + "-blind.json")
            )
            quality = (
                Path(bind.get("quality_file", stem + "-quality.json"))
                if isinstance(bind, dict)
                else Path(stem + "-quality.json")
            )
            blind = blind if blind.is_absolute() else directory / blind
            quality = quality if quality.is_absolute() else directory / quality
            packet_dir = campaign / "packets" / shard / stem
            for source in (
                packet_dir / "blind.json",
                packet_dir / "unblind.json",
                blind,
                quality,
            ):
                confined_file(source, campaign)
            frozen, report, files = verify_packet(packet_dir, blind, quality, originals)
            require(
                frozen["topic"]
                == next(
                    t for t in context["topics"] if t["id"] == frozen["topic"]["id"]
                ),
                "Frozen topic contract differs from baseline",
            )
            for evidence_file in files:
                confined_file(evidence_file, campaign)
            selected_files.update(files)
            author_hashes.add(frozen["author_file_sha256"])
            author_groups.append(frozen)
            for r in frozen["records"]:
                rid = r["original_revision_id"]
                require(
                    rid not in frozen_by, "Original appears in multiple selected topics"
                )
                frozen_by[rid] = r
            review_by.update(unique_rows(report["items"], "report"))
    require(
        set(frozen_by) == set(originals),
        "Selected packets do not cover whole original bank",
    )
    for rid, frozen in frozen_by.items():
        record = ledger_by[rid]
        require(
            {
                k: v
                for k, v in record.items()
                if k not in {"shard", "independent_review", "evidence_files"}
            }
            == {k: v for k, v in frozen.items() if k != "payload"},
            "Assembly ledger differs from selected frozen metadata",
        )
        require(
            record.get("independent_review") == review_by[rid],
            "Assembly selected review differs",
        )
    # Locate actual selected author bytes by pinned hash, never by latest filename.
    for path in sorted((campaign / "authors").rglob("*.json")):
        confined_file(path, campaign)
        if file_hash(path) in author_hashes:
            selected_files.add(path)
            authors_by_hash[file_hash(path)] = read(path)
            author_hashes.discard(file_hash(path))
    require(not author_hashes, "Pinned original author artifacts missing")
    validator_path = Path(__file__).with_name("build_cgu_benchmark_review.py")
    validator_path = confined_file(validator_path, validator_path.parent)
    validator_bytes = pinned_bytes(validator_path)
    validator_namespace = {
        "__name__": "approved_cgu_freeze_validator",
        "__file__": str(validator_path),
    }
    exec(compile(validator_bytes, str(validator_path), "exec"), validator_namespace)
    anchors = {a["id"]: a for a in canonical["anchors"]}
    for group in author_groups:
        authored = unique_rows(
            authors_by_hash[group["author_file_sha256"]]["records"], "selected author"
        )
        require(
            set(authored) == {r["original_revision_id"] for r in group["records"]},
            "Pinned author/frozen topic coverage differs",
        )
        for frozen in group["records"]:
            original = originals[frozen["original_revision_id"]]
            raw = authored[frozen["original_revision_id"]]
            regenerated = validator_namespace["freeze_record"](
                raw, original, group["topic"], anchors
            )
            require(
                regenerated == frozen,
                "Approved freeze regeneration differs from selected author/frozen packet",
            )
    batch_index = read(confined_file(assembly / "batch-index.json", assembly))
    require(
        batch_index.get("subject_id") == context["subject_id"]
        and batch_index.get("expected_release_id") == context["release_id"],
        "Batch index subject/head differs from baseline",
    )
    require(
        batch_index.get("preview_policy") == "delta",
        "Expected delta-only preview policy",
    )
    batch_paths, staged_ids, proposed_revision_ids, batch_names = (
        [],
        set(),
        set(),
        set(),
    )
    for batch in batch_index["batches"]:
        require(batch["name"] not in batch_names, "Duplicate batch name")
        batch_names.add(batch["name"])
        path = assembly / "manifests" / batch["file"]
        confined_file(path, assembly)
        require(file_hash(path) == batch["sha256"], "Batch manifest hash changed")
        manifest = read(path)
        require(
            manifest.get("subject_id") == context["subject_id"]
            and manifest.get("expected_release_id") == context["release_id"],
            "Manifest subject/head differs from baseline",
        )
        require(
            manifest.get("nodes") == context["nodes"],
            "Manifest curriculum nodes differ from baseline",
        )
        require(
            manifest.get("release_id") == identity(batch["name"]),
            "Manifest proposed release identity differs",
        )
        require(
            batch.get("idempotency_key")
            == identity(batch["name"] + ":" + batch["sha256"]),
            "Batch idempotency identity differs",
        )
        require(0 < len(manifest["contents"]) <= 100, "Invalid question batch cap")
        require(
            not manifest.get("topics")
            and not manifest.get("sources")
            and not manifest.get("adoptions"),
            "Unexpected non-question batch scope",
        )
        for item in manifest["contents"]:
            rid = item["expected_library_revision_id"]
            require(
                rid not in staged_ids and rid in frozen_by,
                "Duplicate/foreign stage proposal",
            )
            require(
                item.get("revision_id")
                == identity(rid + ":" + frozen_by[rid]["final_payload_sha256"]),
                "Proposed revision identity differs from approved assembly",
            )
            require(
                item["revision_id"] not in proposed_revision_ids,
                "Duplicate proposed revision identity",
            )
            proposed_revision_ids.add(item["revision_id"])
            require(
                item["id"] == originals[rid]["item_id"]
                and item["kind"] == "question"
                and item["origin"] == originals[rid]["origin"],
                "Manifest item identity/kind/origin differs",
            )
            require(
                frozen_by[rid]["decision"] == "revise"
                and item["payload"] == frozen_by[rid]["payload"],
                "Stage proposal differs from selected revised payload",
            )
            require(
                item["family_id"] == originals[rid]["family_id"]
                and item["alignments"] == originals[rid]["alignments"]
                and item["sources"] == originals[rid]["sources"]
                and item["placements"] == originals[rid]["placements"],
                "Original family/mapping/source identity changed",
            )
            require(
                item.get("generation_metadata")
                == expected_metadata(
                    originals[rid], frozen_by[rid], review_by[rid], ledger_by[rid]
                ),
                "Manifest generation metadata differs from frozen review",
            )
            staged_ids.add(rid)
        batch_paths.append((batch, path, manifest))
    require(
        staged_ids
        == {rid for rid, row in frozen_by.items() if row["decision"] == "revise"},
        "Not every revised original has exactly one staged proposal",
    )
    changes = read(confined_file(prior / "changes.json", prior))
    previous = {
        r["existing_revision_id"]: r for r in changes if r.get("existing_revision_id")
    }
    require(
        len(previous) == sum(bool(r.get("existing_revision_id")) for r in changes),
        "Duplicate original in previous proposal",
    )
    require(
        len(previous) == args.expected_overlaps,
        "Unexpected earlier-proposal overlap count",
    )
    require(
        set(previous) <= set(originals), "Previous proposal refers to another cohort"
    )
    policy_path = None
    if args.overlap_policy:
        policy_path = Path(args.overlap_policy)
        allowed = next(
            (
                root
                for root in [campaign.resolve(), prior.resolve(), Path("/private/tmp")]
                if policy_path.resolve().is_relative_to(root)
            ),
            None,
        )
        require(allowed is not None, "Overlap policy outside authorized roots")
        policy = read(confined_file(policy_path, allowed))
        reject_private_rows(policy)
    else:
        policy = []
    policy = {r["original_revision_id"]: r for r in policy}
    require(
        not policy or set(policy) == set(previous),
        "Overlap policy must explicitly cover all earlier revisions",
    )
    history_index = read(confined_file(args.history_index, args.history_index.parent))
    history_entries = history_index["files"]
    require(
        history_entries and all(isinstance(row, dict) for row in history_entries),
        "History index missing entries",
    )
    roles = {role for row in history_entries for role in row.get("roles", [])}
    require(
        {"source_support_audit", "review_chronology_audit"} <= roles,
        "Explicit selected source and review chronology audit history required",
    )
    for row in history_entries:
        source = Path(row["path"])
        roots = [campaign.resolve(), prior.resolve(), Path("/private/tmp")]
        allowed = next(
            (root for root in roots if source.resolve().is_relative_to(root)), None
        )
        require(allowed is not None, "History source outside authorized source roots")
        confined_file(source, allowed)
        require(
            source.suffix in {".json", ".md", ".txt"},
            "History must be audit text, not official full PDF",
        )
        require(file_hash(source) == row["sha256"], "Pinned history changed")
    for source in args.history:
        source = Path(source)
        roots = [campaign.resolve(), prior.resolve(), Path("/private/tmp")]
        allowed = next(
            (root for root in roots if source.resolve().is_relative_to(root)), None
        )
        require(allowed is not None, "Extra history outside authorized source roots")
        confined_file(source, allowed)
        history_pins = {
            str(Path(row["path"]).absolute()): row["sha256"] for row in history_entries
        }
        require(
            str(source.absolute()) in history_pins
            and file_hash(source) == history_pins[str(source.absolute())],
            "Extra history must also be explicitly pinned in history index",
        )
        require(
            source.suffix in {".json", ".md", ".txt"},
            "Extra history must be audit/benchmark text",
        )
        file_hash(source)
    # Pin every file that export will copy, including control/support files not used by the quality gate.
    for name in (
        "APPROVED.json",
        "benchmark-general-original.json",
        "benchmark-infra-original.json",
        "benchmark-rubric-original.json",
        "BENCHMARK-NORMALIZATION.json",
    ):
        file_hash(confined_file(campaign / name, campaign))
    file_hash(confined_file(assembly / "SUMMARY.json", assembly))
    for name in ("SUMMARY.json", "staged-registry.json", "batch-index.json"):
        source = prior / name
        if source.is_file():
            file_hash(confined_file(source, prior))
    pins = dict(READ_PINS)
    READ_PINS = None
    return {
        "read_pins": pins,
        "history_entries": history_entries,
        "history_index": Path(args.history_index),
        "campaign": campaign,
        "assembly": assembly,
        "context_path": context_path,
        "validator_path": validator_path,
        "policy_path": policy_path,
        "context": context,
        "prior": prior,
        "originals": originals,
        "ledger": ledger,
        "frozen": frozen_by,
        "review": review_by,
        "selected_files": selected_files,
        "batches": batch_paths,
        "canonical": canonical,
        "previous": previous,
        "prior_change_count": len(changes),
        "policy": policy,
    }


def prepare(args):
    global READ_PINS
    READ_PINS = {}
    try:
        return _prepare(args)
    finally:
        READ_PINS = None


def expected_metadata(original, record, review, ledger):
    metadata = json.loads(json.dumps(original["generation_metadata"]))
    for field in ("agent_review", "independent_review_sha256", "author_file_sha256"):
        if field in metadata:
            metadata["historical_" + field] = metadata.pop(field)
    metadata.update(
        publication="staged_for_review_only",
        claude_api_validation="pending",
        official_question_reproduction=False,
        benchmark_campaign={
            "run": "cgu-benchmark-20261014",
            "original_revision_id": original["revision_id"],
            "original_payload_sha256": digest(original["payload"]),
            "final_payload_sha256": record["final_payload_sha256"],
            "reference_mode": record["reference_mode"],
            "anchor_ids": record["benchmark_ids"],
            "author_decision": record["decision"],
            "change_reason": record["change_reason"],
            "learning_impact": record["learning_impact"],
            "change_kind": record.get(
                "change_kind",
                (
                    "payload"
                    if record["learning_impact"] == "payload_changed"
                    else "retained"
                ),
            ),
            "reasoning_before": record["reasoning_before"],
            "reasoning_after": record["reasoning_after"],
            "current_sources_checked": record.get("current_sources_checked", []),
            "independent_quality_review": review,
            "evidence_files": ledger["evidence_files"],
            "difficulty_is_empirical": False,
            "Claude_validation": "pending",
            "shard": ledger["shard"],
        },
    )
    return metadata


def topic_objectives_markdown(original, context):
    topics = {t["id"]: t for t in context["topics"]}
    parts = []
    for alignment in original["alignments"]:
        if alignment["role"] != "assesses":
            continue
        topic = topics[alignment["topic_revision_id"]]
        parts += [
            "**Conteúdo avaliado:** " + topic["title"],
            "",
            "**Objetivos efetivamente mapeados:**",
            "",
        ]
        objectives = {o["key"]: o["description"] for o in topic["objectives"]}
        for objective in alignment["objective_keys"]:
            require(objective in objectives, "Unknown assessed objective")
            parts.append(f"- `{objective}`: {objectives[objective]}")
        parts.append("")
    return "\n".join(parts)


def rubric_markdown(review):
    lines = [
        "**Veredito independente:** " + review["verdict"],
        "",
        "| Dimensão | Nota |",
        "|---|---|",
    ]
    for name in sorted(DIMENSIONS):
        score = review["scores"][name]
        lines.append(
            f"| {name} | {'não aplicável' if score is None else str(score) + '/3'} |"
        )
    return "\n".join(lines)


def export(args, data):
    output = Path(args.output).resolve()
    require(
        not output.exists(), "Output must be a new path; no overwrite/cleanup performed"
    )
    require(
        not output.is_relative_to(data["campaign"].resolve())
        and not output.is_relative_to(data["assembly"].resolve()),
        "Export may not overwrite source evidence",
    )
    output.parent.mkdir(parents=True, exist_ok=True)
    temporary = Path(
        tempfile.mkdtemp(prefix=output.name + "-building-", dir=output.parent)
    )
    path_map = {}

    def preserve(source, relative=None):
        source = Path(source).absolute()
        require(
            not any(component.is_symlink() for component in (source, *source.parents)),
            "Export source path replaced by symlink",
        )
        expected = data["read_pins"].get(str(source))
        require(
            expected is not None and file_hash(source) == expected,
            "Source changed after prepare or is unpinned",
        )
        if source.suffix == ".json":
            reject_private_rows(read(source))
        if str(source) in path_map:
            return path_map[str(source)]["portable_path"]
        if relative is None:
            if source.is_relative_to(data["campaign"].resolve()):
                relative = "evidence/" + str(source.relative_to(data["campaign"]))
            else:
                raise ValueError(
                    "External evidence needs an explicit portable target: "
                    + str(source)
                )
        target = temporary / relative
        require(
            target.resolve().is_relative_to(temporary.resolve()), "Unsafe portable path"
        )
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(source, target)
        require(
            file_hash(source) == expected and file_hash(target) == expected,
            "Copied proof bytes differ from prepared snapshot",
        )
        path_map[str(source)] = {
            "portable_path": relative,
            "sha256": file_hash(source),
            "byte_preserved": True,
            "absolute_paths_inside_file": "Historical evidence; resolve with this mapping. File bytes not rewritten.",
        }
        return relative

    def write(relative, value):
        target = temporary / relative
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n")

    try:
        preserve(data["context_path"], "baseline/context.json")
        preserve(data["validator_path"], "tools/build_cgu_benchmark_review.py")
        if data["policy_path"] is not None:
            preserve(data["policy_path"], "OVERLAP-POLICY.json")
        for source in sorted(data["selected_files"]):
            preserve(source)
        for name in (
            "PLAN.json",
            "canonical-anchors.json",
            "APPROVED.json",
            "packet-index.json",
            "review-index.json",
            "benchmark-general-original.json",
            "benchmark-infra-original.json",
            "benchmark-rubric-original.json",
            "BENCHMARK-NORMALIZATION.json",
        ):
            preserve(data["campaign"] / name)
        for name in ("decision-ledger.json", "SUMMARY.json", "batch-index.json"):
            preserve(data["assembly"] / name, "assembly/" + name)
        for name in (
            "changes.json",
            "SUMMARY.json",
            "staged-registry.json",
            "batch-index.json",
        ):
            source = data["prior"] / name
            if source.is_file():
                preserve(source, "previous-57/" + name)
        preserve(data["history_index"], "HISTORY-SELECTION.json")
        for row in data["history_entries"]:
            source = Path(row["path"])
            preserve(source, "history/" + row["sha256"][:12] + "-" + source.name)
        for source in args.history:
            require(
                Path(source).suffix in {".json", ".md", ".txt"},
                "History may contain audit/critic documents, not full official PDF/prose",
            )
            preserve(
                source, "history/" + file_hash(source)[:12] + "-" + Path(source).name
            )
        retain_lines = [
            "# Questões mantidas",
            "",
            "Enunciados e payloads preservados após solução e revisão independente.",
            "",
        ]
        for rid, r in data["frozen"].items():
            if r["decision"] == "retain":
                retain_lines += [
                    f"## {r['item_id']}",
                    "",
                    "**Original = proposta:** payload mantido byte semanticamente idêntico ao baseline conferido.",
                    "",
                    topic_objectives_markdown(data["originals"][rid], data["context"]),
                    "",
                    rubric_markdown(data["review"][rid]),
                    "",
                    question_markdown(r["payload"]),
                    "",
                    "**Decisão:** " + r["change_reason"],
                    "",
                    "**Mapeamento:** " + r["reference_mode"],
                    "",
                    "**Fontes e limites:**",
                    "",
                    "```json",
                    json.dumps(
                        {
                            "current_sources_checked": r.get(
                                "current_sources_checked", []
                            ),
                            "current_claim_support": r.get("current_claim_support"),
                            "independent_source_support": data["review"][rid].get(
                                "current_claim_support"
                            ),
                        },
                        ensure_ascii=False,
                        indent=2,
                    ),
                    "```",
                    "",
                ]
        (temporary / "RETAINED.md").write_text("\n".join(retain_lines))
        for batch, source, manifest in data["batches"]:
            preserve(source, "manifests/" + source.name)
            lines = [
                "# Revisão editorial — " + batch["name"],
                "",
                "Propostas para revisão humana. Claude/API pendente. Nenhuma publicação é inferida pelo export.",
                "",
                f"**Questões neste lote:** {len(manifest['contents'])}. **SHA-256 do manifesto:** `{batch['sha256']}`.",
                "",
            ]
            for item in manifest["contents"]:
                rid = item["expected_library_revision_id"]
                r = data["frozen"][rid]
                old = data["originals"][rid]
                lines += [
                    f"## {item['id']}",
                    "",
                    f"Revisão original: `{rid}`. Família: `{old['family_id']}`.",
                    "",
                    topic_objectives_markdown(old, data["context"]),
                    "",
                    rubric_markdown(data["review"][rid]),
                    "",
                    "### Original no banco",
                    "",
                    question_markdown(old["payload"]),
                    "",
                    "### Proposta selecionada",
                    "",
                    question_markdown(item["payload"]),
                    "",
                    "**Decisão:** " + r["decision"] + " — " + r["change_reason"],
                    "",
                    "**Mapeamento:** "
                    + r["reference_mode"]
                    + "; referências: "
                    + ", ".join(r["benchmark_ids"]),
                    "",
                    "**Demanda:** "
                    + r["reasoning_before"]
                    + " → "
                    + r["reasoning_after"],
                    "",
                    "**Impacto de aprendizagem:** "
                    + r["learning_impact"]
                    + ". Histórico de tentativas não é alterado neste export.",
                    "",
                    "**Fonte/justificativa atual:**",
                    "",
                    "```json",
                    json.dumps(
                        {
                            "current_sources_checked": r.get(
                                "current_sources_checked", []
                            ),
                            "current_claim_support": r.get("current_claim_support"),
                            "independent_source_support": data["review"][rid].get(
                                "current_claim_support"
                            ),
                            "source_support_scope": "Os limites da fonte do autor e do revisor são apresentados separadamente. Arquivos históricos preservados podem conter campos nulos; não foram saneados retroativamente.",
                        },
                        ensure_ascii=False,
                        indent=2,
                    ),
                    "```",
                    "",
                ]
            (temporary / ("REVIEW-" + batch["name"] + ".md")).write_text(
                "\n".join(lines)
            )
        overlaps = []
        for rid, previous in data["previous"].items():
            latest = data["frozen"][rid]
            overlaps.append(
                {
                    "original_revision_id": rid,
                    "item_id": latest["item_id"],
                    "previous_review_key": previous["review_key"],
                    "previous_proposed_revision_id": previous["revision_id"],
                    "previous_payload_sha256": digest(previous["after_payload"]),
                    "campaign_payload_sha256": latest["final_payload_sha256"],
                    "same_payload": previous["after_payload"] == latest["payload"],
                    "campaign_decision": latest["decision"],
                    "resolution": data["policy"].get(
                        rid,
                        {
                            "status": "pending_human_review",
                            "note": "Ambas propostas preservadas; prioridade ou descarte não inferidos.",
                        },
                    ),
                }
            )
        write("OVERLAP-14.json", overlaps)
        (temporary / "OVERLAP-14.md").write_text(
            "# Sobreposição com as propostas anteriores\n\n"
            "A campanha cobre originais. As novas questões do lote anterior permanecem separadas desse denominador. "
            "Este documento não cancela ou publica o lote anterior.\n\n"
            "| Item | Revisão original | Proposta anterior | Payload igual? | Decisão atual | Resolução |\n"
            "|---|---|---|---|---|---|\n"
            + "\n".join(
                f"| {r['item_id']} | {r['original_revision_id']} | {r['previous_review_key']} | {r['same_payload']} | {r['campaign_decision']} | {r['resolution'].get('status', 'specified')} |"
                for r in overlaps
            )
            + "\n"
        )
        counts = {
            "originals": len(data["originals"]),
            "independent_final_passes": len(data["review"]),
            "decisions": dict(Counter(r["decision"] for r in data["frozen"].values())),
            "reference_modes": dict(
                Counter(r["reference_mode"] for r in data["frozen"].values())
            ),
            "proposal_batches": len(data["batches"]),
            "demand_distribution": dict(
                Counter(r["reasoning_after"] for r in data["frozen"].values())
            ),
            "purposive_development_anchor_count": len(data["canonical"]["anchors"]),
            "thematic_anchor_topic_count": len(
                {
                    a.get("topic_mapping", {}).get("topic_revision_id")
                    for a in data["canonical"]["anchors"]
                    if a.get("topic_mapping", {}).get("topic_revision_id")
                }
            ),
            "previous_proposals": data["prior_change_count"],
            "overlapping_original_revisions": len(overlaps),
            "overlap_resolution_complete": bool(data["policy"])
            and all(r.get("resolved") is True for r in data["policy"].values()),
            "claude_validation": "pending",
            "database_staging": "not_inferred_from_export",
            "provider_calls_by_export": 0,
            "whole_original_cohort_semantically_reviewed": True,
            "does_not_establish": [
                "empirical_difficulty",
                "population_exam_fidelity",
                "ABCDE_fidelity_from_CE",
                "publication",
            ],
        }
        write("EXPORT-SUMMARY.json", counts)
        (temporary / "README.md").write_text(
            "# CGU — banco revisado para análise\n\n"
            f"Cobertura conferida: {counts['originals']} revisões originais, cada uma com decisão e revisão independente final aprovada. "
            "Essa declaração exige igualdade exata de IDs e hashes, e não usa contagens declaradas pelo autor.\n\n"
            f"Lotes de propostas: {counts['proposal_batches']}. Claude/API permanece pendente. "
            "Exportação documental não prova staging no banco, validação de fornecedor ou publicação.\n\n"
            f"O painel histórico contém {counts['purposive_development_anchor_count']} âncoras propositais de desenvolvimento e {counts['thematic_anchor_topic_count']} tópicos temáticos mapeados; não é amostra de frequência das provas. "
            f"Demanda editorial derivada: {counts['demand_distribution']}. Reconhecimento e aplicação delimitada predominam; não foram convertidos em dificuldade avançada por extensão de texto. "
            "Não há validação held-out, calibração de frequência ou dificuldade empírica, nem fidelidade integral de prova oficial demonstrada. A transferência CE não prova qualidade de distratores ABCDE. Claude e grounding via API permanecem pendentes. "
            "Cada REVIEW-*.md compara original e proposta. RETAINED.md documenta itens mantidos. OVERLAP-14 documenta os conflitos com o lote anterior.\n\n"
            "A autoridade atual do benchmark é canonical-anchors.json + APPROVED.json e os arquivos finais externos referidos por BENCHMARK-NORMALIZATION.json e HISTORY-SELECTION.json. Os benchmark-*-original.json são história substituída, não gates atuais; planos de80casos e rubricas locais0–2 não são a regra vigente. "
            "HISTORY-SELECTION.json fixa por hash o subconjunto de auditorias de fontes e cronologia de revisão; cópias em history/ preservam seus campos originais, inclusive nulos. "
            "Os arquivos de evidência são cópias byte a byte. Seus caminhos privados internos são históricos e não foram substituídos. "
            "Os caminhos relativos da campanha original correspondem ao prefixo evidence/ deste pacote. "
            "Use PORTABLE-PATH-MAP.json para localizar a cópia portável; a alteração de um caminho dentro de uma prova mudaria seu hash.\n\n"
            "Não foram incluídos tentativas, perfis, comentários, telemetria de estudantes ou previews completos da publicação. "
            "As referências oficiais contêm sinopses autorais e localizadores, sem reprodução integral de questões oficiais.\n"
        )
        write("PORTABLE-PATH-MAP.json", path_map)
        entries = [
            {
                "path": str(p.relative_to(temporary)),
                "sha256": file_hash(p),
                "bytes": p.stat().st_size,
            }
            for p in sorted(temporary.rglob("*"))
            if p.is_file()
        ]
        write(
            "EXPORT-FILES.json",
            {
                "files": entries,
                "note": "This manifest intentionally does not hash itself.",
            },
        )
        temporary.rename(output)
        return counts
    except Exception:
        # Preserve incomplete evidence for inspection; no overwrite or recursive deletion.
        raise


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("campaign", "assembly", "context", "prior", "output"):
        parser.add_argument("--" + name, type=Path, required=True)
    parser.add_argument("--expected", type=int, default=3900)
    parser.add_argument("--expected-overlaps", type=int, default=14)
    parser.add_argument("--overlap-policy", type=Path)
    parser.add_argument("--history-index", type=Path, required=True)
    parser.add_argument("--history", type=Path, nargs="*", default=[])
    action = parser.add_mutually_exclusive_group(required=True)
    action.add_argument("--check-only", action="store_true")
    action.add_argument("--export", action="store_true")
    args = parser.parse_args()
    require(
        all(
            getattr(args, name).is_absolute()
            for name in ("campaign", "assembly", "context", "prior", "output")
        ),
        "Absolute paths required",
    )
    data = prepare(args)
    print(
        json.dumps(
            export(args, data)
            if args.export
            else {
                "verified_originals": len(data["originals"]),
                "selected_passes": len(data["review"]),
                "batches": len(data["batches"]),
                "overlaps": len(data["previous"]),
                "written": False,
            }
        )
    )


if __name__ == "__main__":
    main()
