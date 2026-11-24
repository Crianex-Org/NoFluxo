/**
 * Chat do Darcy × fatos do turno: o backend devolve o que as tools consultaram
 * (`fatos`); a store guarda na mensagem do assistente e reenvia no histórico,
 * para o modelo não "corrigir" a resposta anterior achando que não consultou.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

var mockChatAgente = vi.fn();
vi.mock('$lib/services/chat.service', () => ({
	chatService: { enviarMensagem: vi.fn() }
}));
vi.mock('$lib/services/assistente.service', () => {
	class AssistenteService {
		chatAgente = (...a: unknown[]) => mockChatAgente(...a);
	}
	return { AssistenteService };
});
vi.mock('$lib/stores/auth', () => ({
	authStore: {
		subscribe: (fn: (v: unknown) => void) => {
			fn({ user: null, isAuthenticated: false, isAnonymous: false, isLoading: false, error: null });
			return () => {};
		}
	}
}));
vi.mock('$lib/stores/fluxograma.store.svelte', () => ({
	fluxogramaStore: { state: { courseData: null }, completedCodes: new Set() }
}));
vi.mock('$lib/services/plano-formatura.service', () => ({
	planoFormaturaService: { loadPreferencias: vi.fn() }
}));

import { assistenteChatStore } from './assistente-chat.store.svelte';

const FATOS = [{ tool: 'buscar_materias_unb', args: '{"termos_busca":["IA"]}', resumo: '{"optativas_do_curso":[{"codigo":"CIC0287"}]}' }];

describe('assistenteChatStore × fatos do turno', () => {
	beforeEach(() => {
		mockChatAgente.mockReset();
		assistenteChatStore.reset();
	});

	it('guarda os fatos na resposta e os reenvia no turno seguinte', async () => {
		mockChatAgente.mockResolvedValueOnce({ reply: 'Recomendo CIC0287.', fatos: FATOS });
		await assistenteChatStore.enviarMensagem('optativas de IA');
		expect(assistenteChatStore.chatMessages.at(-1)).toEqual({
			role: 'assistant',
			content: 'Recomendo CIC0287.',
			fatos: FATOS
		});

		mockChatAgente.mockResolvedValueOnce({ reply: 'Adicionei.' });
		await assistenteChatStore.enviarMensagem('adiciona a primeira');
		const historicoEnviado = mockChatAgente.mock.calls[1][0];
		expect(historicoEnviado[1]).toEqual({ role: 'assistant', content: 'Recomendo CIC0287.', fatos: FATOS });
		// Resposta sem fatos não ganha o campo.
		expect(assistenteChatStore.chatMessages.at(-1)).toEqual({ role: 'assistant', content: 'Adicionei.' });
	});
});
