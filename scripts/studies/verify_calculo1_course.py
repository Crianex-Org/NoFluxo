#!/usr/bin/env python3
"""Fail-closed offline integrity/review gate; --draft never reports approval.

Checks evidence of independent derivations, not a universal symbolic proof.
No network, database import or publication is performed.
"""
import argparse
import hashlib
import json
import re
from collections import Counter
from pathlib import Path
from assemble_calculo1_course import (
    canonical,
    content,
    digest,
    normalize_question,
    projection,
    read,
    require,
    theory_content,
    worksheet,
)


LETTERS = set("ABCDE")


def normalize_provider_questions(body, receipt):
    """Normalize explicit provider verdict encodings without inventing approval."""
    encoding = receipt.get("provider_question_encoding")
    alternative_fields = {"questions_by_key", "question_verdicts", "solutions_by_key"}
    if encoding is None:
        require(
            not alternative_fields.intersection(body),
            "Keyed provider review requires explicit encoding",
        )
        return body
    require(
        encoding in ("keyed-object-v1", "verdict-map-v1", "blind-solutions-map-v1"),
        "Unknown provider question encoding",
    )
    source_field = {
        "keyed-object-v1": "questions_by_key",
        "verdict-map-v1": "question_verdicts",
        "blind-solutions-map-v1": "solutions_by_key",
    }[encoding]
    require(
        "questions" not in body
        and not (alternative_fields - {source_field}).intersection(body)
        and not alternative_fields.intersection(receipt),
        "Mixed provider question encodings are forbidden",
    )
    mapping = body.get(source_field)
    require(
        isinstance(mapping, dict) and len(mapping) == 30,
        "Keyed provider review must contain exactly 30 question keys",
    )
    claimed = receipt.get("questions")
    require(
        isinstance(claimed, list)
        and len(claimed) == 30
        and all(
            isinstance(row, dict) and isinstance(row.get("key"), str) for row in claimed
        ),
        "Canonical receipt must contain 30 keyed question rows",
    )
    expected = {row["key"] for row in claimed}
    require(
        len(expected) == 30 and set(mapping) == expected,
        "Keyed provider review key coverage mismatch",
    )
    if encoding == "blind-solutions-map-v1":
        rows = []
        for key in sorted(mapping):
            value = mapping[key]
            require(
                isinstance(value, str),
                "Blind provider solution must be a literal string",
            )
            parts = value.split("|", 2)
            require(len(parts) == 3, "Malformed blind solution prefix")
            answer, uniqueness, reasoning = parts
            answer, uniqueness = answer.strip(), uniqueness.strip()
            require(answer in LETTERS | {"NONE"}, "Invalid blind derived answer prefix")
            require(
                uniqueness in ("unique", "nonunique"), "Invalid blind uniqueness token"
            )
            require(
                len(reasoning.strip()) >= 15, "Missing actual independent derivation"
            )
            # The third literal segment remains unchanged, including absolute
            # value bars and spacing; no answer/uniqueness/reason is invented.
            rows.append(
                {
                    "key": key,
                    "derived_answer": answer,
                    "unique": uniqueness == "unique",
                    "reasoning": reasoning,
                }
            )
    elif encoding == "keyed-object-v1":
        for key, row in mapping.items():
            require(
                isinstance(row, dict) and row.get("key") == key,
                "Keyed provider review inner key mismatch",
            )
        rows = [mapping[key] for key in sorted(mapping)]
    else:
        require(
            all(
                isinstance(verdict, str) and verdict in ("pass", "fail")
                for verdict in mapping.values()
            ),
            "Invalid provider pass/fail verdict",
        )
        findings = body.get("findings")
        require(
            isinstance(findings, list), "Verdict map requires explicit findings array"
        )
        issues = {key: [] for key in mapping}
        for finding in findings:
            require(
                isinstance(finding, dict)
                and set(finding) == {"key", "issue"}
                and isinstance(finding.get("key"), str)
                and finding["key"] in mapping
                and isinstance(finding.get("issue"), str)
                and bool(finding["issue"].strip()),
                "Unmatched or malformed provider finding",
            )
            require(
                mapping[finding["key"]] == "fail",
                "Provider pass verdict has contradictory finding",
            )
            issues[finding["key"]].append(finding["issue"])
        require(
            all(
                verdict != "fail" or bool(issues[key])
                for key, verdict in mapping.items()
            ),
            "Provider fail verdict requires a real key-matched finding",
        )
        # The versioned contract defines pass as auditing the worked solution AND
        # all four refutations. Fail conservatively means neither is approved.
        # Preserve each actual finding verbatim; never fill absent verdicts.
        rows = [
            {
                "key": key,
                "explanation_ok": mapping[key] == "pass",
                "distractors_ok": mapping[key] == "pass",
                "issues": issues[key],
            }
            for key in sorted(mapping)
        ]
    return {
        **{key: value for key, value in body.items() if key != source_field},
        "questions": rows,
    }


def unique_json_object(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError("Duplicate key in provider JSON")
        result[key] = value
    return result


def provider_body(root, receipt, fields):
    relative = receipt.get("provider_response_file", "")
    require(
        isinstance(relative, str) and relative.startswith("reviews/provider/"),
        "Missing provider response provenance",
    )
    path = Path(relative)
    require(
        not path.is_absolute() and ".." not in path.parts,
        "Invalid provider response path",
    )
    response_file = root / path
    require(
        response_file.is_file()
        and digest(response_file) == receipt.get("provider_response_file_sha256"),
        "Stale provider response hash",
    )
    require(
        bool(re.fullmatch(r"[0-9a-f]{64}", receipt.get("request_sha256", ""))),
        "Missing provider request hash",
    )
    response = read(response_file)
    require(
        response.get("model") == receipt.get("model") and bool(response.get("model")),
        "Provider model mismatch",
    )
    require(
        response.get("id") == receipt.get("message_id") and bool(response.get("id")),
        "Provider message identity mismatch",
    )
    text = "\n".join(
        block["text"]
        for block in response.get("content", [])
        if block.get("type") == "text"
    )
    text = re.sub(r"^```(?:json)?\s*|\s*```$", "", text.strip())
    try:
        body = json.loads(text, object_pairs_hook=unique_json_object)
    except (ValueError, TypeError):
        raise ValueError("Provider response is not a complete JSON review") from None
    require(isinstance(body, dict), "Provider review must be a JSON object")
    body = normalize_provider_questions(body, receipt)
    if "suggested_fixes" in body or "suggested_fixes" in receipt:
        require(
            "suggested_fixes" in body
            and "suggested_fixes" in receipt
            and body["suggested_fixes"] == receipt["suggested_fixes"],
            "Receipt differs from actual provider suggested fixes",
        )
    require(
        all(body.get(field) == receipt.get(field) for field in fields),
        "Receipt differs from actual provider review",
    )
    return body


def reviewed(root, key, raw):
    frozen_file = root / "reviews" / (key + ".projection.json")
    blind_file = root / "reviews" / (key + ".blind.json")
    final_file = root / "reviews" / (key + ".review.json")
    require(
        all(p.is_file() for p in (frozen_file, blind_file, final_file)),
        "Missing independent review: " + key,
    )
    require(
        read(frozen_file) == projection(raw), "Frozen blind projection mismatch: " + key
    )
    blind, final = read(blind_file), read(final_file)
    require(
        blind.get("topic_key") == final.get("topic_key") == key, "Review topic mismatch"
    )
    provider_body(root, blind, ("topic_key", "questions", "unresolved"))
    provider_body(root, final, ("topic_key", "theory_ok", "questions", "unresolved"))
    require(
        blind.get("request_sha256") != final.get("request_sha256"),
        "Blind and editorial reviews must be separate provider requests",
    )
    require(blind.get("input_sha256") == digest(frozen_file), "Stale blind input hash")
    require(
        final.get("bank_sha256") == digest(root / "topics" / (key + ".json")),
        "Stale independent bank hash",
    )
    require(
        final.get("blind_sha256") == digest(blind_file), "Stale independent blind hash"
    )
    require(
        blind.get("unresolved") == final.get("unresolved") == [],
        "Unresolved independent review findings",
    )
    require(
        final.get("suggested_fixes", []) == [],
        "Unresolved independent suggested fixes",
    )
    require(final.get("theory_ok") is True, "Theory was not independently approved")
    require(
        isinstance(final.get("provider"), str) and bool(final["provider"].strip()),
        "Missing independent reviewer provenance",
    )
    require(
        len(blind.get("questions", [])) == len(final.get("questions", [])) == 30,
        "Incomplete independent review",
    )
    derived = {q["key"]: q for q in blind["questions"]}
    checked = {q["key"]: q for q in final["questions"]}
    expected = {q["key"] for q in raw["questions"]}
    require(
        set(derived) == set(checked) == expected,
        "Independent review key coverage mismatch",
    )
    for question in raw["questions"]:
        key = question["key"]
        d, f = derived[key], checked[key]
        require(
            d.get("unique") is True and len(d.get("reasoning", "").strip()) >= 15,
            "Missing unique independent derivation",
        )
        require(
            d.get("derived_answer") == question["payload"]["correct_option_id"],
            "Independent answer mismatch: " + key,
        )
        require(
            f.get("explanation_ok") is True
            and f.get("distractors_ok") is True
            and f.get("issues") == [],
            "Unresolved per-question explanation/distractor review: " + key,
        )


def verify(root, repo=None, draft=False):
    root = Path(root)
    repo = Path(repo) if repo else Path(__file__).resolve().parents[2]
    blueprint = read(root / "course-blueprint.json")
    index = read(root / "question-banks.index.json")
    composition = read(root / "course-composition.json")
    old = root.parent / blueprint["existing_unit1_package"]
    old_manifests = [
        read(old / n) for n in ("manifest.draft.json", "manifest.part-02.draft.json")
    ]
    inherited = [c for m in old_manifests for c in m["contents"]]
    require(len(inherited) == 186, "Published first unit must contain 186 items")
    require(
        composition["inherited_content_ids"] == [c["id"] for c in inherited],
        "Changed inherited content identity",
    )
    require(
        composition["inherited_content_sha256"]
        == hashlib.sha256(canonical(inherited).encode()).hexdigest(),
        "Changed inherited content payload",
    )
    for row in index["inherited"]:
        require(
            digest(root.parent / row["file"]) == row["sha256"],
            "Stale inherited unit hash",
        )
    require(len(index["banks"]) == 28, "Expected 28 new topics")
    require(len(index["manifests"]) == 9, "Expected nine bounded batches")
    previous = blueprint["expected_production_release_id"]
    manifests, all_contents = [], []
    for row in index["manifests"]:
        path = root / row["file"]
        manifest = read(path)
        require(manifest["expected_release_id"] == previous, "Broken batch chain")
        require(digest(path) == row["sha256"], "Stale manifest hash")
        require(
            0 < len(manifest["contents"]) <= 100, "Batch exceeds parser content limit"
        )
        require(
            len(manifest["topics"]) <= 30 and len(manifest["sources"]) <= 30,
            "Batch exceeds parser metadata limit",
        )
        require(
            len(json.dumps(manifest).encode()) <= 2000000,
            "Batch exceeds parser byte limit",
        )
        require(
            manifest["nodes"] == composition["nodes"],
            "Manifest tree differs from course composition",
        )
        require(
            manifest["subject_id"] == blueprint["subject_id"],
            "Manifest subject mismatch",
        )
        previous = manifest["release_id"]
        manifests.append(manifest)
        all_contents.extend(manifest["contents"])
    require(
        previous == index["final_release_id"] == composition["release_id"],
        "Final release mismatch",
    )
    require(len(all_contents) == 868, "Expected 840 questions plus 28 theories")
    require(
        len({c["id"] for c in all_contents})
        == len({c["revision_id"] for c in all_contents})
        == 868,
        "Duplicate content identity",
    )
    require(
        not {c["id"] for c in all_contents} & {c["id"] for c in inherited},
        "New bank replaces published content",
    )
    require(
        [c["id"] for c in all_contents] == composition["new_content_ids"],
        "Composition membership mismatch",
    )
    sources = {s["key"]: s for m in old_manifests for s in m["sources"]}
    source_index = read(root / "source-index.json")
    sources.update({s["key"]: s for s in source_index["sources"]})
    source_revisions = {s["revision_id"] for s in sources.values()}
    nodes = composition["nodes"]
    by_node = {n["id"]: n for n in nodes}
    require(
        len(nodes) == len(by_node) == 41, "Expected root, six units and 34 topic leaves"
    )
    root_id = blueprint["root_node_id"]
    require(
        sum(n["parent_id"] is None for n in nodes) == 1
        and by_node[root_id]["parent_id"] is None,
        "Invalid root",
    )
    for n in nodes:
        seen, current = set(), n
        while current["parent_id"] is not None:
            require(current["id"] not in seen, "Tree cycle")
            seen.add(current["id"])
            require(current["parent_id"] in by_node, "Tree orphan")
            current = by_node[current["parent_id"]]
    require(
        sorted(n["position"] for n in nodes if n["parent_id"] == root_id)
        == list(range(6)),
        "Wrong unit order",
    )
    optional = blueprint["subject_context"]["optional_preparation"]
    require(
        by_node[optional["unit_node_id"]]["position"] == 0,
        "Precalculus must precede unit 1",
    )
    require(
        len(optional["topic_revision_ids"]) == 4,
        "Expected four preparation topic revisions",
    )
    contents = {c["id"]: c for c in all_contents}
    new_topics = {t["key"]: t for u in blueprint["units"] for t in u["topics"]}
    require(
        {e["topic"] for e in index["banks"]} == set(new_topics),
        "Topic index coverage mismatch",
    )
    question_keys, stems = set(), set()
    for row in index["banks"]:
        key, topic = row["topic"], new_topics[row["topic"]]
        raw_file, bank_file = root / row["raw_file"], root / row["file"]
        require(
            digest(raw_file) == row["raw_sha256"]
            and digest(bank_file) == row["sha256"],
            "Stale question bank index",
        )
        raw, bank = read(raw_file), read(bank_file)
        require(
            raw["topic_key"] == bank["topic_key"] == key
            and len(raw["questions"]) == 30,
            "Raw topic mismatch",
        )
        require(
            bank["questions"]
            == [normalize_question(q, topic) for q in raw["questions"]],
            "Normalized bank differs from authored topic",
        )
        require(
            len(raw["theory"]["summary"].strip()) >= 30
            and len(raw["theory"]["body_markdown"].strip()) >= 1000,
            "Missing complete theory",
        )
        if not draft:
            reviewed(root, key, raw)
        theory = theory_content(raw, topic, sources, source_index)
        require(
            contents.get(theory["id"]) == theory,
            "Manifest theory differs from reviewed topic",
        )
        require(
            (root / "banks" / (key + ".theory.md")).read_text()
            == raw["theory"]["body_markdown"].rstrip() + "\n",
            "Theory markdown differs",
        )
        counts = Counter()
        objectives = {o["key"] for o in topic["objectives"]}
        covered = set()
        for q in bank["questions"]:
            p = q["payload"]
            require(
                (key, q["key"]) not in question_keys,
                "Duplicate question key within topic",
            )
            question_keys.add((key, q["key"]))
            stem = re.sub(r"\s+", " ", p["stem"]).strip()
            require(stem not in stems and len(stem) > 15, "Repeated or empty stem")
            stems.add(stem)
            require(
                p["format"] == "ABCDE"
                and [o["id"] for o in p["options"]] == list("ABCDE"),
                "Invalid option IDs",
            )
            require(
                len({o["text"].strip() for o in p["options"]}) == 5
                and all(o["text"].strip() for o in p["options"]),
                "Duplicate or empty alternatives",
            )
            answer = p["correct_option_id"]
            require(answer in LETTERS, "Invalid correct option")
            counts[answer] += 1
            require(len(p["explanation"].strip()) > 40, "Missing worked explanation")
            require(
                set(p["distractor_explanations"]) == LETTERS - {answer}
                and all(
                    len(v.strip()) >= 10 for v in p["distractor_explanations"].values()
                ),
                "Missing distractor explanations",
            )
            require(
                q["objective_keys"] and set(q["objective_keys"]) <= objectives,
                "Unknown objective key",
            )
            covered.update(q["objective_keys"])
            require(
                isinstance(p["difficulty"], int)
                and 1 <= p["difficulty"] <= 5
                and len(p["difficulty_rationale"].strip()) >= 15,
                "Missing justified difficulty",
            )
            authoring = q["university_authoring"]
            require(
                len(authoring["written_work_expected"].strip()) >= 15,
                "Missing expected written work",
            )
            require(
                len(authoring["design_alternatives"]) >= 2
                and all(
                    d.get("design", "").strip() and d.get("reason_rejected", "").strip()
                    for d in authoring["design_alternatives"]
                ),
                "Missing design alternatives",
            )
            require(
                contents[q["id"]] == content(q, topic, sources),
                "Manifest content differs from bank",
            )
        require(covered == objectives, "Incomplete learning-objective coverage")
        require(counts == dict.fromkeys("ABCDE", 6), "Unbalanced answer positions")
        exercise_path = root / "worksheets" / (key + ".exercicios.md")
        require(
            exercise_path.read_text() == worksheet(bank["questions"], topic["title"]),
            "Worksheet differs or leaks authored feedback",
        )
        require(
            (root / "worksheets" / (key + ".resolucoes.md")).read_text()
            == worksheet(bank["questions"], topic["title"], True),
            "Worked solutions differ",
        )
    for c in all_contents:
        require(
            c["sources"]
            and all(s["source_revision_id"] in source_revisions for s in c["sources"]),
            "Unknown content source",
        )
        require(
            all(p["node_id"] in by_node for p in c["placements"]), "Unknown placement"
        )
        require(
            not any(
                k in c["generation_metadata"]
                for k in ("validated", "approved", "independently_reviewed")
            ),
            "Unsupported generation validation claim",
        )
    theories = [c for c in all_contents if c["kind"] == "theory"]
    require(len(theories) == 28 and len(question_keys) == 840, "Wrong expansion totals")
    return {
        "status": "draft-structural-only" if draft else "passed-independent-review",
        "new_questions": 840,
        "inherited_questions_unchanged": 180,
        "questions": 1020,
        "theories": 34,
        "student_explanations": 1020,
        "distractor_explanations": 4080,
        "independently_reviewed_new_questions": 0 if draft else 840,
        "production_writes": False,
        "limits": "Evidence checks verify frozen independent review receipts, not a universal mathematical proof or a deployment.",
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path)
    parser.add_argument("--draft", action="store_true")
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    result = verify(args.root, draft=args.draft)
    if args.output:
        args.output.write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n")
    print(json.dumps(result, ensure_ascii=False, indent=2))
