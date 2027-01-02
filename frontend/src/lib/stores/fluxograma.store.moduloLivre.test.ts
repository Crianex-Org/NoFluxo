/**
 * Paridade backend x frontend do módulo livre: mesmos cenários de
 * backend/tests-ts/fixtures/modulo-livre-paridade.json, passando pelo store.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CursoModel } from '$lib/types/curso';
import { isModuloLivre, type MateriaModel } from '$lib/types/materia';
import type { EquivalenciaModel } from '$lib/types/equivalencia';

const estado = vi.hoisted(() => ({
	auth: { user: null as unknown, isAuthenticated: true, isAnonymous: false, isLoading: false, error: null },
	subs: new Set<(v: unknown) => void>(),
	curso: null as unknown
}));

vi.mock('$lib/services/fluxograma.service', () => ({
	fluxogramaService: { getCourseData: async () => estado.curso }
}));
vi.mock('$lib/stores/auth', () => ({
	authStore: {
		subscribe: (fn: (v: unknown) => void) => {
			estado.subs.add(fn);
			fn(estado.auth);
			return () => estado.subs.delete(fn);
		},
		getUser: () => estado.auth.user,
		setUser: () => {}
	}
}));
vi.mock('$lib/services/materias.service', () => ({ getMateriasByCodigos: async () => [] }));
vi.mock('svelte-sonner', () => ({ toast: { error: vi.fn(), success: vi.fn(), warning: vi.fn(), info: vi.fn() } }));
vi.mock('$lib/utils/screenshot', () => ({ captureScreenshot: vi.fn() }));

const { fluxogramaStore: store } = await import('./fluxograma.store.svelte');

interface Cenario {
	nome: string;
	obrigatorias: string[];
	optativas: string[];
	equivalencias: [string, unknown][];
	historico: [string, string, string?][];
	moduloLivre: string[];
}

const cenarios: Cenario[] = JSON.parse(
	readFileSync(
		fileURLToPath(new URL('../../../../backend/tests-ts/fixtures/modulo-livre-paridade.json', import.meta.url)),
		'utf-8'
	)
);

async function extras(c: Cenario, periodos?: string[]) {
	const materia = (codigo: string, id: number, optativa: boolean): MateriaModel => ({
		ementa: '',
		idMateria: id,
		nomeMateria: codigo,
		codigoMateria: codigo,
		nivel: optativa ? 0 : 1,
		tipoNatureza: optativa ? 1 : 0,
		creditos: 4
	});
	estado.curso = {
		nomeCurso: 'X',
		matrizCurricular: '1',
		idCurso: 10,
		totalCreditos: 240,
		classificacao: '',
		tipoCurso: '',
		semestres: 10,
		materias: [
			...c.obrigatorias.map((m, i) => materia(m, i + 1, false)),
			...c.optativas.map((m, i) => materia(m, i + 100, true))
		],
		equivalencias: c.equivalencias.map(
			([origem, logica]) =>
				({ codigoMateriaOrigem: origem, expressao: '', expressaoLogica: logica }) as EquivalenciaModel
		),
		preRequisitos: [],
		coRequisitos: []
	} as CursoModel;
	estado.auth = {
		...estado.auth,
		user: {
			idUser: 1,
			optativasManuais: [],
			dadosFluxograma: {
				dadosFluxograma: [
					c.historico.map(([codigoMateria, status, codigoEquivalente], i) => ({
						codigoMateria,
						status,
						codigoEquivalente: codigoEquivalente ?? null,
						mencao: '-',
						creditos: 4,
						nomeMateria: codigoMateria,
						anoPeriodo: periodos?.[i] ?? '2025.1'
					}))
				]
			}
		}
	};
	estado.subs.forEach((fn) => fn(estado.auth));
	await store.loadCourseData('X');
	return [...store.extrasCursadasBySemester.values()].flat();
}

const livres = async (c: Cenario) =>
	(await extras(c))
		// Em curso tem card, mas a regra das horas só olha o integralizado.
		.filter((e) => isModuloLivre(e.materia) && e.dados.status !== 'MATR')
		.map((e) => e.materia.codigoMateria)
		.sort();

describe('paridade de módulo livre (frontend)', () => {
	beforeEach(() => store.reset());

	for (const c of cenarios) {
		it(c.nome, async () => {
			expect(await livres(c)).toEqual(c.moduloLivre);
		});
	}

	const cenario = (historico: Cenario['historico'], optativas: string[] = []): Cenario => ({
		nome: '',
		obrigatorias: [],
		optativas,
		equivalencias: [],
		historico,
		moduloLivre: []
	});

	it('repetível em dois períodos gera dois cards (o backend também soma as duas vezes)', async () => {
		const c = cenario([
			['LIV0001', 'APR'],
			['LIV0001', 'APR']
		]);
		expect(await extras(c, ['2024.1', '2024.2'])).toHaveLength(2);
		expect(await extras(c, ['2024.1', '2024.1'])).toHaveLength(1);
	});

	it('par codigoEquivalente de optativa que já tem card não duplica o card', async () => {
		const cards = await extras(
			cenario(
				[
					['OPT0001', 'CUMP', 'AAA0001'],
					['AAA0001', 'APR']
				],
				['OPT0001']
			)
		);
		expect(cards.map((e) => e.materia.codigoMateria)).toEqual(['OPT0001']);
	});

	it('par invertido sem card da optativa: a cursada aparece como optativa', async () => {
		const [card] = await extras(cenario([['AAA0001', 'APR', 'OPT0001']], ['OPT0001']));
		expect(card.materia.equivaleOptativa).toBe('OPT0001');
		expect(isModuloLivre(card.materia)).toBe(false);
	});
});
