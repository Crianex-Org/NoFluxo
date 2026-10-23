/**
 * Simulação do IRA: o aluno escolhe menções (para o histórico, o semestre em
 * curso e os semestres do plano de formatura) e vê o IRA resultante. Só
 * montagem de dados — o cálculo fica em `ira-simulador.ts`.
 */
import type { DadosFluxogramaUser } from '$lib/types/user';
import type { MateriaModel } from '$lib/types/materia';
import type { SemestrePlano } from '$lib/types/plano-formatura';
import {
	normalizarMencao,
	proximoPeriodo,
	type HistoricoIra,
	type MencaoIra,
	type RegistroIra
} from './ira-simulador';

export type TipoGrupoSimulacao = 'historico' | 'em_curso' | 'plano';

export interface LinhaSimulacao {
	/** Chave estável da linha nas escolhas do aluno. */
	chave: string;
	codigo: string;
	nome: string;
	creditos: number;
	/** Menção real (histórico); `null` para o que ainda não foi cursado. */
	mencaoOriginal: MencaoIra | null;
}

export interface GrupoSimulacao {
	tipo: TipoGrupoSimulacao;
	periodo: string;
	linhas: LinhaSimulacao[];
}

/** Escolhas do aluno por chave; '' = "sem menção" (a linha não entra no IRA). */
export type EscolhasIra = Record<string, MencaoIra | ''>;

/** Menção efetiva da linha: a escolha do aluno, senão a original. */
export function mencaoEfetiva(linha: LinhaSimulacao, escolhas: EscolhasIra): MencaoIra | null {
	if (linha.chave in escolhas) return escolhas[linha.chave] || null;
	return linha.mencaoOriginal;
}

/**
 * Há alguma escolha que ainda vale? Escolhas de linhas que não existem mais
 * (disciplina que ganhou menção real num reenvio, por exemplo) não contam.
 */
export function temEscolhaAplicavel(grupos: GrupoSimulacao[], escolhas: EscolhasIra): boolean {
	return grupos.some((g) => g.linhas.some((l) => l.chave in escolhas));
}

/** Registros que entram no IRA, já com as escolhas aplicadas. */
export function registrosSimulados(grupos: GrupoSimulacao[], escolhas: EscolhasIra): RegistroIra[] {
	const out: RegistroIra[] = [];
	for (const g of grupos) {
		for (const l of g.linhas) {
			const mencao = mencaoEfetiva(l, escolhas);
			if (!mencao) continue;
			out.push({ codigo: l.codigo, nome: l.nome, mencao, creditos: l.creditos, anoPeriodo: g.periodo });
		}
	}
	return out;
}

/**
 * Histórico para o IRA. Uploads novos trazem `historicoIra` (todas as
 * tentativas); os antigos só têm as linhas consolidadas, sem as reprovações
 * superadas — o IRA recalculado pode divergir do oficial (`aproximado`).
 */
export function historicoParaIra(
	dados: DadosFluxogramaUser | null | undefined,
	materiasDoCurso: MateriaModel[] = []
): { historico: HistoricoIra; aproximado: boolean } {
	if (dados?.historicoIra) return { historico: dados.historicoIra, aproximado: false };

	const creditosPorCodigo = new Map(
		materiasDoCurso.map((m) => [m.codigoMateria.trim().toUpperCase(), m.creditos])
	);
	const registros: RegistroIra[] = [];
	for (const sem of dados?.dadosFluxograma ?? []) {
		for (const m of sem) {
			const st = String(m.status ?? '').toUpperCase();
			if (st === 'CUMP' || st === 'DISP' || st === 'REPF' || m.isManual) continue;
			const mencao = normalizarMencao(m.mencao);
			const periodo = String(m.anoPeriodo ?? '').trim();
			if (!mencao || !/^\d{4}\.\d$/.test(periodo)) continue;
			const codigo = m.codigoMateria.trim().toUpperCase();
			const creditos = creditosPorCodigo.get(codigo) ?? m.creditos ?? 0;
			registros.push({ codigo, nome: m.nomeMateria ?? null, mencao, creditos, anoPeriodo: periodo });
		}
	}
	const periodos = registros.map((r) => r.anoPeriodo!).sort();
	return { historico: { primeiroPeriodo: periodos[0] ?? null, registros }, aproximado: true };
}

/** Agrupa o histórico por período, em ordem cronológica. */
export function gruposDoHistorico(historico: HistoricoIra): GrupoSimulacao[] {
	const porPeriodo = new Map<string, LinhaSimulacao[]>();
	// Chave = período + código + ocorrência: não depende da ordem da lista, então
	// reenviar o histórico não troca a menção simulada de uma disciplina para outra.
	const ocorrencias = new Map<string, number>();
	historico.registros.forEach((r) => {
		const periodo = r.anoPeriodo ?? '';
		const base = `h:${periodo}:${r.codigo}`;
		const n = ocorrencias.get(base) ?? 0;
		ocorrencias.set(base, n + 1);
		if (!porPeriodo.has(periodo)) porPeriodo.set(periodo, []);
		porPeriodo.get(periodo)!.push({
			chave: `${base}:${n}`,
			codigo: r.codigo,
			nome: r.nome ?? r.codigo,
			creditos: r.creditos,
			mencaoOriginal: normalizarMencao(r.mencao)
		});
	});
	return [...porPeriodo.entries()]
		.sort(([a], [b]) => a.localeCompare(b))
		.map(([periodo, linhas]) => ({ tipo: 'historico' as const, periodo, linhas }));
}

/** Grupo do semestre em curso (matérias MATR, ainda sem menção). */
export function grupoEmCurso(
	periodo: string,
	materias: { codigo: string; nome?: string | null; creditos: number }[]
): GrupoSimulacao {
	return {
		tipo: 'em_curso',
		periodo,
		linhas: materias.map((m) => ({
			chave: `m:${m.codigo.trim().toUpperCase()}`,
			codigo: m.codigo.trim().toUpperCase(),
			nome: m.nome?.trim() || m.codigo,
			creditos: m.creditos,
			mencaoOriginal: null
		}))
	};
}

/**
 * Grupos dos semestres do plano. O período vem do próprio plano; sem ele,
 * segue a sequência a partir de `periodoAnterior` (último período antes do plano).
 * Slots de optativa/complementar entram pela carga horária (ch / 15 créditos).
 */
export function gruposDoPlano(plano: SemestrePlano[], periodoAnterior: string | null): GrupoSimulacao[] {
	const out: GrupoSimulacao[] = [];
	let anterior = periodoAnterior;
	for (const sem of plano) {
		const periodo = sem.semestre?.trim() || (anterior ? proximoPeriodo(anterior) : '');
		if (!periodo) continue;
		anterior = periodo;
		out.push({
			tipo: 'plano',
			periodo,
			linhas: sem.materias.map((item, i) =>
				'codigo' in item
					? {
							chave: `p:${periodo}:${item.codigo.trim().toUpperCase()}`,
							codigo: item.codigo.trim().toUpperCase(),
							nome: item.nome || item.codigo,
							creditos: item.creditos,
							mencaoOriginal: null
						}
					: {
							chave: `p:${periodo}:slot${i}`,
							codigo: item.tipo === 'optativa_slot' ? 'OPTATIVA' : 'COMPLEMENTAR',
							nome: item.descricao || (item.tipo === 'optativa_slot' ? 'Optativa' : 'Complementar'),
							creditos: Math.round(item.ch / 15),
							mencaoOriginal: null
						}
			)
		});
	}
	return out;
}
