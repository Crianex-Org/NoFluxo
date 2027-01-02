import type { DadosFluxogramaUser, DadosMateria } from '$lib/types/user';

export interface ResumoDisciplinas {
	/** Disciplinas distintas concluídas (APR, CUMP ou DISP). */
	concluidas: number;
	/** Disciplinas distintas matriculadas (MATR) no período em curso. */
	cursando: number;
	/** Tentativas reprovadas (REP, REPF, REPMF…), cada uma conta. */
	reprovacoes: number;
	/**
	 * Período "AAAA.P" das matrículas em curso; null se não houver MATR com período
	 * (ou se a MATR mais recente for sobra de um período já superado no histórico).
	 */
	periodoEmCurso: string | null;
}

const CONCLUIDO = new Set(['APR', 'CUMP', 'DISP']);
const RE_PERIODO = /^(\d{4})\.(\d)$/;
/** Linha da seção "Componentes pendentes" do histórico, não uma matrícula. */
const TIPO_PENDENTE = 'DISCIPLINA PENDENTE';

interface Linha {
	codigo: string;
	/** Código da disciplina efetivamente cursada, quando casada por equivalência. */
	equivalente: string;
	status: string;
	periodo: string | null;
}

const norm = (v: unknown) => String(v ?? '').trim().toUpperCase();

/** Valor numérico ordenável de "AAAA.P"; null se o formato não for válido. */
function ordemPeriodo(p: string | null): number | null {
	const m = RE_PERIODO.exec(p ?? '');
	return m ? Number(m[1]) * 10 + Number(m[2]) : null;
}

function linhas(dados: DadosFluxogramaUser | null | undefined): Linha[] {
	const out: Linha[] = [];
	for (const nivel of dados?.dadosFluxograma ?? []) {
		for (const materia of (nivel ?? []) as (DadosMateria | null | undefined)[]) {
			if (!materia) continue;
			if (norm(materia.tipoDado) === TIPO_PENDENTE) continue;
			const codigo = norm(materia.codigoMateria);
			if (!codigo) continue;
			const periodo = String(materia.anoPeriodo ?? '').trim();
			out.push({
				codigo,
				equivalente: norm(materia.codigoEquivalente),
				status: norm(materia.status),
				periodo: ordemPeriodo(periodo) != null ? periodo : null
			});
		}
	}
	return out;
}

/** Códigos que identificam a linha: o da matriz e o da disciplina cursada (equivalente). */
const codigosDe = (l: Linha) => (l.equivalente && l.equivalente !== l.codigo ? [l.codigo, l.equivalente] : [l.codigo]);

/**
 * Contagem para a tela de perfil a partir do histórico persistido.
 *
 * Concluídas contam por código (o mesmo código pode aparecer em mais de um período,
 * ex.: reprovou e depois aprovou). Reprovações contam por tentativa. PLANEJADO é do
 * planejamento do aluno, não do histórico, e fica de fora.
 *
 * "Cursando" é só o período em curso: o mais recente (AAAA.P) entre as MATR.
 * MATR de período anterior (matrícula que ficou sem consolidação no SIGAA — o
 * parser guarda a MATR mais recente POR CÓDIGO, sem olhar o período global) e MATR
 * sem período (quando há MATR datada) não são matrícula atual; se um semestre regular posterior já
 * tem menção, nem a MATR mais recente é atual. A mesma disciplina sob dois códigos
 * (código da matriz e `codigoEquivalente`) conta uma vez. Linhas "Disciplina
 * Pendente" (seção de componentes pendentes, inclusive "Matriculado em
 * Equivalente") repetem a matrícula sob o código da matriz e ficam de fora.
 */
export function resumirDisciplinas(dados: DadosFluxogramaUser | null | undefined): ResumoDisciplinas {
	const todas = linhas(dados);
	const concluidas = new Set<string>();
	let reprovacoes = 0;

	for (const l of todas) {
		if (CONCLUIDO.has(l.status)) concluidas.add(l.codigo);
		else if (l.status.startsWith('REP')) reprovacoes++;
	}

	// MATR sem período só conta quando não há nenhuma MATR datada (dado
	// legado/mínimo) — mesma regra de `parseFluxograma` no backend, para o perfil
	// e o plano de formatura enxergarem as mesmas matrículas.
	const todasMatr = todas.filter((l) => l.status === 'MATR');
	const datadas = todasMatr.filter((l) => l.periodo != null);
	const matr = datadas.length > 0 ? datadas : todasMatr;
	let atual: number | null = null;
	let periodoEmCurso: string | null = null;
	for (const l of datadas) {
		const o = ordemPeriodo(l.periodo)!;
		if (atual == null || o > atual) {
			atual = o;
			periodoEmCurso = l.periodo;
		}
	}

	// Se um semestre regular POSTERIOR já tem menção (APR/REP*), até a MATR mais
	// recente é sobra sem consolidação — não há matrícula em curso. Só .1/.2 servem
	// de prova: o inverno (.3, em julho) vem antes do .2 do mesmo ano.
	if (atual != null) {
		const posterior = todas.some((l) => {
			const o = ordemPeriodo(l.periodo);
			const regular = o != null && (o % 10 === 1 || o % 10 === 2);
			return regular && o! > atual! && (l.status === 'APR' || l.status.startsWith('REP'));
		});
		if (posterior) {
			atual = null;
			periodoEmCurso = null;
		}
	}

	// Quem já concluiu a disciplina (por qualquer um dos códigos dela) não está
	// "cursando" a mesma. Exceção: aprovação datada de período ANTERIOR ao em curso
	// é disciplina repetível (extensão) cursada de novo agora — essa é matrícula real.
	const concluidoBloqueia = new Set<string>();
	for (const l of todas) {
		if (!CONCLUIDO.has(l.status)) continue;
		const o = ordemPeriodo(l.periodo);
		if (o != null && atual != null && o < atual) continue;
		for (const c of codigosDe(l)) concluidoBloqueia.add(c);
	}

	// Componentes conexos por código: X (matriz) e Y (equivalente cursada) são a
	// mesma matrícula, venha ela como uma linha X/Y, como Y solta ou como X solta.
	const pai = new Map<string, string>();
	const raiz = (c: string): string => {
		let r = c;
		while (pai.get(r) !== r) r = pai.get(r)!;
		pai.set(c, r);
		return r;
	};
	const unir = (a: string, b: string) => {
		for (const c of [a, b]) if (!pai.has(c)) pai.set(c, c);
		const ra = raiz(a);
		const rb = raiz(b);
		if (ra !== rb) pai.set(rb, ra);
	};

	for (const l of matr) {
		if (ordemPeriodo(l.periodo) !== atual) continue;
		const cs = codigosDe(l);
		if (cs.some((c) => concluidoBloqueia.has(c))) continue;
		unir(cs[0], cs[cs.length - 1]);
	}
	const cursando = new Set([...pai.keys()].map(raiz)).size;

	return { concluidas: concluidas.size, cursando, reprovacoes, periodoEmCurso };
}

/**
 * Códigos (maiúsculos, únicos, ordenados) com alguma reprovação (REP*) e sem
 * aprovação (APR/CUMP/DISP) do mesmo código — nem como `codigoEquivalente` de uma
 * entrada concluída.
 */
export function reprovacoesPendentes(dados: DadosFluxogramaUser | null | undefined): string[] {
	const todas = linhas(dados);
	const concluidos = new Set<string>();
	const reprovados = new Set<string>();
	for (const l of todas) {
		if (CONCLUIDO.has(l.status)) for (const c of codigosDe(l)) concluidos.add(c);
		else if (l.status.startsWith('REP')) reprovados.add(l.codigo);
	}
	return [...reprovados].filter((c) => !concluidos.has(c)).sort();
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
