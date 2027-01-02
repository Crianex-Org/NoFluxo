import { describe, expect, it } from 'vitest';
import {
	formatarDia,
	geometriaLinha,
	hojeBrasilia,
	indiceMaisProximo,
	nomeDaRota,
	periodoDoAtalho,
	resumirDau,
	somarDias,
	topoEixo
} from './analytics-dashboard';

const dia = (d: string, usuarios: number, acessos = usuarios) => ({ dia: d, usuarios, acessos });

describe('datas', () => {
	it('hoje em Brasília, não em UTC', () => {
		expect(hojeBrasilia(new Date('2026-11-18T02:00:00Z'))).toBe('2026-11-17');
	});

	it('soma dias atravessando mês e ano', () => {
		expect(somarDias('2026-12-31', 1)).toBe('2027-01-01');
		expect(somarDias('2026-03-01', -1)).toBe('2026-02-28');
	});

	it('atalho de N dias termina hoje e tem N dias', () => {
		expect(periodoDoAtalho(7, '2026-11-17')).toEqual({ inicio: '2026-11-11', fim: '2026-11-17' });
		expect(periodoDoAtalho(30, '2026-11-17')).toEqual({ inicio: '2026-10-19', fim: '2026-11-17' });
	});
});

describe('resumirDau', () => {
	it('média, pico, último dia e total de telas', () => {
		const r = resumirDau([dia('2026-11-15', 2, 10), dia('2026-11-16', 5, 20), dia('2026-11-17', 1, 3)]);
		expect(r.media).toBe(2.7);
		expect(r.pico).toEqual(dia('2026-11-16', 5, 20));
		expect(r.ultimo?.dia).toBe('2026-11-17');
		expect(r.totalAcessos).toBe(33);
	});

	it('sem uso não inventa pico', () => {
		expect(resumirDau([dia('2026-11-17', 0, 0)]).pico).toBeNull();
		expect(resumirDau([])).toEqual({ media: 0, pico: null, ultimo: null, totalAcessos: 0 });
	});
});

describe('geometria da linha', () => {
	it('topo do eixo é um número redondo', () => {
		expect(topoEixo(0)).toBe(1);
		expect(topoEixo(1)).toBe(1);
		expect(topoEixo(37)).toBe(50);
		expect(topoEixo(120)).toBe(200);
		expect(topoEixo(500)).toBe(500);
	});

	it('zero fica na base e o topo no alto', () => {
		const g = geometriaLinha([dia('a', 0), dia('b', 5), dia('c', 10)], 100, 50);
		expect(g.topo).toBe(10);
		expect(g.xs).toEqual([0, 50, 100]);
		expect(g.ys).toEqual([50, 25, 0]);
		expect(g.d).toBe('M0.0,50.0 L50.0,25.0 L100.0,0.0');
	});

	it('um ponto só fica no meio', () => {
		expect(geometriaLinha([dia('a', 3)], 100, 50).xs).toEqual([50]);
	});

	it('acha o ponto mais próximo do cursor', () => {
		expect(indiceMaisProximo([0, 50, 100], 20)).toBe(0);
		expect(indiceMaisProximo([0, 50, 100], 30)).toBe(1);
		expect(indiceMaisProximo([0, 50, 100], 99)).toBe(2);
	});
});

describe('formatarDia', () => {
	it('mostra o ano só quando pedido', () => {
		expect(formatarDia('2026-11-17')).not.toContain('2026');
		expect(formatarDia('2026-11-17', true)).toContain('2026');
	});
});

describe('nomeDaRota', () => {
	it('nomes legíveis e o padrão quando não conhece', () => {
		expect(nomeDaRota('/meu-fluxograma/:courseName')).toBe('Meu fluxograma (curso)');
		expect(nomeDaRota('/termos')).toBe('/termos');
	});
});
