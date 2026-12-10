/**
 * Controle de Faltas — estado da tela /faltas.
 *
 * As disciplinas vêm do histórico (status MATR) e o horário de cada uma vem da
 * turma real da matrícula casada com a oferta do período (mesma regra do
 * Montador de Grade, `turmas-reais.ts`). Quando o casamento falha, o aluno
 * escolhe a turma na oferta ou digita o código de horário SIGAA.
 *
 * Os registros ficam no localStorage, por usuário e período. O cálculo é puro e
 * mora em `$lib/utils/faltas`.
 */
import { authStore } from '$lib/stores/auth';
import { fluxogramaStore } from '$lib/stores/fluxograma.store.svelte';
import { construirMateriasGrade } from '$lib/services/grade-pool.service';
import { getDatasDoPeriodo, getPeriodoAtivo } from '$lib/services/turmas.service';
import { isMateriaCurrent, type DadosFluxogramaUser } from '$lib/types/user';
import {
	encontrarTurmaReal,
	professoresReaisDoHistorico,
	turmasReaisDoHistorico
} from '$lib/utils/turmas-reais';
import {
	aulasPorDiaDoHorario,
	calcularSituacao,
	hojeISO,
	horarioValido,
	novoIdRegistro,
	type AulasPorDia,
	type PeriodoLetivo,
	type RegistroFalta,
	type SituacaoFaltas
} from '$lib/utils/faltas';

export interface TurmaOpcao {
	id: number;
	turma: string;
	horario: string | null;
	docente: string | null;
}

/** Disciplina em curso, já resolvida (nome, carga, turmas da oferta). */
export interface DisciplinaEmCurso {
	codigo: string;
	nome: string;
	creditos: number;
	cargaHoraria: number;
	/** Turma do histórico SIGAA (texto, ex.: "01"). */
	turmaHistorico: string | null;
	professorHistorico: string | null;
	/** id_turmas da oferta que casou com a matrícula real. */
	idTurmaReal: number | null;
	turmas: TurmaOpcao[];
}

/** O que o aluno guarda por disciplina. */
export interface DadosDisciplinaSalvos {
	registros: RegistroFalta[];
	/** Turma escolhida na oferta quando a real não casou (ou o aluno trocou). */
	idTurma?: number | null;
	/** Código SIGAA digitado à mão ("24M12"); vence a turma. */
	horarioManual?: string | null;
}

interface Salvo {
	v: 1;
	disciplinas: Record<string, DadosDisciplinaSalvos>;
}

export interface DisciplinaVisao extends DisciplinaEmCurso {
	salvos: DadosDisciplinaSalvos;
	/** Horário efetivo (manual > turma escolhida > turma real). */
	horario: string | null;
	origemHorario: 'manual' | 'turma-escolhida' | 'turma-real' | null;
	turmaEfetiva: TurmaOpcao | null;
	aulasPorDia: AulasPorDia;
	situacao: SituacaoFaltas;
}

export type EstadoCarga = 'idle' | 'carregando' | 'ok' | 'sem-historico' | 'sem-matricula' | 'erro';

const RE_PERIODO = /^\d{4}\.\d$/;

/** Chave do localStorage — por usuário e período; não mudar sem migrar. */
export function chaveFaltas(idUser: number | null | undefined, periodo: string | null): string | null {
	return idUser != null && periodo && RE_PERIODO.test(periodo) ? `nofluxo:faltas:${idUser}:${periodo}` : null;
}

function lerSalvo(chave: string | null): Salvo {
	const vazio: Salvo = { v: 1, disciplinas: {} };
	if (!chave || typeof localStorage === 'undefined') return vazio;
	try {
		const bruto = JSON.parse(localStorage.getItem(chave) ?? 'null');
		if (!bruto || typeof bruto !== 'object' || typeof bruto.disciplinas !== 'object') return vazio;
		const disciplinas: Record<string, DadosDisciplinaSalvos> = {};
		for (const [cod, d] of Object.entries(bruto.disciplinas as Record<string, unknown>)) {
			const dd = d as Partial<DadosDisciplinaSalvos> | null;
			if (!dd || typeof dd !== 'object') continue;
			const registros = Array.isArray(dd.registros)
				? dd.registros.filter(
						(r): r is RegistroFalta =>
							!!r &&
							typeof r.id === 'string' &&
							typeof r.data === 'string' &&
							/^\d{4}-\d{2}-\d{2}$/.test(r.data) &&
							Number.isInteger(r.aulas) &&
							r.aulas > 0
					)
				: [];
			disciplinas[cod] = {
				registros,
				idTurma: typeof dd.idTurma === 'number' ? dd.idTurma : null,
				horarioManual: typeof dd.horarioManual === 'string' ? dd.horarioManual : null
			};
		}
		return { v: 1, disciplinas };
	} catch {
		return vazio;
	}
}

function gravarSalvo(chave: string | null, salvo: Salvo): void {
	if (!chave || typeof localStorage === 'undefined') return;
	try {
		localStorage.setItem(chave, JSON.stringify(salvo));
	} catch {
		/* storage cheio/bloqueado: segue em memória */
	}
}

/** Matrículas (MATR) do histórico, sem repetição de código. */
export function matriculasDoHistorico(
	dados: DadosFluxogramaUser | null | undefined
): Array<{ codigo: string; nome: string | null; creditos: number | null; turma: string | null; professor: string | null; anoPeriodo: string | null }> {
	const vistos = new Map<string, ReturnType<typeof matriculasDoHistorico>[number]>();
	for (const sem of dados?.dadosFluxograma ?? []) {
		for (const dm of sem) {
			if (!isMateriaCurrent(dm)) continue;
			const codigo = dm.codigoMateria?.trim().toUpperCase();
			if (!codigo || vistos.has(codigo)) continue;
			vistos.set(codigo, {
				codigo,
				nome: dm.nomeMateria?.trim() || null,
				creditos: typeof dm.creditos === 'number' ? dm.creditos : null,
				turma: dm.turma?.trim() || null,
				professor: dm.professor?.trim() || null,
				anoPeriodo: dm.anoPeriodo?.trim() || null
			});
		}
	}
	return [...vistos.values()];
}

/** Período mais frequente entre as matrículas (o histórico pode misturar). */
function periodoDasMatriculas(mats: ReturnType<typeof matriculasDoHistorico>): string | null {
	const cont = new Map<string, number>();
	for (const m of mats) if (m.anoPeriodo) cont.set(m.anoPeriodo, (cont.get(m.anoPeriodo) ?? 0) + 1);
	let melhor: string | null = null;
	for (const [p, n] of cont) if (!melhor || n > cont.get(melhor)!) melhor = p;
	return melhor;
}

function createFaltasStore() {
	let estado = $state<EstadoCarga>('idle');
	let periodo = $state<string | null>(null);
	let periodoLetivo = $state<PeriodoLetivo | null>(null);
	let periodoHistorico = $state<string | null>(null);
	let disciplinas = $state<DisciplinaEmCurso[]>([]);
	let salvo = $state<Salvo>({ v: 1, disciplinas: {} });
	let selecionada = $state<string | null>(null);
	let hoje = $state(hojeISO());
	let chave = $state<string | null>(null);
	/** Descarta o resultado de um `carregar` que foi atropelado por outro. */
	let geracao = 0;

	function dadosDe(codigo: string): DadosDisciplinaSalvos {
		return salvo.disciplinas[codigo] ?? { registros: [] };
	}

	function atualizar(codigo: string, fn: (d: DadosDisciplinaSalvos) => DadosDisciplinaSalvos): void {
		const atual = dadosDe(codigo);
		salvo = { ...salvo, disciplinas: { ...salvo.disciplinas, [codigo]: fn({ ...atual, registros: [...atual.registros] }) } };
		gravarSalvo(chave, salvo);
	}

	const visoes = $derived.by((): DisciplinaVisao[] =>
		disciplinas.map((d) => {
			const s = dadosDe(d.codigo);
			const manual = s.horarioManual && horarioValido(s.horarioManual) ? s.horarioManual : null;
			const escolhida = s.idTurma != null ? (d.turmas.find((t) => t.id === s.idTurma) ?? null) : null;
			const real = d.idTurmaReal != null ? (d.turmas.find((t) => t.id === d.idTurmaReal) ?? null) : null;
			const turmaEfetiva = escolhida ?? real;
			const horarioTurma = turmaEfetiva?.horario && horarioValido(turmaEfetiva.horario) ? turmaEfetiva.horario : null;
			const horario = manual ?? horarioTurma;
			const origemHorario = manual
				? 'manual'
				: horarioTurma
					? escolhida
						? 'turma-escolhida'
						: 'turma-real'
					: null;
			const aulasPorDia = aulasPorDiaDoHorario(horario);
			return {
				...d,
				salvos: s,
				horario,
				origemHorario,
				turmaEfetiva,
				aulasPorDia,
				situacao: calcularSituacao({
					registros: s.registros,
					cargaHoraria: d.cargaHoraria,
					aulasPorDia,
					hoje,
					periodo: periodoLetivo
				})
			};
		})
	);

	return {
		get estado() {
			return estado;
		},
		get periodo() {
			return periodo;
		},
		get periodoLetivo() {
			return periodoLetivo;
		},
		get periodoHistorico() {
			return periodoHistorico;
		},
		get hoje() {
			return hoje;
		},
		get disciplinas() {
			return visoes;
		},
		get selecionada(): DisciplinaVisao | null {
			return visoes.find((v) => v.codigo === selecionada) ?? null;
		},
		/** Sem chave (sem período ou usuário) os registros não sobrevivem ao recarregar. */
		get salvaNoNavegador(): boolean {
			return chave !== null;
		},
		get emAtencao(): number {
			return visoes.filter((v) => v.situacao.nivel !== 'ok').length;
		},

		selecionar(codigo: string | null) {
			selecionada = codigo;
		},

		/** A aba pode ter ficado aberta depois da meia-noite. */
		atualizarHoje(): void {
			const agora = hojeISO();
			if (agora !== hoje) hoje = agora;
		},

		async carregar(): Promise<void> {
			const minha = ++geracao;
			// Store é singleton: troca de conta não pode herdar disciplinas nem a chave
			// do usuário anterior.
			disciplinas = [];
			salvo = { v: 1, disciplinas: {} };
			chave = null;
			periodo = null;
			periodoLetivo = null;
			estado = 'carregando';
			hoje = hojeISO();
			const user = authStore.getUser();
			const dados = user?.dadosFluxograma ?? null;
			if (!dados) {
				estado = 'sem-historico';
				return;
			}
			const mats = matriculasDoHistorico(dados);
			periodoHistorico = periodoDasMatriculas(mats);
			if (mats.length === 0) {
				estado = 'sem-matricula';
				return;
			}
			try {
				const ativo = await getPeriodoAtivo().catch(() => periodoHistorico);
				periodo = ativo ?? periodoHistorico;
				chave = chaveFaltas(user?.idUser, periodo);
				salvo = lerSalvo(chave);

				const curriculo = dados.matrizCurricular;
				const atual = fluxogramaStore.state.courseData;
				const mesmoCurso =
					atual != null && (atual.curriculoCompleto === curriculo || atual.matrizCurricular === curriculo);
				if (curriculo && !mesmoCurso) {
					await fluxogramaStore.loadCourseDataByCurriculoCompleto(curriculo).catch(() => undefined);
				}

				if (minha !== geracao) return;
				const [materias, datas] = await Promise.all([
					periodo
						? construirMateriasGrade(
								mats.map((m) => m.codigo),
								periodo
							).catch(() => [])
						: Promise.resolve([]),
					periodo ? getDatasDoPeriodo(periodo) : Promise.resolve(null)
				]);
				if (minha !== geracao) return;
				periodoLetivo = datas;

				const reais = periodo ? turmasReaisDoHistorico(dados, periodo) : new Map<string, string>();
				const profs = periodo ? professoresReaisDoHistorico(dados, periodo) : new Map<string, string>();
				const porCodigo = new Map(materias.map((m) => [m.codigo, m]));

				disciplinas = mats.map((mat): DisciplinaEmCurso => {
					const m = porCodigo.get(mat.codigo);
					const creditos = m?.creditos ?? mat.creditos ?? 0;
					return {
						codigo: mat.codigo,
						nome: m?.nome ?? mat.nome ?? mat.codigo,
						creditos,
						// 1 crédito = 15 h na UnB.
						cargaHoraria: creditos * 15,
						turmaHistorico: mat.turma,
						professorHistorico: mat.professor,
						idTurmaReal: m ? encontrarTurmaReal(m, reais, profs) : null,
						turmas: (m?.turmas ?? []).map(({ turma }) => ({
							id: turma.id_turmas,
							turma: turma.turma,
							horario: turma.horario,
							docente: turma.docente
						}))
					};
				});
				if (!selecionada || !disciplinas.some((d) => d.codigo === selecionada)) {
					selecionada = null;
				}
				estado = 'ok';
			} catch {
				if (minha === geracao) estado = 'erro';
			}
		},

		/** Registra uma falta; devolve o desfazer para o toast. */
		registrar(codigo: string, data: string, aulas: number, obs?: string): () => void {
			const id = novoIdRegistro();
			const registro: RegistroFalta = { id, data, aulas, ...(obs?.trim() ? { obs: obs.trim().slice(0, 140) } : {}) };
			atualizar(codigo, (d) => ({ ...d, registros: [...d.registros, registro].sort((a, b) => a.data.localeCompare(b.data)) }));
			return () => atualizar(codigo, (d) => ({ ...d, registros: d.registros.filter((r) => r.id !== id) }));
		},

		editar(codigo: string, id: string, mudanca: Partial<Omit<RegistroFalta, 'id'>>): void {
			atualizar(codigo, (d) => ({
				...d,
				registros: d.registros
					.map((r) => (r.id === id ? { ...r, ...mudanca } : r))
					.sort((a, b) => a.data.localeCompare(b.data))
			}));
		},

		/** Remove um registro (o mais recente se `id` omitido); devolve o desfazer. */
		remover(codigo: string, id?: string): { removido: RegistroFalta; desfazer: () => void } | null {
			const regs = dadosDe(codigo).registros;
			const alvo = id ? regs.find((r) => r.id === id) : regs[regs.length - 1];
			if (!alvo) return null;
			atualizar(codigo, (d) => ({ ...d, registros: d.registros.filter((r) => r.id !== alvo.id) }));
			return {
				removido: alvo,
				desfazer: () =>
					atualizar(codigo, (d) => ({
						...d,
						registros: [...d.registros, alvo].sort((a, b) => a.data.localeCompare(b.data))
					}))
			};
		},

		escolherTurma(codigo: string, idTurma: number | null): void {
			atualizar(codigo, (d) => ({ ...d, idTurma, horarioManual: null }));
		},

		definirHorarioManual(codigo: string, horario: string | null): void {
			const limpo = horario?.trim().toUpperCase() || null;
			atualizar(codigo, (d) => ({ ...d, horarioManual: limpo }));
		},

		/** Só para testes. */
		_reset(): void {
			estado = 'idle';
			periodo = null;
			periodoLetivo = null;
			periodoHistorico = null;
			disciplinas = [];
			salvo = { v: 1, disciplinas: {} };
			selecionada = null;
			chave = null;
		}
	};
}

export const faltasStore = createFaltasStore();
