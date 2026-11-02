// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/svelte';
import axe from 'axe-core';

vi.mock('$lib/stores/auth', () => ({
	authStore: {
		subscribe: (fn: (v: unknown) => void) => {
			fn({ user: null, isAuthenticated: false, isAnonymous: true, isLoading: false, error: null });
			return () => {};
		}
	}
}));
vi.mock('$lib/stores/darcy-cota.store.svelte', () => ({
	darcyCotaStore: { bloqueio: null, cota: null, carregar: vi.fn(), abrirLogin: vi.fn() }
}));

import ChatPanel from './ChatPanel.svelte';

// Contraste de cor é medido no navegador real pelo Playwright; no jsdom não há layout.
const WCAG_AA = {
	runOnly: { type: 'tag' as const, values: ['wcag2a', 'wcag2aa', 'wcag22aa'] },
	rules: { 'color-contrast': { enabled: false } }
};

const conversa = [
	{ role: 'user' as const, content: 'quais optativas posso fazer?' },
	{ role: 'assistant' as const, content: 'Posso te ajudar com isso.' }
];

function montar(props: { messages?: typeof conversa; onNovaConversa?: () => void }) {
	return render(ChatPanel, {
		props: { messages: conversa, onSend: vi.fn(), controleDeUso: false, ...props }
	});
}

afterEach(() => cleanup());

describe('ChatPanel — botão "Nova conversa"', () => {
	it('não aparece quando a conversa está vazia', () => {
		montar({ messages: [], onNovaConversa: vi.fn() });

		expect(screen.queryByRole('button', { name: /nova conversa/i })).toBeNull();
	});

	it('não aparece quando a tela não passa onNovaConversa', () => {
		montar({});

		expect(screen.queryByRole('button', { name: /nova conversa/i })).toBeNull();
	});

	it('aparece com nome acessível quando já existem mensagens', () => {
		montar({ onNovaConversa: vi.fn() });

		expect(screen.getByRole('button', { name: 'Nova conversa' })).toBeTruthy();
	});

	it('é um botão nativo que recebe foco pelo teclado', () => {
		montar({ onNovaConversa: vi.fn() });

		const botao = screen.getByRole('button', { name: 'Nova conversa' });
		botao.focus();

		expect(botao.tagName).toBe('BUTTON');
		expect(botao.getAttribute('type')).toBe('button');
		expect(document.activeElement).toBe(botao);
	});

	it('o primeiro clique pede confirmação e não reinicia a conversa', async () => {
		const onNovaConversa = vi.fn();
		montar({ onNovaConversa });

		await fireEvent.click(screen.getByRole('button', { name: 'Nova conversa' }));

		expect(onNovaConversa).not.toHaveBeenCalled();
		expect(screen.getByRole('button', { name: /confirmar/i })).toBeTruthy();
	});

	it('o segundo clique confirma, chama onNovaConversa uma vez e volta ao rótulo normal', async () => {
		const onNovaConversa = vi.fn();
		montar({ onNovaConversa });

		await fireEvent.click(screen.getByRole('button', { name: 'Nova conversa' }));
		await fireEvent.click(screen.getByRole('button', { name: /confirmar/i }));

		expect(onNovaConversa).toHaveBeenCalledTimes(1);
		expect(screen.getByRole('button', { name: 'Nova conversa' })).toBeTruthy();
	});

	it('não tem violações WCAG 2 A/AA, nem pedindo a confirmação', async () => {
		montar({ onNovaConversa: vi.fn() });
		const botao = screen.getByRole('button', { name: 'Nova conversa' });

		const normal = await axe.run(botao, WCAG_AA);
		await fireEvent.click(botao);
		const confirmando = await axe.run(botao, WCAG_AA);

		expect(normal.violations).toEqual([]);
		expect(confirmando.violations).toEqual([]);
	});
});
