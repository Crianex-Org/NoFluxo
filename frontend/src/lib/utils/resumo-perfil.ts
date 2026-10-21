import type { DadosFluxogramaUser } from '$lib/types/user';

export interface ResumoDisciplinas {
	/** Disciplinas distintas concluídas (APR, CUMP ou DISP). */
	concluidas: number;
	/** Disciplinas distintas matriculadas no período (MATR). */
	cursando: number;
	/** Tentativas reprovadas (REP, REPF, REPMF…), cada uma conta. */
	reprovacoes: number;
}

const CONCLUIDO = new Set(['APR', 'CUMP', 'DISP']);

/**
 * Contagem para a tela de perfil a partir do histórico persistido.
 *
 * Concluídas e cursando contam por código (o mesmo código pode aparecer em mais de
 * um período, ex.: reprovou e depois aprovou). Reprovações contam por tentativa.
 * PLANEJADO é do planejamento do aluno, não do histórico, e fica de fora.
 */
export function resumirDisciplinas(dados: DadosFluxogramaUser | null | undefined): ResumoDisciplinas {
	const concluidas = new Set<string>();
	const cursando = new Set<string>();
	let reprovacoes = 0;

	for (const nivel of dados?.dadosFluxograma ?? []) {
		for (const materia of nivel ?? []) {
			const codigo = String(materia?.codigoMateria ?? '').trim().toUpperCase();
			const status = String(materia?.status ?? '').trim().toUpperCase();
			if (!codigo) continue;
			if (CONCLUIDO.has(status)) concluidas.add(codigo);
			else if (status === 'MATR') cursando.add(codigo);
			else if (status.startsWith('REP')) reprovacoes++;
		}
	}

	// Quem já concluiu não está "cursando" a mesma disciplina.
	for (const c of concluidas) cursando.delete(c);

	return { concluidas: concluidas.size, cursando: cursando.size, reprovacoes };
}

/** Iniciais para o avatar: primeiro e último nome ("Ana Maria Souza" → "AS"). */
export function iniciais(nome: string | null | undefined): string {
	const partes = String(nome ?? '')
		.trim()
		.split(/\s+/)
		.filter(Boolean);
	if (partes.length === 0) return 'U';
	const primeira = partes[0].charAt(0);
	const ultima = partes.length > 1 ? partes[partes.length - 1].charAt(0) : '';
	return (primeira + ultima).toUpperCase();
}
