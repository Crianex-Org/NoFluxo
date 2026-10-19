#!/usr/bin/env python3
"""Offline editorial triage over a frozen question-bank export. No database/API access.

Flags are review priorities, never semantic validation or empirical difficulty.
Import has no I/O side effects. Output is deterministic for identical input bytes.
"""
import argparse
import collections
import hashlib
import itertools
import json
import re
import unicodedata
from pathlib import Path

PROVENANCE_FLAG = "NO_EXPLICIT_PAST_EXAM_LINEAGE_METADATA"
ABSOLUTE = re.compile(
    r"\b(sempre|nunca|todos?|todas?|qualquer|apenas|somente|necessariamente|automaticamente|garant\w*|exclusivamente|independentemente)\b"
)
absolute = ABSOLUTE


def fold(value):
    return "".join(
        c
        for c in unicodedata.normalize("NFD", str(value).lower())
        if unicodedata.category(c) != "Mn"
    )


def words(value):
    return re.findall(r"\b[\w]+\b", fold(value))


def normalize(value):
    return " ".join(words(value))


def primary(question):
    return next(
        (
            a["topic_revision_id"]
            for a in question["alignments"]
            if a["role"] == "primary"
        ),
        None,
    )


def classify_block(question, nodes, groups):
    values = []
    for placement in question["placements"]:
        node = placement["node_id"]
        seen = set()
        while node and node not in seen:
            seen.add(node)
            if node in groups:
                values.append(groups[node])
                break
            current = nodes.get(node, {})
            title = fold(current.get("title", ""))
            named = {
                "conhecimentos basicos": "basic",
                "conhecimentos complementares": "complementary",
            }
            if title in named:
                values.append(named[title])
                break
            node = current.get("parent_id")
    return "|".join(sorted(set(values))) or "unmapped"


def near_stem_similarity(left, right):
    """Return gated token-set similarity, not semantic similarity.

    Exact normalized text is handled by exact groups. At least eight distinct
    words on both sides; token-count ratio <=1.25; Jaccard >=0.8 inclusive.
    """
    if normalize(left) == normalize(right):
        return None
    x, y = set(words(left)), set(words(right))
    if min(len(x), len(y)) < 8:
        return None
    if max(len(x), len(y)) / min(len(x), len(y)) > 1.25:
        return None
    ratio = len(x & y) / len(x | y)
    return ratio if ratio >= 0.8 else None


def aggregate():
    return {
        "total": 0,
        "flagged_unique_including_provenance_gap": 0,
        "style_flagged_unique": 0,
        "format": collections.Counter(),
        "difficulty": collections.Counter(),
        "correct_answers": collections.defaultdict(collections.Counter),
        "flags": collections.Counter(),
    }


agg = aggregate


def ce_absolute_association(records):
    """Stored-key associations; an absolute statement may be perfectly correct."""
    rows = []
    for has_absolute in (True, False):
        selected = [
            r
            for r in records
            if r["format"] == "CE" and ("ABSOLUTE_STEM" in r["flags"]) == has_absolute
        ]
        true = sum(r["correct_answer"] == "true" for r in selected)
        false = sum(r["correct_answer"] == "false" for r in selected)
        total = true + false
        rows.append(
            {
                "absolute_stem": has_absolute,
                "count": total,
                "true_count": true,
                "false_count": false,
                "false_rate": false / total if total else None,
            }
        )
    return {
        "evidence": "stored_answer_key_association_not_semantic_truth",
        "groups": rows,
    }


def audit_context(ctx, input_sha256=None, expected_count=None):
    Q = ctx["bank"]
    if expected_count is not None and len(Q) != expected_count:
        raise ValueError(f"Expected {expected_count} questions, received {len(Q)}")
    nodes = {x["id"]: x for x in ctx["nodes"]}
    topics = {x["id"]: x for x in ctx["topics"]}
    groups = {n: g["id"] for g in ctx["blueprint"]["groups"] for n in g["node_ids"]}
    byblock = collections.defaultdict(agg)
    byformat = collections.defaultdict(agg)
    bytopic = collections.defaultdict(agg)
    allagg = agg()
    records = []
    stemgroups = collections.defaultdict(list)
    completegroups = collections.defaultdict(list)
    familygroups = collections.defaultdict(list)
    topicgroups = collections.defaultdict(list)
    for q in Q:
        p = q["payload"]
        f = p["format"]
        stem = p.get("stem", "")
        sw = words(stem)
        exw = words(p.get("explanation", ""))
        drw = words(p.get("difficulty_rationale", ""))
        answer = (
            str(p.get("correct_boolean")).lower()
            if f == "CE"
            else p.get("correct_option_id")
        )
        t = primary(q)
        b = classify_block(q, nodes, groups)
        flags = []
        details = {}

        def flag(name, val):
            flags.append(name)
            details[name] = val

        if len(sw) < 12:
            flag("SHORT_STEM", {"stem_words": len(sw), "severe_lt8": len(sw) < 8})
        absolutes = sorted(set(absolute.findall(fold(stem))))
        if absolutes:
            flag(
                "ABSOLUTE_STEM",
                {
                    "matches": absolutes,
                    "incorrect_ce": f == "CE" and p.get("correct_boolean") is False,
                },
            )
        if len(exw) < 15:
            flag("SHORT_EXPLANATION", {"words": len(exw)})
        if len(drw) < 8:
            flag("SHORT_DIFFICULTY_RATIONALE", {"words": len(drw)})
        if normalize(p.get("explanation", "")) == normalize(stem):
            flag("EXPLANATION_REPEATS_STEM", {})
        if p.get("difficulty", 0) >= 3 and len(sw) < 12 and len(exw) < 12:
            flag(
                "DIFFICULTY_NEEDS_REVIEW",
                {
                    "difficulty": p["difficulty"],
                    "stem_words": len(sw),
                    "explanation_words": len(exw),
                },
            )
        if f != "CE":
            opts = p.get("options", [])
            correct = next((o for o in opts if o["id"] == answer), {})
            wrong = [o for o in opts if o["id"] != answer]
            wd = [len(words(o.get("text", ""))) for o in wrong]
            cl = len(words(correct.get("text", "")))
            med = sorted(wd)[len(wd) // 2] if wd else 0
            if med and abs(cl - med) >= 10 and (cl > 2 * med or cl < 0.5 * med):
                flag(
                    "OPTION_LENGTH_CUE",
                    {"correct_words": cl, "wrong_median_words": med},
                )
            short = [
                o["id"]
                for o in wrong
                if len(words(p.get("distractor_explanations", {}).get(o["id"], ""))) < 8
            ]
            if short:
                flag("SHORT_DISTRACTOR_RATIONALE", {"option_ids": short})
            abswrong = [
                {
                    "id": o["id"],
                    "matches": sorted(set(absolute.findall(fold(o.get("text", ""))))),
                }
                for o in wrong
                if absolute.search(fold(o.get("text", "")))
            ]
            abscorrect = sorted(set(absolute.findall(fold(correct.get("text", "")))))
            if abswrong:
                flag(
                    "ABSOLUTE_DISTRACTOR",
                    {"wrong_options": abswrong, "correct_matches": abscorrect},
                )
        md = q.get("generation_metadata", {})
        if (
            not md.get("reference_questions")
            and not md.get("official_reference")
            and not md.get("past_exam_reference")
        ):
            flag(
                "NO_EXPLICIT_PAST_EXAM_LINEAGE_METADATA",
                {
                    "source_ids_available": bool(q.get("sources")),
                    "source_kind_exported": any(
                        "kind" in source for source in q.get("sources", [])
                    ),
                },
            )
        r = {
            "item_id": q["item_id"],
            "revision_id": q["revision_id"],
            "family_id": q["family_id"],
            "primary_topic_revision_id": t,
            "topic_title": topics.get(t, {}).get("title"),
            "block": b,
            "format": f,
            "difficulty": p.get("difficulty"),
            "correct_answer": answer,
            "payload_sha256": hashlib.sha256(
                json.dumps(
                    p, sort_keys=True, ensure_ascii=False, separators=(",", ":")
                ).encode()
            ).hexdigest(),
            "stem_word_count": len(sw),
            "flags": flags,
            "details": details,
        }
        records.append(r)
        stemgroups[normalize(stem)].append(q)
        completegroups[
            json.dumps(
                {
                    "stem": normalize(stem),
                    "options": [
                        (o["id"], normalize(o["text"])) for o in p.get("options", [])
                    ],
                    "format": f,
                },
                sort_keys=True,
            )
        ].append(q)
        familygroups[q["family_id"]].append(q)
        topicgroups[t].append(q)
        for a in (allagg, byblock[b], byformat[f], bytopic[t]):
            a["total"] += 1
            a["flagged_unique_including_provenance_gap"] += bool(flags)
            a["style_flagged_unique"] += any(
                f != "NO_EXPLICIT_PAST_EXAM_LINEAGE_METADATA" for f in flags
            )
            a["format"][f] += 1
            a["difficulty"][str(p.get("difficulty"))] += 1
            a["correct_answers"][f][answer] += 1
            a["flags"].update(flags)

    def grouprefs(items):
        return [
            {
                "item_id": x["item_id"],
                "revision_id": x["revision_id"],
                "family_id": x["family_id"],
                "topic_revision_id": primary(x),
            }
            for x in items
        ]

    exactstem = [
        {
            "stem_sha256": hashlib.sha256(s.encode()).hexdigest(),
            "count": len(q),
            "distinct_families": len({x["family_id"] for x in q}),
            "items": grouprefs(q),
        }
        for s, q in stemgroups.items()
        if len(q) > 1
    ]
    exactfull = [
        {
            "normalized_question_sha256": hashlib.sha256(s.encode()).hexdigest(),
            "count": len(q),
            "distinct_families": len({x["family_id"] for x in q}),
            "items": grouprefs(q),
        }
        for s, q in completegroups.items()
        if len(q) > 1
    ]
    near = []
    for topic, items in topicgroups.items():
        for a, b in itertools.combinations(items, 2):
            j = near_stem_similarity(a["payload"]["stem"], b["payload"]["stem"])
            if j is not None:
                near.append(
                    {
                        "topic_revision_id": topic,
                        "jaccard": round(j, 4),
                        "same_family": a["family_id"] == b["family_id"],
                        "items": grouprefs([a, b]),
                    }
                )
    position = []
    for topic, a in bytopic.items():
        for f, dist in a["correct_answers"].items():
            n = sum(dist.values())
            limit = 0.8 if f == "CE" else 0.6
            if n >= 20:
                dominant, count = dist.most_common(1)[0]
                if count / n >= limit:
                    position.append(
                        {
                            "scope": "topic",
                            "topic_revision_id": topic,
                            "topic_title": topics.get(topic, {}).get("title"),
                            "format": f,
                            "n": n,
                            "distribution": dict(dist),
                            "dominant": dominant,
                            "dominant_share": round(count / n, 4),
                            "threshold": limit,
                            "item_ids": [
                                q["item_id"]
                                for q in topicgroups[topic]
                                if q["payload"]["format"] == f
                            ],
                        }
                    )
    # Bias flags remain distribution-level findings, not individual semantic failures.
    weights = {
        "NO_EXPLICIT_PAST_EXAM_LINEAGE_METADATA": 0,
        "SHORT_DIFFICULTY_RATIONALE": 1,
        "SHORT_EXPLANATION": 2,
        "SHORT_DISTRACTOR_RATIONALE": 1,
        "SHORT_STEM": 2,
        "ABSOLUTE_STEM": 1,
        "ABSOLUTE_DISTRACTOR": 2,
        "DIFFICULTY_NEEDS_REVIEW": 3,
        "OPTION_LENGTH_CUE": 3,
        "EXPLANATION_REPEATS_STEM": 3,
    }
    for r in records:
        r["triage_score"] = sum(weights.get(f, 1) for f in r["flags"])
    queue = sorted(
        (
            {
                "item_id": r["item_id"],
                "revision_id": r["revision_id"],
                "topic_revision_id": r["primary_topic_revision_id"],
                "block": r["block"],
                "triage_score": r["triage_score"],
                "flags": r["flags"],
            }
            for r in records
            if r["flags"]
        ),
        key=lambda r: (-r["triage_score"], r["block"], r["item_id"]),
    )
    family_sizes = collections.Counter(len(v) for v in familygroups.values())
    out = {
        "date": ctx.get("date"),
        "evidence_class": "full_bank_heuristic_triage_not_semantic_validation",
        "input_sha256": input_sha256,
        "subject_id": ctx["subject_id"],
        "release_id": ctx["release_id"],
        "limitations": [
            f"All {len(Q)} question payloads scanned; no candidate attempt data or empirical calibration was read.",
            "Heuristics cannot prove factual correctness, ambiguity or actual difficulty.",
            "When source kind/document metadata are absent from an export, no_explicit_past_exam_lineage_metadata is a metadata-gap flag, NOT verified absence of official_exam sources.",
            "Near-identical search is token-set Jaccard>=0.8 within SAME primarytopic only, minimum8distinctwords; it misses semantically equivalent paraphrases and cross-topic near duplicates.",
            "CE and MCQ correct-position biases need format-specific review; prior official booklet may legitimately be nonuniform.",
            "No question/answer/difficulty was changed; no provider/API or publication was performed.",
        ],
        "thresholds": {
            "short_stem_words_lt": 12,
            "severe_short_stem_words_lt": 8,
            "short_explanation_words_lt": 15,
            "short_difficulty_rationale_words_lt": 8,
            "short_distractor_rationale_words_lt": 8,
            "correct_option_length_ratio_outside": [0.5, 2],
            "correct_option_length_min_difference_words": 10,
            "dominant_mcq_share_gte": 0.6,
            "dominant_ce_share_gte": 0.8,
            "bias_min_n": 20,
            "near_stem_jaccard_gte": 0.8,
        },
        "overall": allagg,
        "by_block": byblock,
        "by_format": byformat,
        "by_topic": [
            {"topic_revision_id": t, "topic_title": topics.get(t, {}).get("title"), **a}
            for t, a in bytopic.items()
        ],
        "provisional_difficulty": {
            "count": len(Q),
            "difficulty_values": dict(allagg["difficulty"]),
            "basis": "Only initial editorial scalar/rationale available; no empirical calibration data in export or inspected by this audit.",
        },
        "families": {
            "distinct": len(familygroups),
            "size_distribution": dict(family_sizes),
            "shared_family_groups": [
                {"family_id": f, "count": len(v), "items": grouprefs(v)}
                for f, v in familygroups.items()
                if len(v) > 1
            ],
        },
        "duplicates": {
            "exact_normalized_stem_groups": exactstem,
            "exact_normalized_full_question_groups": exactfull,
            "near_identical_within_topic_pairs": near,
        },
        "position_bias_topic_findings": position,
        "examples_by_flag": {
            f: [
                {
                    "item_id": r["item_id"],
                    "revision_id": r["revision_id"],
                    "topic_title": r["topic_title"],
                    "block": r["block"],
                    "format": r["format"],
                    "details": r["details"][f],
                }
                for r in records
                if f in r["flags"]
            ][:8]
            for f in allagg["flags"]
        },
        "questions": records,
        "review_queue": queue,
    }
    out["ce_absolute_language_association"] = ce_absolute_association(records)
    out["duplicates"]["searched_exact_total"] = len(Q)
    out["duplicates"]["searched_near_same_topic_pairs"] = sum(
        len(rows) * (len(rows) - 1) // 2 for rows in topicgroups.values()
    )
    out["families"][
        "scope_note"
    ] = "Family IDs are not independently measured cognitive difficulty."
    return out


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--context", required=True, type=Path)
    parser.add_argument("--output", required=True, type=Path)
    parser.add_argument("--expected-count", type=int)
    args = parser.parse_args(argv)
    if not args.context.is_absolute() or not args.output.is_absolute():
        parser.error("--context and --output must be absolute paths")
    if args.context.resolve() == args.output.resolve():
        parser.error("Output must not overwrite the input export")
    if args.expected_count is not None and args.expected_count < 0:
        parser.error("--expected-count must be nonnegative")
    raw = args.context.read_bytes()
    result = audit_context(
        json.loads(raw), hashlib.sha256(raw).hexdigest(), args.expected_count
    )
    args.output.write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n")
    output_hash = hashlib.sha256(args.output.read_bytes()).hexdigest()
    print(
        json.dumps(
            {
                "question_count": result["overall"]["total"],
                "style_flagged_unique": result["overall"]["style_flagged_unique"],
                "input_sha256": result["input_sha256"],
                "output_sha256": output_hash,
            },
            sort_keys=True,
        )
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
