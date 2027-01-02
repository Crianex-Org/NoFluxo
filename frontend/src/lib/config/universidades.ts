/** Valores do enum `public.universidade` (DEC-UFRN-001). */
export type Universidade = 'unb' | 'ufrn';

export const UNIVERSIDADES: Record<Universidade, { sigla: string; nome: string; sigaaUrl: string }> = {
	unb: { sigla: 'UnB', nome: 'Universidade de Brasília', sigaaUrl: 'https://sig.unb.br/sigaa/' },
	ufrn: {
		sigla: 'UFRN',
		nome: 'Universidade Federal do Rio Grande do Norte',
		sigaaUrl: 'https://sigaa.ufrn.br/sigaa/'
	}
};

export function ehUniversidade(valor: unknown): valor is Universidade {
	return typeof valor === 'string' && Object.hasOwn(UNIVERSIDADES, valor);
}

/** Dados de exibição da universidade (`users.universidade`); valor ausente ou desconhecido vale a UnB. */
export function dadosUniversidade(valor: unknown): (typeof UNIVERSIDADES)[Universidade] {
	return UNIVERSIDADES[ehUniversidade(valor) ? valor : 'unb'];
}

/**
 * Universidades que o primeiro acesso oferece, na ordem de `PUBLIC_UNIVERSIDADES` ("unb,ufrn").
 * Sem a variável, ou só com valores desconhecidos, oferece só a UnB: a UFRN entra em produção
 * apenas quando o catálogo já separar as universidades (plano UFRN, PR7). Com uma só, o primeiro
 * acesso grava sem perguntar.
 */
export function universidadesDisponiveis(valor: string | undefined): Universidade[] {
	const lista = (valor ?? '')
		.split(',')
		.map((v) => v.trim().toLowerCase())
		.filter(ehUniversidade);
	return lista.length > 0 ? [...new Set(lista)] : ['unb'];
}
