/**
 * Chamada única de texto à Maritaca (Chat Completions compatível com OpenAI),
 * para classificações curtas como o filtro de escopo da Darcy.
 *
 * Os modelos S5 raciocinam por padrão (`reasoning_effort` xhigh) e o raciocínio
 * conta no limite de saída: com `max_tokens` pequeno o modelo gastaria tudo
 * pensando e voltaria sem texto. Por isso o esforço é passado explicitamente.
 * `temperature` não é enviada: com `reasoning_effort` none o s5-free só aceita o
 * padrão (1) e recusa 0 com HTTP 400 (visto em 17/11/2026).
 *
 * Docs: https://docs.maritaca.ai/pt/raciocinio
 */

import { MARITACA_URL } from "../../config/maritaca";
import type { LlmUsage } from "../../utils/ai_usage_logger";

export function isMaritacaTextoConfigurada(): boolean {
    return !!process.env.MARITACA_API_KEY;
}

export async function chamarMaritacaTexto(params: {
    model: string;
    prompt: string;
    maxTokens: number;
    timeoutMs: number;
    reasoningEffort?: "none" | "low" | "medium";
}): Promise<{ texto: string; usage: LlmUsage }> {
    const apiKey = process.env.MARITACA_API_KEY;
    if (!apiKey) throw new Error("MARITACA_API_KEY não configurada");

    const resposta = await fetch(MARITACA_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
        body: JSON.stringify({
            model: params.model,
            messages: [{ role: "user", content: params.prompt }],
            max_tokens: params.maxTokens,
            reasoning_effort: params.reasoningEffort ?? "none",
        }),
        signal: AbortSignal.timeout(params.timeoutMs),
    });
    if (!resposta.ok) {
        const corpo = await resposta.text().catch(() => "");
        throw new Error(`Maritaca API error: ${resposta.status} ${corpo.slice(0, 300)}`);
    }

    const json = (await resposta.json()) as {
        choices?: Array<{ message?: { content?: string | null } }>;
        usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
    };
    const prompt_tokens = json.usage?.prompt_tokens ?? 0;
    const completion_tokens = json.usage?.completion_tokens ?? 0;
    return {
        texto: json.choices?.[0]?.message?.content ?? "",
        usage: {
            model: params.model,
            prompt_tokens,
            completion_tokens,
            // Mesma falha já vista na Maritaca: total zerado com prompt/completion preenchidos.
            total_tokens: json.usage?.total_tokens || prompt_tokens + completion_tokens,
        },
    };
}
