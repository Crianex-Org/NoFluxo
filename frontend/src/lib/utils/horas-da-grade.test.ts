import { describe, expect, it } from 'vitest';
import { horasDaGradePorNatureza } from './horas-da-grade';

describe('horasDaGradePorNatureza', () => {
	it('soma 15h por crédito em cada natureza', () => {
		expect(
			horasDaGradePorNatureza([
				{ creditos: 4, natureza: 'obrigatoria' },
				{ creditos: 2, natureza: 'modulo_livre' },
				{ creditos: 4, natureza: 'modulo_livre' }
			])
		).toEqual({ obrigatoria: 60, optativa: 0, modulo_livre: 90 });
	});
});
