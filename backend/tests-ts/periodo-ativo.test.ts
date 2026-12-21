/**
 * Período ativo — a oferta considerada pelo plano tem que ser SEMPRE de um único
 * período. O banco tem turmas de dois períodos ao mesmo tempo; contar as duas infla
 * `codigosComOferta` com oferta que não existe mais.
 *
 * Desde a troca da RPC `periodo_letivo_atual` por `obterPeriodoLetivo`
 * (services/periodo_letivo.service.ts), quem decide é `calendario_academico`. O
 * fallback, quando o calendário não responde, continua sendo a fórmula de data
 * (jan–jun = .1, jul–dez = .2) — nunca um palpite tirado de `turmas` (o máximo de
 * lá passaria na frente do corrente).
 *
 * Spec: docs/superpowers/specs/2026-08-03-equivalencias-oferta-turmas-design.md (D5)
 */

import { obterPeriodoLetivo, limparCachePeriodoLetivo } from "../src/services/periodo_letivo.service";

/** Cliente fake: `select` devolve `data` (ou explode, se for um Error). */
function fakeSupabase(data: unknown) {
    return {
        from: () => ({
            select: async () => {
                if (data instanceof Error) throw data;
                return { data, error: null };
            },
        }),
    } as any;
}

const JULHO = new Date("2026-07-25T15:00:00Z");

let warn: jest.SpyInstance;
beforeEach(() => {
    limparCachePeriodoLetivo();
    warn = jest.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => warn.mockRestore());

describe("período ativo (obterPeriodoLetivo)", () => {
    it("cai na fórmula de data quando o calendário vem nulo", async () => {
        expect((await obterPeriodoLetivo(fakeSupabase(null), JULHO)).periodo).toBe("2026.2");
    });

    it("cai na fórmula de data quando a leitura lança erro", async () => {
        expect((await obterPeriodoLetivo(fakeSupabase(new Error("rede caiu")), JULHO)).periodo).toBe("2026.2");
    });

    it("ignora linhas malformadas (período vazio, data inválida) e cai na fórmula de data", async () => {
        const lixo = [
            { periodo: "", ano: 2026, data_inicio: "2026-03-01", data_fim: "2026-07-01" },
            { periodo: "2026.1", ano: 2026, data_inicio: null, data_fim: "2026-07-01" },
        ];
        const r = await obterPeriodoLetivo(fakeSupabase(lixo), JULHO);
        expect(r).toMatchObject({ periodo: "2026.2", fonte: "fallback-mes" });
    });

    /** Sempre há um período regular — o chamador nunca precisa lidar com ausência. */
    it("nunca devolve vazio nem período de verão", async () => {
        const soVerao = [{ periodo: "2026.4", ano: 2026, data_inicio: "2027-01-11", data_fim: "2027-02-17" }];
        expect((await obterPeriodoLetivo(fakeSupabase(null))).periodo).toMatch(/^\d{4}\.[12]$/);
        limparCachePeriodoLetivo();
        expect((await obterPeriodoLetivo(fakeSupabase(soVerao), new Date("2027-01-20T15:00:00Z"))).periodo).toMatch(/^\d{4}\.[12]$/);
    });
});
