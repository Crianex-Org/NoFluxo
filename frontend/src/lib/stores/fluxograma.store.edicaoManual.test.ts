import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { AuthState } from '$lib/types/auth';
import type { CursoModel } from '$lib/types/curso';
import type { EquivalenciaModel } from '$lib/types/equivalencia';
import { SubjectStatusEnum, type MateriaModel } from '$lib/types/materia';
import type { DadosFluxogramaUser, DadosMateria, OptativaManual, UserModel } from '$lib/types/user';

const authSubscribers = new Set<(value: AuthState) => void>();
let currentAuthState: AuthState = {
	user: null,
	isAuthenticated: false,
	isAnonymous: false,
	isLoading: false,
	error: null
};

function setMockAuthState(next: Partial<AuthState>) {
	currentAuthState = { ...currentAuthState, ...next };
	for (const fn of authSubscribers) {
		fn(currentAuthState);
	}
}

const getCourseDataMock = vi.fn<(courseName: string) => Promise<CursoModel>>();
const getCourseDataByCurriculoCompletoMock = vi.fn<(cc: string) => Promise<CursoModel>>();
const getMateriasByCodeMock = vi.fn<(codes: string[]) => Promise<Array<{ nome_materia?: string }>>>();
const saveOptativasManuaisMock = vi.fn<
	(
		idUser: number,
		optativas: Array<{ codigo: string; nivel_alocado: number; status: string; nome: string | null }>
	) => Promise<void>
>();

const setUserSpy = vi.fn((user: UserModel | null) => {
	setMockAuthState({ user, isAuthenticated: !!user });
});

vi.mock('$lib/services/fluxograma.service', () => ({
	fluxogramaService: {
		getCourseData: (courseName: string) => getCourseDataMock(courseName),
		getCourseDataByCurriculoCompleto: (cc: string) => getCourseDataByCurriculoCompletoMock(cc),
		getMateriasByCode: (codes: string[]) => getMateriasByCodeMock(codes),
		saveOptativasManuais: (
			idUser: number,
			optativas: Array<{ codigo: string; nivel_alocado: number; status: string; nome: string | null }>
		) => saveOptativasManuaisMock(idUser, optativas)
	}
}));

vi.mock('$lib/stores/auth', () => ({
	authStore: {
		subscribe: (fn: (value: AuthState) => void) => {
			authSubscribers.add(fn);
			fn(currentAuthState);
			return () => authSubscribers.delete(fn);
		},
		getUser: () => currentAuthState.user,
		setUser: (user: UserModel | null) => setUserSpy(user)
	}
}));

const toastMock = {
	error: vi.fn(),
	success: vi.fn(),
	warning: vi.fn(),
	info: vi.fn()
};

vi.mock('svelte-sonner', () => ({ toast: toastMock }));
vi.mock('$lib/utils/screenshot', () => ({ captureScreenshot: vi.fn() }));

const { fluxogramaStore: store } = await import('./fluxograma.store.svelte');

function makeMateria(overrides: Partial<MateriaModel> & { codigoMateria: string }): MateriaModel {
	return {
		ementa: '',
		idMateria: 1,
		nomeMateria: `Disciplina ${overrides.codigoMateria}`,
		nivel: 1,
		tipoNatureza: 0,
		creditos: 4,
		...overrides
	};
}

function makeDadosMateria(
	overrides: Partial<DadosMateria> & { codigoMateria: string; status: string }
): DadosMateria {
	return {
		mencao: '-',
		professor: 'Prof. Teste',
		anoPeriodo: '2025.1',
		frequencia: '100',
		tipoDado: 'regular',
		turma: '01',
		codigoEquivalente: null,
		nomeEquivalente: null,
		...overrides
	};
}

function makeFluxograma(
	materiasPorSemestre: DadosMateria[][],
	semestreAtual = 3
): DadosFluxogramaUser {
	return {
		nomeCurso: 'Engenharia de Software',
		ira: 4.1,
		matricula: '221000001',
		horasIntegralizadas: 600,
		suspensoes: [],
		anoAtual: '2025.1',
		matrizCurricular: '8117/-2',
		semestreAtual,
		dadosFluxograma: materiasPorSemestre
	};
}

function makeUser(
	dadosFluxograma: DadosFluxogramaUser | null,
	optativasManuais: OptativaManual[] = []
): UserModel {
	return {
		idUser: 42,
		email: 'aluno@unb.br',
		nomeCompleto: 'Aluno Teste',
		dadosFluxograma,
		optativasManuais
	};
}

function makeCurso(overrides: Partial<CursoModel> = {}): CursoModel {
	return {
		nomeCurso: 'Engenharia de Software',
		matrizCurricular: '8117/-2',
		idCurso: 10,
		totalCreditos: 240,
		classificacao: 'obrigatoria',
		tipoCurso: 'graduacao',
		materias: [],
		semestres: 10,
		equivalencias: [],
		preRequisitos: [],
		coRequisitos: [],
		...overrides
	};
}

async function limparEstadoPendenteSalvar() {
	if (!store.historicoManualPendenteSalvar) return;
	// reset() não limpa historicoManualPendenteSalvar; persiste uma vez para isolar os testes.
	const fluxoMinimo = makeFluxograma([]);
	setMockAuthState({
		user: makeUser(fluxoMinimo, []),
		isAuthenticated: true,
		isAnonymous: false
	});
	saveOptativasManuaisMock.mockResolvedValueOnce(undefined);
	await store.salvarAlteracoesPerfil();
}

beforeEach(async () => {
	await limparEstadoPendenteSalvar();
	store.reset();
	setMockAuthState({
		user: null,
		isAuthenticated: false,
		isAnonymous: false,
		isLoading: false,
		error: null
	});
	vi.clearAllMocks();
	getMateriasByCodeMock.mockResolvedValue([]);
	saveOptativasManuaisMock.mockResolvedValue(undefined);
});

describe('getSubjectUserData — tabela de decisão (direta × equivalência)', () => {
	const eqFga0147: EquivalenciaModel = {
		idEquivalencia: 1,
		codigoMateriaOrigem: 'FGA0147',
		nomeMateriaOrigem: 'Estruturas de Dados 1',
		codigoMateriaEquivalente: 'FGA0146',
		nomeMateriaEquivalente: 'Estruturas de Dados 1 (Nova)',
		expressao: 'FGA0146'
	};

	const matAlvo = makeMateria({
		idMateria: 100,
		codigoMateria: 'FGA0147',
		nomeMateria: 'Estruturas de Dados 1',
		nivel: 3,
		tipoNatureza: 0
	});
	const matEquiv = makeMateria({
		idMateria: 101,
		codigoMateria: 'FGA0146',
		nomeMateria: 'Estruturas de Dados 1 (Nova)',
		nivel: 3,
		tipoNatureza: 0
	});

	async function carregarCursoComEquivalencia() {
		getCourseDataMock.mockResolvedValueOnce(
			makeCurso({
				materias: [matAlvo, matEquiv],
				equivalencias: [eqFga0147]
			})
		);
		await store.loadCourseData('Engenharia de Software');
	}

	it('(a) sem fluxograma do usuário retorna null', async () => {
		await carregarCursoComEquivalencia();
		setMockAuthState({ user: makeUser(null), isAuthenticated: true });

		expect(store.getSubjectUserData('FGA0147')).toBeNull();
	});

	it('(b) tentativa direta aprovada devolve o registro direto', async () => {
		const diretaAprovada = makeDadosMateria({
			codigoMateria: 'FGA0147',
			status: 'APR',
			mencao: 'SS',
			professor: 'Prof. Direto'
		});
		setMockAuthState({
			user: makeUser(makeFluxograma([[diretaAprovada]])),
			isAuthenticated: true
		});
		await carregarCursoComEquivalencia();

		const res = store.getSubjectUserData('FGA0147');
		expect(res).toEqual(diretaAprovada);
	});

	it('(c) direta reprovada + equivalente aprovada devolve dados da equivalente com codigoMateria do alvo e tipoDado equivalencia', async () => {
		const diretaReprovada = makeDadosMateria({
			codigoMateria: 'FGA0147',
			status: 'REP',
			mencao: 'MI',
			professor: 'Prof. Reprovacao'
		});
		const equivAprovada = makeDadosMateria({
			codigoMateria: 'FGA0146',
			status: 'APR',
			mencao: 'MS',
			professor: 'Prof. Equivalente'
		});
		setMockAuthState({
			user: makeUser(makeFluxograma([[diretaReprovada], [equivAprovada]])),
			isAuthenticated: true
		});
		await carregarCursoComEquivalencia();

		const res = store.getSubjectUserData('FGA0147');
		expect(res).not.toBeNull();
		expect(res?.codigoMateria).toBe('FGA0147');
		expect(res?.tipoDado).toBe('equivalencia');
		expect(res?.codigoEquivalente).toBe('FGA0146');
		expect(res?.mencao).toBe('MS');
		expect(res?.professor).toBe('Prof. Equivalente');
		expect(res?.nomeEquivalente).toBe('Estruturas de Dados 1 (Nova)');
	});

	it('(d) direta reprovada + equivalente em curso devolve dados da turma em curso com tipoDado equivalencia', async () => {
		const diretaReprovada = makeDadosMateria({
			codigoMateria: 'FGA0147',
			status: 'REP',
			mencao: 'II',
			professor: 'Prof. Antigo'
		});
		const equivEmCurso = makeDadosMateria({
			codigoMateria: 'FGA0146',
			status: 'MATR',
			mencao: '-',
			professor: 'Prof. Atual',
			turma: '02'
		});
		setMockAuthState({
			user: makeUser(makeFluxograma([[diretaReprovada], [equivEmCurso]])),
			isAuthenticated: true
		});
		await carregarCursoComEquivalencia();

		const res = store.getSubjectUserData('FGA0147');
		expect(res).not.toBeNull();
		expect(res?.codigoMateria).toBe('FGA0147');
		expect(res?.status).toBe('MATR');
		expect(res?.tipoDado).toBe('equivalencia');
		expect(res?.codigoEquivalente).toBe('FGA0146');
		expect(res?.turma).toBe('02');
		expect(res?.professor).toBe('Prof. Atual');
	});

	it('(e) direta reprovada sem equivalência cumprida devolve a tentativa direta', async () => {
		const diretaReprovada = makeDadosMateria({
			codigoMateria: 'FGA0147',
			status: 'REP',
			mencao: 'MI',
			professor: 'Prof. Reprovacao'
		});
		setMockAuthState({
			user: makeUser(makeFluxograma([[diretaReprovada]])),
			isAuthenticated: true
		});
		await carregarCursoComEquivalencia();

		const res = store.getSubjectUserData('FGA0147');
		expect(res).toEqual(diretaReprovada);
	});
});

describe('getSubjectStatus — particionamento de equivalência', () => {
	const materia = makeMateria({
		idMateria: 200,
		codigoMateria: 'CIC0004',
		nomeMateria: 'Algoritmos e Programação',
		nivel: 1,
		tipoNatureza: 0
	});

	it('usuário anônimo retorna NOT_STARTED mesmo havendo fluxograma', async () => {
		setMockAuthState({
			user: makeUser(
				makeFluxograma([[makeDadosMateria({ codigoMateria: 'CIC0004', status: 'APR', mencao: 'SS' })]])
			),
			isAuthenticated: false,
			isAnonymous: true
		});
		getCourseDataMock.mockResolvedValueOnce(makeCurso({ materias: [materia] }));
		await store.loadCourseData('Engenharia de Software', true);

		expect(store.getSubjectStatus(materia)).toBe(SubjectStatusEnum.NOT_STARTED);
	});

	it('usuário autenticado sem fluxograma retorna NOT_STARTED', async () => {
		setMockAuthState({
			user: makeUser(null),
			isAuthenticated: true,
			isAnonymous: false
		});
		getCourseDataMock.mockResolvedValueOnce(makeCurso({ materias: [materia] }));
		await store.loadCourseData('Engenharia de Software', false);

		expect(store.getSubjectStatus(materia)).toBe(SubjectStatusEnum.NOT_STARTED);
	});

	it('usuário autenticado com fluxograma retorna o status calculado (COMPLETED)', async () => {
		setMockAuthState({
			user: makeUser(
				makeFluxograma([[makeDadosMateria({ codigoMateria: 'CIC0004', status: 'APR', mencao: 'MS' })]])
			),
			isAuthenticated: true,
			isAnonymous: false
		});
		getCourseDataMock.mockResolvedValueOnce(makeCurso({ materias: [materia] }));
		await store.loadCourseData('Engenharia de Software', false);

		expect(store.getSubjectStatus(materia)).toBe(SubjectStatusEnum.COMPLETED);
	});
});

describe('addOptativa — error guessing', () => {
	const obrigatoria = makeMateria({
		idMateria: 301,
		codigoMateria: 'FGA0158',
		nomeMateria: 'Orientação a Objetos',
		nivel: 3,
		tipoNatureza: 0
	});
	const optativa = makeMateria({
		idMateria: 302,
		codigoMateria: 'FGA0221',
		nomeMateria: 'Inteligência Artificial',
		nivel: 0,
		tipoNatureza: 1
	});

	it('rejeita matéria obrigatória com toast.error e não altera o estado', async () => {
		setMockAuthState({
			user: makeUser(makeFluxograma([])),
			isAuthenticated: true
		});

		await store.addOptativa(obrigatoria, 4);

		expect(toastMock.error).toHaveBeenCalledTimes(1);
		expect(store.optativasAdicionadas).toHaveLength(0);
		expect(store.historicoManualPendenteSalvar).toBe(false);
		expect(setUserSpy).not.toHaveBeenCalled();
	});

	it('não duplica optativa já adicionada mesmo com caixa e espaços diferentes', async () => {
		setMockAuthState({
			user: makeUser(makeFluxograma([])),
			isAuthenticated: true
		});

		await store.addOptativa(optativa, 5);
		vi.clearAllMocks();

		const optativaVariacao = makeMateria({
			...optativa,
			codigoMateria: '  fga0221  '
		});
		await store.addOptativa(optativaVariacao, 6);

		expect(toastMock.warning).toHaveBeenCalledTimes(1);
		expect(store.optativasAdicionadas).toHaveLength(1);
		expect(store.optativasAdicionadas[0].semestre).toBe(5);
	});

	it('avisa com toast.warning quando a optativa já consta no histórico oficial', async () => {
		const jaNoHistorico = makeDadosMateria({
			codigoMateria: 'FGA0221',
			status: 'APR',
			mencao: 'SS'
		});
		setMockAuthState({
			user: makeUser(makeFluxograma([[jaNoHistorico]])),
			isAuthenticated: true
		});

		await store.addOptativa(optativa, 5);

		expect(toastMock.warning).toHaveBeenCalledTimes(1);
		expect(store.optativasAdicionadas).toHaveLength(0);
		expect(store.historicoManualPendenteSalvar).toBe(false);
	});

	it('caso feliz autenticado: adiciona no semestre pedido e marca pendência de salvamento', async () => {
		setMockAuthState({
			user: makeUser(makeFluxograma([])),
			isAuthenticated: true
		});
		getMateriasByCodeMock.mockResolvedValueOnce([{ nome_materia: 'Inteligência Artificial' }]);

		await store.addOptativa(optativa, 6);

		expect(store.optativasAdicionadas).toHaveLength(1);
		expect(store.optativasAdicionadas[0]).toEqual({ materia: optativa, semestre: 6 });
		expect(store.historicoManualPendenteSalvar).toBe(true);
		expect(toastMock.success).toHaveBeenCalledTimes(1);
		expect(toastMock.info).toHaveBeenCalledTimes(1);
		expect(setUserSpy).toHaveBeenCalledTimes(1);
		expect(currentAuthState.user?.optativasManuais).toEqual([
			{
				codigo: 'FGA0221',
				nivelAlocado: 6,
				status: 'PLANEJADO',
				nome: 'Inteligência Artificial'
			}
		]);
	});

	it('usuário anônimo: adiciona localmente sem marcar historicoManualPendenteSalvar nem persistir no perfil', async () => {
		getCourseDataMock.mockResolvedValueOnce(makeCurso({ materias: [optativa] }));
		await store.loadCourseData('Engenharia de Software', true);
		setMockAuthState({ user: null, isAuthenticated: false, isAnonymous: true });
		vi.clearAllMocks();

		await store.addOptativa(optativa, 4);

		expect(store.optativasAdicionadas).toHaveLength(1);
		expect(store.optativasAdicionadas[0]).toEqual({ materia: optativa, semestre: 4 });
		expect(store.historicoManualPendenteSalvar).toBe(false);
		expect(setUserSpy).not.toHaveBeenCalled();
		expect(toastMock.success).toHaveBeenCalledTimes(1);
		expect(toastMock.info).not.toHaveBeenCalled();
	});
});

describe('registrarOptativaConcluida — tabela de decisão', () => {
	const prereq = makeMateria({
		idMateria: 401,
		codigoMateria: 'FGA0158',
		nomeMateria: 'Orientação a Objetos',
		nivel: 3,
		tipoNatureza: 0
	});
	const optativaComPrereq = makeMateria({
		idMateria: 402,
		codigoMateria: 'FGA0240',
		nomeMateria: 'Tópicos em Engenharia de Software',
		nivel: 0,
		tipoNatureza: 1,
		preRequisitos: [prereq]
	});

	async function carregarCurso() {
		getCourseDataMock.mockResolvedValueOnce(
			makeCurso({
				materias: [prereq, optativaComPrereq],
				preRequisitos: [
					{
						idPreRequisito: 1,
						idMateria: optativaComPrereq.idMateria,
						idMateriaRequisito: prereq.idMateria,
						codigoMateriaRequisito: prereq.codigoMateria,
						nomeMateriaRequisito: prereq.nomeMateria
					}
				]
			})
		);
		await store.loadCourseData('Engenharia de Software', false);
	}

	it('usuário anônimo chama toast.error e não altera o estado', async () => {
		getCourseDataMock.mockResolvedValueOnce(makeCurso({ materias: [optativaComPrereq] }));
		await store.loadCourseData('Engenharia de Software', true);
		setMockAuthState({ user: null, isAuthenticated: false, isAnonymous: true });
		vi.clearAllMocks();

		await store.registrarOptativaConcluida(optativaComPrereq, 4);

		expect(toastMock.error).toHaveBeenCalledTimes(1);
		expect(store.optativasAdicionadas).toHaveLength(0);
		expect(store.historicoManualPendenteSalvar).toBe(false);
	});

	it('disciplina LOCKED (pré-requisito pendente) chama toast.error e não altera nada', async () => {
		setMockAuthState({
			user: makeUser(makeFluxograma([])),
			isAuthenticated: true
		});
		await carregarCurso();
		vi.clearAllMocks();

		await store.registrarOptativaConcluida(optativaComPrereq, 4);

		expect(toastMock.error).toHaveBeenCalledTimes(1);
		expect(store.optativasAdicionadas).toHaveLength(0);
		expect(store.historicoManualPendenteSalvar).toBe(false);
		expect(setUserSpy).not.toHaveBeenCalled();
	});

	it('disciplina já COMPLETED chama toast.warning e não altera nada', async () => {
		setMockAuthState({
			user: makeUser(
				makeFluxograma([
					[
						makeDadosMateria({ codigoMateria: 'FGA0158', status: 'APR', mencao: 'SS' }),
						makeDadosMateria({ codigoMateria: 'FGA0240', status: 'APR', mencao: 'MS' })
					]
				])
			),
			isAuthenticated: true
		});
		await carregarCurso();
		vi.clearAllMocks();

		await store.registrarOptativaConcluida(optativaComPrereq, 4);

		expect(toastMock.warning).toHaveBeenCalledTimes(1);
		expect(store.optativasAdicionadas).toHaveLength(0);
		expect(store.historicoManualPendenteSalvar).toBe(false);
		expect(setUserSpy).not.toHaveBeenCalled();
	});

	it('caso válido: marca historicoManualPendenteSalvar e mantém a matéria uma única vez em optativasAdicionadas', async () => {
		setMockAuthState({
			user: makeUser(
				makeFluxograma([[makeDadosMateria({ codigoMateria: 'FGA0158', status: 'APR', mencao: 'SS' })]])
			),
			isAuthenticated: true
		});
		await carregarCurso();

		// Planeja antes para garantir que registrarOptativaConcluida substitui sem duplicar
		await store.addOptativa(optativaComPrereq, 5);
		vi.clearAllMocks();

		await store.registrarOptativaConcluida(optativaComPrereq, 4);

		expect(store.historicoManualPendenteSalvar).toBe(true);
		expect(store.optativasAdicionadas).toHaveLength(1);
		expect(store.optativasAdicionadas[0]).toEqual({
			materia: optativaComPrereq,
			semestre: 4
		});
		expect(currentAuthState.user?.optativasManuais).toEqual([
			{
				codigo: 'FGA0240',
				nivelAlocado: 4,
				status: 'CUMP',
				nome: optativaComPrereq.nomeMateria
			}
		]);
		expect(toastMock.success).toHaveBeenCalledTimes(1);
		expect(toastMock.info).toHaveBeenCalledTimes(1);
	});
});

describe('removerDisciplinaManual — particionamento de equivalência (normalização de código)', () => {
	const opt1 = makeMateria({
		idMateria: 501,
		codigoMateria: 'FGA0221',
		nomeMateria: 'Inteligência Artificial',
		nivel: 0,
		tipoNatureza: 1
	});
	const opt2 = makeMateria({
		idMateria: 502,
		codigoMateria: 'FGA0222',
		nomeMateria: 'Aprendizado de Máquina',
		nivel: 0,
		tipoNatureza: 1
	});

	it('remove das optativasManuais e de optativasAdicionadas ignorando caixa e espaços', async () => {
		setMockAuthState({
			user: makeUser(makeFluxograma([]), []),
			isAuthenticated: true
		});

		await store.addOptativa(opt1, 5);
		await store.addOptativa(opt2, 6);
		expect(store.optativasAdicionadas).toHaveLength(2);
		vi.clearAllMocks();

		await store.removerDisciplinaManual('  fga0221  ');

		expect(store.optativasAdicionadas).toHaveLength(1);
		expect(store.optativasAdicionadas[0].materia.codigoMateria).toBe('FGA0222');
		expect(currentAuthState.user?.optativasManuais).toHaveLength(1);
		expect(currentAuthState.user?.optativasManuais?.[0].codigo).toBe('FGA0222');
		expect(store.historicoManualPendenteSalvar).toBe(true);
		expect(toastMock.success).toHaveBeenCalledTimes(1);
	});
});

describe('registrarDisciplinaManual — status à mão sobre disciplina do histórico', () => {
	const calc1 = makeMateria({ idMateria: 1, codigoMateria: 'MAT0025', nomeMateria: 'Cálculo 1' });
	const fis1 = makeMateria({ idMateria: 2, codigoMateria: 'IFD0171', nomeMateria: 'Física 1' });

	function logar(historico: DadosMateria[][], manuais: OptativaManual[] = []) {
		setMockAuthState({
			user: makeUser(makeFluxograma(historico), manuais),
			isAuthenticated: true
		});
	}
	const linhas = (codigo: string) =>
		(store.userFluxograma?.dadosFluxograma ?? []).flat().filter((m) => m.codigoMateria === codigo);

	it('aprovada no histórico → REP: o fluxograma passa a mostrar reprovada', async () => {
		logar([[makeDadosMateria({ codigoMateria: 'MAT0025', status: 'APR', mencao: 'MS' })]]);
		expect(store.completedCodes.has('MAT0025')).toBe(true);

		await store.registrarDisciplinaManual(calc1, 'REP', 1);

		expect(store.completedCodes.has('MAT0025')).toBe(false);
		expect(store.failedCodes.has('MAT0025')).toBe(true);
		expect(linhas('MAT0025')).toEqual([
			expect.objectContaining({ status: 'REP', isManual: true, statusOriginal: 'APR', mencao: '-' })
		]);
		expect(store.historicoManualPendenteSalvar).toBe(true);
		expect(toastMock.success).toHaveBeenCalledWith(expect.stringContaining('histórico'));
	});

	it('cada opção do editor muda o que o fluxograma calcula', async () => {
		logar([[makeDadosMateria({ codigoMateria: 'MAT0025', status: 'REP', mencao: 'MI' })]]);

		await store.registrarDisciplinaManual(calc1, 'APR', 1);
		expect(store.completedCodes.has('MAT0025')).toBe(true);
		expect(store.failedCodes.has('MAT0025')).toBe(false);

		await store.registrarDisciplinaManual(calc1, 'MATR', 1);
		expect(store.currentCodes.has('MAT0025')).toBe(true);
		expect(store.completedCodes.has('MAT0025')).toBe(false);

		await store.registrarDisciplinaManual(calc1, 'TRC', 1);
		expect(store.currentCodes.has('MAT0025')).toBe(false);
		expect(store.completedCodes.has('MAT0025')).toBe(false);
		expect(store.failedCodes.has('MAT0025')).toBe(false);
		// Sempre comparado com o histórico importado, não com o clique anterior.
		expect(linhas('MAT0025')[0].statusOriginal).toBe('REP');
	});

	it('várias tentativas no histórico dão lugar a um registro só, no lugar da última', async () => {
		logar([
			[makeDadosMateria({ codigoMateria: 'MAT0025', status: 'REP', anoPeriodo: '2024.1' })],
			[
				makeDadosMateria({ codigoMateria: 'IFD0171', status: 'APR' }),
				makeDadosMateria({ codigoMateria: 'MAT0025', status: 'APR', anoPeriodo: '2024.2' })
			]
		]);

		await store.registrarDisciplinaManual(calc1, 'MATR', 1);

		const grade = store.userFluxograma!.dadosFluxograma;
		expect(grade[0]).toHaveLength(0);
		expect(grade[1].map((m) => m.codigoMateria)).toEqual(['IFD0171', 'MAT0025']);
		expect(linhas('MAT0025')).toHaveLength(1);
		expect(store.failedCodes.has('MAT0025')).toBe(false);
		// Outra disciplina não é tocada.
		expect(linhas('IFD0171')[0].isManual).toBeUndefined();
	});

	it('reverter devolve exatamente o que veio do histórico, que nunca é alterado', async () => {
		const original = makeDadosMateria({ codigoMateria: 'MAT0025', status: 'APR', mencao: 'SS' });
		logar([[original]]);

		await store.registrarDisciplinaManual(calc1, 'REP', 1);
		expect(currentAuthState.user?.dadosFluxograma?.dadosFluxograma[0][0]).toEqual(original);
		expect(store.statusAlteradosManualmente).toEqual([
			{ codigoMateria: 'MAT0025', nomeMateria: 'MAT0025', statusOriginal: 'APR', statusAtual: 'REP' }
		]);
		toastMock.success.mockClear();

		await store.removerDisciplinaManual('MAT0025');

		expect(linhas('MAT0025')).toEqual([original]);
		expect(store.completedCodes.has('MAT0025')).toBe(true);
		expect(store.statusAlteradosManualmente).toEqual([]);
		expect(toastMock.success).toHaveBeenCalledWith(expect.stringContaining('voltou ao status'));
	});

	it('"planejar/adiar" continua sem mexer em disciplina do histórico', () => {
		logar(
			[[makeDadosMateria({ codigoMateria: 'IFD0171', status: 'APR', mencao: 'MM' })]],
			[{ codigo: 'IFD0171', nivelAlocado: 4, status: 'PLANEJADO' }]
		);
		expect(linhas('IFD0171')).toEqual([expect.objectContaining({ status: 'APR', mencao: 'MM' })]);
		expect(linhas('IFD0171')[0].statusOriginal).toBeUndefined();
		expect(store.statusAlteradosManualmente).toEqual([]);
		void fis1;
	});

	it('disciplina fora do histórico: entra como inclusão manual, sem aviso de histórico', async () => {
		logar([[makeDadosMateria({ codigoMateria: 'MAT0025', status: 'APR' })]]);

		await store.registrarDisciplinaManual(fis1, 'MATR', 2);

		expect(store.currentCodes.has('IFD0171')).toBe(true);
		expect(linhas('IFD0171')[0].statusOriginal).toBeUndefined();
		expect(store.statusAlteradosManualmente).toEqual([]);
		expect(toastMock.success).toHaveBeenCalledWith('Status de IFD0171 atualizado.');
	});
});
