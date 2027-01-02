/**
 * Busca de disciplinas ranqueada, com as optativas do aluno priorizadas
 * (plano plans/2026-11-24_darcy-busca-ranqueada-optativas.md, versão sem
 * migration).
 *
 * Antes, a busca semântica pegava as 20 mais parecidas do catálogo inteiro por
 * termo, juntava pela maior semelhança e cortava em 25 ANTES do filtro pela
 * matriz: para "inteligência artificial" a CIC0287 (optativa do aluno, com
 * turma) perdia a vaga para matérias de outros cursos com o termo no nome.
 *
 * Agora:
 *   1. optativas da matriz: o vetor de cada termo é comparado SÓ com os vetores
 *      das optativas (cerca de 130), em TS, como o grade_actuator já faz;
 *   2. módulo livre: as candidatas do catálogo (match_materias, mais por termo)
 *      fora da matriz e sem as disciplinas genéricas;
 *   3. uma nota por disciplina que combina os termos; filtros do aluno antes do
 *      corte; cortes separados por tipo de pedido.
 */

import type { Universidade } from "../../config/universidade";
import { SupabaseWrapper } from "../../supabase_wrapper";
import type { BuscaDetalhada } from "../sabia.service";
import { norm } from "./context";
import { jaCumpridasPorEquivalencia, type MatrizDoAluno } from "./matriz_optativas";
import { preRequisitosPendentes } from "./prerequisitos";
import { cosineSimilarity, parseEmbeddingVector } from "../../utils/vetores";
import { removeAccents } from "../../utils/text.utils";
import { obterPeriodoLetivo, resolverPeriodoDeOferta } from "../periodo_letivo.service";

export type TipoBusca = "optativas" | "modulo_livre" | "ambos";

/** Quantas de cada lista entram na resposta, por tipo de pedido. */
export const COTAS: Record<TipoBusca, { optativas: number; moduloLivre: number }> = {
    ambos: { optativas: 8, moduloLivre: 5 },
    optativas: { optativas: 8, moduloLivre: 0 },
    modulo_livre: { optativas: 0, moduloLivre: 8 },
};

/**
 * Candidatas do catálogo por termo: o módulo livre pede mais porque a maior
 * parte some nos filtros (matriz, genéricas, sem turma). Medido em 24/11/2026:
 * com 20, sobravam 4 módulos livres com turma; com 60, 10.
 */
export function candidatasPorTermo(tipo: TipoBusca): number {
    return tipo === "optativas" ? 20 : 60;
}

/**
 * Nota combinada: a maior semelhança entre os termos, mais um bônus pequeno por
 * termo ADICIONAL em que a disciplina também é pertinente (semelhança acima de
 * LIMIAR_TERMO_BONUS). Premia quem é pertinente ao pedido inteiro, não só ao
 * termo literal. Valores calibrados com `npm run ia:busca`.
 */
export const BONUS_POR_TERMO = 0.01;
export const MAX_TERMOS_BONUS = 3;
export const LIMIAR_TERMO_BONUS = 0.7;

export function notaCombinada(semelhancas: number[]): number {
    if (semelhancas.length === 0) return 0;
    const maior = Math.max(...semelhancas);
    const pertinentes = semelhancas.filter((s) => s >= LIMIAR_TERMO_BONUS).length;
    const extras = Math.min(Math.max(pertinentes - 1, 0), MAX_TERMOS_BONUS);
    return Math.round((maior + BONUS_POR_TERMO * extras) * 10000) / 10000;
}

/**
 * Disciplina genérica de módulo livre: o nome diz o formato, não o conteúdo
 * ("Monitoria em…", "Práticas de extensão em…"). Ocupavam 6 das 25 vagas da
 * busca por "inteligência artificial". Vale SÓ para módulo livre: uma monitoria
 * que é optativa da matriz conta crédito e continua aparecendo. Lista curta de
 * propósito, para não esconder matéria legítima.
 */
const PADROES_GENERICOS = [
    "MONITORIA",
    "PRATICAS DE EXTENSAO",
    "PRATICA DE EXTENSAO",
    // DEX0197… "ATIVIDADE DE EXTENSÃO": 0,76 em "economia" e 0,77 em "cálculo" (24/11).
    "ATIVIDADE DE EXTENSAO",
    "ATIVIDADES DE EXTENSAO",
    "ATIVIDADE COMPLEMENTAR",
    "ESTAGIO",
    "TRABALHO DE CONCLUSAO",
];

export function ehDisciplinaGenerica(nome: string | null | undefined): boolean {
    const n = removeAccents(String(nome ?? "")).toUpperCase();
    return PADROES_GENERICOS.some((p) => n.includes(p));
}

// ---------------------------------------------------------------------------
// Vetores das optativas (cache por código)
// ---------------------------------------------------------------------------

const TTL_VETORES_MS = 60 * 60 * 1000;
const MAX_VETORES_EM_CACHE = 20_000;
const cacheVetores = new Map<string, { vetor: number[] | null; expira: number }>();

/** Só para testes. */
export function _limparCacheVetores(): void {
    cacheVetores.clear();
}

/**
 * Vetores de `materias_vetorizadas` para os códigos pedidos, com cache por
 * código (1 hora; os vetores só mudam quando os jobs de mcp_agent recarregam a
 * tabela). Medido em 24/11: ler as 133 optativas da matriz 1856/3 leva ~220 ms
 * com a conexão aquecida e 4,9 s com ela fria; com o cache, isso acontece uma
 * vez por hora por instância. Código sem vetor fica de fora do mapa. Nunca
 * lança: em falha, devolve só o que já estava em cache. O código só é único dentro
 * da universidade, então a chave do cache leva as duas coisas.
 */
export async function vetoresDasOptativas(
    codigos: string[],
    universidade: Universidade,
    agora: number = Date.now()
): Promise<Map<string, number[]>> {
    const chave = (codigo: string) => `${universidade}:${codigo}`;
    const mapa = new Map<string, number[]>();
    const faltando: string[] = [];
    for (const c of new Set(codigos.map(norm).filter(Boolean))) {
        const hit = cacheVetores.get(chave(c));
        if (hit && hit.expira > agora) {
            if (hit.vetor) mapa.set(c, hit.vetor);
        } else {
            faltando.push(c);
        }
    }
    if (faltando.length === 0) return mapa;

    try {
        const { data, error } = await SupabaseWrapper.get()
            .from("materias_vetorizadas")
            .select("codigo_materia, embedding")
            .eq("universidade", universidade)
            .in("codigo_materia", faltando);
        if (error) return mapa;
        if (cacheVetores.size + faltando.length > MAX_VETORES_EM_CACHE) cacheVetores.clear();
        const lidos = new Map<string, number[]>();
        for (const row of (data ?? []) as any[]) {
            const v = parseEmbeddingVector(row.embedding);
            if (v && v.length > 0) lidos.set(norm(String(row.codigo_materia ?? "")), v);
        }
        for (const c of faltando) {
            const v = lidos.get(c) ?? null;
            // Sem vetor também vai para o cache: não reconsulta a cada pergunta.
            cacheVetores.set(chave(c), { vetor: v, expira: agora + TTL_VETORES_MS });
            if (v) mapa.set(c, v);
        }
    } catch {
        // Degrada: segue com o que estava em cache.
    }
    return mapa;
}

export interface OptativaRanqueada {
    codigo: string;
    semelhancas: number[];
    nota: number;
}

/** Cosseno de cada optativa com cada termo e a nota combinada, da maior para a menor. Função pura. */
export function ranquearPorVetor(vetoresTermos: number[][], vetores: Map<string, number[]>): OptativaRanqueada[] {
    const out: OptativaRanqueada[] = [];
    for (const [codigo, vetor] of vetores) {
        const semelhancas = vetoresTermos.map((t) => Math.round(cosineSimilarity(t, vetor) * 10000) / 10000);
        out.push({ codigo, semelhancas, nota: notaCombinada(semelhancas) });
    }
    return out.sort((a, b) => b.nota - a.nota || a.codigo.localeCompare(b.codigo));
}

// ---------------------------------------------------------------------------
// Limiares (calibrados com `npm run ia:busca -- --bruto`, 29/11/2026)
// ---------------------------------------------------------------------------

/**
 * As notas são "achatadas": qualquer optativa tira de 0,70 a 0,85, inclusive as
 * sem relação (Computação Gráfica 0,76 em "banco de dados"; Teleinformática e
 * Redes 1, CIC0235, 0,786 em "redes neurais"). As pertinentes ficaram de 0,80
 * para cima. Por isso o limiar junta um valor absoluto e um relativo à melhor:
 * em "banco de dados" e "economia" nenhuma optativa passa (correto: o tema não
 * tem optativa na matriz).
 */
export const NOTA_MIN_OPTATIVA = 0.79;
export const MARGEM_OPTATIVA = 0.04;
export const NOTA_MIN_MODULO_LIVRE = 0.75;
/**
 * Mais folga que nas optativas: o módulo livre vem do catálogo inteiro, a melhor
 * nota costuma ser alta (EST0173 0,883 em IA) e, no Montador, o filtro de turma
 * vem depois. Com 0,06, só 2 módulos livres com turma sobravam em IA; com 0,10,
 * cinco pertinentes (ICE0006, DPG0508, DPG0268, EST0161, ENE0154), e a EST0042
 * (Delineamento de Experimentos, 0,782) fica de fora.
 */
export const MARGEM_MODULO_LIVRE = 0.1;

export function limiarDaLista(melhor: number, minimo: number, margem: number): number {
    return Math.max(minimo, melhor - margem);
}

// ---------------------------------------------------------------------------
// Busca ranqueada
// ---------------------------------------------------------------------------

export interface ItemBusca {
    codigo: string;
    nome: string;
    nota: number;
    tem_turma_no_periodo?: boolean;
    /** Optativa da matriz que este código substitui (equivalência). */
    equivale_a?: string;
    /** Pré-requisito que o aluno ainda não tem (ex: "CIC0286"). */
    pre_requisito_pendente?: string;
    carga_horaria?: number | null;
}

export type MotivoNaoRecomendavel = "ja_concluida" | "em_curso" | "ja_adicionada_ao_plano" | "obrigatoria_do_curso";

export interface ResultadoBusca {
    optativas: ItemBusca[];
    moduloLivre: ItemBusca[];
    /** Pertinentes ao tema que não entram: já feitas, no plano ou obrigatórias. */
    naoRecomendaveis: Array<{ codigo: string; nome: string; motivo: MotivoNaoRecomendavel }>;
    /** Obrigatórias da matriz que a busca achou (aviso "o tema só tem obrigatórias"). */
    obrigatoriasDoTema: Array<{ codigo: string; nome: string }>;
    /**
     * Alguma pertinente saiu por já ter sido cursada (direto ou por equivalência),
     * por lista. Separados: uma matéria de módulo livre dispensada por equivalência
     * não pode virar "as optativas desse tema você já cursou" (Montador, "banco de
     * dados", 29/11/2026: o certo era avisar que o tema só tem obrigatórias).
     */
    optativasJaCursadas: boolean;
    moduloLivreJaCursado: boolean;
}

export interface ParamsBusca {
    termos: string[];
    tipo: TipoBusca;
    matriz: MatrizDoAluno;
    /** Montador: só o que tem turma no período. Fora dele, marca tem_turma_no_periodo. */
    apenasComOferta: boolean;
    sabia: { buscarMateriasDetalhado?: (termos: string[], opts: { candidatasPorTermo?: number }) => Promise<BuscaDetalhada | null> };
}

/**
 * Códigos com turma no período de oferta (periodo_letivo.service: o de referência, ou o
 * anterior em férias sem turma publicada do próximo).
 * null = falha na consulta (quem chama não filtra). Nunca lança.
 */
export async function codigosComTurmaNoPeriodo(
    codigos: string[],
    universidade: Universidade
): Promise<Set<string> | null> {
    const unicos = [...new Set(codigos.map(norm).filter(Boolean))];
    if (unicos.length === 0) return new Set();
    try {
        const supabase = SupabaseWrapper.get();
        const { periodoOferta: periodo } = await resolverPeriodoDeOferta(supabase, await obterPeriodoLetivo(supabase));
        const { data: mats } = await supabase
            .from("materias")
            .select("id_materia, codigo_materia")
            .eq("universidade", universidade)
            .in("codigo_materia", unicos);
        const codigoPorId = new Map<number, string>(((mats ?? []) as any[]).map((m) => [Number(m.id_materia), norm(m.codigo_materia)]));
        if (codigoPorId.size === 0) return new Set();
        const { data: turmas } = await supabase
            .from("turmas")
            .select("id_materia")
            .eq("ano_periodo", periodo)
            .in("id_materia", [...codigoPorId.keys()]);
        return new Set(((turmas ?? []) as any[]).map((t) => codigoPorId.get(Number(t.id_materia))).filter((c): c is string => !!c));
    } catch {
        return null;
    }
}

/**
 * Busca ranqueada. null quando o Python não tem o modo detalhado (ou falhou):
 * quem chama segue o caminho antigo. Passos:
 *   1. vetores dos termos + candidatas do catálogo (Python, modo detalhado);
 *   2. optativas: cosseno com os vetores das optativas da matriz e das suas
 *      substitutas, nota combinada e limiar;
 *   3. módulo livre: candidatas do catálogo fora da matriz, sem genéricas, com
 *      nota e limiar;
 *   4. filtros do aluno (cursadas, equivalência, plano, oferta) antes do corte;
 *   5. pré-requisito pendente marcado; cortes por tipo de pedido.
 */
export async function buscarRanqueado(p: ParamsBusca): Promise<ResultadoBusca | null> {
    const { matriz, tipo } = p;
    const { universidade } = matriz;
    const cotas = COTAS[tipo];
    // Vetores das optativas (e substitutas) em paralelo com o Python: no cache
    // frio, a leitura leva de 0,2 a 0,4 s e não depende dos termos.
    const pool = cotas.optativas > 0 ? [...matriz.optativas.keys(), ...matriz.equivaleA.keys()] : [];
    const [det, vetores] = await Promise.all([
        p.sabia.buscarMateriasDetalhado?.(p.termos, { candidatasPorTermo: candidatasPorTermo(tipo) }) ?? Promise.resolve(null),
        pool.length > 0 ? vetoresDasOptativas(pool, universidade) : Promise.resolve(new Map<string, number[]>()),
    ]);
    if (!det) return null;

    const alvoDe = (cod: string): string | undefined => (matriz.optativas.has(cod) ? cod : matriz.equivaleA.get(cod));
    const cursada = (cod: string, alvo?: string) =>
        matriz.concluidas.has(cod) || (!!alvo && matriz.concluidas.has(alvo))
            ? "ja_concluida"
            : matriz.emCurso.has(cod) || (!!alvo && matriz.emCurso.has(alvo))
              ? "em_curso"
              : null;
    const nomeDe = (cod: string, alvo?: string, fallback?: string) =>
        matriz.optativas.get(cod)?.nome ?? fallback ?? (alvo ? matriz.optativas.get(alvo)?.nome : undefined) ?? cod;

    const naoRecomendaveis: ResultadoBusca["naoRecomendaveis"] = [];
    let optativasJaCursadas = false;
    let moduloLivreJaCursado = false;

    // --- 2. Optativas da matriz (e substitutas), por vetor ---------------------
    let optativas: ItemBusca[] = [];
    if (cotas.optativas > 0) {
        const nomesCatalogo = new Map(det.candidatas.map((c) => [c.codigo, c.nome]));
        const rank = ranquearPorVetor(det.vetoresTermos, vetores);
        const limiar = rank.length ? limiarDaLista(rank[0].nota, NOTA_MIN_OPTATIVA, MARGEM_OPTATIVA) : 1;
        for (const r of rank) {
            if (r.nota < limiar) break;
            const alvo = alvoDe(r.codigo);
            if (!alvo) continue;
            const nome = nomeDe(r.codigo, alvo, nomesCatalogo.get(r.codigo));
            const motivo = cursada(r.codigo, alvo) ?? (matriz.noPlano.has(r.codigo) || matriz.noPlano.has(alvo) ? "ja_adicionada_ao_plano" : null);
            if (motivo) {
                if (motivo !== "ja_adicionada_ao_plano") optativasJaCursadas = true;
                if (!naoRecomendaveis.some((n) => n.codigo === (alvo ?? r.codigo))) naoRecomendaveis.push({ codigo: alvo, nome, motivo });
                continue;
            }
            optativas.push({
                codigo: r.codigo,
                nome,
                nota: r.nota,
                carga_horaria: matriz.optativas.get(alvo)?.cargaHoraria ?? null,
                ...(alvo !== r.codigo ? { equivale_a: alvo } : {}),
            });
        }
    }

    // --- 3. Catálogo: módulo livre e obrigatórias do tema ----------------------
    const doCatalogo = det.candidatas
        .map((c) => ({ ...c, nota: notaCombinada(c.semelhancas) }))
        .sort((a, b) => b.nota - a.nota);
    const obrigatoriasDoTema = doCatalogo
        .filter((c) => matriz.obrigatorias.has(c.codigo) && c.nota >= NOTA_MIN_OPTATIVA)
        .slice(0, 5)
        .map((c) => ({ codigo: c.codigo, nome: c.nome }));
    for (const o of obrigatoriasDoTema) naoRecomendaveis.push({ ...o, motivo: "obrigatoria_do_curso" });

    let moduloLivre: ItemBusca[] = [];
    if (cotas.moduloLivre > 0) {
        const fora = doCatalogo.filter(
            (c) => !matriz.optativas.has(c.codigo) && !matriz.obrigatorias.has(c.codigo) && !matriz.equivaleA.has(c.codigo) && !ehDisciplinaGenerica(c.nome)
        );
        const limiar = fora.length ? limiarDaLista(fora[0].nota, NOTA_MIN_MODULO_LIVRE, MARGEM_MODULO_LIVRE) : 1;
        for (const c of fora) {
            if (c.nota < limiar) break;
            if (cursada(c.codigo)) {
                moduloLivreJaCursado = true;
                continue;
            }
            moduloLivre.push({ codigo: c.codigo, nome: c.nome, nota: c.nota });
        }
    }

    // --- 4. Consultas do aluno, em paralelo (independentes entre si) -----------
    // Só as mais bem colocadas: os cortes finais nunca passam de 8. Juntas, em
    // série, as três somavam ~0,5 s (perfil de 29/11).
    optativas = optativas.slice(0, 30);
    moduloLivre = moduloLivre.slice(0, 40);
    const cumpridas = new Set([...matriz.concluidas, ...matriz.emCurso]);
    const codigosCandidatos = [...optativas, ...moduloLivre].map((m) => m.codigo);
    const [ja, comTurma, pend] = await Promise.all([
        cumpridas.size > 0 ? jaCumpridasPorEquivalencia(codigosCandidatos, cumpridas, universidade) : Promise.resolve(new Set<string>()),
        codigosComTurmaNoPeriodo(codigosCandidatos, universidade),
        optativas.length > 0 ? preRequisitosPendentes(optativas.map((m) => m.equivale_a ?? m.codigo), matriz, universidade) : Promise.resolve(new Map<string, string>()),
    ]);

    // Equivalência satisfeita pelo que o aluno cursou (catálogo inteiro).
    if (ja.size > 0) {
        const [nOpt, nMl] = [optativas.length, moduloLivre.length];
        optativas = optativas.filter((m) => !ja.has(m.codigo));
        moduloLivre = moduloLivre.filter((m) => !ja.has(m.codigo));
        optativasJaCursadas ||= optativas.length < nOpt;
        moduloLivreJaCursado ||= moduloLivre.length < nMl;
    }

    // Oferta: filtra no Montador, marca fora dele.
    if (comTurma) {
        if (p.apenasComOferta) {
            optativas = optativas.filter((m) => comTurma.has(m.codigo));
            moduloLivre = moduloLivre.filter((m) => comTurma.has(m.codigo));
        } else {
            for (const m of [...optativas, ...moduloLivre]) m.tem_turma_no_periodo = comTurma.has(m.codigo);
        }
    }

    // Uma por optativa da matriz: a substituta e a original não aparecem juntas.
    // Fica a que tem turma; entre iguais nisso, a de maior nota.
    const porAlvo = new Map<string, ItemBusca>();
    for (const m of optativas) {
        const chave = m.equivale_a ?? m.codigo;
        const atual = porAlvo.get(chave);
        const melhor =
            !atual ||
            (m.tem_turma_no_periodo === true && atual.tem_turma_no_periodo !== true) ||
            (m.tem_turma_no_periodo === atual.tem_turma_no_periodo && m.nota > atual.nota);
        if (melhor) porAlvo.set(chave, m);
    }
    optativas = [...porAlvo.values()].sort((a, b) => b.nota - a.nota).slice(0, cotas.optativas);
    moduloLivre = moduloLivre.slice(0, cotas.moduloLivre);

    // --- 5. Pré-requisito pendente (marcado, não filtrado) ---------------------
    for (const m of optativas) {
        const falta = pend.get(m.equivale_a ?? m.codigo);
        if (falta) m.pre_requisito_pendente = falta;
    }

    return { optativas, moduloLivre, naoRecomendaveis: naoRecomendaveis.slice(0, 8), obrigatoriasDoTema, optativasJaCursadas, moduloLivreJaCursado };
}
