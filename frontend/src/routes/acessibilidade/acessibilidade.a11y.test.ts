// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { render } from '@testing-library/svelte';

// jsdom sem matchMedia/localStorage funcionais: o store de a11y lê os dois ao importar.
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

vi.mock('$app/stores', async () => {
	const { readable } = await import('svelte/store');
	return { page: readable({ url: new URL('http://localhost/acessibilidade') }) };
});

import Page from './+page.svelte';

describe('/acessibilidade', () => {
	it('tem a seção "Em breve" com o "Ouvir a página" desativado', () => {
		const { container, getByRole } = render(Page);

		const secao = container.querySelector('section[aria-labelledby="a11y-em-breve"]');
		expect(secao?.querySelector('#a11y-em-breve')?.textContent).toBe('Em breve');
		const btn = getByRole('button', { name: /ouvir a página/i });
		expect(secao?.contains(btn)).toBe(true);
		expect(btn.getAttribute('aria-disabled')).toBe('true');
	});
});
