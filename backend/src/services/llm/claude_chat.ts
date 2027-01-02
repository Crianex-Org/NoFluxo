/**
 * Ponte entre o loop de tool calling do planejador (mensagens no formato de
 * Chat Completions, herdado da Maritaca) e a Messages API da Claude, via SDK
 * oficial.
 *
 * O loop continua guardando o histórico no formato antigo; aqui ele é
 * convertido a cada chamada. A resposta devolve, além de `content`/`tool_calls`,
 * os blocos crus da Claude em `provider_content` — o loop os repassa no turno
 * seguinte para que os blocos de raciocínio (`thinking`) voltem intactos junto
 * dos resultados das tools, como a API exige.
 */

import Anthropic from "@anthropic-ai/sdk";
import { esforcoDoChat, getClaudeClient } from "../../config/claude";
import type { LlmMessage } from "../agente/context";
import type { LlmUsage } from "../../utils/ai_usage_logger";
import { CACHE_EFEMERO, comCacheNaUltimaTool, systemComCache, tokensDaClaude } from "./claude_usage";

/** Teto de saída por chamada sem stream (cabe o raciocínio + a resposta). */
const MAX_TOKENS = 16000;

interface MensagemChatCompletions {
    role: string;
    content?: string | null;
    tool_calls?: Array<{ id: string; function: { name: string; arguments: string } }>;
    tool_call_id?: string;
    provider_content?: unknown;
}

interface ToolChatCompletions {
    function: { name: string; description?: string; parameters?: Record<string, unknown> };
}

function parseArgs(json: string): Record<string, unknown> {
    try {
        const v = JSON.parse(json);
        return v && typeof v === "object" ? v : {};
    } catch {
        return {};
    }
}

/** Converte as mensagens do loop para `system` + `messages` da Claude. */
export function paraMensagensClaude(mensagens: MensagemChatCompletions[]): {
    system: string;
    messages: Anthropic.MessageParam[];
} {
    const system: string[] = [];
    const messages: Anthropic.MessageParam[] = [];

    for (const m of mensagens) {
        if (m.role === "system") {
            if (m.content) system.push(m.content);
        } else if (m.role === "tool") {
            const resultado: Anthropic.ToolResultBlockParam = {
                type: "tool_result",
                tool_use_id: m.tool_call_id ?? "",
                content: m.content ?? "",
            };
            // Resultados de tools do mesmo turno vão juntos numa única mensagem.
            const anterior = messages[messages.length - 1];
            if (anterior?.role === "user" && Array.isArray(anterior.content)
                && anterior.content.every((b) => b.type === "tool_result")) {
                anterior.content.push(resultado);
            } else {
                messages.push({ role: "user", content: [resultado] });
            }
        } else if (m.role === "assistant") {
            if (Array.isArray(m.provider_content)) {
                messages.push({ role: "assistant", content: m.provider_content as Anthropic.ContentBlockParam[] });
                continue;
            }
            const blocos: Anthropic.ContentBlockParam[] = [];
            if (m.content) blocos.push({ type: "text", text: m.content });
            for (const tc of m.tool_calls ?? []) {
                blocos.push({ type: "tool_use", id: tc.id, name: tc.function.name, input: parseArgs(tc.function.arguments) });
            }
            if (blocos.length > 0) messages.push({ role: "assistant", content: blocos });
        } else if (m.content) {
            messages.push({ role: "user", content: m.content });
        }
    }

    return { system: system.join("\n\n"), messages };
}

export function paraToolsClaude(tools: ToolChatCompletions[]): Anthropic.Tool[] {
    return tools.map((t) => ({
        name: t.function.name,
        description: t.function.description ?? "",
        input_schema: (t.function.parameters ?? { type: "object", properties: {} }) as Anthropic.Tool.InputSchema,
    }));
}

/** Tokens da resposta no formato do `ai_usage_log` (ver claude_usage.ts). */
export function usageDaClaude(usage: Anthropic.Usage, model: string): LlmUsage {
    const t = tokensDaClaude(usage);
    return {
        model,
        prompt_tokens: t.entradaCobravel,
        completion_tokens: t.saida,
        total_tokens: t.totalReal,
        cache_read_tokens: t.leituraCache,
        cache_creation_tokens: t.gravacaoCache,
    };
}

/** Uma chamada do loop de tool calling. `usage` vai para o acumulador do chamador. */
export async function chamarClaudeChat(params: {
    model: string;
    messages: MensagemChatCompletions[];
    tools: ToolChatCompletions[];
    onUsage: (usage: LlmUsage) => void;
}): Promise<LlmMessage> {
    const { system, messages } = paraMensagensClaude(params.messages);
    const tools = paraToolsClaude(params.tools);

    const resposta = await getClaudeClient().messages.create({
        model: params.model,
        max_tokens: MAX_TOKENS,
        // Chat com tools: esforço configurável (config/claude.ts, padrão "low").
        output_config: { effort: esforcoDoChat() },
        // Cache de prompt em três pontos: fim das tools (igual para todos os
        // alunos do mesmo contexto), fim das instruções e, pelo marcador de
        // topo, fim da conversa — a 2ª e a 3ª chamada do loop de tools releem
        // tudo o que a anterior já mandou a 10% do preço.
        cache_control: CACHE_EFEMERO,
        ...(system ? { system: systemComCache(system) } : {}),
        ...(tools.length > 0 ? { tools: comCacheNaUltimaTool(tools) } : {}),
        messages,
    });

    params.onUsage(usageDaClaude(resposta.usage, params.model));

    if (resposta.stop_reason === "refusal") {
        return { role: "assistant", content: "Não consigo ajudar com esse pedido. Posso ajudar com o seu planejamento acadêmico." };
    }

    const texto = resposta.content
        .filter((b): b is Anthropic.TextBlock => b.type === "text")
        .map((b) => b.text)
        .join("")
        .trim();
    const toolUses = resposta.content.filter((b): b is Anthropic.ToolUseBlock => b.type === "tool_use");

    return {
        role: "assistant",
        content: texto || null,
        ...(toolUses.length > 0
            ? {
                tool_calls: toolUses.map((b) => ({
                    id: b.id,
                    function: { name: b.name, arguments: JSON.stringify(b.input ?? {}) },
                })),
                provider_content: resposta.content,
            }
            : {}),
    };
}

/**
 * Chamada única de texto (classificação, resumo). Devolve o texto e o uso cobrado.
 * `timeoutMs` corta a espera (sem retentativa) para quem está no caminho da resposta.
 */
export async function chamarClaudeTexto(params: {
    model: string;
    prompt: string;
    maxTokens: number;
    timeoutMs?: number;
}): Promise<{ texto: string; usage: LlmUsage }> {
    const resposta = await getClaudeClient().messages.create(
        {
            model: params.model,
            max_tokens: params.maxTokens,
            output_config: { effort: "low" },
            messages: [{ role: "user", content: params.prompt }],
        },
        params.timeoutMs ? { timeout: params.timeoutMs, maxRetries: 0 } : undefined
    );
    const texto = resposta.content
        .filter((b): b is Anthropic.TextBlock => b.type === "text")
        .map((b) => b.text)
        .join("");
    return { texto, usage: usageDaClaude(resposta.usage, params.model) };
}
