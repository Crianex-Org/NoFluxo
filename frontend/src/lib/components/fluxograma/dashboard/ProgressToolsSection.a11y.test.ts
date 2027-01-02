import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/svelte';

const mocks = vi.hoisted(() => ({
	url: new URL('http://localhost/meu-fluxograma'),
	replaceState: vi.fn(),
	state: { isAnonymous: false }
}));
vi.mock('$app/state', () => ({
	page: {
		get url() {
			return mocks.url;
		}
	}
}));
vi.mock('$app/navigation', () => ({ goto: vi.fn(), replaceState: mocks.replaceState }));
vi.mock('$lib/stores/fluxograma.store.svelte', () => ({
	fluxogramaStore: { state: mocks.state }
}));
vi.mock('$lib/components/fluxograma/modal/MudancaCursoModal.svelte', async () => ({
	default: (await import('./__stubs__/ModalStub.svelte')).default
}));
vi.mock('$lib/components/fluxograma/modal/DuplaDiplomacaoModal.svelte', async () => ({
	default: (await import('./__stubs__/ModalStub.svelte')).default
}));

import ProgressToolsSection from './ProgressToolsSection.svelte';

beforeEach(() => {
	mocks.replaceState.mockReset();
	mocks.state.isAnonymous = false;
});
afterEach(() => cleanup());

const abertos = () => screen.queryAllByTestId('modal-aberto');

describe('ProgressToolsSection aberto pelo menu (?mudanca=1)', () => {
	it('abre o seletor de mudança de curso e tira o parâmetro da URL', () => {
		mocks.url = new URL('http://localhost/meu-fluxograma?mudanca=1&x=2');
		render(ProgressToolsSection);
		expect(abertos()).toHaveLength(1);
		const [url] = mocks.replaceState.mock.calls[0];
		expect(String(url)).toBe('http://localhost/meu-fluxograma?x=2');
	});

	it('sem o parâmetro não abre nada nem mexe na URL', () => {
		mocks.url = new URL('http://localhost/meu-fluxograma');
		render(ProgressToolsSection);
		expect(abertos()).toHaveLength(0);
		expect(mocks.replaceState).not.toHaveBeenCalled();
	});

	it('guarda: sem login o seletor não abre, mas o parâmetro sai da URL', () => {
		mocks.state.isAnonymous = true;
		mocks.url = new URL('http://localhost/meu-fluxograma?mudanca=1');
		render(ProgressToolsSection);
		expect(abertos()).toHaveLength(0);
		expect(mocks.replaceState).toHaveBeenCalledTimes(1);
	});
});
