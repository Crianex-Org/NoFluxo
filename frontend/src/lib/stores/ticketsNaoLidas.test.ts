import { describe, expect, it, vi } from 'vitest';
import { get } from 'svelte/store';

const { listMyTickets } = vi.hoisted(() => ({ listMyTickets: vi.fn() }));
vi.mock('$lib/services/ticket.service', () => ({ ticketService: { listMyTickets } }));

import { atualizarTicketsNaoLidas, ticketsComResposta, ticketsNaoLidas } from './ticketsNaoLidas';

describe('ticketsNaoLidas', () => {
	it('lista só chamados com resposta não lida e soma as mensagens', async () => {
		listMyTickets.mockResolvedValueOnce([
			{ id: 1, unread_count: 2 },
			{ id: 2, unread_count: 0 },
			{ id: 3, unread_count: 1 }
		]);
		await atualizarTicketsNaoLidas();
		expect(get(ticketsComResposta).map((t) => t.id)).toEqual([1, 3]);
		expect(get(ticketsNaoLidas)).toBe(3);
	});

	it('mantém o valor anterior quando a consulta falha', async () => {
		listMyTickets.mockRejectedValueOnce(new Error('rede'));
		await atualizarTicketsNaoLidas();
		expect(get(ticketsNaoLidas)).toBe(3);
	});
});
