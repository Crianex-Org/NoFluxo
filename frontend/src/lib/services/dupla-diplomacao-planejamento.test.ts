import { describe, expect, it } from 'vitest';
import type { IntegralizacaoResult } from '$lib/types/matriz';
import type { MateriaModel } from '$lib/types/materia';
import { planejarDisciplinasPara70 } from './dupla-diplomacao-planejamento';

function integralizacao(optativasRealizadas = 0): IntegralizacaoResult {
	return {
		curriculoCompleto: 'DESTINO',
		idMatriz: 1,
		idCurso: 1,
		exigido: { chObrigatoria: 800, chOptativa: 200, chComplementar: 100, chTotal: 1100 },
		realizado: {
			chObrigatoria: 500,
			chOptativa: optativasRealizadas,
			chComplementar: 0,
			chTotal: 500 + optativasRealizadas
		},
		faltam: {
			chObrigatoria: 300,
			chOptativa: 200 - optativasRealizadas,
			chComplementar: 100,
			chTotal: 600 - optativasRealizadas
		},
		codigosObrigatorios: [],
		codigosConcluidos: [],
		pctObrigatoria: 0,
		pctOptativa: 0,
		pctComplementar: 0,
		pctTotal: 0
	};
}

function materia(codigo: string, creditos: number, optativa = false, nome = codigo): MateriaModel {
	return {
		codigoMateria: codigo,
		creditos,
		nomeMateria: nome,
		tipoNatureza: optativa ? 1 : 0,
		nivel: optativa ? 0 : 1,
		idMateria: 1,
		ementa: ''
	};
}

describe('disciplinas para chegar a 70%', () => {
	it('usa as cargas das disciplinas, em vez de dividir por uma carga média', () => {
		const plano = planejarDisciplinasPara70(
			integralizacao(),
			[materia('A', 8), materia('B', 6), materia('C', 4)],
			500,
			1000
		);
		expect(plano.horasMeta).toBe(700);
		expect(plano.horasFaltantes).toBe(200);
		expect(plano.quantidadeMinima).toBe(2);
		expect(plano.disciplinas.map((m) => m.codigo)).toEqual(['A', 'B']);
	});

	it('retorna zero quando o requisito já está atendido', () => {
		expect(planejarDisciplinasPara70(integralizacao(), [], 700, 1000)).toMatchObject({
			horasFaltantes: 0,
			quantidadeMinima: 0,
			disciplinas: []
		});
	});

	it('desconsidera disciplinas concluídas, equivalentes, repetidas, estágios e complementares obrigatórias', () => {
		const dados = integralizacao();
		dados.codigosConcluidos = [' feito ', 'EQ'];
		const plano = planejarDisciplinasPara70(
			dados,
			[
				materia('FEITO', 20),
				materia('eq', 20),
				materia('EST', 30, false, 'ESTÁGIO SUPERVISIONADO'),
				materia('COMP', 30, false, 'ATIVIDADES COMPLEMENTARES'),
				materia('A', 8),
				materia(' a ', 8),
				materia('B', 6)
			],
			500,
			1000
		);
		expect(plano.quantidadeMinima).toBe(2);
		expect(plano.disciplinas.map((m) => m.codigo)).toEqual(['A', 'B']);
	});

	it('não conta optativas excedentes como se todas as suas horas aproveitassem', () => {
		const plano = planejarDisciplinasPara70(
			integralizacao(150),
			[materia('OPT', 20, true), materia('OBR', 4)],
			650,
			1100
		);
		// Meta 770 h: faltam 120 h; OPT só contribui com 50 h e OBR com 60 h.
		expect(plano.horasFaltantes).toBe(120);
		expect(plano.quantidadeMinima).toBeNull();
	});

	it('combina categorias respeitando o limite total de optativas', () => {
		const plano = planejarDisciplinasPara70(
			integralizacao(150),
			[materia('OPT', 20, true), materia('OBR', 6)],
			650,
			1100
		);
		expect(plano.quantidadeMinima).toBe(2);
		expect(plano.disciplinas.map((m) => m.codigo)).toEqual(['OBR', 'OPT']);
	});

	it('não sugere novas optativas quando essa categoria já está completa', () => {
		const plano = planejarDisciplinasPara70(
			integralizacao(200),
			[materia('OPT', 20, true), materia('OBR', 6)],
			700,
			1100
		);
		expect(plano.quantidadeMinima).toBe(1);
		expect(plano.disciplinas[0].codigo).toBe('OBR');
	});

	it('não inventa uma quantidade se a grade ou os créditos estiverem incompletos', () => {
		const plano = planejarDisciplinasPara70(
			integralizacao(),
			[materia('ZERO', 0), materia('NAN', NaN), materia('NEGATIVA', -1)],
			500,
			1000
		);
		expect(plano.quantidadeMinima).toBeNull();
		expect(plano.horasFaltantes).toBe(200);
	});

	it('preserva a comparação na fronteira dos 70%', () => {
		const plano = planejarDisciplinasPara70(integralizacao(), [materia('A', 1)], 699.9, 1000);
		expect(plano.horasFaltantes).toBe(0.1);
		expect(plano.quantidadeMinima).toBe(1);
	});

	it('não apresenta zero matérias como sucesso se a carga considerada é desconhecida', () => {
		expect(planejarDisciplinasPara70(integralizacao(), [], 0, 0).quantidadeMinima).toBeNull();
	});

	it('encontra o mínimo verificado por enumeração de todas as combinações pequenas', () => {
		const materias = [
			materia('A', 8),
			materia('B', 5),
			materia('C', 2),
			materia('D', 10, true),
			materia('E', 6, true),
			materia('F', 1, true)
		];
		for (const optativasRealizadas of [0, 100, 180, 200]) {
			const dados = integralizacao(optativasRealizadas);
			for (const cargaConsiderada of [900, 1000, 1100, 1200]) {
				const realizado = 500 + optativasRealizadas;
				const faltam = Math.max(0, cargaConsiderada * 0.7 - realizado);
				let minimo = Infinity;
				for (let mascara = 0; mascara < 1 << materias.length; mascara++) {
					let obrigatorias = 0,
						optativas = 0,
						quantidade = 0;
					materias.forEach((m, i) => {
						if (!(mascara & (1 << i))) return;
						quantidade++;
						if (m.tipoNatureza === 1) optativas += m.creditos * 15;
						else obrigatorias += m.creditos * 15;
					});
					if (
						Math.min(300, obrigatorias) + Math.min(200 - optativasRealizadas, optativas) >=
						faltam
					)
						minimo = Math.min(minimo, quantidade);
				}
				const plano = planejarDisciplinasPara70(dados, materias, realizado, cargaConsiderada);
				expect(plano.quantidadeMinima).toBe(Number.isFinite(minimo) ? minimo : null);
			}
		}
	});
});
