"""Compile a frozen replacement candidate; never approve, stage or publish it.

The four acceptance reports review exact per-record hashes. Their whole-input
hashes can predate a change in a different packet, so those hashes are retained
as history and never substituted for exact item/theory coverage here.
"""

import argparse
import copy
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import tempfile
import uuid

NAMESPACE = uuid.UUID("b71acade-246d-5ada-837c-1e24a3bd4b01")
SUBJECT = "0794dbc3-08d1-54f7-9c0c-3bd18a56a519"
AUTHORIZATION = "alright lets do 1 and 2."
RUN = "cgu-acceptance-20261015"
MAX_BYTES = 2_000_000
CONTENT_KEYS = {
    "id",
    "revision_id",
    "kind",
    "origin",
    "source_identity",
    "expected_library_revision_id",
    "payload",
    "family_id",
    "author_label",
    "generation_metadata",
    "alignments",
    "sources",
    "placements",
}


def read(path):
    return json.loads(Path(path).read_text())


def encoded(value):
    return json.dumps(value, ensure_ascii=False, indent=2) + "\n"


def digest(value):
    raw = json.dumps(
        value, ensure_ascii=False, sort_keys=True, separators=(",", ":")
    ).encode()
    return hashlib.sha256(raw).hexdigest()


def file_hash(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def identity(value):
    return str(uuid.uuid5(NAMESPACE, value))


def require(condition, message):
    if not condition:
        raise ValueError(message)


def write(path, value):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(encoded(value))


def unique(rows, key, label):
    result = {row[key]: row for row in rows}
    require(len(result) == len(rows), "Duplicate " + label)
    return result


def positive(value):
    return value is True or isinstance(value, dict) and value.get("pass") is True


def gate_reviews(paths, records, theory_payloads, expected_parts=4):
    """Require current exact items and all assigned theory bodies to pass."""
    require(len(paths) == expected_parts, "Four final acceptance reports required")
    wanted = unique(records, "original_revision_id", "repair record")
    approved, theory_approved, report_pins = {}, {}, []
    for path in paths:
        path = Path(path)
        require(path.is_file() and not path.is_symlink(), "Missing final report")
        report = read(path)
        require(report.get("model") == "gpt-6.1-sol", "Unexpected reviewer model")
        require(
            report.get("items") and report.get("theories"),
            "Incomplete report item/theory sections",
        )
        pin = {
            "file": "evidence/reviews/" + path.name,
            "sha256": file_hash(path),
            "review_mode": "revision_aware_prior_exposure",
            "scope": "exact per-record and per-theory hashes; no new blind claim",
        }
        report_pins.append(pin)
        for result in report["items"]:
            rid = result["original_revision_id"]
            require(
                rid in wanted and rid not in approved,
                "Duplicate or foreign reviewed item",
            )
            record = wanted[rid]
            require(
                result.get("reviewed_record_sha256") == digest(record),
                "Stale exact reviewed record: " + rid,
            )
            require(
                result.get("final_payload_sha256")
                == digest(record["payload"])
                == record["final_payload_sha256"],
                "Stale question payload",
            )
            require(result.get("verdict") == "pass", "Non-pass item: " + rid)
            require(
                result.get("answer_matches_author") is True
                and not result.get("ambiguity", False),
                "Unresolved answer",
            )
            key = (
                record["payload"].get("correct_boolean")
                if record["payload"]["format"] == "CE"
                else record["payload"]["correct_option_id"]
            )
            require(
                type(result.get("own_answer")) is type(key)
                and result["own_answer"] == key,
                "Wrong independent answer",
            )
            for field in [
                "objective_alignment_check",
                "reference_mode_check",
                "theory_prepares",
                "explanation_teaches",
            ]:
                require(positive(result.get(field)), "Missing positive " + field)
            scores = result.get("scores", {})
            required = {
                "wording",
                "conditions",
                "reasoning_fidelity",
                "explanation",
                "difficulty_rationale",
                "provenance_mapping",
            }
            required.add(
                "ce_logic" if record["payload"]["format"] == "CE" else "distractors"
            )
            require(
                all(
                    isinstance(scores.get(k), int)
                    and not isinstance(scores[k], bool)
                    and 2 <= scores[k] <= 3
                    for k in required
                ),
                "Applicable rubric minimum not met",
            )
            approved[rid] = {
                "report": pin,
                "reviewed_record_sha256": digest(record),
                "payload_sha256": digest(record["payload"]),
            }
        for result in report["theories"]:
            rid = result["revision_id"]
            require(rid in theory_payloads, "Foreign reviewed theory")
            require(result.get("decision") == "pass", "Non-pass theory: " + rid)
            require(
                result.get("payload_sha256") == digest(theory_payloads[rid]),
                "Stale theory payload: " + rid,
            )
            if rid in theory_approved:
                require(
                    theory_approved[rid]["payload_sha256"] == result["payload_sha256"],
                    "Conflicting theory review",
                )
            theory_approved[rid] = {
                "report": pin,
                "payload_sha256": result["payload_sha256"],
            }
    require(
        set(approved) == set(wanted), "Acceptance record review coverage incomplete"
    )
    return approved, theory_approved, report_pins


def archive_reviews(value):
    """Historical claims stay inspectable without becoming current approval."""
    if isinstance(value, list):
        return [archive_reviews(x) for x in value]
    if not isinstance(value, dict):
        return value
    out = {}
    for key, item in value.items():
        current_review = key in {
            "agent_review",
            "independent_review_sha256",
            "independent_quality_review",
            "review_artifact",
            "author_file_sha256",
            "validation_receipt",
        }
        out[("historical_" + key) if current_review else key] = archive_reviews(item)
    return out


def baseline_content(original, kind="question"):
    value = {
        "id": original.get("item_id", original.get("id")),
        "revision_id": original["revision_id"],
        "kind": kind,
        "origin": original["origin"],
        "expected_library_revision_id": original["revision_id"],
        "payload": copy.deepcopy(original["payload"]),
        "family_id": original["family_id"],
        "author_label": original["author_label"],
        "generation_metadata": copy.deepcopy(original["generation_metadata"]),
        "alignments": copy.deepcopy(original["alignments"]),
        "sources": copy.deepcopy(original["sources"]),
        "placements": copy.deepcopy(original["placements"]),
    }
    if original.get("source_identity") is not None:
        value["source_identity"] = original["source_identity"]
    return value


def add_sources(content, keys, new_sources, existing=None):
    attachments = copy.deepcopy(content["sources"])
    for key in keys:
        require(key in new_sources, "Unknown repair source key")
        source = new_sources[key]
        attachments.append(
            {"source_revision_id": source["revision_id"], "locator": source["locator"]}
        )
    attachments.extend(existing or [])
    seen = set()
    content["sources"] = [
        x
        for x in attachments
        if not (
            (x["source_revision_id"], x["locator"]) in seen
            or seen.add((x["source_revision_id"], x["locator"]))
        )
    ]
    require(1 <= len(content["sources"]) <= 30, "Invalid source attachment count")


def preserve_identity(original, content):
    for key in [
        "id",
        "kind",
        "origin",
        "source_identity",
        "family_id",
        "author_label",
        "alignments",
        "placements",
    ]:
        require(original.get(key) == content.get(key), "Baseline changed: " + key)
    require(
        content["expected_library_revision_id"] == original["revision_id"],
        "Wrong expected library revision",
    )


def compile_content(original, prior, record, approval, new_sources, existing=None):
    content = baseline_content(original, original.get("kind", "question"))
    baseline = copy.deepcopy(content)
    chosen = record["payload"] if record is not None else prior["payload"]
    content["payload"] = copy.deepcopy(chosen)
    metadata = archive_reviews(copy.deepcopy(prior["generation_metadata"]))
    campaign = metadata.get("benchmark_campaign")
    if campaign:
        campaign["historical_mapping_status"] = (
            "revalidated_in_acceptance_sample"
            if record
            else "provisional_not_revalidated"
        )
        if record:
            campaign["reference_mode"] = record["reference_mode"]
            campaign["anchor_ids"] = record["benchmark_ids"]
            campaign["final_payload_sha256"] = digest(chosen)
            campaign["learning_impact"] = (
                "payload_changed" if chosen != original["payload"] else "none"
            )
            campaign["change_kind"] = (
                "payload" if chosen != original["payload"] else "metadata_only"
            )
    acceptance = {
        "run": RUN,
        "baseline_revision_id": original["revision_id"],
        "baseline_payload_sha256": digest(original["payload"]),
        "final_payload_sha256": digest(chosen),
        "learning_impact": (
            "payload_changed" if chosen != original["payload"] else "none"
        ),
        "claude_api_validation": "pending",
        "scope": "local_candidate_not_final_approval",
    }
    if record:
        acceptance.update(
            reference_mode=record["reference_mode"],
            anchor_ids=record["benchmark_ids"],
            independent_acceptance_review=copy.deepcopy(approval),
            source_keys=record.get("repair_source_keys", []),
            author_change_reason=record.get("change_reason"),
            author_repair=record.get("repair"),
        )
        add_sources(
            content, record.get("repair_source_keys", []), new_sources, existing
        )
    else:
        acceptance["historical_bridge_status"] = "provisional_not_revalidated"
        acceptance["acceptance_sample_status"] = "outside_140_sample"
    metadata.update(
        publication="candidate_pending_final_independent_review",
        claude_api_validation="pending",
        acceptance_campaign=acceptance,
    )
    content["generation_metadata"] = metadata
    content["revision_id"] = identity(
        "revision:"
        + original["revision_id"]
        + ":"
        + digest(
            {
                "payload": chosen,
                "generation_metadata": metadata,
                "sources": content["sources"],
            }
        )
    )
    preserve_identity(baseline, content)
    return content


def batch_contents(contents, nodes, subject, release, new_sources, limit=100):
    """Declare each new source in the first batch that actually references it."""
    by_revision = {s["revision_id"]: s for s in new_sources.values()}
    declared, batches, group = set(), [], []

    def manifest(items, number):
        refs = {x["source_revision_id"] for c in items for x in c["sources"]}
        sources = [by_revision[r] for r in sorted(refs & set(by_revision) - declared)]
        return {
            "subject_id": subject,
            "expected_release_id": release,
            "release_id": identity("release:" + str(number) + ":" + digest(items)),
            "title": "CGU — aceitação local, lote " + str(number),
            "rationale": "Substituições de conteúdo revisadas por amostra exata; Claude pendente. Preserva árvore, contratos, identidades e adoções. Não constitui aprovação final nem publicação.",
            "topics": [],
            "nodes": copy.deepcopy(nodes),
            "sources": sources,
            "contents": items,
            "adoptions": [],
        }

    for content in contents:
        probe = manifest(group + [content], len(batches) + 1)
        if group and (len(group) >= limit or len(encoded(probe).encode()) > MAX_BYTES):
            ready = manifest(group, len(batches) + 1)
            batches.append(ready)
            declared.update(s["revision_id"] for s in ready["sources"])
            group = []
        group.append(content)
        require(
            len(encoded(manifest(group, len(batches) + 1)).encode()) <= MAX_BYTES,
            "Single content exceeds batch byte bound",
        )
    if group:
        ready = manifest(group, len(batches) + 1)
        batches.append(ready)
        declared.update(s["revision_id"] for s in ready["sources"])
    require(declared == set(by_revision), "Unused new source declaration")
    return batches


def runtime_validate(repository, paths):
    script = """const fs=require('fs');
const {parseManifest,digest}=require('./backend/src/services/studies/contracts');
const {assertFrozenAcceptanceManifest}=require('./backend/src/services/studies/acceptance-contracts');
const files=JSON.parse(fs.readFileSync(0,'utf8'));
console.log(JSON.stringify(files.map(file=>{const m=parseManifest(JSON.parse(fs.readFileSync(file,'utf8')));assertFrozenAcceptanceManifest(m,m);return {file,manifest_hash:digest(m)};})));
"""
    result = subprocess.run(
        [str(repository / "backend/node_modules/.bin/tsx"), "--eval", script],
        cwd=repository,
        input=json.dumps([str(p) for p in paths]),
        text=True,
        capture_output=True,
        check=True,
    )
    return json.loads(result.stdout)


def load_published_assets(repository, context):
    """No database access: recover published definitions from exact local files."""
    base = repository / "supabase/study-content"
    paths = sorted((base / "cgu-infra-development-20261013/manifests").glob("*.json"))
    paths += sorted((base / "cgu-activation-20261014").glob("batch-*/manifest.json"))
    published_sources = {s["id"]: s for s in context["sources"]}
    published_theories = {t["revision_id"]: t for t in context["theories"]}
    catalog, theories, inputs = {}, {}, []
    for path in paths:
        data = read(path)
        used = False
        for source in data.get("sources", []):
            rid = source["revision_id"]
            if rid in published_sources:
                require(
                    hashlib.sha256(source["excerpt"].encode()).hexdigest()
                    == published_sources[rid]["checksum"],
                    "Published source excerpt changed",
                )
                if rid in catalog:
                    require(catalog[rid] == source, "Conflicting source definition")
                catalog[rid] = source
                used = True
        for content in data.get("contents", []):
            rid = content["revision_id"]
            if rid in published_theories:
                current = published_theories[rid]
                require(
                    content["payload"] == current["payload"]
                    and content["placements"] == current["placements"]
                    and content["alignments"] == current["alignments"],
                    "Published theory differs from frozen context",
                )
                require(
                    rid not in theories or theories[rid] == content,
                    "Conflicting published theory",
                )
                theories[rid] = content
                used = True
        if used:
            inputs.append(
                {"file": str(path.relative_to(repository)), "sha256": file_hash(path)}
            )
    require(
        set(catalog) == set(published_sources), "Published source catalog incomplete"
    )
    return theories, catalog, inputs


def compile_candidate(repository, acceptance, output, review_paths):
    benchmark = repository / "supabase/study-content/cgu-benchmark-20261014"
    prior_index_path = benchmark / "assembly/batch-index.json"
    prior_index = read(prior_index_path)
    require(len(prior_index["batches"]) == 39, "Frozen 39-batch input required")
    baseline_path = benchmark / "baseline/context.json"
    baseline = read(baseline_path)
    require(
        file_hash(baseline_path)
        == read(benchmark / "canonical-anchors.json")["context_sha256"],
        "Original baseline changed",
    )
    theory_context = read(acceptance / "theory-context.json")
    require(
        baseline["release_id"]
        == prior_index["expected_release_id"]
        == theory_context["release_id"],
        "Baseline release mismatch",
    )
    require(
        baseline["subject_id"] == prior_index["subject_id"] == SUBJECT
        and theory_context["subject_id"] == SUBJECT,
        "Wrong subject",
    )
    require(baseline["nodes"] == theory_context["nodes"], "Frozen node context differs")
    original_by_rid = unique(baseline["bank"], "revision_id", "baseline revision")
    require(len(original_by_rid) == 3900, "Exact 3900-question baseline required")
    require(len(theory_context["memberships"]) == 4096, "Exact 4096 adoptions required")
    records = read(acceptance / "repairs/final-records.json")
    repaired = unique(records, "original_revision_id", "repaired question")
    require(len(repaired) == 140, "Exact 140 repaired records required")
    theory_repairs = read(acceptance / "repairs/theory-revisions.json")
    require(len(theory_repairs) == 5, "Exact five theory revisions required")
    payloads = {t["revision_id"]: t["payload"] for t in theory_context["theories"]}
    payloads.update({t["prior_revision_id"]: t["payload"] for t in theory_repairs})
    approvals, theory_approvals, review_pins = gate_reviews(
        review_paths, records, payloads
    )
    require(
        all(t["prior_revision_id"] in theory_approvals for t in theory_repairs),
        "Missing exact revised theory approval",
    )
    prior, input_pins = {}, []
    for entry in prior_index["batches"]:
        path = benchmark / "manifests" / entry["file"]
        require(file_hash(path) == entry["sha256"], "Frozen prior manifest changed")
        manifest = read(path)
        require(
            not manifest["sources"]
            and not manifest["topics"]
            and not manifest["adoptions"]
            and manifest["nodes"] == baseline["nodes"],
            "Unexpected prior manifest shape",
        )
        for content in manifest["contents"]:
            rid = content["expected_library_revision_id"]
            require(
                rid in original_by_rid and rid not in prior,
                "Duplicate/foreign original target",
            )
            preserve_identity(
                baseline_content(original_by_rid[rid]),
                dict(content, author_label=original_by_rid[rid]["author_label"]),
            )
            prior[rid] = content
        input_pins.append(
            {"file": str(path.relative_to(repository)), "sha256": entry["sha256"]}
        )
    require(len(prior) == 3763, "Frozen 3763 prior replacements required")
    published_theories, catalog, published_pins = load_published_assets(
        repository, theory_context
    )
    new_source_records = read(acceptance / "repairs/sources-needed.json")
    require(len(new_source_records) == 5, "Exactly five new author references required")
    new_sources = {}
    for source in new_source_records:
        require(
            source["kind"] == "author_reference", "New source must be author_reference"
        )
        new_sources[source["key"]] = dict(
            source,
            id=identity("source:" + source["key"]),
            revision_id=identity("source-revision:" + digest(source)),
        )
    require(len(new_sources) == 5, "Duplicate new source key")
    reconciliation = read(acceptance / "RECONCILIATION.json")
    prior_changes = {
        r["existing_revision_id"]: r
        for r in read(
            repository / "supabase/study-content/cgu-past-exams-20261014/changes.json"
        )
        if r.get("existing_revision_id")
    }
    require(
        len(reconciliation) == 14
        and sum(x["selected"] == "previous57" for x in reconciliation) == 13,
        "Exact overlap selections required",
    )
    for selected in reconciliation:
        if selected["selected"] == "previous57":
            rid = selected["original_revision_id"]
            require(
                repaired[rid]["payload"] == prior_changes[rid]["after_payload"],
                "Selected previous57 payload changed",
            )
    contents = []
    all_rids = sorted(set(prior) | set(repaired))
    for rid in all_rids:
        original = original_by_rid[rid]
        record = repaired.get(rid)
        if record:
            require(
                record["item_id"] == original["item_id"]
                and record["family_id"] == original["family_id"],
                "Repair stable identity changed",
            )
            require(
                record["payload"]["format"] == original["payload"]["format"],
                "Question format changed",
            )
            require(
                any(
                    a["topic_revision_id"] == record["topic_revision_id"]
                    for a in original["alignments"]
                ),
                "Repair topic identity changed",
            )
        # The prior campaign deliberately retained some items. Add one only when
        # the selected repaired payload now actually differs from the baseline.
        if rid not in prior and record["payload"] == original["payload"]:
            continue
        contents.append(
            compile_content(
                original,
                prior.get(rid, baseline_content(original)),
                record,
                approvals.get(rid),
                new_sources,
            )
        )
    for repair in sorted(theory_repairs, key=lambda t: t["prior_revision_id"]):
        rid = repair["prior_revision_id"]
        require(rid in published_theories, "Missing full original theory identity")
        old = published_theories[rid]
        original = dict(old, item_id=old["id"])
        content = baseline_content(original, "theory")
        frozen = copy.deepcopy(content)
        content["payload"] = repair["payload"]
        require(
            digest(repair["payload"]) == repair["final_payload_sha256"],
            "Theory repair hash stale",
        )
        content["generation_metadata"] = archive_reviews(old["generation_metadata"])
        content["generation_metadata"].update(
            publication="candidate_pending_final_independent_review",
            claude_api_validation="pending",
            acceptance_campaign={
                "run": RUN,
                "baseline_revision_id": rid,
                "final_payload_sha256": digest(repair["payload"]),
                "learning_impact": "payload_changed",
                "source_keys": repair["source_keys"],
                "exact_changes": repair["exact_changes"],
                "independent_acceptance_review": theory_approvals[rid],
                "claude_api_validation": "pending",
                "scope": "local_candidate_not_final_approval",
            },
        )
        add_sources(content, repair["source_keys"], new_sources)
        content["revision_id"] = identity(
            "theory:"
            + rid
            + ":"
            + digest(
                {
                    "payload": repair["payload"],
                    "sources": content["sources"],
                    "metadata": content["generation_metadata"],
                }
            )
        )
        preserve_identity(frozen, content)
        contents.append(content)
    require(
        len({c["id"] for c in contents}) == len(contents),
        "Duplicate stable candidate item",
    )
    require(
        len({c["revision_id"] for c in contents}) == len(contents),
        "Duplicate candidate revision",
    )
    require(
        all(c["revision_id"] != c["expected_library_revision_id"] for c in contents),
        "New revision required",
    )
    require(
        all(
            s["source_revision_id"] in catalog
            or s["source_revision_id"]
            in {x["revision_id"] for x in new_sources.values()}
            for c in contents
            for s in c["sources"]
        ),
        "Unknown source revision attachment",
    )
    memberships = {a["item_id"]: a for a in theory_context["memberships"]}
    require(
        all(
            c["id"] in memberships
            and memberships[c["id"]]["revision_id"] == c["expected_library_revision_id"]
            and memberships[c["id"]]["placements"] == c["placements"]
            for c in contents
        ),
        "Baseline adoption identity or placement changed",
    )
    batches = batch_contents(
        contents, baseline["nodes"], SUBJECT, baseline["release_id"], new_sources
    )
    output = Path(output)
    require(not output.exists(), "Refusing to overwrite frozen candidate")
    output.parent.mkdir(parents=True, exist_ok=True)
    require(
        not (output.parent / "FINAL-APPROVAL.json").exists(),
        "Unexpected external final approval",
    )
    with tempfile.TemporaryDirectory(
        prefix=".candidate-build-", dir=output.parent
    ) as temporary:
        staging = Path(temporary) / "candidate"
        staging.mkdir()
        paths, entries = [], []
        for number, manifest in enumerate(batches, 1):
            name = "cgu-acceptance-" + str(number).zfill(3)
            path = staging / (name + ".json")
            write(path, manifest)
            paths.append(path)
            entries.append(
                {
                    "name": name,
                    "file": path.name,
                    "sha256": file_hash(path),
                    "idempotency_key": identity("idempotency:" + digest(manifest)),
                }
            )
        validation = runtime_validate(repository, paths)
        for entry, result in zip(entries, validation):
            entry["manifest_hash"] = result["manifest_hash"]
        evidence_pins = []
        candidates = [
            acceptance / name
            for name in [
                "SAMPLE-SELECTION.json",
                "RECONCILIATION.json",
                "overlap-comparison.json",
                "overlap-label-key.json",
                "REVIEW-PROTOCOL.md",
                "repair-input.json",
                "theory-context.json",
            ]
        ]
        candidates += sorted((acceptance / "repairs").glob("*.json"))
        candidates += sorted((acceptance / "reviews").glob("*.json"))
        candidates += [
            p
            for folder in sorted(acceptance.glob("acceptance-*"))
            if folder.is_dir()
            for p in sorted(folder.glob("*.json"))
        ]
        for source in candidates:
            require(
                source.is_file() and not source.is_symlink(),
                "Missing evidence artifact",
            )
            relative = Path("evidence") / source.relative_to(acceptance)
            target = staging / relative
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(source, target)
            evidence_pins.append({"file": str(relative), "sha256": file_hash(target)})
        index = {
            "schema": "local-cgu-acceptance-candidate-v1",
            "subject_id": SUBJECT,
            "expected_release_id": baseline["release_id"],
            "expected_adoption_count": 4096,
            "batches": entries,
            "claude_api_validation": "pending",
            "final_approval": "not_created_requires_independent_frozen_candidate_review",
            "review_evidence": review_pins,
            "hash_conventions": {
                "record_payload_sha256": "Python sorted-key compact UTF-8 JSON",
                "manifest_hash": "Runtime contracts.digest after parseManifest",
            },
            "review_binding_policy": "Exact per-record and per-theory hashes required; whole-file hashes from reports may predate changes only in another partition and are historical context.",
            "counts": {
                "questions": sum(c["kind"] == "question" for c in contents),
                "theories": 5,
                "revalidated_question_records": 140,
                "new_sources": 5,
                "topics": 0,
                "adoptions": 0,
                "taxonomy_extensions": 0,
            },
            "source_catalog": list(new_sources.values()),
            "source_attachments": [
                {
                    "item_id": c["id"],
                    "revision_id": c["revision_id"],
                    "sources": c["sources"],
                }
                for c in contents
            ],
            "inputs": {
                "prior_index": {
                    "file": str(prior_index_path.relative_to(repository)),
                    "sha256": file_hash(prior_index_path),
                },
                "prior_manifests": input_pins,
                "published_manifest_definitions": published_pins,
                "evidence": evidence_pins,
            },
            "learning_impact": {
                "payload_changed": sum(
                    c["payload"]
                    != (
                        original_by_rid[c["expected_library_revision_id"]]["payload"]
                        if c["kind"] == "question"
                        else published_theories[c["expected_library_revision_id"]][
                            "payload"
                        ]
                    )
                    for c in contents
                )
            },
        }
        write(staging / "batch-index.json", index)
        index_sha = file_hash(staging / "batch-index.json")
        shutil.move(staging, output)
    write(
        output.parent / "AUTHORIZATION.json",
        {
            "scope": "local_cgu_acceptance_only",
            "user_instruction_literal": AUTHORIZATION,
            "candidate_index_sha256": index_sha,
            "authorization_interpretation": "Scope authorization from the user; does not substitute for independent final candidate approval.",
            "claude_api_validation": "pending",
        },
    )
    return {
        "candidate_index_sha256": index_sha,
        "batches": len(batches),
        "contents": len(contents),
        "questions": index["counts"]["questions"],
        "theories": 5,
        "new_sources": 5,
        "final_approval_created": False,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--repository", required=True, type=Path)
    parser.add_argument("--acceptance", required=True, type=Path)
    parser.add_argument("--output", required=True, type=Path)
    parser.add_argument("--reviews", nargs=4, required=True, type=Path)
    args = parser.parse_args()
    require(
        all(
            p.is_absolute()
            for p in [args.repository, args.acceptance, args.output, *args.reviews]
        ),
        "Absolute paths required",
    )
    print(
        json.dumps(
            compile_candidate(
                args.repository, args.acceptance, args.output, args.reviews
            )
        )
    )


if __name__ == "__main__":
    main()
