/**
 * Pede o efeito de "pensando" (desfoque e flutuação) na semana da grade enquanto algo a está mudando
 * (montagem automática, ação da Darcy). Só visual: a grade em si não muda.
 */
let ativo = $state(false);
let timer: ReturnType<typeof setTimeout> | undefined;

export const embaralhoStore = {
	get ativo() {
		return ativo;
	},
	/** Mantém o efeito por `ms`; um pedido novo reinicia a contagem. */
	pedir(ms = 1600): void {
		clearTimeout(timer);
		ativo = true;
		timer = setTimeout(() => (ativo = false), ms);
	}
};
