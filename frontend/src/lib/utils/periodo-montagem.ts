/**
 * Para qual período o montador está gerando a grade — o que o painel "Gerar
 * grade", o botão e o aviso de sucesso mostram ao aluno.
 *
 * "Este semestre" (`incluirCursando`) é sempre o vigente. "Próximo semestre" é o
 * seguinte mesmo quando a oferta dele ainda não saiu (aí as turmas são uma
 * estimativa com as do vigente, e o painel avisa). Sem matrícula e sem oferta
 * nova, a pergunta "Para qual semestre?" nem aparece: a montagem é do vigente.
 */
export function periodoDaMontagem(opts: {
	incluirCursando: boolean;
	temCursando: boolean;
	periodoAtual: string | null;
	ofertaProximo: { periodo: string; temOferta: boolean } | null;
}): string | null {
	const { incluirCursando, temCursando, periodoAtual, ofertaProximo } = opts;
	const perguntaVisivel = temCursando || ofertaProximo?.temOferta === true;
	if (!perguntaVisivel || incluirCursando) return periodoAtual;
	return ofertaProximo?.periodo ?? periodoAtual;
}
