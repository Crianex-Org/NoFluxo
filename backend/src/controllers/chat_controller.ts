/**
 * ChatController — Fase 1+2 do orquestrador de chat (docs/chatbot-orquestrador.md).
 *
 * POST /chat/send — roda o orquestrador (SDK @openai/agents, Fase 2) com sessão
 * persistida no Supabase (SupabaseSession, Fase 1). O cliente manda só a mensagem
 * nova; o histórico completo é reconstruído a partir da sessão antes de chamar o
 * modelo.
 *
 * session_id = uuid do usuário autenticado (auth.users.id), extraído do token, não do
 * corpo da requisição — evita que um cliente forje o histórico de outro usuário. O
 * e-mail (também do token) alimenta os atuadores que precisam resolver o id_user
 * legado (bigint) do aluno.
 *
 * Login obrigatório + cota diária de perguntas (utils/ia_acesso.ts): sem token
 * válido → 401 LOGIN_NECESSARIO antes de qualquer chamada ao modelo; a pergunta
 * é estornada se o orquestrador falhar.
 *
 * Filtro de escopo (services/chat/escopo_gate.ts): depois da cota e antes do
 * orquestrador, uma chamada curta decide se a mensagem é acadêmica. Fora do
 * escopo, responde a recusa padrão sem rodar o orquestrador; a pergunta conta
 * na cota (o filtro foi cobrado).
 *
 * Isolado do Darcy legado (PlanejadorAgenteService / /assistente/chat /
 * /planejamento/chat) — esta rota não toca nesses arquivos.
 */

import { EndpointController, RequestType } from "../interfaces";
import { Pair } from "../utils";
import { Request, Response } from "express";
import { run, RunContext } from "@openai/agents";
import { createControllerLogger } from "../utils/controller_logger";
import { executarComContextoIA, logAiToolCalls, logAiUsage, usageDoAgente, type LlmUsage, type ToolCallLog } from "../utils/ai_usage_logger";
import { exigirLoginIA, reservarPerguntaIA } from "../utils/ia_acesso";
import { SupabaseWrapper } from "../supabase_wrapper";
import { SupabaseSession } from "../services/chat/supabase_session";
import { createOrquestradorAgent } from "../services/chat/orquestrador_agent";
import { isMaritacaConfigured } from "../services/chat/model_provider";
import {
    RESPOSTA_FORA_DE_ESCOPO,
    avaliarEscopo,
    filtroEscopoLigado,
    ultimaRespostaDosItens,
} from "../services/chat/escopo_gate";
import { nomesDasMaterias } from "../services/chat/nomes_materias";
import { CLAUDE_MODELS } from "../config/claude";
import { AI_SEM_CREDITOS_BODY, isMaritacaSemCreditos } from "../config/maritaca_errors";

/** Última resposta da Darcy na sessão, como contexto do filtro; sem ela o filtro segue sozinho. */
async function ultimaRespostaDaSessao(session: SupabaseSession): Promise<string | undefined> {
    try {
        return ultimaRespostaDosItens(await session.getItems(6));
    } catch {
        return undefined;
    }
}

/**
 * Turnos anteriores que vão ao modelo. A sessão do aluno é contínua (uma por
 * usuário) e antes ia inteira em toda mensagem.
 */
const MAX_TURNOS_HISTORICO = 10;

export const ChatController: EndpointController = {
    name: "chat",
    routes: {
        send: new Pair(RequestType.POST, async (req: Request, res: Response) => {
            const logger = createControllerLogger("ChatController", "send");
            const startTime = Date.now();

            const usuario = await exigirLoginIA(req, res);
            if (!usuario) return;

            // turnos: reservado pra uma extensão futura (filtro de turno explícito no
            // AtuadorGrade) — desencapado do body agora, ainda não usado nesta task.
            const { message, curriculoCompleto, horarioLivre, codigosNaGrade, turnos: _turnos } = req.body ?? {};
            if (!message || typeof message !== "string" || !message.trim()) {
                return res.status(400).json({ error: "O campo 'message' é obrigatório." });
            }

            if (!isMaritacaConfigured()) {
                logger.error("Maritaca não configurada");
                return res.status(503).json({ error: "Serviço de chat indisponível." });
            }

            const pergunta = await reservarPerguntaIA(res, usuario);
            if (!pergunta) return;
            const ctxIA = { userId: usuario.id, perguntaId: pergunta.perguntaId };
            // Tools dos atuadores (medirTool): vão para ai_tool_calls, como no planejador.
            const toolCalls: ToolCallLog[] = [];
            // RunContext criado aqui (e não pelo run) para o usage acumulado —
            // orquestrador + atuadores + sub-execuções com revisor — continuar
            // acessível se o run lançar no meio.
            const contextoRun = new RunContext<unknown>();
            let usageEscopo: LlmUsage[] = [];

            try {
                const session = new SupabaseSession(usuario.id, { maxTurnos: MAX_TURNOS_HISTORICO });

                if (filtroEscopoLigado()) {
                    const escopo = await avaliarEscopo(message, await ultimaRespostaDaSessao(session));
                    usageEscopo = escopo.usage;
                    if (!escopo.dentro) {
                        logAiUsage({
                            endpoint: "chat-send",
                            durationMs: Date.now() - startTime,
                            success: true,
                            requestExcerpt: message,
                            usage: usageEscopo,
                            ...ctxIA,
                        });
                        if (pergunta.clienteSaiu()) return;
                        return res.status(200).json({ reply: RESPOSTA_FORA_DE_ESCOPO, cota: pergunta.cota, foraDeEscopo: true });
                    }
                }

                // Horário livre só faz sentido acompanhado de um período letivo ativo pra
                // consultar as turmas contra — mesma RPC já usada em
                // optativas_actuator.ts:filtrarPorOfertaAtiva, não inventar outra forma de
                // descobrir o período.
                let horarioLivreResolvido:
                    | { freeMaskStr: string; periodoAtivo: string; codigosNaGrade: string[] }
                    | undefined;
                if (typeof horarioLivre === "string" && horarioLivre) {
                    const { data: periodoAtivo } = await SupabaseWrapper.get().rpc("periodo_letivo_atual");
                    horarioLivreResolvido = {
                        freeMaskStr: horarioLivre,
                        periodoAtivo: periodoAtivo ?? "",
                        // Matérias já alocadas na grade: não recomendar de novo e não deixar
                        // valerem como pré-requisito (são do mesmo semestre).
                        codigosNaGrade: Array.isArray(codigosNaGrade)
                            ? codigosNaGrade.filter((c: unknown): c is string => typeof c === "string")
                            : [],
                    };
                }

                const orquestrador = createOrquestradorAgent(
                    usuario.email ?? "",
                    req.body?.contexto === "montador",
                    typeof curriculoCompleto === "string" ? curriculoCompleto : undefined,
                    horarioLivreResolvido
                );
                const resultado = await executarComContextoIA({ ...ctxIA, toolCalls }, () =>
                    run(orquestrador, message, { session, context: contextoRun })
                );

                // Usage acumulado do run inteiro (orquestrador + atuadores via
                // asTool + sub-execuções com revisor, ver sub_run.ts) — custo no
                // dashboard admin. usageDoAgente recalcula o total zerado.
                logAiUsage({
                    endpoint: "chat-send",
                    durationMs: Date.now() - startTime,
                    success: true,
                    requestExcerpt: message,
                    usage: [...usageEscopo, ...usageDoAgente(resultado.state?.usage ?? contextoRun.usage, CLAUDE_MODELS.AGENTE)],
                    ...ctxIA,
                });

                // Nomes dos códigos citados, para o chip do chat (ver nomes_materias.ts).
                const nomes = await nomesDasMaterias(resultado.finalOutput);

                // O modelo já respondeu (e cobrou): quem saiu gasta a pergunta, só não recebe a resposta.
                if (pergunta.clienteSaiu()) return;
                return res.status(200).json({ reply: resultado.finalOutput, cota: pergunta.cota, nomes });
            } catch (error) {
                await pergunta.estornar();
                // A pergunta volta para o aluno, mas o que o modelo já respondeu
                // até a falha foi cobrado: entra no custo como falha.
                logAiUsage({
                    endpoint: "chat-send",
                    durationMs: Date.now() - startTime,
                    success: false,
                    requestExcerpt: message,
                    usage: [...usageEscopo, ...usageDoAgente(contextoRun.usage, CLAUDE_MODELS.AGENTE)],
                    modeloPadrao: CLAUDE_MODELS.AGENTE,
                    erro: error,
                    ...ctxIA,
                });
                if (isMaritacaSemCreditos(error)) {
                    logger.error("Chat (orquestrador): Maritaca sem créditos ativos");
                    return res.status(503).json(AI_SEM_CREDITOS_BODY);
                }
                const msg = error instanceof Error ? error.message : String(error);
                logger.error(`Erro no chat: ${msg}`);
                return res.status(500).json({ error: `Erro interno no servidor: ${msg}` });
            } finally {
                logAiToolCalls(toolCalls, ctxIA.perguntaId);
            }
        }),
    },
};
