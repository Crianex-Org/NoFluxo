"""Offline synthetic tasks; fixture letters are not keys for actual exams."""

import base64
import copy
import json
from pathlib import Path
import struct
import tempfile
import unittest

import transcription_key_tasks as tasks
import transcription_keys as keys


class OfficialKeyTaskTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        exam = self.file("exam.pdf", b"%PDF-1.4\nsynthetic exam")
        key = self.file("key.pdf", b"%PDF-1.4\nsynthetic key")
        page = self.file(
            "page.png",
            base64.b64decode(
                "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aD1sAAAAASUVORK5CYII="
            ),
        )
        self.archive = {
            "exams": {
                "exam": {
                    "identity": {
                        "institution": "Synthetic",
                        "board": "Fixture",
                        "edition": "2026",
                        "role": "Perito",
                        "area": "Physics",
                        "booklet": "A",
                        "section": "specific",
                    },
                    "source": exam,
                    "identity_requires_source_review": True,
                }
            },
            "passages": {
                "p": {
                    "id": "p",
                    "body_markdown": "Private source passage.",
                    "assets": [],
                }
            },
            "assets": {},
            "questions": [
                {
                    "exam": "exam",
                    "id": "objective-1",
                    "printed_number": 1,
                    "kind": "multiple_choice",
                    "stem_markdown": "PRIVATE QUESTION STEM",
                    "options": [
                        {"label": l, "body_markdown": "Private option " + l}
                        for l in "ABCD"
                    ],
                    "passage_ids": ["p"],
                    "assets": [],
                },
                {
                    "exam": "exam",
                    "id": "objective-2",
                    "printed_number": 2,
                    "kind": "true_false",
                    "stem_markdown": "Second private stem",
                    "options": [],
                },
                {
                    "exam": "exam",
                    "id": "essay-1",
                    "printed_number": 1,
                    "kind": "essay",
                    "stem_markdown": "Private essay",
                    "options": [],
                },
            ],
        }
        self.sources = [
            {
                "exam_id": "exam",
                "key_source": {
                    **key,
                    "label": "Synthetic declared key",
                    "url": "https://example.org/key.pdf",
                },
                "version": {"id": "p1", "kind": "provisional", "supersedes": []},
                "pages": [
                    {
                        "page": 3,
                        "image_path": page["path"],
                        "image_sha256": page["sha256"],
                    }
                ],
            }
        ]
        self.packet = json.loads(
            Path(tasks.plan(self.archive, self.sources, self.root)[0]).read_text()
        )

    def file(self, name, data):
        path = self.root / name
        path.write_bytes(data)
        return {"path": str(path), "sha256": tasks.p.file_hash(path)}

    def output(self, packet=None):
        packet = packet or self.packet
        inputs = packet["inputs"]
        bundle = {
            k: copy.deepcopy(inputs[k])
            for k in (
                "exam_id",
                "exam_identity",
                "exam_source",
                "key_source",
                "version",
            )
        }
        bundle.update(
            schema_version="official-key-bundle-v1",
            bundle_id="synthetic-bundle",
            entries=[
                {
                    **x,
                    "answer": "B" if x["kind"] == "multiple_choice" else "annulled",
                    "evidence": {
                        "source_label": inputs["key_source"]["label"],
                        "page": 3,
                        "snippet": str(x["printed_number"]) + " literal source mark",
                    },
                }
                for x in inputs["inventory"]
            ],
        )
        return {
            k: packet[k]
            for k in ("schema_version", "stage", "question_id", "packet_sha256")
        } | {"result": bundle}

    def reseal(self, packet):
        packet["packet_sha256"] = tasks.digest(
            {k: v for k, v in packet.items() if k != "packet_sha256"}
        )
        return packet

    def test_identical_json_contract_for_api_and_direct_and_idempotent_plan(self):
        output = self.output()
        self.assertEqual(
            tasks.validate_result(self.packet, self.archive, output), output
        )
        api_roundtrip = json.loads(json.dumps(output))
        self.assertEqual(
            tasks.validate_result(self.packet, self.archive, api_roundtrip), output
        )
        again = tasks.plan(self.archive, self.sources, self.root)
        self.assertEqual(json.loads(Path(again[0]).read_text()), self.packet)
        output["result"]["entries"][0]["answer"] = "A"
        self.assertEqual(api_roundtrip["result"]["entries"][0]["answer"], "B")

    def test_packet_has_inventory_but_no_question_or_enrichment_text(self):
        q = self.archive["questions"][0]
        q.update(
            official_key="PRIVATE KEY",
            solution="PRIVATE SOLUTION",
            classification="PRIVATE TOPIC",
        )
        packet = json.loads(
            Path(tasks.plan(self.archive, self.sources, self.root)[0]).read_text()
        )
        for text in (
            "PRIVATE QUESTION",
            "Private option",
            "Private source passage",
            "PRIVATE KEY",
            "PRIVATE SOLUTION",
            "PRIVATE TOPIC",
            "Private essay",
        ):
            self.assertNotIn(text, json.dumps(packet))
        self.assertEqual(
            [x["question_id"] for x in packet["inputs"]["inventory"]],
            ["objective-1", "objective-2"],
        )
        self.assertEqual(packet["question_id"], "exam:official-key")

    def test_source_plan_cannot_smuggle_answers_or_extra_instructions(self):
        for target, key in (
            (self.sources[0], "answers"),
            (self.sources[0]["pages"][0], "instructions"),
        ):
            target[key] = "leak"
            with self.assertRaises(ValueError):
                tasks.plan(self.archive, self.sources, self.root)
            del target[key]

    def test_resealed_packet_cannot_add_question_content_or_change_host_contract(self):
        for field in ("stem_markdown", "official_key"):
            bad = copy.deepcopy(self.packet)
            bad["inputs"][field] = "injected"
            with self.assertRaises(ValueError):
                tasks.validate_packet(self.reseal(bad), self.archive)
        bad = copy.deepcopy(self.packet)
        bad["prompt"] += " injected"
        with self.assertRaisesRegex(ValueError, "CONTRACT"):
            tasks.validate_packet(self.reseal(bad), self.archive)

    def test_stale_question_and_shared_context_rejected(self):
        mutations = [
            lambda: self.archive["questions"][0].update(stem_markdown="changed"),
            lambda: self.archive["passages"]["p"].update(body_markdown="changed"),
            lambda: self.archive["exams"]["exam"]["identity"].update(booklet="B"),
            lambda: self.archive["questions"].pop(1),
        ]
        for change in mutations:
            before = copy.deepcopy(self.archive)
            change()
            with self.assertRaisesRegex(ValueError, "STALE"):
                tasks.validate_packet(self.packet, self.archive)
            self.archive = before

    def test_asset_bytes_and_declarations_invalidated(self):
        asset = self.file("figure.png", b"synthetic asset")
        self.archive["questions"][0]["assets"] = [asset]
        packet = json.loads(
            Path(tasks.plan(self.archive, self.sources, self.root)[0]).read_text()
        )
        Path(asset["path"]).write_bytes(b"changed")
        with self.assertRaisesRegex(ValueError, "ASSET_CHANGED"):
            tasks.validate_packet(packet, self.archive)
        Path(asset["path"]).write_bytes(b"synthetic asset")
        asset["bbox"] = [0, 0, 0.5, 0.5]
        with self.assertRaisesRegex(ValueError, "STALE"):
            tasks.validate_packet(packet, self.archive)

    def test_key_pdf_exam_pdf_and_page_image_bytes_reverified(self):
        paths = [
            self.sources[0]["key_source"]["path"],
            self.archive["exams"]["exam"]["source"]["path"],
            self.sources[0]["pages"][0]["image_path"],
        ]
        for name in paths:
            path = Path(name)
            original = path.read_bytes()
            path.write_bytes(original + b"changed")
            with self.assertRaises(ValueError):
                tasks.validate_result(self.packet, self.archive, self.output())
            path.write_bytes(original)

    def test_page_paths_format_hash_and_bounds(self):
        mutations = [
            lambda p: p.update(image_path="relative.png"),
            lambda p: p.update(image_sha256="0" * 64),
            lambda p: p.update(page=True),
            lambda p: p.update(page=0),
        ]
        for change in mutations:
            bad = copy.deepcopy(self.packet)
            change(bad["inputs"]["pages"][0])
            with self.assertRaises(ValueError):
                tasks.validate_packet(self.reseal(bad), self.archive)
        link = self.root / "linked.png"
        link.symlink_to(self.sources[0]["pages"][0]["image_path"])
        self.sources[0]["pages"][0]["image_path"] = str(link)
        with self.assertRaises(ValueError):
            tasks.plan(self.archive, self.sources, self.root)

    def test_png_signature_dimensions_and_byte_limits(self):
        path = Path(self.sources[0]["pages"][0]["image_path"])
        original = path.read_bytes()
        variants = [
            b"%PDF-not-an-image",
            original[:16] + struct.pack(">II", 10001, 1) + original[24:],
        ]
        for data in variants:
            path.write_bytes(data)
            self.sources[0]["pages"][0]["image_sha256"] = tasks.p.file_hash(path)
            with self.assertRaises(ValueError):
                tasks.plan(self.archive, self.sources, self.root)
        path.write_bytes(original)
        with path.open("r+b") as stream:
            stream.truncate(32 * 1024 * 1024 + 1)
        with self.assertRaisesRegex(ValueError, "budget"):
            tasks.plan(self.archive, self.sources, self.root)

    def test_same_local_id_in_another_exam_keeps_composite_identity(self):
        self.archive["exams"]["exam-b"] = copy.deepcopy(self.archive["exams"]["exam"])
        self.archive["exams"]["exam-b"]["identity"]["booklet"] = "B"
        other = copy.deepcopy(self.archive["questions"][0])
        other.update(exam="exam-b", stem_markdown="Another source occurrence")
        self.archive["questions"].append(other)
        second = copy.deepcopy(self.sources[0])
        second["exam_id"] = "exam-b"
        packets = [
            json.loads(Path(path).read_text())
            for path in tasks.plan(self.archive, self.sources + [second], self.root)
        ]
        self.assertEqual(
            [p["question_id"] for p in packets],
            ["exam:official-key", "exam-b:official-key"],
        )
        for packet in packets:
            tasks.validate_result(packet, self.archive, self.output(packet))
        bad = self.output(packets[0])
        bad["result"]["entries"][0]["question_sha256"] = packets[1]["inputs"][
            "inventory"
        ][0]["question_sha256"]
        with self.assertRaisesRegex(ValueError, "fingerprint"):
            tasks.validate_result(packets[0], self.archive, bad)

    def test_unknown_and_foreign_labels_duplicate_missing_and_essay_entries(self):
        mutations = [
            lambda b: b["entries"][0].update(answer="E"),
            lambda b: b["entries"][1].update(answer="X"),
            lambda b: b["entries"][0].update(question_id="foreign"),
            lambda b: b["entries"].pop(),
            lambda b: b["entries"].append(copy.deepcopy(b["entries"][0])),
            lambda b: b["entries"][0].update(question_id="essay-1", kind="essay"),
            lambda b: b["entries"][0].update(question_sha256="f" * 64),
        ]
        for change in mutations:
            bad = self.output()
            change(bad["result"])
            with self.assertRaises(ValueError):
                tasks.validate_result(self.packet, self.archive, bad)

    def test_wrong_source_version_identity_evidence_or_envelope_rejected(self):
        mutations = [
            lambda b: b["key_source"].update(label="foreign"),
            lambda b: b["exam_source"].update(sha256="f" * 64),
            lambda b: b["exam_identity"].update(booklet="B"),
            lambda b: b["version"].update(kind="final"),
            lambda b: b["entries"][0]["evidence"].update(page=1),
            lambda b: b["entries"][0]["evidence"].update(source_label="foreign"),
            lambda b: b.update(extra="injected"),
        ]
        for change in mutations:
            bad = self.output()
            change(bad["result"])
            with self.assertRaises(ValueError):
                tasks.validate_result(self.packet, self.archive, bad)
        for field in ("stage", "question_id", "packet_sha256", "schema_version"):
            bad = self.output()
            bad[field] = "foreign"
            with self.assertRaises(ValueError):
                tasks.validate_result(self.packet, self.archive, bad)

    def test_provisional_annulled_and_identity_review_holds_not_malformed(self):
        output = self.output()
        tasks.validate_result(self.packet, self.archive, output)
        report = keys.reconcile(self.archive, [output["result"]])
        self.assertEqual(report["bundle_receipts"][0]["status"], "verified_bytes")
        self.assertEqual(report["questions"][0]["status"], "conflict_review")
        self.archive["exams"]["exam"]["identity_requires_source_review"] = False
        tasks.validate_result(self.packet, self.archive, output)
        report = keys.reconcile(self.archive, [output["result"]])
        self.assertEqual(report["questions"][0]["status"], "provisional")
        self.sources[0]["version"].update(id="final", kind="final")
        packet = json.loads(
            Path(tasks.plan(self.archive, self.sources, self.root)[0]).read_text()
        )
        final = self.output(packet)
        tasks.validate_result(packet, self.archive, final)
        rows = keys.reconcile(self.archive, [final["result"]])["questions"]
        self.assertEqual(rows[1]["status"], "annulled")
        self.assertEqual(rows[2]["status"], "not_applicable")

    def test_no_objectives_and_duplicate_tasks_rejected(self):
        with self.assertRaises(ValueError):
            tasks.plan(
                self.archive, self.sources + copy.deepcopy(self.sources), self.root
            )
        self.archive["questions"] = [self.archive["questions"][-1]]
        with self.assertRaisesRegex(ValueError, "NO_OBJECTIVE"):
            tasks.plan(self.archive, self.sources, self.root)


if __name__ == "__main__":
    unittest.main()
