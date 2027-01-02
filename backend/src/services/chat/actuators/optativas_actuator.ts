/**
 * Atuador de busca de optativas — Fase 2 do orquestrador de chat
 * (docs/chatbot-orquestrador.md).
 *
 * Isolado e testável sozinho de propósito: o relatório de qualidade apontou um bug
 * de filtro não-funcional na busca de optativas do Darcy legado
 * (src/services/agente/tools/materia_tools.ts, buscarMateriasUnb + filtrarPorOfertaAtiva).
 * Isolar esse caminho aqui — reimplementado, não reexportado, pra não acoplar a este
 * atuador a mudanças no Darcy legado — permite testar o filtro por oferta ativa sem
 * o resto do loop de tool-calling em volta.
 */

import { z } from "zod";
import { Agent, tool } from "@openai/agents";
import { SupabaseWrapper } from "../../../supabase_wrapper";
import { obterPeriodoLetivo, resolverPeriodoDeOferta } from "../../periodo_letivo.service";
import { SabiaService } from "../../sabia.service";
import { norm } from "../../agente/context";
import { createMaritacaModel } from "../model_provider";
import { medirTool } from "../../../utils/ai_usage_logger";
import {
    cumpridasDoAluno as cumpridasDoAlunoPorFluxograma,
    obrigatoriasDaMatriz,
    jaCumpridasPorEquivalencia as candidatosJaCumpridos,
    matrizDoAlunoNoServidor,
    matrizPorCurriculo,
    optativasDaMatrizComNome,
    type MatrizDoAluno,
    resolveIdMatriz,
    substitutosDasOptativas,
} from "../../agente/matriz_optativas";
import { universidadeDoUsuario } from "../../universidade.service";
import type { Universidade } from "../../../config/universidade";
import { preRequisitosPendentes } from "../../agente/prerequisitos";
import { buscarRanqueado, type TipoBusca } from "../../agente/busca_ranqueada";
import { removeAccents } from "../../../utils/text.utils";
import { filtrarJaCursadas } from "./ja_cumpridas";

// Reexportada: os testes deste atuador a importam daqui.
export { filtrarJaCursadas };

type MateriaBusca = {
    codigo: string;
    nome: string;
    similaridade: number;
    /** Optativa da matriz que este código substitui (equivalência). */
    equivale_a?: string;
    /** Pré-requisito que o aluno ainda não tem (ex: "CIC0286"). */
    pre_requisito_pendente?: string;
};

const sabia = new SabiaService();

/** Mantém só as matérias com turma ofertada no período letivo ativo. */
export async function filtrarPorOfertaAtiva(
    materias: MateriaBusca[],
    universidade: Universidade
): Promise<MateriaBusca[]> {
    const codigos = materias.map((m) => norm(m.codigo)).filter(Boolean);
    if (codigos.length === 0) return [];

    const supabase = SupabaseWrapper.get();
    // Em férias sem turma publicada do próximo período, a do anterior (estimativa).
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

// resolveIdMatriz e optativasDaMatriz vivem em agente/matriz_optativas.ts,
// compartilhados com as tools de optativas do planejador.

export async function buscarOptativas(
    termosBusca: string[],
    apenasComOferta: boolean,
    /**
     * E-mail do aluno. Quando presente, o resultado exclui o que ele já cursou —
     * sem isso a busca semântica sugeria matéria já aprovada (ex.: CIC0004 aparecendo
     * numa busca por "algoritmos" pra quem passou nela). Ausente = chat deslogado.
     */
    email?: string,
    /**
     * curriculo_completo da matriz do aluno. Quando presente, o resultado é restrito às
     * optativas cadastradas nessa matriz — sem isso a busca semântica varre o catálogo
     * inteiro da UnB (~26k linhas) e pode devolver obrigatória de outro curso, rotulada
     * como "optativa". Ausente = chat deslogado ou matriz desconhecida.
     */
    curriculoCompleto?: string,
    /** 'ambos' (padrão): optativas + algumas de módulo livre; 'optativas': só elas. */
    tipo: Exclude<TipoBusca, "modulo_livre"> = "ambos"
): Promise<string> {
    if (termosBusca.length === 0) {
        return JSON.stringify({ erro: "Informe ao menos um termo de busca." });
    }

    // Busca ranqueada (agente/busca_ranqueada.ts), a mesma do planejador: as
    // optativas da matriz são comparadas direto com os termos, sem disputar vaga
    // com o catálogo. Para "inteligência artificial" a CIC0287 (com turma) ficava
    // de fora das 25 da busca antiga. Sem matriz ou com o Python antigo, segue o
    // caminho de antes, abaixo.
    if (typeof sabia.buscarMateriasDetalhado === "function") {
        const matriz = await matrizParaBusca(email, curriculoCompleto);
        const r = matriz ? await buscarRanqueado({ termos: termosBusca, tipo, matriz, apenasComOferta, sabia }) : null;
        if (r) {
            const materias = r.optativas.map((o) => ({
                codigo: o.codigo,
                nome: o.nome,
                similaridade: o.nota,
                ...(o.equivale_a ? { equivale_a: o.equivale_a } : {}),
                ...(o.pre_requisito_pendente ? { pre_requisito_pendente: o.pre_requisito_pendente } : {}),
            }));
            const moduloLivre = r.moduloLivre.map((m) => ({ codigo: m.codigo, nome: m.nome }));
            const extra = moduloLivre.length > 0 ? { modulo_livre: moduloLivre } : {};
            if (materias.length > 0) return JSON.stringify({ materias, ...extra });
            if (!r.optativasJaCursadas && r.obrigatoriasDoTema.length > 0) {
                return JSON.stringify({
                    aviso:
                        "Nenhuma OPTATIVA da matriz do aluno sobre esse tema. As matérias desse tema que estão na matriz dele são OBRIGATÓRIAS (listadas em obrigatorias_do_tema); as de 'modulo_livre' são de outros cursos e só valeriam como módulo livre.",
                    obrigatorias_do_tema: r.obrigatoriasDoTema,
                    materias: [],
                    ...extra,
                });
            }
            return JSON.stringify({
                aviso: r.optativasJaCursadas
                    ? "As optativas encontradas sobre esse tema você já cursou (ou está cursando)."
                    : apenasComOferta
                      ? "Nenhuma optativa da matriz do aluno sobre esse tema tem turma ofertada no período atual."
                      : "Nenhuma optativa da matriz do aluno encontrada para esse tema.",
                materias: [],
                ...extra,
            });
        }
    }

    // Universidade do aluno pelo email do login; sem email (chat deslogado), UnB.
    const universidade = await universidadeDoUsuario({ email });
    let materias: MateriaBusca[] = await sabia.buscarMaterias(termosBusca);

    // Matriz do aluno resolvida uma vez: serve ao complemento por nome e ao filtro.
    const idMatriz = curriculoCompleto ? await resolveIdMatriz(curriculoCompleto, universidade) : null;
    const optativasDaMatriz = idMatriz != null ? await optativasDaMatrizComNome(idMatriz) : null;
    // Código novo que substitui uma optativa da matriz conta como ela, como no
    // planejador (equivale_a). Antes era descartado como "de outro curso".
    const equivaleA = idMatriz != null ? await substitutosDasOptativas(idMatriz) : new Map<string, string>();

    // A busca semântica varre o catálogo inteiro e devolve até 25. Para um termo
    // genérico ("cálculo") as 25 eram variações de Cálculo 1 de vários
    // departamentos, e a MAT0027 (Cálculo 3, optativa do aluno) ficava de fora: a
    // resposta dizia que não havia optativa do tema. Completa com as optativas da
    // matriz cujo nome contém algum termo, como o buscar_materias_unb do planejador.
    if (optativasDaMatriz && optativasDaMatriz.size > 0) {
        const termos = termosBusca.map((t) => removeAccents(t.trim()).toUpperCase()).filter(Boolean);
        const vistos = new Set(materias.map((m) => norm(m.codigo)));
        const porNome = [...optativasDaMatriz.entries()]
            .filter(([codigo, nome]) => !vistos.has(codigo) && termos.some((t) => removeAccents(nome).toUpperCase().includes(t)))
            .slice(0, 10)
            .map(([codigo, nome]) => ({ codigo, nome, similaridade: 0 }));
        materias = [...materias, ...porNome];
    }

    if (apenasComOferta && materias.length > 0) {
        materias = await filtrarPorOfertaAtiva(materias, universidade);
    }

    // Filtra pelas optativas DA MATRIZ do aluno. Degrada sempre pra "não filtra": sem
    // curriculoCompleto, matriz não resolvida, matriz sem optativa cadastrada (dado
    // incompleto, não filtro real — filtrar tudo seria pior que não filtrar) ou
    // qualquer erro de banco. Roda antes do filtro de já-cursadas (mesma posição que
    // apenasComOferta já ocupa hoje) pra que, se o de já-cursadas for o que esvaziar o
    // que sobrou, o aviso dele continue prevalecendo naturalmente.
    let filtrouPorMatriz = false;
    // Obrigatórias da matriz que a busca achou e o filtro tirou: sem isso o aviso
    // dizia "não fazem parte da sua matriz" para Bancos de Dados (CIC0097), que é
    // obrigatória do aluno de Computação.
    let obrigatoriasDoTema: MateriaBusca[] = [];
    if (idMatriz != null && optativasDaMatriz && optativasDaMatriz.size > 0 && materias.length > 0) {
        const antes = materias;
        materias = materias.flatMap((m) => {
            const cod = norm(m.codigo);
            if (optativasDaMatriz.has(cod)) return [m];
            const alvo = equivaleA.get(cod);
            return alvo ? [{ ...m, equivale_a: alvo }] : [];
        });
        filtrouPorMatriz = materias.length < antes.length;
        if (materias.length === 0) {
            const obrigatorias = await obrigatoriasDaMatriz(idMatriz);
            obrigatoriasDoTema = antes.filter((m) => obrigatorias?.has(norm(m.codigo)));
        }
    }

    let filtrouPorHistorico = false;
    const historico = email && materias.length > 0 ? await cumpridasDoAlunoPorFluxograma(email) : null;
    if (historico && materias.length > 0) {
        // MATR conta como cumprida: estará concluída antes do semestre que o aluno vai
        // cursar (mesma regra do AtuadorGrade e do Motor 2). Sem cadastro ou
        // fluxograma, o conjunto vem vazio e a busca segue sem filtrar.
        const cumpridas = new Set<string>([...historico.concluidas, ...historico.emCurso]);
        const jaCumpridos = await candidatosJaCumpridos(
            materias.map((m) => m.codigo),
            cumpridas,
            universidade
        );
        // Substituta de optativa que o aluno já cumpriu também sai.
        for (const m of materias) if (m.equivale_a && cumpridas.has(m.equivale_a)) jaCumpridos.add(norm(m.codigo));
        if (jaCumpridos.size > 0) {
            const antes = materias.length;
            materias = filtrarJaCursadas(materias, jaCumpridos);
            filtrouPorHistorico = materias.length < antes;
        }
    }

    // Pré-requisito pendente, com a mesma regra do planejador (preRequisitosPendentes):
    // o Montador recomendava CIC0287 para quem não fez CIC0286, e no semestre que se
    // monta ali o aluno nem consegue se matricular nela.
    if (historico && materias.length > 0) {
        const pendentes = await preRequisitosPendentes(
            materias.map((m) => m.equivale_a ?? m.codigo),
            historico,
            universidade
        );
        materias = materias.map((m) => {
            const falta = pendentes.get(norm(m.equivale_a ?? m.codigo));
            return falta ? { ...m, pre_requisito_pendente: falta } : m;
        });
    }

    if (materias.length === 0) {
        if (!filtrouPorHistorico && obrigatoriasDoTema.length > 0) {
            return JSON.stringify({
                aviso:
                    "Nenhuma OPTATIVA da matriz do aluno sobre esse tema. As matérias desse tema que estão na matriz dele são OBRIGATÓRIAS (listadas em obrigatorias_do_tema); as demais encontradas são de outros cursos e só valeriam como módulo livre.",
                obrigatorias_do_tema: obrigatoriasDoTema.map((m) => ({ codigo: m.codigo, nome: m.nome })),
                materias: [],
            });
        }
        return JSON.stringify({
            aviso: filtrouPorHistorico
                ? "As optativas encontradas sobre esse tema você já cursou (ou está cursando)."
                : filtrouPorMatriz
                  ? "As matérias encontradas sobre esse tema não estão na matriz do aluno (são de outros cursos; só valeriam como módulo livre)."
                  : apenasComOferta
                    ? "Nenhuma optativa sobre esse tema tem turma ofertada no período atual."
                    : "Nenhuma optativa encontrada para esse tema.",
            materias: [],
        });
    }
    return JSON.stringify({ materias });
}

/**
 * Matriz do aluno para a busca ranqueada do Montador: pelo histórico do e-mail
 * (fonte oficial) ou, sem ele, pelo currículo que o front mandou. null = sem
 * matriz (a busca segue o caminho antigo).
 */
async function matrizParaBusca(email: string | undefined, curriculoCompleto: string | undefined): Promise<MatrizDoAluno | null> {
    const peloHistorico = email ? await matrizDoAlunoNoServidor(email) : null;
    if (peloHistorico) return peloHistorico;
    return curriculoCompleto ? await matrizPorCurriculo(curriculoCompleto, email) : null;
}

export function createOptativasAgent(
    apenasComOferta: boolean = false,
    email?: string,
    curriculoCompleto?: string
): Agent {
    const buscarOptativasTool = tool({
        name: "buscar_optativas",
        description:
            "Busca disciplinas optativas da UnB por tema/assunto usando busca semântica (embeddings).",
        parameters: z.object({
            termos_busca: z
                .array(z.string())
                .min(1)
                .max(4)
                .describe("1 a 4 termos sobre o assunto: termo principal + SUBTEMAS e sinônimos. Evite sigla solta (ex: 'IA'); prefira subtemas (ex: para IA, 'aprendizado de máquina', 'redes neurais')."),
        }),
        execute: async ({ termos_busca }) =>
            medirTool("buscar_optativas", () => buscarOptativas(termos_busca, apenasComOferta, email, curriculoCompleto)),
    });

    return new Agent({
        name: "AtuadorOptativas",
        instructions:
            "Você responde SOMENTE perguntas sobre buscar/sugerir disciplinas optativas por tema ou assunto. " +
            "Sempre use a tool buscar_optativas. Responda em português brasileiro, listando código e nome das " +
            "disciplinas encontradas. A tool já exclui o que o aluno cursou — nunca reintroduza um código que " +
            "não veio dela, e se vier só o campo 'aviso', repasse o aviso sem inventar sugestão. Se vier " +
            "'obrigatorias_do_tema', diga que essas matérias do tema são obrigatórias do curso do aluno (não optativas). " +
            "Matéria com 'pre_requisito_pendente' o aluno ainda não pode cursar: não a indique como a melhor opção; " +
            "se citá-la, diga qual pré-requisito falta. 'equivale_a' é a optativa da matriz que o código substitui. " +
            "'materias' são as optativas do curso, já em ordem de pertinência: liste-as primeiro. Se vier 'modulo_livre', " +
            "acrescente UMA linha com até 3 delas, identificadas como módulo livre (matérias de fora do curso), nunca como optativas.",
        model: createMaritacaModel(),
        tools: [buscarOptativasTool],
    });
}
