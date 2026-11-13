#!/usr/bin/env python3
"""Prepare insert-only exam provenance drafts for the existing study schema.

This command never connects to a database. The generated load.psql requires an
explicit database/project target and uses only existing draft/source relations;
it cannot publish content, adopt it into a course or advance the catalogue clock.
A question occurrence has a stable official source identity. Corrections append
new deterministic draft revisions and never replace earlier transcript evidence.
"""
from __future__ import annotations

import argparse
import base64
import copy
import json
from pathlib import Path
import re
import subprocess
from urllib.parse import parse_qsl, urlsplit
import uuid

import transcription_enrichment as flow
import transcription_keys as keys
import transcription_embeddings as embeddings

FORMAT = "nofluxo-transcription-provenance-drafts-v1"
NAMESPACE = uuid.UUID("ce4347ad-44af-5c61-8d2b-42be7560e9b8")
SHA = re.compile(r"[0-9a-f]{64}\Z")
EDITORIAL_ROW_FIELDS = {
    "editorial_revision",
    "editorial_review",
    "editorial_accepted",
    "effective_solution",
    "effective_answer",
    "effective_explanation",
    "effective_generation_mode",
    "editorial_notes",
    "base_row_sha256",
}
EDITORIAL_REMEDIABLE_HOLDS = {
    "blind_solver:uncertainty",
    "blind_solver:key_disagreement",
    "solution_review:missing_required_artifact",
    "solution_review:not_passed",
    "solution_review:dependency_mismatch",
    "solution_review:same_author",
}


def identifier(kind, value):
    return str(uuid.uuid5(NAMESPACE, kind + ":" + flow.digest(value)))


def text(value, name):
    if not isinstance(value, str) or not value.strip():
        raise ValueError("PROVENANCE_TEXT_REQUIRED: " + name)
    return value


def public_url(value):
    if value is None:
        return None
    text(value, "url")
    if any(ord(char) < 33 or ord(char) == 127 for char in value):
        raise ValueError("PROVENANCE_PUBLIC_HTTPS_URL_REQUIRED")
    parts = urlsplit(value)
    if (
        parts.scheme != "https"
        or not parts.hostname
        or parts.username
        or parts.password
        or any(
            re.search(
                r"token|password|secret|credential|signature|key|auth|session|^sig$",
                re.sub(r"[^a-z0-9]", "", name.lower()),
                re.I,
            )
            for name, _ in parse_qsl(parts.query)
        )
        or parts.fragment
    ):
        raise ValueError("PROVENANCE_PUBLIC_HTTPS_URL_REQUIRED")
    return value


def normalized_catalog(catalog):
    if not isinstance(catalog, dict):
        raise ValueError("PROVENANCE_CATALOG_OBJECT_REQUIRED")
    for meta in catalog.values():
        if not isinstance(meta, dict) or set(meta) - {
            "url",
            "question_pages",
            "source_pdf_sha256",
            "source_class",
            "archive_member",
            "question_page_evidence",
        }:
            raise ValueError("PROVENANCE_CATALOG_FIELDS")
        public_url(meta.get("url"))
        if not SHA.fullmatch(meta.get("source_pdf_sha256", "")):
            raise ValueError("PROVENANCE_CATALOG_SOURCE_HASH_REQUIRED")
        for pages in meta.get("question_pages", {}).values():
            if (
                not isinstance(pages, list)
                or pages != sorted(set(pages))
                or any(type(p) is not int or p < 1 for p in pages)
            ):
                raise ValueError("PROVENANCE_PHYSICAL_PAGES_REQUIRED")
    return catalog


def validate_metadata_urls(value):
    """Validate URL fields recursively, including official-key candidate records."""
    if isinstance(value, dict):
        for name, child in value.items():
            if name in {"url", "source_url"} and child is not None:
                public_url(child)
            else:
                validate_metadata_urls(child)
    elif isinstance(value, list):
        for child in value:
            validate_metadata_urls(child)


def pdf_page_count(path):
    result = subprocess.run(
        ["pdfinfo", str(path)], capture_output=True, text=True, timeout=30, check=False
    )
    counts = re.findall(r"^Pages:\s+([0-9]+)\s*$", result.stdout, re.M)
    if result.returncode or len(counts) != 1 or int(counts[0]) < 1:
        raise ValueError("PROVENANCE_PDF_PAGE_COUNT_UNVERIFIED")
    return int(counts[0])


def page_evidence(question, exam, catalog_meta, count):
    pages = catalog_meta.get("question_pages", {}).get(
        question["id"],
        question.get("physical_source_pages", question.get("source_pages", [])),
    )
    if not pages:
        regions = question.get("source_regions", []) + question.get(
            "visual_regions", []
        )
        pages = sorted(
            {
                r["page"]
                for r in regions
                if isinstance(r, dict) and type(r.get("page")) is int
            }
        )
    if not isinstance(pages, list) or any(
        type(p) is not int or p < 1 or p > count for p in pages
    ):
        raise ValueError("PROVENANCE_PAGE_OUTSIDE_VERIFIED_PDF")
    if pages != sorted(set(pages)):
        raise ValueError("PROVENANCE_PHYSICAL_PAGES_REQUIRED")
    proof = catalog_meta.get("question_page_evidence", {}).get(question["id"])
    if not proof:
        return pages, "provided_unverified" if pages else "not_recorded", None
    if not isinstance(proof, dict) or set(proof) != {"path", "sha256", "kind"}:
        raise ValueError("PROVENANCE_PAGE_EVIDENCE_FIELDS")
    path = Path(proof["path"])
    if (
        not path.is_absolute()
        or path.is_symlink()
        or not path.is_file()
        or flow.p.file_hash(path) != proof["sha256"]
    ):
        raise ValueError("PROVENANCE_PAGE_EVIDENCE_CHANGED")
    document = flow.read(path)
    if proof["kind"] == "accepted-collection-transcript":
        if (
            document["exam"]["source_sha256"] != exam["source"]["sha256"]
            or not document["acceptance"]["complete"]
        ):
            raise ValueError("PROVENANCE_PAGE_SOURCE_REVIEW_UNVERIFIED")
        matches = [
            q
            for q in document["questions"]
            if q["id"] == question["id"]
            and flow.KIND.get(q["kind"], q["kind"]) == question["kind"]
            and q["printed_number"] == question["printed_number"]
        ]
        if (
            len(matches) != 1
            or matches[0]["fidelity_status"] != "accepted_fidelity"
            or matches[0]["physical_source_pages"] != pages
        ):
            raise ValueError("PROVENANCE_PAGE_QUESTION_BINDING_MISMATCH")
        return pages, "source_review_bound", copy.deepcopy(proof)
    if proof["kind"] == "source-packet":
        flow.p.validate_packet(document)
        if (
            document["source_sha256"] != exam["source"]["sha256"]
            or not document["id"].startswith(question["exam"] + ":")
            or question["printed_number"] not in document["owned_numbers"]
            or flow.KIND[document["question_kind"]] != question["kind"]
            or sorted({p["page"] for p in document["pages"]}) != pages
        ):
            raise ValueError("PROVENANCE_PAGE_PACKET_BINDING_MISMATCH")
        return pages, "source_packet_bound", copy.deepcopy(proof)
    raise ValueError("PROVENANCE_UNKNOWN_PAGE_EVIDENCE_KIND")


def verify_all_assets(archive, question):
    flow.verify_assets(archive, question)
    owners = [question] + [
        archive["passages"][pid] for pid in question.get("passage_ids", [])
    ]
    for owner in owners:
        for aid in owner.get("asset_ids", []):
            asset = archive.get("assets", {})[aid]
            path = Path(asset["path"])
            if (
                path.is_symlink()
                or not path.is_file()
                or flow.p.file_hash(path) != asset["sha256"]
            ):
                raise ValueError("SOURCE_ASSET_CHANGED")


def _editorial_row(row):
    return (
        bool(EDITORIAL_ROW_FIELDS & set(row))
        or row.get("solution_status") == "editorially_reviewed"
    )


def editorial_enrichment_snapshot(
    archive, question, row, key_record, base_row, key_snapshot
):
    """Verify an explicit editorial overlay; keep original native evidence intact."""
    if base_row is None or key_snapshot is None or key_record is None:
        raise ValueError("PROVENANCE_EDITORIAL_AUTHORITATIVE_BASE_AND_KEYS_REQUIRED")
    if _editorial_row(base_row):
        raise ValueError("PROVENANCE_EDITORIAL_BASE_MUST_BE_ORIGINAL_ASSEMBLY")
    import transcription_editorial as editorial

    canonical = editorial.validate_row_overlay(archive, key_snapshot, base_row, row)
    if canonical != row:
        raise ValueError("PROVENANCE_EDITORIAL_OVERLAY_CHANGED")
    original = enrichment_snapshot(archive, question, base_row, key_record)
    result = copy.deepcopy(original)
    result["original_explanation"] = original["explanation"]
    result["original_distractor_explanations"] = original["distractor_explanations"]
    result["original_validation_holds"] = list(original["validation_holds"])
    result.update(
        explanation=canonical["effective_explanation"],
        distractor_explanations=copy.deepcopy(
            canonical["effective_solution"]["distractor_explanations"]
        ),
        effective_solution=copy.deepcopy(canonical["effective_solution"]),
        effective_answer=canonical["effective_answer"],
        effective_explanation=canonical["effective_explanation"],
        effective_generation_mode=canonical["effective_generation_mode"],
        editorial_accepted=canonical["editorial_accepted"],
        editorial_notes=copy.deepcopy(canonical["editorial_notes"]),
        original_answer_blind=canonical["original_answer_blind"],
        answer_blind=canonical["answer_blind"],
        editorial_base_row_sha256=flow.digest(base_row),
        editorial_overlay_row_sha256=flow.digest(canonical),
        editorial_revision=None,
        editorial_review=None,
    )
    for field in ("editorial_revision", "editorial_review"):
        artifact = canonical[field]
        if artifact is None:
            continue
        # The public validator reconstructs the packet, result, execution claim,
        # independent reviewer and every uncertainty adjudication from the base.
        result[field] = copy.deepcopy(artifact["result"])
        result["artifact_bindings"][field] = {
            "packet_sha256": artifact["packet"]["packet_sha256"],
            "output_sha256": artifact["output_sha256"],
            "artifact_sha256": flow.digest(artifact),
            "dependencies": copy.deepcopy(artifact["packet"]["dependencies"]),
            "contract_validation": "editorial_overlay_reconstructed",
            "execution_validation": "direct_coordinator_claim_only",
            "generation_mode": "key_aware_editorial",
            **copy.deepcopy(artifact["execution"]),
        }
    if canonical["editorial_accepted"]:
        result["validation_holds"] = [
            h for h in result["validation_holds"] if h not in EDITORIAL_REMEDIABLE_HOLDS
        ]
    result["validation_holds"] += [
        h
        for h in canonical["holds"]
        if h.startswith("editorial_") and h not in result["validation_holds"]
    ]
    return result


def enrichment_snapshot(
    archive,
    question,
    row,
    key_record=None,
    editorial_base=None,
    key_snapshot=None,
    *,
    topic_base=None,
    topic_taxonomy=None,
    topic_additions=None,
):
    if row is None:
        return None
    if "topic_curation_proposal" in row:
        if topic_base is None or topic_taxonomy is None or key_snapshot is None:
            raise ValueError("PROVENANCE_TOPIC_AUTHORITATIVE_BASE_AND_CATALOG_REQUIRED")
        import transcription_topic_curation as curation

        curation_original = editorial_base
        # Native-only bases do not need an additional scientific-original
        # argument. Honor that optional packet form without relaxing the
        # separate-original requirement for a scientific editorial base.
        if (
            not _editorial_row(topic_base)
            and row["topic_curation_proposal"]["packet"]["dependencies"][
                "original_scientific_base_sha256"
            ]
            is None
        ):
            curation_original = None
        canonical = curation.validate_row_overlay(
            archive,
            key_snapshot,
            topic_base,
            row,
            topic_taxonomy,
            topic_additions,
            original_base_row=curation_original,
        )
        # Replay the original native and any scientific editorial proof first.
        # Direct curation changes effective subject metadata, never native grades.
        result = copy.deepcopy(
            enrichment_snapshot(
                archive, question, topic_base, key_record, editorial_base, key_snapshot
            )
        )
        result.update(
            original_classification=copy.deepcopy(result["classification"]),
            effective_classification=copy.deepcopy(
                canonical["effective_classification"]
            ),
            topic_curation_accepted=canonical["topic_curation_accepted"],
            classification_origin=canonical["classification_origin"],
            topic_curation_base_row_sha256=flow.digest(topic_base),
            topic_curation_overlay_row_sha256=flow.digest(canonical),
        )
        for field in ("topic_curation_proposal", "topic_curation_review"):
            artifact = canonical[field]
            result[field] = copy.deepcopy(artifact["result"]) if artifact else None
            if artifact:
                result["artifact_bindings"][field] = {
                    "packet_sha256": artifact["packet"]["packet_sha256"],
                    "output_sha256": artifact["output_sha256"],
                    "artifact_sha256": flow.digest(artifact),
                    "contract_validation": "topic_curation_source_and_base_reconstructed",
                    "execution_validation": "direct_coordinator_claim_only",
                    **copy.deepcopy(artifact["execution"]),
                }
        if canonical["topic_curation_accepted"]:
            result["validation_holds"] = [
                h
                for h in result["validation_holds"]
                if h != "classification:abstained_or_provisional"
            ]
        result["validation_holds"] += [
            h
            for h in canonical["holds"]
            if h.startswith("topic_curation_") and h not in result["validation_holds"]
        ]
        return result
    if _editorial_row(row):
        return editorial_enrichment_snapshot(
            archive, question, row, key_record, editorial_base, key_snapshot
        )
    if (
        row.get("transcript") != question
        or keys.question_fingerprint(row["transcript"], archive)
        != row["question_sha256"]
    ):
        raise ValueError("PROVENANCE_ASSEMBLY_TRANSCRIPT_MISMATCH")
    if (
        row.get("official_key")
        and row["official_key"].get("question_sha256") != row["question_sha256"]
    ):
        raise ValueError("PROVENANCE_ASSEMBLY_KEY_MISMATCH")
    result = {
        "explanation": row.get("explanation"),
        "distractor_explanations": row.get("distractor_explanations", {}),
        "blind_solver": None,
        "classification": None,
        "solution_review": None,
        "diagnostic_review": None,
        "artifact_bindings": {},
        "validation_holds": [],
    }
    for field in (
        "blind_solver",
        "classification",
        "solution_review",
        "diagnostic_review",
    ):
        artifact = row.get(field)
        if artifact is None:
            continue
        validation = "current_contract_validated"
        try:
            flow.validate_result(artifact["packet"], archive, artifact["output"])
        except ValueError as error:
            if str(error) != "STAGE_CONTRACT_CHANGED":
                raise ValueError(
                    "PROVENANCE_INVALID_ENRICHMENT: "
                    + flow.qid(question)
                    + ":"
                    + field
                    + ":"
                    + str(error)
                ) from error
            # Preserve historical sealed evidence without rewriting an old
            # prompt to make it pass the current contract. It stays held.
            packet, output = artifact["packet"], artifact["output"]
            if (
                flow.digest({k: v for k, v in packet.items() if k != "packet_sha256"})
                != packet["packet_sha256"]
                or packet["question_sha256"] != row["question_sha256"]
            ):
                raise ValueError("PROVENANCE_HISTORICAL_PACKET_CHANGED") from error
            flow.require_fields(
                output,
                {"schema_version", "stage", "question_id", "packet_sha256", "result"},
            )
            if any(
                output[k] != packet[k]
                for k in ("schema_version", "stage", "question_id", "packet_sha256")
            ):
                raise ValueError(
                    "PROVENANCE_HISTORICAL_RESULT_BINDING_MISMATCH"
                ) from error
            validation = "historical_contract_not_revalidated"
            result["validation_holds"].append(field + ":" + validation)
        flow.validate_execution(artifact["execution"])
        execution_validation = "direct_coordinator_claim_only"
        if artifact["execution"]["executor"] == "api":
            execution_validation = (
                "native_api_receipt_verified"
                if flow.verified_api_execution(artifact)
                else "provider_evidence_unverified"
            )
            if execution_validation == "provider_evidence_unverified":
                result["validation_holds"].append(
                    field + ":provider_evidence_unverified"
                )
        if flow.digest(artifact["output"]) != artifact["output_sha256"] or artifact[
            "packet"
        ]["question_id"] != flow.qid(question):
            raise ValueError("PROVENANCE_ENRICHMENT_ARTIFACT_CHANGED")
        if field == "classification":
            result[field] = flow.topics.parse_jev(
                artifact["packet"]["inputs"]["jev_envelope"],
                artifact["output"]["result"]["provider_response"],
            )
            if (
                artifact.get("decision") is not None
                and artifact["decision"] != result[field]
            ):
                raise ValueError("PROVENANCE_CLASSIFICATION_DECISION_CHANGED")
            if not flow.verified_native_jev_execution(artifact):
                result["validation_holds"].append(
                    "classification:native_jev_evidence_unverified"
                )
            inputs = artifact["packet"]["inputs"]
            taxonomy = flow.read(inputs["taxonomy_path"])
            expected_text = flow.embedding_inputs(
                archive, taxonomy, [flow.qid(question)]
            )["queries"][0]["input"]
            if not embeddings.verify_evidence(
                inputs.get("embedding_evidence"),
                taxonomy,
                expected_text,
                keys.question_fingerprint(question, archive),
                inputs["query_embedding"],
                inputs["query_profile"],
            ):
                result["validation_holds"].append(
                    "classification:embedding_provider_evidence_unverified"
                )
        else:
            result[field] = copy.deepcopy(artifact["output"]["result"])
        result["artifact_bindings"][field] = {
            "packet_sha256": artifact["packet"]["packet_sha256"],
            "contract_validation": validation,
            "execution_validation": execution_validation,
            "output_sha256": artifact["output_sha256"],
            "executor": artifact["execution"]["executor"],
            "actor_claim": artifact["execution"]["actor_claim"],
            "identity_attestation": artifact["execution"]["identity_attestation"],
        }
    if result["blind_solver"] is not None and row.get(
        "explanation"
    ) != flow.render_steps(result["blind_solver"]["steps"]):
        raise ValueError("PROVENANCE_EXPLANATION_CHANGED")
    for field in ("blind_solver", "classification", "solution_review"):
        if result[field] is None:
            result["validation_holds"].append(field + ":missing_required_artifact")
    official = row.get("official_key")
    if not key_record or official != key_record:
        result["validation_holds"].append("official_key:reconciliation_unverified")
    elif key_record["status"] != "reconciled":
        result["validation_holds"].append("official_key:" + key_record["status"])
    solver, review = row.get("blind_solver"), row.get("solution_review")
    if solver:
        solved = solver["output"]["result"]
        if solved["uncertainties"]:
            result["validation_holds"].append("blind_solver:uncertainty")
        if not official or solved["answer"] != official.get("answer"):
            result["validation_holds"].append("blind_solver:key_disagreement")
    if review:
        if review["output"]["result"]["verdict"] != "pass":
            result["validation_holds"].append("solution_review:not_passed")
        if not solver or review["packet"]["dependencies"] != {
            "key_record_sha256": flow.digest(official),
            "solver_output_sha256": solver["output_sha256"],
        }:
            result["validation_holds"].append("solution_review:dependency_mismatch")
        elif review["execution"]["actor_claim"] == solver["execution"]["actor_claim"]:
            result["validation_holds"].append("solution_review:same_author")
    classification = result.get("classification")
    if classification and (
        classification["status"] != "mapped" or classification["provisional"]
    ):
        result["validation_holds"].append("classification:abstained_or_provisional")
    return result


def provenance_bundle(
    archives,
    catalog=None,
    assemblies=None,
    key_bundles=None,
    editorial_bases=None,
    topic_curation_bases=None,
    topic_taxonomy=None,
    topic_additions=None,
):
    """Verify PDF bytes and derive stable rows from selected accepted archives.

    Unknown physical pages/URLs are explicit, never inferred from a printed item
    number. The optional catalog supplies already verified physical PDF pages.
    Assemblies supply workflow holds/keys without making a draft publishable.
    """
    catalog = normalized_catalog(catalog or {})
    by_question = {}
    for assembly in assemblies or []:
        for row in assembly["questions"]:
            identity = (row["question_id"], row["question_sha256"])
            if identity in by_question and by_question[identity] != row:
                raise ValueError("PROVENANCE_AMBIGUOUS_ASSEMBLY")
            by_question[identity] = row
    by_editorial_base = {}
    for assembly in editorial_bases or []:
        for row in assembly["questions"]:
            identity = (row["question_id"], row["question_sha256"])
            if identity in by_editorial_base and by_editorial_base[identity] != row:
                raise ValueError("PROVENANCE_AMBIGUOUS_EDITORIAL_BASE")
            by_editorial_base[identity] = row
    by_topic_base = {}
    for assembly in topic_curation_bases or []:
        for row in assembly["questions"]:
            identity = (row["question_id"], row["question_sha256"])
            if identity in by_topic_base and by_topic_base[identity] != row:
                raise ValueError("PROVENANCE_AMBIGUOUS_TOPIC_CURATION_BASE")
            by_topic_base[identity] = row
    sources, source_revisions, items, revisions, links = {}, {}, {}, {}, {}
    archive_hashes = set()

    def add(table, row):
        pk = row["id"] if "id" in row else flow.digest(row)
        if pk in table and table[pk] != row:
            raise ValueError("PROVENANCE_IDENTITY_CONFLICT")
        table[pk] = row

    for archive in archives:
        archive_hash = flow.digest(archive)
        archive_hashes.add(archive_hash)
        relevant_bundles = [
            b for b in (key_bundles or []) if b.get("exam_id") in archive["exams"]
        ]
        reconciled = (
            keys.reconcile(archive, relevant_bundles) if relevant_bundles else None
        )
        key_rows = {
            (x["exam_id"], x["question_id"]): x
            for x in (reconciled["questions"] if reconciled else [])
        }
        valid_bundles = {
            r["bundle_id"]
            for r in (reconciled["bundle_receipts"] if reconciled else [])
            if r["status"] == "verified_bytes"
        }
        for exam_id, exam in archive["exams"].items():
            keys._identity(exam["identity"])
            keys._pdf(exam["source"])
            page_count = pdf_page_count(exam["source"]["path"])
            if exam.get("identity_requires_source_review", False):
                raise ValueError("PROVENANCE_EXAM_IDENTITY_REVIEW_REQUIRED")
            source_sha = exam["source"]["sha256"]
            catalog_meta = catalog.get(exam_id, {})
            if catalog_meta and catalog_meta["source_pdf_sha256"] != source_sha:
                raise ValueError("PROVENANCE_CATALOG_SOURCE_HASH_MISMATCH")
            identity = {
                "exam_id": text(exam_id, "exam_id"),
                "identity": exam["identity"],
                "source_pdf_sha256": source_sha,
            }
            exam_key = flow.digest(identity)
            sid = identifier("exam-source", identity)
            srid = identifier("exam-source-revision", identity)
            title = exam.get("title") or " · ".join(exam["identity"].values())
            url = public_url(
                catalog.get(exam_id, {}).get("url", exam.get("source_url"))
            )
            add(
                sources,
                {
                    "id": sid,
                    "source_key": "transcribed-exam:" + exam_key,
                    "title": title,
                    "url": url,
                    "kind": "official_exam",
                },
            )
            add(
                source_revisions,
                {
                    "id": srid,
                    "source_id": sid,
                    "revision_no": 1,
                    "checksum": source_sha,
                    # Existing enum has no file-PDF hash kind. The actual bytes
                    # are verified above; semantics are explicit in metadata.
                    "checksum_kind": "legacy_metadata",
                    "locator": json.dumps(identity, ensure_ascii=False, sort_keys=True),
                    "reference_date": None,
                    "excerpt": None,
                    "rights_notes": (
                        "Transcrição arquivada como rascunho. SHA-256 refere-se aos "
                        "bytes do PDF, não a um trecho UTF-8. Origem oficial não "
                        "equivale a permissão de publicação; revisão editorial e "
                        "direitos permanecem pendentes."
                    ),
                },
            )
            for q in (q for q in archive["questions"] if q["exam"] == exam_id):
                if q.get("source_sha256", source_sha) != source_sha:
                    raise ValueError("PROVENANCE_QUESTION_SOURCE_MISMATCH")
                if q["kind"] not in keys.KINDS:
                    raise ValueError("PROVENANCE_QUESTION_KIND")
                if type(q["printed_number"]) is not int or q["printed_number"] < 1:
                    raise ValueError("PROVENANCE_PRINTED_NUMBER")
                verify_all_assets(archive, q)
                fp = keys.question_fingerprint(q, archive)
                occurrence = {
                    **identity,
                    "question_id": text(q["id"], "question_id"),
                    "printed_number": q["printed_number"],
                    "kind": q["kind"],
                    "occurrence_index": q.get("occurrence_index", 1),
                }
                iid = identifier("question-occurrence", occurrence)
                source_identity = "transcribed-question:" + flow.digest(occurrence)
                add(
                    items,
                    {
                        "id": iid,
                        "kind": "question",
                        "origin": "official",
                        "source_identity": source_identity,
                    },
                )
                pages, page_status, page_proof = page_evidence(
                    q, exam, catalog_meta, page_count
                )
                assembly = by_question.get((flow.qid(q), fp))
                enrichment = enrichment_snapshot(
                    archive,
                    q,
                    assembly,
                    key_rows.get((exam_id, q["id"])),
                    by_editorial_base.get((flow.qid(q), fp)),
                    reconciled,
                    topic_base=by_topic_base.get((flow.qid(q), fp)),
                    topic_taxonomy=topic_taxonomy,
                    topic_additions=topic_additions,
                )
                workflow = (
                    {
                        "status": assembly["status"],
                        "holds": assembly["holds"],
                        "solution_status": assembly.get("solution_status"),
                        "official_key": assembly.get("official_key"),
                        "assembly_question_sha256": flow.digest(assembly),
                    }
                    if assembly
                    else {
                        "status": "held",
                        "holds": ["enrichment_not_imported"],
                        "solution_status": "missing",
                        "official_key": key_rows.get((exam_id, q["id"])),
                        "assembly_question_sha256": None,
                    }
                )
                if assembly and _editorial_row(assembly):
                    base = by_editorial_base[(flow.qid(q), fp)]
                    workflow.update(
                        original_status=base["status"],
                        original_solution_status=base.get("solution_status"),
                        original_holds=copy.deepcopy(base["holds"]),
                        effective_answer=enrichment["effective_answer"],
                        effective_generation_mode=enrichment[
                            "effective_generation_mode"
                        ],
                        answer_blind=enrichment["answer_blind"],
                        editorial_accepted=enrichment["editorial_accepted"],
                        editorial_validation="source_key_and_base_reconstructed",
                    )
                if assembly and "topic_curation_proposal" in assembly:
                    workflow.update(
                        topic_curation_accepted=enrichment["topic_curation_accepted"],
                        classification_origin=enrichment["classification_origin"],
                        topic_curation_validation="source_catalog_and_base_reconstructed",
                        topic_curation_original_holds=copy.deepcopy(
                            assembly["topic_curation_original_holds"]
                        ),
                    )
                if enrichment and enrichment["validation_holds"]:
                    workflow["reported_status"] = workflow["status"]
                    workflow["reported_solution_status"] = workflow["solution_status"]
                    workflow["status"] = "held"
                    if any(
                        not h.startswith("classification:")
                        for h in enrichment["validation_holds"]
                    ):
                        workflow["solution_status"] = (
                            "unreviewed" if enrichment["blind_solver"] else "missing"
                        )
                    workflow["holds"] = (
                        list(workflow["holds"]) + enrichment["validation_holds"]
                    )
                meta = {
                    "format": FORMAT,
                    "occurrence": occurrence,
                    "source_url": url,
                    "source_url_status": "recorded" if url else "not_recorded",
                    "source_hosting_class": catalog_meta.get(
                        "source_class", "not_recorded"
                    ),
                    "source_download_archive_member": catalog_meta.get(
                        "archive_member"
                    ),
                    "source_archive_sha256": archive_hash,
                    "question_sha256": fp,
                    "physical_pdf_pages": pages,
                    "physical_pdf_pages_status": page_status,
                    "physical_pdf_page_count": page_count,
                    "physical_pdf_page_evidence": page_proof,
                    "source_fidelity": copy.deepcopy(q.get("fidelity_evidence")),
                    "official_key_sources": [
                        {
                            "bundle_id": b["bundle_id"],
                            "source": copy.deepcopy(b["key_source"]),
                            "version": copy.deepcopy(b["version"]),
                        }
                        for b in relevant_bundles
                        if b["exam_id"] == exam_id
                        and b["bundle_id"] in valid_bundles
                        and any(e["question_id"] == q["id"] for e in b["entries"])
                    ],
                    "official_key_bundle_receipts": (
                        reconciled["bundle_receipts"] if reconciled else []
                    ),
                    "source_pair_review_sha256": exam.get("source_pair_review_sha256"),
                    "source_contains_visible_answer_marks": exam.get(
                        "source_contains_visible_answer_marks"
                    ),
                    "source_bytes_verified": True,
                    "source_pdf_bytes_verified": True,
                    "source_asset_bytes_verified": True,
                    "workflow": workflow,
                    "publication_authorized": False,
                    "enrichment": enrichment,
                }
                payload = {
                    # Deliberately not an app question format: unreviewed items
                    # cannot become valid learner content through this importer.
                    "format": "transcription_draft_v1",
                    "stem": q["stem_markdown"],
                    "transcript": copy.deepcopy(q),
                    "passages": [
                        copy.deepcopy(archive["passages"][pid])
                        for pid in q.get("passage_ids", [])
                    ],
                    "assets": [
                        copy.deepcopy(archive.get("assets", {})[aid])
                        for aid in q.get("asset_ids", [])
                    ],
                }
                rid = identifier(
                    "transcript-revision", {"payload": payload, "metadata": meta}
                )
                add(
                    revisions,
                    {
                        "id": rid,
                        "item_id": iid,
                        "kind": "question",
                        "payload": payload,
                        "family_id": None,
                        "author_label": "Transcrição de prova — rascunho rastreável",
                        "generation_metadata": meta,
                    },
                )
                add(
                    links,
                    {
                        "content_revision_id": rid,
                        "source_revision_id": srid,
                        "locator": json.dumps(
                            {
                                "question_id": q["id"],
                                "printed_number": q["printed_number"],
                                "kind": q["kind"],
                                "physical_pdf_pages": pages,
                                "source_pdf_sha256": source_sha,
                            },
                            ensure_ascii=False,
                            sort_keys=True,
                        ),
                    },
                )
    result = {
        "format": FORMAT,
        "archive_sha256": sorted(archive_hashes),
        "sources": sorted(sources.values(), key=lambda x: x["id"]),
        "source_revisions": sorted(source_revisions.values(), key=lambda x: x["id"]),
        "content_items": sorted(items.values(), key=lambda x: x["id"]),
        "content_revisions": sorted(revisions.values(), key=lambda x: x["id"]),
        "content_sources": sorted(links.values(), key=flow.digest),
        "publication_authorized": False,
    }

    validate_metadata_urls(result)
    return result


SQL_BODY = r"""
DO $provenance$
DECLARE bundle jsonb; x jsonb; actual jsonb; before_clock bigint;
 before_publications bigint; before_bindings bigint; before_adoptions bigint;
 inserted_sources integer:=0; inserted_source_revisions integer:=0;
 inserted_items integer:=0; inserted_revisions integer:=0; inserted_links integer:=0;
 affected integer;
BEGIN
 bundle:=convert_from(decode('__PAYLOAD__','base64'),'UTF8')::jsonb;
 IF bundle->>'format' IS DISTINCT FROM 'nofluxo-transcription-provenance-drafts-v1'
 OR bundle->'publication_authorized' IS DISTINCT FROM 'false'::jsonb
 THEN RAISE EXCEPTION 'PROVENANCE_BUNDLE_CONTRACT'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('study-transcription-provenance-v1',0));
 SELECT committed_seq INTO STRICT before_clock FROM study.catalog_clock WHERE singleton;
 SELECT count(*) INTO before_publications FROM study.catalog_publications;
 SELECT count(*) INTO before_bindings FROM study.library_bindings;
 SELECT count(*) INTO before_adoptions FROM study.adoptions;
 FOR x IN SELECT value FROM jsonb_array_elements(bundle->'sources') LOOP
  INSERT INTO study.sources(id,source_key,title,url,kind)
  VALUES((x->>'id')::uuid,x->>'source_key',x->>'title',x->>'url',x->>'kind')
  ON CONFLICT(id) DO NOTHING;
  GET DIAGNOSTICS affected=ROW_COUNT; inserted_sources:=inserted_sources+affected;
  SELECT jsonb_build_object('id',id,'source_key',source_key,'title',title,'url',url,'kind',kind)
  INTO actual FROM study.sources WHERE id=(x->>'id')::uuid;
  IF actual IS DISTINCT FROM x THEN RAISE EXCEPTION 'PROVENANCE_SOURCE_CONFLICT %',x->>'id'; END IF;
 END LOOP;
 FOR x IN SELECT value FROM jsonb_array_elements(bundle->'source_revisions') LOOP
  INSERT INTO study.source_revisions(id,source_id,revision_no,checksum,checksum_kind,locator,reference_date,excerpt,rights_notes)
  VALUES((x->>'id')::uuid,(x->>'source_id')::uuid,(x->>'revision_no')::int,x->>'checksum',x->>'checksum_kind',
   x->>'locator',(x->>'reference_date')::date,x->>'excerpt',x->>'rights_notes')
  ON CONFLICT(id) DO NOTHING;
  GET DIAGNOSTICS affected=ROW_COUNT; inserted_source_revisions:=inserted_source_revisions+affected;
  SELECT jsonb_build_object('id',id,'source_id',source_id,'revision_no',revision_no,'checksum',checksum,
   'checksum_kind',checksum_kind,'locator',locator,'reference_date',reference_date,'excerpt',excerpt,'rights_notes',rights_notes)
  INTO actual FROM study.source_revisions WHERE id=(x->>'id')::uuid;
  IF actual IS DISTINCT FROM x OR EXISTS(SELECT 1 FROM study.source_revisions WHERE id=(x->>'id')::uuid AND status<>'draft')
  THEN RAISE EXCEPTION 'PROVENANCE_SOURCE_REVISION_CONFLICT %',x->>'id'; END IF;
 END LOOP;
 FOR x IN SELECT value FROM jsonb_array_elements(bundle->'content_items') LOOP
  INSERT INTO study.content_items(id,kind,origin,source_identity)
  VALUES((x->>'id')::uuid,x->>'kind',x->>'origin',x->>'source_identity') ON CONFLICT(id) DO NOTHING;
  GET DIAGNOSTICS affected=ROW_COUNT; inserted_items:=inserted_items+affected;
  PERFORM 1 FROM study.content_items WHERE id=(x->>'id')::uuid FOR UPDATE;
  SELECT jsonb_build_object('id',id,'kind',kind,'origin',origin,'source_identity',source_identity)
  INTO actual FROM study.content_items WHERE id=(x->>'id')::uuid;
  IF actual IS DISTINCT FROM x THEN RAISE EXCEPTION 'PROVENANCE_OCCURRENCE_CONFLICT %',x->>'id'; END IF;
 END LOOP;
 FOR x IN SELECT value FROM jsonb_array_elements(bundle->'content_revisions') LOOP
  IF x->'payload'->>'format' IS DISTINCT FROM 'transcription_draft_v1'
  OR x->'generation_metadata'->'publication_authorized' IS DISTINCT FROM 'false'::jsonb
  THEN RAISE EXCEPTION 'PROVENANCE_DRAFT_ONLY'; END IF;
  INSERT INTO study.content_revisions(id,item_id,kind,revision_no,payload,family_id,author_label,generation_metadata)
  SELECT (x->>'id')::uuid,(x->>'item_id')::uuid,x->>'kind',coalesce(max(revision_no),0)+1,x->'payload',
   (x->>'family_id')::uuid,x->>'author_label',x->'generation_metadata'
  FROM study.content_revisions WHERE item_id=(x->>'item_id')::uuid ON CONFLICT(id) DO NOTHING;
  GET DIAGNOSTICS affected=ROW_COUNT; inserted_revisions:=inserted_revisions+affected;
  SELECT jsonb_build_object('id',id,'item_id',item_id,'kind',kind,'payload',payload,'family_id',family_id,
   'author_label',author_label,'generation_metadata',generation_metadata)
  INTO actual FROM study.content_revisions WHERE id=(x->>'id')::uuid;
  IF actual IS DISTINCT FROM x OR EXISTS(SELECT 1 FROM study.content_revisions WHERE id=(x->>'id')::uuid AND status<>'draft')
  THEN RAISE EXCEPTION 'PROVENANCE_TRANSCRIPT_CONFLICT %',x->>'id'; END IF;
 END LOOP;
 FOR x IN SELECT value FROM jsonb_array_elements(bundle->'content_sources') LOOP
  INSERT INTO study.content_sources(content_revision_id,source_revision_id,locator)
  VALUES((x->>'content_revision_id')::uuid,(x->>'source_revision_id')::uuid,x->>'locator') ON CONFLICT DO NOTHING;
  GET DIAGNOSTICS affected=ROW_COUNT; inserted_links:=inserted_links+affected;
 END LOOP;
 IF before_clock IS DISTINCT FROM (SELECT committed_seq FROM study.catalog_clock WHERE singleton)
 OR before_publications<>(SELECT count(*) FROM study.catalog_publications)
 OR before_bindings<>(SELECT count(*) FROM study.library_bindings)
 OR before_adoptions<>(SELECT count(*) FROM study.adoptions)
 THEN RAISE EXCEPTION 'PROVENANCE_CATALOG_MUST_REMAIN_UNCHANGED'; END IF;
 RAISE NOTICE 'PROVENANCE_DRAFT_IMPORT sources=%, source_revisions=%, items=%, revisions=%, links=%; catalogue unchanged',
 inserted_sources,inserted_source_revisions,inserted_items,inserted_revisions,inserted_links;
END
$provenance$;
"""


def import_sql(bundle):
    """Return a psql script with a mandatory exact target and no shell interpolation."""
    encoded = base64.b64encode(
        json.dumps(
            bundle, ensure_ascii=False, separators=(",", ":"), allow_nan=False
        ).encode()
    ).decode()
    return (
        r"""\set ON_ERROR_STOP on
\if :{?expected_database}
\else
\echo 'expected_database is required'
\quit 3
\endif
\if :{?expected_project_ref}
\else
\echo 'expected_project_ref is required'
\quit 3
\endif
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='90s';
SET LOCAL idle_in_transaction_session_timeout='90s';
SELECT (CASE WHEN current_database()=:'expected_database'
 AND (SELECT project_ref FROM study.production_runtime WHERE singleton)=:'expected_project_ref'
 AND current_user='postgres' THEN '1' ELSE 'PROVENANCE_WRONG_DATABASE_TARGET' END)::int;
"""
        + SQL_BODY.replace("__PAYLOAD__", encoded)
        + "COMMIT;\n"
    )


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--archive", action="append", required=True)
    cli.add_argument("--assembly", action="append", default=[])
    cli.add_argument("--editorial-base", action="append", default=[])
    cli.add_argument("--topic-curation-base", action="append", default=[])
    cli.add_argument("--topic-taxonomy")
    cli.add_argument("--topic-additions")
    cli.add_argument("--catalog")
    cli.add_argument("--key-bundles", action="append", default=[])
    cli.add_argument("--native-row-hash-sql", action="store_true")
    cli.add_argument("--output", required=True)
    args = cli.parse_args()
    bundle = provenance_bundle(
        [flow.read(p) for p in args.archive],
        flow.read(args.catalog) if args.catalog else {},
        [flow.read(p) for p in args.assembly],
        [b for path in args.key_bundles for b in flow.read(path)],
        [flow.read(p) for p in args.editorial_base],
        topic_curation_bases=[flow.read(p) for p in args.topic_curation_base],
        topic_taxonomy=flow.read(args.topic_taxonomy) if args.topic_taxonomy else None,
        topic_additions=(
            flow.read(args.topic_additions) if args.topic_additions else None
        ),
    )
    output = Path(args.output)
    output.mkdir(parents=True, exist_ok=True)
    flow.write_once(output / "provenance-drafts.json", bundle)
    sql_path = output / "load.psql"
    sql = import_sql(bundle)
    if sql_path.exists() and sql_path.read_text() != sql:
        raise ValueError("IMMUTABLE_PROVENANCE_SQL_CHANGED")
    sql_path.write_text(sql)
    if args.native_row_hash_sql:
        import apply_transcription_provenance as persistence

        query_path = output / "expected-row-hashes.sql"
        query = persistence.expected_row_hash_sql(bundle)
        if query_path.exists() and query_path.read_text() != query:
            raise ValueError("IMMUTABLE_PROVENANCE_HASH_QUERY_CHANGED")
        query_path.write_text(query)
    counts = {
        k: len(bundle[k])
        for k in (
            "sources",
            "source_revisions",
            "content_items",
            "content_revisions",
            "content_sources",
        )
    }
    receipt = {
        "format": FORMAT,
        "bundle_sha256": flow.digest(bundle),
        "load_sql_sha256": flow.p.file_hash(sql_path),
        "counts": counts,
        "database_applied": False,
        "publication_authorized": False,
    }
    flow.write_once(output / "prepared-receipt.json", receipt)
    print(json.dumps(receipt, ensure_ascii=False))


if __name__ == "__main__":
    main()
