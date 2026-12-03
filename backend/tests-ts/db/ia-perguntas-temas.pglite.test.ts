/**
 * Migration 20261116_ia_perguntas_temas (PGlite com o schema de produção):
 * fila de perguntas sem tema, gravação com apagamento do texto sensível e a
 * métrica do dashboard. Entra duas vezes: reaplicar não pode quebrar.
 */

import { Job, rodarCenarios } from "./pglite_supabase";

const MIGRATIONS = [
    "20260929_darcy_cota.sql",
    "20261116_ia_perguntas_temas.sql",
    "20261116_ia_perguntas_temas.sql",
];

const ADMIN = "33333333-3333-3333-3333-333333333333";
const ALUNO = "11111111-1111-1111-1111-111111111111";
const P = (n: number) => `aaaaaaaa-0000-4000-8000-00000000000${n}`;

const LOG = `
  INSERT INTO admins (auth_id, role, scopes) VALUES ('${ADMIN}', 'admin', ARRAY['dashboard']);
  INSERT INTO ai_usage_log (created_at, endpoint, model, prompt_tokens, completion_tokens, total_tokens, success, pergunta_id, request_excerpt)
  VALUES
    (now() - interval '5 hours', 'planejamento-chat', 'claude-haiku-5-5', 10, 5, 15, true, '${P(1)}', 'quais matérias cálculo 1 libera?'),
    -- segunda chamada e ferramenta da mesma pergunta não viram outra pergunta
    (now() - interval '5 hours' + interval '2 seconds', 'planejamento-chat', 'claude-haiku-5-5', 10, 5, 15, true, '${P(1)}', 'quais matérias cálculo 1 libera?'),
    (now() - interval '5 hours' + interval '1 second', 'buscar-materias', 'gemini-embedding-001', 5, 0, 5, true, '${P(1)}', 'calculo 1'),
    (now() - interval '4 hours', 'chat-send', 'claude-haiku-5-5', 10, 5, 15, true, '${P(2)}', 'meu cpf é 000.000.000-00'),
    (now() - interval '3 hours', 'assistente-chat', 'claude-haiku-5-5', 10, 5, 15, true, '${P(3)}', 'me conta uma piada'),
    (now() - interval '2 hours', 'planejamento-chat', 'claude-haiku-5-5', 10, 5, 15, true, '${P(4)}', 'Adie a matéria MAT0025'),
    (now() - interval '1 hour', 'planejamento-chat', 'claude-haiku-5-5', 10, 5, 15, true, '${P(5)}', 'o que FGA0001 libera?'),
    -- chamadas de sistema e pergunta antiga ficam fora da fila
    (now() - interval '1 hour', 'planejamento-gerar-plano-dificuldade', 'claude-haiku-5-5', 10, 5, 15, true, '${P(6)}', '8 materias'),
    (now() - interval '90 days', 'planejamento-chat', 'sabia-4', 10, 5, 15, true, '${P(7)}', 'pergunta antiga');
`;

const item = (n: number, endpoint: string, horas: number, tema: string, extra = "") =>
    `jsonb_build_object('pergunta_id', '${P(n)}', 'endpoint', '${endpoint}', 'created_at', now() - interval '${horas} hours', 'tema', '${tema}'${extra})`;

const GRAVAR = `SELECT registrar_ai_pergunta_temas(jsonb_build_array(
    ${item(1, "planejamento-chat", 5, "pre_requisitos")},
    ${item(2, "chat-send", 4, "uso_do_site", ", 'sensivel', true")},
    ${item(3, "assistente-chat", 3, "fora_de_escopo")},
    ${item(4, "planejamento-chat", 2, "mover_materia", ", 'automatica', true")},
    ${item(5, "planejamento-chat", 1, "pre_requisitos")}));`;

const comoUsuario = (uid: string, query: string, setup: string): Job => ({
    setup: `${setup}
      SELECT set_config('request.jwt.claim.sub', '${uid}', true);
      SET LOCAL ROLE authenticated;`,
    query,
});

const CENARIOS = {
    pendentes: {
        setup: LOG,
        query: `SELECT pergunta_id, endpoint, texto FROM ai_perguntas_pendentes(40, 45)`,
    },
    pendentes_apos_gravar: {
        setup: `${LOG} ${GRAVAR}`,
        query: `SELECT count(*)::int AS n FROM ai_perguntas_pendentes(40, 45)`,
    },
    regravar: {
        setup: `${LOG} ${GRAVAR}`,
        query: `SELECT registrar_ai_pergunta_temas(jsonb_build_array(${item(1, "planejamento-chat", 5, "outro")})) AS gravadas,
                       (SELECT tema FROM ai_pergunta_temas WHERE pergunta_id = '${P(1)}') AS tema`,
    },
    sensivel_apagado: {
        setup: `${LOG} ${GRAVAR}`,
        query: `SELECT pergunta_id, request_excerpt FROM ai_usage_log
                 WHERE request_excerpt LIKE '%cpf%' OR request_excerpt LIKE '[removido%' ORDER BY pergunta_id`,
    },
    tema_invalido: {
        setup: LOG,
        query: `SELECT registrar_ai_pergunta_temas(jsonb_build_array(${item(1, "planejamento-chat", 5, "tema_novo")}))`,
    },
    metricas: comoUsuario(ADMIN, `SELECT get_ai_perguntas_metrics(30) AS m`, `${LOG} ${GRAVAR}`),
    metricas_sem_escopo: comoUsuario(ALUNO, `SELECT get_ai_perguntas_metrics(30)`, LOG),
    tabela_fechada: comoUsuario(ALUNO, `SELECT count(*) FROM ai_pergunta_temas`, LOG),
    fila_fechada: comoUsuario(ALUNO, `SELECT * FROM ai_perguntas_pendentes(40, 45)`, LOG),
    gravacao_fechada: comoUsuario(ALUNO, GRAVAR, LOG),
} satisfies Record<string, Job>;

describe("migration 20261116_ia_perguntas_temas", () => {
    const r = rodarCenarios(MIGRATIONS, CENARIOS);

    it("a fila traz uma linha por pergunta de rota de aluno, a mais recente primeiro", () => {
        expect(r("pendentes").rows).toEqual([
            { pergunta_id: P(5), endpoint: "planejamento-chat", texto: "o que FGA0001 libera?" },
            { pergunta_id: P(4), endpoint: "planejamento-chat", texto: "Adie a matéria MAT0025" },
            { pergunta_id: P(3), endpoint: "assistente-chat", texto: "me conta uma piada" },
            { pergunta_id: P(2), endpoint: "chat-send", texto: "meu cpf é 000.000.000-00" },
            { pergunta_id: P(1), endpoint: "planejamento-chat", texto: "quais matérias cálculo 1 libera?" },
        ]);
    });

    it("pergunta classificada sai da fila e não é regravada", () => {
        expect(r("pendentes_apos_gravar").rows).toEqual([{ n: 0 }]);
        expect(r("regravar").rows).toEqual([{ gravadas: 0, tema: "pre_requisitos" }]);
    });

    it("pergunta sensível tem o texto apagado do log", () => {
        expect(r("sensivel_apagado").rows).toEqual([{ pergunta_id: P(2), request_excerpt: "[removido: dado sensível]" }]);
    });

    it("tema fora da lista é recusado", () => {
        expect(r("tema_invalido").error).toMatch(/check constraint/);
    });

    it("métrica: ranking por tema com exemplos, fora de escopo à parte, sem texto sensível", () => {
        const m = r("metricas").rows![0].m;
        expect(m).toMatchObject({
            dias: 30, total: 5, digitadas: 4, automaticas: 1, continuacoes: 0,
            fora_de_escopo: 1, sensiveis_removidas: 1, pendentes: 0,
        });
        expect(m.por_tema).toEqual([
            { tema: "pre_requisitos", perguntas: 2, automaticas: 0, exemplos: ["o que FGA0001 libera?", "quais matérias cálculo 1 libera?"] },
            { tema: "mover_materia", perguntas: 1, automaticas: 1, exemplos: [] },
            { tema: "uso_do_site", perguntas: 1, automaticas: 0, exemplos: [] },
        ]);
        expect(m.fora_de_escopo_exemplos).toHaveLength(1);
        expect(m.fora_de_escopo_exemplos[0]).toMatchObject({ texto: "me conta uma piada", endpoint: "assistente-chat" });
        expect(JSON.stringify(m)).not.toContain("cpf");
    });

    it("só admin com escopo dashboard lê a métrica; tabela e funções de escrita fechadas", () => {
        expect(r("metricas_sem_escopo").error).toMatch(/forbidden/);
        expect(r("tabela_fechada").error).toMatch(/permission denied/);
        expect(r("fila_fechada").error).toMatch(/permission denied/);
        expect(r("gravacao_fechada").error).toMatch(/permission denied/);
    });
});
