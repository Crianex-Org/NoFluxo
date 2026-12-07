import { describe, it, expect, beforeEach, vi } from 'vitest';
import type { Writable } from 'svelte/store';

/**
 * Store do Simulador de IRA (#315): escolhas/cenário por usuário no localStorage.
 * É um singleton que assina o authStore na criação, então cada teste reimporta
 * o módulo com `vi.resetModules()`.
 */

const memoria = new Map<string, string>();
const localStorageFake = {
	getItem: (k: string) => (memoria.has(k) ? memoria.get(k)! : null),
	setItem: (k: string, v: string) => void memoria.set(k, String(v)),
	removeItem: (k: string) => void memoria.delete(k),
	clear: () => memoria.clear()
};

let auth: Writable<unknown>;

vi.mock('$lib/stores/auth', async () => {
	const { writable } = await import('svelte/store');
	auth = writable({
		user: null,
		isAuthenticated: false,
		isAnonymous: false,
		isLoading: false,
		error: null
	});
	return { authStore: { subscribe: auth.subscribe, getUser: () => null } };
});

vi.mock('$lib/stores/fluxograma.store.svelte', () => ({
	fluxogramaStore: {
		get state() {
			return { courseData: null };
		}
	}
}));

vi.mock('$lib/stores/plano-formatura.store.svelte', () => ({
	planoFormaturaStore: { plano: null, status: 'idle', needsOnboarding: false, limparMemoria: vi.fn() }
}));

const CHAVE = (id: number) => `nofluxo:ira-simulacao:${id}`;
const LOGOUT = { user: null, isAuthenticated: false, isAnonymous: false, isLoading: false, error: null };

function usuario(idUser: number, comHistorico = false) {
	return {
		user: {
			idUser,
			email: 'a@a.com',
			nomeCompleto: 'A',
			dadosFluxograma: comHistorico
				? {
						historicoIra: {
							primeiroPeriodo: '2023.1',
							registros: [
								{ codigo: 'MAT0001', nome: 'Calculo', mencao: 'MM', creditos: 6, anoPeriodo: '2023.1' },
								{ codigo: 'MAT0002', nome: 'Algebra', mencao: 'MS', creditos: 4, anoPeriodo: '2023.1' }
							]
						}
					}
				: undefined
		},
		isAuthenticated: true,
		isAnonymous: false,
		isLoading: false,
		error: null
	};
}

async function carregarStore() {
	vi.resetModules();
	// o mock de auth pode ser reaproveitado entre imports: nunca herdar o usuario do teste anterior
	auth?.set(LOGOUT);
	const { iraSimuladorStore } = await import('./ira-simulador.store.svelte');
	return iraSimuladorStore;
}

beforeEach(() => {
	memoria.clear();
	vi.stubGlobal('localStorage', localStorageFake);
});

describe('iraSimuladorStore - persistencia por usuario', () => {
	it('carrega escolhas e cenario salvos ao logar', async () => {
		memoria.set(CHAVE(7), JSON.stringify({ 'h:2023.1:MAT0001:0': 'SS' }));
		memoria.set(`${CHAVE(7)}:cenario`, 'otimista');
		const store = await carregarStore();
		auth.set(usuario(7));
		expect(store.escolhas).toEqual({ 'h:2023.1:MAT0001:0': 'SS' });
		expect(store.cenario).toBe('otimista');
	});

	it('nao herda as escolhas do usuario anterior ao trocar de conta', async () => {
		memoria.set(CHAVE(1), JSON.stringify({ a: 'SS' }));
		memoria.set(`${CHAVE(1)}:cenario`, 'pessimista');
		const store = await carregarStore();
		auth.set(usuario(1));
		expect(store.escolhas).toEqual({ a: 'SS' });
		auth.set(usuario(2));
		expect(store.escolhas).toEqual({});
		expect(store.cenario).toBe('realista');
		auth.set(usuario(1));
		expect(store.escolhas).toEqual({ a: 'SS' });
		expect(store.cenario).toBe('pessimista');
	});

	it('troca de conta esquece o plano do usuario anterior sem gravar nada', async () => {
		const store = await carregarStore();
		const { planoFormaturaStore } = await import('$lib/stores/plano-formatura.store.svelte');
		const limpar = vi.mocked(planoFormaturaStore.limparMemoria);
		limpar.mockClear();
		auth.set(usuario(1));
		expect(limpar).not.toHaveBeenCalled(); // primeiro login: nada a esquecer
		auth.set(usuario(1)); // mesmo usuario (refresh de token)
		expect(limpar).not.toHaveBeenCalled();
		// Stores de testes anteriores seguem inscritos no mesmo authStore mockado,
		// então conta-se só se houve chamada em cada transição.
		let antes = limpar.mock.calls.length;
		auth.set(usuario(2));
		expect(limpar.mock.calls.length).toBeGreaterThan(antes);
		antes = limpar.mock.calls.length;
		auth.set(LOGOUT);
		expect(limpar.mock.calls.length).toBeGreaterThan(antes);
		expect(store.escolhas).toEqual({});
	});

	it('logout zera a memoria sem apagar o que foi salvo', async () => {
		memoria.set(CHAVE(1), JSON.stringify({ a: 'SS' }));
		const store = await carregarStore();
		auth.set(usuario(1));
		auth.set(LOGOUT);
		expect(store.escolhas).toEqual({});
		expect(memoria.get(CHAVE(1))).toBe(JSON.stringify({ a: 'SS' }));
	});

	it("cenario invalido no storage cai em 'realista'", async () => {
		memoria.set(`${CHAVE(3)}:cenario`, 'catastrofico');
		const store = await carregarStore();
		auth.set(usuario(3));
		expect(store.cenario).toBe('realista');
	});

	it('JSON corrompido nao quebra e comeca do zero', async () => {
		memoria.set(CHAVE(4), '{nao e json');
		const store = await carregarStore();
		expect(() => auth.set(usuario(4))).not.toThrow();
		expect(store.escolhas).toEqual({});
		expect(store.cenario).toBe('realista');
	});

	it('valor salvo que nao e objeto (array) e ignorado', async () => {
		memoria.set(CHAVE(5), '[1,2]');
		const store = await carregarStore();
		auth.set(usuario(5));
		expect(store.escolhas).toEqual({});
	});

	it('setters gravam nas chaves certas no formato antigo', async () => {
		const store = await carregarStore();
		auth.set(usuario(9));
		store.escolhas = { 'h:2023.1:MAT0001:0': 'SS' };
		expect(memoria.get(CHAVE(9))).toBe(JSON.stringify({ 'h:2023.1:MAT0001:0': 'SS' }));
		expect(memoria.get(`${CHAVE(9)}:cenario`)).toBe('realista');
		store.cenario = 'pessimista';
		expect(memoria.get(`${CHAVE(9)}:cenario`)).toBe('pessimista');
		expect(memoria.get(CHAVE(9))).toBe(JSON.stringify({ 'h:2023.1:MAT0001:0': 'SS' }));
	});

	it('sem usuario logado os setters nao gravam nada', async () => {
		const store = await carregarStore();
		store.cenario = 'otimista';
		store.escolhas = { x: 'SS' };
		expect(memoria.size).toBe(0);
	});

	it('storage que lanca erro nao quebra o setter', async () => {
		const store = await carregarStore();
		auth.set(usuario(6));
		vi.stubGlobal('localStorage', {
			...localStorageFake,
			setItem: () => {
				throw new Error('quota');
			}
		});
		expect(() => (store.cenario = 'otimista')).not.toThrow();
		expect(store.cenario).toBe('otimista');
	});
});

describe('iraSimuladoFinal', () => {
	it('e null sem escolhas aplicaveis', async () => {
		const store = await carregarStore();
		auth.set(usuario(1, true));
		expect(store.iraSimuladoFinal).toBeNull();
	});

	it('e null sem historico algum', async () => {
		const store = await carregarStore();
		auth.set(usuario(1));
		expect(store.temHistorico).toBe(false);
		expect(store.iraSimuladoFinal).toBeNull();
	});

	it('e numerico com escolha aplicada e muda quando a escolha muda', async () => {
		const store = await carregarStore();
		auth.set(usuario(1, true));
		store.cenario = 'otimista';
		store.escolhas = { 'h:2023.1:MAT0001:0': 'SS' };
		// iraSimuladoFinal e um ResultadoIra ({ ira, ... }), nao um numero puro
		const ira = store.iraSimuladoFinal?.ira;
		expect(typeof ira).toBe('number');
		expect(Number.isFinite(ira as number)).toBe(true);
		store.escolhas = { 'h:2023.1:MAT0001:0': 'II' };
		expect(store.iraSimuladoFinal!.ira).toBeLessThan(ira as number);
	});
});

describe('iraColunas: IRA com 4 casas, sem arredondar', () => {
	it('sem simulação, o semestre em curso mostra o IRA atual cortado na 4ª casa', async () => {
		const store = await carregarStore();
		const u = usuario(1, true);
		(u.user.dadosFluxograma as Record<string, unknown>).ira = 3.45678;
		auth.set(u);
		expect(store.iraColunas.emCurso).toBe('IRA atual 3,4567');
	});
});
