// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, cleanup } from '@testing-library/svelte';

// jsdom sem matchMedia/localStorage funcionais: os stores de tema e a11y leem os dois ao importar.
vi.hoisted(() => {
	const mem = new Map<string, string>();
	Object.defineProperty(window, 'localStorage', {
		configurable: true,
		value: {
			getItem: (k: string) => mem.get(k) ?? null,
			setItem: (k: string, v: string) => void mem.set(k, String(v)),
			removeItem: (k: string) => void mem.delete(k),
			clear: () => mem.clear()
		}
	});
	window.matchMedia = ((query: string) => ({
		matches: false,
		media: query,
		onchange: null,
		addEventListener: () => {},
		removeEventListener: () => {},
		addListener: () => {},
		removeListener: () => {},
		dispatchEvent: () => false
	})) as unknown as typeof window.matchMedia;
});

vi.mock('$env/static/public', () => ({ PUBLIC_API_URL: 'http://api.test' }));
vi.mock('$app/stores', async () => {
	const { readable } = await import('svelte/store');
	return { page: readable({ url: new URL('http://localhost/') }) };
});
vi.mock('$app/navigation', () => ({ goto: vi.fn() }));
vi.mock('$lib/supabase/client', () => ({
	createSupabaseBrowserClient: () => ({ auth: { signOut: vi.fn() } })
}));

import Navbar from './Navbar.svelte';
import { ROUTES } from '$lib/config/routes';

afterEach(cleanup);

/** Navbar do visitante (#361): [a11y] [tema] Entrar [Criar conta], centro só com navegação. */
describe.each(['floating', 'bar'] as const)('Navbar visitante (%s)', (variant) => {
	function montar() {
		const { container } = render(Navbar, {
			props: { user: null, isAuthenticated: false, variant }
		});
		const links = (texto: string) =>
			[...container.querySelectorAll<HTMLAnchorElement>('a')].filter(
				(a) => a.textContent?.trim() === texto
			);
		return { container, links };
	}

	it('tem um único Entrar, fora do cluster de navegação', () => {
		const { container, links } = montar();
		const entrar = links('Entrar');
		expect(entrar).toHaveLength(1);
		const centro = container.querySelector('[aria-label="Navegação principal"]');
		if (centro) expect(centro.contains(entrar[0])).toBe(false);
		// Disciplinas fora da navegação por enquanto (#368).
		expect(container.querySelector(`a[href="${ROUTES.DISCIPLINAS}"]`)).toBeNull();
	});

	it('Entrar vem logo antes de Criar conta, mesma altura e raio, sem caixa alta', () => {
		const { links } = montar();
		const [entrar] = links('Entrar');
		const [criar] = links('Criar conta');
		expect(entrar.nextElementSibling).toBe(criar);
		for (const cls of ['h-9', 'rounded-full']) {
			expect(entrar.classList).toContain(cls);
			expect(criar.classList).toContain(cls);
		}
		expect(entrar.className).not.toMatch(/\buppercase\b/);
		expect(entrar.getAttribute('href')).toBe('/login');
	});
});
