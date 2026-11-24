/**
 * Serviço do Agente Planejador — Executa ferramentas (tools) e loop de tool calling
 * com a API da Claude (Anthropic). Modelo em config/claude.ts.
 *
 * Responsabilidades:
 *   - Executores das 4 tools: consultar_plano, simular_cenario, ajustar_carga, mover_materia
 *   - Loop de tool calling: chamadas à Claude, coleta de resultados, feedback
 *   - Guard-rails: máx 5 iterações, histórico truncado em 20 mensagens
 *   - Normalização de códigos (trim + uppercase)
 *
 * Spec: docs/chat-agente-planejador-spec.md
 * Design: docs/chat-agente-planejador-design.md (status: aprovado 2026-07-04)
 */

import { createControllerLogger } from "../utils/controller_logger";
import { CLAUDE_MODELS, isClaudeConfigured } from "../config/claude";
import { chamarClaudeChat } from "./llm/claude_chat";
import type { PlanoFormaturav2 } from "../types/planejamento";
import {
    type MensagemChat,
    type AgenteContexto,
    type AgenteResultado,
    type LlmMessage,
    type ChamarLlmFn,
} from "./agente/context";
import {
    anexarUsageParcial,
    classificarResultadoTool,
    logAiToolCalls,
    type LlmUsage,
    type ToolCallLog,
} from "../utils/ai_usage_logger";
import { montarSystemPrompt } from "./agente/system_prompt";
import { consultarTurmasMateria } from "./agente/tools/materia_tools";
import { defaultRegistry } from "./agente/tools";
import { blocoDeFatos, limitarFatos, removerBlocoDeFatos, resumirResultadoTool, type FatoConsultado } from "./agente/fatos";

// Re-exports para compatibilidade com quem importa do service (controllers, testes).
export type {
    MensagemChat,
    RestricoesPlanoInternas,
    AgenteContexto,
    AgenteResultado,
    LlmMessage,
    ChamarLlmFn,
} from "./agente/context";

const logger = createControllerLogger("PlanejadorAgenteService", "conversar");

// =========================================================
// Constantes
// =========================================================

const MAX_ITERACOES = 5;
const MAX_HISTORICO = 20;

/** Prefixo do comando direto que responde sem LLM (consulta de turmas no banco). */
const COMANDO_TURMAS = "/turmas ";

/**
 * True quando a última mensagem do aluno é um comando direto respondido sem
 * LLM (`/turmas COD`). Os controllers usam isso para não gastar cota nem
 * registrar uso de IA — antes essas respostas iam para o ai_usage_log como
 * model 'desconhecido' com 0 tokens (~1s, o tempo da consulta ao banco).
 */
export function ehComandoDireto(historico: MensagemChat[]): boolean {
    const ultima = historico.slice(-MAX_HISTORICO).slice().reverse().find((m) => m.role === "user");
    return !!ultima && ultima.content.trim().toLowerCase().startsWith(COMANDO_TURMAS);
}

// =========================================================
// Executor de Tools — thin wrapper sobre o Tool Registry compartilhado.
// Mantido para compatibilidade (testes e chamadas internas via /planejamento/chat).
// =========================================================

export async function executarTool(
    nome: string,
    args: Record<string, unknown>,
    ctx: AgenteContexto
): Promise<{ resultado: string; planoAtualizado?: PlanoFormaturav2 }> {
    return defaultRegistry.execute(nome, args, ctx);
}

// =========================================================
// Serviço do Agente (Loop de Tool Calling)
// =========================================================

export class PlanejadorAgenteService {
    private chamarLlm: ChamarLlmFn;
    // Uso de tokens acumulado ao longo do loop de tool calling de UMA
    // chamada a conversar() — resetado no início dela (tracking de custo no
    // dashboard admin). Só é preenchido quando o LLM é a Claude de verdade
    // (this.chamarLlmClaude); um chamarLlm injetado (testes) não populariza.
    private usageCalls: LlmUsage[] = [];
    // Chamadas de ferramenta da conversa em curso (tabela ai_tool_calls).
    private toolCalls: ToolCallLog[] = [];

    constructor(chamarLlm?: ChamarLlmFn) {
        this.chamarLlm = chamarLlm || this.chamarLlmClaude.bind(this);
    }

    isAvailable(): boolean {
        return isClaudeConfigured();
    }

    private chamarLlmClaude(messages: any[], tools: any[]): Promise<LlmMessage> {
        return chamarClaudeChat({
            model: CLAUDE_MODELS.AGENTE,
            messages,
            tools,
            // Cada chamada do loop é cobrada à parte: entra no acumulador assim
            // que responde, para o parcial sobreviver a uma falha posterior.
            onUsage: (u) => this.usageCalls.push(u),
        });
    }

    async conversar(
        historico: MensagemChat[],
        ctx: AgenteContexto
    ): Promise<AgenteResultado> {
        // Reseta o acumulador de tokens desta chamada (tracking de custo).
        this.usageCalls = [];
        this.toolCalls = [];
        try {
            return await this.conversarSemReset(historico, ctx);
        } catch (erro) {
            // O que já foi cobrado antes da falha vai junto do erro: o
            // controller loga com success=false (ver usageParcialDoErro).
            throw anexarUsageParcial(erro, this.usageCalls);
        } finally {
            // Com sucesso ou falha: o que as tools devolveram nesta pergunta.
            logAiToolCalls(this.toolCalls);
        }
    }

    private async conversarSemReset(
        historico: MensagemChat[],
        ctx: AgenteContexto
    ): Promise<AgenteResultado> {
        // Truncar histórico nas últimas MAX_HISTORICO mensagens
        const historicoTruncado = historico.slice(-MAX_HISTORICO);

        // Interceptar comandos diretos (Bypass do LLM)
        const lastUserMsg = historicoTruncado.slice().reverse().find(m => m.role === "user");
        if (ehComandoDireto(historicoTruncado) && lastUserMsg) {
            const codigo = lastUserMsg.content.trim().substring(8).trim().toUpperCase();
            const turmasJson = await consultarTurmasMateria({ codigo });
            const turmasData = JSON.parse(turmasJson);

            // erro = falha; situacao = matéria inexistente ou sem turma (ver contrato no tool_registry).
            if (turmasData.erro || turmasData.situacao) {
                return {
                    reply: turmasData.erro ?? turmasData.mensagem,
                    restricoes: ctx.restricoes,
                    usage: this.usageCalls,
                    semLlm: true,
                };
            }

            const periodoStr = turmasData.periodo ? ` (${turmasData.periodo})` : '';
            const reply = `Aqui estão as turmas que encontrei para **${turmasData.codigo} - ${turmasData.nome_materia}**${periodoStr}:\n\n` + turmasData.turmas_recentes.join('\n');
            return {
                reply,
                restricoes: ctx.restricoes,
                usage: this.usageCalls,
                semLlm: true,
            };
        }

        const systemPrompt = montarSystemPrompt(ctx);

        // Tools do registry compartilhado, filtradas pelo contexto: as que dependem
        // de plano ficam ocultas quando o contexto é leve (ex: aba Assistente sem login).
        const tools = defaultRegistry.schemasFor(ctx);

        // Montar mensagens para o LLM
        // Respostas anteriores voltam com o que as tools devolveram naquele turno:
        // sem isso o modelo não via consulta nenhuma no histórico e "corrigia" a
        // resposta anterior dizendo que não tinha consultado (ver agente/fatos.ts).
        const mensagensLlm: any[] = [
            { role: "system", content: systemPrompt },
            ...historicoTruncado.map((m) => ({
                role: m.role,
                content: m.role === "assistant" && m.fatos?.length
                    ? `${m.content}\n\n${blocoDeFatos(m.fatos)}`
                    : m.content,
            })),
        ];
        const fatos: FatoConsultado[] = [];

        let planoAtualizado: PlanoFormaturav2 | undefined;
        let iteracao = 0;

        // Loop de tool calling
        while (iteracao < MAX_ITERACOES) {
            iteracao++;

            logger.info(
                `[Iteração ${iteracao}] Chamando LLM com ${mensagensLlm.length} mensagens`
            );

            // Chamar LLM
            const resposta = await this.chamarLlm(mensagensLlm, tools);

            // Se conteúdo direto, não há tool call — retornar resposta
            if (resposta.content && !resposta.tool_calls) {
                logger.info(
                    `[Iteração ${iteracao}] Resposta final (sem tool call): ${resposta.content.slice(0, 50)}...`
                );
                const fatosDoTurno = limitarFatos(fatos);
                return {
                    reply: removerBlocoDeFatos(resposta.content),
                    ...(fatosDoTurno.length > 0 ? { fatos: fatosDoTurno } : {}),
                    plano: planoAtualizado,
                    restricoes: ctx.restricoes,
                    usage: this.usageCalls,
                };
            }

            // Se há tool calls, executar
            if (resposta.tool_calls && resposta.tool_calls.length > 0) {
                // Adicionar resposta do assistente ao histórico
                mensagensLlm.push({
                    role: "assistant",
                    content: resposta.content,
                    // Blocos crus da Claude (inclui o raciocínio), devolvidos
                    // intactos junto dos resultados das tools.
                    provider_content: resposta.provider_content,
                    tool_calls: resposta.tool_calls.map((tc) => ({
                        id: tc.id,
                        type: "function",
                        function: {
                            name: tc.function.name,
                            arguments: tc.function.arguments,
                        },
                    })),
                });

                // Executar cada tool
                for (const toolCall of resposta.tool_calls) {
                    const nome = toolCall.function.name;
                    let args: Record<string, unknown> = {};
                    try {
                        args = JSON.parse(toolCall.function.arguments);
                    } catch {
                        args = {};
                    }

                    logger.info(
                        `[Iteração ${iteracao}] Executando tool: ${nome} com args: ${JSON.stringify(args)}`
                    );

                    const inicioTool = Date.now();
                    let execucao: Awaited<ReturnType<typeof executarTool>>;
                    try {
                        execucao = await executarTool(nome, args, ctx);
                    } catch (erroTool) {
                        this.toolCalls.push({ tool: nome, durationMs: Date.now() - inicioTool, resultadoChars: 0, vazio: false, erro: true });
                        throw erroTool;
                    }
                    const { resultado, planoAtualizado: novoPlano } = execucao;
                    fatos.push(resumirResultadoTool(nome, args, resultado));
                    this.toolCalls.push({
                        tool: nome,
                        durationMs: Date.now() - inicioTool,
                        resultadoChars: resultado.length,
                        ...classificarResultadoTool(resultado),
                    });
                    if (novoPlano) {
                        planoAtualizado = novoPlano;
                    }

                    // Adicionar resultado como mensagem de tool
                    mensagensLlm.push({
                        role: "tool",
                        tool_call_id: toolCall.id,
                        content: resultado,
                    });
                }

                // Continuar o loop
                continue;
            }

            // Caso anômalo: resposta sem conteúdo e sem tool calls
            logger.warn(`[Iteração ${iteracao}] Resposta anômala do LLM`);
            return {
                reply: "Desculpe, não consegui processar sua pergunta.",
                plano: planoAtualizado,
                restricoes: ctx.restricoes,
                usage: this.usageCalls,
            };
        }

        // Guard-rail: máximo de iterações atingido
        logger.warn(
            `[Agente] Máximo de iterações (${MAX_ITERACOES}) atingido`
        );
        return {
            reply: `Desculpe, não consegui concluir sua solicitação após ${MAX_ITERACOES} tentativas. Tente reformular sua pergunta.`,
            plano: planoAtualizado,
            restricoes: ctx.restricoes,
            usage: this.usageCalls,
        };
    }
}
