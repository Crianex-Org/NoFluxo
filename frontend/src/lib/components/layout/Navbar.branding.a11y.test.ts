import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/svelte';
import { tick } from 'svelte';
vi.hoisted(() => {
	Object.defineProperty(window, 'matchMedia', {
		writable: true,
		value: (media: string) => ({
			media,
			matches: false,
			onchange: null,
			addListener() {},
			removeListener() {},
			addEventListener() {},
			removeEventListener() {},
			dispatchEvent() {
				return true;
			}
		})
	});
});
vi.mock('$app/stores', async () => {
	const { writable } = await import('svelte/store');
	return { page: writable({ url: new URL('https://no-fluxo.crianex.com/estudos/privacidade') }) };
});
vi.mock('$lib/supabase/client', () => ({
	createSupabaseBrowserClient: () => ({ auth: { signOut: vi.fn() } })
}));
import { page } from '$app/stores';
import Navbar from './Navbar.svelte';
afterEach(cleanup);
describe('public study page header', () => {
	it('shows the study brand then restores the academic header on academic routes', async () => {
		render(Navbar, { user: null, isAuthenticated: false, variant: 'floating' });
		await tick();
		expect(screen.getByRole('link', { name: 'Project Agave — suporte' }).getAttribute('href')).toBe(
			'/estudos/suporte'
		);
		expect(screen.queryByRole('link', { name: 'NoFluxo UNB — início' })).toBeNull();
		(page as unknown as { set(v: unknown): void }).set({
			url: new URL('https://no-fluxo.crianex.com/fluxogramas')
		});
		await tick();
		expect(screen.getByRole('link', { name: 'NoFluxo UNB — início' }).getAttribute('href')).toBe(
			'/'
		);
	});
});
