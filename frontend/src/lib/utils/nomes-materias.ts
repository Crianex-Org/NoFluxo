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

// ─── Nome repetido ao lado do chip ───────────────────────────────────────────
//
// O chip já mostra o nome com o código ao lado. Quando o modelo também escreve o
// nome ("ICE0006 - Formação em IA", "**DAP0079** – Introdução a Fotografia",
// "Cálculo 1 (MAT0025)"), ele aparecia duas vezes. Os atuadores do Montador pedem
// "código e nome" no texto, e o histórico precisa dos nomes, então a repetição é
// tirada só na exibição. Só sai o que bate com o nome do catálogo; um texto
// diferente fica.

/** Minúsculas, sem acento, um caractere por caractere (texto NFC). */
const dobrar = (s: string) =>
	s
		.normalize('NFD')
		.replace(/\p{M}/gu, '')
		.toLowerCase();

/** Blocos estruturados (cartão de turma, botão, montar grade): não mexer no texto deles. */
const BLOCO = /\[(?:TURMA|BOTAO|MONTAR_GRADE)\|[^\]]*\]/g;
const CODIGO_COM_NEGRITO = /(\*\*)?\b([A-Z]{3,4}\d{4})\b(\*\*)?/g;
const SEPARADOR = /^[ \t]*[-–—:][ \t]*/;
/** Onde termina o nome que o modelo escreveu depois do separador. */
const FIM_DO_NOME = /[;,\n()]|\*\*|[ \t][-–—][ \t]/;

/** Palavras que contam na comparação: sem "de", "e", "a"...; número sempre conta ("Cálculo 1"). */
function palavras(s: string): string[] {
	return dobrar(s)
		.split(/[^\p{L}\p{N}]+/u)
		.filter((p) => p.length > 2 || /\d/.test(p));
}

/**
 * O modelo às vezes encurta o nome ("Redes Neurais e Aprendizagem Profunda" para
 * "Redes Neurais Artificiais e Aprendizagem Profunda"). Conta como o mesmo nome se
 * ao menos 3/4 das palavras do trecho estão no nome do catálogo, e pelo menos 2
 * (ou todas, se o nome tem só uma).
 */
function pareceONome(trecho: string, nome: string): boolean {
	const doTrecho = palavras(trecho);
	const doNome = new Set(palavras(nome));
	if (doTrecho.length === 0 || doNome.size === 0) return false;
	const acertos = doTrecho.filter((p) => doNome.has(p)).length;
	return acertos / doTrecho.length >= 0.75 && acertos >= Math.min(2, doNome.size);
}

/** Quantos caracteres do começo de `resto` são o nome (0 = não é). */
function tamanhoDoNome(resto: string, nome: string): number {
	const alvo = dobrar(nome);
	const inicio = resto.slice(0, nome.length);
	if (dobrar(inicio) === alvo && !/[\p{L}\p{N}]/u.test(resto.charAt(nome.length))) return nome.length;
	const fim = resto.search(FIM_DO_NOME);
	const trecho = (fim < 0 ? resto : resto.slice(0, fim)).trimEnd();
	if (trecho.length < 3) return 0;
	// Nome ainda sendo digitado (animação) ou cortado no fim.
	if (alvo.startsWith(dobrar(trecho))) return trecho.length;
	if (pareceONome(trecho, nome)) return trecho.length;
	return 0;
}

function semNomeRepetidoNoTrecho(texto: string, nomes: Map<string, string>): string {
	let saida = '';
	let i = 0;
	for (const m of texto.matchAll(CODIGO_COM_NEGRITO)) {
		const inicio = m.index ?? 0;
		if (inicio < i) continue;
		const [inteiro, abre, codigo, fecha] = m;
		const nome = nomes.get(codigo);
		saida += texto.slice(i, inicio);
		i = inicio + inteiro.length;
		if (!nome) {
			saida += inteiro;
			continue;
		}

		// "Nome (CÓDIGO)" ou "**Nome** (CÓDIGO)": o nome fica antes.
		if (!abre && !fecha && /\(\s*$/.test(saida) && /^\s*\)/.test(texto.slice(i))) {
			const antes = saida.replace(/\(\s*$/, '').replace(/\s+$/, '');
			const semNegrito = antes.endsWith('**') ? antes.slice(0, -2) : antes;
			const candidato = semNegrito.slice(-nome.length);
			const anterior = semNegrito.charAt(semNegrito.length - nome.length - 1);
			if (dobrar(candidato) === dobrar(nome) && !/[\p{L}\p{N}]/u.test(anterior)) {
				let base = semNegrito.slice(0, -nome.length);
				if (antes.endsWith('**') && base.endsWith('**')) base = base.slice(0, -2);
				saida = base + codigo;
				i += (texto.slice(i).match(/^\s*\)/) ?? [''])[0].length;
				continue;
			}
		}

		// O nome fica depois: "CÓDIGO - Nome", "**CÓDIGO**: Nome", "**CÓDIGO - Nome**",
		// "**CÓDIGO** (Nome)" ou "**CÓDIGO** (Nome, com turma neste período)".
		const resto = texto.slice(i);
		let consumido = 0;
		let manter = '';
		const parentese = resto.match(/^[ \t]*\([ \t]*/);
		const sep = parentese ? null : resto.match(SEPARADOR);
		if (parentese) {
			const dentro = resto.slice(parentese[0].length);
			const tamanho = tamanhoDoNome(dentro, nome);
			if (tamanho > 0) {
				const depois = dentro.slice(tamanho);
				const fechaParentese = depois.match(/^[ \t]*\)/);
				const virgula = depois.match(/^[ \t]*[,;][ \t]*/);
				if (fechaParentese) consumido = parentese[0].length + tamanho + fechaParentese[0].length;
				else if (virgula) {
					// "(Nome, com turma)" → "(com turma)": o resto do parêntese fica.
					consumido = parentese[0].length + tamanho + virgula[0].length;
					manter = ' (';
				} else if (depois === '') consumido = parentese[0].length + tamanho; // digitando
			}
		} else if (sep) {
			const tamanho = tamanhoDoNome(resto.slice(sep[0].length), nome);
			if (tamanho > 0) consumido = sep[0].length + tamanho;
		}
		if (consumido > 0) {
			let fim = i + consumido;
			if (abre && !fecha) {
				// "**CÓDIGO - Nome**": o negrito fecha logo depois do nome e sai junto.
				// Se continua ("**CÓDIGO - Nome e mais**"), o trecho fica como está.
				if (!texto.startsWith('**', fim)) {
					saida += inteiro;
					continue;
				}
				fim += 2;
			}
			i = fim;
			// "**texto CÓDIGO** - Nome": mantém o fechamento do negrito que já abriu antes.
			saida += codigo + (fecha && !abre ? '**' : '') + manter;
			continue;
		}

		// "**CÓDIGO**" sozinho vira chip (o negrito escondia o código do chip).
		saida += abre && fecha ? codigo : inteiro;
	}
	return saida + texto.slice(i);
}

/** Texto para exibir: tira o nome que o modelo repetiu ao lado de um código com nome conhecido. */
export function semNomeRepetido(texto: string, nomes: Map<string, string>): string {
	if (nomes.size === 0) return texto;
	let saida = '';
	let i = 0;
	for (const bloco of texto.matchAll(BLOCO)) {
		const inicio = bloco.index ?? 0;
		saida += semNomeRepetidoNoTrecho(texto.slice(i, inicio), nomes) + bloco[0];
		i = inicio + bloco[0].length;
	}
	return saida + semNomeRepetidoNoTrecho(texto.slice(i), nomes);
}
