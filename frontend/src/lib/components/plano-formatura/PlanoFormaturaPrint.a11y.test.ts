// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/svelte';
import type { PlanoFormaturav2, SemestrePlano } from '$lib/types/plano-formatura';
import PlanoFormaturaPrint from './PlanoFormaturaPrint.svelte';

afterEach(cleanup);

const materia = (codigo: string, extra = {}) => ({
	codigo,
	nome: `Disciplina ${codigo}`,
	creditos: 4,
	critica: false,
	desbloqueia_direto: 0,
	desbloqueia_indireto: 0,
	motivo: '',
	...extra
});

const semestre = (indice: number, materias: SemestrePlano['materias']): SemestrePlano => ({
	indice,
	tipo: indice === 0 ? 'recomendado' : 'estimado',
	creditos: 0,
	materias
});

const plano: PlanoFormaturav2 = {
	semestresRestantes: 2,
	plano: [
		semestre(0, [materia('MAT101', { critica: true }), materia('MAT102')]),
		semestre(1, [materia('MAT201'), { tipo: 'optativa_slot', ch: 60, descricao: '' }])
	],
	materiasNaoAlocadas: [],
	chObrigatoriaFaltante: 0,
	chOptativaFaltante: 0,
	chComplementarFaltante: 0
};

function montar() {
	render(PlanoFormaturaPrint, {
		props: {
			plano,
			materiasMATR: [{ codigo: 'CIC001', nome: 'Em curso', creditos: 4 }],
			semestreAtual: 3,
			nomeCurso: 'Ciência da Computação',
			formaturaEstimada: '2028.1',
			semestresRestantes: 2,
			totalCriticas: 1,
			displayUnit: 'horas'
		}
	});
	return document.body.querySelector<HTMLElement>(':scope > .plano-print');
}

describe('PlanoFormaturaPrint (Exportar PDF = imprimir)', () => {
	it('vai para o <body>, onde a impressão o deixa como único filho visível', () => {
		expect(montar()).not.toBeNull();
	});

	it('lista o plano inteiro: em curso + todos os semestres, com slots e tags', () => {
		const raiz = montar()!;
		expect(raiz.querySelector('.curso')?.textContent).toBe('Ciência da Computação');
		const secoes = raiz.querySelectorAll('section.semestre');
		expect(secoes).toHaveLength(3);
		const linhas = [...raiz.querySelectorAll('tbody tr')].map((tr) => tr.textContent ?? '');
		expect(linhas).toHaveLength(5);
		expect(linhas.some((l) => l.includes('MAT101') && l.includes('crítica'))).toBe(true);
		expect(linhas.some((l) => l.includes('Optativas a escolher') && l.includes('optativa'))).toBe(
			true
		);
	});
});
