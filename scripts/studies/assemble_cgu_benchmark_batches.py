"""Build local stage-only proposals from independently reviewed frozen payloads."""

import argparse
import copy
import hashlib
import json
from pathlib import Path
import uuid
from build_cgu_benchmark_review import answer, digest, normalize_scores, validate_blind

NAMESPACE = uuid.UUID("a6c20eb3-f3ac-5a83-a211-1f62487d01a3")


def identity(value):
    return str(uuid.uuid5(NAMESPACE, value))


def read(path):
    return json.loads(path.read_text())


def save(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n")


def gate_quality(packet, frozen, blind, quality, packet_hashes=None):
    if packet_hashes:
        for field, expected_hash in packet_hashes.items():
            if quality.get(field) != expected_hash:
                raise ValueError("Whole review packet hash is stale")
    validate_blind(packet, blind)
    solves = {x["original_revision_id"]: x for x in blind["items"]}
    results = {}
    expected = {x["original_revision_id"]: x for x in frozen["records"]}
    visible = {x["original_revision_id"]: x for x in packet["items"]}
    if len(expected) != len(frozen["records"]) or set(expected) != set(visible):
        raise ValueError("Frozen and blind packet coverage differ")
    for rid, record in expected.items():
        question = {
            k: record["payload"][k]
            for k in ("stem", "format", "options")
            if k in record["payload"]
        }
        if (
            digest(record["payload"]) != record["final_payload_sha256"]
            or visible[rid]["final_payload_sha256"] != record["final_payload_sha256"]
            or visible[rid]["question"] != question
        ):
            raise ValueError(
                "Answer-hidden packet does not match current frozen candidate"
            )
    for result in quality["items"]:
        rid = result["original_revision_id"]
        if rid not in expected or rid in results:
            raise ValueError("Quality coverage duplicate or foreign item")
        record = expected[rid]
        if result.get("reviewed_record_sha256") != digest(record):
            raise ValueError("Quality metadata record hash is stale")
        if result["final_payload_sha256"] != record["final_payload_sha256"]:
            raise ValueError("Quality review stale hash")
        key = answer(record["payload"])
        solve = solves[rid]["answer"]
        matched = type(solve) is type(key) and solve == key
        if result["verdict"] == "pass":
            if not matched or solves[rid].get("ambiguity"):
                raise ValueError("Ambiguous or mismatched blind solve cannot pass")
            normalize_scores(result["scores"], record["payload"]["format"], True)

            def explicit_pass(value):
                return value is True or (
                    isinstance(value, dict)
                    and value.get("pass") is not False
                    and value.get("pass_check") is not False
                    and (value.get("pass") is True or value.get("pass_check") is True)
                )

            if not explicit_pass(
                result.get("objective_alignment_check")
            ) or not explicit_pass(result.get("reference_mode_check")):
                raise ValueError("Explicit positive mapping reviews required")
            if record["decision"] == "hold":
                raise ValueError("Author hold cannot be silently passed")
        elif result["verdict"] not in {"revise", "hold"}:
            raise ValueError("Unknown quality verdict")
        results[rid] = result
    if set(results) != set(expected):
        raise ValueError("Quality review incomplete")
    return results


def verify_reveal_proof(proof, packet_dir, blind_path, frozen, hashes):
    if Path(proof.get("packet_dir", "")).resolve() != packet_dir.resolve():
        raise ValueError("Reveal proof targets a stale packet")
    if Path(proof.get("blind_checkpoint", "")).resolve() != blind_path.resolve():
        raise ValueError("Reveal proof targets another checkpoint")
    for field, expected_hash in hashes.items():
        if proof.get(field) != expected_hash:
            raise ValueError("Reveal proof file hash mismatch")
    expected_records = {r["original_revision_id"]: digest(r) for r in frozen["records"]}
    if (
        proof.get("valid_records") != len(expected_records)
        or proof.get("record_hashes") != expected_records
    ):
        raise ValueError("Reveal proof record set mismatch")
    revealed = Path(proof.get("revealed_output", "")).resolve()
    if not revealed.is_relative_to(blind_path.parent.resolve()):
        raise ValueError("Revealed copy outside review directory")
    if (
        not revealed.is_file()
        or hashlib.sha256(revealed.read_bytes()).hexdigest()
        != hashes["reviewed_unblind_sha256"]
    ):
        raise ValueError("Revealed copy is not the exact reviewed answer packet")


def exact_coverage(records, originals, expected=3900):
    ids = [x["original_revision_id"] for x in records]
    if len(ids) != len(set(ids)):
        raise ValueError("Duplicate original in campaign")
    if len(originals) != expected or set(ids) != set(originals):
        raise ValueError("Full bank decision coverage incomplete")
    return True


def content_for(record, original, review, provenance):
    payload_hash = digest(record["payload"])
    if payload_hash != record["final_payload_sha256"]:
        raise ValueError("Candidate changed after review")
    metadata = copy.deepcopy(original["generation_metadata"])
    for field in ("agent_review", "independent_review_sha256", "author_file_sha256"):
        if field in metadata:
            metadata["historical_" + field] = metadata.pop(field)
    metadata.update(
        publication="staged_for_review_only",
        claude_api_validation="pending",
        official_question_reproduction=False,
        benchmark_campaign={
            "run": "cgu-benchmark-20261014",
            "original_revision_id": original["revision_id"],
            "original_payload_sha256": digest(original["payload"]),
            "final_payload_sha256": payload_hash,
            "reference_mode": record["reference_mode"],
            "anchor_ids": record["benchmark_ids"],
            "author_decision": record["decision"],
            "change_reason": record["change_reason"],
            "learning_impact": record["learning_impact"],
            "change_kind": record.get(
                "change_kind",
                (
                    "payload"
                    if record["learning_impact"] == "payload_changed"
                    else "retained"
                ),
            ),
            "reasoning_before": record["reasoning_before"],
            "reasoning_after": record["reasoning_after"],
            "current_sources_checked": record.get("current_sources_checked", []),
            "independent_quality_review": review,
            "evidence_files": provenance,
            "difficulty_is_empirical": False,
            "Claude_validation": "pending",
        },
    )
    return {
        "id": original["item_id"],
        "revision_id": identity(original["revision_id"] + ":" + payload_hash),
        "kind": "question",
        "origin": original["origin"],
        "expected_library_revision_id": original["revision_id"],
        "payload": record["payload"],
        "family_id": original["family_id"],
        "author_label": "Autores CGU; revisão independente Sol",
        "generation_metadata": metadata,
        "alignments": original["alignments"],
        "sources": original["sources"],
        "placements": original["placements"],
    }


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--campaign", type=Path, required=True)
    parser.add_argument("--context", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--shards", nargs="+")
    args = parser.parse_args()
    if not all(p.is_absolute() for p in (args.campaign, args.context, args.output)):
        raise ValueError("Absolute paths required")
    # Invalidate the execution pointer before any fallible rerun validation.
    pointer = args.output / "batch-index.json"
    if pointer.exists():
        archive = (
            args.output
            / "history"
            / (
                "batch-index-"
                + hashlib.sha256(pointer.read_bytes()).hexdigest()
                + ".json"
            )
        )
        archive.parent.mkdir(parents=True, exist_ok=True)
        pointer.replace(archive)
    context = read(args.context)
    plan = read(args.campaign / "PLAN.json")
    originals = {x["revision_id"]: x for x in context["bank"]}
    chosen_shards = args.shards or list(plan["shards"])
    if any(shard not in plan["shards"] for shard in chosen_shards) or len(
        set(chosen_shards)
    ) != len(chosen_shards):
        raise ValueError("Invalid shard selection")
    canonical = read(args.campaign / "canonical-anchors.json")
    if (
        hashlib.sha256(args.context.read_bytes()).hexdigest()
        != canonical["context_sha256"]
    ):
        raise ValueError("Frozen context changed")
    cohort_ids = set()
    for shard in chosen_shards:
        source = read(args.campaign / (shard + "-input.json"))
        cohort_ids.update(
            q["revision_id"]
            for group in source["topic_groups"]
            for q in group["questions"]
        )
    records, pending, accepted = [], [], []
    accepted_groups = {shard: [] for shard in chosen_shards}
    selected = (
        read(args.campaign / "packet-index.json")
        if (args.campaign / "packet-index.json").exists()
        else {}
    )
    review_selected = (
        read(args.campaign / "review-index.json")
        if (args.campaign / "review-index.json").exists()
        else {}
    )
    for shard in chosen_shards:
        spec = plan["shards"][shard]
        for i in range(spec["topics"]):
            logical_stem = f"topic-{i:02}"
            stem = selected.get(shard, {}).get(logical_stem, logical_stem)
            packet_dir = args.campaign / "packets" / shard / stem
            review_binding = review_selected.get(shard, {}).get(logical_stem, shard)
            review_shard = (
                review_binding.get("directory", shard)
                if isinstance(review_binding, dict)
                else review_binding
            )
            review_dir = args.campaign / "reviews" / review_shard
            blind_file = (
                review_binding.get("blind_file", stem + "-blind.json")
                if isinstance(review_binding, dict)
                else stem + "-blind.json"
            )
            quality_file = (
                review_binding.get("quality_file", stem + "-quality.json")
                if isinstance(review_binding, dict)
                else stem + "-quality.json"
            )
            paths = [
                packet_dir / "blind.json",
                packet_dir / "unblind.json",
                review_dir / blind_file,
                review_dir / quality_file,
            ]
            if not all(p.exists() for p in paths):
                raise ValueError(f"Campaign unfinished: {shard}/{stem}")
            packet, frozen, blind, quality = [read(p) for p in paths]
            packet_hashes = {
                "reviewed_blind_sha256": hashlib.sha256(
                    paths[0].read_bytes()
                ).hexdigest(),
                "reviewed_unblind_sha256": hashlib.sha256(
                    paths[1].read_bytes()
                ).hexdigest(),
                "blind_checkpoint_sha256": hashlib.sha256(
                    paths[2].read_bytes()
                ).hexdigest(),
            }
            if len(frozen["records"]) != 20:
                raise ValueError("Exactly twenty frozen records required per topic")
            proof_path = Path(
                quality.get(
                    "reveal_proof",
                    str(review_dir / (stem + "-revealed.reveal-proof.json")),
                )
            )
            if not proof_path.resolve().is_relative_to(review_dir.resolve()):
                raise ValueError("Reveal proof outside review directory")
            verify_reveal_proof(
                read(proof_path), packet_dir, paths[2], frozen, packet_hashes
            )
            reviews = gate_quality(packet, frozen, blind, quality, packet_hashes)
            provenance = {
                str(p.relative_to(args.campaign)): hashlib.sha256(
                    p.read_bytes()
                ).hexdigest()
                for p in paths + [proof_path]
            }
            for record in frozen["records"]:
                review = reviews[record["original_revision_id"]]
                ledger = {k: v for k, v in record.items() if k != "payload"}
                ledger["shard"] = shard
                ledger["independent_review"] = review
                ledger["evidence_files"] = provenance
                records.append(ledger)
                if review["verdict"] != "pass":
                    pending.append(record["original_revision_id"])
                elif record["decision"] == "revise":
                    content = content_for(
                        record,
                        originals[record["original_revision_id"]],
                        review,
                        provenance,
                    )
                    content["generation_metadata"]["benchmark_campaign"][
                        "shard"
                    ] = shard
                    accepted.append(content)
                    accepted_groups[shard].append(content)
    expected_count = sum(plan["shards"][shard]["questions"] for shard in chosen_shards)
    cohort_originals = {rid: originals[rid] for rid in cohort_ids}
    exact_coverage(records, cohort_originals, expected_count)
    save(args.output / "decision-ledger.json", records)
    if pending:
        save(
            args.output / "PENDING-REVIEW.json", {"ids": pending, "count": len(pending)}
        )
        raise ValueError(
            f"{len(pending)} unresolved independent review findings; no staging assembly"
        )
    index = {
        "subject_id": context["subject_id"],
        "expected_release_id": context["release_id"],
        "preview_policy": "delta",
        "batches": [],
    }
    for shard, group in accepted_groups.items():
        for offset in range(0, len(group), 100):
            contents = group[offset : offset + 100]
            name = f"cgu-benchmark-{shard}-{offset // 100 + 1:03}"
            manifest = {
                "subject_id": context["subject_id"],
                "expected_release_id": context["release_id"],
                "release_id": identity(name),
                "title": "CGU — revisão editorial em lote " + name,
                "rationale": "Benchmark histórico oficial, autoria e revisão independente Sol. Apenas staged; Claude pendente. Preserva famílias, tópicos, objetivos, fontes e tentativas. Publicação futura exige rebase e nova revisão.",
                "topics": [],
                "nodes": context["nodes"],
                "sources": [],
                "contents": contents,
                "adoptions": [],
            }
            path = args.output / "manifests" / (name + ".json")
            save(path, manifest)
            if path.stat().st_size > 2_000_000:
                raise ValueError("Manifest exceeds conservative 2MB limit")
            sha = hashlib.sha256(path.read_bytes()).hexdigest()
            index["batches"].append(
                {
                    "name": name,
                    "file": path.name,
                    "sha256": sha,
                    "idempotency_key": identity(name + ":" + sha),
                }
            )
    save(args.output / "batch-index.json", index)
    save(
        args.output / "SUMMARY.json",
        {
            "originals": len(records),
            "scope_shards": chosen_shards,
            "whole_bank_completion": set(cohort_originals) == set(originals)
            and len(records) == len(originals),
            "retained": sum(x["decision"] == "retain" for x in records),
            "revised": len(accepted),
            "payload_revisions": sum(
                x["generation_metadata"]["benchmark_campaign"]["learning_impact"]
                == "payload_changed"
                for x in accepted
            ),
            "provenance_only_revisions": sum(
                x["generation_metadata"]["benchmark_campaign"]["learning_impact"]
                == "none"
                for x in accepted
            ),
            "unresolved": 0,
            "independent_final_hash_reviews": len(records),
            "batches": len(index["batches"]),
            "Claude": "pending",
            "provider_calls": 0,
        },
    )
    print(json.dumps(read(args.output / "SUMMARY.json")))


if __name__ == "__main__":
    main()
