"""Independent adversarial regressions. Entirely offline; Node SDK and fs mocked.
Secure-behavior assertions deliberately fail while the reviewed holes remain.
"""

import copy
import hashlib
import json
from pathlib import Path
import subprocess
import shutil
import tempfile
import unittest
from unittest import mock
import build_cgu_benchmark_review as build
import assemble_cgu_benchmark_batches as assemble
import test_cgu_benchmark_review as existing_tests


def put(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data))


class IndependentContracts(unittest.TestCase):
    def setUp(self):
        self.f = existing_tests.ReviewContracts()
        self.f.setUp()
        self.record = self.f.freeze()
        self.packet = build.make_packet(
            [self.record], self.f.topic, {"r1": self.f.original}
        )
        self.blind = {
            "items": [
                {
                    "original_revision_id": "r1",
                    "final_payload_sha256": self.record["final_payload_sha256"],
                    "answer": True,
                    "reasoning": "A bounded concurrency limit constrains simultaneous work.",
                    "ambiguity": False,
                }
            ]
        }
        self.quality = {
            "items": [
                {
                    "original_revision_id": "r1",
                    "final_payload_sha256": self.record["final_payload_sha256"],
                    "reviewed_record_sha256": build.digest(self.record),
                    "verdict": "pass",
                    "scores": self.f.record["candidate_scores"],
                    "objective_alignment_check": True,
                    "reference_mode_check": True,
                }
            ]
        }

    def test_valid_hash_pinned_fixture_passes(self):
        self.assertEqual(
            set(
                assemble.gate_quality(
                    self.packet, {"records": [self.record]}, self.blind, self.quality
                )
            ),
            {"r1"},
        )

    def test_quality_cannot_omit_requested_packet_and_record_hashes(self):
        with self.assertRaises(ValueError):
            assemble.gate_quality(
                self.packet,
                {"records": [self.record]},
                self.blind,
                self.quality,
                {
                    "reviewed_blind_sha256": "required-blind",
                    "reviewed_unblind_sha256": "required-unblind",
                },
            )

    def test_changed_candidate_cannot_reuse_old_answer_hidden_solve(self):
        changed = copy.deepcopy(self.record)
        changed["payload"][
            "stem"
        ] = "The worker runs with an entirely different transaction scenario."
        changed["final_payload_sha256"] = build.digest(changed["payload"])
        quality = copy.deepcopy(self.quality)
        quality["items"][0].update(
            final_payload_sha256=changed["final_payload_sha256"],
            reviewed_record_sha256=build.digest(changed),
        )
        with self.assertRaises(ValueError):
            assemble.gate_quality(
                self.packet, {"records": [changed]}, self.blind, quality
            )

    def test_original_must_assess_declared_topic(self):
        original = copy.deepcopy(self.f.original)
        original["alignments"][0]["topic_revision_id"] = "foreign-topic"
        with self.assertRaises(ValueError):
            build.freeze_record(self.f.record, original, self.f.topic, {})

    def test_quality_check_must_not_accept_truthy_negative_strings(self):
        quality = copy.deepcopy(self.quality)
        quality["items"][0].update(
            objective_alignment_check="not checked", reference_mode_check="failed"
        )
        with self.assertRaises(ValueError):
            assemble.gate_quality(
                self.packet, {"records": [self.record]}, self.blind, quality
            )

    def test_builder_rejects_one_of_twenty_topic_records(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            topic = dict(self.f.topic, title="Concurrency")
            originals = []
            for i in range(20):
                q = copy.deepcopy(self.f.original)
                q.update(
                    revision_id="r1" if i == 0 else "r" + str(i + 1),
                    item_id="i" + str(i + 1),
                )
                originals.append(q)
            context = {"topics": [topic], "bank": originals}
            put(root / "context.json", context)
            put(
                root / "canonical.json",
                {
                    "context_sha256": hashlib.sha256(
                        (root / "context.json").read_bytes()
                    ).hexdigest(),
                    "anchors": [],
                },
            )
            put(
                root / "author.json",
                {"shard": "one", "topic_revision_id": "t1", "records": [self.f.record]},
            )
            argv = [
                "build",
                "--context",
                str(root / "context.json"),
                "--canonical",
                str(root / "canonical.json"),
                "--author-topic",
                str(root / "author.json"),
                "--output",
                str(root / "packet"),
            ]
            with mock.patch("sys.argv", argv), self.assertRaises(ValueError):
                build.main()

    def test_pending_rerun_cannot_leave_old_stageable_index(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            campaign = root / "campaign"
            out = root / "output"
            original = dict(
                self.f.original,
                generation_metadata={},
                origin="ai_generated",
                sources=[],
                placements=[],
            )
            context = {
                "bank": [original],
                "nodes": [],
                "subject_id": "subject",
                "release_id": "head",
            }
            put(root / "context.json", context)
            put(
                campaign / "canonical-anchors.json",
                {
                    "context_sha256": hashlib.sha256(
                        (root / "context.json").read_bytes()
                    ).hexdigest()
                },
            )
            put(
                campaign / "PLAN.json",
                {
                    "shards": {"one": {"topics": 1, "questions": 1}},
                    "expected_questions": 1,
                },
            )
            put(
                campaign / "one-input.json",
                {"topic_groups": [{"questions": [original]}]},
            )
            packet_dir = campaign / "packets" / "one" / "topic-00"
            put(packet_dir / "blind.json", self.packet)
            put(packet_dir / "unblind.json", {"records": [self.record]})
            put(campaign / "reviews" / "one" / "topic-00-blind.json", self.blind)
            quality = copy.deepcopy(self.quality)
            quality["items"][0]["verdict"] = "hold"
            put(campaign / "reviews" / "one" / "topic-00-quality.json", quality)
            put(
                out / "batch-index.json",
                {"batches": [{"file": "previously-accepted.json"}]},
            )
            argv = [
                "assemble",
                "--context",
                str(root / "context.json"),
                "--campaign",
                str(campaign),
                "--output",
                str(out),
            ]
            with mock.patch("sys.argv", argv), self.assertRaises(ValueError):
                assemble.main()
            self.assertFalse(
                (out / "batch-index.json").exists(),
                "Stale index remains usable after new unresolved quality finding",
            )

    def test_conflicting_unblind_preflight_does_not_write_new_blind(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            packet_dir = root / "packet"
            put(
                root / "context.json",
                {
                    "topics": [dict(self.f.topic, title="Concurrency")],
                    "bank": [self.f.original],
                },
            )
            put(
                root / "canonical.json",
                {
                    "context_sha256": hashlib.sha256(
                        (root / "context.json").read_bytes()
                    ).hexdigest(),
                    "anchors": [],
                },
            )
            put(
                root / "author.json",
                {"shard": "one", "topic_revision_id": "t1", "records": [self.f.record]},
            )
            put(packet_dir / "unblind.json", {"records": [], "old": True})
            argv = [
                "build",
                "--context",
                str(root / "context.json"),
                "--canonical",
                str(root / "canonical.json"),
                "--author-topic",
                str(root / "author.json"),
                "--output",
                str(packet_dir),
            ]
            with mock.patch("sys.argv", argv), self.assertRaises(ValueError):
                build.main()
            self.assertFalse(
                (packet_dir / "blind.json").exists(),
                "Half-new packet written before conflicting second file rejected",
            )

    def test_reveal_proof_cannot_pin_another_checkpoint(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            with self.assertRaises(ValueError):
                assemble.verify_reveal_proof(
                    {
                        "packet_dir": str(root),
                        "blind_checkpoint": str(root / "other.json"),
                    },
                    root,
                    root / "solve.json",
                    {"records": [self.record]},
                    {},
                )

    def test_reveal_proof_cannot_substitute_record_metadata(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            proof = {
                "packet_dir": str(root),
                "blind_checkpoint": str(root / "solve.json"),
                "valid_records": 1,
                "record_hashes": {"r1": "stale"},
            }
            with self.assertRaises(ValueError):
                assemble.verify_reveal_proof(
                    proof, root, root / "solve.json", {"records": [self.record]}, {}
                )

    def test_revealed_copy_cannot_escape_review_directory_via_dotdot(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder).resolve()
            review = root / "review"
            review.mkdir()
            raw = json.dumps({"records": [self.record]}).encode()
            (root / "outside.json").write_bytes(raw)
            (review / "inside.json").write_bytes(raw)
            hashes = {"reviewed_unblind_sha256": hashlib.sha256(raw).hexdigest()}
            proof = {
                "packet_dir": str(root),
                "blind_checkpoint": str(review / "solve.json"),
                "revealed_output": str(review / "inside.json"),
                "valid_records": 1,
                "record_hashes": {"r1": build.digest(self.record)},
                **hashes,
            }
            assemble.verify_reveal_proof(
                proof, root, review / "solve.json", {"records": [self.record]}, hashes
            )
            proof["revealed_output"] = str(review / ".." / "outside.json")
            with self.assertRaises(ValueError):
                assemble.verify_reveal_proof(
                    proof,
                    root,
                    review / "solve.json",
                    {"records": [self.record]},
                    hashes,
                )


NODE_HARNESS = r"""
const fsReal = require('fs'), vm = require('vm'), path = require('path'), crypto = require('crypto');
const mode = process.argv[1];
const driver = fsReal.readFileSync(process.argv[2], 'utf8');
const dir = '/review', root = '/mock-workspace';
const hash = b => crypto.createHash('sha256').update(b).digest('hex');
const manifest = {subject_id:'subject', expected_release_id:'head', contents:[{revision_id:'rA',payload:{stem:'Frozen A'}},{revision_id:'rB',payload:{stem:'Frozen B'}}]};
const filename = 'batch-001.json'; const mem = new Map(); const calls = [], logs = [];
mem.set(dir+'/manifests/'+filename, Buffer.from(JSON.stringify(manifest)));
mem.set(dir+'/batch-index.json', Buffer.from(JSON.stringify({subject_id:'subject',expected_release_id:'head',preview_policy:'delta',batches:[{name:'batch-001',file:filename,sha256:hash(mem.get(dir+'/manifests/'+filename)),idempotency_key:'key'}]})));
if (mode === 'resume') mem.set(dir+'/staged-registry.json', Buffer.from(JSON.stringify([{name:'older',file:'older.json',batch_id:'older-id',status:'staged'}])));
if (mode === 'same-resume' || mode === 'replace-resume') mem.set(dir+'/staged-registry.json', Buffer.from(JSON.stringify([{name:'batch-001',file:filename,batch_id:'batch-id',status:'staged'}])));
const mockFS={lstatSync:()=>({isFile:()=>true,isSymbolicLink:()=>false,mode:0o100600}),readFileSync:(p,encoding)=>{p=String(p);if(!mem.has(p))throw Error('UNEXPECTED_MOCK_READ:'+p);return encoding?mem.get(p).toString(encoding):Buffer.from(mem.get(p));},existsSync:p=>mem.has(String(p)),mkdirSync:()=>{},writeFileSync:(p,b)=>mem.set(String(p),Buffer.isBuffer(b)?Buffer.from(b):Buffer.from(b)),renameSync:(a,b)=>{mem.set(String(b),mem.get(String(a)));mem.delete(String(a));}};
let stagedManifest, inventoryReads = 0, currentVersion = 1;
if(mode==='same-resume'||mode==='replace-resume'){stagedManifest=JSON.parse(JSON.stringify(manifest));if(mode==='replace-resume')stagedManifest.contents[0].payload.stem='Older approved revision';}
const excerpt='Source grounding'; const source={checksum_kind:'excerpt_utf8_sha256',excerpt,checksum:hash(Buffer.from(excerpt))};
class MockClient{async connect(){} async close(){} async callTool({name,arguments:args}){calls.push({name,args});let result;
 if(name==='studies_inventory'){inventoryReads++;if(inventoryReads===1&&mode==='mutation'){const changed=JSON.parse(JSON.stringify(manifest));changed.contents[0].payload.stem='Changed after preflight';mem.set(dir+'/manifests/'+filename,Buffer.from(JSON.stringify(changed)));}result={release_id:'head',total:3900};}
 else if(name==='studies_stage_batch'){stagedManifest=args.manifest;result={id:'batch-id',version:currentVersion,manifest_hash:'hash'};}
 else if(name==='studies_replace_batch'){if(args.expected_version!==currentVersion)throw Error('STALE_MOCK_VERSION');stagedManifest=args.manifest;currentVersion++;result={id:'batch-id',version:currentVersion,manifest_hash:'new-hash'};}
 else if(name==='studies_recover_batch'){const recoveredManifest=JSON.parse(JSON.stringify(stagedManifest));if(mode==='wrong-recovered')recoveredManifest.contents[0].payload.stem='Different recovered body';result={id:'batch-id',version:currentVersion,manifest:recoveredManifest,status:'staged',receipt_id:null,validation_jobs:[]};}
 else if(name==='studies_preview_batch'){const ids=mode==='duplicates'?['rA','rA']:['rA','rB'];result={changed_revision_ids:ids,validation_revision_ids:mode==='foreign-validation'?['foreignA','foreignB']:ids,content:ids.map(revision_id=>({revision_id,payload:mode==='wrong-preview'?{stem:'Unreviewed preview body'}:stagedManifest.contents.find(x=>x.revision_id===revision_id).payload,validation_mode:'pending_batch',sources:[source]})),grounding:{}};}
 else throw Error('UNEXPECTED_MOCK_TOOL:'+name);
 return {content:[{text:JSON.stringify(result)}]};}}
class MockTransport{constructor(){}}
const fakeProcess={env:{STUDY_WORKTREE:root,HOME:'/mock-home'},argv:['node','driver',dir],execPath:process.execPath,exitCode:0};
const sandbox={require:n=>n==='fs'?mockFS:n==='path'?path:n==='crypto'?crypto:n.endsWith('/client/index.js')?{Client:MockClient}:n.endsWith('/client/stdio.js')?{StdioClientTransport:MockTransport}:(()=>{throw Error('UNEXPECTED_MOCK_REQUIRE:'+n)})(),process:fakeProcess,Buffer,console:{log:x=>logs.push(x),error:x=>logs.push(x)},__dirname:'/private/tmp'};
(async()=>{await vm.runInNewContext(driver,sandbox);process.stdout.write(JSON.stringify({exitCode:fakeProcess.exitCode,calls,logs,registry:mem.has(dir+'/staged-registry.json')?JSON.parse(mem.get(dir+'/staged-registry.json')):null,verification:mem.has(dir+'/STAGING-VERIFICATION.json')}));})().catch(e=>{process.stderr.write(e.stack);process.exitCode=1;});
"""


class MockedStageContracts(unittest.TestCase):
    def run_mock(self, mode):
        completed = subprocess.run(
            [
                shutil.which("node") or "node",
                "-e",
                NODE_HARNESS,
                mode,
                str(Path(__file__).with_name("stage_past_exam_review.cjs")),
            ],
            check=True,
            text=True,
            capture_output=True,
            timeout=10,
        )
        return json.loads(completed.stdout)

    def test_duplicate_changed_ids_cannot_hide_missing_revision(self):
        result = self.run_mock("duplicates")
        self.assertNotEqual(result["exitCode"], 0, result)

    def test_foreign_validation_ids_cannot_pass_by_count(self):
        result = self.run_mock("foreign-validation")
        self.assertNotEqual(result["exitCode"], 0, result)

    def test_manifest_mutation_after_preflight_never_stages(self):
        result = self.run_mock("mutation")
        self.assertFalse(
            any(x["name"] == "studies_stage_batch" for x in result["calls"]), result
        )

    def test_recovered_manifest_must_match_checked_stage_body(self):
        result = self.run_mock("wrong-recovered")
        self.assertNotEqual(result["exitCode"], 0, result)
        self.assertFalse(result["verification"], result)

    def test_preview_payload_must_match_reviewed_candidate(self):
        result = self.run_mock("wrong-preview")
        self.assertNotEqual(result["exitCode"], 0, result)
        self.assertFalse(result["verification"], result)

    def test_same_batch_resume_recovers_without_new_stage_or_replace(self):
        result = self.run_mock("same-resume")
        self.assertEqual(result["exitCode"], 0, result)
        self.assertTrue(result["verification"], result)
        self.assertFalse(
            any(
                x["name"] in {"studies_stage_batch", "studies_replace_batch"}
                for x in result["calls"]
            ),
            result,
        )
        self.assertEqual(result["registry"][0]["batch_id"], "batch-id")

    def test_changed_batch_resume_replaces_exact_recovered_version(self):
        result = self.run_mock("replace-resume")
        self.assertEqual(result["exitCode"], 0, result)
        replaced = [x for x in result["calls"] if x["name"] == "studies_replace_batch"]
        self.assertEqual(len(replaced), 1, result)
        self.assertEqual(replaced[0]["args"]["expected_version"], 1)
        self.assertEqual(
            replaced[0]["args"]["manifest"]["contents"][0]["payload"]["stem"],
            "Frozen A",
        )
        self.assertFalse(
            any(x["name"] == "studies_stage_batch" for x in result["calls"]), result
        )
        self.assertEqual(result["registry"][0]["version"], 2)
        self.assertTrue(result["verification"], result)

    def test_resume_preserves_prior_different_batch_registry(self):
        result = self.run_mock("resume")
        self.assertEqual(result["exitCode"], 0, result)
        self.assertEqual(
            {x["file"] for x in result["registry"]}, {"older.json", "batch-001.json"}
        )
        self.assertFalse(
            any(
                x["name"] in {"studies_validate_batch", "studies_publish_batch"}
                for x in result["calls"]
            )
        )


if __name__ == "__main__":
    unittest.main()
