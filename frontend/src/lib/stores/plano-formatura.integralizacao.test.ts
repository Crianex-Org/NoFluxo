import { describe, it, expect, vi } from 'vitest';
import type {
	MateriaPlano,
	PlanoFormaturav1,
	PlanoFormaturav2,
	SemestrePlano
} from '$lib/types/plano-formatura';

vi.mock('$lib/services/plano-formatura.service', () => ({
	planoFormaturaService: {
		loadPreferencias: async () => ({
			limiteCreditos: 24,
			objetivo: 'equilibrio' as const,
			trabalha: false,
			onboardingConcluido: true
		}),
		savePreferencias: async () => {},
		gerarPlano: async () => null
	}
}));

vi.mock('$lib/stores/auth', () => ({
	authStore: {
		subscribe: (fn: (v: unknown) => void) => {
			fn({
				user: null,
				isAuthenticated: false,
				isAnonymous: false,
				isLoading: false,
				error: null
			});
			return () => {};
		},
		getUser: () => null
	}
}));

vi.mock('$lib/stores/fluxograma.store.svelte', () => ({
	fluxogramaStore: {
		get state() {
			return { courseData: null };
		},
		get completedCodes() {
			return new Set<string>();
		}
	}
}));

const {
	calcularHorasSemestrePlano,
	calcularCreditosSemestrePlano,
	calcularIntegralizacaoPorSemestre,
	planoFormaturaStore
} = await import('./plano-formatura.store.svelte');

const materia = (codigo: string, creditos = 4): MateriaPlano => ({
	codigo,
	nome: `Disciplina ${codigo}`,
	creditos,
	critica: false,
	desbloqueia_direto: 0,
	desbloqueia_indireto: 0,
	motivo: 'Obrigatória'
});

describe('calcularHorasSemestrePlano e calcularCreditosSemestrePlano', () => {
	it('prioriza _horasInternas quando presente e positivo', () => {
		const sem: SemestrePlano = {
			indice: 0,
			tipo: 'recomendado',
			creditos: 12,
			_horasInternas: 195,
			materias: [materia('CIC0001', 4), materia('CIC0002', 4)]
		};

		expect(calcularHorasSemestrePlano(sem)).toBe(195);
		expect(calcularCreditosSemestrePlano(sem)).toBe(12);
	});

	it('soma créditos das matérias (x15) e ch dos slots genéricos quando não há _horasInternas', () => {
		const sem: SemestrePlano = {
			indice: 0,
			tipo: 'estimado',
			creditos: 0,
			materias: [
				materia('CIC0001', 4), // 60h
				{ tipo: 'optativa_slot', ch: 60, descricao: 'Optativa' },
				{ tipo: 'complementar_slot', ch: 30, descricao: 'Complementar' }
			]
		};

		expect(calcularHorasSemestrePlano(sem)).toBe(150);
		expect(calcularCreditosSemestrePlano(sem)).toBe(10);
	});

	it('usa fallback de semestre.creditos * 15 quando lista de matérias está vazia', () => {
		const sem: SemestrePlano = {
			indice: 0,
			tipo: 'estimado',
			creditos: 16,
			materias: []
		};

		expect(calcularHorasSemestrePlano(sem)).toBe(240);
		expect(calcularCreditosSemestrePlano(sem)).toBe(16);
	});
});

describe('calcularIntegralizacaoPorSemestre', () => {
	it('retorna null quando o plano é null', () => {
		expect(calcularIntegralizacaoPorSemestre(null)).toBeNull();
	});

	it('calcula horas acumuladas mesmo sem bloco integralizacao (plano v1)', () => {
		const planoV1: PlanoFormaturav1 = {
			semestres_restantes: 2,
			formatura_estimada: '2027.1',
			plano: [
				{
					indice: 0,
					tipo: 'recomendado',
					creditos: 8,
					materias: [materia('MAT0001', 4), materia('MAT0002', 4)]
				},
				{
					indice: 1,
					tipo: 'estimado',
					creditos: 4,
					materias: [{ tipo: 'optativa_slot', ch: 60, descricao: 'Optativa' }]
				}
			]
		};

		const res = calcularIntegralizacaoPorSemestre(planoV1);
		expect(res).not.toBeNull();
		expect(res!.horasIniciais).toBe(0);
		expect(res!.horasExigidasTotal).toBe(0);
		expect(res!.emCurso).toBeNull();
		expect(res!.plano).toHaveLength(2);
		expect(res!.plano[0]).toMatchObject({
			horasDoSemestre: 120,
			creditosDoSemestre: 8,
			horasAcumuladas: 120,
			percentual: null,
			rotuloIntegralizacao: '120h integralizadas'
		});
		expect(res!.plano[1]).toMatchObject({
			horasDoSemestre: 60,
			creditosDoSemestre: 4,
			horasAcumuladas: 180,
			percentual: null,
			rotuloIntegralizacao: '180h integralizadas'
		});
		expect(res!.horasFinais).toBe(180);
		expect(res!.percentualFinal).toBeNull();
	});

	it('omite percentual quando horasExigidasTotal é 0', () => {
		const plano: PlanoFormaturav2 = {
			semestresRestantes: 1,
			materiasNaoAlocadas: [],
			chObrigatoriaFaltante: 0,
			chOptativaFaltante: 0,
			chComplementarFaltante: 0,
			integralizacao: {
				horasIntegralizadas: 300,
				horasEmCurso: 0,
				horasExigidasTotal: 0
			},
			plano: [
				{
					indice: 0,
					tipo: 'recomendado',
					creditos: 4,
					materias: [materia('CIC0101', 4)]
				}
			]
		};

		const res = calcularIntegralizacaoPorSemestre(plano)!;
		expect(res.horasIniciais).toBe(300);
		expect(res.horasFinais).toBe(360);
		expect(res.percentualFinal).toBeNull();
		expect(res.plano[0].percentual).toBeNull();
		expect(res.plano[0].rotuloIntegralizacao).toBe('360h integralizadas');
	});

	it('acumula sem matérias em curso (MATR) e calcula percentual por semestre', () => {
		const plano: PlanoFormaturav2 = {
			semestresRestantes: 2,
			materiasNaoAlocadas: [],
			chObrigatoriaFaltante: 0,
			chOptativaFaltante: 0,
			chComplementarFaltante: 0,
			integralizacao: {
				horasIntegralizadas: 1800,
				horasEmCurso: 0,
				horasExigidasTotal: 3600
			},
			plano: [
				{
					indice: 0,
					tipo: 'recomendado',
					creditos: 12,
					materias: [materia('A', 4), materia('B', 4), materia('C', 4)] // 180h
				},
				{
					indice: 1,
					tipo: 'estimado',
					creditos: 12,
					_horasInternas: 180,
					materias: [
						materia('D', 4),
						{ tipo: 'optativa_slot', ch: 90, descricao: 'Optativas' },
						{ tipo: 'complementar_slot', ch: 30, descricao: 'Complementares' }
					]
				}
			]
		};

		const res = calcularIntegralizacaoPorSemestre(plano)!;
		expect(res.emCurso).toBeNull();
		expect(res.plano[0]).toMatchObject({
			horasDoSemestre: 180,
			creditosDoSemestre: 12,
			horasAcumuladas: 1980,
			horasExigidasTotal: 3600,
			percentual: 55,
			rotuloIntegralizacao: '1980/3600h (~55% integralizado)'
		});
		expect(res.plano[1]).toMatchObject({
			horasDoSemestre: 180,
			creditosDoSemestre: 12,
			horasAcumuladas: 2160,
			horasExigidasTotal: 3600,
			percentual: 60,
			rotuloIntegralizacao: '2160/3600h (~60% integralizado)'
		});
		expect(res.horasFinais).toBe(2160);
		expect(res.percentualFinal).toBe(60);
	});

	it('percentual por semestre arredonda para baixo e só chega a 100 sem horas faltando', () => {
		const plano: PlanoFormaturav2 = {
			semestresRestantes: 2,
			materiasNaoAlocadas: [],
			chObrigatoriaFaltante: 0,
			chOptativaFaltante: 0,
			chComplementarFaltante: 0,
			// 3290 + 180 = 3470 de 3480 h = 99,7%: arredondando, virava "~100%" faltando 10 h.
			integralizacao: { horasIntegralizadas: 3290, horasEmCurso: 0, horasExigidasTotal: 3480 },
			plano: [
				{ indice: 0, tipo: 'recomendado', creditos: 12, materias: [materia('A', 4), materia('B', 4), materia('C', 4)] },
				{ indice: 1, tipo: 'estimado', creditos: 2, materias: [materia('D', 2)] }
			]
		};
		const res = calcularIntegralizacaoPorSemestre(plano)!;
		expect(res.plano[0].percentual).toBe(99);
		expect(res.plano[0].rotuloIntegralizacao).toBe('3470/3480h (~99% integralizado)');
		expect(res.plano[1].percentual).toBe(100);
		expect(res.percentualFinal).toBe(100);
	});

	it('inclui coluna emCurso quando há matérias MATR e usa horasEmCurso do backend', () => {
		const plano: PlanoFormaturav2 = {
			semestresRestantes: 1,
			semestreAtual: {
				tipo: 'em_curso',
				materias: [
					{ codigo: 'MAT001', creditos: 6, status: 'MATR' },
					{ codigo: 'MAT002', creditos: 4, status: 'MATR' }
				]
			},
			materiasNaoAlocadas: [],
			chObrigatoriaFaltante: 0,
			chOptativaFaltante: 0,
			chComplementarFaltante: 0,
			integralizacao: {
				horasIntegralizadas: 1500,
				horasEmCurso: 150,
				horasExigidasTotal: 3000
			},
			plano: [
				{
					indice: 0,
					tipo: 'recomendado',
					creditos: 10,
					materias: [materia('MAT003', 6), materia('MAT004', 4)]
				}
			]
		};

		const res = calcularIntegralizacaoPorSemestre(plano)!;
		expect(res.emCurso).toMatchObject({
			horasDoSemestre: 150,
			creditosDoSemestre: 10,
			horasAcumuladas: 1650,
			percentual: 55,
			rotuloIntegralizacao: '1650/3000h (~55% integralizado)'
		});
		expect(res.plano[0]).toMatchObject({
			horasDoSemestre: 150,
			creditosDoSemestre: 10,
			horasAcumuladas: 1800,
			percentual: 60,
			rotuloIntegralizacao: '1800/3000h (~60% integralizado)'
		});
	});

	it('usa créditos x 15 nas matérias em curso quando horasEmCurso está zerado', () => {
		const plano: PlanoFormaturav2 = {
			semestresRestantes: 1,
			materiasNaoAlocadas: [],
			chObrigatoriaFaltante: 0,
			chOptativaFaltante: 0,
			chComplementarFaltante: 0,
			integralizacao: {
				horasIntegralizadas: 1200,
				horasEmCurso: 0,
				horasExigidasTotal: 2400
			},
			plano: [
				{
					indice: 0,
					tipo: 'recomendado',
					creditos: 8,
					materias: [materia('CIC001', 4), materia('CIC002', 4)]
				}
			]
		};

		const res = calcularIntegralizacaoPorSemestre(plano, [{ creditos: 4 }, { creditos: 4 }])!;
		expect(res.emCurso).toMatchObject({
			horasDoSemestre: 120,
			creditosDoSemestre: 8,
			horasAcumuladas: 1320,
			percentual: 55
		});
		expect(res.plano[0].horasAcumuladas).toBe(1440);
		expect(res.plano[0].percentual).toBe(60);
	});

	it('limita o percentual acumulado a 100% quando as horas ultrapassam o exigido', () => {
		const plano: PlanoFormaturav2 = {
			semestresRestantes: 1,
			materiasNaoAlocadas: [],
			chObrigatoriaFaltante: 0,
			chOptativaFaltante: 0,
			chComplementarFaltante: 0,
			integralizacao: {
				horasIntegralizadas: 3540,
				horasEmCurso: 0,
				horasExigidasTotal: 3600
			},
			plano: [
				{
					indice: 0,
					tipo: 'recomendado',
					creditos: 12,
					materias: [materia('X1', 4), materia('X2', 4), materia('X3', 4)] // +180h => 3720h
				}
			]
		};

		const res = calcularIntegralizacaoPorSemestre(plano)!;
		expect(res.plano[0].horasAcumuladas).toBe(3720);
		expect(res.plano[0].percentual).toBe(100);
		expect(res.plano[0].rotuloIntegralizacao).toBe('3720/3600h (~100% integralizado)');
		expect(res.percentualFinal).toBe(100);

		planoFormaturaStore.aplicarPlanoDoChat(plano);
		expect(planoFormaturaStore.integralizacaoColunas?.percentualFinal).toBe(100);
		planoFormaturaStore.limparMemoria();
		expect(planoFormaturaStore.integralizacaoColunas).toBeNull();
	});
});

describe('paridade entre canvas e PDF/impressão', () => {
	it('projeta o mesmo % integralizado por coluna', async () => {
		const { montarSemestresImpressao } = await import(
			'$lib/components/plano-formatura/plano-impressao'
		);
		const plano: PlanoFormaturav2 = {
			semestresRestantes: 2,
			plano: [
				{ indice: 0, tipo: 'recomendado', creditos: 4, materias: [materia('MAT0001', 4)] },
				{
					indice: 1,
					tipo: 'estimado',
					creditos: 4,
					materias: [{ tipo: 'optativa_slot', ch: 60, descricao: '' }]
				}
			],
			materiasNaoAlocadas: [],
			chObrigatoriaFaltante: 0,
			chOptativaFaltante: 0,
			chComplementarFaltante: 0,
			integralizacao: { horasIntegralizadas: 500, horasEmCurso: 120, horasExigidasTotal: 1000 }
		};
		const matr = [{ codigo: 'MATR1', creditos: 8 }];

		const canvas = calcularIntegralizacaoPorSemestre(plano, matr)!;
		const pdf = montarSemestresImpressao(plano, matr, 3);

		expect([canvas.emCurso, ...canvas.plano].map((c) => `~${c!.percentual}% integralizado`)).toEqual(
			pdf.map((s) => s.integralizado)
		);
	});
});

describe('aplicarPlanoDoChat', () => {
	it('liga o efeito de "Darcy trabalhando" no canvas', async () => {
		const { embaralhoStore } = await import('./embaralho.store.svelte');
		vi.useFakeTimers();
		embaralhoStore.pedir(0);
		vi.runAllTimers();
		expect(embaralhoStore.ativo).toBe(false);

		planoFormaturaStore.aplicarPlanoDoChat({
			semestresRestantes: 0,
			plano: [],
			materiasNaoAlocadas: [],
			chObrigatoriaFaltante: 0,
			chOptativaFaltante: 0,
			chComplementarFaltante: 0
		});

		expect(embaralhoStore.ativo).toBe(true);
		vi.runAllTimers();
		vi.useRealTimers();
		planoFormaturaStore.limparMemoria();
	});
});
