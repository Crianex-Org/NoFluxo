/**
 * Módulo livre JÁ CURSADO: o que o aluno integralizou e não é obrigatória nem
 * optativa da matriz dele — nem pelo próprio código, nem por equivalência, nem
 * pelo par `codigo_equivalente` do histórico. Mesma regra do selo "módulo livre"
 * do fluxograma (frontend/src/lib/stores/fluxograma.store.svelte.ts); os
 * cenários comuns estão em tests-ts/fixtures/modulo-livre-paridade.json.
 *
 * O irmão `modulo_livre_actuator.ts` faz o contrário (sugere matérias novas).
 *
 * Propaga erro de banco: sem a matriz ou as equivalências inteiras, matéria do
 * curso seria contada como módulo livre.
 */

import type { Universidade } from "../../config/universidade";
import { SupabaseWrapper } from "../../supabase_wrapper";
import { isDisciplinaIntegralizada } from "../../utils/historico_sigaa";
import {
    expressaoDeEquivalencia,
    getCodigosFromExpressaoLogica,
    satisfazExpressaoLogica,
    type ExpressaoLogicaRecursiva,
} from "../../utils/expressao_logica";
import { creditosParaHoras } from "../plano_formatura.service";
import { buscarMatrizPorCurriculo } from "./matriz_optativas";
import { norm } from "./context";

export interface DisciplinaIntegralizada {
    codigo: string;
    /** Par registrado pelo histórico/fluxograma quando houve equivalência. */
    codigoEquivalente?: string;
    /** Ano/período ("2024.1"): repetível aprovada em períodos diferentes conta cada vez. */
    periodo?: string;
    nome?: string;
    cargaHoraria?: number;
    creditos?: number;
}

export interface ModuloLivreCalculado {
    /** Soma das disciplinas fora da matriz (sem teto). */
    horasCursadas: number;
    disciplinas: Array<{ codigo: string; nome: string; horas: number; periodo?: string }>;
    /** Fora da matriz, mas sem carga horária conhecida: não entram na soma. */
    semCargaHoraria: string[];
}

export interface ModuloLivreCursado extends ModuloLivreCalculado {
    /** `matrizes.ch_maxima_componentes_eletivos`; null se a matriz não informa. */
    tetoHoras: number | null;
    /** Estimativa do que conta na integralização: horasCursadas limitado ao teto. */
    horasQueContam: number;
}

/** Disciplinas aprovadas, cumpridas ou dispensadas (linhas de lerFluxogramaAtual). */
export function integralizadasDe(disciplinas: any[]): DisciplinaIntegralizada[] {
    return disciplinas
        .filter((d) => isDisciplinaIntegralizada(d.status))
        .map((d) => ({
            codigo: norm(d.codigo),
            codigoEquivalente: norm(d.codigo_equivalente ?? "") || undefined,
            periodo: String(d.ano_periodo ?? "").trim() || undefined,
            nome: d.nome_materia || d.nome || undefined,
            cargaHoraria: Number(d.carga_horaria) || undefined,
            creditos: Number(d.creditos) || undefined,
        }));
}

/** Função pura: separa o que não é da matriz e soma as horas. */
export function calcularModuloLivre(
    integralizadas: DisciplinaIntegralizada[],
    codigosDaMatriz: Set<string>,
    equivalencias: ExpressaoLogicaRecursiva[],
    catalogo: Map<string, { nome?: string; cargaHoraria?: number }>
): ModuloLivreCalculado {
    const cursadas = new Set<string>();
    for (const d of integralizadas) {
        cursadas.add(d.codigo);
        if (d.codigoEquivalente) cursadas.add(d.codigoEquivalente);
    }

    // Códigos que já contam para a matriz: os dela, os do par codigo_equivalente
    // (nos dois sentidos) e os de equivalência satisfeita.
    const contam = new Set(codigosDaMatriz);
    for (const d of integralizadas) {
        const par = [d.codigo, d.codigoEquivalente].filter((c): c is string => !!c);
        if (par.some((c) => codigosDaMatriz.has(c))) par.forEach((c) => contam.add(c));
    }
    for (const expr of equivalencias) {
        if (!satisfazExpressaoLogica(expr, cursadas)) continue;
        for (const c of getCodigosFromExpressaoLogica(expr)) contam.add(c);
    }

    const resultado: ModuloLivreCalculado = { horasCursadas: 0, disciplinas: [], semCargaHoraria: [] };
    // Mesmo dedup do fluxograma: código + período.
    const vistos = new Set<string>();
    for (const d of integralizadas) {
        const chave = `${d.codigo}|${d.periodo ?? ""}`;
        if (contam.has(d.codigo) || vistos.has(chave)) continue;
        vistos.add(chave);
        const info = catalogo.get(d.codigo);
        const horas = info?.cargaHoraria || d.cargaHoraria || creditosParaHoras(d.creditos ?? 0);
        if (!horas) {
            resultado.semCargaHoraria.push(d.codigo);
            continue;
        }
        resultado.horasCursadas += horas;
        resultado.disciplinas.push({
            codigo: d.codigo,
            nome: info?.nome || d.nome || d.codigo,
            horas,
            ...(d.periodo ? { periodo: d.periodo } : {}),
        });
    }
    return resultado;
}

interface LinhaEquivalencia {
    id_materia: unknown;
    id_curso?: unknown;
    curriculo?: unknown;
    data_vigencia?: unknown;
}

/** Data local em YYYY-MM-DD, comparável com a coluna date. */
function dataIso(d: Date): string {
    const mm = String(d.getMonth() + 1).padStart(2, "0");
    const dd = String(d.getDate()).padStart(2, "0");
    return `${d.getFullYear()}-${mm}-${dd}`;
}

/**
 * Por matéria de origem, só as linhas do contexto mais específico: curso +
 * currículo da matriz > curso sem currículo > global. Vigência futura sai antes.
 * Espelho de filtrarEquivalenciasDoContexto (frontend/src/lib/services/supabase-data.service.ts).
 */
export function filtrarEquivalenciasDoContexto<T extends LinhaEquivalencia>(
    linhas: T[],
    idCurso: number | null,
    curriculo: unknown,
    hoje: Date = new Date()
): T[] {
    const normCurriculo = (v: unknown) => String(v ?? "").trim().toUpperCase();
    const alvo = normCurriculo(curriculo);
    const hojeIso = dataIso(hoje);

    const porMateria = new Map<number, T[]>();
    for (const linha of linhas) {
        const id = Number(linha.id_materia);
        if (!Number.isFinite(id)) continue;
        const vigencia = linha.data_vigencia == null ? "" : String(linha.data_vigencia).slice(0, 10);
        if (vigencia !== "" && vigencia > hojeIso) continue;
        porMateria.set(id, [...(porMateria.get(id) ?? []), linha]);
    }

    const doCurso = (l: T) => l.id_curso != null && Number(l.id_curso) === idCurso;
    const semCurriculo = (l: T) => normCurriculo(l.curriculo) === "";
    const contextos: Array<(l: T) => boolean> = [
        (l) => doCurso(l) && alvo !== "" && normCurriculo(l.curriculo) === alvo,
        (l) => doCurso(l) && semCurriculo(l),
        (l) => l.id_curso == null && semCurriculo(l),
    ];
    return [...porMateria.values()].flatMap(
        (doMesmoCodigo) => contextos.map((c) => doMesmoCodigo.filter(c)).find((l) => l.length > 0) ?? []
    );
}

const PAGINA = 1000;

/** O Supabase corta em 1000 linhas por consulta. */
async function todasAsLinhas(
    consultar: (de: number, ate: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>
): Promise<any[]> {
    const linhas: any[] = [];
    for (let de = 0; ; de += PAGINA) {
        const { data, error } = await consultar(de, de + PAGINA - 1);
        if (error) throw new Error(error.message);
        const pagina = (data ?? []) as any[];
        linhas.push(...pagina);
        if (pagina.length < PAGINA) return linhas;
    }
}

/** null = matriz não encontrada ou sem matérias cadastradas. */
export async function consultarModuloLivreNoBanco(
    curriculoCompleto: string,
    integralizadas: DisciplinaIntegralizada[],
    universidade: Universidade
): Promise<ModuloLivreCursado | null> {
    const matriz = await buscarMatrizPorCurriculo(curriculoCompleto, universidade);
    if (!matriz) return null;
    const idMatriz = Number(matriz.id_matriz);
    const supabase = SupabaseWrapper.get();

    const linhas = await todasAsLinhas((de, ate) =>
        supabase
            .from("materias_por_curso")
            .select("id_materia, materias(codigo_materia)")
            .eq("id_matriz", idMatriz)
            .order("id_materia")
            .range(de, ate)
    );
    if (linhas.length === 0) return null;

    const ids = linhas.map((l) => Number(l.id_materia));
    const equivs = await todasAsLinhas((de, ate) =>
        supabase
            .from("equivalencias")
            .select("id_materia, id_curso, curriculo, data_vigencia, expressao_logica, expressao_original")
            .in("id_materia", ids)
            .order("id_equivalencia")
            .range(de, ate)
    );
    const idCurso = matriz.id_curso != null ? Number(matriz.id_curso) : null;

    const catalogo = new Map<string, { nome?: string; cargaHoraria?: number }>();
    const codigos = [...new Set(integralizadas.map((d) => d.codigo))];
    if (codigos.length > 0) {
        const { data: mats, error } = await supabase
            .from("materias")
            .select("codigo_materia, nome_materia, carga_horaria")
            .eq("universidade", universidade)
            .in("codigo_materia", codigos);
        if (error) throw new Error(error.message);
        for (const m of (mats ?? []) as any[]) {
            catalogo.set(norm(m.codigo_materia), {
                nome: m.nome_materia || undefined,
                cargaHoraria: Number(m.carga_horaria) || undefined,
            });
        }
    }

    const calculado = calcularModuloLivre(
        integralizadas,
        new Set(linhas.map((l) => norm(l.materias?.codigo_materia ?? "")).filter(Boolean)),
        filtrarEquivalenciasDoContexto(equivs, idCurso, matriz.curriculo_completo)
            .map((e) => expressaoDeEquivalencia(e.expressao_logica, e.expressao_original))
            .filter((e): e is ExpressaoLogicaRecursiva => e != null),
        catalogo
    );
    const tetoHoras = Number(matriz.ch_maxima_componentes_eletivos) > 0 ? Number(matriz.ch_maxima_componentes_eletivos) : null;
    return {
        ...calculado,
        tetoHoras,
        horasQueContam: tetoHoras == null ? calculado.horasCursadas : Math.min(calculado.horasCursadas, tetoHoras),
    };
}
