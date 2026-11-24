import { env } from '$env/dynamic/public';
import { createSupabaseBrowserClient } from '$lib/supabase/client';

async function studyRequest(prefix: string, path: string, body?: unknown, errorFallback = 'ADMIN_OPERATION_FAILED'): Promise<any> {
	const { data } = await createSupabaseBrowserClient().auth.getSession();
	if (!data.session) throw new Error('LOGIN_REQUIRED');
	const base = env.PUBLIC_STUDIES_API_URL;
	if (!base) throw new Error('STUDIES_API_NOT_CONFIGURED');
	const response = await fetch(base + prefix + path, {
		method: body === undefined ? 'GET' : 'POST',
		cache: 'no-store',
		headers: {
			Authorization: 'Bearer ' + data.session.access_token,
			...(body === undefined ? {} : { 'Content-Type': 'application/json' })
		},
		body: body === undefined ? undefined : JSON.stringify(body),
		signal: AbortSignal.timeout(15000)
	});
	const result = await response.json().catch(() => ({}));
	if (!response.ok) {
		const error = new Error(result?.error ?? errorFallback) as Error & { status?: number };
		error.status = response.status;
		throw error;
	}
	return result;
}

/** Painel editorial: /studies/admin/* (só existe com STUDY_ADMIN_ENABLED; em produção responde 404). */
export function studyAdmin(path: string, body?: unknown): Promise<any> {
	return studyRequest('/studies/admin', path, body);
}

/** Moderação de comentários: /studies/moderation/* (router da comunidade; não depende de STUDY_ADMIN_ENABLED). */
export function studyModeration(path: string, body?: unknown): Promise<any> {
	return studyRequest('/studies/moderation', path, body, 'MODERATION_OPERATION_FAILED');
}

export type ModerationItem = {
	id: string;
	body: string;
	status: string;
	subject_id?: string;
	item_id?: string;
	created_at?: string;
	reasons: Record<string, number>;
	blocks: number;
	reporters_suspended: number;
	oldest_pending_at: string | null;
	age_hours: number | null;
};
export type ModerationQueue = { items: ModerationItem[]; pending: number; held: number };
export type ModerationSuspension = { id: string; created_at: string; reason: string; source_comment_id: string | null };

export const moderationApi = {
	queue: (state: 'pending' | 'all' = 'pending'): Promise<ModerationQueue> =>
		studyModeration('/reports?state=' + state),
	decide: (id: string, status: 'visible' | 'hidden') => studyModeration('/' + encodeURIComponent(id), { status }),
	suspendAuthor: (id: string, reason: string) =>
		studyModeration('/' + encodeURIComponent(id) + '/suspend-author', { reason }),
	suspensions: (): Promise<{ items: ModerationSuspension[] }> => studyModeration('/suspensions'),
	lift: (id: string) => studyModeration('/suspensions/' + encodeURIComponent(id) + '/lift', {})
};

/** `held` primeiro; depois o pendente mais antigo (defensivo: o servidor já ordena assim). */
export function sortModerationQueue(items: ModerationItem[]): ModerationItem[] {
	const rank = (i: ModerationItem) => (i.status === 'held' ? 0 : 1);
	const time = (i: ModerationItem) => (i.oldest_pending_at ? Date.parse(i.oldest_pending_at) : Infinity);
	return [...items].sort((a, b) => rank(a) - rank(b) || time(a) - time(b));
}

const MODERATION_ERRORS: Record<string, string> = {
	SUPERADMIN_REQUIRED: 'SUPERADMIN_REQUIRED: apenas superadmin pode moderar comentários.',
	COMMENT_ALREADY_DELETED: 'COMMENT_ALREADY_DELETED: o autor já apagou este comentário.',
	SUSPENSION_ALREADY_ACTIVE: 'SUSPENSION_ALREADY_ACTIVE: este autor já está suspenso.',
	COMMENT_BUSY: 'COMMENT_BUSY: o comentário está sendo processado; tente de novo em instantes.',
	NOT_FOUND: 'NOT_FOUND: item não encontrado (talvez já tenha sido tratado).',
	INVALID_REQUEST: 'INVALID_REQUEST: pedido inválido.',
	LOGIN_REQUIRED: 'LOGIN_REQUIRED: entre novamente.'
};

/** Mostra o código do servidor de forma direta; códigos desconhecidos aparecem como vieram. */
export function moderationErrorMessage(e: unknown): string {
	const code = e instanceof Error ? e.message : '';
	if (!code) return 'Falha na operação de moderação.';
	return MODERATION_ERRORS[code] ?? code;
}
