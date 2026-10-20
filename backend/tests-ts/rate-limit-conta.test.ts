/** Limiters da exclusão de conta (plano 2026-10-18 §4.3). */
import express from "express";
import type { AddressInfo } from "net";
import type { Server } from "http";
import { applyRateLimits, resolveContaLimits, ROTAS_CONTA } from "../src/config/rate_limit";

let server: Server | undefined;
let base: string;

async function subir(env: NodeJS.ProcessEnv = {}) {
    const app = express();
    applyRateLimits(app, { RATE_LIMIT_GLOBAL_PER_MIN: "100000", ...env });
    app.get(ROTAS_CONTA.resumo, (_q, r) => r.json({ ok: true }));
    app.post(ROTAS_CONTA.excluir, (_q, r) => r.json({ ok: true }));
    app.post(ROTAS_CONTA.status, (_q, r) => r.json({ ok: true }));
    app.get("/cursos/all-cursos", (_q, r) => r.json({ ok: true }));
    const s = app.listen(0);
    server = s;
    await new Promise<void>((r) => s.once("listening", () => r()));
    base = `http://127.0.0.1:${(s.address() as AddressInfo).port}`;
}
afterEach(async () => {
    const s = server;
    server = undefined;
    if (s) await new Promise<void>((r) => s.close(() => r()));
});
async function st(path: string, ip: string, method: string) {
    const r = await fetch(base + path, { method, headers: { "X-Forwarded-For": ip } });
    await r.arrayBuffer();
    return r.status;
}
async function seq(n: number, f: () => Promise<number>) {
    const o: number[] = [];
    for (let i = 0; i < n; i++) o.push(await f());
    return o;
}

describe("resolveContaLimits", () => {
    it("padrões 5 / 30 / 120 por 15 min", () => {
        expect(resolveContaLimits({})).toEqual({ excluirPor15Min: 5, resumoPor15Min: 30, statusPor15Min: 120 });
    });
    it("lê env; inválido ou zero cai no padrão", () => {
        expect(resolveContaLimits({ RATE_LIMIT_CONTA_EXCLUIR_PER_15MIN: "9", RATE_LIMIT_CONTA_RESUMO_PER_15MIN: "0", RATE_LIMIT_CONTA_STATUS_PER_15MIN: "x" }))
            .toEqual({ excluirPor15Min: 9, resumoPor15Min: 30, statusPor15Min: 120 });
    });
});

describe("limiters /conta/*", () => {
    beforeEach(() => subir());

    it("POST /conta/excluir: 6ª chamada do mesmo IP leva 429 com código", async () => {
        const s = await seq(6, () => st(ROTAS_CONTA.excluir, "10.1.1.1", "POST"));
        expect(s).toEqual([200, 200, 200, 200, 200, 429]);
        const r = await fetch(base + ROTAS_CONTA.excluir, { method: "POST", headers: { "X-Forwarded-For": "10.1.1.1" } });
        expect(((await r.json()) as { codigo: string }).codigo).toBe("MUITAS_TENTATIVAS");
    });

    it("GET /conta/exclusao-resumo: 31ª leva 429", async () => {
        const s = await seq(31, () => st(ROTAS_CONTA.resumo, "10.2.2.2", "GET"));
        expect(s.slice(0, 30).every((x) => x === 200)).toBe(true);
        expect(s[30]).toBe(429);
    });

    it("POST /conta/exclusao-status: 121ª leva 429", async () => {
        const s = await seq(121, () => st(ROTAS_CONTA.status, "10.3.3.3", "POST"));
        expect(s.slice(0, 120).every((x) => x === 200)).toBe(true);
        expect(s[120]).toBe(429);
    });

    it("baldes são independentes entre rotas e entre IPs", async () => {
        await seq(6, () => st(ROTAS_CONTA.excluir, "10.4.4.4", "POST"));
        expect(await st(ROTAS_CONTA.resumo, "10.4.4.4", "GET")).toBe(200);
        expect(await st(ROTAS_CONTA.excluir, "10.5.5.5", "POST")).toBe(200);
        expect(await st("/cursos/all-cursos", "10.4.4.4", "GET")).toBe(200);
    });
});

describe("limiters configuráveis por env", () => {
    it("RATE_LIMIT_CONTA_EXCLUIR_PER_15MIN=2", async () => {
        await subir({ RATE_LIMIT_CONTA_EXCLUIR_PER_15MIN: "2" });
        expect(await seq(3, () => st(ROTAS_CONTA.excluir, "10.6.6.6", "POST"))).toEqual([200, 200, 429]);
    });
});
