#!/usr/bin/env python3
"""Assemble authored first-unit files offline; never connects to a database."""
import argparse
import copy
import hashlib
import json
import re
import uuid
from pathlib import Path


def read(path):
    return json.loads(path.read_text())


def write(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n")


def assemble(root):
    root = Path(root)
    unit = read(root / "unit-01.json")
    manifest = read(root / "manifest.draft.json")
    contents = [c for c in manifest["contents"] if c["kind"] == "theory"]
    sources = {s["key"]: s for s in manifest["sources"]}
    index = []
    coverage = []
    worksheets = root / "worksheets"
    worksheets.mkdir(exist_ok=True)
    exercises = [
        "# Cálculo 1 — unidade 1: 180 questões",
        "Resolva, registre os cálculos e justifique as condições antes de escolher a alternativa. Cada questão possui uma resposta única; os passos escritos não recebem pontuação automática no app.",
    ]
    solutions = [
        "# Cálculo 1 — unidade 1: respostas comentadas",
        "Resoluções das mesmas 180 questões. O campo explanation de cada item contém o texto de feedback destinado ao aluno.",
    ]
    all_bank_hashes = []
    for number, topic in enumerate(unit["topics"], 1):
        file = root / f"topic-{number:02d}.questions.json"
        bank = read(file)
        digest = hashlib.sha256(file.read_bytes()).hexdigest()
        all_bank_hashes.append(digest)
        if len(bank["questions"]) != 30 or bank["topic_key"] != topic["key"]:
            raise ValueError("Expected exactly 30 questions for each matching topic")
        index.append(
            {
                "topic": topic["key"],
                "topic_revision_id": topic["revision_id"],
                "file": file.name,
                "sha256": digest,
                "questions": 30,
            }
        )
        ex = [
            "# " + topic["title"],
            "Mesmas 30 questões do banco deste tópico. Apresente cálculos e justificativas; as alternativas verificam o resultado selecionado.",
        ]
        sol = ["# Respostas comentadas — " + topic["title"]]
        open_first = [
            "# Conceito, domínio e imagem — lista de 30 exercícios",
            "Apresente os cálculos e justifique as restrições. Raízes pares são principais não negativas; raízes cúbicas são reais.",
        ]
        for q in bank["questions"]:
            payload = q["payload"]
            if (
                not payload["explanation"]
                or len(payload["distractor_explanations"]) != 4
            ):
                raise ValueError("Missing student-facing explanation")
            refs = [
                {
                    "source_revision_id": sources[k]["revision_id"],
                    "locator": sources[k]["locator"],
                }
                for k in topic["theory"]["source_keys"]
                if k in sources and k != "unb-programa"
            ]
            contents.append(
                {
                    "id": q["id"],
                    "revision_id": q["revision_id"],
                    "kind": "question",
                    "origin": "ai_generated",
                    "expected_library_revision_id": None,
                    "payload": payload,
                    "family_id": q["family_id"],
                    "family_label": q["family_label"],
                    "author_label": "NoFluxo — elaboração didática original",
                    "generation_metadata": {
                        "authoring_profile": "universidade-matematica-v1",
                        "completion_scope": "unit-01-six-topics",
                        "completion_date": "2026-10-18",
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
                            "objective_keys": q["objective_keys"],
                        },
                    ],
                    "sources": refs,
                    "placements": [
                        {"node_id": topic["node_id"], "purpose": purpose}
                        for purpose in ["guided", "general", "review", "diagnostic"]
                    ],
                }
            )
            title = "## Questão " + q["key"]
            question = [title, payload["stem"]] + [
                o["id"] + ". " + o["text"] for o in payload["options"]
            ]
            ex.extend(question)
            answer = next(
                o["text"]
                for o in payload["options"]
                if o["id"] == payload["correct_option_id"]
            )
            sol.extend(
                [
                    title,
                    "**Resposta: " + answer + "**",
                    payload["explanation"],
                    "**Por que as outras alternativas não servem:**",
                ]
            )
            for option in payload["options"]:
                if option["id"] != payload["correct_option_id"]:
                    sol.append(
                        option["id"]
                        + ": "
                        + payload["distractor_explanations"][option["id"]]
                    )
            if number == 1:
                stem = re.sub(
                    r"(?:^|(?<=\. )|\n\n)(?:Os|O|As|A) (?:resultados|conjuntos|domínio|respostas)[^$]*são:$",
                    "",
                    payload["stem"],
                ).strip()
                open_first.extend(["## Questão " + q["key"].split("-")[-1], stem])
            coverage.append(
                {
                    "question": q["key"],
                    "topic": topic["key"],
                    "objectives": q["objective_keys"],
                    "family": q["family_label"],
                    "role": q["university_authoring"]["exercise_role"],
                    "expected_work": q["university_authoring"]["expected_written_work"],
                }
            )
        (worksheets / f"{number:02d}-exercicios.md").write_text(
            "\n\n".join(open_first if number == 1 else ex) + "\n"
        )
        (worksheets / f"{number:02d}-resolucoes.md").write_text("\n\n".join(sol) + "\n")
        exercises.extend(["# " + topic["title"], *ex[2:]])
        solutions.extend(["# " + topic["title"], *sol[1:]])
    manifest["contents"] = contents
    manifest["release_id"] = str(
        uuid.uuid5(
            uuid.NAMESPACE_URL,
            "nofluxo:calculo1:unit1:complete:" + ":".join(all_bank_hashes),
        )
    )
    manifest["title"] = "Cálculo 1 — unidade 1 completa: 180 questões e seis teorias"
    manifest["rationale"] = (
        "Trinta questões por tópico da primeira unidade, com explicações destinadas ao aluno e revisão independente por tópico. Manifesto offline; não autoriza importação ou publicação."
    )
    # Respect the existing 100-content batch limit; never relax the backend guard.
    first = copy.deepcopy(manifest)
    second = copy.deepcopy(manifest)
    questions = [c for c in contents if c["kind"] == "question"]
    first["contents"] = [c for c in contents if c["kind"] == "theory"] + questions[:90]
    first["release_id"] = str(
        uuid.uuid5(uuid.NAMESPACE_URL, manifest["release_id"] + ":part1")
    )
    first["title"] = "Cálculo 1 — unidade 1: parte 1 de 2"
    second["contents"] = questions[90:]
    second["expected_release_id"] = first["release_id"]
    second["title"] = "Cálculo 1 — unidade 1: parte 2 de 2"
    second["topics"] = []
    second["sources"] = []
    second.pop("taxonomy_extension", None)
    write(root / "manifest.draft.json", first)
    write(root / "manifest.part-02.draft.json", second)
    write(
        root / "question-banks.index.json",
        {
            "unit_id": unit["id"],
            "questions": 180,
            "questions_per_topic": 30,
            "theories": 6,
            "banks": index,
            "manifests": [
                {"file": "manifest.draft.json", "questions": 90, "theories": 6},
                {"file": "manifest.part-02.draft.json", "questions": 90, "theories": 0},
            ],
        },
    )
    write(
        root / "coverage-map.json",
        {
            "scope": "unit-01-complete",
            "questions": 180,
            "practice_policy": "Prática deliberada e síntese por tópico; não se alega haver 180 mecanismos inéditos.",
            "lines": coverage,
        },
    )
    course = read(root / "course.json")
    course["pilot_scope"] = {
        "theory_units": [1],
        "question_units": [1],
        "questions_total": 180,
        "questions_per_topic": 30,
        "question_topics": [t["key"] for t in unit["topics"]],
        "other_units_question_count": 0,
    }
    write(root / "course.json", course)
    (root / "EXERCICIOS.md").write_text("\n\n".join(exercises) + "\n")
    (root / "RESOLUCOES.md").write_text("\n\n".join(solutions) + "\n")
    return {
        "topics": 6,
        "questions": 180,
        "theories": 6,
        "student_explanations": 180,
        "distractor_explanations": 720,
        "production_writes": False,
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path)
    print(json.dumps(assemble(parser.parse_args().root), ensure_ascii=False))
