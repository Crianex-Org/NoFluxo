import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import type { TicketMessage, TicketStatus } from '$lib/types/ticket';

const mocks = vi.hoisted(() => ({
	listMessages: vi.fn(),
	sendMessage: vi.fn(),
	toastError: vi.fn(),
	toastSuccess: vi.fn()
}));
vi.mock('$lib/services/ticket.service', () => ({
	ticketService: {
		getAuthUserId: async () => 'owner',
		listMessages: mocks.listMessages,
		sendMessage: mocks.sendMessage,
		markTicketRead: async () => {},
		subscribeToMessages: () => () => {}
	}
}));
vi.mock('$lib/utils/toast', () => ({
	toast: { error: mocks.toastError, success: mocks.toastSuccess }
}));
import TicketChat from './TicketChat.svelte';

const reply: TicketMessage = {
	id: 12,
	ticket_id: 1,
	author_id: 'support',
	author_role: 'tech',
	content: 'Tente atualizar a página.',
	created_at: '2026-12-11T12:00:00Z',
	author_name: 'Suporte'
};
const feedback = {
	...reply,
	id: 13,
	author_id: 'owner',
	author_role: 'user' as const,
	content: 'Minha avaliação'
};
const props = {
	ticketId: 1,
	ticketStatus: 'em_andamento' as TicketStatus,
	perspective: 'user' as const
};

beforeEach(() => {
	vi.clearAllMocks();
	mocks.listMessages.mockResolvedValue([reply]);
	mocks.sendMessage.mockImplementation(async (_id: number, content: string) => ({
		...feedback,
		content
	}));
});
afterEach(cleanup);

describe('TicketChat — confirmação de resolução', () => {
	it('envia a confirmação no histórico e mantém o composer disponível para o suporte encerrar', async () => {
		const onMessageSent = vi.fn();
		render(TicketChat, { ...props, onMessageSent });
		await fireEvent.click(await screen.findByRole('button', { name: 'Sim, resolveu' }));
		await waitFor(() =>
			expect(mocks.sendMessage).toHaveBeenCalledWith(1, 'Sim, resolveu minha dúvida ou problema.')
		);
		await screen.findByText('Sim, resolveu minha dúvida ou problema.');
		expect(onMessageSent).toHaveBeenCalled();
		expect(screen.getByRole('textbox')).toBeTruthy();
		expect(screen.queryByRole('button', { name: 'Sim, resolveu' })).toBeNull();
	});
	it('negativa mantém o chamado aberto e preserva o rascunho', async () => {
		const onMessageSent = vi.fn();
		render(TicketChat, { ...props, onMessageSent });
		await screen.findByRole('button', { name: 'Sim, resolveu' });
		const composer = screen.getByRole('textbox');
		await fireEvent.input(composer, { target: { value: 'Ainda aparece um erro.' } });
		await fireEvent.click(screen.getByRole('button', { name: 'Ainda preciso de ajuda' }));
		await waitFor(() => expect(onMessageSent).toHaveBeenCalled());
		expect(mocks.sendMessage).toHaveBeenCalledWith(
			1,
			'Ainda preciso de ajuda. Não foi resolvido.'
		);
		expect((composer as HTMLTextAreaElement).value).toBe('Ainda aparece um erro.');
		await waitFor(() => expect(document.activeElement).toBe(composer));
	});
	it('não oferece resposta rápida em chamado encerrado', async () => {
		render(TicketChat, { ...props, ticketStatus: 'resolvido' });
		await screen.findByText(reply.content);
		expect(screen.queryByRole('button', { name: 'Ainda preciso de ajuda' })).toBeNull();
		expect(screen.queryByRole('button', { name: 'Sim, resolveu' })).toBeNull();
		expect(mocks.sendMessage).not.toHaveBeenCalled();
		expect(screen.queryByRole('textbox')).toBeNull();
	});
	it('impede cliques duplicados e envio de mensagem durante a avaliação', async () => {
		let finish!: (value: unknown) => void;
		mocks.sendMessage.mockImplementation(
			() =>
				new Promise((resolve) => {
					finish = resolve;
				})
		);
		render(TicketChat, props);
		const yes = await screen.findByRole('button', { name: 'Sim, resolveu' });
		await fireEvent.click(yes);
		expect((yes as HTMLButtonElement).disabled).toBe(true);
		expect(
			(screen.getByRole('button', { name: 'Ainda preciso de ajuda' }) as HTMLButtonElement).disabled
		).toBe(true);
		expect((screen.getByRole('textbox') as HTMLTextAreaElement).disabled).toBe(true);
		await fireEvent.click(yes);
		expect(mocks.sendMessage).toHaveBeenCalledTimes(1);
		finish(feedback);
		await screen.findByText('Minha avaliação');
	});
	it('falha permite tentar novamente e não confirma nem encerra localmente', async () => {
		mocks.sendMessage.mockRejectedValue(new Error('Sem conexão'));
		const onMessageSent = vi.fn();
		render(TicketChat, { ...props, onMessageSent });
		await fireEvent.click(await screen.findByRole('button', { name: 'Sim, resolveu' }));
		await waitFor(() => expect(mocks.toastError).toHaveBeenCalledWith('Sem conexão'));
		expect(onMessageSent).toHaveBeenCalled();
		expect(mocks.toastSuccess).not.toHaveBeenCalled();
		expect(screen.queryByText('Minha avaliação')).toBeNull();
		expect(
			(screen.getByRole('button', { name: 'Sim, resolveu' }) as HTMLButtonElement).disabled
		).toBe(false);
	});
	it('não oferece avaliação na perspectiva do administrador', async () => {
		render(TicketChat, { ...props, perspective: 'admin' });
		await screen.findByText(reply.content);
		expect(screen.queryByRole('button', { name: 'Sim, resolveu' })).toBeNull();
	});
	it('não repete a pergunta depois que o usuário respondeu', async () => {
		mocks.listMessages.mockResolvedValue([reply, feedback]);
		render(TicketChat, props);
		await screen.findByText('Minha avaliação');
		expect(screen.queryByRole('button', { name: 'Sim, resolveu' })).toBeNull();
	});
	it('não aplica a confirmação a outro chamado aberto durante a gravação', async () => {
		let finish!: (value: unknown) => void;
		mocks.sendMessage.mockImplementation(
			() =>
				new Promise((resolve) => {
					finish = resolve;
				})
		);
		const onMessageSent = vi.fn();
		const view = render(TicketChat, { ...props, onMessageSent });
		await fireEvent.click(await screen.findByRole('button', { name: 'Sim, resolveu' }));
		mocks.listMessages.mockResolvedValue([
			{ ...reply, id: 22, ticket_id: 2, content: 'Resposta de outro chamado' }
		]);
		await view.rerender({ ...props, ticketId: 2, onMessageSent });
		await screen.findByText('Resposta de outro chamado');
		finish(feedback);
		await mocks.sendMessage.mock.results[0].value;
		expect(onMessageSent).not.toHaveBeenCalled();
		expect(mocks.toastSuccess).not.toHaveBeenCalled();
		expect(screen.queryByText('Minha avaliação')).toBeNull();
	});
});
