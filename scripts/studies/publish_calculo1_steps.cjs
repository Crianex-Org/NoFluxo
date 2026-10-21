"use strict";
/** Guarded correct-solution-only release. prepare and dry-run ALWAYS roll back. */
const fs = require("node:fs"),
  path = require("node:path"),
  crypto = require("node:crypto"),
  cp = require("node:child_process");
const repo = path.resolve(__dirname, "../..");
const SUBJECT = "44815c19-4568-5fee-93fb-29c85b9129d7",
  BASE = "e2118501-0e6e-5f98-9954-4181e812170f";
const sha = (x) => crypto.createHash("sha256").update(x).digest("hex");
function guard(ok, code) {
  if (!ok) throw new Error(code);
}
function json(file) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}
function confined(root, name) {
  guard(
    typeof name === "string" &&
      !path.isAbsolute(name) &&
      !name.split("/").includes(".."),
    "UNSAFE_ARTIFACT_PATH",
  );
  const p = path.resolve(root, name);
  guard(
    p.startsWith(path.resolve(root) + path.sep) &&
      fs.realpathSync(p).startsWith(fs.realpathSync(root) + path.sep) &&
      fs.lstatSync(p).isFile() &&
      !fs.lstatSync(p).isSymbolicLink(),
    "ARTIFACT_REQUIRED",
  );
  return p;
}
function target(url, production = false) {
  let u;
  try {
    u = new URL(url);
  } catch {
    throw new Error("DATABASE_URL_REQUIRED");
  }
  guard(
    ["postgres:", "postgresql:"].includes(u.protocol) &&
      !!u.password &&
      !u.search &&
      !u.hash,
    "UNSAFE_DATABASE_URL",
  );
  if (production)
    guard(
      u.hostname === "aws-0-sa-east-1.pooler.supabase.com" &&
        u.port === "5432" &&
        u.pathname === "/postgres" &&
        decodeURIComponent(u.username) === "postgres.lijmhbstgdinsukovyfl",
      "PRODUCTION_TARGET_MISMATCH",
    );
  else
    guard(
      u.hostname === "127.0.0.1" &&
        ["58443", "58461"].includes(u.port) &&
        u.pathname === "/study_scratch_calculo_steps" &&
        u.username === "postgres",
      "SCRATCH_TARGET_REQUIRED",
    );
  return u;
}
function packageData(root) {
  root = path.resolve(root);
  const indexFile = confined(root, "publication-index.json"),
    index = json(indexFile),
    frozen = new Map([[indexFile, sha(fs.readFileSync(indexFile))]]);
  guard(
    index.schema === "calculo-correct-steps-publication-v1" &&
      index.subject_id === SUBJECT &&
      index.expected_release_id === BASE &&
      /^[a-f0-9-]{36}$/.test(index.release_id) &&
      index.release_id !== BASE &&
      index.banks?.length === 34,
    "PUBLICATION_INDEX_INVALID",
  );
  const ids = new Set(),
    revisions = new Set();
  const banks = index.banks.map((entry) => {
    const file = confined(root, entry.file),
      qualityFile = confined(root, entry.quality_file),
      body = fs.readFileSync(file),
      qualityBody = fs.readFileSync(qualityFile);
    guard(
      sha(body) === entry.sha256 && sha(qualityBody) === entry.quality_sha256,
      "BANK_OR_REVIEW_HASH_CHANGED",
    );
    frozen.set(file, entry.sha256);
    frozen.set(qualityFile, entry.quality_sha256);
    const bank = JSON.parse(body),
      quality = JSON.parse(qualityBody);
    guard(
      bank.questions?.length === 30 &&
        quality.schema === "calculo-correct-steps-quality-v1" &&
        quality.bank_sha256 === entry.sha256 &&
        quality.questions?.length === 30 &&
        JSON.stringify(quality.unresolved) === "[]",
      "INDEPENDENT_QUALITY_REVIEW_REQUIRED",
    );
    guard(
      new Set(quality.questions.map((q) => q.revision_id)).size === 30,
      "DUPLICATE_QUALITY_ITEM",
    );
    for (const q of bank.questions) {
      guard(
        !ids.has(q.item_id) &&
          !revisions.has(q.revision_id) &&
          q.previous_revision_id !== q.revision_id,
        "DUPLICATE_OR_UNCHANGED_REVISION",
      );
      ids.add(q.item_id);
      revisions.add(q.revision_id);
      const f = quality.questions.filter(
        (x) => x.revision_id === q.revision_id,
      );
      guard(
        f.length === 1 &&
          f[0].key === q.key &&
          f[0].decision === "pass" &&
          f[0].explanation_ok === true &&
          JSON.stringify(f[0].issues) === "[]" &&
          f[0].explanation_sha256 === sha(q.payload.explanation) &&
          f[0].full_manual_review === true &&
          f[0].independent_answer === q.payload.correct_option_id &&
          require("node:util").isDeepStrictEqual(f[0].checks, {
            mathematics: "pass",
            conditions: "pass",
            transitions: "pass",
            concept: "pass",
            pedagogy: "pass",
            tex: "pass",
          }),
        "QUESTION_QUALITY_REVIEW_FAILED",
      );
      guard(
        typeof q.payload.explanation === "string" &&
          /^---\s*$/m.test(q.payload.explanation) &&
          /^:::concept\s+\S/m.test(q.payload.explanation),
        "STEP_AND_CONCEPT_REQUIRED",
      );
    }
    return {
      ...entry,
      bank,
      quality,
      file,
      qualityFile,
      packet: path.join(
        root,
        "production/review-packets",
        path.basename(entry.file),
      ),
      report: path.join(
        root,
        "production/review-packets",
        path.basename(entry.file, ".json") + ".review.json",
      ),
    };
  });
  guard(
    ids.size === 1020 && revisions.size === 1020,
    "QUESTION_COUNT_REQUIRED",
  );
  return { root, index, banks, frozen };
}
function unchanged(data) {
  for (const [file, hash] of data.frozen)
    guard(
      sha(fs.readFileSync(file)) === hash,
      "INPUT_CHANGED_DURING_PUBLICATION",
    );
}
async function snapshot(c) {
  const rows = (
    await c.query(
      "SELECT r.id,r.item_id,r.kind,r.payload,r.payload_hash,r.family_id,r.author_label,r.generation_metadata,r.revision_no,a.placements FROM study.resolve_adoptions($1) a JOIN study.content_revisions r ON r.id=a.revision_id ORDER BY r.item_id",
      [BASE],
    )
  ).rows;
  guard(
    rows.length === 1054 &&
      rows.filter((r) => r.kind === "question").length === 1020,
    "BASE_COVERAGE_CHANGED",
  );
  return rows;
}
async function stage(c, data) {
  await c.query("SELECT 1 FROM study.catalog_clock WHERE singleton FOR UPDATE");
  const head = (
    await c.query(
      "SELECT release_id FROM study.subject_heads WHERE subject_id=$1 FOR UPDATE",
      [SUBJECT],
    )
  ).rows[0];
  guard(head?.release_id === BASE, "EXPECTED_HEAD_CHANGED");
  guard(
    (
      await c.query("SELECT study.university_release_is_reviewed($1) ok", [
        BASE,
      ])
    ).rows[0]?.ok,
    "BASE_NOT_REVIEWED",
  );
  const old = await snapshot(c),
    byId = new Map(old.map((q) => [q.item_id, q]));
  await c.query(
    "INSERT INTO study.curriculum_releases(id,subject_id,revision_no,title) SELECT $1,subject_id,revision_no+1,title FROM study.curriculum_releases WHERE id=$2",
    [data.index.release_id, BASE],
  );
  // Parents precede their children through the existing immutable hierarchy.
  const nodes = (
    await c.query(
      "WITH RECURSIVE ordered AS(SELECT n.*,0 depth FROM study.curriculum_nodes n WHERE release_id=$1 AND parent_id IS NULL UNION ALL SELECT n.*,o.depth+1 FROM study.curriculum_nodes n JOIN ordered o ON n.parent_id=o.id AND n.release_id=o.release_id) SELECT * FROM ordered ORDER BY depth,id",
      [BASE],
    )
  ).rows;
  for (const depth of [...new Set(nodes.map((n) => n.depth))]) {
    const level = nodes.filter((n) => n.depth === depth);
    await c.query(
      `INSERT INTO study.curriculum_nodes(release_id,id,parent_id,title,position,topic_revision_id)
      SELECT $1,id,parent_id,title,position,topic_revision_id FROM jsonb_to_recordset($2::jsonb)
      AS n(id uuid,parent_id uuid,title text,position integer,topic_revision_id uuid)`,
      [data.index.release_id, JSON.stringify(level)],
    );
  }
  await c.query(
    "INSERT INTO study.curriculum_prerequisites(release_id,node_id,required_node_id,rationale) SELECT $1,node_id,required_node_id,rationale FROM study.curriculum_prerequisites WHERE release_id=$2",
    [data.index.release_id, BASE],
  );
  await c.query("SELECT study.publish_curriculum_release($1)", [
    data.index.release_id,
  ]);
  await c.query("SELECT study.initialize_adoption_release($1,$2)", [
    data.index.release_id,
    BASE,
  ]);
  const staged = [];
  for (const b of data.banks)
    for (const q of b.bank.questions) {
      const o = byId.get(q.item_id);
      guard(
        o?.id === q.previous_revision_id && o.kind === "question",
        "BASE_REVISION_CHANGED",
      );
      const strip = (x) =>
        Object.fromEntries(
          Object.entries(x).filter(([k]) => k !== "explanation"),
        );
      guard(
        require("node:util").isDeepStrictEqual(
          strip(q.payload),
          strip(o.payload),
        ),
        "NON_SOLUTION_PAYLOAD_CHANGED",
      );
      guard(
        q.payload.explanation !== o.payload.explanation,
        "SOLUTION_UNCHANGED",
      );
      staged.push({
        revision_id: q.revision_id,
        previous_revision_id: o.id,
        item_id: o.item_id,
        kind: o.kind,
        revision_no: o.revision_no + 1,
        payload: q.payload,
        family_id: o.family_id,
        author_label: o.author_label,
        generation_metadata: {
          ...o.generation_metadata,
          correct_solution_steps: {
            previous_revision_id: o.id,
            quality_sha256: b.quality_sha256,
          },
        },
      });
    }
  guard(
    (
      await c.query(
        `INSERT INTO study.content_revisions(id,item_id,kind,revision_no,payload,family_id,author_label,generation_metadata)
    SELECT revision_id,item_id,kind,revision_no,payload,family_id,author_label,generation_metadata
    FROM jsonb_to_recordset($1::jsonb) AS x(revision_id uuid,item_id uuid,kind text,revision_no integer,
      payload jsonb,family_id uuid,author_label text,generation_metadata jsonb)`,
        [JSON.stringify(staged)],
      )
    ).rowCount === 1020,
    "STAGING_COUNT_CHANGED",
  );
  const identities = JSON.stringify(
    staged.map((q) => ({
      revision_id: q.revision_id,
      previous_revision_id: q.previous_revision_id,
    })),
  );
  await c.query(
    `INSERT INTO study.content_alignments
    SELECT q.revision_id,x.topic_revision_id,x.role,x.objective_keys FROM jsonb_to_recordset($1::jsonb)
    AS q(revision_id uuid,previous_revision_id uuid) JOIN study.content_alignments x ON x.content_revision_id=q.previous_revision_id`,
    [identities],
  );
  await c.query(
    `INSERT INTO study.content_sources
    SELECT q.revision_id,x.source_revision_id,x.locator FROM jsonb_to_recordset($1::jsonb)
    AS q(revision_id uuid,previous_revision_id uuid) JOIN study.content_sources x ON x.content_revision_id=q.previous_revision_id`,
    [identities],
  );
  return {
    old,
    byId,
    context: (
      await c.query("SELECT context FROM study.subjects WHERE id=$1", [SUBJECT])
    ).rows[0].context,
    mapping: (
      await c.query("SELECT study.university_mapping_manifest($1) doc", [
        data.index.release_id,
      ])
    ).rows[0].doc,
  };
}
async function packets(c, data, state, action) {
  const hashes = [];
  const ids = data.banks.flatMap((b) =>
    b.bank.questions.map((q) => q.revision_id),
  );
  const proofs = new Map(
    (
      await c.query(
        `SELECT r.id,study.content_review_hash(r.id) hash,study.content_review_manifest(r.id) doc
    FROM study.content_revisions r WHERE r.id=ANY($1::uuid[])`,
        [ids],
      )
    ).rows.map((r) => [r.id, r]),
  );
  guard(proofs.size === 1020, "PACKET_PROOF_COVERAGE_CHANGED");
  for (const b of data.banks) {
    const content = b.bank.questions.map((q) => ({
      ...q,
      placements: state.byId.get(q.item_id).placements,
      review_hash: proofs.get(q.revision_id).hash,
      review_doc: proofs.get(q.revision_id).doc,
    }));
    const packet = {
        profile: "universidade-matematica-v1",
        stage: "correct-explanation-production-mapping-review",
        base_release_id: BASE,
        mapping: state.mapping,
        subject_context: state.context,
        content,
      },
      body = JSON.stringify(packet, null, 2) + "\n";
    if (action === "prepare") {
      fs.mkdirSync(path.dirname(b.packet), { recursive: true });
      fs.writeFileSync(b.packet, body);
    } else
      guard(
        fs.readFileSync(b.packet, "utf8") === body,
        "MAPPING_PACKET_CHANGED",
      );
    hashes.push(sha(body));
  }
  return hashes;
}
function bundle(data, packetHashes) {
  return sha(
    JSON.stringify({
      index_sha256: data.frozen.get(
        path.join(data.root, "publication-index.json"),
      ),
      packet_sha256: packetHashes,
      reviews: data.banks.map((b) => sha(fs.readFileSync(b.report))),
    }),
  );
}

const LEARNING_TABLES = [
  "learner_attempts",
  "learner_cards",
  "learner_feedback",
  "learner_sessions",
  "learner_slots",
  "learner_theory_reads",
  "exam_answers",
  "exam_feedback",
  "exam_sessions",
  "exam_slots",
];
async function learningFingerprint(c) {
  const state = {};
  for (const table of LEARNING_TABLES) {
    state[table] = (
      await c.query(
        `SELECT count(*)::int count,study.hash_json(coalesce(jsonb_agg(h ORDER BY h),'[]'::jsonb)) sha256 FROM(SELECT study.hash_json(to_jsonb(t)) h FROM study.${table} t) rows`,
      )
    ).rows[0];
  }
  return state;
}
async function main(action = process.argv[2], root = process.argv[3]) {
  guard(
    ["prepare", "dry-run", "publish"].includes(action) && root,
    "ACTION_AND_PACKAGE_REQUIRED",
  );
  guard(
    path.resolve(root) ===
      path.join(
        repo,
        "supabase/study-content/calculo1-step-solutions-20261019",
      ),
    "VERIFIER_PACKAGE_ROOT_MISMATCH",
  );
  const data = packageData(root);
  cp.execFileSync(
    process.env.CALCULO_STEPS_PYTHON || "python3",
    [path.join(repo, "scripts/studies/verify_calculo1_steps.py")],
    { stdio: "pipe", cwd: repo },
  );
  const production = process.env.CALCULO_PRODUCTION === "true";
  target(process.env.CALCULO_DATABASE_URL, production);
  if (action !== "prepare")
    for (const b of data.banks)
      for (const file of [b.packet, b.report])
        data.frozen.set(file, sha(fs.readFileSync(file)));
  unchanged(data);
  const { Client } = require(path.join(repo, "backend/node_modules/pg")),
    c = new Client({
      connectionString: process.env.CALCULO_DATABASE_URL,
      ssl: production
        ? {
            rejectUnauthorized: true,
            ca: fs.readFileSync(
              path.join(repo, "backend/certs/supabase-prod-ca-2021.crt"),
              "utf8",
            ),
          }
        : false,
      statement_timeout: 120000,
      application_name: "nofluxo-correct-solution-publisher",
    });
  await c.connect();
  try {
    await c.query("BEGIN");
    await c.query("SET LOCAL jit=off");
    await c.query("SET LOCAL lock_timeout='3s'");
    guard(
      (await c.query("SELECT current_user,session_user")).rows.every(
        (r) => r.current_user === "postgres" && r.session_user === "postgres",
      ),
      "POSTGRES_REQUIRED",
    );
    const prior = (
      await c.query(
        "SELECT * FROM study.correct_solution_publications WHERE release_id=$1",
        [data.index.release_id],
      )
    ).rows[0];
    if (prior) {
      guard(
        action !== "prepare" &&
          prior.bundle_sha256 ===
            bundle(
              data,
              data.banks.map((b) => sha(fs.readFileSync(b.packet))),
            ) &&
          (
            await c.query(
              "SELECT release_id FROM study.subject_heads WHERE subject_id=$1",
              [SUBJECT],
            )
          ).rows[0].release_id === data.index.release_id &&
          (
            await c.query(
              "SELECT study.university_release_is_reviewed($1) ok",
              [data.index.release_id],
            )
          ).rows[0].ok,
        "EXISTING_PUBLICATION_DIFFERS",
      );
      unchanged(data);
      await c.query("ROLLBACK");
      return {
        status: "already_published",
        release_id: prior.release_id,
        bundle_sha256: prior.bundle_sha256,
        production,
      };
    }
    await c.query(
      "SELECT 1 FROM study.catalog_clock WHERE singleton FOR UPDATE",
    );
    const lockStarted = Date.now();
    const learningBefore = await learningFingerprint(c);
    const state = await stage(c, data),
      packetHashes = await packets(c, data, state, action);
    if (action === "prepare") {
      unchanged(data);
      await c.query("ROLLBACK");
      return {
        exclusive_lock_ms: Date.now() - lockStarted,
        status: "prepared_rolled_back",
        release_id: data.index.release_id,
        questions: 1020,
        theories: 34,
        packet_sha256: packetHashes,
        production,
      };
    }
    const artifacts = new Map(),
      publication = [];
    const store = (file) => {
      const body = fs.readFileSync(file, "utf8"),
        hash = sha(body);
      artifacts.set(hash, { sha256: hash, path: path.basename(file), body });
      return hash;
    };
    for (const b of data.banks) {
      const report = json(b.report);
      guard(
        report.packet_sha256 === sha(fs.readFileSync(b.packet)),
        "MAPPING_REVIEW_HASH_CHANGED",
      );
      const rh = store(b.report),
        bh = store(b.file),
        qh = store(b.qualityFile);
      store(b.packet);
      for (const q of b.bank.questions)
        publication.push({
          revision_id: q.revision_id,
          previous_revision_id: q.previous_revision_id,
          report: rh,
          bank: bh,
          quality: qh,
          placements: state.byId.get(q.item_id).placements,
        });
    }
    await c.query(
      `INSERT INTO study.university_review_artifacts(sha256,path,body)
      SELECT sha256,path,body FROM jsonb_to_recordset($1::jsonb) AS x(sha256 text,path text,body text)
      ON CONFLICT(sha256) DO NOTHING`,
      [JSON.stringify([...artifacts.values()])],
    );
    // MATERIALIZED volatile-function stages preserve receipt→publish→mode→adoption dependencies.
    // One server statement avoids thousands of network round trips while holding the catalog lock.
    const published = await c.query(
      `WITH entries AS MATERIALIZED(
      SELECT * FROM jsonb_to_recordset($1::jsonb) AS x(revision_id uuid,previous_revision_id uuid,report text,bank text,quality text,placements jsonb)),
      receipts AS MATERIALIZED(SELECT x.*,study.record_correct_solution_validation(revision_id,previous_revision_id,$2,report,bank,quality) receipt FROM entries x),
      published AS MATERIALIZED(SELECT x.*,study.publish_content_revision(revision_id,receipt,previous_revision_id,'calculo-correct-steps:'||revision_id::text) seq FROM receipts x),
      modes AS(INSERT INTO study.editorial_publication_modes(revision_id,mode,validation_receipt_id,university_release_id)
        SELECT revision_id,'university_review',receipt,$3 FROM published WHERE seq IS NOT NULL RETURNING revision_id)
      SELECT study.adopt_content($3,p.revision_id,p.placements,'Correct-answer solution steps; assessment unchanged',p.previous_revision_id)
      FROM published p JOIN modes m USING(revision_id)`,
      [JSON.stringify(publication), BASE, data.index.release_id],
    );
    guard(published.rowCount === 1020, "PUBLICATION_COUNT_CHANGED");
    unchanged(data);
    const hash = bundle(data, packetHashes),
      sealed = (
        await c.query(
          "SELECT study.seal_correct_solution_release($1,$2,$3,$4) hash",
          [
            data.index.release_id,
            BASE,
            hash,
            JSON.stringify({
              profile: "universidade-correct-steps-v1",
              packet_sha256: packetHashes,
              index_sha256: data.frozen.get(
                path.join(data.root, "publication-index.json"),
              ),
              correct_solutions: 1020,
              wrong_option_explanations_unchanged: 4080,
            }),
          ],
        )
      ).rows[0].hash;
    guard(
      (
        await c.query(
          "UPDATE study.subject_heads SET release_id=$1 WHERE subject_id=$2 AND release_id=$3 RETURNING release_id",
          [data.index.release_id, SUBJECT, BASE],
        )
      ).rowCount === 1,
      "HEAD_SWAP_FAILED",
    );
    guard(
      (
        await c.query(
          "SELECT study.university_release_is_reviewed($1) new_ok,study.university_release_is_reviewed($2) old_ok",
          [data.index.release_id, BASE],
        )
      ).rows.every((r) => r.new_ok && r.old_ok),
      "POST_SEAL_REVIEW_FAILED",
    );
    const evidence = (
      await c.query(
        "SELECT count(*)::int n FROM study.correct_solution_revisions e JOIN study.content_revisions o ON o.id=e.previous_revision_id WHERE e.base_release_id=$1 AND study.learning_payload_hash(e.revision_id)=o.payload_hash",
        [BASE],
      )
    ).rows[0].n;
    guard(evidence === 1020, "LEARNING_EQUIVALENCE_NOT_PRESERVED");
    const learningAfter = await learningFingerprint(c);
    guard(
      require("node:util").isDeepStrictEqual(learningBefore, learningAfter),
      "LEARNING_ROWS_CHANGED",
    );
    unchanged(data);
    await c.query(action === "dry-run" ? "ROLLBACK" : "COMMIT");
    return {
      exclusive_lock_ms: Date.now() - lockStarted,
      learning_state_preserved: true,
      learning_tables_before: learningBefore,
      learning_tables_after: learningAfter,
      status: action === "dry-run" ? "validated_rolled_back" : "published",
      release_id: data.index.release_id,
      subject_id: SUBJECT,
      questions: 1020,
      theories_preserved: 34,
      wrong_option_explanations_preserved: 4080,
      learning_equivalence_preserved: evidence,
      release_hash: sealed,
      bundle_sha256: hash,
      production,
    };
  } catch (e) {
    await c.query("ROLLBACK");
    throw e;
  } finally {
    await c.end();
  }
}
module.exports = {
  learningFingerprint,
  LEARNING_TABLES,
  target,
  packageData,
  unchanged,
  stage,
  packets,
  bundle,
  main,
  sha,
  SUBJECT,
  BASE,
};
if (require.main === module)
  main()
    .then((r) => console.log(JSON.stringify(r)))
    .catch((e) => {
      console.error(
        JSON.stringify({
          status: "failed",
          error: e.code || e.name,
          message: /^[A-Z0-9_]+$/.test(e.message)
            ? e.message
            : "SOLUTION_PUBLICATION_FAILED",
          constraint: e.constraint ?? null,
        }),
      );
      process.exitCode = 1;
    });
