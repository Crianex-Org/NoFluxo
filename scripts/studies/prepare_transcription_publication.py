#!/usr/bin/env python3
"""Build a lossless learner projection of already reviewed exam drafts. No network."""
from __future__ import annotations

import argparse
import base64
import hashlib
import json
import re
from pathlib import Path
import uuid

NS = uuid.UUID("7b2f84da-b777-5f50-9d77-e46e10849ec9")
EXAMS = ["pcpe-2016-fisica", "pcpe-2016-quimica", "pf-2025-fisica"]
TITLE = "Perito Criminal · Física e Química — Provas anteriores"


def uid(value):
    return str(uuid.uuid5(NS, value))


def sha(value):
    return hashlib.sha256(value).hexdigest()


def read(path):
    return json.loads(Path(path).read_text())


def require(ok, message):
    if not ok:
        raise ValueError(message)


def figures(assets):
    result = []
    seen = set()
    for a in assets:
        digest = a.get("crop_sha256", a.get("sha256"))
        if digest in seen:
            continue
        body = Path(a["path"]).read_bytes()
        require(
            sha(body) == digest and body[:8] == b"\x89PNG\r\n\x1a\n", "FIGURE_CHANGED"
        )
        require(len(body) <= 1024 * 1024, "FIGURE_TOO_LARGE")
        seen.add(digest)
        alt = (
            a.get("description", "Figura original da prova")
            .replace("[", "(")
            .replace("]", ")")
            .replace("\n", " ")
        )
        result.append(
            "!["
            + alt
            + "](data:image/png;base64,"
            + base64.b64encode(body).decode()
            + ")"
        )
    return result


def project(draft):
    meta, transcript = draft["generation_metadata"], draft["payload"]["transcript"]
    workflow, enrichment = meta["workflow"], meta["enrichment"]
    require(
        workflow["status"] == "ready_for_editorial_review" and workflow["holds"] == [],
        "NOT_READY",
    )
    require(
        enrichment["validation_holds"] == []
        and workflow["official_key"]["status"] == "reconciled",
        "UNRESOLVED_PROOF",
    )
    require(
        meta["source_pdf_bytes_verified"] is True
        and meta["source_asset_bytes_verified"] is True,
        "SOURCE_NOT_VERIFIED",
    )
    require(transcript["kind"] in ["multiple_choice", "true_false"], "UNSUPPORTED_KIND")
    blocks = []
    media = []
    for passage in draft["payload"]["passages"]:
        blocks.append(passage["body_markdown"])
        media.extend(passage.get("assets", []))
    blocks.append(transcript["stem_markdown"])
    option_assets = {}
    for asset in transcript.get("assets", []):
        match = re.match(
            r"^(?:Alternativa|Opção)\s+([A-E]):", asset.get("description", ""), re.I
        )
        if match:
            option_assets.setdefault(match.group(1).upper(), []).append(asset)
        else:
            media.append(asset)
    blocks.extend(figures(media))
    occ = meta["occurrence"]
    ident = occ["identity"]
    label = " · ".join(
        [
            ident["institution"],
            str(ident["edition"]),
            ident["area"],
            "Questão " + str(occ["printed_number"]),
        ]
    )
    blocks.append(
        "**Fonte:** "
        + label
        + ".\n\nEnunciado de prova anterior; resolução didática revisada. Não constitui prova oficial completa nem conteúdo oficial da PCDF."
    )
    answer = workflow["official_key"]["answer"]
    payload = {
        "stem": "\n\n".join(blocks),
        "explanation": enrichment["explanation"],
        "difficulty": 3,
        "difficulty_rationale": "Dificuldade inicial intermediária para prática; não é estimativa psicométrica calibrada.",
    }
    if transcript["kind"] == "true_false":
        require(answer in ["C", "E"], "INVALID_CE_KEY")
        payload.update(format="CE", correct_boolean=answer == "C")
    else:
        options = transcript["options"]
        require(
            len(options) in [4, 5]
            and len({o["label"] for o in options}) == len(options),
            "INVALID_OPTIONS",
        )
        require(answer in {o["label"] for o in options}, "INVALID_MC_KEY")
        distractors = enrichment["distractor_explanations"]
        require(
            all(
                isinstance(distractors.get(o["label"]), str)
                and distractors[o["label"]].strip()
                for o in options
                if o["label"] != answer
            ),
            "MISSING_DISTRACTORS",
        )
        rendered_options = []
        for o in options:
            parts = [o["body_markdown"]] + figures(option_assets.get(o["label"], []))
            body = "\n\n".join(part for part in parts if part.strip())
            require(body.strip(), "EMPTY_OPTION_WITHOUT_FIGURE")
            rendered_options.append({"id": o["label"], "text": body})
        payload.update(
            format="ABCDE" if len(options) == 5 else "ABCD",
            correct_option_id=answer,
            options=rendered_options,
            distractor_explanations=distractors,
        )
    classification = (
        enrichment.get("effective_classification") or enrichment["classification"]
    )
    require(
        classification["status"] == "mapped"
        and not classification.get("provisional", False),
        "UNMAPPED",
    )
    selected = classification.get("selected_topics") or classification.get(
        "suggestions"
    )
    require(selected, "NO_TOPIC")
    refs = [s["ref"] for s in selected]
    return (
        payload,
        refs,
        {
            "figure_sha256": sorted(
                {
                    a.get("crop_sha256", a.get("sha256"))
                    for a in media
                    + [a for group in option_assets.values() for a in group]
                }
            ),
            "classification_origin": enrichment.get(
                "classification_origin", "native_jev"
            ),
            "review_kind": workflow.get("solution_status"),
            "fresh_provider_calls": 0,
        },
    )


def build(bundle_path, taxonomy_path, additions_path, expected=182):
    bundle = read(bundle_path)
    taxonomy = read(taxonomy_path)["topics"] + read(additions_path)["topics"]
    by_topic = {t["revision_id"]: t for t in taxonomy}
    rows = []
    for d in bundle["content_revisions"]:
        m = d["generation_metadata"]
        if (
            m["occurrence"]["exam_id"] not in EXAMS
            or m["workflow"]["status"] != "ready_for_editorial_review"
        ):
            continue
        payload, refs, evidence = project(d)
        for ref in refs:
            t = by_topic.get(ref["revision_id"])
            require(
                t
                and t["topic_id"] == ref["topic_id"]
                and set(ref["objective_keys"]) <= set(t["objective_keys"]),
                "TOPIC_REF_MISMATCH",
            )
        rows.append(
            {
                "draft_revision_id": d["id"],
                "item_id": d["item_id"],
                "revision_id": uid("learner:" + d["id"]),
                "family_id": uid("family:" + d["item_id"]),
                "exam_id": m["occurrence"]["exam_id"],
                "question_id": m["occurrence"]["question_id"],
                "number": m["occurrence"]["printed_number"],
                "payload": payload,
                "refs": refs,
                "evidence": evidence,
            }
        )
    require(
        len(rows) == expected and len({r["item_id"] for r in rows}) == expected,
        "EXPECTED_READY_COUNT",
    )
    selected_topics = sorted({ref["revision_id"] for r in rows for ref in r["refs"]})
    return {
        "format": "transcription-learner-publication-v1",
        "title": TITLE,
        "subject_id": uid("subject"),
        "release_id": uid("release:182:20261103"),
        "batch_id": uid("batch:182:20261103"),
        "key_id": uid("publication-key"),
        "taxonomy_release_id": uid("taxonomy"),
        "topics": [by_topic[t] for t in selected_topics],
        "rows": rows,
        "input_sha256": {
            str(p): sha(Path(p).read_bytes())
            for p in [bundle_path, taxonomy_path, additions_path]
        },
        "authorization": "Push these changes and make the 182 ready questions available in the app.",
    }


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--bundle", required=True)
    p.add_argument("--taxonomy", required=True)
    p.add_argument("--additions", required=True)
    p.add_argument("--out", required=True)
    a = p.parse_args()
    result = build(a.bundle, a.taxonomy, a.additions)
    Path(a.out).write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n")
    print(
        json.dumps(
            {
                "questions": len(result["rows"]),
                "topics": len(result["topics"]),
                "sha256": sha(Path(a.out).read_bytes()),
            }
        )
    )


if __name__ == "__main__":
    main()
