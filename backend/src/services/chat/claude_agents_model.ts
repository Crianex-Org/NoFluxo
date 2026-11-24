/**
 * Modelo da Claude para o SDK @openai/agents (orquestrador do /chat/send).
 *
 * O SDK de agentes fala um protocolo próprio de itens (mensagens,
 * function_call, function_call_result); este adaptador converte a requisição
 * para a Messages API, chama a Claude pelo SDK oficial e converte a resposta
 * de volta. Um modelo só serve ao orquestrador e a todos os atuadores.
 *
 * Raciocínio (`thinking`): quando a resposta pede tools, os blocos crus da
 * Claude vão em `providerData.claude_content` do primeiro function_call e
 * voltam intactos na chamada seguinte, junto dos resultados — como a API
 * exige. Sem esse dado (ex.: item antigo da sessão), o turno é remontado só
 * com os tool_use. Nos turnos anteriores ao atual o `thinking` é retirado: a
 * assinatura dele não sobrevive ao corte do histórico da sessão.
 */

import Anthropic from "@anthropic-ai/sdk";
import { Usage } from "@openai/agents";
import type { AgentOutputItem, Model, ModelRequest, ModelResponse, StreamEvent } from "@openai/agents";
import { esforcoDoChat, getClaudeClient } from "../../config/claude";
import { CACHE_EFEMERO, comCacheNaUltimaTool, systemComCache, tokensDaClaude } from "../llm/claude_usage";

/** Teto de saída por chamada sem stream quando o agente não define maxTokens. */
const MAX_TOKENS_PADRAO = 16000;

type Item = Record<string, any>;

function textoDoConteudo(content: unknown): string {
    if (typeof content === "string") return content;
    if (!Array.isArray(content)) return "";
    return content
        .map((c: Item) => (typeof c?.text === "string" ? c.text : typeof c?.refusal === "string" ? c.refusal : ""))
        .join("");
}

function textoDoResultado(output: unknown): string {
    if (typeof output === "string") return output;
    if (Array.isArray(output)) return output.map(textoDoResultado).join("\n");
    if (output && typeof output === "object" && typeof (output as Item).text === "string") return (output as Item).text;
    return JSON.stringify(output ?? "");
}

function parseArgs(json: unknown): Record<string, unknown> {
    if (typeof json !== "string") return {};
    try {
        const v = JSON.parse(json);
        return v && typeof v === "object" ? v : {};
    } catch {
        return {};
    }
}

/** Itens do SDK de agentes → `system` + `messages` da Claude. */
export function paraRequisicaoClaude(request: Pick<ModelRequest, "systemInstructions" | "input">): {
    system: string;
    messages: Anthropic.MessageParam[];
} {
    const system: string[] = request.systemInstructions ? [request.systemInstructions] : [];
    const messages: Anthropic.MessageParam[] = [];
    if (typeof request.input === "string") {
        return { system: system.join("\n\n"), messages: [{ role: "user", content: request.input }] };
    }

    /** tool_use já emitidos por um bloco cru: os function_call irmãos não repetem. */
    const jaEmitidos = new Set<string>();
    const empurrar = (role: "user" | "assistant", blocos: Anthropic.ContentBlockParam[]) => {
        const ultima = messages[messages.length - 1];
        // Mesmo papel em sequência vira um turno só (tool_use e tool_result agrupados).
        if (ultima?.role === role && Array.isArray(ultima.content)) ultima.content.push(...blocos);
        else messages.push({ role, content: blocos });
    };

    const itens = request.input as Item[];
    // Começo do turno atual: a última mensagem do aluno. Só os function_call daqui
    // em diante levam o `thinking` cru; ver comentário no ramo de function_call.
    let inicioTurnoAtual = 0;
    itens.forEach((item, i) => {
        const tipo = item.type ?? (typeof item.role === "string" ? "message" : undefined);
        if (tipo === "message" && item.role === "user") inicioTurnoAtual = i;
    });

    for (const [indice, item] of itens.entries()) {
        const tipo = item.type ?? (typeof item.role === "string" ? "message" : undefined);
        if (tipo === "message") {
            const texto = textoDoConteudo(item.content);
            if (!texto) continue;
            if (item.role === "system" || item.role === "developer") system.push(texto);
            else empurrar(item.role === "assistant" ? "assistant" : "user", [{ type: "text", text: texto }]);
        } else if (tipo === "function_call") {
            if (jaEmitidos.has(item.callId)) continue;
            // A assinatura de um bloco `thinking` vale só para o começo exato da
            // conversa em que ele nasceu. A sessão do /chat/send corta os turnos mais
            // antigos (MAX_TURNOS_HISTORICO), e aí todo `thinking` guardado aponta
            // para um começo que não existe mais: a API recusa com 400 ("bound to a
            // different conversation") e o chat quebra da 12ª mensagem em diante. A
            // API só exige o `thinking` no laço de tools em andamento, então os
            // turnos anteriores vão sem ele (o texto e os tool_use ficam).
            const cruGuardado = item.providerData?.claude_content;
            const cru = Array.isArray(cruGuardado) && indice < inicioTurnoAtual
                ? cruGuardado.filter((b: Item) => b?.type !== "thinking" && b?.type !== "redacted_thinking")
                : cruGuardado;
            if (Array.isArray(cru)) {
                for (const b of cru) if (b?.type === "tool_use") jaEmitidos.add(b.id);
                messages.push({ role: "assistant", content: cru as Anthropic.ContentBlockParam[] });
            } else {
                empurrar("assistant", [
                    { type: "tool_use", id: item.callId, name: item.name, input: parseArgs(item.arguments) },
                ]);
            }
        } else if (tipo === "function_call_result") {
            empurrar("user", [
                { type: "tool_result", tool_use_id: item.callId, content: textoDoResultado(item.output) },
            ]);
        }
        // Demais itens (reasoning, hosted tools...) não existem neste fluxo.
    }

    return { system: system.join("\n\n"), messages };
}

/** Tools de função e handoffs do agente → tools da Claude. */
export function paraToolsClaude(request: Pick<ModelRequest, "tools" | "handoffs">): Anthropic.Tool[] {
    const tools: Anthropic.Tool[] = [];
    for (const t of request.tools as Item[]) {
        if (t.type !== "function") {
            throw new Error(`Tool do tipo "${t.type}" não é suportada pelo modelo Claude do orquestrador.`);
        }
        tools.push({
            name: t.name,
            description: t.description ?? "",
            input_schema: (t.parameters ?? { type: "object", properties: {} }) as Anthropic.Tool.InputSchema,
        });
    }
    for (const h of request.handoffs) {
        tools.push({
            name: h.toolName,
            description: h.toolDescription ?? "",
            input_schema: (h.inputJsonSchema ?? { type: "object", properties: {} }) as Anthropic.Tool.InputSchema,
        });
    }
    return tools;
}

/** Resposta da Claude → itens de saída do SDK de agentes. */
export function paraSaidaAgente(resposta: Anthropic.Message): AgentOutputItem[] {
    const toolUses = resposta.content.filter((b): b is Anthropic.ToolUseBlock => b.type === "tool_use");
    if (toolUses.length > 0) {
        return toolUses.map((b, i) => ({
            type: "function_call",
            callId: b.id,
            name: b.name,
            arguments: JSON.stringify(b.input ?? {}),
            status: "completed",
            // Só o primeiro carrega o turno cru; os demais são achados pelo id.
            ...(i === 0 ? { providerData: { claude_content: resposta.content } } : {}),
        })) as AgentOutputItem[];
    }

    const texto = resposta.stop_reason === "refusal"
        ? "Não consigo ajudar com esse pedido. Posso ajudar com o seu planejamento acadêmico."
        : resposta.content
            .filter((b): b is Anthropic.TextBlock => b.type === "text")
            .map((b) => b.text)
            .join("")
            .trim();
    return [{
        type: "message",
        role: "assistant",
        status: "completed",
        content: [{ type: "output_text", text: texto }],
    }] as AgentOutputItem[];
}

export class ClaudeAgentsModel implements Model {
    constructor(private readonly model: string) {}

    async getResponse(request: ModelRequest): Promise<ModelResponse> {
        if (request.outputType !== "text") {
            throw new Error("Saída estruturada (outputType) não é suportada pelo modelo Claude do orquestrador.");
        }
        const { system, messages } = paraRequisicaoClaude(request);
        const tools = paraToolsClaude(request);

        const resposta = await getClaudeClient().messages.create(
            {
                model: this.model,
                max_tokens: request.modelSettings?.maxTokens ?? MAX_TOKENS_PADRAO,
                output_config: { effort: esforcoDoChat() },
                // Cache de prompt: fim das tools, fim das instruções e fim da
                // conversa (ver claude_usage.ts e claude_chat.ts).
                cache_control: CACHE_EFEMERO,
                ...(system ? { system: systemComCache(system) } : {}),
                ...(tools.length > 0 ? { tools: comCacheNaUltimaTool(tools) } : {}),
                messages,
            },
            { signal: request.signal }
        );

        // inputTokens = entrada equivalente a preço cheio (cache já ponderado);
        // totalTokens = tokens reais. É o que vai ao ai_usage_log.
        const t = tokensDaClaude(resposta.usage);

        return {
            usage: new Usage({
                requests: 1,
                inputTokens: t.entradaCobravel,
                outputTokens: t.saida,
                totalTokens: t.totalReal,
                // Detalhe de cache: usageDoAgente soma por run para o ai_usage_log.
                inputTokensDetails: { cache_read_tokens: t.leituraCache, cache_creation_tokens: t.gravacaoCache },
            }),
            output: paraSaidaAgente(resposta),
            responseId: resposta.id,
        };
    }

    // O /chat/send roda sem stream; se alguém ligar, falha alto em vez de calar.
    // eslint-disable-next-line require-yield
    async *getStreamedResponse(_request: ModelRequest): AsyncIterable<StreamEvent> {
        throw new Error("Streaming não é suportado pelo modelo Claude do orquestrador.");
    }
}
