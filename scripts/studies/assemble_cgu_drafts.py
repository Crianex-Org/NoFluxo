from pathlib import Path
import json
import uuid
import hashlib
import re
import unicodedata
import argparse

parser = argparse.ArgumentParser(
    description="Assemble reviewed CGU drafts without provider or database calls."
)
parser.add_argument(
    "--run-dir",
    type=Path,
    default=Path(__file__).resolve().parents[2]
    / "supabase/study-content/cgu-infra-20261013",
)
parser.add_argument(
    "--without-review",
    action="store_true",
    help="Structural inspection only; never stage these outputs.",
)
args = parser.parse_args()
r = args.run_dir
c = json.loads((r / "context.json").read_text())
cat = json.loads((r / "catalogue.json").read_text())
taxonomy = c["tax"]["release"]["id"]
category = next(x["id"] for x in c["tax"]["nodes"] if x["title"] == "Computação")
topics = {t["key"]: t for t in cat["topics"]}


def uid(s):
    return str(uuid.uuid5(uuid.NAMESPACE_URL, "nofluxo-cgu-authoring-20261013:" + s))


def digest(data):
    return hashlib.sha256(data).hexdigest()


def norm(s):
    return re.sub(r"\s+", " ", unicodedata.normalize("NFKC", s).casefold()).strip()


def load_ready(require_review=True):
    ready = []
    issues = []
    stems = {}
    for meta in cat["topics"]:
        found = list(r.glob("author-*/" + meta["key"] + ".json"))
        if len(found) != 1:
            continue
        p = found[0]
        raw = p.read_bytes()
        obj = json.loads(raw)
        reviewpath = r / "sol-reviews" / p.name
        if require_review:
            if not reviewpath.exists():
                continue
            review = json.loads(reviewpath.read_text())
            if (
                review.get("reviewed_file_sha256") != digest(raw)
                or review.get("overall") != "pass"
            ):
                continue
        else:
            review = {}
        assert obj["key"] == meta["key"], p
        assert len(obj["questions"]) >= 20, (p, "question floor")
        assert len(obj["questions"]) == 20, (p, "initial batch sizing expects20")
        assert len(obj["theory"]["body_markdown"].split()) >= 300, (
            p,
            "theory too short",
        )
        assert len(obj["grounding_note"].split()) >= 150, (
            p,
            "grounding note too short",
        )
        assert obj["references"] and all(
            v["url"].startswith("https://") for v in obj["references"]
        ), (p, "source refs")
        objectives = (
            meta.get("existing_objectives")
            if meta["reuse_existing"]
            else obj["contract"]["objectives"]
        )
        keys = {x["key"] for x in objectives}
        seen = set()
        families = [q["family_label"] for q in obj["questions"]]
        assert all(families), (p, "family labels required; variants may share one")
        for n, q in enumerate(obj["questions"], 1):
            a = q["payload"]
            assert set(q["objective_keys"]) <= keys and q["objective_keys"], (
                p,
                n,
                "objective keys",
            )
            assert (
                a["stem"]
                and a["explanation"]
                and a["difficulty_rationale"]
                and a["difficulty"] in range(1, 6)
            ), (p, n, "envelope")
            if a["format"] == "CE":
                assert a["correct_option_id"] in ["C", "E"], (p, n, "CEkey")
            else:
                ids = (
                    list("ABCDE")
                    if a["format"] == "ABCDE"
                    else list("ABCD") if a["format"] == "ABCD" else []
                )
                assert ids and [x["id"] for x in a["options"]] == ids, (p, n, "options")
                assert a["correct_option_id"] in ids and set(
                    a["distractor_explanations"]
                ) == set(ids) - {a["correct_option_id"]}, (p, n, "distractors")
                assert len({norm(x["text"]) for x in a["options"]}) == len(ids), (
                    p,
                    n,
                    "duplicate alternatives",
                )
            assert not re.search(
                r"<\/?[a-z!][^>]*>|javascript\s*:", json.dumps(a), re.I
            ), (p, n, "unsafe markup")
            key = norm(a["stem"])
            assert key not in seen, (p, n, "duplicate stem")
            seen.add(key)
            if key in stems:
                issues.append(
                    {
                        "code": "CROSS_TOPIC_IDENTICAL_STEM",
                        "first": stems[key],
                        "second": [meta["key"], n],
                    }
                )
            stems[key] = [meta["key"], n]
        assessed = {
            key for question in obj["questions"] for key in question["objective_keys"]
        }
        assert keys <= assessed, (p, "unassessed objectives", keys - assessed)
        ready.append((meta, obj, review, digest(raw), p))
    return ready, issues


def assemble(require_review=True):
    ready, issues = load_ready(require_review)
    (r / "assembly-issues.json").write_text(
        json.dumps(issues, ensure_ascii=False, indent=2) + "\n"
    )
    if issues:
        raise ValueError("Cross-topic duplicate stems; inspect assembly-issues.json")
    out = r / "manifests"
    out.mkdir(exist_ok=True)
    index = []
    # Three populated syllabus leaves per independent staging draft (63 content revisions; leaves room for carried fixtures under100).
    # Every draft preserves the old IaaS node and the complete98-leaf tree as a navigation skeleton.
    # Other draft topics remain grouping-only until merged/rebased for later semantic publication.
    ready_by_key = {entry[0]["key"]: entry for entry in ready}
    for start in range(0, len(cat["topics"]), 3):
        planned = cat["topics"][start : start + 3]
        if not all(t["key"] in ready_by_key for t in planned):
            continue
        group = [ready_by_key[t["key"]] for t in planned]
        labels = [x[0]["key"] for x in group]
        version = digest("".join(x[3] for x in group).encode())[:16]
        batchlabel = "cgu-infra-" + labels[0] + "-" + version
        m = {
            **c["base"],
            "release_id": uid(batchlabel + ":release"),
            "title": "CGU Infra — rascunho " + ", ".join(labels),
            "rationale": "Autoria original; revisão independente Sol registrada fora do receipt API; somente stage/preview, Claude API pendente. Lote independente baseado na release inicial; rebase/merge antes de publicação cumulativa.",
            "topics": [],
            "sources": [],
            "contents": [],
            "adoptions": [],
            "nodes": [dict(n) for n in cat["nodes"]],
        }
        node_map = {n["id"]: n for n in m["nodes"]}
        node_map[c["tree"]["nodes"][1]["id"]]["topic_revision_id"] = c["tree"]["nodes"][
            1
        ]["topic_revision_id"]
        relevant = {x[0]["discipline_slug"] for x in group}
        for d in cat["disciplines"]:
            if d["slug"] not in relevant:
                continue
            m["sources"].append(
                {
                    "id": uid("syllabus:" + d["slug"] + ":" + batchlabel),
                    "revision_id": uid(
                        "syllabus-revision:" + d["slug"] + ":" + batchlabel
                    ),
                    "key": "cgu-edital-2026-"
                    + d["slug"]
                    + "-"
                    + version
                    + "-"
                    + labels[0],
                    "title": "Edital CGU2026 — Cargo3 — " + d["title"],
                    "url": cat["source_url"],
                    "kind": "syllabus",
                    "excerpt": d["official_text"],
                    "locator": "15.2.4, Cargo3, "
                    + d["title"]
                    + "; DOM oficial observado em2026-10-13, transcrição do parágrafo de conhecimentos específicos.",
                    "rights_notes": "Fonte pública DOU; transcrição literal do conteúdo programático para evidência de cobertura, não gabarito oficial.",
                    "reference_date": "2026-10-13",
                }
            )
        for meta, obj, review, h, p in group:
            key = meta["key"]
            revision = meta["topic_revision_id"]
            objectives = (
                meta.get("existing_objectives")
                if meta["reuse_existing"]
                else obj["contract"]["objectives"]
            )
            node_map[meta["node_id"]]["topic_revision_id"] = revision
            if not meta["reuse_existing"]:
                m["topics"].append(
                    {
                        "id": meta["topic_id"],
                        "revision_id": revision,
                        "slug": "cgu-infra-" + key,
                        "title": meta["title"],
                        "scope": obj["contract"]["scope"],
                        "depth": obj["contract"]["depth"],
                        "aliases": obj["contract"].get("aliases", []),
                        "objectives": objectives,
                        "exclusions": obj["contract"].get("exclusions", []),
                        "normative_context": obj["contract"].get(
                            "normative_context", []
                        ),
                        "taxonomy_release_id": taxonomy,
                        "category_id": category,
                    }
                )
            note_id = uid("note:" + key + ":" + h)
            note_rev = uid("note-revision:" + key + ":" + h)
            references = "\n".join(
                x["title"]
                + " — "
                + x["url"]
                + " — "
                + x["locator"]
                + " — "
                + x.get("note", "")
                for x in obj["references"]
            )
            m["sources"].append(
                {
                    "id": note_id,
                    "revision_id": note_rev,
                    "key": "cgu-nota-autoral-" + key + "-" + h[:16],
                    "title": "Síntese autoral de apoio — " + meta["title"],
                    "kind": "author_reference",
                    "excerpt": "Síntese original produzida para autoria assistida. Não é transcrição das referências nem prova de consulta externa pelo MCP.\n\n"
                    + obj["grounding_note"]
                    + "\n\nReferências declaradas pelo autor:\n"
                    + references,
                    "locator": "Nota técnica autoral integral; referências declaradas e revisão Sol no artefato externo.",
                    "rights_notes": "Texto original de autoria assistida por IA; material rascunho, sem validação Claude API ou publicação.",
                    "reference_date": "2026-10-13",
                }
            )
            syllabus = next(
                s
                for s in m["sources"]
                if s["kind"] == "syllabus" and meta["discipline"] in s["title"]
            )
            refs = [
                {
                    "source_revision_id": note_rev,
                    "locator": "Síntese autoral e referências; validar sustentação externa antes de publicação.",
                },
                {
                    "source_revision_id": syllabus["revision_id"],
                    "locator": meta["discipline"]
                    + ", item "
                    + meta["code"]
                    + " (cobertura curricular).",
                },
            ]
            metadata = {
                "authoring_run": "cgu-infra-20261013",
                "syllabus_key": key,
                "author_file_sha256": h,
                "agent_review": {
                    "model": "gpt-6.1-sol",
                    "status": "pass" if review else "pending",
                    "review_artifact": "sol-reviews/" + key + ".json",
                },
                "claude_api_validation": "pending",
                "publication": "not_requested",
                "original_material": True,
            }
            base = {
                "origin": "ai_generated",
                "expected_library_revision_id": None,
                "author_label": p.parent.name,
                "generation_metadata": metadata,
                "sources": refs,
            }
            m["contents"].append(
                {
                    **base,
                    "id": uid(key + ":theory"),
                    "revision_id": uid(key + ":theory-revision:" + h),
                    "kind": "theory",
                    "family_id": None,
                    "payload": obj["theory"],
                    "alignments": [
                        {
                            "topic_revision_id": revision,
                            "role": "teaches",
                            "objective_keys": [o["key"] for o in objectives],
                        }
                    ],
                    "placements": [{"node_id": meta["node_id"], "purpose": "theory"}],
                }
            )
            for n, q in enumerate(obj["questions"], 1):
                payload = dict(q["payload"])
                if payload["format"] == "CE":
                    payload["correct_boolean"] = payload.pop("correct_option_id") == "C"
                    payload.pop("distractor_explanations", None)
                m["contents"].append(
                    {
                        **base,
                        "id": uid(key + ":question:" + str(n)),
                        "revision_id": uid(
                            key + ":question-revision:" + str(n) + ":" + h
                        ),
                        "kind": "question",
                        "family_id": uid(key + ":family:" + q["family_label"]),
                        "family_label": q["family_label"],
                        "payload": payload,
                        "alignments": [
                            {
                                "topic_revision_id": revision,
                                "role": "primary",
                                "objective_keys": [],
                            },
                            {
                                "topic_revision_id": revision,
                                "role": "assesses",
                                "objective_keys": q["objective_keys"],
                            },
                        ],
                        "placements": [
                            {"node_id": meta["node_id"], "purpose": "guided"},
                            {"node_id": meta["node_id"], "purpose": "general"},
                            {"node_id": meta["node_id"], "purpose": "review"},
                            {"node_id": meta["node_id"], "purpose": "diagnostic"},
                        ],
                    }
                )
        dest = out / (batchlabel + ".json")
        dest.write_text(json.dumps(m, ensure_ascii=False, indent=2) + "\n")
        index.append(
            {
                "file": dest.name,
                "idempotency_key": batchlabel,
                "topic_keys": labels,
                "question_count": 20 * len(group),
                "theory_count": len(group),
                "manifest_sha256": digest(dest.read_bytes()),
            }
        )
    (r / "batch-index.json").write_text(
        json.dumps(index, ensure_ascii=False, indent=2) + "\n"
    )
    print(
        json.dumps(
            {
                "ready_topics": len(ready),
                "batches": len(index),
                "questions": 20 * len(ready),
                "cross_topic_duplicates": len(issues),
            }
        )
    )


if __name__ == "__main__":
    assemble(not args.without_review)
