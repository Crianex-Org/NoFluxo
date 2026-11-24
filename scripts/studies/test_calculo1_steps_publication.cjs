"use strict";
// Integration guards against local reviewed-course scratch ONLY. Synthetic receipts are never semantic review.
const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  crypto = require("node:crypto"),
  path = require("node:path");
const P = require("./publish_calculo1_steps.cjs"),
  { Client } = require(
    path.resolve(__dirname, "../../backend/node_modules/pg"),
  );
const url = process.env.CALCULO_DATABASE_URL;
P.target(url, false);
test("correct-solution-only SQL publication guards", async (t) => {
  const c = new Client({ connectionString: url });
  await c.connect();
  await c.query("ALTER ROLE study_learner LOGIN PASSWORD 'prototype-only'");
  let stored;
  async function artifact(body) {
    const text = JSON.stringify(body),
      hash = P.sha(text);
    await c.query(
      "INSERT INTO study.university_review_artifacts VALUES($1,$2,$3)",
      [hash, "SYNTHETIC-LOCAL-GUARD-TEST.json", text],
    );
    return hash;
  }
  async function fixture(mutate = () => {}) {
    const old = (
        await c.query(
          "SELECT r.* FROM study.resolve_adoptions($1) a JOIN study.content_revisions r ON r.id=a.revision_id WHERE r.kind='question' ORDER BY r.id LIMIT 1",
          [P.BASE],
        )
      ).rows[0],
      id = crypto.randomUUID(),
      payload = {
        ...old.payload,
        explanation:
          "## Synthetic local guard fixture\n\n" +
          old.payload.explanation +
          "\n\n:::concept Local fixture\nThis is not reviewed course content.\n:::\n\n---\n\n## Final\n\nLocal validation fixture only.",
      };
    await c.query(
      "INSERT INTO study.content_revisions(id,item_id,kind,revision_no,payload,family_id,author_label,generation_metadata) VALUES($1,$2,$3,$4,$5,$6,$7,$8)",
      [
        id,
        old.item_id,
        old.kind,
        (
          await c.query(
            "SELECT max(revision_no)+1 n FROM study.content_revisions WHERE item_id=$1",
            [old.item_id],
          )
        ).rows[0].n,
        payload,
        old.family_id,
        old.author_label,
        old.generation_metadata,
      ],
    );
    await c.query(
      "INSERT INTO study.content_alignments SELECT $1,topic_revision_id,role,objective_keys FROM study.content_alignments WHERE content_revision_id=$2",
      [id, old.id],
    );
    await c.query(
      "INSERT INTO study.content_sources SELECT $1,source_revision_id,locator FROM study.content_sources WHERE content_revision_id=$2",
      [id, old.id],
    );
    const bank = {
      author: "synthetic-fixture-author",
      questions: Array.from({ length: 30 }, (_, i) => ({
        key: "FIXTURE-" + i,
        item_id: old.item_id,
        previous_revision_id: old.id,
        revision_id: i === 0 ? id : crypto.randomUUID(),
        payload,
      })),
    };
    const quality = {
      schema: "calculo-correct-steps-quality-v1",
      reviewer: "independent-synthetic-fixture-reviewer",
      unresolved: [],
      questions: bank.questions.map((q) => ({
        key: q.key,
        revision_id: q.revision_id,
        decision: "pass",
        explanation_ok: true,
        full_manual_review: true,
        independent_answer: payload.correct_option_id,
        checks: {
          mathematics: "pass",
          conditions: "pass",
          transitions: "pass",
          concept: "pass",
          pedagogy: "pass",
          tex: "pass",
        },
        issues: [],
        explanation_sha256: P.sha(payload.explanation),
      })),
    };
    const proof = (
      await c.query(
        "SELECT study.content_review_hash($1) h,study.content_review_manifest($1) doc",
        [id],
      )
    ).rows[0];
    const packet = {
      base_release_id: P.BASE,
      mapping: { subject_id: P.SUBJECT },
      content: bank.questions.map((q) => ({
        revision_id: q.revision_id,
        previous_revision_id: old.id,
        review_hash: proof.h,
        review_doc: proof.doc,
      })),
    };
    const report = {
      profile: "universidade-matematica-v1",
      stage: "correct-explanation-production-mapping-review",
      unresolved: [],
      items: bank.questions.map((q) => ({
        revision_id: q.revision_id,
        review_hash: proof.h,
        decision: "pass",
        mapping_ok: true,
        explanation_ok: true,
        issues: [],
      })),
    };
    const state = { id, old, payload, bank, quality, packet, report, c };
    await mutate(state);
    const bh = await artifact(bank);
    quality.bank_sha256 = bh;
    const qh = await artifact(quality),
      ph = await artifact(packet);
    report.packet_sha256 = ph;
    const rh = await artifact(report);
    return [id, old.id, P.BASE, rh, bh, qh];
  }
  async function txn(fn) {
    await c.query("BEGIN");
    try {
      return await fn();
    } finally {
      await c.query("ROLLBACK");
    }
  }
  try {
    await t.test(
      "scratch starts with reviewed complete base and legacy hash fallback",
      async () => {
        assert.match(
          (await c.query("SHOW server_version")).rows[0].server_version,
          /^15\.8/,
        );
        assert.equal(
          (
            await c.query(
              "SELECT study.university_release_is_reviewed($1) ok",
              [P.BASE],
            )
          ).rows[0].ok,
          true,
        );
        assert.equal(
          (
            await c.query(
              "SELECT count(*)::int n FROM study.resolve_adoptions($1) a JOIN study.content_revisions r ON r.id=a.revision_id WHERE study.learning_payload_hash(r.id) IS DISTINCT FROM r.payload_hash",
              [P.BASE],
            )
          ).rows[0].n,
          0,
        );
      },
    );
    await t.test(
      "bound synthetic review reaches receipt, then rolls back",
      () =>
        txn(async () => {
          const args = await fixture();
          const r = (
            await c.query(
              "SELECT study.record_correct_solution_validation($1,$2,$3,$4,$5,$6) id",
              args,
            )
          ).rows[0];
          assert.ok(r.id);
          stored = args[0];
          assert.equal(
            (
              await c.query(
                "SELECT study.learning_payload_hash(id) IS NULL ok FROM study.content_revisions WHERE id=$1",
                [args[0]],
              )
            ).rows[0].ok,
            true,
          );
        }),
    );
    for (const [label, mutate] of [
      [
        "changed correct answer",
        async (d) => {
          await c.query(
            "UPDATE study.content_revisions SET payload=jsonb_set(payload,'{correct_option_id}',to_jsonb(CASE WHEN payload->>'correct_option_id'='A' THEN 'B' ELSE 'A' END)) WHERE id=$1",
            [d.id],
          );
        },
      ],
      [
        "changed stem",
        async (d) => {
          await c.query(
            "UPDATE study.content_revisions SET payload=jsonb_set(payload,'{stem}','\"Changed\"') WHERE id=$1",
            [d.id],
          );
        },
      ],
      [
        "changed wrong-option feedback",
        async (d) => {
          await c.query(
            "UPDATE study.content_revisions SET payload=jsonb_set(payload,'{distractor_explanations}','{}') WHERE id=$1",
            [d.id],
          );
        },
      ],
      [
        "changed topic dependencies",
        async (d) => {
          await c.query(
            "DELETE FROM study.content_alignments WHERE content_revision_id=$1",
            [d.id],
          );
        },
      ],
      [
        "changed source dependencies",
        async (d) => {
          await c.query(
            "DELETE FROM study.content_sources WHERE content_revision_id=$1",
            [d.id],
          );
        },
      ],
      [
        "self-review",
        (d) => {
          d.quality.reviewer = d.bank.author;
        },
      ],
      [
        "missing manual review",
        (d) => {
          delete d.quality.questions[0].full_manual_review;
        },
      ],
      [
        "wrong independent answer",
        (d) => {
          d.quality.questions[0].independent_answer =
            d.payload.correct_option_id === "A" ? "B" : "A";
        },
      ],
      [
        "failed mathematics check",
        (d) => {
          d.quality.questions[0].checks.mathematics = "fail";
        },
      ],
      [
        "missing TeX check",
        (d) => {
          delete d.quality.questions[0].checks.tex;
        },
      ],
      [
        "duplicate quality key",
        (d) => {
          d.quality.questions[29].key = d.quality.questions[0].key;
        },
      ],
      [
        "duplicate quality revision",
        (d) => {
          d.quality.questions[29].revision_id =
            d.quality.questions[0].revision_id;
        },
      ],
      [
        "wrong explanation digest",
        (d) => {
          d.quality.questions[0].explanation_sha256 = "0".repeat(64);
        },
      ],
      [
        "open quality issue",
        (d) => {
          d.quality.unresolved = ["Still open"];
        },
      ],
      [
        "failed quality decision",
        (d) => {
          d.quality.questions[0].decision = "fail";
        },
      ],
      [
        "mapping review hash drift",
        (d) => {
          d.report.items[0].review_hash = "0".repeat(64);
        },
      ],
      [
        "duplicate mapping review revision",
        (d) => {
          d.report.items[29].revision_id = d.report.items[0].revision_id;
        },
      ],
      [
        "wrong previous revision in packet",
        (d) => {
          d.packet.content[0].previous_revision_id = crypto.randomUUID();
        },
      ],
    ])
      await t.test("rejects " + label, () =>
        txn(async () => {
          const args = await fixture(mutate);
          await assert.rejects(() =>
            c.query(
              "SELECT study.record_correct_solution_validation($1,$2,$3,$4,$5,$6)",
              args,
            ),
          );
        }),
      );
    await t.test("fixture transaction left no new revision", async () => {
      assert.equal(
        (
          await c.query(
            "SELECT count(*)::int n FROM study.content_revisions WHERE id=$1",
            [stored],
          )
        ).rows[0].n,
        0,
      );
    });
    for (const role of ["service_role", "authenticated", "anon"])
      await t.test(
        role + " cannot inspect private receipts or execute publication",
        () =>
          txn(async () => {
            await c.query("SET LOCAL ROLE " + role);
            for (const sql of [
              "SELECT * FROM study.correct_solution_revisions",
              "SELECT * FROM study.correct_solution_publications",
              "SELECT study.record_correct_solution_validation(NULL,NULL,NULL,NULL,NULL,NULL)",
              "SELECT study.seal_correct_solution_release(NULL,NULL,NULL,NULL)",
            ]) {
              await c.query("SAVEPOINT deny");
              await assert.rejects(() => c.query(sql), /permission denied/);
              await c.query("ROLLBACK TO SAVEPOINT deny");
            }
          }),
      );
    await t.test(
      "study_learner cannot inspect receipts or publish",
      async () => {
        const scoped = new Client({
          connectionString: url.replace(
            "postgres:postgres@",
            "study_learner:prototype-only@",
          ),
        });
        await scoped.connect();
        try {
          for (const sql of [
            "SELECT * FROM study.correct_solution_revisions",
            "SELECT * FROM study.correct_solution_publications",
            "SELECT study.record_correct_solution_validation(NULL,NULL,NULL,NULL,NULL,NULL)",
            "SELECT study.seal_correct_solution_release(NULL,NULL,NULL,NULL)",
          ])
            await assert.rejects(() => scoped.query(sql), /permission denied/);
        } finally {
          await scoped.end();
        }
      },
    );
    await t.test(
      "only learner can execute public evidence helper",
      async () => {
        for (const role of ["anon", "authenticated", "service_role"])
          assert.equal(
            (
              await c.query(
                "SELECT has_function_privilege($1,'study.learning_payload_hash(uuid)','EXECUTE') ok",
                [role],
              )
            ).rows[0].ok,
            false,
          );
        assert.equal(
          (
            await c.query(
              "SELECT has_function_privilege('study_learner','study.learning_payload_hash(uuid)','EXECUTE') ok",
            )
          ).rows[0].ok,
          true,
        );
        assert.equal(
          (
            await c.query(
              "SELECT has_function_privilege('study_learner','study._university_release_is_reviewed_pre_steps(uuid)','EXECUTE') ok",
            )
          ).rows[0].ok,
          false,
        );
      },
    );
  } finally {
    await c.end();
  }
});

test("publisher root and database targets fail closed before reading or connecting", async () => {
  await assert.rejects(
    () => P.main("prepare", "/private/tmp/not-the-frozen-package"),
    /VERIFIER_PACKAGE_ROOT_MISMATCH/,
  );
  for (const bad of [
    "postgresql://postgres:postgres@localhost:58443/study_scratch_calculo_steps",
    "postgresql://postgres:postgres@127.0.0.1:58422/postgres",
    "postgresql://postgres:postgres@127.0.0.1:58443/study_scratch_calculo_steps?sslmode=disable",
  ])
    assert.throws(() => P.target(bad, false));
  assert.throws(
    () =>
      P.target(
        "postgresql://postgres:postgres@127.0.0.1:58443/study_scratch_calculo_steps",
        true,
      ),
    /PRODUCTION_TARGET_MISMATCH/,
  );
});
