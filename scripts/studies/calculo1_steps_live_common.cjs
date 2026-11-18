"use strict";
const fs = require("node:fs"),
  path = require("node:path"),
  crypto = require("node:crypto"),
  assert = require("node:assert/strict");
const REPO = path.resolve(__dirname,"../.."),
  CANONICAL = "/Users/otaviomaya/Documents/GitHub/NoFluxo",
  DIR = process.env.CALCULO_STEPS_LIVE_DIR;
assert(DIR && DIR.startsWith("/private/tmp/calculo-steps-live-"),"OWNED_PRIVATE_RECEIPT_DIRECTORY_REQUIRED");
fs.mkdirSync(DIR,{recursive:true,mode:0o700});
const dotenv = require(CANONICAL + "/backend/node_modules/dotenv");
const { createClient } = require(
  CANONICAL + "/backend/node_modules/@supabase/supabase-js",
);
const { Client } = require(CANONICAL + "/backend/node_modules/pg");
const ENV = () => dotenv.parse(fs.readFileSync(CANONICAL + "/.env.production"));
const PACKAGE = REPO + "/supabase/study-content/calculo1-curso-20261019";
const OLD = REPO + "/supabase/study-content/calculo1-unidade1-20261017";
// The blueprint is an authoring plan; actual release identity comes from assembly.
const BLUEPRINT = () => ({...read(PACKAGE + "/course-blueprint.json"), release_id:read(PACKAGE + "/course-composition.json").release_id});
const BASE = "https://no-fluxo-api-estudos.crianex.com";
const TAG = "calculo-correct-steps-live-20261019",
  REF = "lijmhbstgdinsukovyfl";
const read = (p) => JSON.parse(fs.readFileSync(p, "utf8"));
function canonical(v) {
  if (Array.isArray(v)) return v.map(canonical);
  if (v && typeof v === "object")
    return Object.fromEntries(
      Object.keys(v)
        .sort()
        .map((k) => [k, canonical(v[k])]),
    );
  return v;
}
const hash = (v) =>
  crypto
    .createHash("sha256")
    .update(JSON.stringify(canonical(v)))
    .digest("hex");
function save(name, value) {
  const target = path.isAbsolute(name) ? name : path.join(DIR, name),
    tmp = target + "." + crypto.randomUUID() + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2) + "\n", {
    mode: 0o600,
    flag: "wx",
  });
  fs.renameSync(tmp, target);
  fs.chmodSync(target, 0o600);
}
function authorized() {
  assert(
    process.argv.includes("--execute-after-publication"),
    "EXPLICIT_EXECUTE_AFTER_PUBLICATION_REQUIRED",
  );
  const p = read(DIR + "/published-proof.json");
  assert(
    p.status === "passed" && p.release_id === BLUEPRINT().release_id,
    "PUBLISHED_PROOF_REQUIRED",
  );
}
function readOnly() {
  assert(process.argv.includes("--read-only"), "EXPLICIT_READ_ONLY_REQUIRED");
}
function expected() {
 const folder=REPO+"/supabase/study-content/calculo1-step-solutions-20261019";
 const index=read(folder+"/banks.index.json");
 const map=new Map(index.topics.flatMap(t=>read(folder+"/banks/"+t.file).questions.map(q=>[q.revision_id,{kind:'question',payload:q.payload}])));
 assert.equal(map.size,1020,"EXACT_COURSE_REQUIRED");
 return {map,index,folder};
}
function config() {
  const e = ENV();
  assert(
    e.SUPABASE_URL === "https://" + REF + ".supabase.co",
    "EXPECTED_PRODUCTION_AUTH_REQUIRED",
  );
  assert(e.SUPABASE_ANON_KEY, "ANON_KEY_REQUIRED");
  const publicKey=e.SUPABASE_ANON_KEY;
  assert(publicKey.startsWith("sb_publishable_") || (()=>{try{return JSON.parse(Buffer.from(publicKey.split(".")[1],"base64url")).role==="anon";}catch{return false;}})(), "PUBLIC_AUTH_KEY_REQUIRED");
  return e;
}
function isServerKey(value) {
  if (typeof value !== "string") return false;
  if (value.startsWith("sb_secret_")) return true;
  try {
    return (
      JSON.parse(Buffer.from(value.split(".")[1], "base64url")).role ===
      "service_role"
    );
  } catch {
    return false;
  }
}
async function admin() {
  const e = config();
  let key = e.SUPABASE_SERVICE_ROLE_KEY;
  if (!isServerKey(key)) {
    assert(e.SUPABASE_ACCESS_TOKEN, "MANAGEMENT_READ_TOKEN_REQUIRED");
    const options = {
      headers: { Authorization: "Bearer " + e.SUPABASE_ACCESS_TOKEN },
      redirect: "error",
      signal: AbortSignal.timeout(20000),
    };
    const listed = await fetch(
      "https://api.supabase.com/v1/projects/" + REF + "/api-keys",
      options,
    );
    assert(listed.ok, "MANAGEMENT_EXISTING_KEY_LIST_FAILED_" + listed.status);
    const keys = await listed.json();
    const selected = keys.find((k) => k.type === "secret");
    assert(selected?.id, "NO_EXISTING_SERVER_KEY");
    const revealed = await fetch(
      "https://api.supabase.com/v1/projects/" +
        REF +
        "/api-keys/" +
        encodeURIComponent(selected.id) +
        "?reveal=true",
      options,
    );
    assert(
      revealed.ok,
      "MANAGEMENT_EXISTING_KEY_READ_FAILED_" + revealed.status,
    );
    key = (await revealed.json()).api_key;
    assert(isServerKey(key), "EXISTING_SERVER_KEY_REQUIRED");
  }
  return createClient(e.SUPABASE_URL, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
async function login(user) {
  const e = config(),
    client = createClient(e.SUPABASE_URL, e.SUPABASE_ANON_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  const { data, error } = await client.auth.signInWithPassword({
    email: user.email,
    password: user.password,
  });
  assert(!error && data.user?.id === user.id, "SYNTHETIC_LOGIN_FAILED");
  return data.session.access_token;
}
async function database(action) {
  const e = config();
  assert(e.PROD_DIRECT_URL, "PROD_DIRECT_URL_REQUIRED");
  const url = new URL(e.PROD_DIRECT_URL);
  assert(['postgres:', 'postgresql:'].includes(url.protocol) && url.hostname === 'aws-0-sa-east-1.pooler.supabase.com' && url.port === '5432' && url.pathname === '/postgres' && decodeURIComponent(url.username) === 'postgres.lijmhbstgdinsukovyfl' && url.password && !url.search && !url.hash, 'EXACT_PRODUCTION_DATABASE_TARGET_REQUIRED');
  assert.equal(
    url.port || "5432",
    "5432",
    "DIRECT_OR_SESSION_POOLER_5432_REQUIRED",
  );
  const c = new Client({
    connectionString: e.PROD_DIRECT_URL,
    ssl: {
      rejectUnauthorized: true,
      ca: fs.readFileSync(
        CANONICAL + "/backend/certs/supabase-prod-ca-2021.crt",
        "utf8",
      ),
    },
  });
  await c.connect();
  try {
    await c.query("BEGIN READ ONLY");
    await c.query("SET LOCAL statement_timeout='30s'");
    const result = await action(c);
    await c.query("ROLLBACK");
    return result;
  } finally {
    await c.end();
  }
}
let lastRequestAt = 0;
async function request(route, token, body, status = 200) {
  const delay = Math.max(0, 650 - (Date.now() - lastRequestAt));
  if (delay) await new Promise((r) => setTimeout(r, delay));
  lastRequestAt = Date.now();
  const r = await fetch(BASE + route, {
    method: body === undefined ? "GET" : "POST",
    headers: {
      ...(token ? { Authorization: "Bearer " + token } : {}),
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    redirect: "error",
    signal: AbortSignal.timeout(30000),
  });
  let value;
  try {
    value = await r.json();
  } catch {
    throw Error("NON_JSON_HTTP_" + r.status);
  }
  assert.equal(r.status, status, "UNEXPECTED_HTTP_" + route);
  return value;
}
function safeMain(fn) {
  fn().catch((e) => {
    console.error(
      JSON.stringify({
        status: "failed",
        error: e.code || e.name,
        reason:
          e instanceof assert.AssertionError
            ? String(e.message).split("\n")[0]
            : "PRIVATE_HELPER_FAILED_INSPECT_LOCAL_CODE",
      }),
    );
    process.exitCode = 1;
  });
}
module.exports = {
  fs,
  path,
  crypto,
  assert,
  REPO,
  DIR,
  PACKAGE,
  OLD,
  BLUEPRINT,
  BASE,
  TAG,
  REF,
  read,
  hash,
  save,
  authorized,
  readOnly,
  expected,
  config,
  admin,
  login,
  database,
  request,
  safeMain,
};
