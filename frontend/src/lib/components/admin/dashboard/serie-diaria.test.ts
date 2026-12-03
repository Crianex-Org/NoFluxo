import { describe, expect, it } from 'vitest';
import { hojeBrasilia, preencherDias, resumirDias } from './serie-diaria';

// 05/11/2026 às 23h30 em Brasília = 06/11 02h30 UTC.
const NOITE_BRASILIA = new Date('2026-11-06T02:30:00Z');

describe('hojeBrasilia', () => {
	it('usa o dia de Brasília, não o de UTC', () => {
		expect(hojeBrasilia(NOITE_BRASILIA)).toBe('2026-11-05');
	});
});

describe('preencherDias', () => {
	it('devolve dias corridos terminando hoje, com zero nos dias sem cadastro', () => {
		const serie = preencherDias(
			[
				{ bucket: '2026-11-02', novos: 3, acumulado: 3 },
				{ bucket: '2026-11-05', novos: 7, acumulado: 10 }
			],
			5,
			NOITE_BRASILIA
		);
		expect(serie).toEqual([
			{ dia: '2026-11-01', novos: 0 },
			{ dia: '2026-11-02', novos: 3 },
			{ dia: '2026-11-03', novos: 0 },
			{ dia: '2026-11-04', novos: 0 },
			{ dia: '2026-11-05', novos: 7 }
		]);
	});

	it('descarta o dia parcial anterior à janela e estende se a RPC já estiver no dia seguinte (UTC)', () => {
		const serie = preencherDias(
			[
				{ bucket: '2026-10-31', novos: 9, acumulado: 9 },
				{ bucket: '2026-11-06', novos: 1, acumulado: 10 }
			],
			3,
			NOITE_BRASILIA
		);
		expect(serie.map((d) => d.dia)).toEqual(['2026-11-04', '2026-11-05', '2026-11-06']);
		expect(serie.at(-1)?.novos).toBe(1);
	});

	it('sem dados ainda devolve a janela inteira zerada', () => {
		expect(preencherDias([], 30, NOITE_BRASILIA)).toHaveLength(30);
	});
});

describe('resumirDias', () => {
	it('soma, tira a média por dia e acha o pico', () => {
		const r = resumirDias([
			{ dia: '2026-11-03', novos: 2 },
			{ dia: '2026-11-04', novos: 0 },
			{ dia: '2026-11-05', novos: 10 },
			{ dia: '2026-11-06', novos: 0 }
		]);
		expect(r).toEqual({ total: 12, mediaDia: 3, pico: { dia: '2026-11-05', novos: 10 } });
	});

	it('sem cadastros não inventa pico', () => {
		expect(resumirDias([{ dia: '2026-11-05', novos: 0 }]).pico).toBeNull();
	});
});
