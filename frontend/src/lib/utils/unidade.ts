import type { UnidadeAcademica } from '$lib/types/curso';

export interface UnidadeRow {
	id_unidade: number;
	nome: string;
	sigla: string | null;
	id_unidade_pai: number | null;
}

/** Faculdade ou instituto do curso: se o vínculo é um departamento, sobe um nível. */
export function resolverUnidade(
	idUnidade: unknown,
	porId: Map<number, UnidadeRow>
): UnidadeAcademica | null {
	const unidade = idUnidade == null ? undefined : porId.get(Number(idUnidade));
	if (!unidade) return null;
	const ehDepartamento = /^(DEPTO|DEPARTAMENTO)\b/i.test(unidade.nome);
	const pai =
		ehDepartamento && unidade.id_unidade_pai != null
			? porId.get(unidade.id_unidade_pai)
			: undefined;
	const { sigla, nome } = pai ?? unidade;
	return { sigla: sigla ?? '', nome };
}
