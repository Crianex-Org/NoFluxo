/**
 * Tools de leitura do HISTÓRICO/situação real do aluno (requiresPlano: true,
 * exceto consultar_modulo_livre_cursado, que acha o aluno pelo login).
 *
 * Dão ao agente acesso aos dados de banco do aluno como contexto: matérias
 * concluídas e em curso (do fluxograma_atual), integralização, e IRA/percentual
 * oficiais (de historicos_usuarios). Sem isso o agente adivinha — foi a origem
 * do bug "177 créditos".
 */

import { SupabaseWrapper } from "../../../supabase_wrapper";
import { buscarIdUserPorEmail, curriculoDoUltimoHistorico } from "../../chat/aluno_identidade";
import { lerFluxogramaAtual, parseFluxograma } from "../../plano_formatura.service";
import { norm, type AgenteContexto } from "../context";
import { consultarModuloLivreNoBanco, integralizadasDe } from "../modulo_livre_cursado";
import { universidadeDoContexto } from "../../universidade.service";
import type { AgentTool } from "../tool_registry";
import { resolverMateria, PROPRIEDADES_CODIGO_OU_NOME } from "../resolver_materia";

/**
 * Situação acadêmica resumida a partir do contexto (fluxograma + integralização).
 * Reutilizada no system prompt para ancorar TODA resposta em dados reais.
 */
export function resumoSituacaoAluno(ctx: AgenteContexto): Record<string, any> {
    const { completed, currentSemester } = parseFluxograma(ctx.fluxogramaAtual);
    const exig = ctx.exigidaMatriz || {};
    const integ = ctx.cargaHorariaIntegralizada || {};
    const total = Number(exig.total || 0);
    const feito = Number(integ.total || 0);
    const percentual = total > 0 ? Math.round((feito / total) * 100) : 0;

    return {
        semestreAtual: ctx.numeroPeriodo,
        // Progresso por CARGA HORÁRIA (horas feitas ÷ exigidas). Difere do
        // percentual por CONTAGEM de disciplinas obrigatórias (ver consultar_historico_aluno).
        percentualConcluidoPorHoras: percentual,
        integralizacaoHoras: {
            total: `${feito}/${total}`,
            obrigatoria: `${Number(integ.obrigatoria || 0)}/${Number(exig.obrigatoria || 0)}`,
            optativa: `${Number(integ.optativa || 0)}/${Number(exig.optativa || 0)}`,
            complementar: `${Number(integ.complementar || 0)}/${Number(exig.complementar || 0)}`,
        },
        totalConcluidas: completed.size,
        emCurso: currentSemester.map((m) => m.codigo),
    };
}

async function consultarHistoricoAluno(ctx: AgenteContexto): Promise<string> {
    const { completed, currentSemester } = parseFluxograma(ctx.fluxogramaAtual);
    const base = resumoSituacaoAluno(ctx);

    // Enriquecer com IRA/percentual OFICIAIS de historicos_usuarios (última entrada).
    let ira: number | null = null;
    let mediaPonderada: number | null = null;
    let percentualPorContagem: number | null = null;
    let obrigatoriasConcluidas: number | null = null;
    let totalObrigatorias: number | null = null;
    let obrigatoriasPendentes: number | null = null;
    try {
        const { data } = await SupabaseWrapper.get()
            .from("historicos_usuarios")
            .select("ira, media_ponderada, percentual_conclusao, total_obrigatorias, total_obrigatorias_concluidas, total_obrigatorias_pendentes")
            .eq("id_user", ctx.idUser)
            .order("created_at", { ascending: false })
            .limit(1)
            .maybeSingle();
        if (data) {
            ira = data.ira ?? null;
            mediaPonderada = data.media_ponderada ?? null;
            percentualPorContagem = data.percentual_conclusao ?? null;
            totalObrigatorias = data.total_obrigatorias ?? null;
            obrigatoriasConcluidas = data.total_obrigatorias_concluidas ?? null;
            obrigatoriasPendentes = data.total_obrigatorias_pendentes ?? null;
        }
    } catch {
        /* sem histórico salvo → segue com os dados do contexto */
    }

    return JSON.stringify({
        ...base,
        ira,
        mediaPonderada,
        // Progresso por CONTAGEM de disciplinas obrigatórias (concluídas ÷ total).
        // NÃO é horas — diverge de percentualConcluidoPorHoras de propósito.
        progressoObrigatorias: {
            concluidas: obrigatoriasConcluidas,
            total: totalObrigatorias,
            pendentes: obrigatoriasPendentes,
            percentualPorContagem,
        },
        nota_percentuais:
            "Há DUAS medidas de progresso e elas divergem de propósito: 'percentualConcluidoPorHoras' (base: CARGA HORÁRIA, ver integralizacaoHoras) e 'progressoObrigatorias.percentualPorContagem' (base: CONTAGEM de disciplinas obrigatórias). Ao citar um percentual, diga a base; NUNCA apresente um percentual ao lado de horas que não batem sem explicar que são métricas diferentes.",
        concluidas: [...completed].sort(),
        emCursoDetalhe: currentSemester.map((m) => ({ codigo: m.codigo, nome: m.nome ?? null })),
    });
}

function consultarStatusMateria(args: Record<string, unknown>, ctx: AgenteContexto): string {
    const codigo = typeof args.codigo === "string" ? norm(args.codigo) : "";
    if (!codigo) return JSON.stringify({ erro_de_uso: "Código da matéria não fornecido." });

    const { completed, currentSemester } = parseFluxograma(ctx.fluxogramaAtual);
    const pertenceAoCurriculo = ctx.materias.some((m) => norm(m.codigo) === codigo);

    let status: "concluida" | "em_curso" | "pendente" | "fora_do_curriculo";
    if (completed.has(codigo)) status = "concluida";
    else if (currentSemester.some((m) => norm(m.codigo) === codigo)) status = "em_curso";
    else if (pertenceAoCurriculo) status = "pendente";
    else status = "fora_do_curriculo";

    return JSON.stringify({ codigo, status, pertenceAoCurriculo });
}

/** Como a Darcy responde com o resultado (prompt legado e orquestrador). */
export const COMO_RESPONDER_MODULO_LIVRE_CURSADO =
    'Responda numa frase com as horas cursadas e, se vier tetoHoras, quantas contam (horasQueContam), dizendo que é estimativa; depois até 5 disciplinas e "e mais N" se houver outras.';

const SEM_HISTORICO = JSON.stringify({
    situacao: "sem_historico",
    mensagem: "Não encontrei o histórico do aluno. Ele precisa enviar o histórico no NoFluxo.",
});

async function fluxogramaDoBanco(idUser: string): Promise<unknown> {
    const { data, error } = await SupabaseWrapper.get()
        .from("dados_users")
        .select("fluxograma_atual")
        .eq("id_user", idUser)
        .maybeSingle();
    if (error) throw new Error(error.message);
    return data?.fluxograma_atual;
}

/**
 * Sem plano no contexto, o aluno é achado pelo e-mail do login. A matriz é a
 * mesma do fluxograma: a gravada no fluxograma_atual e, sem ela, a do histórico
 * mais recente. Erro de banco e fluxograma ilegível lançam (o registry devolve
 * `erro`), para não virarem "envie o histórico" nem "0 horas".
 */
async function consultarModuloLivreCursado(ctx: AgenteContexto): Promise<string> {
    const idUser = ctx.idUser || (await buscarIdUserPorEmail(ctx.emailAluno ?? ""));
    if (!idUser) return SEM_HISTORICO;

    const fluxograma = ctx.fluxogramaAtual || (await fluxogramaDoBanco(idUser));
    if (!fluxograma) return SEM_HISTORICO;
    const lido = lerFluxogramaAtual(fluxograma);
    if (!lido) throw new Error("fluxograma_atual do aluno ilegível");
    if (lido.disciplinas.length === 0) return SEM_HISTORICO;

    const curriculo = lido.matrizCurricular || (await curriculoDoUltimoHistorico(idUser));
    if (!curriculo) return SEM_HISTORICO;

    const r = await consultarModuloLivreNoBanco(
        curriculo,
        integralizadasDe(lido.disciplinas),
        await universidadeDoContexto(ctx)
    );
    if (!r) {
        return JSON.stringify({
            situacao: "sem_matriz",
            mensagem: `A matriz ${curriculo} não está cadastrada no NoFluxo, então não dá para separar o que é do curso.`,
        });
    }

    return JSON.stringify({
        ...r,
        criterio:
            "Estimativa do NoFluxo; o valor oficial é o do SIGAA. Entram disciplinas aprovadas, cumpridas ou dispensadas que não são obrigatórias nem optativas da matriz do aluno, nem por equivalência; matérias em curso não entram. horasQueContam limita horasCursadas ao teto de componentes eletivos da matriz (tetoHoras), quando ela informa.",
    });
}

export const consultarModuloLivreCursadoTool: AgentTool = {
    name: "consultar_modulo_livre_cursado",
    requiresPlano: false,
    schema: {
        type: "function",
        function: {
            name: "consultar_modulo_livre_cursado",
            description:
                "Quantas HORAS de módulo livre o aluno JÁ CURSOU, quantas devem contar (teto de componentes eletivos da matriz) e quais são as disciplinas (as que não são obrigatórias nem optativas do curso dele). Única fonte para 'quantas horas de módulo livre eu tenho?': o perfil não traz esse número. NÃO serve para sugerir módulo livre novo.",
            parameters: { type: "object", properties: {} },
        },
    },
    execute: async (_args, ctx) => ({ resultado: await consultarModuloLivreCursado(ctx) }),
};

export const consultarHistoricoAlunoTool: AgentTool = {
    name: "consultar_historico_aluno",
    requiresPlano: true,
    schema: {
        type: "function",
        function: {
            name: "consultar_historico_aluno",
            description:
                "Consulta a situação acadêmica REAL do aluno: matérias já concluídas e em curso, integralização (horas feitas/exigidas), IRA, média e percentual de conclusão. Use SEMPRE que o aluno perguntar sobre o que já fez, quanto falta, IRA/notas ou progresso.",
            parameters: { type: "object", properties: {} },
        },
    },
    execute: async (_args, ctx) => ({ resultado: await consultarHistoricoAluno(ctx) }),
};

export const consultarStatusMateriaTool: AgentTool = {
    name: "consultar_status_materia",
    requiresPlano: true,
    schema: {
        type: "function",
        function: {
            name: "consultar_status_materia",
            description:
                "Diz o status de UMA matéria no histórico do aluno: 'concluida', 'em_curso', 'pendente' (falta cursar, está no currículo) ou 'fora_do_curriculo'. Use para responder 'já fiz X?' ou 'ainda preciso de X?'. Aceita o código ou o nome da matéria.",
            parameters: {
                type: "object",
                properties: { ...PROPRIEDADES_CODIGO_OU_NOME },
            },
        },
    },
    execute: async (args, ctx) => {
        const r = await resolverMateria(args, ctx);
        if ("resultado" in r) return { resultado: r.resultado };
        return { resultado: consultarStatusMateria({ codigo: r.codigo }, ctx) };
    },
};
