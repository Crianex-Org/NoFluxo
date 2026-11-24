/**
 * Atuador de integralização/créditos — Fase 2 do orquestrador de chat
 * (docs/chatbot-orquestrador.md).
 *
 * Isolado e testável sozinho: só sabe responder sobre progresso de integralização
 * do aluno autenticado (percentual concluído, carga horária, obrigatórias
 * pendentes), lendo `historicos_usuarios` — a mesma tabela que a tool
 * `consultar_historico_aluno` do Darcy legado já usa (src/services/agente/tools/aluno_tools.ts)
 * — sem depender do pipeline pesado de contexto de plano (AgenteContexto).
 */

import { z } from "zod";
import { Agent, tool, OutputGuardrailTripwireTriggered } from "@openai/agents";
import type { OutputGuardrail, RunContext } from "@openai/agents";
import { runSubAgente } from "../sub_run";
import { SupabaseWrapper } from "../../../supabase_wrapper";
import { createMaritacaModel } from "../model_provider";
import { medirTool } from "../../../utils/ai_usage_logger";
import { calcularIntegralizacao, type CargaHorariaIntegralizada } from "../../integralizacao.service";

async function resolveIdUserPorEmail(email: string): Promise<string | null> {
    const { data, error } = await SupabaseWrapper.get()
        .from("users")
        .select("id_user")
        .eq("email", email)
        .maybeSingle();

    if (error || !data?.id_user) return null;
    return String(data.id_user);
}

export async function consultarIntegralizacao(email: string): Promise<string> {
    const idUser = await resolveIdUserPorEmail(email);
    if (!idUser) {
        return JSON.stringify({ situacao: "sem_cadastro", mensagem: "Não encontrei o cadastro deste usuário." });
    }

    const { data, error } = await SupabaseWrapper.get()
        .from("historicos_usuarios")
        .select(
            "matriz_curricular, percentual_conclusao, carga_horaria_integralizada, total_obrigatorias, total_obrigatorias_concluidas, total_obrigatorias_pendentes"
        )
        .eq("id_user", idUser)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();

    if (error) {
        return JSON.stringify({ erro: "Falha ao consultar integralização." });
    }
    if (!data) {
        return JSON.stringify({ aviso: "Nenhum histórico encontrado para este aluno ainda." });
    }

    // Horas exigidas pela matriz, com o mesmo cálculo da tela do Fluxograma. Sem
    // isso a resposta era "não consigo dizer quantas horas faltam", enquanto o
    // Plano de Formatura respondia o número (bateria manual de 24/11/2026).
    // Matriz não resolvida ou falha na consulta: segue só com o histórico.
    let cargaHoraria: Record<string, unknown> | null = null;
    try {
        const r = await calcularIntegralizacao(
            String(data.matriz_curricular ?? ""),
            (data.carga_horaria_integralizada as CargaHorariaIntegralizada | null) ?? null
        );
        if (r) {
            cargaHoraria = {
                exigida: horas(r.exigido),
                integralizada: horas(r.realizado),
                faltam: horas(r.faltam),
                faltamCreditos: Math.round(r.faltam.chTotal / 15),
                percentualPorHoras: r.pctTotal,
            };
        }
    } catch {
        cargaHoraria = null;
    }

    return JSON.stringify({
        // percentual_conclusao do histórico é por CONTAGEM de obrigatórias
        // (concluídas ÷ total), não por horas: o nome antigo, percentualConclusao,
        // fazia a resposta dizer "68,57% da integralização".
        percentualObrigatoriasConcluidas: data.percentual_conclusao ?? null,
        obrigatorias: {
            total: data.total_obrigatorias ?? null,
            concluidas: data.total_obrigatorias_concluidas ?? null,
            pendentes: data.total_obrigatorias_pendentes ?? null,
        },
        cargaHoraria: cargaHoraria ?? { integralizada: data.carga_horaria_integralizada ?? null, exigida: null },
        nota:
            "percentualObrigatoriasConcluidas conta disciplinas obrigatórias; cargaHoraria.percentualPorHoras é o progresso em horas. " +
            "Ao citar um percentual, diga a base. faltam não desconta as matérias em curso (1 crédito = 15 h).",
    });
}

function horas(c: { chObrigatoria: number; chOptativa: number; chComplementar: number; chTotal: number }) {
    return { total: c.chTotal, obrigatoria: c.chObrigatoria, optativa: c.chOptativa, complementar: c.chComplementar };
}

/**
 * Fase 3 — revisor numérico (docs/chatbot-orquestrador.md): guarda o resultado bruto
 * da última chamada à tool nesta closure (uma por agente/request — createIntegralizacaoAgent
 * é sempre chamado de novo por requisição) e compara com os números citados na
 * resposta final do agente. Heurística simples: todo número >1 na resposta precisa
 * aparecer literalmente nos dados consultados; senão, é tratado como possível
 * alucinação e o guardrail dispara.
 */
/**
 * Números citados num texto, como inteiros. Junta o separador de milhar do
 * português ("2.130" → 2130): sem isso "2.130 horas" virava 2 e 130, nenhum dos
 * dois nos dados, e o revisor reprovava TODA resposta de integralização
 * (reexecução cobrada e, na 2ª reprovação, a resposta de escalonamento no lugar
 * dos números certos). Decimais ("68,57" ou "68.57") continuam virando 68 e 57,
 * dos dois lados. Função pura.
 */
export function numerosDoTexto(texto: string): Set<number> {
    const semMilhar = texto.replace(/\b\d{1,3}(?:\.\d{3})+(?!\d|[.,]\d)/g, (m) => m.replace(/\./g, ""));
    return new Set((semMilhar.match(/\d+/g) ?? []).map(Number));
}

function criarRevisorNumerico(getUltimoResultadoTool: () => string | null): OutputGuardrail {
    return {
        name: "revisor_numerico_integralizacao",
        execute: async ({ agentOutput }) => {
            const ultimoResultadoTool = getUltimoResultadoTool();
            if (!ultimoResultadoTool) {
                return { tripwireTriggered: false, outputInfo: null };
            }

            const texto = typeof agentOutput === "string" ? agentOutput : JSON.stringify(agentOutput);
            const numerosNaResposta = numerosDoTexto(texto);
            const numerosNosDados = numerosDoTexto(ultimoResultadoTool);

            const numeroInventado = [...numerosNaResposta].find((n) => n > 1 && !numerosNosDados.has(n));
            if (numeroInventado !== undefined) {
                return {
                    tripwireTriggered: true,
                    outputInfo: {
                        motivo: `A resposta menciona o número ${numeroInventado}, que não aparece nos dados consultados (${ultimoResultadoTool}).`,
                    },
                };
            }
            return { tripwireTriggered: false, outputInfo: null };
        },
    };
}

export function createIntegralizacaoAgent(email: string): Agent {
    let ultimoResultadoTool: string | null = null;

    const consultarIntegralizacaoTool = tool({
        name: "consultar_integralizacao",
        description:
            "Consulta o progresso de integralização REAL do aluno autenticado: percentual concluído, carga horária integralizada e obrigatórias pendentes.",
        parameters: z.object({}),
        execute: async () => {
            const resultado = await medirTool("consultar_integralizacao", () => consultarIntegralizacao(email));
            ultimoResultadoTool = resultado;
            return resultado;
        },
    });

    return new Agent({
        name: "AtuadorIntegralizacao",
        instructions:
            "Você responde SOMENTE perguntas sobre integralização, créditos, carga horária ou progresso do aluno. " +
            "Chame a tool consultar_integralizacao UMA vez antes de responder — nunca invente números. " +
            "Para \"quanto falta\", use cargaHoraria.faltam (horas) e faltamCreditos. Ao citar um percentual, diga se é por horas ou por obrigatórias. " +
            "Responda em português brasileiro, direto e conciso.",
        model: createMaritacaModel(),
        tools: [consultarIntegralizacaoTool],
        outputGuardrails: [criarRevisorNumerico(() => ultimoResultadoTool)],
    });
}

/**
 * Resposta padrão de escalonamento da Fase 4 — nunca inventa nem repassa um número
 * que não sobreviveu ao revisor duas vezes seguidas.
 */
export const RESPOSTA_ESCALONAMENTO_FASE4 =
    "Não tenho certeza dos números pra essa pergunta agora — confira a integralização exata na tela de Fluxograma.";

function motivoDaReprovacao(erro: OutputGuardrailTripwireTriggered<any>): string {
    return (
        (erro.result.output.outputInfo as { motivo?: string } | null)?.motivo ??
        "a resposta não bateu com os dados consultados"
    );
}

/**
 * Fase 3 — roda o atuador e, se o revisor reprovar a resposta (alucinação numérica),
 * reexecuta UMA vez com o motivo da reprovação injetado no prompt.
 *
 * Fase 4 (condicional — docs/chatbot-orquestrador.md) — integralização é a categoria de
 * alto risco citada no plano (é matemática, não deveria ter margem de erro), então o
 * segundo gatilho da Fase 4 já vale sempre aqui. Só falta o primeiro: se a REEXECUÇÃO
 * também for reprovada pelo revisor (reprovou duas vezes seguidas), escalona pra
 * resposta padrão em vez de devolver um número não verificado ou estourar erro pro
 * usuário. Não roda em toda mensagem — só no caminho raro em que a 1ª tentativa já
 * falhou a revisão.
 */
export async function runIntegralizacaoComRevisao(
    agent: Agent,
    input: string,
    pai?: RunContext<unknown>
): Promise<string> {
    try {
        const resultado = await runSubAgente(agent, input, pai);
        return String(resultado.finalOutput ?? "");
    } catch (erro) {
        if (!(erro instanceof OutputGuardrailTripwireTriggered)) throw erro;

        const motivo = motivoDaReprovacao(erro);
        try {
            const resultadoCorrigido = await runSubAgente(
                agent,
                `${input}\n\n[Revisão automática] Sua resposta anterior foi rejeitada: ${motivo}. ` +
                    "Responda de novo, usando exatamente os números retornados pela tool consultar_integralizacao.",
                pai
            );
            return String(resultadoCorrigido.finalOutput ?? "");
        } catch (segundoErro) {
            if (!(segundoErro instanceof OutputGuardrailTripwireTriggered)) throw segundoErro;
            // Fase 4: reprovou duas vezes seguidas — escalona em vez de insistir de novo.
            return RESPOSTA_ESCALONAMENTO_FASE4;
        }
    }
}
