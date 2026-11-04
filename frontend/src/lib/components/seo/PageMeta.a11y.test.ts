import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/svelte';
import { tick } from 'svelte';
vi.mock('$app/stores', async () => {
	const { writable } = await import('svelte/store');
	return { page: writable({ url: new URL('https://no-fluxo.crianex.com/estudos/suporte') }) };
});
import { page } from '$app/stores';
import PageMeta from './PageMeta.svelte';
afterEach(cleanup);
describe('app page metadata preserves each product identity', () => {
	it('switches study name and share icon without changing canonical URLs or academic branding', async () => {
		render(PageMeta, { title: 'Suporte' });
		await tick();
		expect(document.title).toBe('Suporte | Project Agave');
		expect(
			document.head.querySelector('meta[property="og:site_name"]')?.getAttribute('content')
		).toBe('Project Agave');
		expect(document.head.querySelector('meta[property="og:image"]')?.getAttribute('content')).toBe(
			'https://no-fluxo.crianex.com/estudos/app-icon.png'
		);
		(page as unknown as { set(v: unknown): void }).set({
			url: new URL('https://no-fluxo.crianex.com/fluxogramas')
		});
		await tick();
		expect(document.title).toBe('Suporte | NoFluxo UNB (No Fluxo UNB)');
		expect(document.head.querySelector('meta[property="og:image"]')?.getAttribute('content')).toBe(
			'https://no-fluxo.crianex.com/og-image.png'
		);
	});
});
