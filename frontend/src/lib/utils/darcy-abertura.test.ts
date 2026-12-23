import { describe, expect, it } from 'vitest';
import {
	contorno,
	DURACAO_IDA_MS,
	DURACAO_VOLTA_MS,
	partidaDaVolta,
	PINGOS,
	quadroIda,
	quadroVolta,
	QUIQUES,
	raioDaGota,
	RESPINGO_MS,
	respingos
} from './darcy-abertura';

const numeros = (q: object) => Object.values(q).flat() as number[];

/** Maior variação de cada valor entre quadros de 1 ms. */
function maiorSalto(quadro: (ms: number) => object, duracao: number): number {
	let salto = 0;
	for (let ms = 1; ms <= duracao; ms++) {
		const antes = numeros(quadro(ms - 1));
		numeros(quadro(ms)).forEach((v, i) => (salto = Math.max(salto, Math.abs(v - antes[i]))));
	}
	return salto;
}

describe('ida: giro', () => {
	it('começa e termina igual ao ícone parado, depois de uma volta inteira', () => {
		expect(quadroIda(0).giro).toBe(0);
		expect(quadroIda(0).escala).toBeCloseTo(1);
		expect(quadroIda(DURACAO_IDA_MS).giro).toBe(360);
		expect(quadroIda(DURACAO_IDA_MS).escala).toBeCloseTo(1);
	});

	it('cresce pouco e não tem saltos', () => {
		for (let ms = 1; ms <= DURACAO_IDA_MS; ms++) {
			const q = quadroIda(ms);
			expect(q.escala).toBeLessThanOrEqual(1.3);
			expect(q.giro - quadroIda(ms - 1).giro).toBeGreaterThanOrEqual(0);
			expect(q.giro - quadroIda(ms - 1).giro).toBeLessThan(2);
		}
	});
});

describe('respingos', () => {
	it('só existem logo depois de cada pingo e somem até o fim', () => {
		expect(respingos(PINGOS[0].ms)).toEqual([]);
		expect(respingos(PINGOS[0].ms + 60)).toHaveLength(4);
		const doPrimeiro = respingos(PINGOS[0].ms + RESPINGO_MS).filter((g) => g.pingo === 1 - PINGOS[0].x);
		expect(doPrimeiro).toEqual([]);
		respingos(DURACAO_VOLTA_MS - 1).forEach((g) => expect(g.raio).toBeLessThan(0.06));
	});

	it('sobem do chão para os dois lados, menores a cada pingo', () => {
		const altura = (i: number) =>
			Math.min(...respingos(PINGOS[i].ms + 100).filter((g) => g.pingo === 1 - PINGOS[i].x).map((g) => g.y));
		expect(altura(0)).toBeLessThan(altura(1));
		expect(altura(1)).toBeLessThan(altura(2));
		expect(altura(2)).toBeLessThan(0);
		const lados = respingos(PINGOS[0].ms + 100).map((g) => Math.sign(g.x));
		expect(new Set(lados).size).toBe(2);
	});
});

describe('volta: gota quicando', () => {
	it('parte do painel como gota, sem rosto', () => {
		const q = quadroVolta(0);
		expect(q).toMatchObject({ x: 1, y: 1, gota: 1, escala: 0, rosto: 0 });
	});

	it('termina igual ao ícone parado no botão', () => {
		const q = quadroVolta(DURACAO_VOLTA_MS);
		expect(q.x).toBeCloseTo(0);
		expect(q.y).toBeCloseTo(0);
		expect(q.gota).toBeCloseTo(0);
		expect(q.escala).toBeCloseTo(1);
		expect(q.achatar).toBeCloseTo(0);
		expect(q.rosto).toBeCloseTo(1);
	});

	it('toca o chão em cada pingo, com quiques cada vez menores', () => {
		for (const p of PINGOS) {
			expect(quadroVolta(p.ms).y).toBeCloseTo(0);
			expect(quadroVolta(p.ms).achatar).toBeCloseTo(p.achatar);
		}
		const alturas = PINGOS.slice(1).map((p, i) => quadroVolta((PINGOS[i].ms + p.ms) / 2).y);
		alturas.forEach((a, i) => expect(a).toBeCloseTo(QUIQUES[i]));
		expect(alturas[0]).toBeLessThan(1);
		expect(alturas[1]).toBeLessThan(alturas[0]);
	});

	it('estica no ar e achata no contato', () => {
		expect(quadroVolta(PINGOS[0].ms - 75).achatar).toBeLessThan(-0.1);
		expect(quadroVolta(PINGOS[0].ms).achatar).toBeGreaterThan(0.2);
	});

	it('anda sempre em direção ao botão, sem saltos', () => {
		for (let ms = 1; ms <= DURACAO_VOLTA_MS; ms++) {
			expect(quadroVolta(ms).x).toBeLessThanOrEqual(quadroVolta(ms - 1).x + 1e-9);
		}
		expect(maiorSalto(quadroVolta, DURACAO_VOLTA_MS)).toBeLessThan(0.035);
	});

	it('no computador parte do meio do painel', () => {
		const painel = { left: 872, top: 226, width: 384, height: 550 };
		const botao = { x: 1232, y: 752 };
		expect(partidaDaVolta(painel, botao, 1280)).toEqual({
			x: -168,
			y: -251
		});
	});

	it('no celular o caminho é curto e fica na tela', () => {
		const painel = { left: 0, top: 120, width: 390, height: 680 };
		const botao = { x: 346, y: 756 };
		expect(partidaDaVolta(painel, botao, 390)).toEqual({
			x: -130,
			y: -180
		});
	});

	it('painel arrastado para baixo ainda deixa altura para a queda', () => {
		const painel = { left: 100, top: 700, width: 384, height: 550 };
		const botao = { x: 1232, y: 752 };
		expect(partidaDaVolta(painel, botao, 1280).y).toBe(-120);
	});
});

describe('contorno da gota', () => {
	it('preserva a estrela em 0 e vira gota em 1', () => {
		const estrela = [
			{ x: 256, y: 40 },
			{ x: 256, y: 470 }
		];
		expect(contorno(estrela, 0)).toBe('M256.0 40.0L256.0 470.0Z');
		expect(contorno(estrela, 1)).toBe('M256.0 21.0L256.0 381.0Z');
		expect(raioDaGota(0)).toBeCloseTo(235);
	});
});
