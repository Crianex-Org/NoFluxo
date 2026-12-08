// Notificações do sino. A navbar monta um sino para desktop e outro para celular;
// o store compartilha os dados e mantém um único polling entre eles.
import { writable } from 'svelte/store';
import { vagaNotificacaoService } from '$lib/services/vaga-notificacao.service';
import type { Notificacao } from '$lib/types/notificacao';

export const notificacoes = writable<{ items: Notificacao[]; totalNaoLidas: number }>({
	items: [],
	totalNaoLidas: 0
});

let timer: ReturnType<typeof setInterval> | null = null;
let assinantes = 0;

export async function carregarNotificacoes(): Promise<void> {
	try {
		notificacoes.set(await vagaNotificacaoService.listarNotificacoes());
	} catch (error) {
		console.error('Erro ao carregar notificações:', error);
	}
}

/** Inicia o polling (se ainda não houver) e devolve a função que libera o assinante. */
export function assinarNotificacoes(intervalMs = 60_000): () => void {
	assinantes += 1;
	if (timer === null) {
		void carregarNotificacoes();
		timer = setInterval(() => void carregarNotificacoes(), intervalMs);
	}
	return () => {
		assinantes -= 1;
		if (assinantes === 0 && timer !== null) {
			clearInterval(timer);
			timer = null;
		}
	};
}
