import { render } from 'svelte/server';
import { describe, expect, it } from 'vitest';
import ModerationQueue from './ModerationQueue.svelte';

const texto = (html: string) =>
	html.replace(/<!--[\s\S]*?-->/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
const item = (over: object) => ({
	id: 'x',
	body: 'texto',
	status: 'visible',
	reasons: { spoiler: 0, factual: 0, abuse: 0, spam: 0, other: 0 },
	blocks: 0,
	reporters_suspended: 0,
	oldest_pending_at: '2026-10-19T10:00:00Z',
	age_hours: 2,
	...over
});

describe('ModerationQueue', () => {
	it('contadores, motivos, bloqueios, denunciantes suspensos e ações', () => {
		const { body } = render(ModerationQueue, {
			props: {
				pending: 3,
				held: 1,
				suspensions: [],
				items: [
					item({
						id: 'a',
						body: 'comentário A',
						reasons: { spoiler: 2, factual: 0, abuse: 1, spam: 0, other: 0 },
						blocks: 4,
						reporters_suspended: 1
					})
				]
			}
		});
		const t = texto(body);
		expect(t).toContain('Pendentes: 3');
		expect(t).toContain('Em análise (held): 1');
		expect(t).toContain('spoiler: 2');
		expect(t).toContain('abuso: 1');
		expect(t).not.toContain('spam: 0');
		expect(t).toContain('Bloqueios: 4');
		expect(t).toContain('Denunciantes suspensos: 1');
		expect(t).toContain('há 2 h');
		for (const label of ['Manter visível', 'Ocultar', 'Suspender autor'])
			expect(t).toContain(label);
		expect(t).not.toContain('> 24 h');
	});

	it('selo "> 24 h" só acima de 24 horas', () => {
		const html = (age: number) =>
			render(ModerationQueue, {
				props: { pending: 1, held: 0, suspensions: [], items: [item({ age_hours: age })] }
			}).body;
		expect(html(30)).toContain('late');
		expect(texto(html(30))).toContain('> 24 h');
		expect(html(24)).not.toContain('late');
	});

	it('held aparece antes de visível, mesmo recebido depois', () => {
		const { body } = render(ModerationQueue, {
			props: {
				pending: 2,
				held: 1,
				suspensions: [],
				items: [
					item({ id: 'v', body: 'VISIVEL' }),
					item({ id: 'h', body: 'HELD', status: 'held', oldest_pending_at: '2026-10-19T12:00:00Z' })
				]
			}
		});
		expect(body.indexOf('HELD')).toBeGreaterThan(-1);
		expect(body.indexOf('HELD')).toBeLessThan(body.indexOf('VISIVEL'));
	});

	it('suspensões ativas com Encerrar; vazio mostra aviso', () => {
		const { body } = render(ModerationQueue, {
			props: {
				pending: 0,
				held: 0,
				items: [],
				suspensions: [
					{ id: 's1', created_at: '2026-10-19T09:00:00Z', reason: 'assédio reiterado', source_comment_id: 'c9' }
				]
			}
		});
		const t = texto(body);
		expect(t).toContain('Nenhum comentário pendente.');
		expect(t).toContain('assédio reiterado');
		expect(t).toContain('Encerrar');
		expect(
			texto(render(ModerationQueue, { props: { pending: 0, held: 0, items: [], suspensions: [] } }).body)
		).toContain('Nenhuma suspensão ativa.');
	});
});
