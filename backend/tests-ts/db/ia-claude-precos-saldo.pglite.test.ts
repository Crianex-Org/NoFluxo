/**
 * Custo da IA na Claude (PGlite com o schema de produção + as migrations de
 * custo/saldo + 20261113_ia_claude_precos_saldo).
 *
 * A migration só mexe em dados: preços da Claude em USD (por 1 mil tokens =
 * preço público por milhão ÷ 1000), histórico BRL convertido, modelos e
 * limiares do saldo, e o saldo inicial de US$ 100. Aqui se confere o que o
 * dashboard passa a calcular com ela.
 */

import { Job, rodarCenarios } from "./pglite_supabase";

// A nova migration entra duas vezes: reaplicar no SQL Editor não pode quebrar.
const MIGRATIONS = [
    "20260929_darcy_cota.sql",
    "20260929b_dashboard_rastreabilidade.sql",
    "20260930_ai_saldo.sql",
    "20261113_ia_claude_precos_saldo.sql",
    "20261113_ia_claude_precos_saldo.sql",
];

// Preços de produção antes da migration (BRL por 1 mil tokens).
const PRELUDIO = `
  INSERT INTO ai_pricing (model, input_per_1k, output_per_1k, currency) VALUES
    ('sabia-4', 0.005, 0.02, 'BRL'),
    ('sabiazinho-4', 0.001, 0.004, 'BRL')
  ON CONFLICT (model) DO UPDATE
    SET input_per_1k = EXCLUDED.input_per_1k, output_per_1k = EXCLUDED.output_per_1k, currency = EXCLUDED.currency;
`;

const uso = (model: string, entrada: number, saida: number) => `
  INSERT INTO ai_usage_log (created_at, endpoint, model, prompt_tokens, completion_tokens, total_tokens, success)
  VALUES (now() + interval '1 minute', 'planejamento-chat', '${model}', ${entrada}, ${saida}, ${entrada + saida}, true);`;

const CENARIOS = {
    precos: { query: `SELECT model, input_per_1k * 1000 AS entrada_1m, output_per_1k * 1000 AS saida_1m, currency
                        FROM ai_pricing ORDER BY model` },
    saldo_inicial: { query: `SELECT tipo, valor, count(*) OVER () AS n FROM ai_saldo_registros` },
    // 1M de entrada + 1M de saída no Sonnet (US$ 12) e no Haiku (US$ 0,60);
    // o sabia-4 não sai do crédito da Anthropic.
    saldo_desconta_claude: {
        setup: `${uso("claude-sonnet-5-5", 1_000_000, 1_000_000)}
                ${uso("claude-haiku-5-5", 1_000_000, 1_000_000)}
                ${uso("sabia-4", 1_000_000, 1_000_000)}`,
        query: `SELECT ai_saldo_status_em(now() + interval '2 minutes') AS s`,
    },
} satisfies Record<string, Job>;

describe("migration 20261113_ia_claude_precos_saldo", () => {
    const r = rodarCenarios(MIGRATIONS, CENARIOS, PRELUDIO);

    it("preços da Claude por milhão de tokens, tudo em USD", () => {
        const linhas: Record<string, any>[] = r("precos").rows!.map((l: Record<string, any>) => ({ ...l, entrada_1m: Number(l.entrada_1m), saida_1m: Number(l.saida_1m) }));
        expect(linhas).toEqual(expect.arrayContaining([
            { model: "claude-haiku-5-5", entrada_1m: 0.1, saida_1m: 0.5, currency: "USD" },
            { model: "claude-opus-5-5", entrada_1m: 4, saida_1m: 20, currency: "USD" },
            { model: "claude-sonnet-5-5", entrada_1m: 2, saida_1m: 10, currency: "USD" },
        ]));
        expect(linhas.every((l) => l.currency === "USD")).toBe(true);
    });

    it("histórico da Maritaca convertido uma vez só pela PTAX (R$ 5,6143)", () => {
        const sabia = r("precos").rows!.find((l) => l.model === "sabia-4")!;
        expect(Number(sabia.entrada_1m)).toBeCloseTo(5 / 5.6143, 4);
        expect(Number(sabia.saida_1m)).toBeCloseTo(20 / 5.6143, 4);
    });

    it("saldo inicial de US$ 100 registrado uma vez, mesmo reaplicando", () => {
        expect(r("saldo_inicial").rows).toEqual([{ tipo: "saldo_atual", valor: "100.00", n: 1 }]);
    });

    it("o saldo desconta só os modelos da Claude, em dólar", () => {
        const s = r("saldo_desconta_claude").rows![0].s;
        expect(s.moeda).toBe("USD");
        expect(s.saldo_base).toBe(100);
        expect(s.custo_desde_base).toBe(12.6);
        expect(s.saldo_estimado).toBe(87.4);
        expect(s.modelos_maritaca_sem_preco).toEqual([]);
        expect(s.limiares).toMatchObject({ urgente_reais: 10, atencao_reais: 25 });
    });
});
