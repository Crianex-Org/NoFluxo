import { afterEach, describe, expect, it, vi } from 'vitest';

const { listarNotificacoes } = vi.hoisted(() => ({
	listarNotificacoes: vi.fn(async () => ({ items: [], totalNaoLidas: 0 }))
}));
vi.mock('$lib/services/vaga-notificacao.service', () => ({
	vagaNotificacaoService: { listarNotificacoes }
}));

import { assinarNotificacoes } from './notificacoes';

afterEach(() => vi.useRealTimers());

describe('assinarNotificacoes', () => {
	it('compartilha um polling entre os dois sinos e para quando ambos saem', async () => {
		vi.useFakeTimers();
		const sairDesktop = assinarNotificacoes(1000);
		const sairMobile = assinarNotificacoes(1000);
		await vi.advanceTimersByTimeAsync(1000);
		expect(listarNotificacoes).toHaveBeenCalledTimes(2);

		sairDesktop();
		await vi.advanceTimersByTimeAsync(1000);
		expect(listarNotificacoes).toHaveBeenCalledTimes(3);

		sairMobile();
		await vi.advanceTimersByTimeAsync(5000);
		expect(listarNotificacoes).toHaveBeenCalledTimes(3);
	});
});
