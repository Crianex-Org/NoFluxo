/** Limites do login por senha do "Conectar SIGAA" (temporário, em teste fechado). */
import express from "express";
import type { AddressInfo } from "net";
import type { Server } from "http";
import {
    ROTA_SIGAA_SCRAPE,
    applyRateLimits,
    criarLimitePorChave,
    resolveSigaaScrapeLimits,
} from "../src/config/rate_limit";

let server: Server | undefined;
let base: string;

async function subir(env: NodeJS.ProcessEnv = {}) {
    const app = express();
    applyRateLimits(app, { RATE_LIMIT_GLOBAL_PER_MIN: "100000", ...env });
    app.post(ROTA_SIGAA_SCRAPE, (_q, r) => r.json({ ok: true }));
    app.post("/sigaa/iniciar", (_q, r) => r.json({ ok: true }));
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
async function st(path: string, ip: string) {
    const r = await fetch(base + path, { method: "POST", headers: { "X-Forwarded-For": ip } });
    await r.arrayBuffer();
    return r.status;
}

describe("resolveSigaaScrapeLimits", () => {
    it("padrões: 10 por IP e 5 por usuário a cada 15 min; env inválido cai no padrão", () => {
        expect(resolveSigaaScrapeLimits({})).toEqual({ porIp: 10, porUsuario: 5 });
        expect(
            resolveSigaaScrapeLimits({
                RATE_LIMIT_SIGAA_SCRAPE_IP_PER_15MIN: "3",
                RATE_LIMIT_SIGAA_SCRAPE_USUARIO_PER_15MIN: "0",
            }),
        ).toEqual({ porIp: 3, porUsuario: 5 });
    });
});

describe("limite por IP em /sigaa/conectar-scrape", () => {
    beforeEach(() => subir());

    it("11ª tentativa do mesmo IP leva 429 com código; outro IP e outras rotas seguem", async () => {
        const s: number[] = [];
        for (let i = 0; i < 11; i++) s.push(await st(ROTA_SIGAA_SCRAPE, "10.9.9.9"));
        expect(s.slice(0, 10).every((x) => x === 200)).toBe(true);
        expect(s[10]).toBe(429);
        const r = await fetch(base + ROTA_SIGAA_SCRAPE, { method: "POST", headers: { "X-Forwarded-For": "10.9.9.9" } });
        expect(((await r.json()) as { codigo: string }).codigo).toBe("MUITAS_TENTATIVAS");
        expect(await st(ROTA_SIGAA_SCRAPE, "10.8.8.8")).toBe(200);
        expect(await st("/sigaa/iniciar", "10.9.9.9")).toBe(200);
    });
});

describe("criarLimitePorChave", () => {
    it("conta por chave e reabre depois da janela", () => {
        const relogio = { t: 0 };
        const limite = criarLimitePorChave(2, 1000, () => relogio.t);
        expect([limite.permitir("a"), limite.permitir("a"), limite.permitir("a")]).toEqual([true, true, false]);
        expect(limite.permitir("b")).toBe(true);
        relogio.t = 999;
        expect(limite.permitir("a")).toBe(false);
        relogio.t = 1000;
        expect(limite.permitir("a")).toBe(true);
    });
});
