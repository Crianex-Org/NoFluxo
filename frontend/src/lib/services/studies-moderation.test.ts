import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('$env/dynamic/public', () => ({ env: { PUBLIC_STUDIES_API_URL: 'https://api.test' } }));
let session: { access_token: string } | null = { access_token: 'tok' };
vi.mock('$lib/supabase/client', () => ({
	createSupabaseBrowserClient: () => ({ auth: { getSession: async () => ({ data: { session } }) } })
}));

import {
	moderationApi,
	moderationErrorMessage,
	sortModerationQueue,
	studyAdmin
} from './studies-admin.service';

const fetchMock = vi.fn();
function reply(status: number, body: unknown) {
	fetchMock.mockResolvedValueOnce({ ok: status < 400, status, json: async () => body });
}

beforeEach(() => {
	session = { access_token: 'tok' };
	vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
	fetchMock.mockReset();
	vi.unstubAllGlobals();
});

describe('studyModeration: URLs, métodos e corpos', () => {
	it('GET da fila com Bearer, sem corpo', async () => {
		reply(200, { items: [], pending: 0, held: 0 });
		await moderationApi.queue('pending');
		const [url, init] = fetchMock.mock.calls[0];
		expect(url).toBe('https://api.test/studies/moderation/reports?state=pending');
		expect(init.method).toBe('GET');
		expect(init.headers.Authorization).toBe('Bearer tok');
		expect(init.body).toBeUndefined();
	});
	it('state=all', async () => {
		reply(200, { items: [], pending: 0, held: 0 });
		await moderationApi.queue('all');
		expect(fetchMock.mock.calls[0][0]).toBe('https://api.test/studies/moderation/reports?state=all');
	});
	it('decidir: POST /:id {status}', async () => {
		reply(200, { accepted: true });
		await moderationApi.decide('c1', 'hidden');
		const [url, init] = fetchMock.mock.calls[0];
		expect(url).toBe('https://api.test/studies/moderation/c1');
		expect(init.method).toBe('POST');
		expect(init.headers['Content-Type']).toBe('application/json');
		expect(JSON.parse(init.body)).toEqual({ status: 'hidden' });
	});
	it('suspender autor: POST /:id/suspend-author {reason}', async () => {
		reply(200, { accepted: true });
		await moderationApi.suspendAuthor('c1', 'assédio');
		const [url, init] = fetchMock.mock.calls[0];
		expect(url).toBe('https://api.test/studies/moderation/c1/suspend-author');
		expect(init.method).toBe('POST');
		expect(JSON.parse(init.body)).toEqual({ reason: 'assédio' });
	});
	it('suspensões: GET; encerrar: POST /suspensions/:id/lift', async () => {
		reply(200, { items: [] });
		await moderationApi.suspensions();
		expect(fetchMock.mock.calls[0][0]).toBe('https://api.test/studies/moderation/suspensions');
		expect(fetchMock.mock.calls[0][1].method).toBe('GET');
		reply(200, { accepted: true });
		await moderationApi.lift('s1');
		expect(fetchMock.mock.calls[1][0]).toBe('https://api.test/studies/moderation/suspensions/s1/lift');
		expect(fetchMock.mock.calls[1][1].method).toBe('POST');
	});
	it('não depende do prefixo /studies/admin', async () => {
		reply(200, []);
		await studyAdmin('/subjects');
		expect(fetchMock.mock.calls[0][0]).toBe('https://api.test/studies/admin/subjects');
	});
	it('sem sessão: LOGIN_REQUIRED, sem rede', async () => {
		session = null;
		await expect(moderationApi.queue()).rejects.toThrow('LOGIN_REQUIRED');
		expect(fetchMock).not.toHaveBeenCalled();
	});
});

describe('mapeamento de erros', () => {
	it.each(['SUPERADMIN_REQUIRED', 'COMMENT_ALREADY_DELETED', 'SUSPENSION_ALREADY_ACTIVE', 'COMMENT_BUSY'])(
		'%s chega ao texto do alerta',
		async (code) => {
			reply(409, { error: code });
			const err = await moderationApi.decide('c1', 'visible').catch((e) => e);
			expect(err.message).toBe(code);
			expect(moderationErrorMessage(err)).toContain(code);
		}
	);
	it('código desconhecido aparece como veio; sem corpo JSON vira erro genérico com status', async () => {
		expect(moderationErrorMessage(new Error('ALGO_NOVO'))).toBe('ALGO_NOVO');
		fetchMock.mockResolvedValueOnce({ ok: false, status: 404, json: async () => Promise.reject(new Error('x')) });
		const err = await studyAdmin('/subjects').catch((e) => e);
		expect(err.message).toBe('ADMIN_OPERATION_FAILED');
		expect(err.status).toBe(404);
	});
});

describe('sortModerationQueue', () => {
	const base = { body: '', reasons: {}, blocks: 0, reporters_suspended: 0, age_hours: 1 };
	it('held primeiro, depois o mais antigo', () => {
		const out = sortModerationQueue([
			{ ...base, id: 'a', status: 'visible', oldest_pending_at: '2026-10-19T10:00:00Z' },
			{ ...base, id: 'b', status: 'visible', oldest_pending_at: '2026-10-18T10:00:00Z' },
			{ ...base, id: 'c', status: 'held', oldest_pending_at: '2026-10-19T11:00:00Z' }
		]);
		expect(out.map((i) => i.id)).toEqual(['c', 'b', 'a']);
	});
});
