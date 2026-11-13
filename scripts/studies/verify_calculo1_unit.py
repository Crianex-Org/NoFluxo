#!/usr/bin/env python3
"""Offline integrity and independent-review checks for all six university topics.

Independent derivations are reviewer evidence, not a general symbolic proof engine.
The separate first-topic verifier supplies its 30 item-specific symbolic checks.
"""
import argparse
import hashlib
import json
from collections import Counter
from pathlib import Path


def read(path):
    return json.loads(path.read_text())


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def require(condition, message):
    if not condition:
        raise ValueError(message)


def verify(root, repo=None):
    root = Path(root)
    repo = Path(repo) if repo else Path(__file__).resolve().parents[2]
    index = read(root / "question-banks.index.json")
    unit = read(root / "unit-01.json")
    manifests = [read(root / entry["file"]) for entry in index["manifests"]]
    require(len(manifests) == 2, "Expected two bounded draft batches")
    require(
        all(len(m["contents"]) <= 100 for m in manifests), "Batch exceeds parser limit"
    )
    require(
        manifests[1]["expected_release_id"] == manifests[0]["release_id"],
        "Broken batch chain",
    )
    manifest = {"contents": [c for m in manifests for c in m["contents"]]}
    contents = {c["id"]: c for c in manifest["contents"] if c["kind"] == "question"}
    require(len(contents) == 180, "Manifest must have exactly 180 unique questions")
    require(len(index["banks"]) == len(unit["topics"]) == 6, "Expected six topics")
    keys, ids, revisions = set(), set(), set()
    rows = []
    for number, (entry, topic) in enumerate(zip(index["banks"], unit["topics"]), 1):
        file = root / entry["file"]
        bank = read(file)
        questions = bank["questions"]
        require(len(questions) == 30, "Expected exactly 30 questions per topic")
        require(entry["sha256"] == digest(file), "Stale bank index")
        require(bank["topic_key"] == topic["key"] == entry["topic"], "Topic mismatch")
        review = read(root / f"reviews/unit1/topic{number:02d}-final-review.json")
        blind = read(root / f"reviews/unit1/topic{number:02d}-blind-review.json")
        require(not review["unresolved"], "Unresolved independent findings")
        expected_review_files = {
            "supabase/study-content/calculo1-unidade1-20261017/" + entry["file"],
            "docs/nofluxo-dos-estudos/GUIA-AUTORIA-QUESTOES.md",
            "docs/nofluxo-dos-estudos/GUIA-AUTORIA-MATEMATICA.md",
        }
        require(
            expected_review_files <= set(review["sha256"]), "Incomplete review hashes"
        )
        for checked in review["questions"]:
            require(
                checked.get("explanation_ok") is True
                and checked.get("distractors_ok") is True
                and checked.get("issues") == [],
                "Unresolved per-question review",
            )
        for relative, expected in review["sha256"].items():
            actual = (
                root / Path(relative).name
                if relative.startswith("supabase/study-content/")
                else repo / relative
            )
            require(digest(actual) == expected, f"Stale independent review: {relative}")
        require(
            digest(root / f"reviews/unit1/topic-{number:02d}.blind.json")
            == blind["input_sha256"],
            "Stale blind input",
        )
        derived = {
            q["key"]: (
                q["derived_answer"].get("option")
                if isinstance(q["derived_answer"], dict)
                else q["derived_answer"]
            )
            for q in blind["questions"]
        }
        final = {
            q["key"]: (
                q["derived_answer"].get("option")
                if isinstance(q["derived_answer"], dict)
                else q["derived_answer"]
            )
            for q in review["questions"]
        }
        require(len(derived) == len(final) == 30, "Incomplete independent review")
        objectives = {o["key"] for o in topic["objectives"]}
        letters = Counter()
        for q in questions:
            p = q["payload"]
            require(
                q["key"] not in keys
                and q["id"] not in ids
                and q["revision_id"] not in revisions,
                "Duplicate question identity",
            )
            keys.add(q["key"])
            ids.add(q["id"])
            revisions.add(q["revision_id"])
            require(
                p["format"] == "ABCDE"
                and [o["id"] for o in p["options"]] == list("ABCDE"),
                "Invalid options",
            )
            answer = p["correct_option_id"]
            require(
                answer == derived[q["key"]] == final[q["key"]],
                "Independent answer mismatch",
            )
            letters[answer] += 1
            require(len(p["explanation"].strip()) > 40, "Missing worked explanation")
            require(
                set(p["distractor_explanations"]) == set("ABCDE") - {answer},
                "Missing distractor explanations",
            )
            require(
                all(bool(e.strip()) for e in p["distractor_explanations"].values()),
                "Empty distractor explanation",
            )
            require(
                q["objective_keys"] and set(q["objective_keys"]) <= objectives,
                "Unknown objective",
            )
            content = contents[q["id"]]
            require(
                content["payload"] == p and content["revision_id"] == q["revision_id"],
                "Manifest content differs from bank",
            )
            require(content["sources"], "Missing source references")
        require(letters == dict.fromkeys("ABCDE", 6), "Unbalanced answer positions")
        rows.append(
            {
                "topic": topic["key"],
                "questions": 30,
                "sha256": digest(file),
                "unresolved": 0,
            }
        )
    return {
        "status": "passed",
        "questions": len(keys),
        "worked_explanations": len(keys),
        "distractor_explanations": len(keys) * 4,
        "independently_reviewed_answers": len(keys),
        "topics": rows,
        "limits": "Offline integrity, source/placement parser and independent-review evidence. Item-specific symbolic verification applies only to the separately checked first 30; no DB import or deployment is implied.",
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("root", type=Path)
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    result = verify(args.root)
    if args.output:
        args.output.write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n")
    print(json.dumps(result, ensure_ascii=False, indent=2))
