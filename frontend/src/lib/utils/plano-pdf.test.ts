import { describe, expect, it } from 'vitest';
import type { PlanoFormaturav2, SemestrePlano } from '$lib/types/plano-formatura';
import {
	gerarPlanoPdf,
	montarModeloPlanoPdf,
	nomeArquivoPlanoPdf,
	resumoPlanoPdf
} from './plano-pdf';

const materia = (codigo: string, creditos = 4, extra = {}) => ({
	codigo,
	nome: `CÁLCULO ${codigo}`,
	creditos,
	critica: false,
	desbloqueia_direto: 0,
	desbloqueia_indireto: 0,
	motivo: '',
	...extra
});

function semestre(indice: number, materias: SemestrePlano['materias']): SemestrePlano {
	return { indice, tipo: indice === 0 ? 'recomendado' : 'estimado', creditos: 0, materias };
}

function plano(semestres: SemestrePlano[]): PlanoFormaturav2 {
	return {
		semestresRestantes: semestres.length,
		plano: semestres,
		materiasNaoAlocadas: [],
		chObrigatoriaFaltante: 0,
		chOptativaFaltante: 0,
		chComplementarFaltante: 0
	};
}

const entrada = (semestres: SemestrePlano[], extra = {}) => ({
	plano: plano(semestres),
	materiasMATR: [],
	semestreAtual: 3,
	nomeCurso: 'ENGENHARIA DE SOFTWARE',
	formaturaEstimada: '2028.2',
	semestresRestantes: semestres.length,
	totalCriticas: 1,
	unidade: 'creditos' as const,
	...extra
});

describe('montarModeloPlanoPdf', () => {
	it('leva o plano inteiro, com MATR primeiro, e soma a carga total', () => {
		const modelo = montarModeloPlanoPdf(
			entrada(
				[
					semestre(0, [materia('MAT001'), materia('MAT002', 6, { critica: true })]),
					semestre(1, [{ tipo: 'optativa_slot', ch: 60, descricao: '' }])
				],
				{ materiasMATR: [{ codigo: 'FGA001', nome: 'X', creditos: 2 }] }
			)
		);

		expect(modelo.semestres).toHaveLength(3);
		expect(modelo.semestres[0].titulo).toContain('Em Curso');
		expect(modelo.horasTotais).toBe(30 + 60 + 90 + 60);
		expect(modelo.curso).toBe('ENGENHARIA DE SOFTWARE');
	});

	it('curso vazio vira null', () => {
		expect(montarModeloPlanoPdf(entrada([], { nomeCurso: '  ' })).curso).toBeNull();
	});
});

describe('resumoPlanoPdf / nomeArquivoPlanoPdf', () => {
	it('resume curso, formatura, semestres e críticas no singular/plural', () => {
		const modelo = montarModeloPlanoPdf(entrada([semestre(0, [materia('A')])]));
		expect(resumoPlanoPdf(modelo)).toBe(
			'Engenharia de Software  ·  Formatura prevista 2028.2  ·  1 semestre restante  ·  1 matéria crítica'
		);
	});

	it('omite o que não existe', () => {
		const modelo = montarModeloPlanoPdf(
			entrada([], { nomeCurso: null, formaturaEstimada: null, semestresRestantes: null, totalCriticas: 0 })
		);
		expect(resumoPlanoPdf(modelo)).toBe('0 matérias críticas');
	});

	it('nome do arquivo sem acentos, com slug do curso', () => {
		expect(nomeArquivoPlanoPdf('Engenharia de Computação')).toBe(
			'plano-formatura-engenharia-de-computacao.pdf'
		);
		expect(nomeArquivoPlanoPdf(null)).toBe('plano-formatura.pdf');
	});
});

describe('gerarPlanoPdf', () => {
	it('gera um PDF de verdade, paginando planos longos', async () => {
		const semestres = Array.from({ length: 12 }, (_, i) =>
			semestre(
				i,
				Array.from({ length: 7 }, (_, j) => materia(`M${i}${j}`, 4, { critica: j === 0 }))
			)
		);
		const arquivo = await gerarPlanoPdf(montarModeloPlanoPdf(entrada(semestres)));

		expect(arquivo.type).toBe('application/pdf');
		expect(arquivo.name).toBe('plano-formatura-engenharia-de-software.pdf');
		const texto = new TextDecoder('latin1').decode(await arquivo.arrayBuffer());
		expect(texto.startsWith('%PDF-')).toBe(true);
		expect(Number(/\/Count (\d+)/.exec(texto)?.[1])).toBeGreaterThan(1);
	});

	it('gera mesmo com o plano vazio', async () => {
		const arquivo = await gerarPlanoPdf(montarModeloPlanoPdf(entrada([])));
		expect(arquivo.size).toBeGreaterThan(0);
	});
});
