import { describe, it, expect, vi } from 'vitest';
import {
	solicitarExclusao,
	consultarStatus,
	acompanharStatus,
	obterResumo,
	proximoAtrasoMs,
	criarReenvioStore,
	confirmacaoValida,
	gerarPedidoId,
	type ContaExclusaoDeps,
	type ReenvioStore
} from './conta-exclusao.service';

const PEDIDO = '3f9c2a64-1b7e-4c1a-9d3e-2f6a8b0c1d4e';
const USUARIO = '11111111-2222-4333-8444-555555555555';
const PARAMS = { pedidoId: PEDIDO, confirmacao: 'EXCLUIR', userIdEsperado: USUARIO };

type Resp = { status: number; body?: unknown } | Error;

function resposta(r: Resp): Response {
	if (r instanceof Error) throw r;
	return {
		status: r.status,
		ok: r.status >= 200 && r.status < 300,
		json: async () => {
			if (r.body === undefined) throw new Error('sem corpo');
			return r.body;
		}
	} as unknown as Response;
}

function montar(respostas: Resp[]) {
	const chamadas: { url: string; init: RequestInit }[] = [];
	const fila = [...respostas];
	const fetchFalso = vi.fn(async (url: string, init: RequestInit) => {
		chamadas.push({ url, init });
		const proxima = fila.shift();
		if (!proxima) throw new Error('fetch inesperado: fila vazia');
		return resposta(proxima);
	});
	const marcados = new Set<string>();
	const reenvio: ReenvioStore = {
		foiReenviado: (id) => marcados.has(id),
		marcarReenviado: (id) => void marcados.add(id)
	};
	const deps: ContaExclusaoDeps = {
		fetch: fetchFalso as unknown as typeof fetch,
		baseUrl: 'https://api.test',
		getAccessToken: async () => 'tok-abc',
		reenvio
	};
	return { deps, chamadas, fetchFalso, marcados };
}

const urlsPost = (c: { url: string }[]) => c.filter((x) => x.url.endsWith('/conta/excluir')).length;

describe('solicitarExclusao — mapa de respostas (§3.3)', () => {
	it('o body leva pedido_id, confirmacao e user_id_esperado; o token vai no Authorization', async () => {
		const { deps, chamadas } = montar([{ status: 200, body: { status: 'concluida', protocolo: PEDIDO } }]);
		const r = await solicitarExclusao(PARAMS, deps);
		expect(r).toEqual({ tipo: 'concluida', protocolo: PEDIDO });
		expect(chamadas[0].url).toBe('https://api.test/conta/excluir');
		expect(JSON.parse(String(chamadas[0].init.body))).toEqual({
			pedido_id: PEDIDO,
			confirmacao: 'EXCLUIR',
			user_id_esperado: USUARIO
		});
		expect((chamadas[0].init.headers as Record<string, string>).Authorization).toBe('Bearer tok-abc');
	});

	it('202 vira em_andamento (polling)', async () => {
		const { deps } = montar([{ status: 202, body: { status: 'em_andamento', protocolo: PEDIDO } }]);
		expect(await solicitarExclusao(PARAMS, deps)).toEqual({ tipo: 'em_andamento', pedidoId: PEDIDO });
	});

	it('401 REAUTENTICACAO_NECESSARIA volta ao passo 1', async () => {
		const { deps } = montar([{ status: 401, body: { codigo: 'REAUTENTICACAO_NECESSARIA' } }]);
		expect(await solicitarExclusao(PARAMS, deps)).toEqual({ tipo: 'reautenticar' });
	});

	it('CONTA_DIFERENTE e CONTA_BLOQUEADA têm resultados próprios, sem consultar o status', async () => {
		const a = montar([{ status: 409, body: { codigo: 'CONTA_DIFERENTE' } }]);
		expect(await solicitarExclusao(PARAMS, a.deps)).toEqual({ tipo: 'conta_diferente' });
		expect(a.fetchFalso).toHaveBeenCalledTimes(1);
		const b = montar([{ status: 409, body: { codigo: 'CONTA_BLOQUEADA' } }]);
		expect(await solicitarExclusao(PARAMS, b.deps)).toEqual({ tipo: 'conta_bloqueada' });
		expect(b.fetchFalso).toHaveBeenCalledTimes(1);
	});

	it('PEDIDO_ATIVO passa a acompanhar o pedido ativo, sem novo POST', async () => {
		const ativo = '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d';
		const { deps, chamadas } = montar([
			{ status: 409, body: { codigo: 'PEDIDO_ATIVO', pedido_id: ativo, status: 'apagando' } }
		]);
		const r = await solicitarExclusao(PARAMS, deps);
		expect(r).toEqual({ tipo: 'pedido_ativo', pedidoId: ativo, status: 'apagando' });
		expect(urlsPost(chamadas)).toBe(1);
		expect(chamadas).toHaveLength(1);
	});

	it('PEDIDO_ENCERRADO pede um pedido_id novo (sem consultar o status)', async () => {
		const { deps, fetchFalso } = montar([{ status: 409, body: { codigo: 'PEDIDO_ENCERRADO' } }]);
		expect(await solicitarExclusao(PARAMS, deps)).toEqual({ tipo: 'pedido_encerrado' });
		expect(fetchFalso).toHaveBeenCalledTimes(1);
	});

	it('CONTA_ADMIN e CONTA_COM_AUTORIA_EDITORIAL viram bloqueio com email', async () => {
		for (const codigo of ['CONTA_ADMIN', 'CONTA_COM_AUTORIA_EDITORIAL'] as const) {
			const { deps } = montar([{ status: 409, body: { codigo } }]);
			expect(await solicitarExclusao(PARAMS, deps)).toEqual({ tipo: 'bloqueio', codigo });
		}
	});

	it('429, 503 EXCLUSAO_INDISPONIVEL e 5xx com NADA_APAGADO explícito', async () => {
		expect(await solicitarExclusao(PARAMS, montar([{ status: 429, body: {} }]).deps)).toEqual({
			tipo: 'rate_limit'
		});
		expect(
			await solicitarExclusao(
				PARAMS,
				montar([{ status: 503, body: { codigo: 'EXCLUSAO_INDISPONIVEL' } }]).deps
			)
		).toEqual({ tipo: 'indisponivel' });
		const nada = montar([{ status: 500, body: { codigo: 'NADA_APAGADO' } }]);
		expect(await solicitarExclusao(PARAMS, nada.deps)).toEqual({ tipo: 'nada_apagado' });
		expect(nada.fetchFalso).toHaveBeenCalledTimes(1);
	});

	it('5xx sem código consulta o status primeiro: em_andamento -> polling, sem novo POST', async () => {
		const { deps, chamadas } = montar([
			{ status: 500, body: { error: 'Internal server error' } },
			{ status: 200, body: { status: 'em_andamento' } }
		]);
		expect(await solicitarExclusao(PARAMS, deps)).toEqual({ tipo: 'em_andamento', pedidoId: PEDIDO });
		expect(chamadas.map((c) => c.url)).toEqual([
			'https://api.test/conta/excluir',
			'https://api.test/conta/exclusao-status'
		]);
		// O status não leva Authorization (o token pode já ter sido invalidado pelo ban).
		expect((chamadas[1].init.headers as Record<string, string>).Authorization).toBeUndefined();
		expect(JSON.parse(String(chamadas[1].init.body))).toEqual({ pedido_id: PEDIDO });
	});

	it('erro de rede consulta o status: concluida -> sucesso; falhou_sem_efeito -> nada apagado', async () => {
		const a = montar([new Error('Failed to fetch'), { status: 200, body: { status: 'concluida' } }]);
		expect(await solicitarExclusao(PARAMS, a.deps)).toEqual({ tipo: 'concluida', protocolo: PEDIDO });
		const b = montar([new Error('timeout'), { status: 200, body: { status: 'falhou_sem_efeito' } }]);
		expect(await solicitarExclusao(PARAMS, b.deps)).toEqual({ tipo: 'nada_apagado' });
	});

	it('401 depois do POST (sem o código de reautenticação) NÃO vai direto para o passo 1', async () => {
		const { deps, chamadas } = montar([
			{ status: 401, body: { error: 'Unauthorized' } },
			{ status: 200, body: { status: 'em_andamento' } }
		]);
		const r = await solicitarExclusao(PARAMS, deps);
		expect(r).toEqual({ tipo: 'em_andamento', pedidoId: PEDIDO });
		expect(chamadas[1].url).toContain('/conta/exclusao-status');
	});

	it('403 de outro tipo também consulta o status', async () => {
		const { deps } = montar([{ status: 403, body: {} }, { status: 200, body: { status: 'concluida' } }]);
		expect((await solicitarExclusao(PARAMS, deps)).tipo).toBe('concluida');
	});

	it('status 404 -> re-POST uma única vez; o 2º 404 não gera um 3º POST', async () => {
		const { deps, chamadas, marcados } = montar([
			{ status: 500, body: {} }, // POST 1
			{ status: 404, body: { codigo: 'PEDIDO_DESCONHECIDO' } }, // status
			{ status: 500, body: {} }, // POST 2 (único re-POST)
			{ status: 404, body: { codigo: 'PEDIDO_DESCONHECIDO' } } // status de novo
		]);
		expect(await solicitarExclusao(PARAMS, deps)).toEqual({ tipo: 'falha' });
		expect(urlsPost(chamadas)).toBe(2);
		expect(chamadas).toHaveLength(4);
		expect(marcados.has(PEDIDO)).toBe(true);
	});

	it('a marca de reenvio persiste: uma nova chamada com o mesmo pedido_id não re-POSTa', async () => {
		const { deps, chamadas } = montar([
			{ status: 500, body: {} },
			{ status: 404, body: {} }
		]);
		deps.reenvio.marcarReenviado(PEDIDO);
		expect(await solicitarExclusao(PARAMS, deps)).toEqual({ tipo: 'falha' });
		expect(urlsPost(chamadas)).toBe(1);
	});

	it('re-POST bem-sucedido depois do 404 devolve o resultado do 2º POST', async () => {
		const { deps } = montar([
			{ status: 500, body: {} },
			{ status: 404, body: {} },
			{ status: 200, body: { status: 'concluida', protocolo: PEDIDO } }
		]);
		expect(await solicitarExclusao(PARAMS, deps)).toEqual({ tipo: 'concluida', protocolo: PEDIDO });
	});

	it('status inalcançável não é tratado como "nada apagado": segue em_andamento', async () => {
		const { deps } = montar([{ status: 502, body: {} }, new Error('rede')]);
		expect(await solicitarExclusao(PARAMS, deps)).toEqual({ tipo: 'em_andamento', pedidoId: PEDIDO });
	});

	it('400 (corpo inválido, sem efeito) vira falha sem consultar o status', async () => {
		const { deps, fetchFalso } = montar([{ status: 400, body: { error: 'bad' } }]);
		expect(await solicitarExclusao(PARAMS, deps)).toEqual({ tipo: 'falha' });
		expect(fetchFalso).toHaveBeenCalledTimes(1);
	});
});

describe('consultarStatus', () => {
	it('mapeia os três status, 404 uniforme e erro', async () => {
		for (const s of ['em_andamento', 'concluida', 'falhou_sem_efeito'] as const) {
			const { deps } = montar([{ status: 200, body: { status: s } }]);
			expect(await consultarStatus(PEDIDO, deps)).toEqual({ tipo: 'status', status: s });
		}
		expect(
			await consultarStatus(PEDIDO, montar([{ status: 404, body: { codigo: 'PEDIDO_DESCONHECIDO' } }]).deps)
		).toEqual({ tipo: 'desconhecido' });
		expect(await consultarStatus(PEDIDO, montar([{ status: 500, body: {} }]).deps)).toEqual({ tipo: 'erro' });
		expect(await consultarStatus(PEDIDO, montar([new Error('x')]).deps)).toEqual({ tipo: 'erro' });
	});
});

describe('acompanharStatus — backoff com teto', () => {
	it('atrasos 2 s, 4 s, 8 s, 16 s e teto de 30 s', () => {
		expect([0, 1, 2, 3, 4, 5, 6, 20].map(proximoAtrasoMs)).toEqual([
			2000, 4000, 8000, 16000, 30000, 30000, 30000, 30000
		]);
	});

	it('espera com o backoff, termina em concluida e não passa do teto de 30 s', async () => {
		const respostas: Resp[] = Array.from({ length: 7 }, () => ({
			status: 200,
			body: { status: 'em_andamento' }
		}));
		respostas.push({ status: 200, body: { status: 'concluida' } });
		const { deps } = montar(respostas);
		const esperas: number[] = [];
		let t = 0;
		const r = await acompanharStatus(PEDIDO, deps, {
			sleep: async (ms) => {
				esperas.push(ms);
				t += ms;
			},
			agora: () => t
		});
		expect(r).toEqual({ tipo: 'concluida' });
		expect(esperas).toEqual([2000, 4000, 8000, 16000, 30000, 30000, 30000, 30000]);
		expect(Math.max(...esperas)).toBeLessThanOrEqual(30000);
	});

	it('desiste após 10 min sem terminar (tempo_esgotado)', async () => {
		const fila: Resp[] = Array.from({ length: 100 }, () => ({
			status: 200,
			body: { status: 'em_andamento' }
		}));
		const { deps } = montar(fila);
		let t = 0;
		const r = await acompanharStatus(PEDIDO, deps, {
			sleep: async (ms) => void (t += ms),
			agora: () => t
		});
		expect(r).toEqual({ tipo: 'tempo_esgotado' });
		expect(t).toBeGreaterThanOrEqual(10 * 60 * 1000);
		expect(t).toBeLessThan(10 * 60 * 1000 + 31_000);
	});

	it('falhou_sem_efeito, 404 e cancelamento terminam o polling', async () => {
		const sleep = async () => {};
		expect(
			await acompanharStatus(PEDIDO, montar([{ status: 200, body: { status: 'falhou_sem_efeito' } }]).deps, {
				sleep
			})
		).toEqual({ tipo: 'nada_apagado' });
		expect(await acompanharStatus(PEDIDO, montar([{ status: 404, body: {} }]).deps, { sleep })).toEqual({
			tipo: 'desconhecido'
		});
		const cancelado = montar([]);
		expect(await acompanharStatus(PEDIDO, cancelado.deps, { sleep, cancelado: () => true })).toEqual({
			tipo: 'cancelado'
		});
		expect(cancelado.fetchFalso).not.toHaveBeenCalled();
	});

	it('erros transitórios do status não encerram o polling', async () => {
		const { deps } = montar([
			new Error('rede'),
			{ status: 502, body: {} },
			{ status: 200, body: { status: 'concluida' } }
		]);
		expect(await acompanharStatus(PEDIDO, deps, { sleep: async () => {} })).toEqual({ tipo: 'concluida' });
	});
});

describe('obterResumo', () => {
	it('devolve só números e o bloqueio', async () => {
		const { deps, chamadas } = montar([
			{ status: 200, body: { bloqueio: null, contagens: { comentarios: 3, texto: 'x', tentativas: 12 } } }
		]);
		const r = await obterResumo(deps);
		expect(r).toEqual({ tipo: 'ok', resumo: { bloqueio: null, contagens: { comentarios: 3, tentativas: 12 } } });
		expect(chamadas[0].url).toBe('https://api.test/conta/exclusao-resumo');
		expect(chamadas[0].init.method).toBe('GET');
	});

	it('aceita bloqueio como string ou objeto {codigo}', async () => {
		const a = await obterResumo(montar([{ status: 200, body: { bloqueio: 'CONTA_ADMIN', contagens: {} } }]).deps);
		expect(a).toMatchObject({ tipo: 'ok', resumo: { bloqueio: 'CONTA_ADMIN' } });
		const b = await obterResumo(
			montar([{ status: 200, body: { bloqueio: { codigo: 'CONTA_COM_AUTORIA_EDITORIAL' }, contagens: {} } }]).deps
		);
		expect(b).toMatchObject({ tipo: 'ok', resumo: { bloqueio: 'CONTA_COM_AUTORIA_EDITORIAL' } });
	});

	it('503 e ESTUDOS_SEM_SUPORTE_A_EXCLUSAO viram indisponível; 401 e 429 têm resultado próprio', async () => {
		expect(await obterResumo(montar([{ status: 503, body: { codigo: 'EXCLUSAO_INDISPONIVEL' } }]).deps)).toEqual({
			tipo: 'indisponivel'
		});
		expect(
			await obterResumo(
				montar([{ status: 200, body: { bloqueio: 'ESTUDOS_SEM_SUPORTE_A_EXCLUSAO', contagens: {} } }]).deps
			)
		).toEqual({ tipo: 'indisponivel' });
		expect(await obterResumo(montar([{ status: 401, body: {} }]).deps)).toEqual({ tipo: 'sessao' });
		expect(await obterResumo(montar([{ status: 429, body: {} }]).deps)).toEqual({ tipo: 'rate_limit' });
		expect(await obterResumo(montar([new Error('x')]).deps)).toEqual({ tipo: 'erro' });
	});
});

describe('utilitários', () => {
	it('criarReenvioStore guarda a marca no storage e em memória', () => {
		const dados = new Map<string, string>();
		const storage = {
			getItem: (k: string) => dados.get(k) ?? null,
			setItem: (k: string, v: string) => void dados.set(k, v)
		};
		const s = criarReenvioStore(storage);
		expect(s.foiReenviado(PEDIDO)).toBe(false);
		s.marcarReenviado(PEDIDO);
		expect(s.foiReenviado(PEDIDO)).toBe(true);
		expect(dados.get(`excluir_conta.reenviado.${PEDIDO}`)).toBe('1');
		expect(criarReenvioStore(storage).foiReenviado(PEDIDO)).toBe(true);
		expect(criarReenvioStore(null).foiReenviado(PEDIDO)).toBe(false);
	});

	it('confirmacaoValida aceita excluir/ EXCLUIR  e recusa o resto', () => {
		expect(confirmacaoValida('excluir')).toBe(true);
		expect(confirmacaoValida(' EXCLUIR ')).toBe(true);
		expect(confirmacaoValida('Excluir')).toBe(true);
		expect(confirmacaoValida('excluir conta')).toBe(false);
		expect(confirmacaoValida('')).toBe(false);
	});

	it('gerarPedidoId produz UUID v4 aceito pela regex do servidor', () => {
		const re = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
		expect(gerarPedidoId()).toMatch(re);
	});
});
