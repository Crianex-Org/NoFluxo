/**
 * Gate do GoTrue LOCAL (plano 2026-10-18 §8.3). Só fala com http://127.0.0.1:58421.
 * Cria um usuário descartável (credenciais geradas, nunca impressas), registra o comportamento do
 * Auth e apaga o usuário ao final. As chaves locais vêm do kong do stack local (docker exec),
 * nunca de arquivos de produção.
 *
 * Uso: node scripts/gotrue_gate_local.mjs <arquivo-de-saida.json>
 */
import { execFileSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { writeFileSync, mkdirSync } from "node:fs";
import path from "node:path";

const BASE = "http://127.0.0.1:58421";
const KONG = "supabase_kong_nofluxo-studies-local-20261012";
const out = process.argv[2];
if (!out) throw new Error("informe o arquivo de saída");

const yml = execFileSync("docker", ["exec", KONG, "cat", "/home/kong/kong.yml"], { encoding: "utf8" });
const jwts = [...new Set(yml.match(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g) ?? [])];
const role = (t) => JSON.parse(Buffer.from(t.split(".")[1], "base64url").toString()).role;
const ANON = jwts.find((t) => role(t) === "anon");
const SERVICE = jwts.find((t) => role(t) === "service_role");
if (!ANON || !SERVICE) throw new Error("chaves locais não encontradas");

const claims = (t) => JSON.parse(Buffer.from(t.split(".")[1], "base64url").toString());
const call = async (method, p, { key = ANON, bearer, body } = {}) => {
    const r = await fetch(BASE + p, {
        method,
        headers: { apikey: key, Authorization: `Bearer ${bearer ?? key}`, "Content-Type": "application/json" },
        body: body ? JSON.stringify(body) : undefined,
    });
    let j = null;
    try { j = await r.json(); } catch {}
    return { status: r.status, json: j };
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const res = { base: BASE, quando: new Date().toISOString(), passos: {}, naoVerificado: [] };
const email = `gate-${randomUUID()}@example.test`;
const senha = randomBytes(18).toString("base64url");
let userId = null;

try {
    const c = await call("POST", "/auth/v1/admin/users", { key: SERVICE, body: { email, password: senha, email_confirm: true } });
    res.passos.criarUsuario = { status: c.status };
    userId = c.json?.id;
    if (!userId) throw new Error("usuário não criado");

    const login = async () => call("POST", "/auth/v1/token?grant_type=password", { body: { email, password: senha } });
    const l1 = await login();
    const t1 = l1.json?.access_token;
    const a1 = claims(t1);
    res.passos.senha = { status: l1.status, amr: a1.amr, iat: a1.iat, jwtExpS: a1.exp - a1.iat, kid: !!JSON.parse(Buffer.from(t1.split(".")[0], "base64url").toString()).kid, alg: JSON.parse(Buffer.from(t1.split(".")[0], "base64url").toString()).alg };

    await sleep(1500);
    const rf = await call("POST", "/auth/v1/token?grant_type=refresh_token", { body: { refresh_token: l1.json.refresh_token } });
    const a2 = claims(rf.json.access_token);
    res.passos.refresh = {
        status: rf.status,
        amr: a2.amr,
        amrTimestampInalterado: JSON.stringify(a1.amr) === JSON.stringify(a2.amr),
        iatNovo: a2.iat > a1.iat,
    };
    const tAntigo = rf.json.access_token;

    const rest = (tok) => call("GET", "/rest/v1/", { bearer: tok });
    res.passos.postgrestAntesDoLogout = { status: (await rest(tAntigo)).status };

    // signOut(global) antes do ban
    const so = await call("POST", "/auth/v1/logout?scope=global", { bearer: tAntigo });
    res.passos.signOutGlobalAntesDoBan = { status: so.status };
    res.passos.refreshDepoisDoSignOut = { status: (await call("POST", "/auth/v1/token?grant_type=refresh_token", { body: { refresh_token: rf.json.refresh_token } })).status };
    res.passos.getUserDepoisDoSignOut = { status: (await call("GET", "/auth/v1/user", { bearer: tAntigo })).status };

    // novo login, ban, e o que sobra
    const l2 = await login();
    const t2 = l2.json.access_token;
    const ban = await call("PUT", `/auth/v1/admin/users/${userId}`, { key: SERVICE, body: { ban_duration: "876000h" } });
    res.passos.ban = { status: ban.status };
    const so2 = await call("POST", "/auth/v1/logout?scope=global", { bearer: t2 });
    res.passos.signOutDepoisDoBan = { status: so2.status, erro: so2.json?.error_code ?? so2.json?.code ?? null };
    const gu = await call("GET", "/auth/v1/user", { bearer: t2 });
    res.passos.getUserDepoisDoBan = { status: gu.status, erro: gu.json?.error_code ?? null };
    const rb = await call("POST", "/auth/v1/token?grant_type=refresh_token", { body: { refresh_token: l2.json.refresh_token } });
    res.passos.refreshDepoisDoBan = { status: rb.status, erro: rb.json?.error_code ?? null };
    res.passos.senhaDepoisDoBan = { status: (await login()).status };
    res.passos.postgrestAceitaJwtAntigoAposBan = { status: (await rest(t2)).status, nota: "JWT emitido antes do ban; PostgREST só confere assinatura e exp" };

    // unban idempotente e conferência
    const ub = await call("PUT", `/auth/v1/admin/users/${userId}`, { key: SERVICE, body: { ban_duration: "none" } });
    res.passos.unban = { status: ub.status, bannedUntil: ub.json?.banned_until ?? null };
    res.passos.loginDepoisDoUnban = { status: (await login()).status };
} catch (e) {
    res.erro = String(e?.message ?? e).replaceAll(email, "[email]").replaceAll(userId ?? "-", "[id]").slice(0, 200);
} finally {
    if (userId) {
        const d = await call("DELETE", `/auth/v1/admin/users/${userId}`, { key: SERVICE, body: { should_soft_delete: false } });
        res.passos.apagarUsuarioDeTeste = { status: d.status };
    }
    res.naoVerificado.push(
        "OTP por email (signInWithOtp + verifyOtp): o stack local nofluxo-studies não tem inbucket/mailpit em execução (GOTRUE_SMTP_HOST aponta para um container ausente); amr=otp não verificado",
        "Google OAuth / vínculo automático de identidade por email igual: provedor não configurado localmente",
    );
    mkdirSync(path.dirname(out), { recursive: true });
    writeFileSync(out, JSON.stringify(res, null, 2));
}
