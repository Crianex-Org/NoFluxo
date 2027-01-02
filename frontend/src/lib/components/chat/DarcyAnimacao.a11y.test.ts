import { cleanup, render } from '@testing-library/svelte';
import { flushSync } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import DarcyAnimacao from './DarcyAnimacao.svelte';
import { DURACAO_IDA_MS, DURACAO_VOLTA_MS } from '$lib/utils/darcy-abertura';

let quadros: Map<number, (ms: number) => void>;
let botao: HTMLElement;
let icone: SVGSVGElement;

/** Roda os quadros pendentes no instante `ms`. */
function quadro(ms: number) {
	const agora = [...quadros.values()];
	quadros.clear();
	agora.forEach((cb) => cb(ms));
	flushSync();
}
const camada = () => document.querySelector('[data-testid="darcy-animacao"]');
const assentar = () => new Promise((r) => setTimeout(r));

function montar(aberto: boolean) {
	const painel = document.createElement('div');
	const { component, rerender, unmount } = render(DarcyAnimacao, { aberto, botao, painel });
	const abrir = vi.fn(() => void rerender({ aberto: true }));
	const fechar = vi.fn(() => void rerender({ aberto: false }));
	return { component, rerender, unmount, abrir, fechar };
}

beforeEach(() => {
	quadros = new Map();
	let id = 0;
	vi.stubGlobal('requestAnimationFrame', (cb: (ms: number) => void) => {
		quadros.set(++id, cb);
		return id;
	});
	vi.stubGlobal('cancelAnimationFrame', (n: number) => quadros.delete(n));
	vi.stubGlobal('matchMedia', () => ({ matches: false }));
	// O jsdom não mede paths.
	Object.assign(SVGElement.prototype, {
		getTotalLength: () => 100,
		getPointAtLength: (d: number) => ({ x: 256 + d, y: 40 })
	});
	botao = document.createElement('button');
	botao.innerHTML = '<svg><path d="M0 0"></path></svg>';
	document.body.append(botao);
	icone = botao.querySelector('svg')!;
});

afterEach(() => {
	cleanup();
	botao.remove();
	document.documentElement.classList.remove('a11y-reduced-motion');
	const proto = SVGElement.prototype as unknown as Record<string, unknown>;
	delete proto.getTotalLength;
	delete proto.getPointAtLength;
	vi.unstubAllGlobals();
});

describe('DarcyAnimacao', () => {
	it('abrir: a estrela gira no botão, sem camada por cima; duplo clique abre uma vez', () => {
		const { component, abrir } = montar(false);
		component.abrir(abrir);
		component.abrir(abrir);
		quadro(0);
		quadro(200);
		expect(camada()).toBeNull();
		expect(icone.style.transform).toContain('rotate');
		expect(abrir).not.toHaveBeenCalled();

		abrir.mockImplementation(() => {
			flushSync();
			expect(camada()).toBeNull();
		});
		quadro(DURACAO_IDA_MS);
		expect(abrir).toHaveBeenCalledOnce();
		expect(icone.style.transform).toBe('');
		expect(quadros.size).toBe(0);
	});

	it('fechar: esconde só o ícone até a gota chegar', async () => {
		const { component, fechar } = montar(true);
		component.fechar(fechar);
		expect(fechar).toHaveBeenCalledOnce();
		await assentar();
		expect(icone.style.visibility).toBe('hidden');
		quadro(0);
		quadro(360);
		expect(camada()?.getAttribute('aria-hidden')).toBe('true');
		expect(camada()?.querySelectorAll('circle')).toHaveLength(4);
		expect(camada()?.querySelector('path')?.getAttribute('d')).toMatch(/^M[\d.]+ [\d.]+L/);
		quadro(DURACAO_VOLTA_MS);
		expect(icone.style.visibility).toBe('');
		expect(camada()).toBeNull();
	});

	it('clique durante a volta cancela e abre na hora', async () => {
		const { component, abrir, fechar } = montar(true);
		component.fechar(fechar);
		await assentar();
		quadro(0);
		component.abrir(abrir);
		expect(abrir).toHaveBeenCalledOnce();
		expect(icone.style.visibility).toBe('');
		expect(quadros.size).toBe(0);
	});

	it('abertura por outro caminho interrompe a animação', async () => {
		const { component, rerender, abrir } = montar(false);
		component.abrir(abrir);
		quadro(0);
		await rerender({ aberto: true });
		expect(camada()).toBeNull();
		expect(quadros.size).toBe(0);
		expect(abrir).not.toHaveBeenCalled();
	});

	it('desmontar no meio limpa o quadro pendente e o ícone', async () => {
		const { component, unmount, fechar } = montar(true);
		component.fechar(fechar);
		await assentar();
		quadro(0);
		unmount();
		expect(quadros.size).toBe(0);
		expect(icone.style.visibility).toBe('');
	});

	it.each(['movimento reduzido', 'sem getPointAtLength'])(
		'%s: abre e fecha na hora',
		async (caso) => {
			if (caso === 'movimento reduzido')
				document.documentElement.classList.add('a11y-reduced-motion');
			else delete (SVGElement.prototype as unknown as Record<string, unknown>).getPointAtLength;

			const { component, abrir, fechar } = montar(false);
			component.abrir(abrir);
			expect(abrir).toHaveBeenCalledOnce();
			await assentar();
			component.fechar(fechar);
			expect(fechar).toHaveBeenCalledOnce();
			await assentar();
			expect(camada()).toBeNull();
			expect(quadros.size).toBe(0);
			expect(icone.style.visibility).toBe('');
		}
	);
});
