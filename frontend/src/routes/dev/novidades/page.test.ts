import { describe, it, expect, vi, afterEach } from 'vitest';
import { load, ssr } from './+page';

afterEach(() => vi.unstubAllEnvs());

/** Prévia do modal de novidades: rota só de desenvolvimento. */
describe('/dev/novidades', () => {
	it('abre em dev, sem SSR', () => {
		vi.stubEnv('DEV', true);
		expect(ssr).toBe(false);
		expect(load()).toEqual({});
	});

	it('responde 404 fora de dev', () => {
		vi.stubEnv('DEV', false);
		expect(() => load()).toThrowError(expect.objectContaining({ status: 404 }));
	});
});
