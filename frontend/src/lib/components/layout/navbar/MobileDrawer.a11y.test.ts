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
vi.mock('$app/navigation', () => ({ goto: vi.fn() }));
vi.mock('$lib/supabase/client', () => ({
	createSupabaseBrowserClient: () => ({ auth: { signOut: vi.fn() } })
}));

import MobileDrawer from './MobileDrawer.svelte';
import { ROUTES } from '$lib/config/routes';

afterEach(cleanup);

/** Drawer do visitante (#368): Disciplinas fora da navegação; Entrar logo antes de Criar conta. */
describe('MobileDrawer visitante', () => {
	function montar() {
		const { container } = render(MobileDrawer, {
			props: {
				open: true,
				entries: [],
				pathname: '/',
				isAuthenticated: false,
				isAnonymous: false,
				user: null,
				isAdmin: false,
				onClose: () => {},
				onLogout: () => {}
			}
		});
		return [...container.querySelectorAll<HTMLAnchorElement>('a')];
	}

	it('não mostra o link Disciplinas', () => {
		const links = montar();
		expect(links.some((a) => a.getAttribute('href') === ROUTES.DISCIPLINAS)).toBe(false);
		expect(links.some((a) => a.textContent?.trim() === 'Disciplinas')).toBe(false);
	});

	it('mantém Fluxogramas e põe Entrar logo antes de Criar conta', () => {
		const links = montar();
		const hrefs = links.map((a) => a.getAttribute('href'));
		expect(hrefs).toContain(ROUTES.FLUXOGRAMAS);
		const iEntrar = hrefs.indexOf(ROUTES.LOGIN);
		expect(iEntrar).toBeGreaterThan(-1);
		expect(hrefs[iEntrar + 1]).toBe(ROUTES.SIGNUP);
	});
});
