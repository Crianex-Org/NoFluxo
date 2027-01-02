import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
	LIMITE_CREDITOS_MAX,
	LIMITE_CREDITOS_MIN,
	type PlanoFormaturav2,
	type PreferenciasPlano
} from '$lib/types/plano-formatura';

const salvos: Array<{ idUser: number; limiteCreditos: number }> = [];
const gerarPlanoMock = vi.fn<
	(params: {
		curriculoCompleto: string;
		codigosConcluidos: string[];
		semestreAtual: number;
		limiteCreditos: number;
	}) => Promise<PlanoFormaturav2>
>();
const savePreferenciasMock = vi.fn<(idUser: number, prefs: PreferenciasPlano) => Promise<void>>();
const loadPreferenciasMock = vi.fn<(idUser: number) => Promise<PreferenciasPlano>>();

let mockCurriculoCompleto: string | null = '8117/-2 - 2018.2';
let mockCompletedCodes = new Set<string>(['CIC0004']);

vi.mock('$lib/services/plano-formatura.service', () => ({
	planoFormaturaService: {
		loadPreferencias: (idUser: number) => loadPreferenciasMock(idUser),
		savePreferencias: (idUser: number, prefs: PreferenciasPlano) =>
			savePreferenciasMock(idUser, prefs),
		gerarPlano: (params: {
			curriculoCompleto: string;
			codigosConcluidos: string[];
			semestreAtual: number;
			limiteCreditos: number;
		}) => gerarPlanoMock(params)
	}
}));

vi.mock('$lib/stores/auth', () => ({
	authStore: {
		subscribe: (fn: (v: unknown) => void) => {
			fn({
				user: {
					idUser: 7,
					dadosFluxograma: { semestreAtual: 4 }
				},
				isAuthenticated: true,
				isAnonymous: false,
				isLoading: false,
				error: null
			});
			return () => {};
		},
		getUser: () => ({
			idUser: 7,
			dadosFluxograma: { semestreAtual: 4 }
		})
	}
}));

vi.mock('$lib/stores/fluxograma.store.svelte', () => ({
	fluxogramaStore: {
		get state() {
			return {
				courseData: mockCurriculoCompleto ? { curriculoCompleto: mockCurriculoCompleto } : null
			};
		},
		get completedCodes() {
			return mockCompletedCodes;
		}
	}
}));

const { planoFormaturaStore } = await import('./plano-formatura.store.svelte');

function makePlano(semestresRestantes: number, formaturaEstimada: string): PlanoFormaturav2 {
	return {
		semestresRestantes,
		formaturaEstimada,
		plano: [],
		materiasNaoAlocadas: [],
		chObrigatoriaFaltante: 300,
		chOptativaFaltante: 60,
		chComplementarFaltante: 0
	};
}

function criarDeferred<T>() {
	let resolve!: (value: T) => void;
	let reject!: (reason?: unknown) => void;
	const promise = new Promise<T>((res, rej) => {
		resolve = res;
		reject = rej;
	});
	return { promise, resolve, reject };
}

beforeEach(async () => {
	mockCurriculoCompleto = '8117/-2 - 2018.2';
	mockCompletedCodes = new Set(['CIC0004']);
	salvos.length = 0;

	savePreferenciasMock.mockImplementation(async (idUser, prefs) => {
		salvos.push({ idUser, limiteCreditos: prefs.limiteCreditos });
	});
	loadPreferenciasMock.mockResolvedValue({
		limiteCreditos: 24,
		objetivo: 'equilibrio',
		trabalha: false,
		onboardingConcluido: true
	});
	gerarPlanoMock.mockResolvedValue(makePlano(5, '2028.1'));

	planoFormaturaStore.reset();
	await planoFormaturaStore.loadPreferencias();
	salvos.length = 0;
	vi.clearAllMocks();

	savePreferenciasMock.mockImplementation(async (idUser, prefs) => {
		salvos.push({ idUser, limiteCreditos: prefs.limiteCreditos });
	});
	gerarPlanoMock.mockResolvedValue(makePlano(5, '2028.1'));
});

describe('gerar — transição de estados', () => {
	it('sem currículo carregado vai para error com mensagem de fluxograma e não chama o service', async () => {
		mockCurriculoCompleto = null;

		await planoFormaturaStore.gerar();

		expect(planoFormaturaStore.status).toBe('error');
		expect(planoFormaturaStore.error).toContain('Acesse seu fluxograma primeiro');
		expect(gerarPlanoMock).not.toHaveBeenCalled();
	});

	it('sucesso transita de idle para loading e depois para success com o plano', async () => {
		const deferred = criarDeferred<PlanoFormaturav2>();
		gerarPlanoMock.mockReturnValueOnce(deferred.promise);
		const planoEsperado = makePlano(4, '2027.2');

		expect(planoFormaturaStore.status).toBe('idle');

		const p = planoFormaturaStore.gerar();
		expect(planoFormaturaStore.status).toBe('loading');
		expect(planoFormaturaStore.error).toBeNull();

		deferred.resolve(planoEsperado);
		await p;

		expect(planoFormaturaStore.status).toBe('success');
		expect(planoFormaturaStore.error).toBeNull();
		expect(planoFormaturaStore.plano).toEqual(planoEsperado);
		expect(gerarPlanoMock).toHaveBeenCalledWith({
			curriculoCompleto: '8117/-2 - 2018.2',
			codigosConcluidos: ['CIC0004'],
			semestreAtual: 4,
			limiteCreditos: 24
		});
	});

	it('falha no service transita para error com a mensagem e limpa plano anterior para null', async () => {
		const planoAnterior = makePlano(6, '2028.2');
		gerarPlanoMock.mockResolvedValueOnce(planoAnterior);
		await planoFormaturaStore.gerar();
		expect(planoFormaturaStore.status).toBe('success');
		expect(planoFormaturaStore.plano).toEqual(planoAnterior);

		gerarPlanoMock.mockRejectedValueOnce(new Error('Motor 2 indisponível'));
		await planoFormaturaStore.gerar();

		expect(planoFormaturaStore.status).toBe('error');
		expect(planoFormaturaStore.error).toBe('Motor 2 indisponível');
		expect(planoFormaturaStore.plano).toBeNull();
	});
});

describe('gerar — error guessing (concorrência)', () => {
	// BUG: gerar() não controla sequência/geração de chamadas em voo; quando a 1ª chamada resolve depois da 2ª, sobrescreve o plano mais recente com o resultado obsoleto.
	it.fails(
		'quando a 1ª chamada resolve depois da 2ª, o estado final preserva o plano da 2ª chamada',
		async () => {
			const req1 = criarDeferred<PlanoFormaturav2>();
			const req2 = criarDeferred<PlanoFormaturav2>();
			const planoAntigo = makePlano(8, '2029.2');
			const planoRecente = makePlano(3, '2027.1');

			gerarPlanoMock.mockReturnValueOnce(req1.promise).mockReturnValueOnce(req2.promise);

			const p1 = planoFormaturaStore.gerar();
			const p2 = planoFormaturaStore.gerar();

			req2.resolve(planoRecente);
			await p2;
			expect(planoFormaturaStore.plano).toEqual(planoRecente);

			req1.resolve(planoAntigo);
			await p1;

			expect(planoFormaturaStore.plano).toEqual(planoRecente);
			expect(planoFormaturaStore.status).toBe('success');
		}
	);
});

describe('setLimiteCreditos — análise de valor limite (BVA)', () => {
	it('mesmo valor atual não salva nem regenera o plano', async () => {
		await planoFormaturaStore.setLimiteCreditos(24);

		expect(savePreferenciasMock).not.toHaveBeenCalled();
		expect(gerarPlanoMock).not.toHaveBeenCalled();
		expect(planoFormaturaStore.preferencias.limiteCreditos).toBe(24);
	});

	it('aceita exatamente o limite mínimo (LIMITE_CREDITOS_MIN)', async () => {
		await planoFormaturaStore.setLimiteCreditos(LIMITE_CREDITOS_MIN);

		expect(planoFormaturaStore.preferencias.limiteCreditos).toBe(LIMITE_CREDITOS_MIN);
		expect(salvos).toEqual([{ idUser: 7, limiteCreditos: LIMITE_CREDITOS_MIN }]);
		expect(gerarPlanoMock).toHaveBeenCalledWith(
			expect.objectContaining({ limiteCreditos: LIMITE_CREDITOS_MIN })
		);
	});

	it('aceita exatamente o limite máximo (LIMITE_CREDITOS_MAX)', async () => {
		await planoFormaturaStore.setLimiteCreditos(LIMITE_CREDITOS_MAX);

		expect(planoFormaturaStore.preferencias.limiteCreditos).toBe(LIMITE_CREDITOS_MAX);
		expect(salvos).toEqual([{ idUser: 7, limiteCreditos: LIMITE_CREDITOS_MAX }]);
		expect(gerarPlanoMock).toHaveBeenCalledWith(
			expect.objectContaining({ limiteCreditos: LIMITE_CREDITOS_MAX })
		);
	});

	// BUG: setLimiteCreditos() não aplica clamp para [LIMITE_CREDITOS_MIN, LIMITE_CREDITOS_MAX] como salvarLimiteCreditos(), gravando e gerando com min - 1.
	it.fails('valor abaixo do mínimo (LIMITE_CREDITOS_MIN - 1) deve ser limitado ao mínimo', async () => {
		await planoFormaturaStore.setLimiteCreditos(LIMITE_CREDITOS_MIN - 1);

		expect(planoFormaturaStore.preferencias.limiteCreditos).toBe(LIMITE_CREDITOS_MIN);
		expect(salvos).toEqual([{ idUser: 7, limiteCreditos: LIMITE_CREDITOS_MIN }]);
		expect(gerarPlanoMock).toHaveBeenCalledWith(
			expect.objectContaining({ limiteCreditos: LIMITE_CREDITOS_MIN })
		);
	});

	// BUG: setLimiteCreditos() não aplica clamp para [LIMITE_CREDITOS_MIN, LIMITE_CREDITOS_MAX] como salvarLimiteCreditos(), gravando e gerando com max + 1.
	it.fails('valor acima do máximo (LIMITE_CREDITOS_MAX + 1) deve ser limitado ao máximo', async () => {
		await planoFormaturaStore.setLimiteCreditos(LIMITE_CREDITOS_MAX + 1);

		expect(planoFormaturaStore.preferencias.limiteCreditos).toBe(LIMITE_CREDITOS_MAX);
		expect(salvos).toEqual([{ idUser: 7, limiteCreditos: LIMITE_CREDITOS_MAX }]);
		expect(gerarPlanoMock).toHaveBeenCalledWith(
			expect.objectContaining({ limiteCreditos: LIMITE_CREDITOS_MAX })
		);
	});

	// BUG: setLimiteCreditos() não aplica clamp para 0, persistindo limiteCreditos=0 e gerando o plano com 0 créditos.
	it.fails('valor 0 deve ser limitado ao mínimo (LIMITE_CREDITOS_MIN)', async () => {
		await planoFormaturaStore.setLimiteCreditos(0);

		expect(planoFormaturaStore.preferencias.limiteCreditos).toBe(LIMITE_CREDITOS_MIN);
		expect(salvos).toEqual([{ idUser: 7, limiteCreditos: LIMITE_CREDITOS_MIN }]);
		expect(gerarPlanoMock).toHaveBeenCalledWith(
			expect.objectContaining({ limiteCreditos: LIMITE_CREDITOS_MIN })
		);
	});
});

describe('periodoLetivo (getter derivado do plano)', () => {
	it('sem plano gerado é null', () => {
		expect(planoFormaturaStore.periodoLetivo).toBeNull();
	});

	it('plano sem periodoLetivo na resposta continua null', async () => {
		await planoFormaturaStore.gerar();

		expect(planoFormaturaStore.status).toBe('success');
		expect(planoFormaturaStore.periodoLetivo).toBeNull();
	});

	it('plano com periodoLetivo expõe o período devolvido pelo backend', async () => {
		const periodoLetivo = {
			periodo: '2027.1',
			proximo: '2027.2',
			emAulas: false,
			periodoOferta: '2026.2',
			ofertaEstimada: true,
			fase: 'ferias',
			janelas: { matricula: null, rematricula: null, matriculaExtraordinaria: null }
		};
		gerarPlanoMock.mockResolvedValueOnce({
			...makePlano(5, '2028.1'),
			periodoLetivo
		} as PlanoFormaturav2);

		await planoFormaturaStore.gerar();

		expect(planoFormaturaStore.periodoLetivo).toEqual(periodoLetivo);
	});
});
