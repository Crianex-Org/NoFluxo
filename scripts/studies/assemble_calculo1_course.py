#!/usr/bin/env python3
"""Assemble the course expansion offline; no model, database or publishing calls."""
import argparse
import copy
import hashlib
import json
import uuid
from pathlib import Path


def read(path):
    return json.loads(Path(path).read_text())


def write(path, value):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n")


def digest(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def canonical(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"))


def identity(label):
    return str(
        uuid.uuid5(uuid.NAMESPACE_URL, "nofluxo:calculo1:course:20261019:" + label)
    )


def require(condition, message):
    if not condition:
        raise ValueError(message)


def projection(raw):
    return {
        "topic_key": raw["topic_key"],
        "questions": [
            {
                "key": q["key"],
                "stem": q["payload"]["stem"],
                "options": copy.deepcopy(q["payload"]["options"]),
            }
            for q in raw["questions"]
        ],
    }


def freeze_projection(root, key, replace=False):
    root = Path(root)
    value = projection(read(root / "topics" / (key + ".json")))
    path = root / "reviews" / (key + ".projection.json")
    if path.exists():
        require(
            read(path) == value or replace,
            "Frozen blind projection differs; explicitly replace and repeat review: "
            + key,
        )
        if read(path) == value:
            return path
    write(path, value)
    return path


def source_records(index):
    allowed = {
        "id",
        "revision_id",
        "key",
        "title",
        "url",
        "kind",
        "excerpt",
        "locator",
        "rights_notes",
        "reference_date",
    }
    return [
        {k: v for k, v in s.items() if k in allowed and v is not None}
        for s in index["sources"]
    ]


def normalize_question(q, topic):
    q = copy.deepcopy(q)
    q["id"] = identity("question:" + topic["key"] + ":" + q["key"])
    q["revision_id"] = identity(
        "revision:"
        + q["id"]
        + ":"
        + canonical(
            {
                k: q[k]
                for k in (
                    "payload",
                    "objective_keys",
                    "source_locators",
                    "family_label",
                )
            }
        )
    )
    q["family_id"] = identity("family:" + topic["key"] + ":" + q["family_label"])
    return q


def references(rows, sources):
    result = []
    for row in rows:
        require(row["source_key"] in sources, "Unknown source: " + row["source_key"])
        require(bool(row.get("locator", "").strip()), "Missing precise source locator")
        result.append(
            {
                "source_revision_id": sources[row["source_key"]]["revision_id"],
                "locator": row["locator"],
            }
        )
    require(bool(result), "Content needs source references")
    return result


def content(question, topic, sources):
    return {
        "id": question["id"],
        "revision_id": question["revision_id"],
        "kind": "question",
        "origin": "ai_generated",
        "expected_library_revision_id": None,
        "payload": question["payload"],
        "family_id": question["family_id"],
        "family_label": question["family_label"],
        "author_label": "NoFluxo — elaboração didática original",
        "generation_metadata": {
            "authoring_profile": "universidade-matematica-v1",
            "completion_scope": "course-expansion-20261019",
        },
        "alignments": [
            {
                "topic_revision_id": topic["revision_id"],
                "role": "primary",
                "objective_keys": [],
            },
            {
                "topic_revision_id": topic["revision_id"],
                "role": "assesses",
                "objective_keys": question["objective_keys"],
            },
        ],
        "sources": references(question["source_locators"], sources),
        "placements": [
            {"node_id": topic["node_id"], "purpose": p}
            for p in ("guided", "general", "review", "diagnostic")
        ],
    }


def theory_content(raw, topic, sources, source_index):
    payload = raw["theory"]
    item = identity("theory:" + topic["key"])
    return {
        "id": item,
        "revision_id": identity(
            "revision:"
            + item
            + ":"
            + canonical(
                {
                    "payload": payload,
                    "topic_revision_id": topic["revision_id"],
                    "sources": source_index["topic_references"][topic["key"]],
                }
            )
        ),
        "kind": "theory",
        "origin": "ai_generated",
        "expected_library_revision_id": None,
        "family_id": None,
        "payload": payload,
        "author_label": "NoFluxo — elaboração didática original",
        "generation_metadata": {"authoring_profile": "universidade-matematica-v1"},
        "alignments": [
            {
                "topic_revision_id": topic["revision_id"],
                "role": "teaches",
                "objective_keys": [o["key"] for o in topic["objectives"]],
            },
        ],
        "sources": references(source_index["topic_references"][topic["key"]], sources),
        "placements": [{"node_id": topic["node_id"], "purpose": "theory"}],
    }


def worksheet(questions, title, solutions=False):
    lines = [
        "# " + title,
        "Resolva e justifique por escrito antes de escolher a alternativa. O app corrige apenas a alternativa, não a demonstração escrita.",
    ]
    for q in questions:
        p = q["payload"]
        lines.extend(
            [
                "## " + q["key"],
                p["stem"],
                "\n".join(o["id"] + ". " + o["text"] for o in p["options"]),
            ]
        )
        if solutions:
            lines.extend(
                [
                    "**Resposta: " + p["correct_option_id"] + "**",
                    p["explanation"],
                    "**Análise das outras alternativas**",
                    "\n".join(
                        k + ": " + v for k, v in p["distractor_explanations"].items()
                    ),
                ]
            )
    return "\n\n".join(lines) + "\n"


def assemble(root, repo=None):
    root = Path(root)
    blueprint = read(root / "course-blueprint.json")
    old = root.parent / blueprint["existing_unit1_package"]
    old_manifests = [
        read(old / name)
        for name in ("manifest.draft.json", "manifest.part-02.draft.json")
    ]
    inherited = [copy.deepcopy(c) for m in old_manifests for c in m["contents"]]
    old_unit = read(old / "unit-01.json")
    old_topics = old_unit["topics"]
    keep_nodes = {blueprint["root_node_id"], old_unit["id"]} | {
        t["node_id"] for t in old_topics
    }
    nodes = [
        copy.deepcopy(n) for n in old_manifests[0]["nodes"] if n["id"] in keep_nodes
    ]
    for node in nodes:
        if node["id"] == old_unit["id"]:
            node["position"] = 1
    source_index = read(root / "source-index.json")
    sources = source_records(source_index)
    old_sources = {s["key"]: s for m in old_manifests for s in m["sources"]}
    by_key = {**old_sources, **{s["key"]: s for s in sources}}
    old_source_ids = {s["id"] for s in old_sources.values()}
    new_sources = [s for s in sources if s["id"] not in old_source_ids]
    require(len(new_sources) <= 30, "Source batch exceeds parser limit")
    contracts, contents, banks, coverage = [], [], [], []
    exercise_sections, solution_sections = [], []
    for n, topic in enumerate(old_topics, 1):
        bank = read(old / ("topic-%02d.questions.json" % n))
        exercise_sections.append((1, n, worksheet(bank["questions"], topic["title"])))
        solution_sections.append(
            (1, n, worksheet(bank["questions"], topic["title"], True))
        )
    for unit in blueprint["units"]:
        nodes.append(
            {
                "id": unit["node_id"],
                "parent_id": blueprint["root_node_id"],
                "title": unit["title"],
                "position": unit["position"],
                "topic_revision_id": None,
            }
        )
        for topic in unit["topics"]:
            raw_file = root / "topics" / (topic["key"] + ".json")
            raw = read(raw_file)
            require(raw["topic_key"] == topic["key"], "Raw topic key mismatch")
            require(len(raw["questions"]) == 30, "Exactly thirty questions required")
            bank = {
                "topic_key": topic["key"],
                "questions": [normalize_question(q, topic) for q in raw["questions"]],
            }
            bank_file = root / "banks" / (topic["key"] + ".questions.json")
            write(bank_file, bank)
            freeze_projection(root, topic["key"])
            banks.append(
                {
                    "topic": topic["key"],
                    "topic_revision_id": topic["revision_id"],
                    "raw_file": str(raw_file.relative_to(root)),
                    "raw_sha256": digest(raw_file),
                    "file": str(bank_file.relative_to(root)),
                    "sha256": digest(bank_file),
                    "questions": 30,
                }
            )
            nodes.append(
                {
                    "id": topic["node_id"],
                    "parent_id": unit["node_id"],
                    "title": topic["title"],
                    "position": topic["position"],
                    "topic_revision_id": topic["revision_id"],
                }
            )
            contract = {
                k: copy.deepcopy(topic[k])
                for k in ("id", "revision_id", "title", "scope", "objectives")
            }
            contract.update(
                slug="calculo1-" + topic["key"],
                depth="Graduação introdutória: calcular e justificar hipóteses e condições de validade.",
                aliases=[],
                exclusions=[],
                normative_context=[],
                taxonomy_release_id=old_manifests[0]["topics"][0][
                    "taxonomy_release_id"
                ],
                category_id=old_manifests[0]["topics"][0]["category_id"],
            )
            contracts.append(contract)
            write(root / "contracts" / (topic["key"] + ".json"), contract)
            theory_payload = raw["theory"]
            theory = theory_content(raw, topic, by_key, source_index)
            contents.append(theory)
            (root / "banks" / (topic["key"] + ".theory.md")).write_text(
                theory_payload["body_markdown"].rstrip() + "\n"
            )
            for question in bank["questions"]:
                contents.append(content(question, topic, by_key))
                coverage.append(
                    {
                        "topic": topic["key"],
                        "question": question["key"],
                        "objectives": question["objective_keys"],
                        "family": question["family_label"],
                        "written_work_expected": question["university_authoring"][
                            "written_work_expected"
                        ],
                    }
                )
            ex = worksheet(bank["questions"], topic["title"])
            sol = worksheet(bank["questions"], topic["title"], True)
            (root / "worksheets").mkdir(exist_ok=True)
            (root / "worksheets" / (topic["key"] + ".exercicios.md")).write_text(ex)
            (root / "worksheets" / (topic["key"] + ".resolucoes.md")).write_text(sol)
            exercise_sections.append((unit["position"], topic["position"], ex))
            solution_sections.append((unit["position"], topic["position"], sol))
    batch_rows, previous = [], blueprint["expected_production_release_id"]
    batches = [contents[i : i + 100] for i in range(0, len(contents), 100)]
    release_seed = hashlib.sha256(
        canonical(
            {
                "contents": contents,
                "nodes": nodes,
                "sources": new_sources,
                "topics": contracts,
                "subject_context": blueprint["subject_context"],
            }
        ).encode()
    ).hexdigest()
    for i, batch in enumerate(batches, 1):
        release = identity("release:" + release_seed + ":part:" + str(i))
        manifest = {
            "subject_id": blueprint["subject_id"],
            "expected_release_id": previous,
            "release_id": release,
            "title": "Cálculo 1 — expansão, lote %d de %d" % (i, len(batches)),
            "rationale": "Preparação offline; revisão independente e guardas de publicação verificadas separadamente.",
            "topics": contracts if i == 1 else [],
            "sources": new_sources if i == 1 else [],
            "nodes": nodes,
            "contents": batch,
            "adoptions": [],
        }
        name = "manifests/part-%02d.draft.json" % i
        write(root / name, manifest)
        batch_rows.append(
            {
                "file": name,
                "sha256": digest(root / name),
                "contents": len(batch),
                "release_id": release,
            }
        )
        previous = release
    write(
        root / "question-banks.index.json",
        {
            "schema_version": 1,
            "status": "draft-until-independent-review-passes",
            "banks": banks,
            "manifests": batch_rows,
            "inherited": [
                {
                    "file": str((old / n).relative_to(root.parent)),
                    "sha256": digest(old / n),
                }
                for n in ("manifest.draft.json", "manifest.part-02.draft.json")
            ],
            "new_questions": len(coverage),
            "inherited_questions": 180,
            "questions": 180 + len(coverage),
            "theories": 6 + len(banks),
            "final_release_id": previous,
        },
    )
    write(
        root / "coverage-map.json",
        {"scope": "course-expansion", "questions": len(coverage), "lines": coverage},
    )
    write(
        root / "course-composition.json",
        {
            "schema_version": 1,
            "subject_id": blueprint["subject_id"],
            "expected_release_id": blueprint["expected_production_release_id"],
            "release_id": previous,
            "nodes": nodes,
            "topic_contracts": old_manifests[0]["topics"] + contracts,
            "inherited_content_ids": [c["id"] for c in inherited],
            "new_content_ids": [c["id"] for c in contents],
            "inherited_content_sha256": hashlib.sha256(
                canonical(inherited).encode()
            ).hexdigest(),
            "subject_context": blueprint["subject_context"],
            "inheritance": "Existing 186 published revisions resolve through the parent release; no replacement or duplicate content INSERTs.",
            "publication_status": "offline-only; independent-review verification is a separate gate",
        },
    )
    (root / "EXERCICIOS.md").write_text(
        "\n\n".join(s[2] for s in sorted(exercise_sections))
    )
    (root / "RESOLUCOES.md").write_text(
        "\n\n".join(s[2] for s in sorted(solution_sections))
    )
    return {
        "new_topics": len(banks),
        "new_questions": len(coverage),
        "questions": 180 + len(coverage),
        "theories": 6 + len(banks),
        "batches": len(batches),
        "production_writes": False,
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path)
    parser.add_argument("--freeze-topic")
    parser.add_argument("--replace-projection", action="store_true")
    args = parser.parse_args()
    if args.freeze_topic:
        print(freeze_projection(args.root, args.freeze_topic, args.replace_projection))
    else:
        print(json.dumps(assemble(args.root), ensure_ascii=False))
