/**
 * Simulação do IRA: o aluno escolhe menções (para o histórico, o semestre em
 * curso e os semestres do plano de formatura) e vê o IRA resultante. Só
 * montagem de dados — o cálculo fica em `ira-simulador.ts`.
 */
import type { DadosFluxogramaUser } from '$lib/types/user';
import type { MateriaModel } from '$lib/types/materia';
import type { SemestrePlano } from '$lib/types/plano-formatura';
import {
	calcularIra,
	iraAcumuladoPorPeriodo,
	MENCOES_IRA,
	normalizarMencao,
	PESO_MENCAO,
	proximoPeriodo,
	type HistoricoIra,
	type MencaoIra,
	type OpcoesIra,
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

/** Cenário automático para as menções que o aluno ainda não tem. */
export type CenarioIra = 'nenhum' | 'pessimista' | 'realista' | 'otimista';

export const CENARIOS_IRA: CenarioIra[] = ['pessimista', 'realista', 'otimista'];

const MENCAO_PESSIMISTA: MencaoIra = 'MM';
const MENCAO_OTIMISTA: MencaoIra = 'SS';
const MENCAO_REALISTA_PADRAO: MencaoIra = 'MS';

/** Complementares não recebem menção na UnB: ficam fora da simulação automática. */
function simulavel(linha: LinhaSimulacao): boolean {
	return linha.codigo !== 'COMPLEMENTAR';
}

/**
 * Menção "realista": a média das menções do próprio histórico, ponderada pelos
 * créditos, arredondada para a menção mais próxima (SS..II). Sem histórico, MS.
 */
export function mencaoRealista(grupos: GrupoSimulacao[]): MencaoIra {
	let soma = 0;
	let creditos = 0;
	for (const g of grupos) {
		if (g.tipo !== 'historico') continue;
		for (const l of g.linhas) {
			if (!l.mencaoOriginal || l.creditos <= 0) continue;
			soma += PESO_MENCAO[l.mencaoOriginal] * l.creditos;
			creditos += l.creditos;
		}
	}
	if (creditos === 0) return MENCAO_REALISTA_PADRAO;
	const peso = Math.min(5, Math.max(1, Math.round(soma / creditos)));
	return MENCOES_IRA.find((m) => PESO_MENCAO[m] === peso) ?? MENCAO_REALISTA_PADRAO;
}

/** Menção que o cenário aplica às disciplinas futuras; `null` em "nenhum". */
export function mencaoDoCenario(grupos: GrupoSimulacao[], cenario: CenarioIra): MencaoIra | null {
	if (cenario === 'pessimista') return MENCAO_PESSIMISTA;
	if (cenario === 'otimista') return MENCAO_OTIMISTA;
	if (cenario === 'realista') return mencaoRealista(grupos);
	return null;
}

/** Menção `mencao` em todas as disciplinas futuras simuláveis (semestre em curso e plano). */
function escolhasUniformes(grupos: GrupoSimulacao[], mencao: MencaoIra | null): EscolhasIra {
	const out: EscolhasIra = {};
	if (!mencao) return out;
	for (const g of grupos) {
		if (g.tipo === 'historico') continue;
		for (const l of g.linhas) if (simulavel(l)) out[l.chave] = mencao;
	}
	return out;
}

/** Escolhas que o cenário gera sozinho para as disciplinas futuras. */
export function escolhasDoCenario(grupos: GrupoSimulacao[], cenario: CenarioIra): EscolhasIra {
	return escolhasUniformes(grupos, mencaoDoCenario(grupos, cenario));
}

/** Cenário + ajustes manuais do aluno; o manual sempre prevalece. */
export function escolhasEfetivas(
	grupos: GrupoSimulacao[],
	cenario: CenarioIra,
	manuais: EscolhasIra
): EscolhasIra {
	return { ...escolhasDoCenario(grupos, cenario), ...manuais };
}

export interface PontoTrajetoria {
	periodo: string;
	tipo: TipoGrupoSimulacao;
	/** IRA acumulado ao fim do período. */
	ira: number;
	/** Variação em relação ao período anterior; `null` no primeiro ponto. */
	delta: number | null;
}

/**
 * IRA acumulado ao fim de cada período, sem buracos: período sem disciplina com
 * menção (só complementares, por exemplo) repete o IRA do anterior.
 */
export function trajetoriaIra(
	grupos: GrupoSimulacao[],
	escolhas: EscolhasIra,
	opcoes: OpcoesIra = {}
): PontoTrajetoria[] {
	const acumulado = iraAcumuladoPorPeriodo(registrosSimulados(grupos, escolhas), opcoes);
	const out: PontoTrajetoria[] = [];
	let anterior: number | null = null;
	for (const g of grupos) {
		const ira: number | null = acumulado.get(g.periodo) ?? anterior;
		if (ira == null) continue;
		out.push({ periodo: g.periodo, tipo: g.tipo, ira, delta: anterior == null ? null : ira - anterior });
		anterior = ira;
	}
	return out;
}

export interface ResultadoMeta {
	/** Menor menção que, tirada em todas as disciplinas futuras, atinge a meta. */
	mencao: MencaoIra | null;
	/** IRA que essa menção produz (ou, sem solução, o máximo possível com SS). */
	ira: number | null;
}

/**
 * Qual menção uniforme nas disciplinas futuras leva o IRA à meta? Considera o
 * histórico real e ignora cenário e ajustes manuais das linhas futuras.
 */
export function mencaoParaMeta(
	grupos: GrupoSimulacao[],
	meta: number,
	opcoes: OpcoesIra = {}
): ResultadoMeta {
	const crescentes = MENCOES_IRA.filter((m) => m !== 'SR').sort((a, b) => PESO_MENCAO[a] - PESO_MENCAO[b]);
	let melhor: number | null = null;
	for (const mencao of crescentes) {
		const r = calcularIra(registrosSimulados(grupos, escolhasUniformes(grupos, mencao)), opcoes);
		if (!r) return { mencao: null, ira: null };
		melhor = r.ira;
		// compara no que a UI mostra (2 casas): 4,1996 aparece como 4,2
		if (Math.round(r.ira * 100) >= Math.round(meta * 100)) return { mencao, ira: r.ira };
	}
	return { mencao: null, ira: melhor };
}
