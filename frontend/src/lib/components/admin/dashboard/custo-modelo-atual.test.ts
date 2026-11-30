import { describe, expect, it } from 'vitest';
import { custoModeloAtual } from './custo-modelo-atual';

describe('custoModeloAtual', () => {
	it('soma só os modelos claude-* e ignora os antigos', () => {
		const r = custoModeloAtual({
			'sabia-4': { requisicoes: 3000, tokens: 15_000_000, custo: 13.74 },
			'claude-haiku-5-5': { requisicoes: 40, tokens: 90_000, custo: 0.16 },
			'claude-sonnet-5-5': { requisicoes: 2, tokens: 10_000, custo: 0.04 },
			'gemini-embedding-001': { requisicoes: 100, tokens: 5_000, custo: 0 }
		});
		expect(r).toEqual({
			modelos: ['claude-haiku-5-5', 'claude-sonnet-5-5'],
			custo: expect.closeTo(0.2, 10),
			requisicoes: 42,
			tokens: 100_000,
			semPreco: false
		});
	});

	it('marca sem preço quando algum modelo claude não tem preço', () => {
		const r = custoModeloAtual({
			'claude-haiku-5-5': { requisicoes: 1, tokens: 10, custo: 0, sem_preco: true }
		});
		expect(r?.semPreco).toBe(true);
	});

	it('devolve null sem nenhum modelo claude (o card volta a destacar o total)', () => {
		expect(custoModeloAtual({ 'sabia-4': { requisicoes: 1, tokens: 1, custo: 1 } })).toBeNull();
		expect(custoModeloAtual({})).toBeNull();
		expect(custoModeloAtual(undefined)).toBeNull();
	});
});
