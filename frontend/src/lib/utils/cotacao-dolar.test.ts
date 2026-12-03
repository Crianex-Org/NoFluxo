import { describe, expect, it, vi } from 'vitest';
import {
	buscarCotacaoDolar,
	COTACAO_REFERENCIA,
	emReais,
	textoCotacao,
	ultimaCotacao
} from './cotacao-dolar';

const RESPOSTA = {
	value: [
		{ cotacaoVenda: 5.5846, dataHoraCotacao: '2026-11-10 13:06:01.353' },
		{ cotacaoVenda: 5.6143, dataHoraCotacao: '2026-11-12 13:08:21.353' }
	]
};
const sp = (s: string | null) => s?.replace(/\s/g, ' ');

describe('ultimaCotacao', () => {
	it('pega a cotação mais recente da resposta do Banco Central', () => {
		expect(ultimaCotacao(RESPOSTA)).toEqual({ valor: 5.6143, data: '2026-11-12', fonte: 'ptax' });
	});

	it('ignora linhas inválidas e devolve null sem nenhuma válida', () => {
		expect(ultimaCotacao({ value: [RESPOSTA.value[0], { cotacaoVenda: 0, dataHoraCotacao: 'x' }] })?.valor).toBe(5.5846);
		expect(ultimaCotacao({ value: [] })).toBeNull();
		expect(ultimaCotacao('erro')).toBeNull();
	});
});

describe('buscarCotacaoDolar', () => {
	const agora = new Date(2026, 10, 13, 9, 0);

	it('consulta a janela dos últimos 10 dias no formato de data da API', async () => {
		const buscar = vi.fn(async (_url: string) => new Response(JSON.stringify(RESPOSTA)));
		const c = await buscarCotacaoDolar(agora, buscar as unknown as typeof fetch);
		expect(c).toEqual({ valor: 5.6143, data: '2026-11-12', fonte: 'ptax' });
		const url = String(buscar.mock.calls[0][0]);
		expect(url).toContain("@i='11-03-2026'");
		expect(url).toContain("@f='11-13-2026'");
	});

	it.each([
		['erro HTTP', async () => new Response('fora', { status: 503 })],
		['rede', async () => Promise.reject(new Error('offline'))],
		['sem cotação', async () => new Response(JSON.stringify({ value: [] }))]
	])('cai na cotação de referência: %s', async (_n, buscar) => {
		expect(await buscarCotacaoDolar(agora, buscar as unknown as typeof fetch)).toEqual(COTACAO_REFERENCIA);
	});
});

describe('emReais', () => {
	const c = { valor: 5.6143, data: '2026-11-12', fonte: 'ptax' as const };

	it('converte só valores em dólar', () => {
		expect(sp(emReais(100, 'USD', c))).toBe('≈ R$ 561,43');
		expect(sp(emReais(0.0054, 'USD', c))).toBe('≈ R$ 0,03');
		expect(emReais(100, 'BRL', c)).toBeNull();
		expect(emReais(100, 'USD', null)).toBeNull();
		expect(emReais(null, 'USD', c)).toBeNull();
	});

	it('explica de onde vem a cotação', () => {
		expect(textoCotacao(c)).toBe(
			'Valores em reais são aproximados: PTAX de venda de 12/11/2026 (R$ 5,6143 por dólar), Banco Central. A cobrança é em dólar.'
		);
		expect(textoCotacao(COTACAO_REFERENCIA)).toContain('valor de referência');
	});
});
