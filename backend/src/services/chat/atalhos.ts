/**
 * Atalhos do `/chat/send` que respondem sem chamar o modelo.
 *
 * `/turmas COD` vem dos botões do Plano de Formatura ("ver turmas"): a resposta é
 * só a lista de turmas, então gastar uma chamada ao LLM não acrescenta nada.
 * Porte do bypass do loop legado (`planejador_agente.service.ts`, `conversar`),
 * com a mesma saída.
 */

import type { AgentInputItem } from "@openai/agents";
import type { Universidade } from "../../config/universidade";
import { consultarTurmasMateria } from "../agente/tools/materia_tools";

/** A mensagem é um atalho `/turmas`? Devolve o código, ou `null`. */
export function codigoDoAtalhoTurmas(message: string): string | null {
    const m = message.trim();
    if (!m.toLowerCase().startsWith("/turmas ")) return null;
    const codigo = m.substring(8).trim().toUpperCase();
    return codigo || null;
}

/**
 * Texto do `/turmas COD` a partir do resultado de `consultar_turmas_materia`.
 * Sem turma (ou matéria inexistente, ou código inválido) diz isso, em vez de
 * "Aqui estão as turmas…" seguido de nada. Turmas de períodos anteriores vêm
 * identificadas como referência. Usado também pelo loop legado do planejador.
 */
export function textoTurmasParaAluno(turmasData: Record<string, any>): string {
    if (turmasData.erro) return String(turmasData.erro);
    if (turmasData.erro_de_uso) return String(turmasData.erro_de_uso);
    const turmas: string[] = Array.isArray(turmasData.turmas_recentes) ? turmasData.turmas_recentes : [];
    const materia = `**${turmasData.codigo} - ${turmasData.nome_materia}**`;
    if (turmasData.situacao || turmas.length === 0) {
        return String(turmasData.mensagem ?? `Não encontrei turmas de ${materia}.`);
    }
    if (turmasData.aviso) {
        return (
            `Não encontrei turmas de ${materia} no período atual nem no próximo. ` +
            `Estas são as mais recentes registradas${turmasData.periodo ? ` (${turmasData.periodo})` : ""}, só como referência:\n\n` +
            turmas.join("\n")
        );
    }
    const periodoStr = turmasData.periodo ? ` (${turmasData.periodo})` : "";
    return `Aqui estão as turmas que encontrei para ${materia}${periodoStr}:\n\n` + turmas.join("\n");
}

/** Resposta do atalho `/turmas COD`, no catálogo da universidade do aluno. */
export async function responderAtalhoTurmas(codigo: string, universidade: Universidade): Promise<string> {
    return textoTurmasParaAluno(JSON.parse(await consultarTurmasMateria({ codigo }, universidade)));
}

/**
 * Itens de sessão de uma troca respondida fora do modelo — no mesmo formato que o
 * SDK grava, para a troca aparecer no `/chat/historico` e servir de contexto às
 * próximas mensagens.
 */
export function itensDaTroca(pergunta: string, resposta: string): AgentInputItem[] {
    return [
        { role: "user", content: pergunta },
        {
            type: "message",
            role: "assistant",
            status: "completed",
            content: [{ type: "output_text", text: resposta }],
        },
    ] as AgentInputItem[];
}
