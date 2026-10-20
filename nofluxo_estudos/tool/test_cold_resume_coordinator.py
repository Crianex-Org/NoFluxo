import copy
import tempfile
import unittest
from pathlib import Path
from cold_resume_coordinator import private_write, validate_marker, validate_proof


class ColdProofProtocolTest(unittest.TestCase):
    def setUp(self):
        self.marker = dict(
            schema=1,
            run="cold_run_001",
            platform="android",
            prepare_pid=123,
            prepare_nonce="1234567890123456",
            exam=None,
            deadline=None,
            exam_slot=None,
            exam_fingerprint=None,
        )
        self.marker.update(
            {
                k: "11111111-1111-4111-8111-111111111111"
                for k in ("owner", "subject", "release", "session", "slot", "event")
            }
        )
        self.marker.update(
            {k: "a" * 64 for k in ("body_sha256", "question_sha256", "device_sha256")}
        )

    def test_checkpoint_rejects_extra_credentials_and_body(self):
        validate_marker(self.marker, "cold_run_001", "android")
        for field in ("token", "password", "body", "email"):
            candidate = dict(self.marker, **{field: "never_capture"})
            with self.assertRaises(ValueError):
                validate_marker(candidate, "cold_run_001", "android")

    def test_resume_requires_new_os_process_and_exact_checkpoint(self):
        proof = dict(
            checkpoint=self.marker,
            resume_pid=124,
            resume_nonce="2234567890123456",
            offline_restored=True,
            no_spoiler=True,
            sent_once=True,
            acked_once=True,
            history_once=True,
            exam_restored=False,
        )
        validate_proof(proof, self.marker)
        for field, value in (
            ("resume_pid", 123),
            ("resume_nonce", self.marker["prepare_nonce"]),
            ("history_once", False),
        ):
            with self.assertRaises(ValueError):
                validate_proof(dict(proof, **{field: value}), self.marker)
        changed = copy.deepcopy(proof)
        changed["checkpoint"]["body_sha256"] = "b" * 64
        with self.assertRaises(ValueError):
            validate_proof(changed, self.marker)

    def test_private_file_cannot_overwrite_previous_evidence(self):
        with tempfile.TemporaryDirectory() as directory:
            file = Path(directory) / "marker.json"
            private_write(file, self.marker)
            self.assertEqual(file.stat().st_mode & 0o777, 0o600)
            with self.assertRaises(FileExistsError):
                private_write(file, self.marker)


if __name__ == "__main__":
    unittest.main()
