#!/usr/bin/env python3
"""Verify the local30-solution pilot and exact review/render bindings; no DB/API."""
import hashlib
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
PACKET = ROOT / "supabase/study-content/calculo1-step-solutions-pilot-20261019"


def digest(value):
    return hashlib.sha256(value).hexdigest()


def canonical(value):
    return json.dumps(
        value, ensure_ascii=False, sort_keys=True, separators=(",", ":")
    ).encode()


def require(condition, reason):
    if not condition:
        raise ValueError(reason)


def validate(packet, sources, review, blind, render, packet_hash):
    items = packet["items"]
    require(len(items) == 30, "EXACT30_REQUIRED")
    keys = {x["key"] for x in items}
    require(
        len(keys) == 30 and len({x["revision_id"] for x in items}) == 30,
        "UNIQUE30_REQUIRED",
    )
    require(
        review["phase"] == "independent-final-frozen-candidate-quality-review",
        "FINAL_REVIEW_REQUIRED",
    )
    require(review["candidate_sha256"] == packet_hash, "REVIEW_HASH_MISMATCH")
    require(render["pilot_sha256"] == packet_hash, "RENDER_HASH_MISMATCH")
    require(
        review["findings"] == [] and review["summary"]["verdict"] == "approved",
        "OPEN_FINDINGS",
    )
    require(
        review["single_read_snapshot_protocol"]["frozen_snapshot_sha256"]
        == packet_hash,
        "FROZEN_SNAPSHOT_REQUIRED",
    )
    reviewed = {x["key"]: x for x in review["items"]}
    blinded = {x["key"]: x for x in blind["items"]}
    require(
        len(review["items"]) == 30 and set(reviewed) == keys, "REVIEW_COVERAGE_MISMATCH"
    )
    require(
        len(blind["items"]) == 30 and set(blinded) == keys, "BLIND_COVERAGE_MISMATCH"
    )
    checks = [
        "mathematics",
        "domains_hypotheses_branches_units",
        "transition_consistency",
        "concept_correctness",
        "pedagogical_completeness",
        "pagination_economy",
        "tex_source_inspection",
        "verdict",
    ]
    for x in items:
        original = x["original_payload"]
        require(
            original == sources[x["revision_id"]]["payload"], "SOURCE_PAYLOAD_CHANGED"
        )
        require(
            x["content_id"] == sources[x["revision_id"]]["id"], "CONTENT_ID_CHANGED"
        )
        require(
            digest(canonical(original)) == x["original_payload_sha256"],
            "ORIGINAL_PAYLOAD_HASH_MISMATCH",
        )
        require(
            len(original["distractor_explanations"]) == 4,
            "FOUR_UNCHANGED_DISTRACTORS_REQUIRED",
        )
        h = digest(x["proposed_explanation"].encode())
        require(x["proposed_explanation_sha256"] == h, "SOLUTION_HASH_MISMATCH")
        r = reviewed[x["key"]]
        require(r["candidate_sha256"] == h, "REVIEWED_SOLUTION_CHANGED")
        require(all(r[c] == "pass" for c in checks), "ITEM_NOT_APPROVED")
        require(
            r["finding_ids"] == []
            and r["fresh_full_manual_review_of_frozen_text"] is True,
            "FULL_ITEM_REVIEW_REQUIRED",
        )
        require(
            r["source_payload_and_four_wrong_explanations_unchanged"] is True,
            "WRONG_OPTION_PRESERVATION_REQUIRED",
        )
        require(
            blinded[x["key"]]["independent_answer"]
            == original["correct_option_id"]
            == r["independent_answer"],
            "BLIND_KEY_MISMATCH",
        )
        require(
            blinded[x["key"]]["unique_correct_option"] is True, "UNIQUE_ANSWER_REQUIRED"
        )
    require(
        render["status"] == "passed" and render["production"] is False,
        "LOCAL_RENDER_PASS_REQUIRED",
    )
    require(
        render["questions"] == 30 and render["concept_blocks"] == 30,
        "RENDER_COVERAGE_MISMATCH",
    )
    require(
        render["math_errors"]
        == render["page_errors"]
        == render["horizontal_body_overflow"]
        == 0,
        "RENDER_ERRORS",
    )
    cases = render["cases"]
    require(len(cases) == render["rendered_blocks"], "RENDER_CASE_COUNT_MISMATCH")
    for x in items:
        for dark, width in [(False, 390), (True, 320)]:
            part = [c for c in cases if c["question"] == x["key"] and c["dark"] is dark]
            require(
                len(part) == reviewed[x["key"]]["step_count"] + 1,
                "STEP_RENDER_COVERAGE_MISMATCH",
            )
            require(
                sum(c["concept"] for c in part) == 1, "CONCEPT_RENDER_COVERAGE_MISMATCH"
            )
            require(
                all(
                    c["width"] == width
                    and c["visible"]
                    and not c["mathErrors"]
                    and not c["unparsedMarkers"]
                    for c in part
                ),
                "INVALID_RENDER_CASE",
            )
    return {
        "status": "passed",
        "scope": "local30-correct-solution-pilot",
        "questions": 30,
        "correct_solutions_structured": 30,
        "wrong_option_explanations_unchanged": 120,
        "steps": render["steps"],
        "concept_blocks": 30,
        "paid_api_calls": 0,
        "production_changed": False,
    }


def load():
    raw = (PACKET / "pilot.json").read_bytes()
    packet = json.loads(raw)
    sources = {}
    for rel, h in packet["source_manifest_sha256"].items():
        blob = (ROOT / rel).read_bytes()
        require(digest(blob) == h, "SOURCE_MANIFEST_CHANGED")
        for item in json.loads(blob)["contents"]:
            sources[item["revision_id"]] = item
    review_raw = (PACKET / "reviews/quality-review.json").read_bytes()
    blind_raw = (PACKET / "reviews/blind-review.json").read_bytes()
    review, blind = json.loads(review_raw), json.loads(blind_raw)
    require(review["blind_report_sha256"] == digest(blind_raw), "BLIND_REPORT_CHANGED")
    blind_input_raw = (PACKET / "blind.json").read_bytes()
    require(blind["source_sha256"] == digest(blind_input_raw), "BLIND_INPUT_CHANGED")
    blind_input = json.loads(blind_input_raw)
    expected_blind = [
        {
            "key": x["key"],
            "topic_key": x["topic_key"],
            "stem": x["original_payload"]["stem"],
            "options": x["original_payload"]["options"],
        }
        for x in packet["items"]
    ]
    require(
        blind_input["items"] == expected_blind, "BLIND_QUESTION_PROJECTION_MISMATCH"
    )
    render = json.loads((PACKET / "evidence/render-verification.json").read_bytes())
    for rel, h in render["input_sha256"].items():
        require(digest((ROOT / rel).read_bytes()) == h, "RENDER_INPUT_CHANGED")
    return packet, sources, review, blind, render, digest(raw)


if __name__ == "__main__":
    result = validate(*load())
    result["candidate_sha256"] = digest((PACKET / "pilot.json").read_bytes())
    result["quality_review_sha256"] = digest(
        (PACKET / "reviews/quality-review.json").read_bytes()
    )
    print(json.dumps(result, ensure_ascii=False, indent=2))
