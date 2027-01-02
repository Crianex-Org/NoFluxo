import type { IntegralizacaoResult } from '$lib/types/matriz';
import { isOptativa, type MateriaModel } from '$lib/types/materia';
import { isDisciplinaEstagioObrigatorio } from '$lib/utils/estagio-obrigatorio';

export type DisciplinaPara70 = {
	codigo: string;
	nome: string;
	horas: number;
	optativa: boolean;
};

export type PlanoPara70 = {
	horasMeta: number;
	horasFaltantes: number;
	/** Menor quantidade entre as disciplinas conhecidas; null se a grade não cobre a meta. */
	quantidadeMinima: number | null;
	disciplinas: DisciplinaPara70[];
};

/**
 * Compara combinações das maiores obrigatórias e optativas pendentes. O teto de
 * optativas é aplicado à soma, nunca a cada disciplina separadamente. Não avalia
 * oferta, pré-requisitos ou quantos semestres serão necessários.
 */
export function planejarDisciplinasPara70(
	integralizacao: IntegralizacaoResult,
	materias: MateriaModel[],
	realizadoNucleo: number,
	cargaConsiderada: number
): PlanoPara70 {
	// Décimos de hora evitam erros de ponto flutuante na comparação com a meta.
	const meta = Math.ceil(cargaConsiderada * 7);
	const faltam = Math.max(0, meta - Math.round(realizadoNucleo * 10));
	const plano: PlanoPara70 = {
		horasMeta: meta / 10,
		horasFaltantes: faltam / 10,
		quantidadeMinima: cargaConsiderada > 0 && faltam === 0 ? 0 : null,
		disciplinas: []
	};
	if (cargaConsiderada <= 0 || faltam === 0) return plano;

	const concluidas = new Set(
		integralizacao.codigosConcluidos.map((codigo) => codigo.trim().toUpperCase())
	);
	const porCodigo = new Map<string, DisciplinaPara70>();
	for (const materia of materias) {
		const codigo = materia.codigoMateria.trim().toUpperCase();
		const horas = Number(materia.creditos) * 15;
		const nomeNormalizado = materia.nomeMateria
			.normalize('NFD')
			.replace(/[\u0300-\u036f]/g, '')
			.toUpperCase();
		const complementarObrigatoria =
			!isOptativa(materia) && /ATIVIDADES? COMPLEMENTARES?/.test(nomeNormalizado);
		if (
			!codigo ||
			concluidas.has(codigo) ||
			isDisciplinaEstagioObrigatorio(materia) ||
			complementarObrigatoria
		)
			continue;
		if (!Number.isFinite(horas) || horas <= 0 || porCodigo.has(codigo)) continue;
		porCodigo.set(codigo, {
			codigo,
			nome: materia.nomeMateria,
			horas,
			optativa: isOptativa(materia)
		});
	}

	const obrigatorias = [...porCodigo.values()].filter((materia) => !materia.optativa);
	const optativas = [...porCodigo.values()].filter((materia) => materia.optativa);
	const porCarga = (a: DisciplinaPara70, b: DisciplinaPara70) =>
		b.horas - a.horas || a.codigo.localeCompare(b.codigo);
	obrigatorias.sort(porCarga);
	optativas.sort(porCarga);
	const somas = (lista: DisciplinaPara70[]) => {
		const acumuladas = [0];
		for (const materia of lista)
			acumuladas.push(acumuladas[acumuladas.length - 1] + Math.round(materia.horas * 10));
		return acumuladas;
	};
	const somaObrigatorias = somas(obrigatorias);
	const somaOptativas = somas(optativas);
	const limiteOptativas = Math.round(
		Math.max(0, integralizacao.exigido.chOptativa - integralizacao.realizado.chOptativa) * 10
	);
	// Não sugere mais obrigatórias do que a carga ainda exigida nessa categoria.
	const limiteObrigatorias = Math.round(
		Math.max(0, integralizacao.exigido.chObrigatoria - integralizacao.realizado.chObrigatoria) * 10
	);

	let melhor: { obrigatorias: number; optativas: number; horas: number } | null = null;
	for (let nOptativas = 0; nOptativas <= optativas.length; nOptativas++) {
		const ganhoOptativas = Math.min(somaOptativas[nOptativas], limiteOptativas);
		const faltaObrigatoria = Math.max(0, faltam - ganhoOptativas);
		if (faltaObrigatoria > limiteObrigatorias) continue;

		// Menor prefixo de obrigatórias que cobre as horas restantes.
		let inicio = 0;
		let fim = obrigatorias.length;
		while (inicio < fim) {
			const meio = Math.floor((inicio + fim) / 2);
			if (somaObrigatorias[meio] >= faltaObrigatoria) fim = meio;
			else inicio = meio + 1;
		}
		const ganhoObrigatorias = Math.min(somaObrigatorias[inicio], limiteObrigatorias);
		if (ganhoObrigatorias < faltaObrigatoria) continue;
		const quantidade = inicio + nOptativas;
		const horas = somaObrigatorias[inicio] + somaOptativas[nOptativas];
		if (
			!melhor ||
			quantidade < melhor.obrigatorias + melhor.optativas ||
			(quantidade === melhor.obrigatorias + melhor.optativas && horas < melhor.horas)
		) {
			melhor = { obrigatorias: inicio, optativas: nOptativas, horas };
		}
	}
	if (melhor) {
		plano.quantidadeMinima = melhor.obrigatorias + melhor.optativas;
		plano.disciplinas = [
			...obrigatorias.slice(0, melhor.obrigatorias),
			...optativas.slice(0, melhor.optativas)
		];
	}
	return plano;
}
