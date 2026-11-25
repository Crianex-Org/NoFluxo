/**
 * Alerta "Créditos acabaram" só para o provedor acompanhado no painel (PGlite
 * com o schema de produção + 20261117_ai_saldo_sem_creditos_provedor_principal).
 *
 * Recusa de modelo fora de ai_saldo_config.modelos_maritaca (hoje, a Maritaca
 * em funções secundárias) não acende o alerta do topo; fica em por_modelo.
 */

import { Job, rodarCenarios } from "./pglite_supabase";

// A migration entra duas vezes: reaplicar no SQL Editor não pode quebrar.
const MIGRATIONS = [
    "20260929_darcy_cota.sql",
    "20260929b_dashboard_rastreabilidade.sql",
    "20260930_ai_saldo.sql",
    "20261113_ia_claude_precos_saldo.sql",
    "20261117_ai_saldo_sem_creditos_provedor_principal.sql",
    "20261117_ai_saldo_sem_creditos_provedor_principal.sql",
];

/** 17/11/2026 15:00 em Brasília. */
const AGORA = "2026-11-17 15:00:00-03";
const br = (s: string) => `'${s}:00-03'::timestamptz`;

const falha = (quando: string, model: string) => `
  INSERT INTO ai_usage_log (created_at, endpoint, model, prompt_tokens, completion_tokens, total_tokens, success, erro_codigo)
  VALUES (${quando}, 'chat-memoria', '${model}', 0, 0, 0, false, 'ai_sem_creditos');`;

const status = (setup: string): Job => ({
    setup: `DELETE FROM ai_usage_log; ${setup}`,
    query: `SELECT ai_saldo_status_em('${AGORA}'::timestamptz) AS s,
                   (SELECT modelos_maritaca FROM ai_saldo_config) AS principais`,
});

const CENARIOS = {
    so_maritaca: status(falha(br("2026-11-16 22:36"), "sabiazinho-4")),
    so_claude: status(falha(br("2026-11-17 10:00"), "claude-haiku-5-5")),
    as_duas: status(`${falha(br("2026-11-16 22:36"), "sabiazinho-4")} ${falha(br("2026-11-17 10:00"), "claude-haiku-5-5")}`),
} satisfies Record<string, Job>;

describe("migration 20261117_ai_saldo_sem_creditos_provedor_principal", () => {
    const r = rodarCenarios(MIGRATIONS, CENARIOS);
    const s = (nome: keyof typeof CENARIOS) => r(nome).rows![0].s;

    it("o provedor acompanhado é a Claude", () => {
        expect(r("so_maritaca").rows![0].principais).toContain("claude-haiku-5-5");
        expect(r("so_maritaca").rows![0].principais).not.toContain("sabiazinho-4");
    });

    it("recusa só da Maritaca não acende o alerta, mas continua contada por modelo", () => {
        const st = s("so_maritaca");
        expect(st.alertas).not.toContain("sem_creditos");
        expect(st.nivel).not.toBe("sem_creditos");
        expect(st.sem_creditos.eventos_principal).toBe(0);
        expect(st.sem_creditos.eventos).toBe(1);
        expect(st.sem_creditos.por_modelo["sabiazinho-4"].eventos).toBe(1);
    });

    it("recusa da Claude acende o alerta no topo", () => {
        const st = s("so_claude");
        expect(st.alertas[0]).toBe("sem_creditos");
        expect(st.nivel).toBe("sem_creditos");
        expect(st.sem_creditos.eventos_principal).toBe(1);
    });

    it("com as duas, o alerta é o da Claude e por_modelo traz ambas", () => {
        const st = s("as_duas");
        expect(st.alertas[0]).toBe("sem_creditos");
        expect(st.sem_creditos.eventos_principal).toBe(1);
        expect(Object.keys(st.sem_creditos.por_modelo).sort()).toEqual(["claude-haiku-5-5", "sabiazinho-4"]);
    });
});
