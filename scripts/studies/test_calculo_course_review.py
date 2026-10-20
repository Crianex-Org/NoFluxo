"""Offline preparer/adaptor tests; synthetic provider data never authorizes publication."""

import argparse
import contextlib
import copy
import hashlib
import io
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import calculo_course_review as review
from assemble_calculo1_course import projection


class ReviewHelperTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name) / "package"
        for child in ("topics", "reviews/provider"):
            (self.root / child).mkdir(parents=True)
        self.output = Path(self.temp.name) / "candidate"
        self.key = "synthetic-test-topic"
        self.topic = {
            "key": self.key,
            "title": "Synthetic fixture",
            "scope": "Offline only",
        }
        self.bank = {
            "topic_key": self.key,
            "theory": {"summary": "Synthetic", "body_markdown": "Synthetic theory"},
            "questions": [
                {
                    "key": "%02d" % n,
                    "payload": {
                        "stem": "SYNTHETIC TEST " + str(n),
                        "options": [{"id": x, "text": x} for x in "ABCDE"],
                        "correct_option_id": "A",
                    },
                }
                for n in range(1, 31)
            ],
        }
        self.write(
            self.root / "course-blueprint.json", {"units": [{"topics": [self.topic]}]}
        )
        self.rawfile = self.root / "topics" / (self.key + ".json")
        self.write(self.rawfile, self.bank)
        proj = self.root / "reviews" / (self.key + ".projection.json")
        self.write(proj, projection(self.bank))
        body = {
            "topic_key": self.key,
            "questions": [
                {
                    "key": q["key"],
                    "derived_answer": "A",
                    "unique": True,
                    "reasoning": "SYNTHETIC TEST ONLY",
                }
                for q in self.bank["questions"]
            ],
            "unresolved": [],
        }
        provider = self.root / "reviews/provider/synthetic.blind.response.json"
        self.write(
            provider,
            {
                "id": "msg_synthetic_blind",
                "model": "synthetic-offline-test",
                "content": [{"type": "text", "text": json.dumps(body)}],
            },
        )
        blind = {
            **body,
            "input_sha256": review.digest(proj),
            "provider_response_file": "reviews/provider/synthetic.blind.response.json",
            "provider_response_file_sha256": review.digest(provider),
            "request_sha256": "a" * 64,
            "model": "synthetic-offline-test",
            "message_id": "msg_synthetic_blind",
        }
        self.write(self.root / "reviews" / (self.key + ".blind.json"), blind)
        self.write(
            self.root / "source-index.json",
            {
                "topic_references": {self.key: [{"source_key": "synthetic"}]},
                "sources": [{"key": "synthetic", "title": "Synthetic fixture only"}],
            },
        )
        self.package_patch = patch.object(review, "PACKAGE", self.root)
        self.package_patch.start()
        self.network_patch = patch(
            "urllib.request.OpenerDirector.open",
            side_effect=AssertionError("NETWORK_FORBIDDEN"),
        )
        self.network = self.network_patch.start()

    def tearDown(self):
        self.network.assert_not_called()
        self.network_patch.stop()
        self.package_patch.stop()
        self.temp.cleanup()

    def write(self, path, value):
        path.write_text(json.dumps(value))

    def prepare(self):
        args = argparse.Namespace(
            topic=self.key,
            output_dir=self.output,
            max_tokens=16000,
            thinking_budget=4096,
        )
        with contextlib.redirect_stdout(io.StringIO()):
            review.prepare(args)
        self.planfile = self.output / (self.key + ".verdict-review.plan.json")
        return review.read(self.planfile)

    def response(self, plan, failed=False):
        body = {
            "topic_key": self.key,
            "theory_ok": True,
            "question_verdicts": {q["key"]: "pass" for q in self.bank["questions"]},
            "findings": [],
            "unresolved": [],
            "suggested_fixes": [],
        }
        if failed:
            body["question_verdicts"]["07"] = "fail"
            body["findings"] = [
                {"key": "07", "issue": "SYNTHETIC necessary correction"}
            ]
            body["suggested_fixes"] = [
                {
                    "key": "07",
                    "problem": "SYNTHETIC necessary correction",
                    "correction": "Fix sign",
                }
            ]
        response = {
            "id": "msg_synthetic_keyed",
            "model": "claude-sonnet-4-6",
            "stop_reason": "end_turn",
            "usage": {"input_tokens": 10, "output_tokens": 100},
            "content": [
                {
                    "type": "thinking",
                    "thinking": "PRIVATE SYNTHETIC THOUGHT",
                    "signature": "synthetic",
                },
                {"type": "text", "text": json.dumps(body)},
            ],
        }
        self.responsefile = self.output / "synthetic.response.json"
        self.write(self.responsefile, response)
        self.write(
            Path(str(self.responsefile) + ".report.json"),
            {
                "request_sha256": plan["request_sha256"],
                "response_sha256": hashlib.sha256(
                    review.canonical(response)
                ).hexdigest(),
            },
        )
        return response

    def adapt(self):
        with contextlib.redirect_stdout(io.StringIO()):
            review.adapt(
                argparse.Namespace(plan=self.planfile, response=self.responsefile)
            )
        return review.read(self.output / (self.key + ".review.verdict-candidate.json"))

    def test_prepare_has_exact_coverage_and_no_inference_or_overwrite(self):
        plan = self.prepare()
        request = review.read(plan["request_file"])
        schema = request["output_config"]["format"]["schema"]["properties"][
            "question_verdicts"
        ]
        self.assertEqual(len(schema["required"]), 30)
        self.assertEqual(set(schema["required"]), set(schema["properties"]))
        self.assertTrue(
            all(
                v == {"type": "string", "enum": ["pass", "fail"]}
                for v in schema["properties"].values()
            )
        )
        self.assertTrue(plan["no_api_call_made"])
        self.assertGreater(plan["reservation_upper_usd"], 0)
        with self.assertRaises(AssertionError):
            self.prepare()

    def test_prepare_rejects_stale_blind_projection(self):
        self.bank["questions"][0]["payload"]["stem"] = "Changed after blind review"
        self.write(self.rawfile, self.bank)
        with self.assertRaisesRegex(AssertionError, "Frozen projection is stale"):
            self.prepare()

    def test_adapt_preserves_text_usage_real_findings_and_original_receipt(self):
        plan = self.prepare()
        response = self.response(plan, failed=True)
        original = self.root / "reviews" / (self.key + ".review.json")
        self.write(original, {"untouched": True})
        before = original.read_bytes()
        receipt = self.adapt()
        provider = review.read(self.root / receipt["provider_response_file"])
        self.assertEqual(provider["content"], [response["content"][1]])
        self.assertEqual(provider["usage"], response["usage"])
        self.assertTrue(receipt["provider_response_thinking_omitted"])
        self.assertFalse(receipt["questions"][6]["explanation_ok"])
        self.assertFalse(receipt["questions"][6]["distractors_ok"])
        self.assertEqual(
            receipt["questions"][6]["issues"], ["SYNTHETIC necessary correction"]
        )
        self.assertEqual(receipt["suggested_fixes"][0]["key"], "07")
        self.assertEqual(original.read_bytes(), before)
        self.assertNotIn(
            "PRIVATE SYNTHETIC THOUGHT",
            (self.root / receipt["provider_response_file"]).read_text(),
        )
        with self.assertRaises(AssertionError):
            self.adapt()

    def test_prepare_blind_sends_only_projection_scope_and_no_author_answer(self):
        self.bank["questions"][0]["payload"]["explanation"] = "AUTHOR_ONLY_SECRET"
        self.write(self.rawfile, self.bank)
        args = argparse.Namespace(
            topic=self.key,
            output_dir=self.output,
            max_tokens=24000,
            thinking_budget=8192,
        )
        with contextlib.redirect_stdout(io.StringIO()):
            review.prepare_blind(args)
        plan = review.read(self.output / (self.key + ".blind-solutions.plan.json"))
        request = review.read(plan["request_file"])
        data = json.loads(request["messages"][0]["content"])
        self.assertEqual(set(data), {"topic", "projection", "required_question_keys"})
        self.assertEqual(set(data["topic"]), {"key", "title", "scope"})
        self.assertEqual(
            set(data["projection"]["questions"][0]), {"key", "stem", "options"}
        )
        self.assertNotIn("AUTHOR_ONLY_SECRET", json.dumps(request))
        self.assertNotIn("correct_option_id", json.dumps(request))
        schema = request["output_config"]["format"]["schema"]["properties"][
            "solutions_by_key"
        ]
        self.assertEqual(len(schema["required"]), 30)
        self.assertTrue(
            all(value == {"type": "string"} for value in schema["properties"].values())
        )

    def test_adapt_blind_preserves_actual_reasoning_and_omits_private_thinking(self):
        with contextlib.redirect_stdout(io.StringIO()):
            review.prepare_blind(
                argparse.Namespace(
                    topic=self.key,
                    output_dir=self.output,
                    max_tokens=24000,
                    thinking_budget=8192,
                )
            )
        planfile = self.output / (self.key + ".blind-solutions.plan.json")
        plan = review.read(planfile)
        body = {
            "topic_key": self.key,
            "solutions_by_key": {
                q[
                    "key"
                ]: "A | unique | Concrete calculation compares |x-1| with all five alternatives."
                for q in self.bank["questions"]
            },
            "unresolved": [],
        }
        response = {
            "id": "msg_synthetic_blindmap",
            "model": "claude-sonnet-4-6",
            "stop_reason": "end_turn",
            "usage": {"input_tokens": 10, "output_tokens": 100},
            "content": [
                {"type": "thinking", "thinking": "PRIVATE SYNTHETIC THOUGHT"},
                {"type": "text", "text": json.dumps(body)},
            ],
        }
        responsefile = self.output / "synthetic.blindmap.response.json"
        self.write(responsefile, response)
        self.write(
            Path(str(responsefile) + ".report.json"),
            {
                "request_sha256": plan["request_sha256"],
                "response_sha256": hashlib.sha256(
                    review.canonical(response)
                ).hexdigest(),
            },
        )
        with contextlib.redirect_stdout(io.StringIO()):
            review.adapt_blind(argparse.Namespace(plan=planfile, response=responsefile))
        receipt = review.read(
            self.output / (self.key + ".blind.solutions-candidate.json")
        )
        self.assertEqual(len(receipt["questions"]), 30)
        self.assertEqual(
            receipt["questions"][0]["reasoning"],
            body["solutions_by_key"]["01"].split("|", 2)[2],
        )
        provider = review.read(self.root / receipt["provider_response_file"])
        self.assertEqual(provider["content"], [response["content"][1]])
        self.assertTrue(receipt["provider_response_thinking_omitted"])
        self.assertEqual(receipt["input_sha256"], plan["input_sha256"])

    def test_adapt_rejects_response_hash_model_stop_or_stale_bank(self):
        plan = self.prepare()
        original = self.response(plan)
        for field, value in (
            ("model", "claude-sonnet-5-5"),
            ("stop_reason", "max_tokens"),
            ("id", "tampered"),
        ):
            changed = copy.deepcopy(original)
            changed[field] = value
            self.write(self.responsefile, changed)
            with self.assertRaises(AssertionError):
                self.adapt()
        self.write(self.responsefile, original)
        self.bank["theory"]["summary"] += " changed"
        self.write(self.rawfile, self.bank)
        with self.assertRaisesRegex(AssertionError, "Bank changed"):
            self.adapt()


if __name__ == "__main__":
    unittest.main()
