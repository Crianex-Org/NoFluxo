"""Explicit local, key-aware editorial revisions of accepted source questions.

No provider calls, database mutations, import or publication. Original blind
solver/diagnostics never change. Inputs are a reviewed archive, reconciled key
snapshot and a current
base assembly row. Direct identities are coordinator claims, never native proofs.

Public workflow:
  packet = plan_revision(archive, keys, base_row, decision, work=None)
  revision = collect_revision(packet, archive, keys, base_row, work, actor)
  packet = plan_review(archive, keys, base_row, revision, work=None)
  review = collect_review(packet, archive, keys, base_row, result, work, actor)
  assembly = assemble_overlay(archive, keys, baseassembly, work)
  canonical_row = validate_row_overlay(archive, keys, base_row, overlay_row)

Decisions require number, disposition, rationale, resolved_uncertainty_indexes,
remaining_blockers and notes. Optional sources are bibliographic strings and
proposed_solution uses the existing public solution shape. Review results require
verdict, seven checks, findings and exact original-index uncertainty_adjudications
with verdict resolved/blocker/uncertain and evidence. Existing diagnostic pass is
not an editorial acceptance. Work paths hold immutable packets/results only.

An accepted overlay updates explanation/distractor_explanations and effective_*
while preserving original_*, original blind_solver and diagnostic_review. Untouched
rows remain identical to a current authoritative base. Importers must supply that
separate base and call validate_row_overlay; stripping fields is not validation.
"""

from __future__ import annotations

import copy
from pathlib import Path

import transcription_enrichment as flow

SCHEMA = "transcription-editorial-v1"
DISPOSITIONS = {"accept_existing_with_notes", "correct_solution", "retain_hold"}
CHECKS = flow.CHECKS | {"uncertainty_resolution"}
REMOVABLE_HOLDS = {
    "solver_key_disagreement",
    "solver_uncertainty",
    "missing_blind_solver",
    "solution_review_not_passed",
    "stale_solution_review",
    "same_author_and_reviewer",
}


def _fields(value, fields):
    flow.require_fields(value, fields)


def _strings(value, maximum=100):
    if not isinstance(value, list) or len(value) > maximum:
        raise ValueError("INVALID_EDITORIAL_STRING_LIST")
    for text in value:
        flow.text(text, 5000)


def _artifact(artifact, archive, stage):
    if not isinstance(artifact, dict) or artifact["packet"]["stage"] != stage:
        raise ValueError("ORIGINAL_ARTIFACT_STAGE_MISMATCH")
    flow.validate_execution(artifact["execution"])
    flow.validate_result(artifact["packet"], archive, artifact["output"])
    if artifact["output_sha256"] != flow.digest(artifact["output"]):
        raise ValueError("ORIGINAL_ARTIFACT_CHANGED")
    if artifact["execution"]["executor"] == "api" and not flow.verified_api_execution(
        artifact
    ):
        raise ValueError("ORIGINAL_API_EVIDENCE_UNVERIFIED")
    return artifact


def _context(archive, keys, base_row):
    if set(base_row) & {
        "editorial_revision",
        "editorial_review",
        "effective_solution",
        "base_row_sha256",
        "original_holds",
    }:
        raise ValueError("EDITORIAL_BASE_MUST_BE_ORIGINAL_ASSEMBLY")
    question = flow.question_by_id(archive, base_row["question_id"])
    fingerprint = flow.question_fingerprint(question, archive)
    selected = [
        r
        for r in keys["questions"]
        if (r["exam_id"], r["question_id"]) == (question["exam"], question["id"])
    ]
    if len(selected) != 1:
        raise ValueError("EDITORIAL_KEY_COVERAGE_MISMATCH")
    key = selected[0]
    if (
        base_row["question_sha256"] != fingerprint
        or key["question_sha256"] != fingerprint
        or base_row["transcript"] != question
        or base_row["official_key"] != key
    ):
        raise ValueError("STALE_EDITORIAL_BASE_SOURCE_OR_KEY")
    source = flow.source_context(archive, question)
    solver = _artifact(base_row["blind_solver"], archive, "blind_solver")
    if solver["packet"]["question_id"] != base_row["question_id"]:
        raise ValueError("FOREIGN_ORIGINAL_SOLVER")
    if (
        base_row.get("explanation")
        != flow.render_steps(solver["output"]["result"]["steps"])
        or base_row.get("distractor_explanations")
        != solver["output"]["result"]["distractor_explanations"]
        or base_row.get("answer_blind") != source["answer_blind"]
    ):
        raise ValueError("BASE_SOLUTION_PROJECTION_CHANGED")
    for field, stage in (
        ("solution_review", "solution_review"),
        ("diagnostic_review", "solution_diagnostic"),
    ):
        if base_row.get(field):
            _artifact(base_row[field], archive, stage)
            if base_row[field]["packet"]["question_id"] != base_row["question_id"]:
                raise ValueError("FOREIGN_ORIGINAL_REVIEW")
    dependencies = {
        "question_sha256": fingerprint,
        "source_context_sha256": flow.digest(source),
        "original_solver_output_sha256": solver["output_sha256"],
        "original_solver_artifact_sha256": flow.digest(solver),
        "official_key_sha256": flow.digest(key),
        "original_review_sha256": (
            flow.digest(base_row["solution_review"])
            if base_row.get("solution_review")
            else None
        ),
        "original_diagnostic_sha256": (
            flow.digest(base_row["diagnostic_review"])
            if base_row.get("diagnostic_review")
            else None
        ),
    }
    return question, key, solver, source, dependencies


def _solution(archive, question, value):
    # Reuse only the public solution validator. This synthetic packet is NEVER
    # stored as a new blind solve or used as evidence of answer blindness.
    packet = flow.seal(
        "blind_solver",
        question,
        archive,
        flow.source_context(archive, question),
        {},
        flow.SOLVER_PROMPT,
    )
    envelope = {
        k: packet[k]
        for k in ("schema_version", "stage", "question_id", "packet_sha256")
    }
    envelope["result"] = value
    flow.validate_result(packet, archive, envelope)
    return copy.deepcopy(value)


def _revision_result(archive, question, solver, decision):
    required = {
        "number",
        "disposition",
        "rationale",
        "resolved_uncertainty_indexes",
        "remaining_blockers",
        "notes",
    }
    if (
        not isinstance(decision, dict)
        or not required <= set(decision)
        or set(decision) - required - {"sources", "proposed_solution"}
    ):
        raise ValueError("INVALID_EDITORIAL_DECISION_FIELDS")
    if (
        type(decision["number"]) is not int
        or decision["number"] != question["printed_number"]
        or decision["disposition"] not in DISPOSITIONS
    ):
        raise ValueError("UNSUPPORTED_EDITORIAL_DECISION")
    flow.text(decision["rationale"], 12000)
    for field in ("remaining_blockers", "notes"):
        _strings(decision[field])
    _strings(decision.get("sources", []))
    original = solver["output"]["result"]
    uncertainty = original["uncertainties"]
    resolved = decision["resolved_uncertainty_indexes"]
    if (
        not isinstance(resolved, list)
        or any(type(i) is not int or i < 0 or i >= len(uncertainty) for i in resolved)
        or len(resolved) != len(set(resolved))
    ):
        raise ValueError("INVALID_UNCERTAINTY_INDEXES")
    disposition = decision["disposition"]
    if disposition == "accept_existing_with_notes" and set(resolved) != set(
        range(len(uncertainty))
    ):
        raise ValueError("ACCEPT_NOTES_REQUIRES_COMPLETE_UNCERTAINTY_SCOPE")
    if disposition == "correct_solution":
        if "proposed_solution" not in decision:
            raise ValueError("CORRECT_SOLUTION_REQUIRED")
        solution = _solution(archive, question, decision["proposed_solution"])
    else:
        if "proposed_solution" in decision:
            raise ValueError("PROPOSED_SOLUTION_REQUIRES_CORRECTION_DISPOSITION")
        solution = copy.deepcopy(original)
        solution["uncertainties"] = [
            u for i, u in enumerate(uncertainty) if i not in resolved
        ]
    records = [
        {"index": i, "text": text, "resolved_by_author": i in resolved}
        for i, text in enumerate(uncertainty)
    ]
    return {
        "mode": "key_aware_editorial",
        "disposition": disposition,
        "rationale": decision["rationale"],
        "solution": solution,
        "original_uncertainties": records,
        "editorial_notes": [
            {"original_uncertainty_index": i, "text": uncertainty[i]} for i in resolved
        ]
        + [
            {"original_uncertainty_index": None, "text": note}
            for note in decision["notes"]
        ],
        "remaining_blockers": copy.deepcopy(decision["remaining_blockers"]),
        "sources": copy.deepcopy(decision.get("sources", [])),
    }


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


def _store_packet(work, packet):
    if work is not None:
        flow.write_once(
            Path(work) / "editorial_packets" / (packet["packet_sha256"] + ".json"),
            packet,
        )
    return packet


def plan_revision(archive, keys, base_row, decision, work=None):
    """Return a sealed revision packet; optionally persist it under work."""
    question, key, solver, source, dependencies = _context(archive, keys, base_row)
    result = _revision_result(archive, question, solver, decision)
    return _store_packet(
        work,
        _seal(
            "editorial_revision",
            base_row["question_id"],
            dependencies,
            {
                "source": source,
                "official_key": key,
                "original_solver": copy.deepcopy(solver),
                "original_review": copy.deepcopy(base_row.get("solution_review")),
                "original_diagnostic": copy.deepcopy(base_row.get("diagnostic_review")),
                "decision": copy.deepcopy(decision),
                "revision": result,
            },
        ),
    )


def _packet(packet, stage):
    _fields(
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
        raise ValueError("EDITORIAL_PACKET_CHANGED")


def _execution(actor):
    flow.text(actor, 300)
    return {
        "executor": "direct",
        "actor_claim": actor,
        "identity_attestation": "coordinator_claim_only",
        "platform_cost": "unknown",
    }


def _validate_revision(packet, archive, keys, base_row):
    _packet(packet, "editorial_revision")
    expected = plan_revision(archive, keys, base_row, packet["inputs"]["decision"])
    if packet != expected:
        raise ValueError("STALE_EDITORIAL_REVISION")
    return packet["inputs"]["revision"]


def collect_revision(packet, archive, keys, base_row, work, actor):
    """Store a validated deterministic key-aware revision with direct identity."""
    result = _validate_revision(packet, archive, keys, base_row)
    artifact = {
        "packet": copy.deepcopy(packet),
        "result": copy.deepcopy(result),
        "output_sha256": flow.digest(result),
        "execution": _execution(actor),
    }
    flow.write_once(
        Path(work) / "editorial_results" / (packet["packet_sha256"] + ".json"), artifact
    )
    return artifact


def _revision_artifact(artifact, archive, keys, base_row):
    result = _validate_revision(artifact["packet"], archive, keys, base_row)
    if artifact["result"] != result or artifact["output_sha256"] != flow.digest(result):
        raise ValueError("EDITORIAL_REVISION_RESULT_CHANGED")
    if artifact["execution"] != _execution(artifact["execution"]["actor_claim"]):
        raise ValueError("EDITORIAL_EXECUTION_OVERCLAIM")
    return artifact


def plan_review(archive, keys, base_row, revision, work=None):
    """Seal exact source, key, revision and original evidence for a new actor."""
    _revision_artifact(revision, archive, keys, base_row)
    _, _, _, _, dependencies = _context(archive, keys, base_row)
    dependencies = {**dependencies, "editorial_revision_sha256": flow.digest(revision)}
    return _store_packet(
        work,
        _seal(
            "editorial_review",
            base_row["question_id"],
            dependencies,
            {
                "revision": copy.deepcopy(revision),
                "required_checks": sorted(CHECKS),
                "instruction": "Key-aware independent editorial audit: adjudicate every original uncertainty by index; verify corrected science and each note. A diagnostic pass alone is insufficient.",
            },
        ),
    )


def _review_result(packet, result):
    _fields(result, {"verdict", "checks", "findings", "uncertainty_adjudications"})
    _fields(result["checks"], CHECKS)
    verdicts = []
    for check in result["checks"].values():
        _fields(check, {"verdict", "evidence"})
        if check["verdict"] not in {"pass", "fail", "uncertain"}:
            raise ValueError("INVALID_EDITORIAL_CHECK")
        flow.text(check["evidence"], 5000)
        verdicts.append(check["verdict"])
    _strings(result["findings"])
    expected = packet["inputs"]["revision"]["result"]["original_uncertainties"]
    resolutions = result["uncertainty_adjudications"]
    if not isinstance(resolutions, list) or len(resolutions) != len(expected):
        raise ValueError("EDITORIAL_UNCERTAINTY_REVIEW_COVERAGE")
    seen = set()
    for resolution in resolutions:
        _fields(resolution, {"index", "verdict", "evidence"})
        index = resolution["index"]
        if (
            type(index) is not int
            or index not in range(len(expected))
            or index in seen
            or resolution["verdict"] not in {"resolved", "blocker", "uncertain"}
        ):
            raise ValueError("EDITORIAL_UNCERTAINTY_REVIEW_COVERAGE")
        seen.add(index)
        flow.text(resolution["evidence"], 5000)
        verdicts.append(
            {"resolved": "pass", "blocker": "fail", "uncertain": "uncertain"}[
                resolution["verdict"]
            ]
        )
    aggregate = (
        "fail"
        if "fail" in verdicts
        else ("uncertain" if "uncertain" in verdicts else "pass")
    )
    if result["verdict"] != aggregate or (
        aggregate != "pass" and not result["findings"]
    ):
        raise ValueError("CONTRADICTORY_EDITORIAL_REVIEW")
    return result


def collect_review(packet, archive, keys, base_row, result, work, actor):
    """Store a complete independent seven-check, indexed editorial review."""
    _packet(packet, "editorial_review")
    revision = packet["inputs"]["revision"]
    if packet != plan_review(archive, keys, base_row, revision):
        raise ValueError("STALE_EDITORIAL_REVIEW")
    _review_result(packet, result)
    if actor == revision["execution"]["actor_claim"]:
        raise ValueError("EDITORIAL_AUTHOR_CANNOT_REVIEW_SELF")
    artifact = {
        "packet": copy.deepcopy(packet),
        "result": copy.deepcopy(result),
        "output_sha256": flow.digest(result),
        "execution": _execution(actor),
    }
    flow.write_once(
        Path(work) / "editorial_results" / (packet["packet_sha256"] + ".json"), artifact
    )
    return artifact


def _classification_holds(archive, question, classification):
    if classification is None:
        return ["missing_top60_jev_classification"]
    try:
        _artifact(classification, archive, "classification_jev")
        decision = flow.topics.parse_jev(
            classification["packet"]["inputs"]["jev_envelope"],
            classification["output"]["result"]["provider_response"],
        )
        holds = []
        if decision["status"] != "mapped" or decision["provisional"]:
            holds.append("classification_abstained_or_provisional")
        if not flow.verified_native_jev_execution(classification):
            holds.append("classification_provider_evidence_unverified")
        import transcription_embeddings as embeddings

        inputs = classification["packet"]["inputs"]
        taxonomy = flow.read(inputs["taxonomy_path"])
        query = flow.embedding_inputs(archive, taxonomy, [flow.qid(question)])[
            "queries"
        ][0]["input"]
        if not embeddings.verify_evidence(
            inputs.get("embedding_evidence"),
            taxonomy,
            query,
            flow.question_fingerprint(question, archive),
            inputs["query_embedding"],
            inputs["query_profile"],
        ):
            holds.append("embedding_provider_evidence_unverified")
        return holds
    except (ValueError, KeyError, TypeError, OSError):
        return ["classification_provider_evidence_unverified"]


def _original_solution_holds(base, key, solver):
    """Do not trust an edited assembly's status or missing hold strings."""
    holds = []
    if solver["output"]["result"]["answer"] != key["answer"]:
        holds.append("solver_key_disagreement")
    if solver["output"]["result"]["uncertainties"]:
        holds.append("solver_uncertainty")
    review = base.get("solution_review")
    if not review or review["output"]["result"]["verdict"] != "pass":
        holds.append("solution_review_not_passed")
    elif review["packet"]["dependencies"] != {
        "key_record_sha256": flow.digest(key),
        "solver_output_sha256": solver["output_sha256"],
    }:
        holds.append("stale_solution_review")
    elif review["execution"]["actor_claim"] == solver["execution"]["actor_claim"]:
        holds.append("same_author_and_reviewer")
    return holds


def _overlay_row(archive, keys, base, revision=None, review=None):
    question, key, solver, _, _ = _context(archive, keys, base)
    original_holds = list(base["holds"])
    holds = set(original_holds)
    solution_holds = _original_solution_holds(base, key, solver)
    holds.update(solution_holds)
    if key["status"] != "reconciled":
        holds.add("official_key:" + key["status"])
    holds.update(_classification_holds(archive, question, base.get("classification")))
    if (
        archive["exams"][question["exam"]].get("identity_requires_source_review", False)
        is not False
    ):
        holds.add("source_identity_requires_review")
    if revision is None:
        if review is not None:
            raise ValueError("ORPHAN_EDITORIAL_REVIEW")
        row = copy.deepcopy(base)
        status = "held" if holds else "ready_for_editorial_review"
        solution_status = (
            "reviewed"
            if not solution_holds and key["status"] == "reconciled"
            else "unreviewed"
        )
        if set(base["holds"]) != holds:
            row["holds"] = sorted(holds)
        row["status"] = status
        row["solution_status"] = solution_status
        return row
    _revision_artifact(revision, archive, keys, base)
    if review is not None:
        _packet(review["packet"], "editorial_review")
        if review["packet"] != plan_review(archive, keys, base, revision):
            raise ValueError("STALE_EDITORIAL_REVIEW")
        _review_result(review["packet"], review["result"])
        if review["output_sha256"] != flow.digest(review["result"]) or review[
            "execution"
        ] != _execution(review["execution"]["actor_claim"]):
            raise ValueError("EDITORIAL_REVIEW_RESULT_CHANGED")
    accepted = False
    if revision:
        result = revision["result"]
        if key["status"] != "reconciled":
            holds.add("editorial_key_not_reconciled")
        if result["disposition"] == "retain_hold":
            holds.add("editorial_retain_hold")
        if result["remaining_blockers"] or result["solution"]["uncertainties"]:
            holds.add("editorial_remaining_blockers")
        if any(not r["resolved_by_author"] for r in result["original_uncertainties"]):
            holds.add("editorial_uncertainty_scope_incomplete")
        if result["solution"]["answer"] != key["answer"]:
            holds.add("editorial_key_disagreement")
        if not review or review["result"]["verdict"] != "pass":
            holds.add("editorial_review_not_passed")
        elif review["execution"]["actor_claim"] == revision["execution"]["actor_claim"]:
            holds.add("editorial_same_author_and_reviewer")
        accepted = not any(h.startswith("editorial_") for h in holds)
        if accepted:
            holds -= REMOVABLE_HOLDS
    effective = copy.deepcopy(
        revision["result"]["solution"] if accepted else solver["output"]["result"]
    )
    row = copy.deepcopy(base)
    row.update(
        base_row_sha256=flow.digest(base),
        original_explanation=base["explanation"],
        original_distractor_explanations=copy.deepcopy(base["distractor_explanations"]),
        explanation=flow.render_steps(effective["steps"]),
        distractor_explanations=copy.deepcopy(effective["distractor_explanations"]),
        original_holds=original_holds,
        editorial_revision=revision,
        editorial_review=review,
        effective_solution=effective,
        effective_answer=effective["answer"],
        effective_explanation=flow.render_steps(effective["steps"]),
        editorial_notes=(
            copy.deepcopy(revision["result"]["editorial_notes"]) if accepted else []
        ),
        editorial_accepted=accepted,
        effective_generation_mode=(
            "key_aware_editorial" if accepted else "original_blind_solver"
        ),
        original_answer_blind=base.get("answer_blind"),
        answer_blind=False if accepted else base.get("answer_blind"),
        holds=sorted(holds),
        status="held" if holds else "ready_for_editorial_review",
        solution_status=(
            "editorially_reviewed"
            if accepted
            else base.get("solution_status", "unreviewed")
        ),
    )
    return row


def validate_row_overlay(archive, keys, base_row, overlay_row):
    """Reconstruct an exact row using embedded artifacts and authoritative base.

    No discovery/work path is trusted. Source/provenance checks are read-only; no
    write, provider call or database mutation occurs. Return the canonical row.
    """
    expected = _overlay_row(
        archive,
        keys,
        base_row,
        overlay_row.get("editorial_revision"),
        overlay_row.get("editorial_review"),
    )
    if expected != overlay_row:
        raise ValueError("EDITORIAL_OVERLAY_PROJECTION_CHANGED")
    return expected


def assemble_overlay(archive, keys, baseassembly, work):
    """Overlay only independently accepted editorial revisions; never edit base."""
    rows = baseassembly["questions"]
    if sorted(r["question_id"] for r in rows) != sorted(
        flow.qid(q) for q in archive["questions"]
    ):
        raise ValueError("EDITORIAL_BASE_COVERAGE_MISMATCH")
    files = sorted((Path(work) / "editorial_results").glob("*.json"))
    stored = [flow.read(path) for path in files]
    output = []
    for base in rows:
        _context(archive, keys, base)
        current = []
        for artifact in stored:
            if (
                artifact["packet"]["stage"] != "editorial_revision"
                or artifact["packet"]["question_id"] != base["question_id"]
            ):
                continue
            try:
                _revision_artifact(artifact, archive, keys, base)
                current.append(artifact)
            except ValueError:
                continue  # Old sealed history cannot become current.
        if len(current) > 1:
            raise ValueError("MULTIPLE_EDITORIAL_REVISIONS_REQUIRE_EXPLICIT_SELECTION")
        revision = current[0] if current else None
        review = None
        if revision:
            candidates = []
            for item in stored:
                if (
                    item["packet"]["stage"] != "editorial_review"
                    or item["packet"]["question_id"] != base["question_id"]
                ):
                    continue
                try:
                    _packet(item["packet"], "editorial_review")
                    if item["packet"] != plan_review(archive, keys, base, revision):
                        continue
                    _review_result(item["packet"], item["result"])
                    if item["output_sha256"] != flow.digest(item["result"]) or item[
                        "execution"
                    ] != _execution(item["execution"]["actor_claim"]):
                        continue
                    candidates.append(item)
                except ValueError:
                    continue
            if len(candidates) > 1:
                raise ValueError(
                    "MULTIPLE_EDITORIAL_REVIEWS_REQUIRE_EXPLICIT_SELECTION"
                )
            review = candidates[0] if candidates else None
        output.append(_overlay_row(archive, keys, base, revision, review))
    return {
        "schema_version": SCHEMA,
        "questions": output,
        "summary": {
            "total": len(output),
            "ready_for_editorial_review": sum(not row["holds"] for row in output),
        },
        "production_imported": False,
        "publication_authorized_by_this_export": False,
        "media_runtime_compatibility": "not_verified",
    }
