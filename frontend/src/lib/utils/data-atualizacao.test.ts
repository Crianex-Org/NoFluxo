import { describe, it, expect } from 'vitest';
import { formatarDataAtualizacao } from './data-atualizacao';

describe('formatarDataAtualizacao', () => {
	// 15:00 UTC é meio-dia em Brasília: o dia não muda por causa do fuso.
	it('data válida vira "Atualizado em dd/mm/aaaa"', () => {
		expect(formatarDataAtualizacao('2026-03-15T15:00:00Z')).toBe('Atualizado em 15/03/2026');
	});

	it('data ausente (null) devolve null', () => {
		expect(formatarDataAtualizacao(null)).toBeNull();
	});

	it('data inválida devolve null, igual à ausente', () => {
		expect(formatarDataAtualizacao('abc')).toBeNull();
	});

	// 02:00 UTC do dia 16 ainda é 23:00 do dia 15 em Brasília: vale o dia de Brasília,
	// não o fuso da máquina que roda o código.
	it('data perto da meia-noite usa o dia de Brasília', () => {
		expect(formatarDataAtualizacao('2026-03-16T02:00:00Z')).toBe('Atualizado em 15/03/2026');
	});
});
