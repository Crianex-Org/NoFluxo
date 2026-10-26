/**
 * Indicativo de elegibilidade à mudança de curso (UnB — referência institucional):
 * não substitui edital PPC / SIGAA; usa grade + histórico carregados no NoFluxo.
 */

import { fluxogramaService } from '$lib/services/fluxograma.service';
import { getIntegralizacao } from '$lib/services/integralizacao.service';
import { supabaseDataService } from '$lib/services/supabase-data.service';
import type { IntegralizacaoResult } from '$lib/types/matriz';
import type { CargaHorariaIntegralizada, DadosFluxogramaUser } from '$lib/types/user';
import { getCompletedSubjectCodes } from '$lib/types/user';
import { getCompletedByEquivalenceCodes } from '$lib/types/equivalencia';
import type { EquivalenciaModel } from '$lib/types/equivalencia';
import { isOptativa } from '$lib/types/materia';

/** Carga mínima (h) em disciplinas obrigatórias e/ou optativas do destino conforme norma citada pela coordenação. */
export const CH_MINIMA_CURSO_DESTINO_MUDANCA = 360;

export type AvaliacaoIntegralizacaoOrigem = {
	podeAvaliar: boolean;
	/** Obrigatórias nos semestres 1 e 2 da matriz oficial (níveis 1 e 2 na grade). */
	obrigatoriosPeriodos12Total: number;
	obrigatoriosConcluidos: number;
	codigosPendentes: string[];
	/** Regra 2 (Impeditivo): Ter concluído >= 75% do curso. */
	percentualCargaConcluida: number | null;
	ultrapassou75PorcentoCarga: boolean | null;
	/** Regra 3 (Impeditivo): Ter atingido 50% do tempo máximo de permanência. */
	ultrapassou50PorcentoTempo: boolean | null;
	semestresCursados: number | null;
	prazoMaximoSemestres: number | null;
	/** null se não há base para concluir (ex.: sem grade). */
	atendeIntegralizacaoOrigem: boolean | null;
};

export type AvaliacaoIntegralizacaoDestino = {
	/** Soma CH obrigatória + optativa integralizada no destino (simulação). */
	horasObrigatoriasEOptativas: number;
	minimoHorasInstitucional: number;
	atendeCargaDestino: boolean;
	/** Aviso para cursos específicos (ex: Música requer Prova de Habilidade) */
	requerHabilidadeEspecifica: boolean;
};

export type AvaliacaoMudancaCurso = {
	origem: AvaliacaoIntegralizacaoOrigem;
	destino: AvaliacaoIntegralizacaoDestino;
};

/** Expande códigos concluídos + equivalentes declarados na matriz de origem. */
function montarCodigosContamParaGrade(
	codes: Set<string>,
	equivalencias: EquivalenciaModel[]
): Set<string> {
	const expanded = new Set<string>();
	const upper = [...codes].map((c) => String(c).trim().toUpperCase()).filter(Boolean);
	for (const c of upper) expanded.add(c);
	for (const c of getCompletedByEquivalenceCodes(equivalencias, codes))
		expanded.add(String(c).trim().toUpperCase());
	return expanded;
}

/**
 * Avalia dois eixos: (origem) obrigatórias 1º e 2º períodos conforme níveis 1–2 na grade;
 * (destino) ≥360h em obrig + optativa contabilizadas na integralização da simulação.
 */
export async function avaliarRequisitosMudancaCurso(
	dadosFluxograma: DadosFluxogramaUser,
	integralizacaoDestino: IntegralizacaoResult | null,
	integralizacaoOrigem?: IntegralizacaoResult | null,
	cargaHorariaIntegralizadaOrigem?: CargaHorariaIntegralizada | null
): Promise<AvaliacaoMudancaCurso | null> {
	if (!integralizacaoDestino) return null;

	const horasDestino =
		Math.round(
			(integralizacaoDestino.realizado.chObrigatoria + integralizacaoDestino.realizado.chOptativa) *
				10
		) / 10;

	// Aviso de Habilidade Específica (Música)
	const destRecord = integralizacaoDestino as unknown as Record<string, any>;
	const cursoDestinoNome = String(
		destRecord?.curso?.nome ?? destRecord?.nomeCurso ?? destRecord?.nome ?? ''
	);
	const isMusica =
		cursoDestinoNome.toLowerCase().includes('música') ||
		cursoDestinoNome.toLowerCase().includes('musica');

	const destino: AvaliacaoIntegralizacaoDestino = {
		horasObrigatoriasEOptativas: horasDestino,
		minimoHorasInstitucional: CH_MINIMA_CURSO_DESTINO_MUDANCA,
		atendeCargaDestino: horasDestino >= CH_MINIMA_CURSO_DESTINO_MUDANCA,
		requerHabilidadeEspecifica: isMusica
	};

	const ccOrigem = (dadosFluxograma.matrizCurricular ?? '').trim();

	// Objeto parcial default
	const defaultOrigem: AvaliacaoIntegralizacaoOrigem = {
		podeAvaliar: false,
		obrigatoriosPeriodos12Total: 0,
		obrigatoriosConcluidos: 0,
		codigosPendentes: [],
		percentualCargaConcluida: null,
		ultrapassou75PorcentoCarga: null,
		ultrapassou50PorcentoTempo: null,
		semestresCursados: null,
		prazoMaximoSemestres: null,
		atendeIntegralizacaoOrigem: null
	};

	if (!ccOrigem) {
		return { origem: defaultOrigem, destino };
	}

	let origemPartial: AvaliacaoIntegralizacaoOrigem = { ...defaultOrigem };

	try {
		// Cada fonte é independente: uma falha na grade não deve apagar CH ou prazo.
		const [cursoResult, matrizResult] = await Promise.allSettled([
			fluxogramaService.getCourseDataByCurriculoCompleto(ccOrigem),
			supabaseDataService.getMatrizByCurriculoCompleto(ccOrigem)
		]);
		const cursoOrigem = cursoResult.status === 'fulfilled' ? cursoResult.value : null;
		const matrizOrigem = matrizResult.status === 'fulfilled' ? matrizResult.value : null;
		let integralizacaoAtual = integralizacaoOrigem;
		if (!integralizacaoAtual) {
			try {
				integralizacaoAtual = await getIntegralizacao({
					curriculoCompleto: ccOrigem,
					dadosFluxograma,
					cargaHorariaIntegralizada: cargaHorariaIntegralizadaOrigem,
					equivalencias: cursoOrigem?.equivalencias ?? []
				});
			} catch {
				// Mantém os demais requisitos verificáveis quando a CH não está disponível.
				integralizacaoAtual = null;
			}
		}

		const obrigatoriasPrimeirosPeriodos = (cursoOrigem?.materias ?? []).filter((m) => {
			const n = Number(m.nivel);
			if (!Number.isFinite(n) || n < 1 || n > 2) return false;
			return !isOptativa(m);
		});

		const codigosReq = obrigatoriasPrimeirosPeriodos
			.map((m) =>
				String(m.codigoMateria ?? '')
					.trim()
					.toUpperCase()
			)
			.filter(Boolean);

		const uniqueReq = [...new Set(codigosReq)];

		const concluded = getCompletedSubjectCodes(dadosFluxograma);
		const conta = montarCodigosContamParaGrade(concluded, cursoOrigem?.equivalencias ?? []);

		const pendentes = uniqueReq.filter((c) => !conta.has(c));
		const concluidos = uniqueReq.length - pendentes.length;
		const podeAvaliarPeriodos = uniqueReq.length > 0;
		const atendePeriodos12 = podeAvaliarPeriodos ? pendentes.length === 0 : null;

		let ultrapassou75Carga: boolean | null = null;
		let percentualCarga: number | null = null;

		if (integralizacaoAtual) {
			const { realizado, exigido } = integralizacaoAtual;

			// Edital: optativas contam só até a CH prevista na estrutura do curso de origem
			const chOptativaLimitada = Math.min(realizado.chOptativa, exigido?.chOptativa ?? 0);
			const chComplementarLimitada = Math.min(
				realizado.chComplementar ?? 0,
				exigido?.chComplementar ?? 0
			);

			const chConsiderada = realizado.chObrigatoria + chOptativaLimitada + chComplementarLimitada;
			const chTotalExigida = integralizacaoAtual.exigido?.chTotal ?? 0;

			if (chTotalExigida > 0) {
				const razao = chConsiderada / chTotalExigida;
				ultrapassou75Carga = razao >= 0.75; // compara o valor bruto
				percentualCarga = Math.round(razao * 10000) / 100;
			}
		}

		let ultrapassou50Tempo: boolean | null = null;

		// formatura.maximo é o prazo oficial da matriz, não o número de níveis da grade.
		const prazoRaw = matrizOrigem?.formatura?.maximo;
		const prazoNumero = prazoRaw == null ? NaN : Number(prazoRaw);
		const prazoMaximo = Number.isFinite(prazoNumero) && prazoNumero > 0 ? prazoNumero : null;
		const cursadosNumero = dadosFluxograma.semestresCursados ?? dadosFluxograma.semestreAtual;
		const semestresCursados =
			Number.isFinite(cursadosNumero) && cursadosNumero > 0 ? cursadosNumero : null;

		if (semestresCursados !== null && prazoMaximo !== null) {
			ultrapassou50Tempo = semestresCursados / prazoMaximo >= 0.5;
		}

		const checks = [
			atendePeriodos12,
			ultrapassou75Carga === null ? null : !ultrapassou75Carga,
			ultrapassou50Tempo === null ? null : !ultrapassou50Tempo
		];
		const elegivelOrigem = checks.includes(false) ? false : checks.includes(null) ? null : true;

		origemPartial = {
			podeAvaliar: podeAvaliarPeriodos,
			obrigatoriosPeriodos12Total: uniqueReq.length,
			obrigatoriosConcluidos: concluidos,
			codigosPendentes: pendentes,
			percentualCargaConcluida: percentualCarga,
			ultrapassou75PorcentoCarga: ultrapassou75Carga,
			ultrapassou50PorcentoTempo: ultrapassou50Tempo,
			semestresCursados,
			prazoMaximoSemestres: prazoMaximo,
			atendeIntegralizacaoOrigem: elegivelOrigem
		};
	} catch {
		origemPartial = defaultOrigem;
	}

	return { origem: origemPartial, destino };
}
