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
});
