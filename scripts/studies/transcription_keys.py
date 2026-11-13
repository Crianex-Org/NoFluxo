"""Offline, fail-closed official-key reconciliation; no network or publication.

Acceptance contract (all listed object fields are required; extras rejected):
 bundle = {schema_version: "official-key-bundle-v1", bundle_id, exam_id,
   exam_identity: {institution, board, edition, role, area, booklet, section},
   exam_source: {path, sha256}, key_source: {path, sha256, label, url},
   version: {id, kind: "provisional"|"final"|"rectification", supersedes: [id]},
   entries: [{question_id, printed_number, kind, question_sha256, answer,
              evidence: {source_label, page, snippet}}]}
 archive = {questions: [{exam, id, printed_number, kind, ...}],
            exams: {exam_id: {identity: {...}, source: {path, sha256}, ...}},
            passages: {passage_id: {...}}, assets: {asset_id: {...}}, ...}

Canonical question kinds: multiple_choice, true_false, essay. Essay entries are
forbidden: essays receive not_applicable, independent of printed-number overlap.
Occurrence lookup is (exam, id); local question IDs may repeat across exams.
exam.identity_requires_source_review=True holds objective key reconciliation;
False or absent means the caller has completed identity review. This review flag
is intentionally excluded from the semantic fingerprint.
Answers are original A-E labels, C/E for true_false, or literal "annulled".
Each bundle covers only selected archive occurrences, even for a larger key PDF.
The evidence page is a positive physical PDF page; source_label must match label.

Paths must be absolute regular non-symlink PDF files <=100 MiB. Both exam and key
bytes are SHA-256 verified on every call. HTTPS provenance URL is required but
never fetched. These checks establish byte identity, not publisher authenticity,
text/page correctness, or independent verification of a declared final version.
Explicit supersedes edges resolve versions; no inferred final/date precedence.
Invalid bundles hold their named exam, rather than silently falling back.

question_fingerprint hashes a stable semantic projection, excluding candidate,
execution, review, topic, key and solution enrichment. passage_ids and asset_ids
resolve through archive.passages/archive.assets; missing references fail closed.
Inline passage/assets and source regions are included. Callers must keep semantic
fields in this projection (or revise the schema) when extending transcription.
"""

from __future__ import annotations

import hashlib
import json
from pathlib import Path
import re
from urllib.parse import urlsplit


IDENTITY_FIELDS = {
    "institution",
    "board",
    "edition",
    "role",
    "area",
    "booklet",
    "section",
}
KINDS = {"multiple_choice", "true_false", "essay"}
SEMANTIC_FIELDS = (
    "exam",
    "id",
    "printed_number",
    "kind",
    "stem_markdown",
    "options",
    "passage_ids",
    "asset_ids",
    "passages",
    "shared_passages",
    "assets",
    "visual_regions",
    "source_regions",
    "source_sha256",
    "source_pdf_sha256",
    "occurrence_index",
)
PASSAGE_FIELDS = (
    "id",
    "body_markdown",
    "stem_markdown",
    "text",
    "asset_ids",
    "assets",
    "source_sha256",
    "source_pdf_sha256",
    "source_regions",
    "visual_regions",
)
ASSET_FIELDS = (
    "id",
    "file",
    "path",
    "sha256",
    "content_sha256",
    "source_sha256",
    "source_pdf_sha256",
    "page",
    "bbox",
    "transform",
    "rotation",
    "width",
    "height",
    "caption_markdown",
    "mime_type",
)
SHA256 = re.compile(r"[0-9a-f]{64}\Z")


def _canonical(value):
    return json.dumps(
        value,
        ensure_ascii=False,
        sort_keys=True,
        separators=(",", ":"),
        allow_nan=False,
    ).encode("utf-8")


def _fields(value, fields, label):
    if not isinstance(value, dict) or set(value) != set(fields):
        raise ValueError(f"{label}: expected exactly {sorted(fields)}")


def _text(value, label):
    if not isinstance(value, str) or not value.strip():
        raise ValueError(f"{label}: nonempty string required")


def _hash(value, label):
    if not isinstance(value, str) or not SHA256.fullmatch(value):
        raise ValueError(f"{label}: lowercase SHA-256 required")


def _positive(value, label):
    if type(value) is not int or value < 1:
        raise ValueError(f"{label}: positive integer required")


def _identity(value):
    _fields(value, IDENTITY_FIELDS, "exam_identity")
    for key, item in value.items():
        _text(item, f"exam_identity.{key}")


def _pdf(source, key=False):
    fields = {"path", "sha256", "label", "url"} if key else {"path", "sha256"}
    _fields(source, fields, "key_source" if key else "exam_source")
    _text(source["path"], "source.path")
    _hash(source["sha256"], "source.sha256")
    if key:
        _text(source["label"], "key_source.label")
        _text(source["url"], "key_source.url")
        url = urlsplit(source["url"])
        if url.scheme != "https" or not url.hostname or url.username or url.password:
            raise ValueError("key_source.url: absolute credential-free HTTPS required")
    path = Path(source["path"])
    if not path.is_absolute() or path.is_symlink() or not path.is_file():
        raise ValueError("source.path: absolute regular non-symlink file required")
    if path.stat().st_size > 100 * 1024 * 1024:
        raise ValueError("source.path: PDF exceeds 100 MiB")
    data = path.read_bytes()
    if not data[:1024].lstrip(b" \t\r\n\f\v").startswith(b"%PDF-"):
        raise ValueError("source.path: PDF header missing in first 1024 bytes")
    if hashlib.sha256(data).hexdigest() != source["sha256"]:
        raise ValueError("source.sha256: actual file hash mismatch")


def question_fingerprint(question: dict, archive: dict) -> str:
    """Return SHA-256 of content only, including referenced passages and assets."""
    projection = {k: question[k] for k in SEMANTIC_FIELDS if k in question}

    def asset_projection(asset):
        if not isinstance(asset, dict):
            raise ValueError("asset: object required")
        return {k: asset[k] for k in ASSET_FIELDS if k in asset}

    def resolve_assets(record):
        refs = record.get("asset_ids", [])
        table = archive.get("assets", {})
        if not isinstance(refs, list) or any(not isinstance(v, str) for v in refs):
            raise ValueError("asset_ids: list of string IDs required")
        if not isinstance(table, dict) or any(ref not in table for ref in refs):
            raise ValueError("unresolved assets")
        return {ref: asset_projection(table[ref]) for ref in refs}

    def passage_projection(passage):
        if not isinstance(passage, dict):
            raise ValueError("passage: object required")
        item = {k: passage[k] for k in PASSAGE_FIELDS if k in passage}
        if "assets" in item:
            item["assets"] = [asset_projection(asset) for asset in item["assets"]]
        item["resolved_assets"] = resolve_assets(passage)
        return item

    if "options" in projection:
        projection["options"] = [
            {k: option[k] for k in ("label", "body_markdown") if k in option}
            for option in projection["options"]
        ]
    if "assets" in projection:
        projection["assets"] = [asset_projection(a) for a in projection["assets"]]
    for field in ("passages", "shared_passages"):
        if field in projection:
            projection[field] = [passage_projection(p) for p in projection[field]]
    for field, collection in (("passage_ids", "passages"), ("asset_ids", "assets")):
        refs = question.get(field, [])
        if not isinstance(refs, list) or any(not isinstance(v, str) for v in refs):
            raise ValueError(f"{field}: list of string IDs required")
        table = archive.get(collection, {})
        if not isinstance(table, dict):
            raise ValueError(f"archive.{collection}: object required")
        missing = [ref for ref in refs if ref not in table]
        if missing:
            raise ValueError(f"unresolved {collection}: {missing}")
        project = passage_projection if collection == "passages" else asset_projection
        projection[f"resolved_{collection}"] = {
            ref: project(table[ref]) for ref in refs
        }
    exam = archive.get("exams", {}).get(question.get("exam"), {})
    projection["exam_identity"] = exam.get("identity")
    projection["exam_source_sha256"] = exam.get("source", {}).get("sha256")
    return hashlib.sha256(_canonical(projection)).hexdigest()


def _validate_bundle(bundle, archive, questions):
    _fields(
        bundle,
        {
            "schema_version",
            "bundle_id",
            "exam_id",
            "exam_identity",
            "exam_source",
            "key_source",
            "version",
            "entries",
        },
        "bundle",
    )
    if bundle["schema_version"] != "official-key-bundle-v1":
        raise ValueError("bundle: unknown schema_version")
    for key in ("bundle_id", "exam_id"):
        _text(bundle[key], key)
    _identity(bundle["exam_identity"])
    exam = archive["exams"].get(bundle["exam_id"])
    if not isinstance(exam, dict):
        raise ValueError("bundle: unknown exam_id")
    _identity(exam.get("identity"))
    if exam["identity"] != bundle["exam_identity"]:
        raise ValueError("bundle: exact exam/booklet/section identity mismatch")
    if exam.get("source") != bundle["exam_source"]:
        raise ValueError("bundle: canonical exam source mismatch")
    _pdf(bundle["exam_source"])
    _pdf(bundle["key_source"], key=True)
    version = bundle["version"]
    _fields(version, {"id", "kind", "supersedes"}, "version")
    _text(version["id"], "version.id")
    if version["kind"] not in {"provisional", "final", "rectification"}:
        raise ValueError("version.kind: unknown value")
    edges = version["supersedes"]
    if not isinstance(edges, list) or any(
        not isinstance(v, str) or not v for v in edges
    ):
        raise ValueError("version.supersedes: list of version IDs required")
    if len(set(edges)) != len(edges) or version["id"] in edges:
        raise ValueError("version.supersedes: duplicate or self reference")
    if version["kind"] == "rectification" and not edges:
        raise ValueError("rectification: explicit supersedes required")
    if not isinstance(bundle["entries"], list):
        raise ValueError("entries: list required")
    seen = set()
    for entry in bundle["entries"]:
        _fields(
            entry,
            {
                "question_id",
                "printed_number",
                "kind",
                "question_sha256",
                "answer",
                "evidence",
            },
            "entry",
        )
        _text(entry["question_id"], "entry.question_id")
        _positive(entry["printed_number"], "entry.printed_number")
        if entry["question_id"] in seen:
            raise ValueError("entry: duplicate question_id")
        seen.add(entry["question_id"])
        question = questions.get((bundle["exam_id"], entry["question_id"]))
        if question is None:
            raise ValueError("entry: unknown question_id outside archive coverage")
        if question["exam"] != bundle["exam_id"]:
            raise ValueError("entry: cross-exam/booklet join forbidden")
        if (entry["printed_number"], entry["kind"]) != (
            question["printed_number"],
            question["kind"],
        ):
            raise ValueError("entry: occurrence printed_number/kind mismatch")
        if entry["kind"] == "essay":
            raise ValueError("entry: essay key not applicable")
        _hash(entry["question_sha256"], "entry.question_sha256")
        if entry["question_sha256"] != question_fingerprint(question, archive):
            raise ValueError("entry: stale semantic question fingerprint")
        allowed = {"C", "E", "annulled"}
        if entry["kind"] == "multiple_choice":
            labels = [o.get("label") for o in question.get("options", [])]
            if labels not in [list("ABCD"), list("ABCDE")]:
                raise ValueError("question.options: expected ordered ABCD or ABCDE")
            allowed = set(labels) | {"annulled"}
        if not isinstance(entry["answer"], str) or entry["answer"] not in allowed:
            raise ValueError("entry.answer: unknown original label")
        evidence = entry["evidence"]
        _fields(evidence, {"source_label", "page", "snippet"}, "evidence")
        _text(evidence["source_label"], "evidence.source_label")
        if evidence["source_label"] != bundle["key_source"]["label"]:
            raise ValueError("evidence.source_label: key source label mismatch")
        _positive(evidence["page"], "evidence.page")
        _text(evidence["snippet"], "evidence.snippet")


def reconcile(archive: dict, key_bundles: list[dict]) -> dict:
    """Produce evidence-bound statuses without mutating either input.

    Malformed archive raises ValueError. Invalid bundles remain explicit receipts
    and hold all objective questions of their named exam as conflict_review.
    Missing keys and provisional keys never become normal scorable answers.
    """
    if not isinstance(archive, dict) or not isinstance(archive.get("questions"), list):
        raise ValueError("archive.questions: list required")
    if not isinstance(archive.get("exams"), dict) or not isinstance(key_bundles, list):
        raise ValueError("archive.exams object and key_bundles list required")
    questions = {}
    for question in archive["questions"]:
        if not isinstance(question, dict):
            raise ValueError("question: object required")
        for key in ("id", "exam"):
            _text(question.get(key), f"question.{key}")
        _positive(question.get("printed_number"), "question.printed_number")
        if question.get("kind") not in KINDS:
            raise ValueError("question.kind: unknown canonical kind")
        occurrence = (question["exam"], question["id"])
        if occurrence in questions:
            raise ValueError("archive: duplicate question ID within exam")
        if question["exam"] not in archive["exams"]:
            raise ValueError("archive: unknown question exam")
        questions[occurrence] = question

    receipts, issues, valid, held = [], [], [], {}

    def hold(exam_id, reason):
        if isinstance(exam_id, str):
            held.setdefault(exam_id, []).append(reason)

    bundle_ids = set()
    for index, bundle in enumerate(key_bundles):
        receipt = {"index": index, "bundle_id": None, "status": "invalid", "issues": []}
        if isinstance(bundle, dict):
            receipt["bundle_id"] = bundle.get("bundle_id")
        try:
            _validate_bundle(bundle, archive, questions)
            if bundle["bundle_id"] in bundle_ids:
                raise ValueError("duplicate bundle_id")
            bundle_ids.add(bundle["bundle_id"])
            receipt.update(
                {
                    "status": "verified_bytes",
                    "exam_id": bundle["exam_id"],
                    "key_source_sha256": bundle["key_source"]["sha256"],
                    "exam_source_sha256": bundle["exam_source"]["sha256"],
                }
            )
            valid.append(bundle)
        except (ValueError, OSError, TypeError, KeyError, AttributeError) as error:
            reason = f"bundle[{index}]: {error}"
            receipt["issues"].append(reason)
            issues.append(reason)
            if isinstance(bundle, dict):
                hold(bundle.get("exam_id"), reason)
        receipts.append(receipt)

    versions = {}
    for bundle in valid:
        exam_id = bundle["exam_id"]
        version_id = bundle["version"]["id"]
        scope = versions.setdefault(exam_id, {})
        if version_id in scope:
            hold(exam_id, f"duplicate version.id: {version_id}")
        scope[version_id] = bundle
    for exam_id, scope in versions.items():

        def ancestors(version_id, visiting):
            if version_id in visiting:
                raise ValueError("cyclic supersedes graph")
            if version_id not in scope:
                raise ValueError(f"unknown superseded version: {version_id}")
            edges = scope[version_id]["version"]["supersedes"]
            found = set(edges)
            for edge in edges:
                found.update(ancestors(edge, visiting | {version_id}))
            return found

        for version_id, bundle in scope.items():
            try:
                bundle_ancestors = ancestors(version_id, set())
                if bundle["version"]["kind"] == "provisional" and any(
                    scope[v]["version"]["kind"] != "provisional"
                    for v in bundle_ancestors
                ):
                    raise ValueError("provisional cannot supersede final/rectification")
            except ValueError as error:
                reason = f"exam {exam_id}: {error}"
                hold(exam_id, reason)
                issues.append(reason)

    # Verify each canonical exam once per call, including exams with no key yet.
    exam_errors = {}
    for exam_id in {question["exam"] for question in archive["questions"]}:
        try:
            _identity(archive["exams"][exam_id].get("identity"))
            if (
                archive["exams"][exam_id].get("identity_requires_source_review", False)
                is not False
            ):
                raise ValueError("exam identity requires explicit source review")
            _pdf(archive["exams"][exam_id].get("source"))
        except (ValueError, OSError, TypeError, AttributeError) as error:
            exam_errors[exam_id] = str(error)

    output = []
    for question in archive["questions"]:
        exam_id = question["exam"]
        row = {
            "question_id": question["id"],
            "exam_id": exam_id,
            "printed_number": question["printed_number"],
            "kind": question["kind"],
            "question_sha256": None,
            "status": "missing",
            "answer": None,
            "candidates": [],
            "issues": [],
        }
        try:
            row["question_sha256"] = question_fingerprint(question, archive)
        except (ValueError, OSError, TypeError, AttributeError) as error:
            row["issues"].append(str(error))
        if exam_id in exam_errors:
            row["issues"].append(exam_errors[exam_id])
        for bundle in valid:
            if bundle["exam_id"] != exam_id:
                continue
            for entry in bundle["entries"]:
                if entry["question_id"] == question["id"]:
                    row["candidates"].append(
                        {
                            "bundle_id": bundle["bundle_id"],
                            "version": bundle["version"],
                            "answer": entry["answer"],
                            "evidence": entry["evidence"],
                            "key_source": bundle["key_source"],
                            "exam_source_sha256": bundle["exam_source"]["sha256"],
                            "question_sha256": entry["question_sha256"],
                        }
                    )
        if question["kind"] == "essay":
            row["status"] = "not_applicable"
        else:
            row["issues"].extend(held.get(exam_id, []))
            candidates = row["candidates"]
            if row["issues"]:
                row["status"] = "conflict_review"
            elif candidates:
                scope = versions[exam_id]

                def superseded_by(version_id):
                    edges = scope[version_id]["version"]["supersedes"]
                    result = set(edges)
                    for edge in edges:
                        result.update(superseded_by(edge))
                    return result

                superseded = set()
                for candidate in candidates:
                    superseded.update(superseded_by(candidate["version"]["id"]))
                active = [c for c in candidates if c["version"]["id"] not in superseded]
                if len(active) != 1:
                    row["status"] = "conflict_review"
                    row["issues"].append(
                        "multiple unsuperseded key versions; explicit review required"
                    )
                else:
                    chosen = active[0]
                    row["answer"] = chosen["answer"]
                    if chosen["version"]["kind"] == "provisional":
                        row["status"] = "provisional"
                    elif chosen["answer"] == "annulled":
                        row["status"] = "annulled"
                    else:
                        row["status"] = "reconciled"
        output.append(row)
    # Round-trip detached records so callers cannot mutate input via receipts.
    return json.loads(
        _canonical(
            {
                "schema_version": "official-key-reconciliation-v1",
                "questions": output,
                "bundle_receipts": receipts,
                "issues": issues,
            }
        )
    )
