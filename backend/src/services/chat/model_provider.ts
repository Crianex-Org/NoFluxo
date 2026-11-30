/**
 * Model provider do orquestrador de chat (docs/chatbot-orquestrador.md).
 *
 * Até 11/2026 o modelo era a Maritaca (protocolo de Chat Completions). Hoje é
 * a Claude, pelo adaptador em claude_agents_model.ts; os nomes
 * `createMaritacaModel`/`isMaritacaConfigured` ficaram por compatibilidade com
 * os agentes e testes que os importam.
 */

import type { Model } from "@openai/agents";
import { CLAUDE_MODELS, isClaudeConfigured } from "../../config/claude";
import { ClaudeAgentsModel } from "./claude_agents_model";

export function isMaritacaConfigured(): boolean {
    return isClaudeConfigured();
}

export function createMaritacaModel(): Model {
    if (!isClaudeConfigured()) {
        throw new Error("ANTHROPIC_API_KEY não configurada");
    }
    return new ClaudeAgentsModel(CLAUDE_MODELS.AGENTE);
}
