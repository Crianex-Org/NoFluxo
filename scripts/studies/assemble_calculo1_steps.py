#!/usr/bin/env python3
"""Assemble explanation-only candidates from authored topic files; no API/DB."""
import hashlib
import json
from pathlib import Path
import uuid

ROOT = Path(__file__).resolve().parents[2]
PACKET = ROOT / "supabase/study-content/calculo1-step-solutions-20261019"
NAMESPACE = uuid.UUID("1077bd4e-d0ce-5aba-aee6-435c824f6c20")


def sha(raw):
    return hashlib.sha256(raw).hexdigest()


def read(path):
    return json.loads(path.read_text())


def write(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n")


def assemble():
    index = read(PACKET / "source-index.json")
    pilot = read(
        ROOT
        / "supabase/study-content/calculo1-step-solutions-pilot-20261019/pilot.json"
    )
    approved = {i["revision_id"]: i["proposed_explanation"] for i in pilot["items"]}
    done = []
    for topic in index["topics"]:
        source = read(PACKET / "inputs" / topic["file"])
        output = PACKET / "solutions" / topic["file"]
        if not output.exists():
            continue
        authored = read(output)
        if len(authored["items"]) != 30:
            raise ValueError(f"INCOMPLETE_TOPIC: {topic['number']}")
        items = {i["original_revision_id"]: i for i in authored["items"]}
        questions = []
        for entry in source["questions"]:
            original = entry["original_content"]
            item = items.pop(original["revision_id"])
            assert item["number"] == entry["number"]
            text = item["explanation"]
            if original["revision_id"] in approved:
                assert text == approved[original["revision_id"]], "PILOT_CHANGED"
            payload = {**original["payload"], "explanation": text}
            questions.append(
                {
                    "key": f"T{topic['number']:02d}Q{entry['number']:02d}",
                    "item_id": original["id"],
                    "previous_revision_id": original["revision_id"],
                    "revision_id": str(
                        uuid.uuid5(
                            NAMESPACE,
                            original["revision_id"] + ":" + sha(text.encode()),
                        )
                    ),
                    "payload": payload,
                    "original_content": original,
                }
            )
        assert not items
        bank = {
            "schema_version": 1,
            "topic_number": topic["number"],
            "topic_revision_id": topic["topic_revision_id"],
            "author": authored["author"],
            "questions": questions,
        }
        target = PACKET / "banks" / topic["file"]
        raw = (json.dumps(bank, ensure_ascii=False, indent=2) + "\n").encode()
        if not target.exists() or target.read_bytes() != raw:
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(raw)
        done.append(
            {
                "topic_number": topic["number"],
                "file": topic["file"],
                "bank_sha256": sha(raw),
                "questions": 30,
            }
        )
    if len(done) == 34:
        write(
            PACKET / "banks.index.json",
            {
                "schema_version": 1,
                "subject_id": index["subject_id"],
                "expected_release_id": index["base_release_id"],
                "release_id": str(
                    uuid.uuid5(NAMESPACE, ":".join(i["bank_sha256"] for i in done))
                ),
                "topics": done,
                "questions": 1020,
            },
        )
    print(json.dumps({"assembled_topics": len(done), "questions": len(done) * 30}))


if __name__ == "__main__":
    assemble()
