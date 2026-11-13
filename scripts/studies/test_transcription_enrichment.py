"""Offline behavioral tests; no fixture answer is an actual official key."""

import copy
import json
from pathlib import Path
import tempfile
import unittest

import transcription_enrichment as flow
import transcription_keys as keys


class EnrichmentTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        pdf = self.root / "exam.pdf"
        pdf.write_bytes(b"%PDF-1.4\nsynthetic fixture")
        self.archive = {
            "exams": {
                "exam": {
                    "identity": {
                        "institution": "Synthetic",
                        "board": "Test",
                        "edition": "2026",
                        "role": "Test",
                        "area": "Physics",
                        "booklet": "A",
                        "section": "specific",
                    },
                    "source": {"path": str(pdf), "sha256": flow.p.file_hash(pdf)},
                    "source_contains_visible_answer_marks": False,
                }
            },
            "passages": {
                "p1": {"id": "p1", "body_markdown": "Contexto sintético.", "assets": []}
            },
            "questions": [
                {
                    "exam": "exam",
                    "id": "objective-1",
                    "printed_number": 1,
                    "kind": "true_false",
                    "stem_markdown": "Enunciado sintético.",
                    "options": [],
                    "passage_ids": ["p1"],
                    "assets": [],
                    "visual_regions": [],
                    "uncertainties": [],
                }
            ],
        }
        self.question = self.archive["questions"][0]
        self.packet = flow.seal(
            "blind_solver",
            self.question,
            self.archive,
            flow.source_context(self.archive, self.question),
            {},
            flow.SOLVER_PROMPT,
        )
        self.solver = self.envelope(
            self.packet,
            {
                "answer": "C",
                "steps": [
                    {
                        "title": "Identificar",
                        "body_markdown": "Dados sintéticos: $x=1$.",
                        "concepts": [],
                    },
                    {
                        "title": "Concluir",
                        "body_markdown": "A proposição sintética é verdadeira.",
                        "concepts": [
                            {"title": "Identidade", "body_markdown": "$1=1$."}
                        ],
                    },
                ],
                "distractor_explanations": {},
                "uncertainties": [],
            },
        )

    def envelope(self, packet, result):
        return {
            k: packet[k]
            for k in ("schema_version", "stage", "question_id", "packet_sha256")
        } | {"result": result}

    def key_rows(self, answer="C", status="reconciled"):
        return {
            "questions": [
                {
                    "exam_id": "exam",
                    "question_id": "objective-1",
                    "printed_number": 1,
                    "kind": "true_false",
                    "answer": answer,
                    "question_sha256": keys.question_fingerprint(
                        self.question, self.archive
                    ),
                    "status": status,
                    "candidates": [],
                    "issues": [],
                }
            ]
        }

    def collect_solver(self):
        return flow.collect(
            self.packet, self.archive, self.solver, self.root, "author-one"
        )

    def review(self):
        self.collect_solver()
        plan = flow.plan_reviews(self.archive, self.key_rows(), self.root)
        packet = flow.read(plan["packets"][0])
        result = {
            "verdict": "pass",
            "checks": {
                k: {
                    "verdict": "pass",
                    "evidence": "Conferência específica sintética: x=1 e a conclusão coincide.",
                }
                for k in flow.CHECKS
            },
            "findings": [],
        }
        return packet, self.envelope(packet, result)

    def test_source_only_packet_does_not_include_enrichment(self):
        self.question["official_key"] = "E"
        self.question["classification"] = {"answer": "E"}
        self.question["explanation"] = "solution leak"
        packet = flow.seal(
            "blind_solver",
            self.question,
            self.archive,
            flow.source_context(self.archive, self.question),
            {},
            flow.SOLVER_PROMPT,
        )
        self.assertNotIn("official_key", json.dumps(packet))
        self.assertNotIn("solution leak", json.dumps(packet))
        flow.validate_result(
            packet, self.archive, self.envelope(packet, self.solver["result"])
        )

    def test_injected_key_in_source_only_packet_rejected_even_resealed(self):
        bad = copy.deepcopy(self.packet)
        bad["inputs"]["official_key"] = "C"
        bad["packet_sha256"] = flow.digest(
            {k: v for k, v in bad.items() if k != "packet_sha256"}
        )
        with self.assertRaisesRegex(ValueError, "BLIND_PACKET"):
            flow.validate_result(
                bad, self.archive, self.envelope(bad, self.solver["result"])
            )

    def test_visible_marks_never_claim_blindness(self):
        self.archive["exams"]["exam"]["source_contains_visible_answer_marks"] = True
        self.assertFalse(
            flow.source_context(self.archive, self.question)["answer_blind"]
        )

    def test_shared_passage_change_invalidates_solver(self):
        self.archive["passages"]["p1"]["body_markdown"] += " changed"
        with self.assertRaisesRegex(ValueError, "STALE"):
            flow.validate_result(self.packet, self.archive, self.solver)

    def test_changed_pdf_blocks_dispatch(self):
        Path(self.archive["exams"]["exam"]["source"]["path"]).write_bytes(
            b"%PDF-changed"
        )
        with self.assertRaisesRegex(ValueError, "PDF_CHANGED"):
            flow.validate_result(self.packet, self.archive, self.solver)

    def test_foreign_result_binding_rejected(self):
        bad = copy.deepcopy(self.solver)
        bad["question_id"] = "other"
        with self.assertRaisesRegex(ValueError, "BINDING"):
            flow.validate_result(self.packet, self.archive, bad)

    def test_undetermined_requires_reason_and_does_not_get_forced(self):
        bad = copy.deepcopy(self.solver)
        bad["result"]["answer"] = "undetermined"
        with self.assertRaisesRegex(ValueError, "REQUIRES_REASON"):
            flow.validate_result(self.packet, self.archive, bad)
        bad["result"]["uncertainties"] = ["Falta dado indispensável."]
        flow.validate_result(self.packet, self.archive, bad)

    def test_disagreement_and_annulment_do_not_plan_rationalization(self):
        self.collect_solver()
        for rows in (self.key_rows("E"), self.key_rows("annulled", "annulled")):
            planned = flow.plan_reviews(self.archive, rows, self.root)
            self.assertEqual(planned["packets"], [])
            self.assertEqual(len(planned["held"]), 1)

    def test_pass_needs_every_rubric_and_evidence(self):
        packet, result = self.review()
        del result["result"]["checks"]["derivation"]
        with self.assertRaises(ValueError):
            flow.validate_result(packet, self.archive, result)

    def test_contradictory_review_rejected(self):
        packet, result = self.review()
        result["result"]["checks"]["derivation"]["verdict"] = "fail"
        with self.assertRaisesRegex(ValueError, "CONTRADICTORY"):
            flow.validate_result(packet, self.archive, result)

    def test_review_cannot_change_solution(self):
        packet, result = self.review()
        packet["inputs"]["explanation"] += " altered"
        packet["packet_sha256"] = flow.digest(
            {k: v for k, v in packet.items() if k != "packet_sha256"}
        )
        with self.assertRaisesRegex(ValueError, "REVIEW_INPUT"):
            flow.validate_result(
                packet, self.archive, self.envelope(packet, result["result"])
            )

    def test_key_revision_invalidates_review_but_not_blind_solver(self):
        packet, result = self.review()
        flow.collect(packet, self.archive, result, self.root, "reviewer-two")
        flow.validate_result(self.packet, self.archive, self.solver)
        output = flow.assemble(self.archive, self.key_rows("E"), self.root)
        self.assertIn("solver_key_disagreement", output["questions"][0]["holds"])
        self.assertIn("stale_solution_review", output["questions"][0]["holds"])

    def test_same_actor_and_missing_classification_hold_export(self):
        packet, result = self.review()
        flow.collect(packet, self.archive, result, self.root, "author-one")
        output = flow.assemble(self.archive, self.key_rows(), self.root)
        holds = output["questions"][0]["holds"]
        self.assertIn("same_author_and_reviewer", holds)
        self.assertIn("missing_top60_jev_classification", holds)
        self.assertEqual(output["questions"][0]["solution_status"], "unreviewed")
        self.assertFalse(output["production_imported"])

    def test_api_review_cannot_claim_an_undispatched_provider_attempt(self):
        packet, result = self.review()
        execution = {
            "executor": "api",
            "actor_claim": "claude:never-dispatched",
            "identity_attestation": "provider_response",
            "platform_cost": "provider_metered",
            "evidence": {"attempt_id": "never-dispatched"},
        }
        with self.assertRaisesRegex(ValueError, "API_EXECUTION_NOT_VERIFIED"):
            flow.collect(
                packet,
                self.archive,
                result,
                self.root,
                "claude:never-dispatched",
                "api",
                execution,
            )

    def test_step_format_and_marker_injection(self):
        text = flow.render_steps(self.solver["result"]["steps"])
        self.assertIn("\n\n---\n\n", text)
        self.assertIn(":::concept Identidade", text)
        bad = copy.deepcopy(self.solver["result"]["steps"])
        bad[0]["body_markdown"] = "Texto\n:::concept injected\n"
        with self.assertRaisesRegex(ValueError, "HOST_OWNED"):
            flow.render_steps(bad)

    def test_arbitrary_html_rejected(self):
        bad = copy.deepcopy(self.solver)
        bad["result"]["steps"][0]["body_markdown"] = "<img src='https://bad.example'>"
        with self.assertRaisesRegex(ValueError, "HTML"):
            flow.validate_result(self.packet, self.archive, bad)

    def test_math_inequalities_are_not_misclassified_as_html(self):
        flow.text("v < c em meios materiais transparentes, logo n > 1")
        for markup in (
            "<b>texto</b>",
            "<custom-tag>texto</custom-tag>",
            "< script>alert(1)",
        ):
            with self.assertRaisesRegex(ValueError, "HTML_NOT_ALLOWED"):
                flow.text(markup)
        flow.text(r"$v<c$. Então $$n=c/v>1$$.")
        with self.assertRaisesRegex(ValueError, "HTML"):
            flow.text(r"$x$ <img src='bad'>")
        with self.assertRaisesRegex(ValueError, "HTML"):
            flow.text(r"$\text{<script>alert(1)</script>}$")

    def test_plain_scientific_comparisons_do_not_span_unrelated_greater_than(self):
        for prose in (
            "Com excesso de reagentes Q<K, logo ΔrG<0 (exergônico, reação direta "
            "espontânea). ΔrG>0 ocorre com excesso de produtos (Q>K).",
            "Q<K e ΔrG<0 (exergônico), então a afirmação de ΔG positivo é falsa.",
            "x<y, mas z>0; T<300 K e p>1 atm.",
            "A condição 0<x<1 implica 1/x>1.",
            "Os domínios r<R e r>R estão separados.",
            "Para r < R ou r > R, avalie o campo.",
            "A Lei de Gauss com esfera gaussiana r<R dá Q_int=0 e portanto E=0. "
            "Para r>R, E=Q/(4πε0 r²).",
            "A unidade de A (N·C⁻¹·m⁻¹) é coerente com E∝r. O domínio r<R "
            "para Gauss interno e a extensão a r=R por continuidade estão "
            "corretos. O sentido do campo para fora segue de Q>0. "
            "A estacionariedade (ρ independente de t) justifica a eletrostática.",
        ):
            with self.subTest(prose=prose):
                flow.text(prose)
                flow.authored_text(prose)

    def test_complete_html_tags_and_attributes_remain_rejected(self):
        for markup in (
            "<script>alert(1)</script>",
            "<img src=x onerror=alert(1)>",
            '<a href="https://example.invalid/?a>b">texto</a>',
            "<div class='a>b' data-test=ok hidden>texto</div>",
            "<div Δ=x onclick=alert(1)>texto</div>",
            "<custom-tag data-value = 'x' />",
            "<custom_tag>texto</custom_tag>",
            "r<R onclick=alert(1)>R",
            "r<R onclick=alert(1) r>R",
            "r<R style=background:red r>R",
            "r<R href=javascript:alert(1) r>R",
            "r<R onclick=alert(1) Q>0",
            "r<R style=background:red Q>0",
            "r<R accesskey=x Q>0",
            "r<R src=x Q>0",
            "x<A e r>R",
            "<R e r>",
            "r<R e r>R <img src=x onerror=alert(1)>",
            "</div>",
            "<DIV\n class=foo>texto</DIV>",
            "$x<y$ <a href='/x'>texto</a>",
            "$\\text{<img src=x>}$",
            "$\\text{< script >}$",
        ):
            with self.subTest(markup=markup):
                with self.assertRaisesRegex(ValueError, "HTML_NOT_ALLOWED"):
                    flow.text(markup)

    def test_lossless_api_intake_defaults_only_an_absent_concept_list(self):
        raw = copy.deepcopy(self.solver)
        del raw["result"]["steps"][0]["concepts"]
        normalized = flow.normalize_model_envelope(raw)
        self.assertNotIn("concepts", raw["result"]["steps"][0])
        self.assertEqual(normalized["result"]["steps"][0]["concepts"], [])
        flow.validate_result(self.packet, self.archive, normalized)
        fenced = "```json\n" + json.dumps(raw) + "\n```"
        self.assertEqual(flow.decode_model_envelope(fenced), raw)
        with self.assertRaises(ValueError):
            flow.decode_model_envelope("Preamble changes the response\n" + fenced)
        with self.assertRaisesRegex(ValueError, "DUPLICATE"):
            flow.decode_model_envelope('{"answer":"C","answer":"E"}')

    def test_opt_in_scope_profile_preserves_blind_inputs_and_existing_prompt(self):
        import transcription_stage_transport as transport

        packet = copy.deepcopy(self.packet)
        packet["response_profile"] = "strict-json-v3"
        packet["packet_sha256"] = flow.digest(
            {k: v for k, v in packet.items() if k != "packet_sha256"}
        )
        flow.current_packet(packet, self.archive)
        descriptor = flow.request_descriptor(packet, transport.CLAUDE_POLICY)
        self.assertIn("Não esconda limitações", descriptor["body"]["system"])
        self.assertIn("undetermined", descriptor["body"]["system"])
        self.assertEqual(packet["prompt"], self.packet["prompt"])
        self.assertEqual(packet["inputs"], self.packet["inputs"])
        self.assertEqual(packet["dependencies"], {})
        self.assertIn("output_config", descriptor["body"])
        packet["response_profile"] = "strict-json-v99"
        with self.assertRaisesRegex(ValueError, "UNKNOWN_RESPONSE_PROFILE"):
            flow.current_packet(packet, self.archive)

    def test_diagnostic_review_preserves_uncertainty_and_does_not_promote(self):
        self.solver["result"]["uncertainties"] = ["Uma hipótese exige conferência."]
        self.collect_solver()
        planned = flow.plan_reviews(
            self.archive, self.key_rows(), self.root, include_diagnostics=True
        )
        packet = flow.read(planned["packets"][0])
        self.assertEqual(packet["stage"], "solution_diagnostic")
        result = {
            "verdict": "pass",
            "checks": {
                k: {
                    "verdict": "pass",
                    "evidence": "Diagnóstico sintético específico; preserva a dúvida.",
                }
                for k in flow.CHECKS
            },
            "findings": [],
        }
        flow.collect(
            packet,
            self.archive,
            self.envelope(packet, result),
            self.root,
            "independent-diagnostic",
        )
        output = flow.assemble(self.archive, self.key_rows(), self.root)["questions"][0]
        self.assertIn("solver_uncertainty", output["holds"])
        self.assertIsNotNone(output["diagnostic_review"])

    def test_unknown_root_packet_fields_cannot_smuggle_a_key(self):
        packet = copy.deepcopy(self.packet)
        packet["official_answer"] = "C"
        packet["packet_sha256"] = flow.digest(
            {k: v for k, v in packet.items() if k != "packet_sha256"}
        )
        with self.assertRaisesRegex(ValueError, "UNEXPECTED_PACKET"):
            flow.current_packet(packet, self.archive)

    def test_gemini_native_text_excludes_thoughts_and_requires_completion(self):
        raw = {
            "candidates": [
                {
                    "finishReason": "STOP",
                    "content": {
                        "parts": [
                            {"thought": True, "text": "private fixture"},
                            {"text": "public"},
                        ]
                    },
                }
            ]
        }
        self.assertEqual(flow.native_text(raw, "gemini"), "public")
        raw["candidates"][0]["finishReason"] = "MAX_TOKENS"
        with self.assertRaisesRegex(ValueError, "INCOMPLETE"):
            flow.native_text(raw, "gemini")

    def test_unintegrated_semantic_provider_fails_before_a_request_is_built(self):
        with self.assertRaisesRegex(ValueError, "SEMANTIC_PROVIDER_NOT_INTEGRATED"):
            flow.request_descriptor(self.packet, {"provider": "not-integrated"})

    def test_openai_body_image_translation_and_closed_schema(self):
        schema = {
            "type": "object",
            "properties": {
                "constant": {"type": "string", "const": "fixture"},
                "rows": {
                    "type": "array",
                    "items": {
                        "type": "object",
                        "properties": {"const": {"type": "string"}},
                    },
                },
            },
        }
        original = copy.deepcopy(schema)
        body = flow.openai_body(
            [
                {"type": "text", "text": "Synthetic task"},
                {
                    "type": "image",
                    "source": {
                        "type": "base64",
                        "media_type": "image/png",
                        "data": "aW1n",
                    },
                },
            ],
            schema,
            system="Synthetic rubric instruction",
        )
        self.assertFalse(body["store"])
        self.assertEqual(body["service_tier"], "default")
        self.assertEqual(body["reasoning"], {"effort": "medium"})
        self.assertEqual(
            body["input"][0]["content"],
            [
                {"type": "input_text", "text": "Synthetic task"},
                {
                    "type": "input_image",
                    "image_url": "data:image/png;base64,aW1n",
                    "detail": "high",
                },
            ],
        )
        self.assertEqual(body["instructions"], "Synthetic rubric instruction")
        generated = body["text"]["format"]
        self.assertTrue(generated["strict"])
        self.assertEqual(
            generated["schema"]["properties"]["constant"]["enum"], ["fixture"]
        )
        self.assertFalse(generated["schema"]["additionalProperties"])
        child = generated["schema"]["properties"]["rows"]["items"]
        self.assertEqual(child["required"], ["const"])
        self.assertFalse(child["additionalProperties"])
        self.assertEqual(schema, original)

    def test_openai_rejects_optional_schema_remote_image_and_unbounded_output(self):
        with self.assertRaisesRegex(ValueError, "OPTIONAL_SCHEMA"):
            flow.openai_body(
                [],
                {
                    "type": "object",
                    "properties": {"x": {"type": "string"}},
                    "required": [],
                },
            )
        with self.assertRaisesRegex(ValueError, "IMAGE_SOURCE"):
            flow.openai_body(
                [
                    {
                        "type": "image",
                        "source": {
                            "type": "url",
                            "url": "https://example.invalid/image",
                        },
                    }
                ],
                {"type": "object", "properties": {}},
            )
        with self.assertRaisesRegex(ValueError, "OUTPUT_BOUND"):
            flow.openai_body([], {"type": "object", "properties": {}}, max_tokens=8193)

    def test_openai_native_text_ignores_reasoning_but_rejects_refusal_and_incomplete(
        self,
    ):
        raw = {
            "status": "completed",
            "output": [
                {
                    "type": "reasoning",
                    "summary": [{"type": "summary_text", "text": "private summary"}],
                },
                {
                    "type": "message",
                    "role": "assistant",
                    "status": "completed",
                    "content": [
                        {"type": "output_text", "text": "public"},
                        {"type": "reasoning_text", "text": "private"},
                        {"type": "output_text", "text": " text"},
                    ],
                },
            ],
        }
        self.assertEqual(flow.native_text(raw, "openai"), "public text")
        raw["output"][1]["content"].append(
            {"type": "refusal", "refusal": "Synthetic refusal"}
        )
        with self.assertRaisesRegex(ValueError, "REFUSAL"):
            flow.native_text(raw, "openai")
        raw["status"] = "incomplete"
        with self.assertRaisesRegex(ValueError, "INCOMPLETE"):
            flow.native_text(raw, "openai")

    def test_openai_api_execution_has_snapshot_native_provenance_and_recovery(self):
        from unittest.mock import patch
        import transcription_stage_transport as transport
        import sqlite3
        import hashlib
        from contextlib import closing

        packet = copy.deepcopy(self.packet)
        packet["response_profile"] = "strict-json-v2"
        packet["packet_sha256"] = flow.digest(
            {k: v for k, v in packet.items() if k != "packet_sha256"}
        )
        envelope = self.envelope(packet, copy.deepcopy(self.solver["result"]))
        raw = {
            "id": "resp_fixture",
            "model": "gpt-6-luna-2026-10-01",
            "status": "completed",
            "service_tier": "default",
            "usage": {
                "input_tokens": 100,
                "output_tokens": 200,
                "input_tokens_details": {"cached_tokens": 50},
                "output_tokens_details": {"reasoning_tokens": 40},
                "total_tokens": 300,
            },
            "output": [
                {"type": "reasoning", "summary": [{"text": "not public"}]},
                {
                    "type": "message",
                    "role": "assistant",
                    "status": "completed",
                    "content": [{"type": "output_text", "text": json.dumps(envelope)}],
                },
            ],
        }
        ledger = self.root / "openai-fixture-ledger.sqlite"
        flow.p.Ledger(ledger).db.close()
        credential = self.root / "synthetic-openai.env"
        credential.write_text("OPENAI_API_KEY=fake-fixture-only\n")
        with patch.object(
            transport, "send", return_value=json.dumps(raw).encode()
        ) as send:
            artifact = flow.run_api(
                packet,
                self.archive,
                self.root,
                ledger,
                "native-openai",
                credential,
                transport.OPENAI_POLICY,
            )
            self.assertEqual(send.call_count, 1)
        self.assertEqual(artifact["output"], envelope)
        self.assertTrue(flow.verified_api_execution(artifact))
        descriptor = flow.read(artifact["execution"]["evidence"]["request_path"])
        self.assertEqual(descriptor["provider"], "openai")
        self.assertEqual(
            descriptor["body"]["text"]["format"]["schema"]["properties"][
                "packet_sha256"
            ]["enum"],
            [packet["packet_sha256"]],
        )
        with patch.object(
            transport, "send", side_effect=AssertionError("no resend")
        ), patch.object(
            transport, "_key", side_effect=AssertionError("no credentials")
        ):
            recovered = flow.run_api(
                packet,
                self.archive,
                self.root,
                ledger,
                "native-openai",
                None,
                transport.OPENAI_POLICY,
                recover=True,
            )
        self.assertEqual(recovered, artifact)
        altered = copy.deepcopy(raw)
        altered["model"] = "gpt-6-luna-pro"
        encoded = json.dumps(altered).encode()
        sha = hashlib.sha256(encoded).hexdigest()
        with closing(sqlite3.connect(ledger)) as db:
            db.execute("update responses set raw=?,sha=?", (encoded, sha))
            db.execute("update attempts set response_sha=?", (sha,))
            db.commit()
        bad = copy.deepcopy(artifact)
        bad["execution"]["evidence"]["response_sha256"] = sha
        self.assertFalse(flow.verified_api_execution(bad))

    def test_openai_multiple_choice_is_blocked_before_request_construction(self):
        import transcription_stage_transport as transport

        packet = copy.deepcopy(self.packet)
        packet["inputs"]["question"]["options"] = [
            {"label": x, "body_markdown": "Fixture"} for x in "ABCD"
        ]
        with self.assertRaisesRegex(
            ValueError, "MULTIPLE_CHOICE_SCHEMA_NOT_INTEGRATED"
        ):
            flow.request_descriptor(packet, transport.OPENAI_POLICY)

    def test_gemini_api_execution_has_native_provenance(self):
        from unittest.mock import patch
        import transcription_pilot as pilot
        import transcription_stage_transport as transport

        packet = copy.deepcopy(self.packet)
        packet["response_profile"] = "strict-json-v2"
        packet["packet_sha256"] = flow.digest(
            {k: v for k, v in packet.items() if k != "packet_sha256"}
        )
        envelope = copy.deepcopy(self.solver)
        for name in ("schema_version", "stage", "question_id", "packet_sha256"):
            envelope[name] = packet[name]
        ledger = self.root / "native-budget.sqlite"
        pilot.Ledger(ledger).db.close()
        credential = self.root / "gemini.env"
        credential.write_text("GEMINI_API_KEY=fake-fixture-key\n")
        raw = {
            "modelVersion": "gemini-3.8-flash-001",
            "responseId": "synthetic-native-id",
            "usageMetadata": {
                "promptTokenCount": 100,
                "candidatesTokenCount": 200,
                "thoughtsTokenCount": 10,
                "totalTokenCount": 310,
            },
            "candidates": [
                {
                    "finishReason": "STOP",
                    "content": {"parts": [{"text": json.dumps(envelope)}]},
                }
            ],
        }
        with patch.object(transport, "send", return_value=json.dumps(raw).encode()):
            artifact = flow.run_api(
                packet,
                self.archive,
                self.root,
                ledger,
                "native-gemini",
                credential,
                transport.GEMINI_POLICY,
            )
        self.assertTrue(flow.verified_api_execution(artifact))
        descriptor = flow.read(artifact["execution"]["evidence"]["request_path"])
        self.assertEqual(descriptor["provider"], "gemini")
        self.assertEqual(
            descriptor["body"]["generationConfig"]["responseJsonSchema"]["properties"][
                "packet_sha256"
            ]["enum"],
            [packet["packet_sha256"]],
        )

    def test_structured_output_profile_is_explicit_and_keeps_binding_checks(self):
        packet = copy.deepcopy(self.packet)
        self.assertNotIn("response_profile", packet)
        packet["response_profile"] = "strict-json-v1"
        packet["packet_sha256"] = flow.digest(
            {k: v for k, v in packet.items() if k != "packet_sha256"}
        )
        flow.current_packet(packet, self.archive)
        schema = flow.structured_response_schema(packet)
        self.assertFalse(schema["additionalProperties"])
        self.assertEqual(
            set(schema["required"]),
            {"schema_version", "stage", "question_id", "packet_sha256", "result"},
        )
        bad = copy.deepcopy(self.solver)
        bad["packet_sha256"] = "wrong"
        with self.assertRaisesRegex(ValueError, "BINDING"):
            flow.validate_result(packet, self.archive, bad)
        packet["response_profile"] = "arbitrary-provider-setting"
        with self.assertRaisesRegex(ValueError, "UNKNOWN_RESPONSE_PROFILE"):
            flow.current_packet(packet, self.archive)

    def test_immutable_direct_results(self):
        self.collect_solver()
        self.collect_solver()  # exact idempotent replay
        other = copy.deepcopy(self.solver)
        other["result"]["answer"] = "E"
        with self.assertRaisesRegex(ValueError, "IMMUTABLE"):
            flow.collect(self.packet, self.archive, other, self.root, "author-one")

    def test_v1_and_unprofiled_request_hashes_remain_frozen(self):
        # Hashes captured from the actual v1 implementation before adding v2.
        packet = {
            "schema_version": "test-v1",
            "stage": "solution_review",
            "question_id": "fixture:q1",
            "packet_sha256": "a" * 64,
            "inputs": {},
            "prompt": "Frozen rubric fixture.",
            "response_profile": "strict-json-v1",
        }
        policy = {"model": "claude-sonnet-5-5", "max_output_tokens": 6000}
        body = flow.request_descriptor(packet, policy)["body"]
        self.assertNotIn("system", body)
        self.assertEqual(
            flow.p.digest(body),
            "729127fc572bdecbb7d6761e092e789f43aaa3fb54ce26b515acca365dfa8a41",
        )
        packet.pop("response_profile")
        body = flow.request_descriptor(packet, policy)["body"]
        self.assertNotIn("output_config", body)
        self.assertEqual(
            flow.p.digest(body),
            "cddc8e053b76b830fa644b92cef14c3fa0a6e5b3739c9441c30c114ffbd6eb97",
        )

    def test_v2_pins_identity_and_ce_answers_without_solver_rubric_system(self):
        packet = copy.deepcopy(self.packet)
        packet["response_profile"] = "strict-json-v2"
        packet["packet_sha256"] = flow.digest(
            {k: v for k, v in packet.items() if k != "packet_sha256"}
        )
        flow.current_packet(packet, self.archive)
        schema = flow.structured_response_schema(packet)
        for field in ("schema_version", "stage", "question_id", "packet_sha256"):
            self.assertEqual(
                schema["properties"][field], {"type": "string", "const": packet[field]}
            )
        self.assertEqual(
            schema["properties"]["result"]["properties"]["answer"]["enum"],
            ["C", "E", "undetermined"],
        )
        body = flow.request_descriptor(
            packet, {"model": "claude-sonnet-5-5", "max_output_tokens": 6000}
        )["body"]
        self.assertEqual(body["output_config"]["format"]["schema"], schema)
        self.assertNotIn("system", body)
        bad = self.envelope(packet, copy.deepcopy(self.solver["result"]))
        bad["packet_sha256"] = "wrong"
        with self.assertRaisesRegex(ValueError, "BINDING"):
            flow.validate_result(packet, self.archive, bad)

    def test_v2_mc_answer_enum_uses_only_original_option_labels(self):
        packet = copy.deepcopy(self.packet)
        packet["response_profile"] = "strict-json-v2"
        packet["inputs"]["question"]["options"] = [
            {"label": label, "body_markdown": "Fixture"} for label in "ABCD"
        ]
        schema = flow.structured_response_schema(packet)
        self.assertEqual(
            schema["properties"]["result"]["properties"]["answer"]["enum"],
            list("ABCD") + ["undetermined"],
        )

    def test_v2_review_rubric_directive_does_not_rewrite_contradictory_response(self):
        packet, old = self.review()
        packet["response_profile"] = "strict-json-v2"
        packet["packet_sha256"] = flow.digest(
            {k: v for k, v in packet.items() if k != "packet_sha256"}
        )
        flow.current_packet(packet, self.archive)
        body = flow.request_descriptor(
            packet, {"model": "claude-sonnet-5-5", "max_output_tokens": 6000}
        )["body"]
        self.assertEqual(body["system"], flow.STRICT_JSON_V2_SYSTEM)
        self.assertIn("if ANY check verdict is fail", body["system"])
        result = body["output_config"]["format"]["schema"]["properties"]["result"]
        self.assertEqual(
            result["properties"]["verdict"]["enum"], ["pass", "fail", "uncertain"]
        )
        for check in result["properties"]["checks"]["properties"].values():
            self.assertEqual(
                check["properties"]["verdict"]["enum"], ["pass", "fail", "uncertain"]
            )
        response = self.envelope(packet, old["result"])
        response["result"]["verdict"] = "uncertain"
        response["result"]["checks"]["answer_consistency"]["verdict"] = "fail"
        before = copy.deepcopy(response)
        with self.assertRaisesRegex(ValueError, "CONTRADICTORY"):
            flow.validate_result(packet, self.archive, response)
        self.assertEqual(response, before)

    def test_v2_diagnostic_uses_the_same_aggregation_contract(self):
        packet = {
            "stage": "solution_diagnostic",
            "schema_version": "test",
            "question_id": "fixture:q1",
            "packet_sha256": "b" * 64,
            "inputs": {},
            "prompt": "Diagnostic fixture",
            "response_profile": "strict-json-v2",
        }
        body = flow.request_descriptor(
            packet, {"model": "claude-sonnet-5-5", "max_output_tokens": 6000}
        )["body"]
        self.assertEqual(body["system"], flow.STRICT_JSON_V2_SYSTEM)
        self.assertEqual(
            body["output_config"]["format"]["schema"]["properties"]["stage"]["const"],
            "solution_diagnostic",
        )

    def test_existing_artifact_tampering_is_not_current(self):
        self.collect_solver()
        file = next((self.root / "results").glob("*.json"))
        value = flow.read(file)
        value["output"]["result"]["answer"] = "E"
        file.write_text(json.dumps(value))
        self.assertEqual(flow.artifacts(self.root, self.archive, "blind_solver"), {})


if __name__ == "__main__":
    unittest.main()
