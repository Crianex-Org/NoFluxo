/**
 * Mapa código → nome dos chips de matéria do chat da Darcy.
 *
 * As rotas de chat devolvem `nomes` com os códigos citados em cada resposta
 * (backend: services/chat/nomes_materias.ts). A mensagem guarda esses nomes e o
 * ChatPanel junta tudo ao mapa que a tela já tiver (ex.: matriz e plano no Plano
 * de Formatura). O mapa da tela vence em caso de conflito.
 */

export type NomesMaterias = Record<string, string>;

const norm = (codigo: string) => codigo.trim().toUpperCase();

export function juntarNomesMaterias(
	base: Map<string, string> | undefined,
	mensagens: ReadonlyArray<{ nomes?: NomesMaterias }>
): Map<string, string> {
	const mapa = new Map<string, string>();
	for (const m of mensagens) {
		for (const [codigo, nome] of Object.entries(m.nomes ?? {})) {
			if (typeof nome === 'string' && nome.trim()) mapa.set(norm(codigo), nome);
		}
	}
	for (const [codigo, nome] of base ?? []) mapa.set(norm(codigo), nome);
	return mapa;
}

/** Só o que é objeto código → texto entra na mensagem; o resto é descartado. */
export function lerNomes(valor: unknown): NomesMaterias | undefined {
	if (!valor || typeof valor !== 'object' || Array.isArray(valor)) return undefined;
	const nomes: NomesMaterias = {};
	for (const [codigo, nome] of Object.entries(valor as Record<string, unknown>)) {
		if (typeof nome === 'string' && nome.trim()) nomes[norm(codigo)] = nome;
	}
	return Object.keys(nomes).length > 0 ? nomes : undefined;
}

/** Histórico enviado ao backend sem os nomes (servem só à tela). */
export function semNomes<T extends { nomes?: NomesMaterias }>(mensagens: T[]): Omit<T, 'nomes'>[] {
	return mensagens.map(({ nomes: _nomes, ...resto }) => resto);
}
