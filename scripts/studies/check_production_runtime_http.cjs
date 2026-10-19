#!/usr/bin/env node
'use strict';

// Run from any working directory:
// node scripts/studies/check_production_runtime_http.cjs [--report <result.json>]
// Real loopback HTTP; Auth and PostgreSQL are mocked. No .env, live database,
// Supabase credentials or external network are used by this check.
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { once } = require('node:events');
const { createRequire } = require('node:module');

const root = path.resolve(__dirname, '../..');
const args = process.argv.slice(2);
assert.ok(args.length === 0 || (args.length === 2 && args[0] === '--report'),
  'Usage: node scripts/studies/check_production_runtime_http.cjs [--report <result.json>]');
const reportPath = args[1] && path.resolve(args[1]);
const backendRequire = createRequire(path.join(root, 'backend/package.json'));
backendRequire('ts-node').register({ project: path.join(root, 'backend/tsconfig.json'), transpileOnly: true });

const sourceFiles = [
  'backend/src/studies-production-http.ts',
  'backend/src/services/studies/production.ts',
  'backend/src/services/studies/runtime-target.ts',
  'backend/src/services/studies/learner-router.ts',
  'backend/src/services/studies/learner.ts',
  'backend/src/services/studies/telemetry.ts',
];
const sha256 = Object.fromEntries(sourceFiles.map(file => [file,
  crypto.createHash('sha256').update(fs.readFileSync(path.join(root, file))).digest('hex')]));
sha256['scripts/studies/check_production_runtime_http.cjs'] =
  crypto.createHash('sha256').update(fs.readFileSync(__filename)).digest('hex');

async function main() {
  const realFetch = global.fetch;
  assert.equal(typeof realFetch, 'function', 'Node.js with native fetch is required');
  const users = {
    alpha: '10000000-0000-4000-8000-000000000001',
    beta: '10000000-0000-4000-8000-000000000002',
  };
  let authCalls = 0;
  let queryCalls = 0;
  // Any application request to another remote URL fails the check, instead of
  // accidentally escaping to a real provider. Test-client fetch stays loopback.
  global.fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input.url || String(input);
    assert.equal(url, 'https://lijmhbstgdinsukovyfl.supabase.co/auth/v1/user');
    authCalls++;
    const headers = new Headers(init && init.headers);
    const user = users[(headers.get('authorization') || '').replace('Bearer ', '')];
    return new Response(JSON.stringify(user ? { id: user, is_anonymous: false, aud: 'authenticated' } : { message: 'bad JWT' }), {
      status: user ? 200 : 401, headers: { 'content-type': 'application/json' },
    });
  };
  const client = {
    release() {},
    async query(sql) {
      queryCalls++;
      if (sql.includes('current_user AS role')) return { rows: [{
        role: 'study_learner', project_ref: 'lijmhbstgdinsukovyfl', editorial_write: false,
        catalog_write: false, privileged: false, can_validate: false,
        member_of_role: false, unsafe_table: false, extra_function: false,
      }] };
      return { rows: [], rowCount: 0 };
    },
  };
  const pool = { async connect() { return client; } };
  let server;
  try {
    const { createProductionStudyApp } = require(path.join(root, 'backend/src/studies-production-http.ts'));
    const { app } = createProductionStudyApp(pool, {
      NODE_ENV: 'production',
      STUDY_SUPABASE_URL: 'https://lijmhbstgdinsukovyfl.supabase.co',
      STUDY_SUPABASE_ANON_KEY: 'mock-anon-key-that-is-more-than-thirty-characters',
    });
    server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const base = `http://127.0.0.1:${server.address().port}`;
    const request = (route, headers) => realFetch(base + route, { headers });
    const claims = [];

    assert.equal((await request('/studies/subjects')).status, 401);
    claims.push('missing auth denied');
    for (let i = 0; i < 120; i++) {
      assert.equal((await request('/studies/subjects', {
        Authorization: 'Bearer alpha', 'X-Forwarded-For': `192.0.2.${i + 1}`,
      })).status, 200);
    }
    claims.push('120 requests per authoritative user allowed');
    assert.equal((await request('/studies/subjects', {
      Authorization: 'Bearer alpha', 'X-Forwarded-For': '203.0.113.250',
    })).status, 429);
    claims.push('spoofed XFF cannot bypass user quota');
    assert.equal((await request('/studies/subjects', { Authorization: 'Bearer beta' })).status, 200);
    claims.push('different authenticated user has separate quota');
    assert.equal((await request('/health')).status, 200);
    claims.push('health independent from user quota');
    const queriesBeforeInvalidAuth = queryCalls;
    assert.equal((await request('/studies/subjects', { Authorization: 'Bearer invalid' })).status, 401);
    assert.equal(queryCalls, queriesBeforeInvalidAuth);
    claims.push('invalid auth makes no DB query');
    for (const route of ['/admin', '/community', '/studies/admin', '/studies/comments', '/studies/exams']) {
      assert.equal((await request(route, { Authorization: 'Bearer beta' })).status, 404);
    }
    claims.push('no admin/community/exam routes');

    const result = {
      status: 'passed', checks: claims.length, auth_calls: authCalls,
      database: 'mocked', auth: 'mocked authoritative getUser response; every call counted',
      network: 'loopback only', production: false, claims, sha256,
      reproduction: 'node scripts/studies/check_production_runtime_http.cjs',
      limits: ['Does not prove live Supabase Auth or database privileges.',
        'Does not prove deployed ingress, TLS or capacity.',
        'Outer 600/min socket-IP admission remains shared behind a reverse proxy.'],
    };
    if (reportPath) fs.writeFileSync(reportPath, JSON.stringify(result, null, 2) + '\n');
    process.stdout.write(JSON.stringify(result, null, 2) + '\n');
  } finally {
    if (server && server.listening) {
      await new Promise((resolve, reject) => {
        server.close(error => error ? reject(error) : resolve());
        if (server.closeAllConnections) server.closeAllConnections();
      });
    }
    global.fetch = realFetch;
  }
}
main().catch(error => { process.stderr.write(String(error.stack || error) + '\n'); process.exitCode = 1; });
