/**
 * Alerta "Créditos acabaram" com o modelo que recusou (PGlite com o schema de
 * produção + as migrations de saldo + 20261116_ai_saldo_sem_creditos_por_modelo).
 *
 * O marcador ai_sem_creditos vale para a Claude e para a Maritaca; o status
 * passa a devolver sem_creditos.por_modelo para o dashboard dizer qual conta
 * ficou sem saldo. Nível, contagem e último evento continuam os mesmos.
 */

import { Job, rodarCenarios } from "./pglite_supabase";

// A nova migration entra duas vezes: reaplicar no SQL Editor não pode quebrar.
const MIGRATIONS = [
    "20260929_darcy_cota.sql",
    "20260929b_dashboard_rastreabilidade.sql",
    "20260930_ai_saldo.sql",
    "20261116_ai_saldo_sem_creditos_por_modelo.sql",
    "20261116_ai_saldo_sem_creditos_por_modelo.sql",
];

/** 30/09/2026 15:00 em Brasília (18:00 UTC). */
const AGORA = "2026-09-30 15:00:00-03";
const br = (s: string) => `'${s}:00-03'::timestamptz`;

const falha = (quando: string, model: string, erro: string | null = "ai_sem_creditos") => `
  INSERT INTO ai_usage_log (created_at, endpoint, model, prompt_tokens, completion_tokens, total_tokens, success, erro_codigo)
  VALUES (${quando}, 'chat-send', '${model}', 0, 0, 0, false, ${erro ? `'${erro}'` : "NULL"});`;

const status = (setup: string): Job => ({
    setup: `DELETE FROM ai_usage_log; ${setup}`,
    query: `SELECT ai_saldo_status_em('${AGORA}'::timestamptz) AS s`,
});

const CENARIOS = {
    nenhuma: status(""),
    // Duas recusas da Maritaca e uma da Claude na janela; uma da Claude com mais
    // de 24 h e uma falha sem o marcador ficam de fora.
    misto: status(`
      ${falha(br("2026-09-30 09:00"), "sabiazinho-4")}
      ${falha(br("2026-09-30 13:30"), "sabiazinho-4")}
      ${falha(br("2026-09-30 12:00"), "claude-haiku-5-5")}
      ${falha(br("2026-09-29 14:59"), "claude-haiku-5-5")}
      ${falha(br("2026-09-30 14:00"), "sabia-4", null)}
    `),
} satisfies Record<string, Job>;

describe("migration 20261116_ai_saldo_sem_creditos_por_modelo", () => {
    const r = rodarCenarios(MIGRATIONS, CENARIOS);
    const s = (nome: keyof typeof CENARIOS) => r(nome).rows![0].s;
    const instante = (iso: string) => new Date(iso).toISOString();

    it("sem recusa: por_modelo vazio e nenhum alerta de créditos", () => {
        const st = s("nenhuma");
        expect(st.sem_creditos.por_modelo).toEqual({});
        expect(st.alertas).not.toContain("sem_creditos");
    });

    it("conta as recusas da janela por modelo, com o último evento de cada", () => {
        const sc = s("misto").sem_creditos;
        expect(sc.eventos).toBe(3);
        expect(Object.keys(sc.por_modelo).sort()).toEqual(["claude-haiku-5-5", "sabiazinho-4"]);
        expect(sc.por_modelo["sabiazinho-4"].eventos).toBe(2);
        expect(instante(sc.por_modelo["sabiazinho-4"].ultimo_evento)).toBe("2026-09-30T16:30:00.000Z");
        expect(sc.por_modelo["claude-haiku-5-5"].eventos).toBe(1);
        expect(instante(sc.por_modelo["claude-haiku-5-5"].ultimo_evento)).toBe("2026-09-30T15:00:00.000Z");
        expect(instante(sc.ultimo_evento)).toBe("2026-09-30T16:30:00.000Z");
    });

    it("nível e alertas não mudam", () => {
        expect(s("misto").alertas[0]).toBe("sem_creditos");
    });
});
