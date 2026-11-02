import { describe, it, expect, vi, beforeEach } from 'vitest';
import { CHAT_ERRO_GENERICO_MSG } from '$lib/utils/ai-errors';

vi.mock('$lib/services/chat.service', () => ({
	chatService: { enviarMensagem: vi.fn(), limparSessao: vi.fn() }
}));
vi.mock('$lib/services/assistente.service', () => {
	class AssistenteService {
		chatAgente = vi.fn();
	}
	return { AssistenteService };
});
vi.mock('$lib/stores/auth', () => ({
	authStore: {
		subscribe: (fn: (v: unknown) => void) => {
			fn({ user: null, isAuthenticated: false, isAnonymous: true, isLoading: false, error: null });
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

import { chatService } from '$lib/services/chat.service';
import { assistenteChatStore, montadorChatStore } from './assistente-chat.store.svelte';

/** Resposta do backend que só chega quando o teste mandar (simula uma pergunta em andamento). */
function respostaPendente() {
	let resolver!: (valor: { reply: string }) => void;
	const promessa = new Promise<{ reply: string }>((resolve) => {
		resolver = resolve;
	});
	return { promessa, responder: (reply: string) => resolver({ reply }) };
}

/** Deixa o store com uma pergunta e a resposta dela, para os testes de reinício terem o que limpar. */
async function conversaComUmaTroca(store: typeof assistenteChatStore) {
	vi.mocked(chatService.enviarMensagem).mockResolvedValueOnce({ reply: 'Oi, aluno!' });
	await store.enviarMensagem('oi', { contexto: 'montador' });
}

describe('assistenteChatStore — nova conversa', () => {
	beforeEach(() => {
		vi.mocked(chatService.enviarMensagem).mockReset();
		assistenteChatStore.reset();
	});

	it('limpa o histórico e o erro', async () => {
		vi.mocked(chatService.enviarMensagem).mockResolvedValueOnce({ reply: 'Oi, aluno!' });
		await assistenteChatStore.enviarMensagem('oi', { contexto: 'montador' });
		expect(assistenteChatStore.chatMessages).toHaveLength(2);

		vi.mocked(chatService.enviarMensagem).mockRejectedValueOnce(new Error('Erro 500 ao chamar /chat/send'));
		await assistenteChatStore.enviarMensagem('e agora?', { contexto: 'montador' });
		expect(assistenteChatStore.error).toBe(CHAT_ERRO_GENERICO_MSG);

		await assistenteChatStore.novaConversa();

		expect(assistenteChatStore.chatMessages).toEqual([]);
		expect(assistenteChatStore.error).toBeNull();
	});

	it('destrava o campo quando o aluno reinicia com uma resposta em andamento', async () => {
		const pendente = respostaPendente();
		vi.mocked(chatService.enviarMensagem).mockReturnValueOnce(pendente.promessa);

		const envio = assistenteChatStore.enviarMensagem('quais optativas posso fazer?', {
			contexto: 'montador'
		});
		expect(assistenteChatStore.chatLoading).toBe(true);

		await assistenteChatStore.novaConversa();

		expect(assistenteChatStore.chatLoading).toBe(false);

		pendente.responder('resposta antiga');
		await envio;
	});

	it('não coloca na conversa nova a resposta da pergunta antiga que chegou atrasada', async () => {
		const pendente = respostaPendente();
		vi.mocked(chatService.enviarMensagem).mockReturnValueOnce(pendente.promessa);

		const envio = assistenteChatStore.enviarMensagem('quais optativas posso fazer?', {
			contexto: 'montador'
		});
		await assistenteChatStore.novaConversa();

		pendente.responder('resposta antiga');
		await envio;

		expect(assistenteChatStore.chatMessages).toEqual([]);
		expect(assistenteChatStore.chatLoading).toBe(false);
	});

	it('depois de reiniciar, a próxima pergunta é respondida normalmente', async () => {
		const pendente = respostaPendente();
		vi.mocked(chatService.enviarMensagem).mockReturnValueOnce(pendente.promessa);
		const envioAntigo = assistenteChatStore.enviarMensagem('pergunta antiga', {
			contexto: 'montador'
		});
		await assistenteChatStore.novaConversa();

		vi.mocked(chatService.enviarMensagem).mockResolvedValueOnce({ reply: 'resposta nova' });
		await assistenteChatStore.enviarMensagem('pergunta nova', { contexto: 'montador' });

		pendente.responder('resposta antiga');
		await envioAntigo;

		expect(assistenteChatStore.chatMessages).toEqual([
			{ role: 'user', content: 'pergunta nova' },
			{ role: 'assistant', content: 'resposta nova' }
		]);
	});
});

describe('nova conversa — sessão guardada no servidor', () => {
	beforeEach(() => {
		vi.mocked(chatService.enviarMensagem).mockReset();
		vi.mocked(chatService.limparSessao).mockReset();
		assistenteChatStore.reset();
		montadorChatStore.reset();
	});

	it('Montador: pede ao servidor para limpar a sessão e limpa o histórico local', async () => {
		vi.mocked(chatService.limparSessao).mockResolvedValueOnce(undefined);
		await conversaComUmaTroca(montadorChatStore);

		const reiniciou = await montadorChatStore.novaConversa();

		expect(chatService.limparSessao).toHaveBeenCalledTimes(1);
		expect(montadorChatStore.chatMessages).toEqual([]);
		expect(reiniciou).toBe(true);
	});

	it('aba Assistente: o backend é stateless, então só limpa o store e não chama o servidor', async () => {
		await conversaComUmaTroca(assistenteChatStore);

		const reiniciou = await assistenteChatStore.novaConversa();

		expect(chatService.limparSessao).not.toHaveBeenCalled();
		expect(assistenteChatStore.chatMessages).toEqual([]);
		expect(reiniciou).toBe(true);
	});

	it('Montador: se o servidor falhar, mantém o histórico e mostra o erro', async () => {
		await conversaComUmaTroca(montadorChatStore);
		vi.mocked(chatService.limparSessao).mockRejectedValueOnce(
			new Error('Erro 500 ao chamar /chat/limparSessao')
		);

		const reiniciou = await montadorChatStore.novaConversa();

		expect(reiniciou).toBe(false);
		expect(montadorChatStore.chatMessages).toHaveLength(2);
		expect(montadorChatStore.error).not.toBeNull();
	});
});
