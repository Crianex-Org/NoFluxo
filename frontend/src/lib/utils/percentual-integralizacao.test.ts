import { describe, expect, it } from 'vitest';
import { pct } from './percentual-integralizacao';

describe('pct: percentual de integralização arredondado para baixo', () => {
	it('69,83% aparece como 69%, não 70%', () => {
		// 2688 de 3849 h = 69,836…%
		expect(pct(3849, 2688)).toBe(69);
	});
	it('só chega a 100 quando não falta nenhuma hora', () => {
		expect(pct(3855, 3840)).toBe(99);
		expect(pct(3855, 3855)).toBe(100);
		expect(pct(3855, 4000)).toBe(100);
	});
	it('sem exigido conhecido dá 0', () => {
		expect(pct(0, 100)).toBe(0);
	});
});
