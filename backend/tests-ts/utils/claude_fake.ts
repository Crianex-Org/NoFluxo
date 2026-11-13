/**
 * Client da Claude de mentira para os testes do orquestrador.
 *
 * Os roteiros desses testes foram escritos no formato de Chat Completions
 * (`mockCreate(req)` devolve `{ choices: [{ message }], usage }`). Em vez de
 * reescrever cada roteiro, este fake traduz a requisição da Messages API para
 * aquele formato, chama o roteiro e traduz a resposta de volta — o adaptador
 * de produção (claude_agents_model.ts) e o SDK de agentes rodam de verdade.
 */

type Obj = Record<string, any>;

function paraChatCompletions(req: Obj): Obj {
    const messages: Obj[] = [];
    const system = Array.isArray(req.system) ? req.system.map((b: Obj) => b.text).join("") : req.system;
    if (system) messages.push({ role: "system", content: system });
    for (const m of req.messages as Obj[]) {
        if (typeof m.content === "string") {
            messages.push({ role: m.role, content: m.content });
            continue;
        }
        const blocos = m.content as Obj[];
        const texto = blocos.filter((b) => b.type === "text").map((b) => b.text).join("");
        if (m.role === "assistant") {
            const toolUses = blocos.filter((b) => b.type === "tool_use");
            messages.push({
                role: "assistant",
                content: texto || null,
                ...(toolUses.length > 0
                    ? {
                        tool_calls: toolUses.map((b) => ({
                            id: b.id,
                            type: "function",
                            function: { name: b.name, arguments: JSON.stringify(b.input ?? {}) },
                        })),
                    }
                    : {}),
            });
        } else {
            for (const b of blocos) {
                if (b.type === "tool_result") messages.push({ role: "tool", tool_call_id: b.tool_use_id, content: b.content });
            }
            if (texto) messages.push({ role: "user", content: texto });
        }
    }
    return {
        model: req.model,
        messages,
        ...(req.tools
            ? {
                tools: (req.tools as Obj[]).map((t) => ({
                    type: "function",
                    function: { name: t.name, description: t.description, parameters: t.input_schema },
                })),
            }
            : {}),
    };
}

function paraMensagemClaude(resposta: Obj): Obj {
    const message = resposta?.choices?.[0]?.message ?? {};
    const content: Obj[] = [];
    if (message.content) content.push({ type: "text", text: message.content });
    for (const tc of message.tool_calls ?? []) {
        content.push({ type: "tool_use", id: tc.id, name: tc.function.name, input: JSON.parse(tc.function.arguments || "{}") });
    }
    return {
        id: resposta?.id ?? "msg_fake",
        stop_reason: (message.tool_calls ?? []).length > 0 ? "tool_use" : "end_turn",
        content,
        usage: {
            input_tokens: resposta?.usage?.prompt_tokens ?? 0,
            output_tokens: resposta?.usage?.completion_tokens ?? 0,
        },
    };
}

/** `getClaudeClient()` falso: roteia `messages.create` para um roteiro de Chat Completions. */
export function clienteClaudeFake(roteiro: (req: any) => Promise<any>) {
    return {
        messages: {
            create: async (req: Obj) => paraMensagemClaude(await roteiro(paraChatCompletions(req))),
        },
    };
}
