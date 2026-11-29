/** Valores do enum `public.universidade` (DEC-UFRN-001). */
export type Universidade = 'unb' | 'ufrn';

export const UNIVERSIDADES: Record<Universidade, { sigla: string; nome: string }> = {
	unb: { sigla: 'UnB', nome: 'Universidade de Brasília' },
	ufrn: { sigla: 'UFRN', nome: 'Universidade Federal do Rio Grande do Norte' }
};

export function ehUniversidade(valor: unknown): valor is Universidade {
	return typeof valor === 'string' && Object.hasOwn(UNIVERSIDADES, valor);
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
