import { afterEach, describe, expect, it, vi } from 'vitest';
import {
	escalaDeCaptura,
	MAX_AREA_CANVAS,
	MAX_LADO_CANVAS,
	naturalCaptureSize
} from './screenshot';

/** Elemento falso: só o que naturalCaptureSize usa (rect já com o CSS zoom aplicado). */
function elemento(zoom: string, width: number, height: number): HTMLElement {
	vi.stubGlobal('getComputedStyle', () => ({ zoom }));
	return { getBoundingClientRect: () => ({ width, height }) } as unknown as HTMLElement;
}

describe('naturalCaptureSize (exportação PNG do fluxograma)', () => {
	afterEach(() => vi.unstubAllGlobals());

	it('desfaz o CSS zoom: captura no tamanho natural, não no encolhido da tela', () => {
		// medidas reais da produção (Eng. Software, zoom inicial 0.785714)
		expect(naturalCaptureSize(elemento('0.785714', 2589.6, 961.7))).toEqual({
			width: 3296,
			height: 1224,
			zoom: 0.785714
		});
	});

	it('zoom acima de 1 também volta ao natural', () => {
		expect(naturalCaptureSize(elemento('1.5', 1500, 600))).toEqual({
			width: 1000,
			height: 400,
			zoom: 1.5
		});
	});

	it('sem zoom (ou valor inválido) usa o tamanho da tela', () => {
		expect(naturalCaptureSize(elemento('1', 800, 300))).toEqual({
			width: 800,
			height: 300,
			zoom: 1
		});
		expect(naturalCaptureSize(elemento('normal', 800, 300))).toEqual({
			width: 800,
			height: 300,
			zoom: 1
		});
		expect(naturalCaptureSize(elemento('', 800, 300)).zoom).toBe(1);
	});
});

describe('escalaDeCaptura (limites do canvas)', () => {
	it('conteúdo pequeno usa 3x', () => {
		expect(escalaDeCaptura(800, 300)).toBe(3);
	});

	it('limita pela área (≤ 16 Mpx): fluxograma largo cai para ~2x', () => {
		const e = escalaDeCaptura(3296, 1224);
		expect(e).toBeCloseTo(Math.sqrt(MAX_AREA_CANVAS / (3296 * 1224)), 6);
		expect(3296 * e * (1224 * e)).toBeLessThanOrEqual(MAX_AREA_CANVAS + 1);
	});

	it('limita pelo maior lado (≤ 12000) quando a faixa é muito fina', () => {
		const e = escalaDeCaptura(20000, 100);
		expect(20000 * e).toBeLessThanOrEqual(MAX_LADO_CANVAS + 1e-6);
	});

	it('sempre respeita área e lado e nunca passa de 3', () => {
		for (const [w, h] of [
			[1, 1],
			[5000, 5000],
			[9000, 2500],
			[400, 30000]
		]) {
			const e = escalaDeCaptura(w, h);
			expect(e).toBeLessThanOrEqual(3);
			expect(w * e * (h * e)).toBeLessThanOrEqual(MAX_AREA_CANVAS * 1.0001);
			expect(Math.max(w, h) * e).toBeLessThanOrEqual(MAX_LADO_CANVAS * 1.0001);
		}
	});

	it('dimensão zero não quebra', () => {
		expect(escalaDeCaptura(0, 0)).toBe(3);
	});
});
