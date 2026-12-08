/**
 * Configuração central da API da Claude (Anthropic) — provedor do chat da Darcy
 * no planejador e na classificação de dificuldade.
 *
 * Os nomes de modelo ficam aqui (e são trocáveis por variável de ambiente, sem
 * deploy de código) porque é o nome gravado em `ai_usage_log.model` que casa
 * com `ai_pricing.model` no cálculo de custo do dashboard: modelo novo sem
 * linha em `ai_pricing` aparece no alerta "sem preço".
 *
 * Preços e catálogo: https://platform.claude.com/docs/en/about-claude/pricing
 */

import Anthropic from "@anthropic-ai/sdk";

export const CLAUDE_MODELS = {
    /**
     * Conversa multi-turno com tool calling (planejador / assistente). Haiku por
     * decisão de custo (13/11/2026); a qualidade é acompanhada por
     * `npm run ia:e2e`. Subir de modelo é só definir CLAUDE_MODEL_AGENTE.
     */
    AGENTE: process.env.CLAUDE_MODEL_AGENTE || "claude-haiku-5-5",

    /** Classificação de alto volume com saída em formato estrito. */
    CLASSIFICACAO: process.env.CLAUDE_MODEL_CLASSIFICACAO || "claude-haiku-5-5",

    /** Filtro de escopo da Darcy (escopo_gate.ts): uma resposta de 1 dígito por pergunta. */
    FILTRO_ESCOPO:
        process.env.CLAUDE_MODEL_FILTRO_ESCOPO || process.env.CLAUDE_MODEL_CLASSIFICACAO || "claude-haiku-5-5",
} as const;

export type EsforcoClaude = "low" | "medium" | "high";
const ESFORCOS: readonly EsforcoClaude[] = ["low", "medium", "high"];

/**
 * `output_config.effort` das conversas com tools (planejador e orquestrador).
 * O Haiku 5.5 não aceita temperature/top_p: effort é a alavanca de quanto o
 * modelo raciocina, quantas tools chama e quanto preâmbulo escreve.
 *
 * Padrão "low" desde 24/11/2026 (plans/2026-11-23_darcy-respostas-diretas.md,
 * fase 4): no ia:conversas, contra "medium", 22 x 21 turnos OK, -13%
 * caracteres, -22% tokens de saída e -20% tempo. Volta a "medium" sem deploy
 * de código com CLAUDE_EFFORT_CHAT=medium. Valor inválido cai no padrão.
 */
export function esforcoDoChat(): EsforcoClaude {
    const v = (process.env.CLAUDE_EFFORT_CHAT ?? "").trim().toLowerCase();
    return (ESFORCOS as readonly string[]).includes(v) ? (v as EsforcoClaude) : "low";
}

export function isClaudeConfigured(): boolean {
    return !!process.env.ANTHROPIC_API_KEY;
}

let client: Anthropic | undefined;
let clientKey: string | undefined;

/** Client único por chave (recriado se a chave mudar — rotação sem restart em teste). */
export function getClaudeClient(): Anthropic {
    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey) throw new Error("ANTHROPIC_API_KEY não configurada");
    if (!client || clientKey !== apiKey) {
        client = new Anthropic({ apiKey });
        clientKey = apiKey;
    }
    return client;
}

/**
 * True quando `err` é a recusa da Anthropic por falta de crédito na conta:
 * 402 `billing_error`, ou o 400 "credit balance is too low" que a API devolve
 * quando o saldo pré-pago zera.
 */
export function isClaudeSemCreditos(err: unknown): boolean {
    if (!(err instanceof Anthropic.APIError)) {
        // O SDK de agentes pode embrulhar o erro original em `cause`.
        const causa = err instanceof Error ? (err as { cause?: unknown }).cause : undefined;
        return causa !== undefined && causa !== err && isClaudeSemCreditos(causa);
    }
    if (err.status === 402 || err.type === "billing_error") return true;
    return err instanceof Anthropic.BadRequestError && /credit balance/i.test(err.message);
}
