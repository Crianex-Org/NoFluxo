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

import A11yMenu from './A11yMenu.svelte';

describe('A11yMenu em lista (drawer mobile)', () => {
	it('mostra o "Ouvir a página" desativado com o selo de em implementação', () => {
		const { container, getByRole } = render(A11yMenu, { props: { layout: 'list' } });

		const btn = getByRole('button', { name: /ouvir a página/i });
		expect(btn.getAttribute('aria-disabled')).toBe('true');
		expect(container.querySelector('#a11y-drawer-ouvir-status')?.textContent).toMatch(
			/em implementação/i
		);
	});
});
