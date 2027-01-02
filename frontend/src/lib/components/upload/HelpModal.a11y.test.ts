// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/svelte';
import { writable } from 'svelte/store';
import axe from 'axe-core';

const auth = vi.hoisted(() => ({
	store: null as unknown as import('svelte/store').Writable<{ user: { universidade?: string } | null }>
}));
vi.mock('$lib/stores/auth', () => ({
	get authStore() {
		return auth.store;
	}
}));

import HelpModal from './HelpModal.svelte';

beforeEach(() => {
	auth.store = writable({ user: null });
});
afterEach(cleanup);

describe('HelpModal', () => {
	it.each([
		['ufrn', 'https://sigaa.ufrn.br/sigaa/'],
		['unb', 'https://sig.unb.br/sigaa/'],
		[undefined, 'https://sig.unb.br/sigaa/']
	])('conta com universidade %s: o link abre o SIGAA em %s', (universidade, url) => {
		auth.store.set({ user: { universidade } });
		const { getByRole } = render(HelpModal, { open: true, onclose: () => {} });
		expect(getByRole('link', { name: 'SIGAA' }).getAttribute('href')).toBe(url);
	});

	it('sem violações no axe, e "Fechar" e Esc avisam quem abriu', async () => {
		const onclose = vi.fn();
		const { container, getByRole } = render(HelpModal, { open: true, onclose });
		const r = await axe.run(container, { rules: { 'color-contrast': { enabled: false } } });
		expect(r.violations.map((v) => v.id)).toEqual([]);

		await fireEvent.click(getByRole('button', { name: 'Fechar' }));
		expect(onclose).toHaveBeenCalledTimes(1);
		await fireEvent.keyDown(getByRole('dialog'), { key: 'Escape' });
		expect(onclose).toHaveBeenCalledTimes(2);
	});
});
