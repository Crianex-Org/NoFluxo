/**
 * Motor 2 — Servico de geracao da cadeia de formatura personalizada.
 *
 * Funcoes puras (sem IO/DB) que recebem as materias faltantes e devolvem
 * um plano semestre a semestre. O controller eh responsavel por buscar
 * as materias faltantes no banco e chamar `gerarPlano`.
 *
 * Spec: docs/motor2.md
 */

import {
    parseExpressaoLogicaFromDb,
    satisfazExpressaoLogica,
    getCodigosFromExpressaoLogica,
    getSubstitutosFromExpressaoLogica,
    type ExpressaoLogicaRecursiva,
} from "../utils/expressao_logica";
import type {
    MateriaInput,
    MateriaPlano,
    OfertaVerao,
    PlanoFormatura,
    PlanoInput,
    PreferenciasPlano,
    SemestrePlano,
    PlanoFormaturav2,
    OptativaSlot,
    ComplementarSlot,
    CargaIntegralizada,
} from "../types/planejamento";
import { ordemPeriodo, periodoPorMes } from "./periodo_letivo.service";
import { isDisciplinaIntegralizada } from "../utils/historico_sigaa";

// =============================================================
// Constantes do scoring
// =============================================================

const SCORE_OBRIGATORIA = 3;
const SCORE_PESO_DIRETO = 2;
const SCORE_PESO_INDIRETO = 1;
const SCORE_ATRASADA = 2;

// Top 30% dos scores -> critica (alem do criterio de atrasada).
const PERC_CRITICA = 0.3;

// =============================================================
// Projeção Temporal — Semestres e Datas
// =============================================================

// O período letivo de referência vem de services/periodo_letivo.service.ts
// (calendario_academico do banco); aqui só a fórmula por mês como último recurso
// quando o chamador não informa `periodoAtivo` (testes/uso direto).

/**
 * Avança N semestres a partir de uma string base.
 * Ex: avancarSemestres("2026.1", 1) → "2026.2"
 *     avancarSemestres("2026.2", 1) → "2027.1"
 */
function avancarSemestres(base: string, n: number): string {
    const parts = base.split('.');
    let ano = Number(parts[0]);
    let per = Number(parts[1]);
    for (let i = 0; i < n; i++) {
        if (per === 1) { per = 2; } else { per = 1; ano += 1; }
    }
    return `${ano}.${per}`;
}

// =============================================================
// Verão (AAAA.4)
// =============================================================

const VERAO_MAX_MATERIAS = 2;
const VERAO_MAX_HORAS = 120; // 8 créditos

/**
 * Período de verão que o aluno ainda pode cursar: as aulas de AAAA.4 são em
 * jan/fev de AAAA+1, então em janeiro o verão é o do ano anterior. Mesma regra
 * do job de coleta (scrape_turmas_lite.yml). Se há oferta, quem diz é o banco.
 */
export function periodoVerao(hoje: Date = new Date()): string {
    const [ano, mes] = hoje
        .toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" })
        .split("-")
        .map(Number);
    return `${mes === 1 ? ano - 1 : ano}.4`;
}

/**
 * Índice do semestre regular antes do qual o verão se encaixa (o primeiro a
 * partir de AAAA+1.1). `null` quando o semestre em curso já é posterior a ele.
 */
function posicaoDoVerao(periodo: string, base: string, offset: number): number | null {
    const seguinte = `${Number(periodo.split(".")[0]) + 1}.1`;
    if (offset > 0 && base >= seguinte) return null;
    let i = 0;
    while (i < MAX_SEMESTRES && avancarSemestres(base, i + offset) < seguinte) i++;
    return i;
}

/** Pedido de coluna de verão ao alocador; `semestre` é preenchido por ele. */
interface AlocacaoVerao {
    codigos: Set<string>;
    periodo: string;
    antesDoIndice: number;
    /** Verão do calendário: a coluna existe mesmo sem matéria alocada (vazia). */
    doCalendario?: boolean;
    /** MATR já no próprio verão: descontadas do limite (VERAO_MAX_MATERIAS/HORAS). */
    jaMatriculadas?: number;
    horasJaMatriculadas?: number;
    semestre?: SemestrePlano;
}

// Guard-rail contra loops infinitos no greedy.
const MAX_SEMESTRES = 40;

// =============================================================
// Util interno
// =============================================================

function norm(codigo: string): string {
    return (codigo || "").trim().toUpperCase();
}

function parseExprOrNull(raw: unknown): ExpressaoLogicaRecursiva | null {
    if (raw == null) return null;
    if (typeof raw === "object" && raw !== null && "condicoes" in (raw as object)) {
        return raw as ExpressaoLogicaRecursiva;
    }
    return parseExpressaoLogicaFromDb(raw);
}

function isAtrasada(mat: MateriaInput, semestreAtual: number): boolean {
    return mat.nivel > 0 && mat.nivel < semestreAtual;
}

/**
 * Converte Créditos em Carga Horária (1 crédito = 15h)
 */
export function creditosParaHoras(creditos: number): number {
    return (creditos || 0) * 15;
}

function getHorasSafely(materia: Partial<MateriaInput> & { creditos?: number; carga_horaria?: number }): number {
    if (materia.carga_horaria != null) return materia.carga_horaria;
    return creditosParaHoras(materia.creditos ?? 4);
}

/**
 * Retorna os créditos de uma matéria. Faz fallback usando carga_horaria se necessário.
 */
function getCreditosSafely(materia: Partial<MateriaInput> & { creditos?: number; carga_horaria?: number }): number {
    if (materia.creditos) return materia.creditos;
    if (materia.carga_horaria) return Math.ceil(materia.carga_horaria / 15);
    return 4; // Valor padrão genérico UnB
}

// =============================================================
// 1) Grafo reverso de dependencias
// =============================================================

export function buildReverseDependencyGraph(
    materias: MateriaInput[]
): Map<string, Set<string>> {
    const graph = new Map<string, Set<string>>();

    for (const m of materias) {
        graph.set(norm(m.codigo), new Set());
    }

    for (const m of materias) {
        const expr = parseExprOrNull(m.preRequisitos);
        if (!expr) continue;
        const codigosPreReq = getCodigosFromExpressaoLogica(expr).map(norm);
        for (const pr of codigosPreReq) {
            if (!graph.has(pr)) graph.set(pr, new Set());
            graph.get(pr)!.add(norm(m.codigo));
        }
    }

    return graph;
}

// =============================================================
// 2) Dependentes transitivos
// =============================================================

export function computeTransitiveDependents(
    codigo: string,
    graph: Map<string, Set<string>>
): number {
    const visitados = new Set<string>();
    const fila: string[] = [];
    const start = norm(codigo);

    const diretos = graph.get(start) ?? new Set<string>();
    for (const d of diretos) fila.push(d);

    while (fila.length > 0) {
        const cur = fila.shift()!;
        if (visitados.has(cur)) continue;
        visitados.add(cur);
        const filhos = graph.get(cur) ?? new Set<string>();
        for (const f of filhos) {
            if (!visitados.has(f) && f !== start) fila.push(f);
        }
    }

    return visitados.size;
}

// =============================================================
// 3) Score
// =============================================================

export function calcularScore(
    materia: MateriaInput,
    desbloqueiaDireto: number,
    desbloqueiaIndireto: number,
    semestreAtual: number,
    codigosComOferta?: Set<string>
): number {
    let score = 0;
    if (materia.obrigatoria) score += SCORE_OBRIGATORIA;
    score += SCORE_PESO_DIRETO * desbloqueiaDireto;
    score += SCORE_PESO_INDIRETO * desbloqueiaIndireto;
    if (isAtrasada(materia, semestreAtual)) score += SCORE_ATRASADA;

    // Bônus/Penalidade para optativas com base em oferta real
    const isOptativa = materia.tipo_natureza === 1;
    if (isOptativa && codigosComOferta) {
        const temOferta = codigosComOferta.has(norm(materia.codigo));
        if (temOferta) {
            // Bônus alto para optativas com oferta confirmada
            score += 5;
        } else {
            // Penalidade para optativas sem oferta (reduz drasticamente a prioridade)
            score = Math.max(0, score - 10);
        }
    }

    return score;
}

// =============================================================
// 4) isDesbloqueada
// =============================================================

/**
 * Expande o conjunto de materias cumpridas com as satisfeitas por EQUIVALENCIA.
 *
 * Regra (docs/unb-domain.md: "CUMP = cumprido por equivalencia — conta, desbloqueia
 * pre-requisitos"): se o que o aluno cursou satisfaz a expressao de equivalencia de Y,
 * entao Y conta como cumprida. Vale para os dois usos: nao recomendar Y de novo e
 * liberar quem depende de Y como pre-requisito.
 *
 * Uma materia pode ter varias linhas de equivalencia (curriculos/vigencias diferentes)
 * e basta UMA ser satisfeita — mesma leitura do checkEquivalencies em
 * fluxograma_controller.ts, que resolve isso na montagem do fluxograma mas so para
 * obrigatorias; aqui vale para qualquer materia da matriz.
 *
 * PASSE UNICO, de proposito: so o que o aluno cursou DE VERDADE satisfaz uma
 * equivalencia — uma materia marcada por equivalencia nao realimenta a expansao. Ou
 * seja, A=B e B=C NAO implica A=C. Equivalencia na UnB e tabela explicita, nao relacao
 * transitiva: a secretaria nao aceita a cadeia so porque os dois pares existem. Essa e
 * tambem a semantica do checkEquivalencies (fluxograma_controller.ts), que compara
 * sempre contra as disciplinas realmente integralizadas.
 *
 * Medido em 60 alunos reais: realimentar a cadeia inflaria o resultado em 30%
 * (406 -> 583 materias), mexendo em 24 dos 60 — inferencia que nao se sustenta.
 *
 * Nao muta o Set recebido.
 */
export function expandirCumpridasComEquivalencias(
    materias: MateriaInput[],
    cumpridas: Set<string>
): Set<string> {
    const base = new Set<string>();
    for (const c of cumpridas) base.add(norm(c));

    const expandido = new Set<string>(base);
    for (const m of materias) {
        const cod = norm(m.codigo);
        if (!cod || expandido.has(cod)) continue;

        const exprs = Array.isArray(m.equivalencias) ? m.equivalencias : [];
        for (const raw of exprs) {
            const expr = parseExprOrNull(raw);
            if (!expr) continue;
            // Compara contra `base` (cursado de verdade), nunca contra `expandido`.
            if (satisfazExpressaoLogica(expr, base)) {
                expandido.add(cod);
                break;
            }
        }
    }

    return expandido;
}

// =============================================================
// 4b) Oferta por equivalencia (codigo antigo na matriz, turma no codigo novo)
// =============================================================

/**
 * Mapeia cada materia da matriz para os codigos que podem SUBSTITUI-LA na busca por
 * oferta em `turmas`.
 *
 * Quando uma materia muda de codigo, a matriz continua com o antigo mas a turma e
 * publicada sob o novo. Caso real (matriz 693, Eng. de Software): CIC0151 nao tem
 * turma, mas suas equivalentes CIC0197 / FGA0158 tem.
 *
 * Direcao DIRETA apenas: so as linhas de `equivalencias` cuja origem e a propria
 * materia. A leitura inversa ("outra materia declara esta como equivalente, logo
 * cursar aquela vale por esta") e inferencia, nao fato registrado — medido em
 * producao, so 46% dos pares 1:1 tem o inverso cadastrado.
 *
 * Usa getSubstitutosFromExpressaoLogica, entao ramos "E" nao geram substituto: os
 * codigos ali so valem cursados juntos, e uma turma isolada nao cobre a materia.
 *
 * Spec: docs/superpowers/specs/2026-08-03-equivalencias-oferta-turmas-design.md
 */
export function construirSubstitutosPorCodigo(
    materias: MateriaInput[]
): Map<string, string[]> {
    const mapa = new Map<string, string[]>();

    for (const m of materias) {
        const cod = norm(m.codigo);
        if (!cod) continue;

        const exprs = Array.isArray(m.equivalencias) ? m.equivalencias : [];
        const substitutos = new Set<string>(mapa.get(cod) ?? []);
        for (const raw of exprs) {
            const expr = parseExprOrNull(raw);
            if (!expr) continue;
            for (const s of getSubstitutosFromExpressaoLogica(expr)) {
                // Uma materia nao substitui a si mesma.
                if (s !== cod) substitutos.add(s);
            }
        }

        if (substitutos.size > 0) mapa.set(cod, [...substitutos]);
    }

    return mapa;
}

/**
 * Codigos que repetiriam uma materia ja cumprida: os substitutos (ver
 * construirSubstitutosPorCodigo) de cada materia em `cumpridas`.
 *
 * E a direcao que expandirCumpridasComEquivalencias nao cobre. La, "cursou C e
 * Y ≡ C" marca Y como cumprida; aqui, "X ja esta cumprida e R ≡ X" faz R inutil —
 * cursar R nao conta de novo, a secretaria nao aproveita duas materias
 * equivalentes. Mesma regra do Montador (frontend, `jaAproveitadas` em
 * grade-pool.service.ts) e de docs/montador-de-grade.md.
 */
export function substitutosDeCumpridas(
    substitutosPorCodigo: Map<string, string[]>,
    cumpridas: Set<string>
): Set<string> {
    const out = new Set<string>();
    for (const [origem, substitutos] of substitutosPorCodigo) {
        if (!cumpridas.has(origem)) continue;
        for (const s of substitutos) out.add(s);
    }
    return out;
}

/**
 * Expande o conjunto de codigos com oferta real: uma materia da matriz tambem conta
 * como ofertada quando algum codigo que a substitui tem turma no periodo.
 *
 * PASSE UNICO, igual a expandirCumpridasComEquivalencias (commit 7e7075f4): compara
 * sempre contra a oferta REAL, nunca contra o conjunto ja expandido. A <= B e B <= C
 * nao implica A <= C — equivalencia na UnB e tabela explicita, nao relacao transitiva.
 *
 * Nao muta o Set recebido.
 */
export function expandirOfertaComEquivalencias(
    substitutosPorCodigo: Map<string, string[]>,
    codigosComOfertaPropria: Set<string>
): Set<string> {
    const base = new Set<string>();
    for (const c of codigosComOfertaPropria) base.add(norm(c));

    const expandido = new Set<string>(base);
    for (const [codigoRaw, substitutos] of substitutosPorCodigo) {
        const cod = norm(codigoRaw);
        if (!cod || expandido.has(cod)) continue;
        // Compara contra `base` (oferta real), nunca contra `expandido`.
        if (substitutos.some((s) => base.has(norm(s)))) expandido.add(cod);
    }

    return expandido;
}

export function isDesbloqueada(
    materia: MateriaInput,
    completedCodes: Set<string>
): boolean {
    const expr = parseExprOrNull(materia.preRequisitos);
    if (!expr) return true;
    const normCompleted = new Set<string>();
    for (const c of completedCodes) normCompleted.add(norm(c));
    return satisfazExpressaoLogica(expr, normCompleted);
}

// =============================================================
// 5) Distribuicao gulosa por semestres
// =============================================================

interface MateriaComScore {
    materia: MateriaInput;
    score: number;
    desbloqueiaDireto: number;
    desbloqueiaIndireto: number;
}

function precomputarScores(
    materias: MateriaInput[],
    semestreAtual: number,
    codigosComOferta?: Set<string>
): Map<string, MateriaComScore> {
    const graph = buildReverseDependencyGraph(materias);
    const out = new Map<string, MateriaComScore>();
    for (const m of materias) {
        const cod = norm(m.codigo);
        const diretos = (graph.get(cod) ?? new Set()).size;
        const indiretos = Math.max(0, computeTransitiveDependents(cod, graph) - diretos);
        const score = calcularScore(m, diretos, indiretos, semestreAtual, codigosComOferta);
        out.set(cod, {
            materia: m,
            score,
            desbloqueiaDireto: diretos,
            desbloqueiaIndireto: indiretos,
        });
    }
    return out;
}

export function distribuirPorSemestres(
    materias: MateriaInput[],
    completedCodes: Set<string>,
    preferencias: PreferenciasPlano,
    numeroPeriodo: number,
    codigosComOferta?: Set<string>,
    chOptativaFaltante?: number,
    semestreBaseStr?: string,  // ex: "2026.1" — usado para preencher labelSemestre de cada coluna
    // Quantos semestres calendario a frente de semestreBaseStr o plano deve comecar.
    // 1 quando o aluno ja esta com MATR no semestre corrente (semestre corrente ja "gasto"),
    // 0 quando o semestre corrente ainda esta livre (sem matriculas publicadas ainda) —
    // nesse caso o plano deve preencher o proprio semestre corrente, nao pular pro seguinte.
    offsetSemestre: number = 1,
    verao?: AlocacaoVerao
): SemestrePlano[] {
    if (materias.length === 0) return [];

    const scores = precomputarScores(materias, numeroPeriodo, codigosComOferta);
    const restantes = new Set<string>(materias.map((m) => norm(m.codigo)));
    const cumulados = new Set<string>();
    for (const c of completedCodes) cumulados.add(norm(c));

    // Restrições: codigos normalizados (trim + uppercase)
    const adiarSet = new Set((preferencias.restricoes?.adiar ?? []).map(norm));
    const priorizarSet = new Set((preferencias.restricoes?.priorizar ?? []).map(norm));

    const semestres: SemestrePlano[] = [];
    let indiceSemestre = 0;

    // Se há optativas faltantes, reservar espaço proporcional por semestre
    // Isso garante que haja espaço livre em distribuirSlots
    const horasReservadaParaOptativa = chOptativaFaltante && chOptativaFaltante > 0
        ? Math.min(60, Math.ceil(chOptativaFaltante / 5))  // Reservar ~1/5 do faltante por semestre, máx 60h
        : 0;

    const compararCandidatas = (a: MateriaComScore, b: MateriaComScore): number => {
        // Restrição: priorizar força pro topo (antes de score)
        const aPri = priorizarSet.has(norm(a.materia.codigo)) ? 1 : 0;
        const bPri = priorizarSet.has(norm(b.materia.codigo)) ? 1 : 0;
        if (aPri !== bPri) return bPri - aPri;
        if (b.score !== a.score) return b.score - a.score;
        if (a.materia.nivel !== b.materia.nivel) return a.materia.nivel - b.materia.nivel;
        return a.materia.codigo.localeCompare(b.materia.codigo);
    };

    const paraMateriaPlano = (e: MateriaComScore, scoreThreshold: number): MateriaPlano => {
        // Matéria é crítica se:
        // 1. Score >= threshold (top 30%), OU
        // 2. Está atrasada (nivel < semestre_atual)
        const isCritica = e.score >= scoreThreshold || (e.materia.nivel > 0 && e.materia.nivel < numeroPeriodo);
        return {
            codigo: norm(e.materia.codigo),
            nome: e.materia.nome,
            creditos: getCreditosSafely(e.materia),
            critica: isCritica,
            desbloqueiaDireto: e.desbloqueiaDireto,
            desbloqueiaIndireto: e.desbloqueiaIndireto,
            score: e.score,
            motivo: isCritica
                ? (e.materia.nivel < numeroPeriodo ? "pendente há tempo, alta prioridade" : "alta prioridade")
                : (!e.materia.obrigatoria ? "optativa escolhida por você" : ""),
            dificuldadeEstimada: e.materia.dificuldadeEstimada,
            motivoDificuldade: e.materia.motivoDificuldade,
            optativa: e.materia.obrigatoria ? undefined : true
        };
    };

    // Matérias com semestre escolhido pelo aluno ou adiadas não vão para o verão.
    const foraDoVerao = new Set<string>([
        ...adiarSet,
        ...Object.keys(preferencias.restricoes?.adicionarEm ?? {}).map(norm),
    ]);

    const alocarVerao = (v: AlocacaoVerao): void => {
        const elegivel = (cod: string): boolean =>
            restantes.has(cod) &&
            !foraDoVerao.has(cod) &&
            v.codigos.has(cod) &&
            isDesbloqueada(scores.get(cod)!.materia, cumulados);

        const candidatas = [...restantes]
            .filter(elegivel)
            .map((cod) => scores.get(cod)!)
            .sort(compararCandidatas);

        // Já matriculado no próprio verão: só completa até o limite, sem empilhar outro bloco.
        const maxMaterias = VERAO_MAX_MATERIAS - (v.jaMatriculadas ?? 0);
        const maxHoras = VERAO_MAX_HORAS - (v.horasJaMatriculadas ?? 0);
        if (maxMaterias <= 0 || maxHoras <= 0) return;

        const escolhidas = new Map<string, MateriaComScore>();
        let horas = 0;
        for (const c of candidatas) {
            const cod = norm(c.materia.codigo);
            if (escolhidas.has(cod)) continue;
            const coReq = parseExprOrNull(c.materia.coRequisitos);
            const juntas = [
                cod,
                ...(coReq ? getCodigosFromExpressaoLogica(coReq).map(norm) : []).filter(
                    (x) => x !== cod && restantes.has(x) && !escolhidas.has(x)
                ),
            ];
            // Co-requisito pendente sem turma de verão: a matéria fica para o semestre regular.
            if (!juntas.every(elegivel)) continue;
            const horasJuntas = juntas.reduce((acc, x) => acc + getHorasSafely(scores.get(x)!.materia), 0);
            if (escolhidas.size + juntas.length > maxMaterias || horas + horasJuntas > maxHoras) continue;
            for (const x of juntas) escolhidas.set(x, scores.get(x)!);
            horas += horasJuntas;
        }
        if (escolhidas.size === 0) {
            // Verão no calendário: a coluna aparece vazia (a tela avisa que nada
            // do aluno é ofertado), para o aluno ver o período e a matrícula dele.
            if (v.doCalendario) v.semestre = colunaVeraoVazia(v.periodo);
            return;
        }

        const lista = [...escolhidas.values()];
        const threshold = Math.max(...lista.map((e) => e.score), 0) * 0.7;
        v.semestre = {
            indice: -1,
            tipo: "verao",
            semestre: v.periodo,
            creditos: Math.ceil(horas / 15),
            _horasInternas: horas,
            materias: lista.map((e) => paraMateriaPlano(e, threshold)),
        };
        for (const cod of escolhidas.keys()) {
            restantes.delete(cod);
            cumulados.add(cod);
        }
    };

    while (restantes.size > 0 && indiceSemestre < MAX_SEMESTRES) {
        if (verao && !verao.semestre && indiceSemestre === verao.antesDoIndice) {
            alocarVerao(verao);
            if (restantes.size === 0) break;
        }

        // Verificar se há limite personalizado para este semestre
        const customLimit = preferencias.restricoes?.limitesPersonalizados?.[indiceSemestre];
        const creditosBase = customLimit !== undefined ? customLimit : preferencias.limiteCreditos;

        const limiteHorasPorSemestre = creditosBase * 15;
        const limiteEfetivoSemestre = Math.max(120, limiteHorasPorSemestre - horasReservadaParaOptativa);

        const candidatas: MateriaComScore[] = [];
        let adiadasNesteSemestre = 0;
        for (const cod of restantes) {
            const info = scores.get(cod)!;
            if (isDesbloqueada(info.materia, cumulados)) {
                if (adiarSet.has(cod)) {
                    adiarSet.delete(cod);
                    adiadasNesteSemestre++;
                    continue;
                }
                candidatas.push(info);
            }
        }

        if (candidatas.length === 0) {
            // Se só não há candidatas porque matérias foram adiadas neste semestre,
            // criar semestre vazio e seguir — as adiadas voltam no próximo índice.
            if (adiadasNesteSemestre > 0) {
                semestres.push({
                    indice: indiceSemestre,
                    tipo: indiceSemestre === 0 ? "recomendado" : "estimado",
                    semestre: semestreBaseStr ? avancarSemestres(semestreBaseStr, indiceSemestre + offsetSemestre) : undefined,
                    creditos: 0,
                    _horasInternas: 0,
                    materias: [],
                });
                indiceSemestre++;
                continue;
            }
            break;
        }

        candidatas.sort(compararCandidatas);

        const escolhidas: MateriaComScore[] = [];
        let horasUsadas = 0;
        let dificuldadeUsada = 0;
        const LIMITE_DIFICULDADE = 35; // Teto de dificuldade por semestre

        // Usar limiteEfetivo para reservar espaço para optativas, ou usar limite normal
        const limiteHoras = horasReservadaParaOptativa > 0
            ? Math.min(limiteEfetivoSemestre, 480)
            : Math.min(limiteHorasPorSemestre, 480);

        // B4: Mapa para lookup rápido de matérias por código
        const materiasPorCodigo = new Map<string, MateriaInput>();
        for (const m of materias) {
            materiasPorCodigo.set(norm(m.codigo), m);
        }

        for (const c of candidatas) {
            // Skip if already chosen in this semester
            if (!restantes.has(norm(c.materia.codigo))) continue;

            const horas = getHorasSafely(c.materia);

            // B4: Verificar co-requisitos
            const coReqExpr = parseExprOrNull(c.materia.coRequisitos);
            let coReqCodigos: string[] = [];
            if (coReqExpr) {
                coReqCodigos = getCodigosFromExpressaoLogica(coReqExpr).map(norm);
            }

            // B4: Calcular horas e dificuldade totais necessárias (candidata + todos os co-requisitos)
            let horasNeeded = horas;
            let diffNeeded = c.materia.dificuldadeEstimada || 4;
            const coReqsDisponiveis: { codigo: string; materia: MateriaInput; horas: number, diff: number }[] = [];

            for (const coReqCod of coReqCodigos) {
                if (restantes.has(coReqCod)) {
                    const coReqMateria = materiasPorCodigo.get(coReqCod);
                    if (coReqMateria) {
                        const horasCoReq = getHorasSafely(coReqMateria);
                        const diffCoReq = coReqMateria.dificuldadeEstimada || 4;
                        coReqsDisponiveis.push({ codigo: coReqCod, materia: coReqMateria, horas: horasCoReq, diff: diffCoReq });
                        horasNeeded += horasCoReq;
                        diffNeeded += diffCoReq;
                    }
                }
            }

            const isPriorizada = priorizarSet.has(norm(c.materia.codigo));
            const budgetDificuldadePermite = isPriorizada || (dificuldadeUsada + diffNeeded <= LIMITE_DIFICULDADE) || escolhidas.length === 0;

            // B4: Tentar alocar candidata + todos os co-requisitos juntos
            if (horasUsadas + horasNeeded <= limiteHoras && budgetDificuldadePermite) {
                // Adicionar candidata
                escolhidas.push(c);
                horasUsadas += horas;
                dificuldadeUsada += (c.materia.dificuldadeEstimada || 4);

                // Adicionar todos os co-requisitos
                for (const coReq of coReqsDisponiveis) {
                    const coReqScore = scores.get(coReq.codigo);
                    if (coReqScore) {
                        escolhidas.push(coReqScore);
                        horasUsadas += coReq.horas;
                        dificuldadeUsada += coReq.diff;
                    }
                }
            }
            // FALLBACK: Tentar alocar candidata SOLO se co-requisitos não cabem
            else if (horasUsadas + horas <= limiteHoras && (isPriorizada || dificuldadeUsada + (c.materia.dificuldadeEstimada || 4) <= LIMITE_DIFICULDADE || escolhidas.length === 0)) {
                escolhidas.push(c);
                horasUsadas += horas;
                dificuldadeUsada += (c.materia.dificuldadeEstimada || 4);
                // Co-requisitos ficarão em restantes para próximo semestre
            }
        }

        if (escolhidas.length === 0) {
            const menor = [...candidatas].sort((a, b) => getHorasSafely(a.materia) - getHorasSafely(b.materia))[0];
            escolhidas.push(menor);
            horasUsadas = getHorasSafely(menor.materia);
        }

        // Calcular threshold de crítica: top 30% do score máximo
        const maxScore = Math.max(...escolhidas.map((e) => e.score), 0);
        const scoreThreshold = maxScore * 0.7; // Top 30% = score >= 70% do máximo

        const materiasPlano = escolhidas.map((e) => paraMateriaPlano(e, scoreThreshold));

        semestres.push({
            indice: indiceSemestre,
            tipo: indiceSemestre === 0 ? "recomendado" : "estimado",
            // +1 porque o primeiro semestre do plano é o PRÓXIMO (não o atual)
            semestre: semestreBaseStr ? avancarSemestres(semestreBaseStr, indiceSemestre + offsetSemestre) : undefined,
            creditos: Math.ceil(horasUsadas / 15),
            _horasInternas: horasUsadas,  // NOVO: guardar valor exato em horas para evitar perda de precisão
            materias: materiasPlano,
        });

        for (const e of escolhidas) {
            const cod = norm(e.materia.codigo);
            restantes.delete(cod);
            cumulados.add(cod);
        }

        indiceSemestre++;
    }

    // O laço acabou antes de chegar à posição do verão (nada mais a alocar), mas o
    // verão está no calendário: a coluna aparece vazia mesmo assim.
    if (verao?.doCalendario && !verao.semestre) verao.semestre = colunaVeraoVazia(verao.periodo);

    return semestres;
}

function colunaVeraoVazia(periodo: string): SemestrePlano {
    return { indice: -1, tipo: "verao", semestre: periodo, creditos: 0, _horasInternas: 0, materias: [] };
}

// =============================================================
// 6) Marcacao de criticas + motivos textuais
// =============================================================

function calcularThresholdCritica(scoresOrdenados: number[]): number {
    if (scoresOrdenados.length === 0) return Number.POSITIVE_INFINITY;
    const sorted = [...scoresOrdenados].sort((a, b) => a - b);
    const idx = Math.floor(sorted.length * (1 - PERC_CRITICA));
    const clamped = Math.min(sorted.length - 1, Math.max(0, idx));
    return sorted[clamped];
}

function montarMotivo(m: MateriaPlano, atrasada: boolean): string {
    const partes: string[] = [];
    if (m.desbloqueiaDireto > 0) {
        const total = m.desbloqueiaDireto + m.desbloqueiaIndireto;
        partes.push(`desbloqueia ${total} materia${total !== 1 ? "s" : ""}`);
    }
    if (atrasada) partes.push("esta atrasada");
    if (partes.length === 0) partes.push("alocada para manter ritmo de formatura");
    return partes.join(" e ");
}

// =============================================================
// 7) gerarPlano (orquestracao Motor 1 Legado)
// =============================================================

export function gerarPlano(input: PlanoInput): PlanoFormatura {
    const materias = input.materiasFaltantes ?? [];
    const completedSet = new Set<string>(input.completedCodes.map(norm));

    const semestres = distribuirPorSemestres(
        materias,
        completedSet,
        input.preferencias,
        input.numeroPeriodo
    );

    if (semestres.length > 0) {
        const todosScores: number[] = [];
        for (const s of semestres) for (const m of s.materias) if ('score' in m) todosScores.push((m as any).score);
        const threshold = calcularThresholdCritica(todosScores);

        const nivelByCodigo = new Map<string, number>();
        for (const m of materias) nivelByCodigo.set(norm(m.codigo), m.nivel);

        for (const s of semestres) {
            for (const m of s.materias as MateriaPlano[]) {
                if (!m.codigo) continue;
                const nivel = nivelByCodigo.get(m.codigo) ?? 0;
                const atrasada = nivel > 0 && nivel < input.numeroPeriodo;
                m.critica = atrasada || m.score >= threshold;
                m.motivo = montarMotivo(m, atrasada);
            }
        }
    }

    const alocadas = new Set<string>();
    for (const s of semestres) for (const m of s.materias) if ('codigo' in m) alocadas.add((m as any).codigo);
    
    const naoAlocadas: string[] = [];
    for (const m of materias) {
        const cod = norm(m.codigo);
        if (!alocadas.has(cod)) naoAlocadas.push(cod);
    }
    naoAlocadas.sort();

    return {
        semestresRestantes: semestres.length,
        plano: semestres,
        materiasNaoAlocadas: naoAlocadas,
    };
}

// =============================================================
// 8) Motor 2 v2 — gerarPlanoCompletov2
// =============================================================

export interface DisciplinaFluxo {
    codigo: string;
    status?: "APR" | "REP" | "MATR" | null;
    ano_periodo?: string;
    tipo_dado?: string;
    nome?: string;
    /** Nome como o fluxograma_atual salvo no banco o grava. */
    nome_materia?: string;
    creditos?: number;
    /** Turma da matrícula real (MATR), como o histórico SIGAA registra (ex.: "01"). */
    turma?: string;
    /** Professor da matrícula real (MATR), como o histórico SIGAA registra. */
    professor?: string;
}

/**
 * Extrai do fluxograma_atual do aluno as matérias concluídas (APR/CUMP/DISP, pela
 * mesma regra do fluxograma: `isDisciplinaIntegralizada`) e as em
 * curso (MATR). Exportada para as tools do agente consultarem o histórico real.
 */
export function parseFluxograma(fluxograma_atual_str: string | null | undefined): {
    completed: Set<string>;
    currentSemester: DisciplinaFluxo[];
} {
    const completed = new Set<string>();
    const currentSemester: DisciplinaFluxo[] = [];

    const todas = lerFluxogramaAtual(fluxograma_atual_str)?.disciplinas;
    if (!todas) {
        return { completed, currentSemester };
    }

    try {
        for (const disc of todas) {
            if (isDisciplinaIntegralizada(String(disc.status ?? ""))) completed.add(norm(disc.codigo));
        }

        currentSemester.push(...matriculasEmCurso(todas));
    } catch (err) {
        console.error("Erro ao parsear fluxograma_atual:", err);
    }

    return { completed, currentSemester };
}

/** Linha da seção "Componentes pendentes" do histórico, não uma matrícula. */
const TIPO_PENDENTE = "DISCIPLINA PENDENTE";

/**
 * Lê o fluxograma_atual (string JSON ou objeto): a matriz gravada no upload e as
 * disciplinas do histórico, sem as linhas de componente pendente e sem código.
 * null = vazio, JSON inválido ou sem a lista `dados_fluxograma`.
 */
export function lerFluxogramaAtual(
    fluxograma: unknown
): { matrizCurricular: string; disciplinas: any[] } | null {
    if (!fluxograma) return null;
    let dados: any;
    try {
        dados = typeof fluxograma === "string" ? JSON.parse(fluxograma) : fluxograma;
    } catch (err) {
        console.error("Erro ao parsear fluxograma_atual:", err);
        return null;
    }
    if (!Array.isArray(dados?.dados_fluxograma)) return null;

    const disciplinas: any[] = [];
    for (const semestre of dados.dados_fluxograma) {
        if (!Array.isArray(semestre)) continue;
        for (const disc of semestre) {
            if (!disc || typeof disc !== "object") continue;
            if (String(disc.tipo_dado ?? "").trim().toUpperCase() === TIPO_PENDENTE) continue;
            if (!norm(disc.codigo)) continue;
            disciplinas.push(disc);
        }
    }
    return { matrizCurricular: String(dados.matriz_curricular ?? "").trim(), disciplinas };
}
const RE_PERIODO = /^(\d{4})\.(\d)$/;

/** Valor ordenável de "AAAA.P" (inclui verão .3/.4, ao contrário de `ordemPeriodo`); null se inválido. */
function chavePeriodo(p: unknown): number | null {
    const m = RE_PERIODO.exec(String(p ?? "").trim());
    return m ? Number(m[1]) * 10 + Number(m[2]) : null;
}

/**
 * Matrículas (MATR) do período em curso — mesma regra do frontend
 * (`frontend/src/lib/utils/resumo-perfil.ts`, `resumirDisciplinas`).
 *
 * O parser do PDF guarda a MATR mais recente POR CÓDIGO, sem olhar o período
 * global; uma matrícula que ficou sem consolidação num semestre passado chega
 * aqui como MATR. Contá-la inflava o semestre corrente do plano, descontava
 * horas que o aluno não está cursando e fazia `offsetSemestre` pular o semestre.
 *
 * - Em curso = MATR com período válido igual ao mais recente entre as MATR.
 *   MATR de período anterior fica de fora; MATR sem período só conta quando
 *   não há nenhuma MATR datada (dado legado/mínimo).
 * - Se um semestre regular (.1/.2) POSTERIOR já tem APR/REP*, nem a MATR mais
 *   recente é atual: nenhuma matrícula em curso.
 * - Aprovação no mesmo período ou sem período (CUMP) do mesmo código — ou
 *   como `codigo_equivalente` — tira a matéria; aprovação de período anterior é
 *   disciplina repetível cursada de novo, e a matrícula vale.
 * - O mesmo código (ou par matriz/equivalente) entra uma vez.
 */
function matriculasEmCurso(todas: any[]): DisciplinaFluxo[] {
    const todasMatr = todas.filter((d) => String(d.status ?? "").toUpperCase() === "MATR");
    let atual: number | null = null;
    for (const d of todasMatr) {
        const o = chavePeriodo(d.ano_periodo);
        if (o != null && (atual == null || o > atual)) atual = o;
    }

    // Sem nenhuma MATR datada (dado legado/mínimo), as MATR sem período são as
    // matrículas em curso. Havendo MATR datada, a sem período não é atual.
    const matr =
        atual == null
            ? todasMatr.filter((d) => chavePeriodo(d.ano_periodo) == null)
            : todasMatr.filter((d) => chavePeriodo(d.ano_periodo) === atual);
    if (matr.length === 0) return [];

    if (atual != null) {
        const superado = todas.some((d) => {
            const o = chavePeriodo(d.ano_periodo);
            const st = String(d.status ?? "").toUpperCase();
            const regular = o != null && (o % 10 === 1 || o % 10 === 2);
            return regular && o! > atual! && (st === "APR" || st.startsWith("REP"));
        });
        if (superado) return [];
    }

    const codigosDe = (d: any): string[] => {
        const c = norm(d.codigo);
        const eq = d.codigo_equivalente ? norm(d.codigo_equivalente) : "";
        return eq && eq !== c ? [c, eq] : [c];
    };

    const bloqueados = new Set<string>();
    for (const d of todas) {
        const st = String(d.status ?? "").toUpperCase();
        if (!isDisciplinaIntegralizada(st)) continue;
        const o = chavePeriodo(d.ano_periodo);
        if (o != null && atual != null && o < atual) continue;
        for (const c of codigosDe(d)) bloqueados.add(c);
    }

    const vistos = new Set<string>();
    const out: DisciplinaFluxo[] = [];
    for (const d of matr) {
        const cs = codigosDe(d);
        if (cs.some((c) => bloqueados.has(c) || vistos.has(c))) continue;
        for (const c of cs) vistos.add(c);
        out.push({
            codigo: cs[0],
            status: "MATR",
            ano_periodo: d.ano_periodo,
            tipo_dado: d.tipo_dado,
            nome: d.nome,
            nome_materia: d.nome_materia,
            creditos: d.creditos,
            turma: typeof d.turma === "string" && d.turma.trim() ? d.turma.trim() : undefined,
            professor: typeof d.professor === "string" && d.professor.trim() ? d.professor.trim() : undefined,
        });
    }
    return out;
}

function isEstagioOuTCC(materia: MateriaInput): boolean {
    const nomeLower = (materia.nome || "").toLowerCase();
    return (
        nomeLower.includes("estág") ||
        nomeLower.includes("tcc") ||
        nomeLower.includes("trabalho de conclus") ||
        nomeLower.includes("trabalho de graduação") ||
        nomeLower.includes("projeto final") ||
        nomeLower.includes("monografia")
    );
}

/**
 * Distribui slots de optativa e complementar nos semestres futuros.
 * Trabalha com a matemática convertendo o espaço do semestre para Horas para
 * evitar estourar o limite de créditos do plano.
 *
 * NOTA CRÍTICA: Usa _horasInternas (valor exato em horas) quando disponível para
 * evitar arredondamento duplo (horas→creditos→horas). Sem isso, cada semestre perde
 * ~3-14h de espaço due ao Math.ceil repetido. Fallback para creditosParaHoras()
 * mantém compatibilidade com dados legados.
 */
function distribuirSlots(
    semestres: SemestrePlano[],
    chOptativaFaltante: number,
    chComplementarFaltante: number,
    limiteCreditosMax: number,
    limitesPersonalizados?: Record<number, number>
): {
    semestres: SemestrePlano[];
    optativaAlocada: number;
    complementarAlocado: number;
} {
    let optativaAlocada = 0;
    let complementarAlocado = 0;

    console.log(`\n[distribuirSlots] Starting with ${semestres.length} semesters, need ${chOptativaFaltante}h optativas, ${chComplementarFaltante}h complementar`);

    for (let semIdx = 0; semIdx < semestres.length; semIdx++) {
        const semestre = semestres[semIdx];
        
        // Verificar se há limite personalizado para este semestre
        const customLimit = limitesPersonalizados?.[semIdx];
        const creditosBase = customLimit !== undefined ? customLimit : limiteCreditosMax;
        const limiteHorasMax = Math.min(creditosBase * 15, 480);

        // Usar _horasInternas se disponível para evitar reconversão que causa perda de precisão
        let horasUsadasNoSemestre = (semestre as any)._horasInternas ?? creditosParaHoras(semestre.creditos);
        const espacoDisponivelHoras = limiteHorasMax - horasUsadasNoSemestre;

        console.log(`  [Semestre ${semIdx}] Horas usadas: ${horasUsadasNoSemestre}h, espaço disponível: ${espacoDisponivelHoras}h`);

        if (espacoDisponivelHoras <= 0) {
            console.log(`    → Sem espaço, pulando`);
            continue;
        }

        // 1) Aloca slots de Optativas
        if (optativaAlocada < chOptativaFaltante) {
            const chParaAlocar = Math.min(chOptativaFaltante - optativaAlocada, espacoDisponivelHoras);
            console.log(`    → Optativa: faltam ${chOptativaFaltante - optativaAlocada}h, espaço ${espacoDisponivelHoras}h, vou alocar ${chParaAlocar}h`);
            if (chParaAlocar > 0) {
                const slot: OptativaSlot = {
                    tipo: "optativa_slot",
                    ch: chParaAlocar,
                    descricao: `Slot de Optativa (~${chParaAlocar}h)`
                };
                (semestre.materias as any[]).push(slot);
                horasUsadasNoSemestre += chParaAlocar;
                semestre.creditos += Math.ceil(chParaAlocar / 15);
                if ((semestre as any)._horasInternas) {
                    (semestre as any)._horasInternas += chParaAlocar;  // Manter _horasInternas sincronizado
                }
                optativaAlocada += chParaAlocar;
                console.log(`      ✓ Alocado ${chParaAlocar}h optativa (total acumulado: ${optativaAlocada}h)`);
            }
        } else {
            console.log(`    → Todas optativas já alocadas (${optativaAlocada}h)`);
        }

        // 2) Aloca slots de Atividades Complementares
        const espacoRestanteHoras = limiteHorasMax - horasUsadasNoSemestre;
        if (complementarAlocado < chComplementarFaltante) {
            const chParaAlocarComp = Math.min(chComplementarFaltante - complementarAlocado, espacoRestanteHoras);
            console.log(`    → Complementar: faltam ${chComplementarFaltante - complementarAlocado}h, espaço ${espacoRestanteHoras}h, vou alocar ${chParaAlocarComp}h`);
            if (chParaAlocarComp > 0) {
                const slot: ComplementarSlot = {
                    tipo: "complementar_slot",
                    ch: chParaAlocarComp,
                    descricao: `Atividades Complementares (~${chParaAlocarComp}h)`
                };
                (semestre.materias as any[]).push(slot);
                semestre.creditos += Math.ceil(chParaAlocarComp / 15);
                if ((semestre as any)._horasInternas) {
                    (semestre as any)._horasInternas += chParaAlocarComp;  // Manter _horasInternas sincronizado
                }
                complementarAlocado += chParaAlocarComp;
                console.log(`      ✓ Alocado ${chParaAlocarComp}h complementar (total acumulado: ${complementarAlocado}h)`);
            }
        } else if (chComplementarFaltante > 0) {
            console.log(`    → Todas complementares já alocadas (${complementarAlocado}h)`);
        }
    }

    console.log(`[distribuirSlots] Final: optativaAlocada=${optativaAlocada}h, complementarAlocado=${complementarAlocado}h\n`);
    return { semestres, optativaAlocada, complementarAlocado };
}

function getEarliestValidSemester(
    materia: MateriaInput,
    semestres: SemestrePlano[],
    completedCodes: Set<string>
): number {
    const expr = parseExprOrNull(materia.preRequisitos);
    if (!expr) return 0;

    const currentCumulados = new Set<string>();
    for (const c of completedCodes) currentCumulados.add(norm(c));

    for (let k = 0; k < semestres.length; k++) {
        if (satisfazExpressaoLogica(expr, currentCumulados)) {
            return k;
        }
        for (const m of semestres[k].materias) {
            if (typeof m === 'object' && 'codigo' in m) {
                currentCumulados.add(norm(m.codigo));
            }
        }
    }

    if (satisfazExpressaoLogica(expr, currentCumulados)) {
        return semestres.length;
    }
    return semestres.length; // Fallback
}

function distribuirObrigatorias(
    obrigatorias: MateriaInput[],
    completedCodes: Set<string>,
    preferencias: PreferenciasPlano,
    numeroPeriodo: number,
    codigosComOferta?: Set<string>,
    chOptativaFaltante?: number,
    semestreBaseStr?: string,  // propagado para distribuirPorSemestres para preencher labelSemestre
    offsetSemestre: number = 1,  // ver distribuirPorSemestres — 1 se ja ha MATR no semestre corrente, 0 se nao
    verao?: AlocacaoVerao
): {
    semestres: SemestrePlano[];
    naoAlocadas: string[];
} {
    const regular = obrigatorias.filter((m) => !isEstagioOuTCC(m));
    const estagioTCC = obrigatorias.filter((m) => isEstagioOuTCC(m));

    const semestres = distribuirPorSemestres(
        regular,
        completedCodes,
        preferencias,
        numeroPeriodo,
        codigosComOferta,
        chOptativaFaltante,
        semestreBaseStr,  // propagar para preencher semestre em cada SemestrePlano
        offsetSemestre,
        verao
    );

    const comVerao = new Set<string>(completedCodes);
    for (const m of verao?.semestre?.materias ?? []) {
        if ("codigo" in m) comVerao.add(norm(m.codigo));
    }

    // Se há estágio/TCC mas nenhum semestre foi criado, criar semestre vazio receptor
    if (estagioTCC.length > 0 && semestres.length === 0) {
        semestres.push({
            indice: 0,
            tipo: "estimado",
            semestre: semestreBaseStr ? avancarSemestres(semestreBaseStr, offsetSemestre) : undefined,
            creditos: 0,
            materias: [],
        });
    }

    // Ordenar estágio/TCC por nome para tentar garantir TCC 1 antes de TCC 2 (se nomes ajudarem)
    const estagioTCCOrdenado = [...estagioTCC].sort((a, b) =>
        (a.nome || "").localeCompare(b.nome || "")
    );

    const estagioTCCRestantes = new Set<string>(
        estagioTCCOrdenado.map((m) => norm(m.codigo))
    );

    // Novo loop de alocação garantindo respeito aos pré-requisitos!
    // Regra: Tentar alocar nos últimos semestres absolutos, mas NUNCA antes do earliestValid
    for (let idx = 0; idx < estagioTCCOrdenado.length; idx++) {
        const materia = estagioTCCOrdenado[idx];
        const cod = norm(materia.codigo);

        if (!estagioTCCRestantes.has(cod)) continue;

        // Descobrimos qual é o primeiro semestre em que essa matéria está desbloqueada
        // O que o verão cumpre só vale a partir do semestre que vem depois dele.
        const semVerao = getEarliestValidSemester(materia, semestres, completedCodes);
        const earliestValid = verao?.semestre
            ? Math.max(
                getEarliestValidSemester(materia, semestres, comVerao),
                Math.min(semVerao, verao.antesDoIndice)
            )
            : semVerao;
        const creditosMateria = getCreditosSafely(materia);

        // Queremos empurrar para os últimos semestres (ex: penúltimo), mas não antes do que é permitido!
        let targetIdx = Math.max(semestres.length - 2, earliestValid);

        // Garantir que targetIdx é válido e semestres existem até lá
        while (targetIdx >= semestres.length) {
            const novoIndice = semestres.length;
            semestres.push({
                indice: novoIndice,
                tipo: "estimado",
                semestre: semestreBaseStr ? avancarSemestres(semestreBaseStr, novoIndice + offsetSemestre) : undefined,
                creditos: 0,
                _horasInternas: 0,
                materias: [],
            });
        }

        // BUG FIX 1: Se adicionar TCC/Estágio ultrapassa limiteCreditos, criar novo semestre e mover pra ele
        // Mas APENAS se o semestre alvo já tiver matérias (para não criar semestres infinitos vazios se a matéria for gigante)
        if (semestres[targetIdx].creditos + creditosMateria > preferencias.limiteCreditos && semestres[targetIdx].materias.length > 0) {
            console.log(`  [TCC/Estágio] Semestre ${targetIdx} atingiria ${semestres[targetIdx].creditos + creditosMateria} cr (limite: ${preferencias.limiteCreditos}), movendo para o próximo`);

            targetIdx++;
            if (targetIdx >= semestres.length) {
                const novoIndice = semestres.length;
                semestres.push({
                    indice: novoIndice,
                    tipo: "estimado",
                    semestre: semestreBaseStr ? avancarSemestres(semestreBaseStr, novoIndice + offsetSemestre) : undefined,
                    creditos: 0,
                    _horasInternas: 0,
                    materias: [],
                });
            }
        }

        const mPlano: MateriaPlano = {
            codigo: cod,
            nome: materia.nome,
            creditos: creditosMateria,
            critica: true,
            desbloqueiaDireto: 0,
            desbloqueiaIndireto: 0,
            score: 100,
            motivo: montarMotivo({ codigo: cod, nome: materia.nome, creditos: creditosMateria, critica: true, desbloqueiaDireto: 0, desbloqueiaIndireto: 0, score: 100, motivo: "" } as MateriaPlano, false),
            dificuldadeEstimada: materia.dificuldadeEstimada,
            motivoDificuldade: materia.motivoDificuldade
        };

        (semestres[targetIdx].materias as any[]).push(mPlano);
        semestres[targetIdx].creditos += creditosMateria;
        const horasMateria = getHorasSafely(materia);
        if ((semestres[targetIdx] as any)._horasInternas != null) {
            (semestres[targetIdx] as any)._horasInternas += horasMateria;
        }
        estagioTCCRestantes.delete(cod);
    }

    const naoAlocadas = Array.from(estagioTCCRestantes).sort();
    return { semestres, naoAlocadas };
}

/**
 * Quantos semestres a partir do período de referência o plano pula antes da 1ª coluna.
 *
 * - Sem MATR: 0 — o período de referência está livre e o plano começa nele.
 * - MATR no período regular P: max(0, ordem(P) − ordem(base) + 1). Com MATR no
 *   próprio período de referência, ele está "gasto" (aparece em semestreAtual) e o
 *   plano começa no seguinte; com MATR já no período seguinte (aluno matriculou o
 *   próximo semestre antes da virada), pula também esse, sem coluna duplicada; com
 *   MATR de período já encerrado (PDF ainda sem a consolidação, ex. 2026.2 em
 *   dez/2026 com base 2027.1), não desloca.
 * - MATR no verão AAAA.3/.4: o verão não ocupa um semestre regular; o (AAAA+1).1
 *   continua livre → max(0, ordem((AAAA+1).1) − ordem(base)).
 * - MATR sem período (dado legado): em aulas, 1 (assume o período corrente, gasto);
 *   em férias (`emAulas = false`), 0 — a base já é o PRÓXIMO período e a MATR só pode
 *   ser do período que acabou, então não pode empurrar o plano um semestre à frente.
 */
function calcularOffsetSemestre(currentSemester: DisciplinaFluxo[], base: string, emAulas: boolean = true): number {
    if (currentSemester.length === 0) return 0;
    const ordemBase = ordemPeriodo(base);
    let maior: number | null = null; // ordem do último semestre regular ocupado por MATR
    for (const m of currentSemester) {
        const p = String(m.ano_periodo ?? "").trim();
        let ocupado = ordemPeriodo(p);
        const verao = /^(\d{4})\.[34]$/.exec(p);
        if (ocupado == null && verao) ocupado = (ordemPeriodo(`${Number(verao[1]) + 1}.1`) as number) - 1;
        if (ocupado != null && (maior == null || ocupado > maior)) maior = ocupado;
    }
    if (maior == null) return emAulas ? 1 : 0;
    if (ordemBase == null) return 1;
    return Math.max(0, maior - ordemBase + 1);
}

/**
 * Período regular (.1/.2) a que o `semestre_atual` do aluno (o "Período Letivo
 * Atual" do histórico SIGAA) se refere: o mais recente com qualquer registro no
 * histórico (aprovação, reprovação, matrícula, dispensa...). Verão não conta, como
 * no SIGAA. null sem nenhum período regular datado.
 *
 * Em férias, depois da consolidação, o SIGAA ainda numera o período que acabou
 * (ex.: 8 para 2026.2 em dez/2026) e o plano já começa no seguinte; ancorar no
 * período real evita repetir o número na 1ª coluna.
 */
export function periodoDoSemestreAtual(disciplinas: any[]): string | null {
    let melhor: string | null = null;
    let ordemMelhor: number | null = null;
    for (const d of disciplinas) {
        const p = String(d?.ano_periodo ?? "").trim();
        const o = ordemPeriodo(p);
        if (o != null && (ordemMelhor == null || o > ordemMelhor)) {
            ordemMelhor = o;
            melhor = p;
        }
    }
    return melhor;
}

/**
 * Preenche `numeroSemestre` das colunas regulares do plano — fonte única da
 * numeração para as telas e o agente.
 *
 * Com o período de referência e o da coluna: semestreAtual + distância em
 * semestres regulares entre os dois (2026.2 = 8 → 2027.1 = 9). Sem um deles cai na
 * posição: semestreAtual + indice + offsetSemestre (a 1ª coluna é o próprio
 * semestre corrente quando não há MATR). Sem semestreAtual (≤ 0) não numera.
 */
export function numerarSemestresDoPlano(
    semestres: SemestrePlano[],
    semestreAtual: number,
    periodoReferencia: string | null,
    offsetSemestre: number
): void {
    if (!Number.isFinite(semestreAtual) || semestreAtual <= 0) return;
    const ordemRef = ordemPeriodo(periodoReferencia);
    for (const s of semestres) {
        if (s.tipo === "verao") continue;
        const ordemCol = ordemPeriodo(s.semestre);
        s.numeroSemestre =
            ordemRef != null && ordemCol != null
                ? semestreAtual + (ordemCol - ordemRef)
                : semestreAtual + s.indice + offsetSemestre;
    }
}

export function gerarPlanoCompletov2(
    _idUser: string,
    _idCurso: string,
    semestreAtual: number,
    cargaHorariaIntegralizada: CargaIntegralizada,
    exigidaMatriz: CargaIntegralizada,
    fluxogramaAtualJson: string | null | undefined,
    materias: MateriaInput[],
    preferencias?: PreferenciasPlano,
    codigosComOferta?: Set<string>,
    periodoAtivo?: string,  // obterPeriodoLetivo (periodo_letivo.service, calendario_academico); sem ele cai na fórmula por data
    ofertaVerao?: OfertaVerao,
    emAulas: boolean = true // PeriodoLetivo.emAulas; false em férias (afeta só MATR legado sem período)
): PlanoFormaturav2 {
    
    const prefs: PreferenciasPlano = preferencias ?? {
        limiteCreditos: 24,
        objetivo: "equilibrado",
        trabalha: false,
    };

    // Log informações sobre optativas com oferta real
    if (codigosComOferta && codigosComOferta.size > 0) {
        const optativasComOferta = materias.filter(m => m.tipo_natureza === 1 && codigosComOferta.has(norm(m.codigo)));
        const optativasSemOferta = materias.filter(m => m.tipo_natureza === 1 && !codigosComOferta.has(norm(m.codigo)));
        console.log(`\n[Motor2 v2] Optativas com oferta real: ${optativasComOferta.length} (${optativasComOferta.map(m => m.codigo).join(', ')})`);
        console.log(`[Motor2 v2] Optativas SEM oferta real: ${optativasSemOferta.length} (${optativasSemOferta.map(m => m.codigo).join(', ')})`);
    }

    const { completed, currentSemester } = parseFluxograma(fluxogramaAtualJson);

    // Mapeamento preciso da Carga Horária das disciplinas MATR 
    const horasSemestreAtual = {
        obrigatoria: 0,
        optativa: 0,
        complementar: 0,
    };

    for (const m of currentSemester) {
        const matInfo = materias.find(mat => norm(mat.codigo) === norm(m.codigo));
        const chMateria = matInfo ? getHorasSafely(matInfo) : creditosParaHoras(m.creditos ?? 4);

        if (matInfo?.obrigatoria) {
            horasSemestreAtual.obrigatoria += chMateria;
        } else if (matInfo || !/^MONITORIA\b/i.test(m.nome_materia ?? m.nome ?? "")) {
            // Monitoria em curso não abate as optativas a escolher.
            horasSemestreAtual.optativa += chMateria;
        }
    }

    // Calcula CH faltante real = Exigida - Feita - Em Curso
    const chFaltante = {
        total: Math.max(0, exigidaMatriz.total - cargaHorariaIntegralizada.total),
        obrigatoria: Math.max(0,
            exigidaMatriz.obrigatoria
            - cargaHorariaIntegralizada.obrigatoria
            - horasSemestreAtual.obrigatoria  // B2: abater CH obrigatória em andamento
        ),
        optativa: Math.max(0, exigidaMatriz.optativa - cargaHorariaIntegralizada.optativa - horasSemestreAtual.optativa),
        complementar: Math.max(0, exigidaMatriz.complementar - cargaHorariaIntegralizada.complementar)
    };

    // Log estratégia de alocação com espaço reservado
    console.log(`\n[Motor2 v2] Estratégia de alocação: Reservando espaço para ${chFaltante.optativa}h de optativas`);
    const horasReservadaPorSemestre = chFaltante.optativa > 0
        ? Math.min(60, Math.ceil(chFaltante.optativa / 5))
        : 0;
    console.log(`[Motor2 v2] Espaço reservado por semestre: ~${horasReservadaPorSemestre}h`);
    console.log(`[Motor2 v2] Limite efetivo para obrigatórias: ${prefs.limiteCreditos * 15 - horasReservadaPorSemestre}h/semestre\n`);

    // B1: Criar completedPlusMatr que inclui matérias concluídas E em andamento (MATR)
    const completedPlusMatrBase = new Set(completed);
    for (const m of currentSemester) {
        completedPlusMatrBase.add(norm(m.codigo));
    }

    // Equivalência: matéria satisfeita por algo que o aluno já cursou conta como
    // cumprida — não entra no plano de novo e libera quem depende dela. O fluxograma
    // só pré-resolve isso para obrigatórias (fluxograma_controller.checkEquivalencies),
    // então sem esta expansão as optativas equivalentes escapavam.
    const completedPlusMatr = expandirCumpridasComEquivalencias(materias, completedPlusMatrBase);

    const materiasFaltantes = materias.filter((m) => !completedPlusMatr.has(norm(m.codigo)));

    // Optativas que o aluno pediu para ADICIONAR (via chat) entram na alocacao como
    // materias concretas, no mesmo pipeline das obrigatorias; a CH delas abate a
    // reserva de slots e a CH optativa faltante mais abaixo.
    const adicionadas = new Set((prefs.restricoes?.adicionar ?? []).map(norm));
    const obrigatorias = materiasFaltantes.filter(
        (m) => m.obrigatoria || adicionadas.has(norm(m.codigo))
    );

    // Período de referência (periodo_letivo.service: calendário do banco; em férias já
    // é o PRÓXIMO período). Rótulo da coluna de índice 0 quando offset = 0.
    const semestreBaseStr = periodoAtivo ?? periodoPorMes();
    const offsetSemestre = calcularOffsetSemestre(currentSemester, semestreBaseStr, emAulas);

    const antesDoIndice = ofertaVerao && (ofertaVerao.codigos.size > 0 || ofertaVerao.doCalendario)
        ? posicaoDoVerao(ofertaVerao.periodo, semestreBaseStr, offsetSemestre)
        : null;
    // MATR no próprio verão ofertado (ex.: 2026.4 em jan/2027): descontadas do limite.
    const matrNoVerao = ofertaVerao
        ? currentSemester.filter((m) => String(m.ano_periodo ?? "").trim() === ofertaVerao.periodo)
        : [];
    const horasMatrNoVerao = matrNoVerao.reduce((acc, m) => {
        const info = materias.find((mat) => norm(mat.codigo) === norm(m.codigo));
        return acc + (info ? getHorasSafely(info) : creditosParaHoras(m.creditos ?? 4));
    }, 0);
    const verao: AlocacaoVerao | undefined = ofertaVerao && antesDoIndice != null
        ? { ...ofertaVerao, antesDoIndice, jaMatriculadas: matrNoVerao.length, horasJaMatriculadas: horasMatrNoVerao }
        : undefined;

    const { semestres, naoAlocadas } = distribuirObrigatorias(
        obrigatorias,
        completedPlusMatr,  // B1: usar completedPlusMatr em vez de completed
        prefs,
        semestreAtual,
        codigosComOferta,
        chFaltante.optativa,  // Passar horas faltantes de optativas para reservar espaço
        semestreBaseStr,      // Projeção temporal: preencher SemestrePlano.semestre
        offsetSemestre,
        verao
    );

    // Optativas com semestre escolhido pelo aluno (adicionarEm): move o card para o
    // indice pedido. So move para FRENTE do que o alocador escolheu — para tras
    // esbarraria em pre-requisitos/limite de creditos que o alocador ja respeitou.
    const adicionarEm = prefs.restricoes?.adicionarEm ?? {};
    for (const [codRaw, alvoRaw] of Object.entries(adicionarEm)) {
        const cod = norm(codRaw);
        if (!adicionadas.has(cod) || semestres.length === 0) continue;
        const alvo = Math.min(Math.max(0, Math.floor(alvoRaw)), semestres.length - 1);
        const origemIdx = semestres.findIndex((s) =>
            s.materias.some((m) => "codigo" in m && norm(m.codigo) === cod)
        );
        if (origemIdx < 0 || alvo <= origemIdx) continue;
        const origem = semestres[origemIdx];
        const pos = origem.materias.findIndex((m) => "codigo" in m && norm((m as MateriaPlano).codigo) === cod);
        const [mPlano] = origem.materias.splice(pos, 1) as MateriaPlano[];
        const destino = semestres[alvo];
        destino.materias.push(mPlano);
        const matInfo = materias.find((x) => norm(x.codigo) === cod);
        const horasReais = matInfo ? getHorasSafely(matInfo) : creditosParaHoras(mPlano.creditos);
        origem.creditos -= mPlano.creditos;
        destino.creditos += mPlano.creditos;
        if (origem._horasInternas != null) origem._horasInternas -= horasReais;
        if (destino._horasInternas != null) destino._horasInternas += horasReais;
    }

    // CH das optativas adicionadas que de fato entraram no plano: cobre parte da
    // CH optativa faltante, entao os slots genericos reservam so o restante.
    let chOptativaConcreta = 0;
    if (adicionadas.size > 0) {
        for (const sem of verao?.semestre ? [verao.semestre, ...semestres] : semestres) {
            for (const m of sem.materias) {
                if ("codigo" in m && m.codigo && adicionadas.has(norm(m.codigo))) {
                    const matInfo = materias.find((x) => norm(x.codigo) === norm(m.codigo));
                    if (matInfo && !matInfo.obrigatoria) {
                        chOptativaConcreta += matInfo.carga_horaria ?? creditosParaHoras(getCreditosSafely(matInfo));
                    }
                }
            }
        }
    }

    const { semestres: semestresComSlots, optativaAlocada, complementarAlocado } = distribuirSlots(
        semestres,
        Math.max(0, chFaltante.optativa - chOptativaConcreta),
        chFaltante.complementar,
        prefs.limiteCreditos,
        prefs.restricoes?.limitesPersonalizados
    );

    const chOptativaRestante = Math.max(0, chFaltante.optativa - chOptativaConcreta - optativaAlocada);
    const chComplementarRestante = Math.max(0, chFaltante.complementar - complementarAlocado);

    numerarSemestresDoPlano(
        semestresComSlots,
        semestreAtual,
        periodoDoSemestreAtual(lerFluxogramaAtual(fluxogramaAtualJson)?.disciplinas ?? []),
        offsetSemestre
    );

    // O verão entra só agora, depois de tudo que indexa os semestres regulares
    // (limites, adicionarEm, slots), e não conta como semestre restante.
    const semestresRegulares = semestresComSlots.length;
    const formaturaEstimada =
        semestresComSlots[semestresRegulares - 1]?.semestre ??
        (verao?.semestre?.materias.length ? verao.semestre.semestre : undefined);
    if (verao?.semestre) {
        semestresComSlots.splice(Math.min(verao.antesDoIndice, semestresRegulares), 0, verao.semestre);
    }

    // Calcula quantas obrigatórias conseguimos alocar (CH em horas)
    let chObrigatoriaAlocada = 0;
    for(const sem of semestresComSlots) {
        for(const m of sem.materias) {
            if('codigo' in m && m.codigo) {
                const matInfo = materias.find(x => norm(x.codigo) === norm(m.codigo));
                if(matInfo?.obrigatoria) {
                    chObrigatoriaAlocada += matInfo.carga_horaria ?? creditosParaHoras(getCreditosSafely(matInfo));
                }
            }
        }
    }

    // ========== DEBUG: Verify hours calculation ==========
    console.log('\n========== [Motor2] HOURS CALCULATION AUDIT ==========');
    console.log('REQUIRED vs COMPLETED:');
    console.log(`  Total:        ${cargaHorariaIntegralizada.total}/${exigidaMatriz.total}h`);
    console.log(`  Obrigatória:  ${cargaHorariaIntegralizada.obrigatoria}/${exigidaMatriz.obrigatoria}h`);
    console.log(`  Optativa:     ${cargaHorariaIntegralizada.optativa}/${exigidaMatriz.optativa}h`);
    console.log(`  Complementar: ${cargaHorariaIntegralizada.complementar}/${exigidaMatriz.complementar}h`);

    console.log('\nIN-PROGRESS (MATR):');
    console.log(`  Obrigatória (MATR): ${horasSemestreAtual.obrigatoria}h`);
    console.log(`  Optativa (MATR):    ${horasSemestreAtual.optativa}h`);
    console.log(`  MATR subjects (${currentSemester.length}): ${currentSemester.map(m => `${m.codigo}(${m.creditos || 4}cr)`).join(', ')}`);

    console.log('\nCALCULATED SHORTAGE (Required - Completed - In-Progress):');
    console.log(`  Obrigatória faltante: ${exigidaMatriz.obrigatoria} - ${cargaHorariaIntegralizada.obrigatoria} - ${horasSemestreAtual.obrigatoria} = ${chFaltante.obrigatoria}h`);
    console.log(`  Optativa faltante:    ${exigidaMatriz.optativa} - ${cargaHorariaIntegralizada.optativa} - ${horasSemestreAtual.optativa} = ${chFaltante.optativa}h`);
    console.log(`  Complementar faltante: ${exigidaMatriz.complementar} - ${cargaHorariaIntegralizada.complementar} - 0 = ${chFaltante.complementar}h`);

    console.log('\nALLOCATED IN PLAN:');
    console.log(`  Obrigatória alocada: ${chObrigatoriaAlocada}h`);
    console.log(`  Optativa alocada:    ${optativaAlocada}h`);
    console.log(`  Complementar alocado: ${complementarAlocado}h`);

    console.log('\nREMAINING AFTER PLAN:');
    console.log(`  Obrigatória restante: ${chFaltante.obrigatoria - chObrigatoriaAlocada}h`);
    console.log(`  Optativa restante:    ${chOptativaRestante}h`);
    console.log(`  Complementar restante: ${chComplementarRestante}h`);

    console.log('\nPLAN SUMMARY:');
    console.log(`  Semesters generated: ${semestresComSlots.length}`);
    console.log(`  Total non-allocated: ${naoAlocadas.length} subjects (${naoAlocadas.join(', ')})`);
    console.log('=====================================================\n');

    const resultado: PlanoFormaturav2 = {
        semestreAtual: currentSemester.length > 0 ? {
            tipo: "em_curso",
            materias: currentSemester.map((m) => {
                const matInfo = materias.find(x => norm(x.codigo) === norm(m.codigo));
                return {
                    codigo: m.codigo,
                    nome: matInfo?.nome || m.nome || m.codigo,
                    creditos: getCreditosSafely(matInfo ?? { creditos: 4 }),
                    status: "MATR",
                };
            }),
        } : undefined,
        semestresRestantes: semestresRegulares,
        formaturaEstimada,
        plano: semestresComSlots,
        materiasNaoAlocadas: naoAlocadas,
        chObrigatoriaFaltante: Math.max(0, chFaltante.obrigatoria - chObrigatoriaAlocada),
        chOptativaFaltante: chOptativaRestante,
        chComplementarFaltante: chComplementarRestante,
        integralizacao: {
            horasIntegralizadas: cargaHorariaIntegralizada.total,
            horasEmCurso:
                horasSemestreAtual.obrigatoria +
                horasSemestreAtual.optativa +
                horasSemestreAtual.complementar,
            horasExigidasTotal: exigidaMatriz.total,
        },
    };

    return resultado;
}