import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('$env/static/public', () => ({ PUBLIC_API_URL: 'http://api.test' }));

const getSession = vi.fn();
vi.mock('$lib/services/auth.service', () => ({ authService: { getSession: () => getSession() } }));

import { _resetAnalytics, registrarAcesso } from './analytics.service';

const fetchMock = vi.fn();

beforeEach(() => {
	_resetAnalytics();
	fetchMock.mockReset().mockResolvedValue({ ok: true, status: 204 });
	getSession.mockReset().mockResolvedValue({ access_token: 'tok' });
	vi.stubGlobal('fetch', fetchMock);
	vi.stubGlobal('window', {});
});

afterEach(() => {
	vi.unstubAllGlobals();
});

describe('registrarAcesso', () => {
	it('manda só a rota normalizada, com o token e keepalive', async () => {
		await registrarAcesso('/meu-fluxograma/[courseName]');
		expect(fetchMock).toHaveBeenCalledTimes(1);
		const [url, init] = fetchMock.mock.calls[0];
		expect(url).toBe('http://api.test/analytics/acesso');
		expect(init.method).toBe('POST');
		expect(init.keepalive).toBe(true);
		expect(init.headers.Authorization).toBe('Bearer tok');
		expect(JSON.parse(init.body)).toEqual({ rota: '/meu-fluxograma/:courseName' });
	});

	it('sem sessão manda sem Authorization', async () => {
		getSession.mockResolvedValue(null);
		await registrarAcesso('/');
		expect(fetchMock.mock.calls[0][1].headers.Authorization).toBeUndefined();
	});

	it('mesma rota em sequência conta uma vez; voltar a ela depois conta de novo', async () => {
		await registrarAcesso('/(protected)/perfil');
		await registrarAcesso('/(protected)/perfil');
		await registrarAcesso('/disciplinas');
		await registrarAcesso('/(protected)/perfil');
		expect(fetchMock.mock.calls.map((c) => JSON.parse(c[1].body).rota)).toEqual([
			'/perfil',
			'/disciplinas',
			'/perfil'
		]);
	});

	it('não registra telas do admin', async () => {
		await registrarAcesso('/(protected)/admin/dashboard');
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it('voltar a uma tela depois de passar pelo admin conta de novo', async () => {
		await registrarAcesso('/(protected)/perfil');
		await registrarAcesso('/(protected)/admin/dashboard');
		await registrarAcesso('/(protected)/perfil');
		expect(fetchMock).toHaveBeenCalledTimes(2);
	});

	it('falha de rede não vira erro na tela', async () => {
		fetchMock.mockRejectedValue(new Error('offline'));
		await expect(registrarAcesso('/')).resolves.toBeUndefined();
	});

	it('fora do navegador não faz nada', async () => {
		vi.stubGlobal('window', undefined);
		await registrarAcesso('/');
		expect(fetchMock).not.toHaveBeenCalled();
	});
});
