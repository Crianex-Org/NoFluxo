// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, cleanup, fireEvent } from '@testing-library/svelte';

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
import { buildNavEntries } from './nav-config';
import { A11Y_OPTIONS } from '$lib/components/a11y/a11y-options';
import type { UserModel } from '$lib/types';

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

/** Drawer logado: navegação e conta à vista; tema/acessibilidade recolhidos. */
describe('MobileDrawer logado', () => {
	function montar() {
		return render(MobileDrawer, {
			props: {
				open: true,
				entries: buildNavEntries({ isAnonymous: false, hasHistorico: true }),
				pathname: ROUTES.FLUXOGRAMAS,
				isAuthenticated: true,
				isAnonymous: false,
				user: { nomeCompleto: 'Ana Souza', email: 'ana@exemplo.com' } as UserModel,
				isAdmin: false,
				onClose: () => {},
				onLogout: () => {}
			}
		});
	}

	it('não renderiza os interruptores de acessibilidade até expandir as preferências', async () => {
		const { container, getByRole } = montar();
		expect(container.querySelectorAll('[role="switch"]').length).toBe(0);

		const toggle = getByRole('button', { name: /aparência e acessibilidade/i });
		expect(toggle.getAttribute('aria-expanded')).toBe('false');
		await fireEvent.click(toggle);

		expect(toggle.getAttribute('aria-expanded')).toBe('true');
		expect(container.querySelectorAll('[role="switch"]').length).toBe(A11Y_OPTIONS.length);
	});

	it('mostra Planejamento como lista rotulada de atalhos em grade', () => {
		const { getByRole } = montar();
		const grupo = getByRole('list', { name: 'Planejamento' });
		const hrefs = [...grupo.querySelectorAll('a')].map((a) => a.getAttribute('href'));
		expect(hrefs).toEqual([
			ROUTES.PLANO_FORMATURA,
			ROUTES.MONTADOR_GRADE,
			ROUTES.SIMULADOR_IRA,
			ROUTES.CONTROLE_FALTAS,
			ROUTES.ASSISTENTE,
			`${ROUTES.MEU_FLUXOGRAMA}?mudanca=1`
		]);
	});

	it('põe navegação antes do perfil e mantém Sair no rodapé fixo', () => {
		const { container, getByRole } = montar();
		const hrefs = [...container.querySelectorAll('a')].map((a) => a.getAttribute('href'));
		expect(hrefs.indexOf(ROUTES.FLUXOGRAMAS)).toBeLessThan(hrefs.indexOf(ROUTES.PERFIL));
		expect(container.querySelector('nav a[aria-current="page"]')?.getAttribute('href')).toBe(
			ROUTES.FLUXOGRAMAS
		);

		const sair = getByRole('button', { name: /sair/i });
		expect(sair.closest('footer')).not.toBeNull();
	});
});
