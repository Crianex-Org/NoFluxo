"""Reveal a frozen answer packet only after a complete persisted blind solve."""

import argparse
import hashlib
import json
from pathlib import Path
from build_cgu_benchmark_review import digest, validate_blind


def reveal(packet_dir, report_path, output_path):
    packet_path = packet_dir / "blind.json"
    packet = json.loads(packet_path.read_text())
    report = json.loads(report_path.read_text())
    validate_blind(packet, report)
    if output_path.resolve() in {
        report_path.resolve(),
        packet_path.resolve(),
        (packet_dir / "unblind.json").resolve(),
    }:
        raise ValueError("Reveal cannot replace source or checkpoint")
    # The answer-bearing source is read only after every blind record validates.
    source = packet_dir / "unblind.json"
    raw = source.read_bytes()
    frozen = json.loads(raw)
    records = {x["original_revision_id"]: x for x in frozen["records"]}
    if set(records) != {x["original_revision_id"] for x in packet["items"]}:
        raise ValueError("Blind and unblind identities differ")
    for item in packet["items"]:
        record = records[item["original_revision_id"]]
        if digest(record["payload"]) != item["final_payload_sha256"]:
            raise ValueError("Current answer packet changed after blind packet")
        visible = {
            k: record["payload"][k]
            for k in ("stem", "format", "options")
            if k in record["payload"]
        }
        if visible != item["question"]:
            raise ValueError("Visible question changed")
    proof = {
        "reviewed_blind_sha256": hashlib.sha256(packet_path.read_bytes()).hexdigest(),
        "reviewed_unblind_sha256": hashlib.sha256(raw).hexdigest(),
        "blind_checkpoint_sha256": hashlib.sha256(report_path.read_bytes()).hexdigest(),
        "record_hashes": {rid: digest(record) for rid, record in records.items()},
        "packet_dir": str(packet_dir),
        "blind_checkpoint": str(report_path),
        "revealed_output": str(output_path),
        "valid_records": len(records),
    }
    output_path.parent.mkdir(parents=True, exist_ok=True)
    if output_path.exists() and output_path.read_bytes() != raw:
        raise ValueError("Immutable revealed output differs; use a new path")
    output_path.write_bytes(raw)
    proof_path = output_path.with_suffix(".reveal-proof.json")
    proof_bytes = (json.dumps(proof, ensure_ascii=False, indent=2) + "\n").encode()
    if proof_path.exists() and proof_path.read_bytes() != proof_bytes:
        raise ValueError("Immutable reveal proof differs")
    proof_path.write_bytes(proof_bytes)
    report_path.chmod(0o444)
    return proof


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--packet", type=Path, required=True)
    parser.add_argument("--blind-report", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    if not all(x.is_absolute() for x in (args.packet, args.blind_report, args.output)):
        raise ValueError("Absolute paths required")
    print(json.dumps(reveal(args.packet, args.blind_report, args.output)))


if __name__ == "__main__":
    main()
