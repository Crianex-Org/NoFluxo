/**
 * Tools genéricas (requiresPlano: false) — só consultam o banco por código de
 * matéria, sem depender de um plano de formatura. Disponíveis em qualquer chat,
 * inclusive na aba Assistente sem login.
 */

import { SupabaseWrapper } from "../../../supabase_wrapper";
import { SabiaService } from "../../sabia.service";
import { hasPlanoContext, norm, type AgenteContexto } from "../context";
import { obterMatrizDoAluno } from "../matriz_optativas";
import { removeAccents } from "../../../utils/text.utils";
import type { AgentTool } from "../tool_registry";
import { UNIVERSIDADE_PADRAO, type Universidade } from "../../../config/universidade";
import { universidadeDoContexto } from "../../universidade.service";
import { resolverMateria, PROPRIEDADES_CODIGO_OU_NOME } from "../resolver_materia";
import { descreverPreRequisitos, preRequisitosPendentes } from "../prerequisitos";
import { buscarRanqueado, type ResultadoBusca, type TipoBusca } from "../busca_ranqueada";
import { obterPeriodoLetivo, proximoPeriodo, resolverPeriodoDeOferta } from "../../periodo_letivo.service";

/**
 * Executor de tool que aceita `codigo` OU `nome`: resolve o código antes (ver
 * resolver_materia.ts) e só então chama a consulta.
 */
function porCodigoOuNome(
    consulta: (codigo: string, ctx: AgenteContexto) => Promise<string>
): AgentTool["execute"] {
    return async (args, ctx) => {
        const r = await resolverMateria(args, ctx);
        if ("resultado" in r) return { resultado: r.resultado };
        return { resultado: await consulta(r.codigo, ctx) };
    };
}

// Instância única do proxy para o agente Python (busca semântica por embeddings).
const sabia = new SabiaService();

/**
 * Marcador `[TURMA|turma|docente|horario|local|vagas|periodo|COD|IDTURMA]` que o
 * chat desenha como card (contrato em `docs/darcy-unificada.md`, "Ações no chat").
 * `|` e `]` dentro de um campo quebrariam o parser do app, então viram espaço.
 */
export function marcadorTurma(t: {
    turma: string;
    docente: string;
    horario: string;
    local: string;
    vagas: string;
    periodo: string;
    codigo: string;
    idTurma: number | string | null | undefined;
}): string {
    const campo = (v: unknown) => String(v ?? "").replace(/[|\][\n\r]/g, " ").trim();
    return `[TURMA|${[
        t.turma,
        t.docente,
        t.horario,
        t.local,
        t.vagas,
        t.periodo,
        t.codigo,
        t.idTurma ?? "",
    ]
        .map(campo)
        .join("|")}]`;
}

const PERIODO_VALIDO = /^\d{4}\.[1-4]$/;
const COLUNAS_TURMA = "id_turmas, turma, docente, horario, local, vagas_ofertadas, vagas_ocupadas, ano_periodo";

/**
 * Executor cru — também usado pelo atalho `/turmas CODIGO` (bypass do LLM).
 *
 * O scraping coleta o período vigente E o seguinte (scrape_turmas_lite.yml), então a
 * tool olha os dois: no Plano de Formatura o "próximo semestre" é o seguinte, e o
 * Darcy dizia não ter a oferta dele mesmo com ela no banco. Com `periodo`, olha só
 * aquele. `oferta_publicada` separa "o SIGAA ainda não publicou o período" de
 * "publicou, mas esta matéria não tem turma nele". O código só é único dentro da
 * universidade (20261125c).
 */
export async function consultarTurmasMateria(
    args: Record<string, unknown>,
    universidade: Universidade = UNIVERSIDADE_PADRAO
): Promise<string> {
    const codigo = typeof args.codigo === "string" ? norm(args.codigo) : "";
    if (!codigo) return JSON.stringify({ erro_de_uso: "Código da matéria não fornecido." });
    const periodoPedido = typeof args.periodo === "string" ? args.periodo.trim() : "";
    if (periodoPedido && !PERIODO_VALIDO.test(periodoPedido)) {
        return JSON.stringify({ erro_de_uso: `Período inválido: ${periodoPedido}. Use AAAA.N (ex: 2027.1).` });
    }

    try {
        const supabase = SupabaseWrapper.get();
        const { data: materiaData, error: materiaError } = await supabase
            .from("materias")
            .select("id_materia, nome_materia")
            .eq("universidade", universidade)
            .eq("codigo_materia", codigo)
            .maybeSingle();

        if (materiaError) return JSON.stringify({ erro: `Falha ao consultar turmas da matéria ${codigo}.` });
        if (!materiaData) {
            return JSON.stringify({ situacao: "materia_inexistente", mensagem: `Não existe matéria com o código ${codigo}.` });
        }

        // Período de referência do calendário (em férias já é o próximo) e o seguinte.
        const atual = (await obterPeriodoLetivo(supabase)).periodo;
        const periodos = periodoPedido ? [periodoPedido] : [atual, proximoPeriodo(atual)];

        // Oferta publicada = o período tem QUALQUER turma coletada, de qualquer matéria.
        const ofertaPublicada: Record<string, boolean> = {};
        await Promise.all(
            periodos.map(async (p) => {
                const { data } = await supabase.from("turmas").select("id_turmas").eq("ano_periodo", p).limit(1);
                ofertaPublicada[p] = (data?.length ?? 0) > 0;
            })
        );

        let turmasRows: any[] = [];
        let turmasError: unknown = null;
        for (const p of periodos) {
            const { data, error } = await supabase
                .from("turmas")
                .select(COLUNAS_TURMA)
                .eq("id_materia", materiaData.id_materia)
                .eq("ano_periodo", p)
                .limit(10);
            if (error) turmasError = error;
            turmasRows.push(...(data ?? []));
        }

        // Sem turma nos períodos olhados: as mais recentes registradas, só como referência.
        let referenciaHistorica = false;
        if (turmasRows.length === 0 && !periodoPedido) {
            const { data: fallbackRows } = await supabase
                .from("turmas")
                .select(COLUNAS_TURMA)
                .eq("id_materia", materiaData.id_materia)
                .order("ano_periodo", { ascending: false })
                .limit(10);
            turmasRows = fallbackRows ?? [];
            referenciaHistorica = turmasRows.length > 0 && periodos.length > 0;
        }

        if (turmasError && turmasRows.length === 0) return JSON.stringify({ erro: `Falha ao consultar turmas da matéria ${codigo}.` });
        if (turmasRows.length === 0) {
            return JSON.stringify({
                situacao: "sem_turmas",
                codigo,
                nome_materia: materiaData.nome_materia,
                ...(periodos.length > 0 ? { oferta_publicada: ofertaPublicada } : {}),
                mensagem:
                    `Não encontrei turmas de ${codigo} - ${materiaData.nome_materia}${periodos.length ? ` em ${periodos.join(" nem em ")}` : ""}.` +
                    periodos
                        .filter((p) => !ofertaPublicada[p])
                        .map((p) => ` A oferta de ${p} ainda não foi publicada no SIGAA.`)
                        .join(""),
            });
        }

        const turmasFormatadas = turmasRows.map((t) =>
            marcadorTurma({
                turma: t.turma || "?",
                docente: t.docente || "A definir",
                horario: t.horario || "?",
                local: t.local || "?",
                vagas: `${t.vagas_ocupadas ?? "?"}/${t.vagas_ofertadas ?? "?"}`,
                periodo: t.ano_periodo || "",
                codigo,
                idTurma: t.id_turmas,
            })
        );
        const periodosComTurma = [...new Set(turmasRows.map((t) => String(t.ano_periodo ?? "")).filter(Boolean))];

        return JSON.stringify({
            codigo,
            nome_materia: materiaData.nome_materia,
            periodo: periodosComTurma.join(" e ") || null,
            ...(atual ? { periodo_atual: atual } : {}),
            ...(periodos.length > 0 ? { oferta_publicada: ofertaPublicada } : {}),
            ...(referenciaHistorica
                ? {
                      aviso: `Sem turma em ${periodos.join(" nem em ")}. Estas turmas são de períodos anteriores: mostre só como referência e diga isso ao aluno.`,
                  }
                : {}),
            instrucao_llm:
                "Para exibir as turmas, COPIE E COLE EXATAMENTE as linhas [TURMA|...] abaixo, uma por linha, sem alterar nada dentro dos colchetes (o app desenha o card e usa o código e o id da turma para a ação \"Usar esta turma\"). Nunca escreva um [TURMA|...] que não veio desta tool. Cada linha traz o período da turma: se o aluno perguntou de um semestre, mostre só as daquele período. Se oferta_publicada de um período for false, diga que a oferta dele ainda não saiu no SIGAA; se for true e não houver turma da matéria nele, diga que ela não foi ofertada nesse período.",
            turmas_recentes: turmasFormatadas,
        });
    } catch (e) {
        return JSON.stringify({ erro: `Falha ao consultar turmas da matéria ${codigo}.` });
    }
}

export async function consultarInformacoesMateria(
    args: Record<string, unknown>,
    universidade: Universidade,
    ctx?: AgenteContexto
): Promise<string> {
    const codigo = typeof args.codigo === "string" ? norm(args.codigo) : "";
    if (!codigo) return JSON.stringify({ erro_de_uso: "Código da matéria não fornecido." });

    try {
        const supabase = SupabaseWrapper.get();
        const { data, error } = await supabase
            .from("materias")
            .select("id_materia, nome_materia, ementa, departamento, carga_horaria")
            .eq("universidade", universidade)
            .eq("codigo_materia", codigo)
            .maybeSingle();

        if (error) return JSON.stringify({ erro: `Falha ao consultar informações da matéria ${codigo}.` });
        if (!data) {
            return JSON.stringify({ situacao: "materia_inexistente", mensagem: `Não existe matéria com o código ${codigo}.` });
        }

        // Pré-requisitos com o status do aluno quando o histórico é conhecido
        // (plano carregado ou matriz achada pelo login).
        const { data: preRows } = await supabase
            .from("pre_requisitos")
            .select("expressao_logica")
            .eq("id_materia", data.id_materia);
        const matriz = ctx ? await obterMatrizDoAluno(ctx) : null;
        const preRequisitos = await descreverPreRequisitos(
            (preRows ?? []) as Array<{ expressao_logica: unknown }>,
            matriz ? { concluidas: matriz.concluidas, emCurso: matriz.emCurso } : undefined,
            universidade
        );

        return JSON.stringify({
            codigo,
            nome_materia: data.nome_materia,
            departamento: data.departamento,
            carga_horaria: data.carga_horaria,
            pre_requisitos: preRequisitos.tem_pre_requisito
                ? preRequisitos
                : { tem_pre_requisito: false, mensagem: "Nenhum pré-requisito cadastrado para esta matéria." },
            ementa: data.ementa || "Não cadastrada.",
            aviso: "Para dificuldade percebida ou recomendação de outros alunos, use a tool consultar_opinioes_disciplina.",
        });
    } catch (e) {
        return JSON.stringify({ erro: `Falha ao consultar informações da matéria ${codigo}.` });
    }
}

export const consultarInformacoesMateriaTool: AgentTool = {
    name: "consultar_informacoes_materia",
    requiresPlano: false,
    schema: {
        type: "function",
        function: {
            name: "consultar_informacoes_materia",
            description:
                "Busca a ementa oficial e os PRÉ-REQUISITOS da matéria (com o status do aluno em cada um, quando o histórico é conhecido). Aceita o código ou o nome da matéria. (Para dificuldade percebida ou recomendação de outros alunos, use consultar_opinioes_disciplina).",
            parameters: {
                type: "object",
                properties: { ...PROPRIEDADES_CODIGO_OU_NOME },
            },
        },
    },
    execute: porCodigoOuNome(async (codigo, ctx) =>
        consultarInformacoesMateria({ codigo }, await universidadeDoContexto(ctx), ctx)
    ),
};

/**
 * Agregados reais de avaliações de alunos por disciplina — nunca por professor.
 * Lê só a view pública `materias_estatisticas_avaliacoes` (sem texto livre, sem
 * professor); não consulta a tabela crua `avaliacoes_disciplinas` em hipótese
 * alguma, para não expor feedback verbatim nem dado ligado a professor.
 */
export async function consultarOpinioesDisciplina(
    args: Record<string, unknown>,
    universidade: Universidade
): Promise<string> {
    const codigo = typeof args.codigo === "string" ? norm(args.codigo) : "";
    if (!codigo) return JSON.stringify({ erro_de_uso: "Código da matéria não fornecido." });

    try {
        const supabase = SupabaseWrapper.get();
        const { data: materiaData, error: materiaError } = await supabase
            .from("materias")
            .select("id_materia, nome_materia")
            .eq("universidade", universidade)
            .eq("codigo_materia", codigo)
            .maybeSingle();

        if (materiaError) return JSON.stringify({ erro: `Falha ao consultar opiniões da matéria ${codigo}.` });
        if (!materiaData) {
            return JSON.stringify({ situacao: "materia_inexistente", mensagem: `Não existe matéria com o código ${codigo}.` });
        }

        const { data, error } = await supabase
            .from("materias_estatisticas_avaliacoes")
            .select("n_avaliacoes, dificuldade_media, dificuldade_desvio_padrao, pct_recomendaria, carga_atividades_media, distribuicao_material")
            // A view agrupa por id_materia: pelo código viriam as duas universidades.
            .eq("id_materia", materiaData.id_materia)
            .maybeSingle();

        if (error) {
            return JSON.stringify({ erro: `Falha ao consultar opiniões da matéria ${codigo}.` });
        }

        if (!data || !data.n_avaliacoes) {
            return JSON.stringify({
                codigo,
                nome_materia: materiaData.nome_materia,
                n_avaliacoes: 0,
                aviso: "Nenhuma avaliação de aluno registrada para esta disciplina ainda.",
            });
        }

        // Desvio padrão alto (escala 1-6) sinaliza opinião dividida — a média
        // sozinha esconderia isso, e com este recurso não há como distinguir se a
        // divisão vem de professor/turma (fora de escopo aqui) ou de outro fator.
        const LIMIAR_DESVIO_ALTO = 1.3;
        const opiniaoDividida = data.dificuldade_desvio_padrao != null && data.dificuldade_desvio_padrao > LIMIAR_DESVIO_ALTO;

        return JSON.stringify({
            codigo,
            nome_materia: materiaData.nome_materia,
            n_avaliacoes: data.n_avaliacoes,
            dificuldade_media: data.dificuldade_media,
            dificuldade_desvio_padrao: data.dificuldade_desvio_padrao,
            dificuldade_escala: "1 (muito fácil) a 6 (nível god)",
            opiniao_dividida: opiniaoDividida,
            pct_recomendaria: data.pct_recomendaria,
            carga_atividades_media: data.carga_atividades_media,
            carga_atividades_escala: "1 (muito leve) a 5 (exagerada)",
            distribuicao_material: data.distribuicao_material,
            instrucao_llm:
                `Estes são agregados estatísticos de avaliações reais de alunos sobre a DISCIPLINA (nunca sobre professor específico). Responda só o aspecto que o aluno perguntou (ex: dificuldade), sem listar todas as métricas, e diga quantas avaliações há (n_avaliacoes). Se n_avaliacoes for menor que 5, deixe claro que a amostra é pequena e pode não ser representativa. Não invente opiniões além destes números, e não fale de professores individuais mesmo que o aluno pergunte por nome.${opiniaoDividida ? " opiniao_dividida=true: avise explicitamente que as opiniões dos alunos variam bastante nessa disciplina (desvio padrão alto), então a média pode não representar bem a experiência de um aluno específico." : ""} Responda em texto corrido (sem lista com hífen/bullet), como nas outras respostas do chat.`,
        });
    } catch (e) {
        return JSON.stringify({ erro: `Falha ao consultar opiniões da matéria ${codigo}.` });
    }
}

export const consultarOpinioesDisciplinaTool: AgentTool = {
    name: "consultar_opinioes_disciplina",
    requiresPlano: false,
    schema: {
        type: "function",
        function: {
            name: "consultar_opinioes_disciplina",
            description:
                "Busca agregados estatísticos de avaliações reais de alunos sobre uma disciplina: dificuldade percebida, % que recomendaria, carga de atividades e qualidade do material. Use quando o aluno perguntar 'o que acham de X', dificuldade, se vale a pena cursar, etc. Aceita o código ou o nome da matéria. Nunca traz dado por professor.",
            parameters: {
                type: "object",
                properties: { ...PROPRIEDADES_CODIGO_OU_NOME },
            },
        },
    },
    execute: porCodigoOuNome(async (codigo, ctx) =>
        consultarOpinioesDisciplina({ codigo }, await universidadeDoContexto(ctx))
    ),
};

type MateriaBusca = { codigo: string; nome: string; similaridade: number };

/**
 * Mantém só as matérias com turma ofertada no período letivo ativo.
 * Usado quando o chat está embutido no Montador de Grade (ctx.apenasComOferta):
 * não faz sentido recomendar optativa que o aluno não consegue matricular agora.
 */
async function filtrarPorOfertaAtiva(materias: MateriaBusca[], universidade: Universidade): Promise<MateriaBusca[]> {
    const codigos = materias.map((m) => norm(m.codigo)).filter(Boolean);
    if (codigos.length === 0) return [];

    const supabase = SupabaseWrapper.get();
    const { periodoOferta: periodo } = await resolverPeriodoDeOferta(supabase, await obterPeriodoLetivo(supabase));

    const { data: mats } = await supabase
        .from("materias")
        .select("id_materia, codigo_materia")
        .eq("universidade", universidade)
        .in("codigo_materia", codigos);
    const idPorCodigo = new Map<string, number>(
        (mats ?? []).map((m: any) => [norm(m.codigo_materia), Number(m.id_materia)])
    );
    const ids = [...idPorCodigo.values()];
    if (ids.length === 0) return [];

    const { data: turmas } = await supabase
        .from("turmas")
        .select("id_materia")
        .eq("ano_periodo", periodo)
        .in("id_materia", ids);
    const idsComOferta = new Set<number>((turmas ?? []).map((t: any) => Number(t.id_materia)));

    return materias.filter((m) => {
        const id = idPorCodigo.get(norm(m.codigo));
        return id != null && idsComOferta.has(id);
    });
}

async function buscarMateriasUnb(args: Record<string, unknown>, ctx: AgenteContexto): Promise<string> {
    const raw = Array.isArray(args.termos_busca) ? args.termos_busca : [];
    const termos = raw
        .filter((t): t is string => typeof t === "string" && t.trim().length > 0)
        .map(t => removeAccents(t.trim()).toUpperCase());

    if (termos.length === 0) {
        return JSON.stringify({ erro_de_uso: "Informe ao menos um termo de busca em 'termos_busca'." });
    }

    // Busca ranqueada (busca_ranqueada.ts): com a matriz do aluno, as optativas
    // são comparadas direto com os termos e não disputam vaga com o catálogo.
    // Sem matriz ou com o Python antigo, segue o caminho de antes, abaixo.
    const tipo: TipoBusca = args.tipo === "optativas" || args.tipo === "modulo_livre" ? args.tipo : "ambos";
    const matrizRanqueada = await obterMatrizDoAluno(ctx);
    if (matrizRanqueada) {
        const termosOriginais = raw.filter((t): t is string => typeof t === "string" && t.trim().length > 0).map((t) => t.trim());
        const r = await buscarRanqueado({
            termos: termosOriginais,
            tipo,
            matriz: matrizRanqueada,
            apenasComOferta: !!ctx.apenasComOferta,
            sabia,
        });
        if (r) return respostaRanqueada(r, tipo);
    }

    let materias = await sabia.buscarMaterias(termos);

    if (ctx.apenasComOferta && materias.length > 0) {
        materias = await filtrarPorOfertaAtiva(materias, await universidadeDoContexto(ctx));
        if (materias.length === 0) {
            return JSON.stringify({
                aviso: "Nenhuma disciplina sobre esse tema tem turma ofertada no período atual.",
                materias: [],
            });
        }
    }

    if (materias.length === 0) {
        return JSON.stringify({
            aviso: "Nenhuma disciplina encontrada (ou o serviço de busca semântica está indisponível).",
            materias: [],
        });
    }

    const matriz = await obterMatrizDoAluno(ctx);
    if (!matriz) {
        // Sem plano e sem matriz achada pelo login: não há como dizer o que é
        // optativa do curso — o modelo precisa saber disso para não afirmar.
        return JSON.stringify({
            matriz_considerada: false,
            materias,
            aviso_matriz:
                "A matriz curricular do aluno não está disponível (sem histórico enviado ou sem login). Não diga que estas são optativas do curso dele; para recomendar optativas do curso, peça que ele envie o histórico.",
        });
    }

    // Busca semântica é no catálogo inteiro e devolve até 25: completa com as
    // optativas da matriz cujo nome contém algum termo (recall barato, sem I/O).
    const vistos = new Set(materias.map((m) => norm(m.codigo)));
    let porNome: MateriaBusca[] = [...matriz.optativas.values()]
        .filter((o) => !vistos.has(o.codigo) && termos.some((t) => removeAccents(o.nome).toUpperCase().includes(t)))
        .slice(0, 10)
        .map((o) => ({ codigo: o.codigo, nome: o.nome, similaridade: 0 }));
    // As da busca semântica já passaram pelo filtro de oferta; as achadas pelo nome não.
    if (ctx.apenasComOferta && porNome.length > 0) {
        porNome = await filtrarPorOfertaAtiva(porNome, await universidadeDoContexto(ctx));
    }

    const optativasDoCurso: Array<Record<string, unknown>> = [];
    const foraDaMatriz: MateriaBusca[] = [];
    const naoRecomendaveis: { codigo: string; nome: string; motivo: string }[] = [];
    for (const m of [...materias, ...porNome]) {
        const cod = norm(m.codigo);
        // Código fora da matriz que substitui uma optativa dela (equivalência) conta como ela.
        const alvo = matriz.optativas.has(cod) ? cod : matriz.equivaleA.get(cod);
        const motivo =
            matriz.concluidas.has(cod) || (alvo && matriz.concluidas.has(alvo)) ? "ja_concluida"
            : matriz.emCurso.has(cod) || (alvo && matriz.emCurso.has(alvo)) ? "em_curso"
            : matriz.obrigatorias.has(cod) ? "obrigatoria_do_curso"
            : matriz.noPlano.has(cod) ? "ja_adicionada_ao_plano"
            : null;
        if (motivo) {
            naoRecomendaveis.push({ codigo: m.codigo, nome: m.nome, motivo });
        } else if (alvo) {
            const info = matriz.optativas.get(alvo)!;
            optativasDoCurso.push({
                codigo: m.codigo,
                nome: m.nome,
                similaridade: m.similaridade,
                carga_horaria: info.cargaHoraria,
                ...(matriz.comOferta ? { tem_turma_no_periodo: matriz.comOferta.has(alvo) } : {}),
                ...(alvo !== cod ? { equivale_a: alvo } : {}),
            });
        } else {
            foraDaMatriz.push(m);
        }
    }

    const semPreRequisito = await preRequisitosPendentes(
        optativasDoCurso.map((o) => String(o.equivale_a ?? o.codigo)),
        matriz,
        await universidadeDoContexto(ctx)
    );
    for (const o of optativasDoCurso) {
        const falta = semPreRequisito.get(norm(String(o.equivale_a ?? o.codigo)));
        if (falta) o.pre_requisito_pendente = falta;
    }

    return JSON.stringify({
        matriz_considerada: true,
        optativas_do_curso: optativasDoCurso,
        outras_disciplinas_modulo_livre: foraDaMatriz.length > 0 ? foraDaMatriz : undefined,
        nao_recomendaveis: naoRecomendaveis.length > 0 ? naoRecomendaveis : undefined,
        aviso:
            optativasDoCurso.length > 0
                ? undefined
                : matriz.optativas.size === 0
                    ? "A matriz do aluno não tem optativas cadastradas no sistema."
                    : "Nenhuma optativa pendente da matriz do aluno apareceu para esse tema. Tente outros termos ou listar_optativas_do_curso; as de 'outras_disciplinas_modulo_livre' contam só como módulo livre.",
    });
}

/** Resposta da busca ranqueada no formato que o prompt do planejador já conhece. */
function respostaRanqueada(r: ResultadoBusca, tipo: TipoBusca): string {
    const optativas = r.optativas.map((o) => ({
        codigo: o.codigo,
        nome: o.nome,
        similaridade: o.nota,
        carga_horaria: o.carga_horaria ?? undefined,
        tem_turma_no_periodo: o.tem_turma_no_periodo,
        ...(o.equivale_a ? { equivale_a: o.equivale_a } : {}),
        ...(o.pre_requisito_pendente ? { pre_requisito_pendente: o.pre_requisito_pendente } : {}),
    }));
    const moduloLivre = r.moduloLivre.map((m) => ({
        codigo: m.codigo,
        nome: m.nome,
        similaridade: m.nota,
        tem_turma_no_periodo: m.tem_turma_no_periodo,
    }));
    let aviso: string | undefined;
    if (tipo !== "modulo_livre" && optativas.length === 0) {
        aviso =
            r.obrigatoriasDoTema.length > 0
                ? "Nenhuma optativa da matriz do aluno sobre esse tema. As matérias do tema que estão na matriz dele são OBRIGATÓRIAS (em nao_recomendaveis); as de 'outras_disciplinas_modulo_livre' contam só como módulo livre."
                : r.optativasJaCursadas
                  ? "As optativas da matriz pertinentes a esse tema o aluno já cursou ou está cursando."
                  : "Nenhuma optativa pendente da matriz do aluno é pertinente a esse tema. Tente outros termos ou listar_optativas_do_curso; as de 'outras_disciplinas_modulo_livre' contam só como módulo livre.";
    } else if (tipo === "modulo_livre" && moduloLivre.length === 0) {
        aviso = "Nenhuma disciplina de módulo livre pertinente a esse tema.";
    }
    return JSON.stringify({
        matriz_considerada: true,
        optativas_do_curso: tipo === "modulo_livre" ? undefined : optativas,
        outras_disciplinas_modulo_livre: moduloLivre.length > 0 ? moduloLivre : undefined,
        nao_recomendaveis: r.naoRecomendaveis.length > 0 ? r.naoRecomendaveis : undefined,
        aviso,
    });
}

export const buscarMateriasUnbTool: AgentTool = {
    name: "buscar_materias_unb",
    requiresPlano: false,
    schema: {
        type: "function",
        function: {
            name: "buscar_materias_unb",
            description:
                "Descobre/recomenda disciplinas da UnB sobre um assunto ou interesse usando busca semântica (embeddings). Use quando o aluno quiser explorar matérias por tema (ex: 'quero aprender sobre redes'). Quando a matriz do aluno é conhecida, separa 'optativas_do_curso' (optativas da matriz dele, confirmadas pelo sistema) de 'outras_disciplinas_modulo_livre' e 'nao_recomendaveis'. Cada optativa já traz tem_turma_no_periodo: não consulte turmas só para saber se há oferta.",
            parameters: {
                type: "object",
                properties: {
                    termos_busca: {
                        type: "array",
                        items: { type: "string" },
                        description:
                            "1 a 4 termos de busca sobre o assunto: o termo principal + SUBTEMAS e sinônimos. Evite sigla solta (ex: 'IA'); prefira subtemas (ex: para IA, ['inteligência artificial', 'aprendizado de máquina', 'redes neurais', 'visão computacional']).",
                    },
                    tipo: {
                        type: "string",
                        enum: ["ambos", "optativas", "modulo_livre"],
                        description:
                            "'ambos' (padrão): use em QUALQUER pedido de optativas por tema; traz as optativas do curso e algumas de módulo livre. 'optativas': só quando o aluno pedir para NÃO sugerir módulo livre. 'modulo_livre': quando o aluno pedir só módulo livre (matérias de fora do curso).",
                    },
                },
                required: ["termos_busca"],
            },
        },
    },
    execute: async (args, ctx) => ({ resultado: await buscarMateriasUnb(args, ctx) }),
};

const LIMITE_PADRAO_OPTATIVAS = 30;
const LIMITE_MAX_OPTATIVAS = 60;

/**
 * Optativas pendentes da matriz do aluno, sem tema — "quais optativas eu posso
 * fazer?". Com plano, tudo vem do contexto; sem plano, da matriz achada pelo login.
 */
export async function listarOptativasDoCurso(args: Record<string, unknown>, ctx: AgenteContexto): Promise<string> {
    const matriz = await obterMatrizDoAluno(ctx);
    if (!matriz) {
        return JSON.stringify({
            aviso: "sem_matriz",
            optativas: [],
            instrucao_llm:
                "Não há matriz curricular do aluno no sistema. Diga que, para listar as optativas do curso dele, ele precisa enviar o histórico acadêmico no NoFluxo. Não invente optativas.",
        });
    }
    if (matriz.optativas.size === 0) {
        return JSON.stringify({ aviso: "A matriz do aluno não tem optativas cadastradas no sistema.", optativas: [] });
    }

    const filtro = typeof args.filtro === "string" ? removeAccents(args.filtro.trim()).toUpperCase() : "";
    const limiteBruto = Number(args.limite);
    const limite = Number.isFinite(limiteBruto) && limiteBruto > 0
        ? Math.min(Math.floor(limiteBruto), LIMITE_MAX_OPTATIVAS)
        : LIMITE_PADRAO_OPTATIVAS;

    let pendentes = [...matriz.optativas.values()].filter(
        (o) => !matriz.concluidas.has(o.codigo) && !matriz.emCurso.has(o.codigo)
    );
    const totalPendentes = pendentes.length;
    if (filtro) {
        pendentes = pendentes.filter((o) =>
            [o.codigo, o.nome, o.departamento ?? ""].some((c) => removeAccents(c).toUpperCase().includes(filtro))
        );
    }

    // Oferta: com plano já vem no contexto; sem plano, consulta as turmas do período.
    let comOferta = matriz.comOferta;
    if (!comOferta && pendentes.length > 0) {
        const ofertadas = await filtrarPorOfertaAtiva(
            pendentes.map((o) => ({ codigo: o.codigo, nome: o.nome, similaridade: 0 })),
            await universidadeDoContexto(ctx)
        );
        comOferta = new Set(ofertadas.map((m) => norm(m.codigo)));
    }
    const apenasComOferta = args.apenas_com_oferta !== false;
    const comTurma = pendentes.filter((o) => comOferta?.has(o.codigo));
    const usarSoComTurma = apenasComOferta && comTurma.length > 0;
    const lista = (usarSoComTurma ? comTurma : pendentes)
        .sort((a, b) =>
            Number(!!comOferta?.has(b.codigo)) - Number(!!comOferta?.has(a.codigo)) || a.codigo.localeCompare(b.codigo)
        );

    const mostradas = lista.slice(0, limite);
    const semPreRequisito = await preRequisitosPendentes(
        mostradas.map((o) => o.codigo),
        matriz,
        await universidadeDoContexto(ctx)
    );

    // Horas de optativa que faltam no currículo (dado oficial, só com plano).
    const horasFaltantes = hasPlanoContext(ctx)
        ? Math.max(0, Number(ctx.exigidaMatriz?.optativa || 0) - Number(ctx.cargaHorariaIntegralizada?.optativa || 0))
        : undefined;

    return JSON.stringify({
        matriz: matriz.curriculoCompleto,
        total_optativas_da_matriz: matriz.optativas.size,
        total_pendentes: totalPendentes,
        total_encontradas: lista.length,
        mostrando: Math.min(lista.length, limite),
        horas_optativas_faltantes_no_curriculo: horasFaltantes,
        optativas: mostradas.map((o) => ({
            codigo: o.codigo,
            nome: o.nome,
            carga_horaria: o.cargaHoraria,
            departamento: o.departamento,
            tem_turma_no_periodo: comOferta ? comOferta.has(o.codigo) : undefined,
            dificuldade_estimada: o.dificuldadeEstimada,
            pre_requisito_pendente: semPreRequisito.get(o.codigo),
        })),
        aviso:
            lista.length === 0
                ? filtro ? `Nenhuma optativa pendente da matriz corresponde a "${args.filtro}".` : "O aluno já cursou todas as optativas da matriz."
                : apenasComOferta && !usarSoComTurma && comOferta
                    ? "Nenhuma dessas optativas tem turma no período atual; a lista mostra todas as pendentes."
                    : undefined,
        instrucao_llm:
            "Estas são optativas da matriz do aluno, confirmadas pelo sistema. Cite só os códigos (o app vira botão). Se forem muitas, pergunte a área de interesse ou destaque as com turma no período; depois ofereça adicionar ao plano.",
    });
}

export const listarOptativasDoCursoTool: AgentTool = {
    name: "listar_optativas_do_curso",
    requiresPlano: false,
    schema: {
        type: "function",
        function: {
            name: "listar_optativas_do_curso",
            description:
                "Lista as optativas da MATRIZ CURRICULAR do aluno que ele ainda não cursou, com carga horária e se têm turma no período. Use quando ele pedir optativas sem um tema específico (ex: 'quais optativas posso fazer?', 'me recomenda optativas'). Para optativas sobre um assunto, use buscar_materias_unb.",
            parameters: {
                type: "object",
                properties: {
                    filtro: {
                        type: "string",
                        description: "Opcional: texto para filtrar por nome, código ou departamento (ex: 'estatística', 'CIC').",
                    },
                    apenas_com_oferta: {
                        type: "boolean",
                        description: "Padrão true: só as com turma no período atual (se nenhuma tiver, mostra todas).",
                    },
                    limite: {
                        type: "number",
                        description: `Quantas devolver (padrão ${LIMITE_PADRAO_OPTATIVAS}, máximo ${LIMITE_MAX_OPTATIVAS}).`,
                    },
                },
            },
        },
    },
    execute: async (args, ctx) => ({ resultado: await listarOptativasDoCurso(args, ctx) }),
};

/**
 * Busca matérias pelo LOCAL/campus das turmas ofertadas (ex.: "FGA", "FCTE",
 * "FCE", "FUP", "UAC", "UED", "BSA", "ICC"). O campo turmas.local é texto livre
 * com o prédio/campus; um ILIKE por termo já pega as ofertas certas.
 */
async function buscarMateriasPorLocal(args: Record<string, unknown>, universidade: Universidade): Promise<string> {
    const raw = Array.isArray(args.locais) ? args.locais : [];
    const termos = raw
        .filter((t): t is string => typeof t === "string" && t.trim().length > 0)
        // Só alfanumérico/espaço/hífen: evita quebrar/injetar no filtro .or() do PostgREST.
        .map((t) => t.replace(/[^A-Za-z0-9 -]/g, " ").trim())
        .filter(Boolean);

    if (termos.length === 0) {
        return JSON.stringify({ erro_de_uso: "Informe ao menos um local/campus em 'locais' (ex: ['FGA','FCTE'])." });
    }

    try {
        const supabase = SupabaseWrapper.get();
        const { periodoOferta: periodo } = await resolverPeriodoDeOferta(supabase, await obterPeriodoLetivo(supabase));

        const orFilter = termos.map((t) => `local.ilike.%${t}%`).join(",");
        let query = supabase
            .from("turmas")
            .select("id_materia, turma, local, ano_periodo")
            .or(orFilter)
            .limit(400);
        if (periodo) query = query.eq("ano_periodo", periodo);

        const { data: turmas, error } = await query;
        if (error) {
            return JSON.stringify({ erro: "Falha ao buscar turmas por local." });
        }
        if (!turmas || turmas.length === 0) {
            return JSON.stringify({
                aviso: `Nenhuma turma encontrada nos locais: ${termos.join(", ")} (período ${periodo ?? "atual"}).`,
                materias: [],
            });
        }

        const ids = [...new Set(turmas.map((t) => t.id_materia))];
        const { data: mats } = await supabase
            .from("materias")
            .select("id_materia, codigo_materia, nome_materia")
            // `turmas` não tem universidade: as turmas de matéria de outra ficam sem info e saem.
            .eq("universidade", universidade)
            .in("id_materia", ids);
        const infoById = new Map<number, { codigo: string; nome: string }>(
            (mats ?? []).map((m: any) => [Number(m.id_materia), { codigo: m.codigo_materia, nome: m.nome_materia }])
        );

        const porMateria = new Map<string, { codigo: string; nome: string; qtd_turmas: number }>();
        for (const t of turmas) {
            const info = infoById.get(Number(t.id_materia));
            if (!info) continue;
            const atual = porMateria.get(info.codigo) ?? { codigo: info.codigo, nome: info.nome, qtd_turmas: 0 };
            atual.qtd_turmas += 1;
            porMateria.set(info.codigo, atual);
        }

        const materias = [...porMateria.values()].sort((a, b) => a.codigo.localeCompare(b.codigo)).slice(0, 40);
        return JSON.stringify({
            periodo: periodo ?? null,
            locais_buscados: termos,
            total_materias: materias.length,
            materias,
            instrucao_llm: "Liste os códigos das matérias (o app os transforma em botões clicáveis). Se houver muitas, resuma e cite as principais.",
        });
    } catch {
        return JSON.stringify({ erro: "Falha ao buscar matérias por local." });
    }
}

export const buscarMateriasPorLocalTool: AgentTool = {
    name: "buscar_materias_por_local",
    requiresPlano: false,
    schema: {
        type: "function",
        function: {
            name: "buscar_materias_por_local",
            description:
                "Lista matérias ofertadas em um CAMPUS/LOCAL específico, buscando no campo 'local' das turmas do período atual. Use quando o aluno perguntar por matérias de um campus/prédio (ex: 'matérias da FGA', 'e da FCTE?', 'o que tem no BSA', 'disciplinas na FCE/FUP/UAC/UED/ICC').",
            parameters: {
                type: "object",
                properties: {
                    locais: {
                        type: "array",
                        items: { type: "string" },
                        description:
                            "1 a 4 termos de local/campus a casar no campo local da turma (ex: ['FGA','FCTE'] para o campus Gama, ['BSA'] para salas do Darcy, ['FCE'] Ceilândia, ['FUP'] Planaltina).",
                    },
                },
                required: ["locais"],
            },
        },
    },
    execute: async (args, ctx) => ({ resultado: await buscarMateriasPorLocal(args, await universidadeDoContexto(ctx)) }),
};

export const consultarTurmasMateriaTool: AgentTool = {
    name: "consultar_turmas_materia",
    requiresPlano: false,
    schema: {
        type: "function",
        function: {
            name: "consultar_turmas_materia",
            description: "Busca as turmas ofertadas de uma matéria: professores, horários, locais e vagas. Sem 'periodo', traz as do período vigente E do seguinte (o scraping coleta os dois), cada turma marcada com o seu período. Aceita o código ou o nome da matéria; para VÁRIAS matérias, chame UMA vez com 'codigos'. Para saber só se há oferta, use tem_turma_no_periodo de buscar_materias_unb/listar_optativas_do_curso.",
            parameters: {
                type: "object",
                properties: {
                    ...PROPRIEDADES_CODIGO_OU_NOME,
                    codigos: {
                        type: "array",
                        items: { type: "string" },
                        maxItems: 8,
                        description: "Vários códigos de uma vez (até 8), em vez de uma chamada por matéria.",
                    },
                    periodo: {
                        type: "string",
                        description: "Opcional, AAAA.N (ex: 2027.1): só as turmas desse período. Use quando o aluno perguntar de um semestre específico, como o próximo semestre do plano.",
                    },
                },
            },
        },
    },
    execute: async (args, ctx) => {
        const universidade = await universidadeDoContexto(ctx);
        // Lote: uma chamada de tool em vez de N (31 de 52 perguntas com turmas
        // chamavam a tool 3+ vezes, uma chegou a 19 — telemetria de 10-23/11/2026).
        const codigos = Array.isArray(args.codigos)
            ? [...new Set(args.codigos.filter((c): c is string => typeof c === "string").map(norm).filter(Boolean))].slice(0, 8)
            : [];
        if (codigos.length > 0) {
            const resultados = await Promise.all(codigos.map((codigo) => consultarTurmasMateria({ codigo, periodo: args.periodo }, universidade)));
            return { resultado: JSON.stringify({ resultados: resultados.map((r) => JSON.parse(r)) }) };
        }
        return porCodigoOuNome((codigo) => consultarTurmasMateria({ codigo, periodo: args.periodo }, universidade))(args, ctx);
    },
};
