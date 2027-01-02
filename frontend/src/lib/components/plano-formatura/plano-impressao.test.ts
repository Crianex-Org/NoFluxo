import { describe, expect, it } from 'vitest';
import type { PlanoFormaturav2, SemestrePlano } from '$lib/types/plano-formatura';
import { avisoVeraoVazio, formatarCarga, montarSemestresImpressao, numeroDoSemestre, rotuloSemestrePlano } from './plano-impressao';

const materia = (codigo: string, creditos = 4, extra = {}) => ({
	codigo,
	nome: `Disciplina ${codigo}`,
	creditos,
	critica: false,
	desbloqueia_direto: 0,
	desbloqueia_indireto: 0,
	motivo: '',
	...extra
});

function semestre(indice: number, materias: SemestrePlano['materias'], extra = {}): SemestrePlano {
	return {
		indice,
		tipo: indice === 0 ? 'recomendado' : 'estimado',
		creditos: 0,
		materias,
		...extra
	};
}

function plano(semestres: SemestrePlano[], extra: Partial<PlanoFormaturav2> = {}): PlanoFormaturav2 {
	return {
		semestresRestantes: semestres.length,
		plano: semestres,
		materiasNaoAlocadas: [],
		chObrigatoriaFaltante: 0,
		chOptativaFaltante: 0,
		chComplementarFaltante: 0,
		...extra
	};
}

describe('montarSemestresImpressao', () => {
	it('lista todos os semestres e todas as matérias, inclusive slots genéricos', () => {
		const p = plano(
			Array.from({ length: 9 }, (_, i) =>
				semestre(i, [
					materia(`MAT${i}01`),
					materia(`MAT${i}02`, 6, { critica: i === 0, optativa: i === 8 }),
					{ tipo: 'optativa_slot', ch: 60, descricao: '' }
				])
			)
		);

		const saida = montarSemestresImpressao(p, [], 3);

		expect(saida).toHaveLength(9);
		expect(saida.flatMap((s) => s.linhas)).toHaveLength(27);
		expect(saida[0].linhas[1]).toMatchObject({ codigo: 'MAT002', horas: 90, critica: true });
		expect(saida[8].linhas[1].optativa).toBe(true);
		expect(saida[0].linhas[2]).toEqual({
			nome: 'Optativas a escolher',
			horas: 60,
			critica: false,
			optativa: true
		});
		expect(saida[0].horas).toBe(60 + 90 + 60);
	});

	it('põe o semestre em curso primeiro e numera os seguintes a partir dele', () => {
		const p = plano([semestre(0, [materia('A')], { semestre: '2027.1' })]);

		const saida = montarSemestresImpressao(p, [{ codigo: 'MATR1', creditos: 2 }], 4);

		expect(saida.map((s) => s.titulo)).toEqual([
			'Semestre 4 (Em Curso)',
			'Semestre 5 (2027.1) — Recomendado'
		]);
		expect(saida[0].linhas[0]).toMatchObject({ codigo: 'MATR1', nome: 'MATR1', horas: 30 });
	});

	it('projeta o % integralizado acumulado e usa _horasInternas quando existe', () => {
		const p = plano(
			[semestre(0, [materia('A')], { _horasInternas: 100 }), semestre(1, [materia('B')])],
			{ integralizacao: { horasIntegralizadas: 500, horasEmCurso: 0, horasExigidasTotal: 1000 } }
		);

		const saida = montarSemestresImpressao(p, [], 1);

		expect(saida[0]).toMatchObject({ horas: 100, integralizado: '~60% integralizado' });
		expect(saida[1]).toMatchObject({ horas: 60, integralizado: '~66% integralizado' });
	});

	it('com MATR, soma as horas em curso antes dos semestres planejados', () => {
		const p = plano([semestre(0, [materia('A')])], {
			integralizacao: { horasIntegralizadas: 500, horasEmCurso: 120, horasExigidasTotal: 1000 }
		});

		const saida = montarSemestresImpressao(p, [{ codigo: 'MATR1' }], 2);

		expect(saida[0]).toMatchObject({ horas: 60, integralizado: '~62% integralizado' });
		expect(saida[1]).toMatchObject({ integralizado: '~68% integralizado' });
	});
});

describe('rotuloSemestrePlano', () => {
	it('sem MATR, o primeiro semestre do plano é o atual', () => {
		expect(rotuloSemestrePlano(semestre(0, []), 0, 3, false)).toBe('Semestre 3 — Semestre atual');
		expect(rotuloSemestrePlano(semestre(1, []), 1, 3, false)).toBe('Semestre 4 — Estimado');
	});

	it('usa o numeroSemestre do backend: 8º em 2026.2 já encerrado → 2027.1 é o 9º, não o "atual"', () => {
		const s = semestre(0, [], { semestre: '2027.1', numeroSemestre: 9 });
		expect(rotuloSemestrePlano(s, 0, 8, false)).toBe('Semestre 9 (2027.1) — Recomendado');
	});
});

describe('numeroDoSemestre', () => {
	it('prefere o número do backend', () => {
		expect(numeroDoSemestre(semestre(0, [], { numeroSemestre: 9 }), 0, 8, false)).toBe(9);
	});

	it('plano sem o campo (legado) cai na posição', () => {
		expect(numeroDoSemestre(semestre(0, []), 0, 8, false)).toBe(8);
		expect(numeroDoSemestre(semestre(0, []), 0, 8, true)).toBe(9);
	});
});

describe('formatarCarga', () => {
	it('mostra créditos ou horas conforme a unidade da tela', () => {
		expect(formatarCarga(90, 'creditos')).toBe('6 cr');
		expect(formatarCarga(90, 'horas')).toBe('90h');
	});
});

describe('avisoVeraoVazio', () => {
	it('só na coluna de verão sem matérias', () => {
		expect(avisoVeraoVazio(semestre(-1, [], { tipo: 'verao', semestre: '2026.4' }))).toBe(
			'Nenhuma matéria pendente sua tem turma no verão'
		);
		expect(avisoVeraoVazio(semestre(0, []))).toBeUndefined();
	});
});
