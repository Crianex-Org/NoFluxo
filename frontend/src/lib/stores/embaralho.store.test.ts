import { afterEach, describe, expect, it, vi } from 'vitest';
import { embaralhoStore } from './embaralho.store.svelte';

afterEach(() => vi.useRealTimers());

describe('embaralhoStore', () => {
	it('fica ativo pelo tempo pedido e um pedido novo reinicia a contagem', () => {
		vi.useFakeTimers();
		embaralhoStore.pedir(1000);
		vi.advanceTimersByTime(800);
		embaralhoStore.pedir(1000);
		vi.advanceTimersByTime(800);
		expect(embaralhoStore.ativo).toBe(true);
		vi.advanceTimersByTime(200);
		expect(embaralhoStore.ativo).toBe(false);
	});
});
