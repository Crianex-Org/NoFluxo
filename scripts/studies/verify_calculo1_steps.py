#!/usr/bin/env python3
"""Fail-closed exact source, scope and independent review checks; no API or DB."""
import hashlib
import json
from pathlib import Path
import re
import uuid
from assemble_calculo1_steps import NAMESPACE

ROOT = Path(__file__).resolve().parents[2]
PACKET = ROOT / "supabase/study-content/calculo1-step-solutions-20261019"


def sha(raw):
    return hashlib.sha256(raw).hexdigest()


def load(path):
    return json.loads(path.read_text())


def require(value, code):
    if not value:
        raise ValueError(code)


def validate_solution(text):
    require(isinstance(text, str) and text.strip(), "EMPTY_SOLUTION")
    require(not re.search(r"[\x00-\x08\x0b\x0c\x0e-\x1f]", text), "CONTROL_CHARACTER")
    require(
        not re.search(
            r"<\s*/?\s*(?:script|iframe|img|style|a|div|span)(?:\s+[^<>$\n]*)?\s*/?>",
            text,
            re.I,
        ),
        "HTML_NOT_ALLOWED",
    )
    # Explanations contain actual TeX, not currency; reject a dropped math delimiter.
    opened = None
    pairs = {r"\(": r"\)", r"\[": r"\]", "$": "$", "$$": "$$"}
    for match in re.finditer(r"(?<!\\)\$\$?|\\[()\[\]]", text):
        token = match.group()
        if opened is None:
            require(token in pairs, "MATH_DELIMITER")
            opened = pairs[token]
        else:
            require(token == opened, "MATH_DELIMITER")
            opened = None
    require(opened is None, "MATH_DELIMITER")
    blocks = re.findall(r"^:::concept [^\n]+\n([\s\S]*?)\n:::$", text, re.M)
    require(len(blocks) == 1 and blocks[0].strip(), "ONE_COMPLETE_CONCEPT_REQUIRED")
    stripped = re.sub(r"^:::concept [^\n]+\n[\s\S]*?\n:::$", "", text, flags=re.M)
    require(":::" not in stripped, "UNBALANCED_CONCEPT")
    parts = re.split(r"^---\s*$", stripped, flags=re.M)
    require(2 <= len(parts) <= 4, "TWO_TO_FOUR_STEPS_REQUIRED")
    require(
        all(p.strip().startswith("### ") and len(p.strip()) >= 40 for p in parts),
        "EMPTY_OR_UNTITLED_STEP",
    )
    return len(parts)


def validate_bank(bank, sources, pilot, review=None, bank_hash=None):
    qs = bank["questions"]
    require(len(qs) == 30, "EXACT_THIRTY_REQUIRED")
    require(len({q["key"] for q in qs}) == 30, "DUPLICATE_KEY")
    reviews = {}
    if review is not None:
        require(review["schema"] == "calculo-correct-steps-quality-v1", "REVIEW_SCHEMA")
        require(review["bank_sha256"] == bank_hash, "STALE_REVIEW")
        require(review["reviewer"] != bank["author"], "SELF_REVIEW")
        require(review["unresolved"] == [], "OPEN_FINDINGS")
        require(len(review["questions"]) == 30, "REVIEW_COVERAGE")
        reviews = {r["key"]: r for r in review["questions"]}
        require(set(reviews) == {q["key"] for q in qs}, "REVIEW_KEYS")
    steps = 0
    for q in qs:
        old = sources[q["previous_revision_id"]]
        require(q["original_content"] == old, "ORIGINAL_CONTENT_CHANGED")
        require(q["item_id"] == old["id"], "ITEM_ID_CHANGED")
        require(q["revision_id"] != old["revision_id"], "OLD_REVISION_REUSED")
        payload = q["payload"]
        require(
            {k: v for k, v in payload.items() if k != "explanation"}
            == {k: v for k, v in old["payload"].items() if k != "explanation"},
            "QUESTION_OR_DISTRACTOR_CHANGED",
        )
        require(
            len(payload["distractor_explanations"]) == 4,
            "FOUR_WRONG_EXPLANATIONS_REQUIRED",
        )
        require(
            payload["explanation"] != old["payload"]["explanation"],
            "UNCHANGED_SOLUTION",
        )
        if q["previous_revision_id"] in pilot:
            require(
                payload["explanation"] == pilot[q["previous_revision_id"]],
                "PILOT_CHANGED",
            )
        steps += validate_solution(payload["explanation"])
        if review is not None:
            r = reviews[q["key"]]
            require(r["revision_id"] == q["revision_id"], "REVIEW_REVISION")
            require(
                r["explanation_sha256"] == sha(payload["explanation"].encode()),
                "REVIEW_TEXT",
            )
            require(
                r["decision"] == "pass"
                and r["explanation_ok"] is True
                and r["issues"] == [],
                "ITEM_NOT_APPROVED",
            )
            require(
                r.get("independent_answer") == payload["correct_option_id"],
                "INDEPENDENT_ANSWER_MISMATCH",
            )
            require(
                all(
                    r.get("checks", {}).get(k) == "pass"
                    for k in [
                        "mathematics",
                        "conditions",
                        "transitions",
                        "concept",
                        "pedagogy",
                        "tex",
                    ]
                ),
                "INCOMPLETE_MATH_REVIEW",
            )
            require(r.get("full_manual_review") is True, "FULL_REVIEW_REQUIRED")
    return steps


def validate_index(index, source, hashes):
    require(
        index.get("schema_version") == 1 and index.get("questions") == 1020,
        "INDEX_COVERAGE",
    )
    require(
        index.get("subject_id") == source["subject_id"]
        and index.get("expected_release_id") == source["base_release_id"],
        "INDEX_SUBJECT_PARENT",
    )
    expected = [
        {
            "topic_number": t["number"],
            "file": t["file"],
            "bank_sha256": hashes[t["file"]],
            "questions": 30,
        }
        for t in source["topics"]
    ]
    require(index.get("topics") == expected, "INDEX_BANK_BINDING")
    require(
        index.get("release_id")
        == str(uuid.uuid5(NAMESPACE, ":".join(t["bank_sha256"] for t in expected))),
        "INDEX_RELEASE_IDENTITY",
    )


def verify(draft=False):
    index = load(PACKET / "source-index.json")
    sources = {}
    for path, expected in index["source_manifest_sha256"].items():
        raw = (ROOT / path).read_bytes()
        require(sha(raw) == expected, "SOURCE_MANIFEST_CHANGED")
        for q in json.loads(raw)["contents"]:
            sources[q["revision_id"]] = q
    pilot = {
        i["revision_id"]: i["proposed_explanation"]
        for i in load(
            ROOT
            / "supabase/study-content/calculo1-step-solutions-pilot-20261019/pilot.json"
        )["items"]
    }
    total_steps = 0
    hashes = {}
    all_questions = []
    for topic in index["topics"]:
        path = PACKET / "banks" / topic["file"]
        raw = path.read_bytes()
        bank = json.loads(raw)
        hashes[topic["file"]] = sha(raw)
        expected_revisions = {
            q["revision_id"]
            for q in sources.values()
            if q["kind"] == "question"
            and any(
                a["topic_revision_id"] == topic["topic_revision_id"]
                and a["role"] == "primary"
                for a in q["alignments"]
            )
        }
        require(
            {q["previous_revision_id"] for q in bank["questions"]} == expected_revisions
            and len(expected_revisions) == 30,
            "TOPIC_QUESTION_MEMBERSHIP",
        )
        require(
            bank["topic_number"] == topic["number"]
            and bank["topic_revision_id"] == topic["topic_revision_id"],
            "TOPIC_MISMATCH",
        )
        review = None if draft else load(PACKET / "reviews" / topic["file"])
        total_steps += validate_bank(bank, sources, pilot, review, sha(raw))
        all_questions.extend(bank["questions"])
    validate_index(load(PACKET / "banks.index.json"), index, hashes)
    require(len(all_questions) == 1020, "EXACT_COURSE_REQUIRED")
    require(
        len({q["previous_revision_id"] for q in all_questions}) == 1020,
        "DUPLICATE_ORIGINAL",
    )
    require(
        len({q["revision_id"] for q in all_questions}) == 1020, "DUPLICATE_REVISION"
    )
    expected_ids = {q["id"] for q in sources.values() if q["kind"] == "question"}
    require({q["item_id"] for q in all_questions} == expected_ids, "COURSE_COVERAGE")
    return {
        "status": "draft-only" if draft else "passed",
        "questions": 1020,
        "topics": 34,
        "steps": total_steps,
        "concept_blocks": 1020,
        "wrong_explanations_unchanged": 4080,
        "paid_api_calls": 0,
        "production_changed": False,
    }


if __name__ == "__main__":
    import argparse

    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--draft", action="store_true")
    print(json.dumps(verify(parser.parse_args().draft), indent=2))
