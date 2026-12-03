/**
 * Simulador de IRA — estado compartilhado (#315).
 *
 * Junta histórico (authStore), créditos do curso (fluxogramaStore) e os semestres
 * do plano (planoFormaturaStore) nos grupos que o simulador mostra, e guarda as
 * escolhas do aluno. Fica num store para a página do simulador e o Plano de
 * Formatura (rótulos "IRA simulado" das colunas) verem a mesma simulação.
 *
 * O cálculo em si é puro e mora em `$lib/utils/ira-simulador` / `ira-simulacao`.
 */
import { authStore } from '$lib/stores/auth';
import { fluxogramaStore } from '$lib/stores/fluxograma.store.svelte';
import { planoFormaturaStore } from '$lib/stores/plano-formatura.store.svelte';
import type { AuthState } from '$lib/types/auth';
import type { MateriaSemestreAtual } from '$lib/types/plano-formatura';
import { calcularIra, formatarNumeroIra } from '$lib/utils/ira-simulador';
import { formatarIraParaExibicao } from '$lib/utils/ira';
import { resumirDisciplinas } from '$lib/utils/resumo-perfil';
import {
	escolhasEfetivas,
	grupoEmCurso,
	gruposDoHistorico,
	gruposDoPlano,
	historicoParaIra,
	registrosSimulados,
	temEscolhaAplicavel,
	trajetoriaIra,
	type CenarioIra,
	type EscolhasIra,
	type GrupoSimulacao
} from '$lib/utils/ira-simulacao';

const CENARIOS_VALIDOS: CenarioIra[] = ['nenhum', 'pessimista', 'realista', 'otimista'];
const CENARIO_PADRAO: CenarioIra = 'realista';
const RE_PERIODO = /^\d{4}\.\d$/;

/** Chave do localStorage — por usuário; não mudar sem migrar o que já foi salvo. */
function chaveDe(idUser: number | null | undefined): string | null {
	return idUser != null ? `nofluxo:ira-simulacao:${idUser}` : null;
}

function createIraSimuladorStore() {
	// Espelha o authStore (Svelte 4) em $state para os $derived reagirem a ele.
	let authState = $state<AuthState>({
		user: null,
		isAuthenticated: false,
		isAnonymous: false,
		isLoading: true,
		error: null
	});

	/** Ajustes manuais do aluno (prevalecem sobre o cenário). */
	let escolhas = $state<EscolhasIra>({});
	let cenario = $state<CenarioIra>(CENARIO_PADRAO);
	/** Chave cujas escolhas estão em memória; `null` = ninguém logado. */
	let chaveCarregada: string | null = null;

	/**
	 * Lê as escolhas do usuário que entrou; troca de usuário não herda as do
	 * anterior. `forcar` relê a mesma chave (outra aba gravou).
	 */
	function carregar(chave: string | null, forcar = false) {
		if (chave === chaveCarregada && !forcar) return;
		// Logout ou troca de conta na mesma aba: o plano em memória é do usuário
		// anterior e não pode aparecer na simulação do próximo.
		if (chaveCarregada !== null && chave !== chaveCarregada) planoFormaturaStore.limparMemoria();
		chaveCarregada = chave;
		escolhas = {};
		cenario = CENARIO_PADRAO;
		if (!chave || typeof localStorage === 'undefined') return;
		try {
			const salvo = localStorage.getItem(chave);
			const lido = salvo ? JSON.parse(salvo) : null;
			if (lido && typeof lido === 'object' && !Array.isArray(lido)) escolhas = lido;
			const cenarioSalvo = localStorage.getItem(`${chave}:cenario`) as CenarioIra | null;
			if (cenarioSalvo && CENARIOS_VALIDOS.includes(cenarioSalvo)) cenario = cenarioSalvo;
		} catch {
			// JSON corrompido / storage bloqueado: começa do zero
		}
	}

	function persistir() {
		if (!chaveCarregada || typeof localStorage === 'undefined') return;
		try {
			localStorage.setItem(chaveCarregada, JSON.stringify(escolhas));
			localStorage.setItem(`${chaveCarregada}:cenario`, cenario);
		} catch {
			// navegação privada / storage cheio: a simulação só não persiste
		}
	}

	authStore.subscribe((value) => {
		authState = value;
		carregar(chaveDe(value.user?.idUser));
	});

	// Outra aba (simulador aberto ao lado do plano) gravou: segue o que ela salvou.
	if (typeof window !== 'undefined') {
		window.addEventListener('storage', (e) => {
			if (!chaveCarregada || !e.key) return;
			if (e.key === chaveCarregada || e.key === `${chaveCarregada}:cenario`) {
				carregar(chaveCarregada, true);
			}
		});
	}

	// ─── Derivados ────────────────────────────────────────────────────────────

	const dadosUser = $derived(authState.user?.dadosFluxograma ?? null);

	const historicoIra = $derived(
		historicoParaIra(dadosUser, fluxogramaStore.state.courseData?.materias ?? [])
	);

	/** Matérias em curso (MATR), já enriquecidas pelo backend no plano v2. */
	const materiasMATR = $derived.by((): MateriaSemestreAtual[] => {
		const plano = planoFormaturaStore.plano;
		if (!plano || !('semestreAtual' in plano)) return [];
		return plano.semestreAtual?.materias ?? [];
	});

	/**
	 * Período das matrículas em curso (MATR) — senão o "ano atual" do histórico.
	 * Mesma regra do /perfil (`resumirDisciplinas`): o MAIS RECENTE entre as MATR,
	 * não a primeira encontrada — uma MATR que sobrou de semestre passado
	 * escolheria o período errado.
	 */
	const periodoEmCurso = $derived.by(() => {
		const emCurso = resumirDisciplinas(dadosUser).periodoEmCurso;
		if (emCurso) return emCurso;
		const atual = String(dadosUser?.anoAtual ?? '').trim();
		return RE_PERIODO.test(atual) ? atual : null;
	});

	const gruposEmCursoEPlano = $derived.by(() => {
		const grupos: GrupoSimulacao[] = [];
		if (materiasMATR.length > 0 && periodoEmCurso) {
			grupos.push(grupoEmCurso(periodoEmCurso, materiasMATR));
		}
		const ultimoHistorico = historicoIra.historico.registros
			.map((r) => r.anoPeriodo ?? '')
			.sort()
			.at(-1);
		const anterior = materiasMATR.length > 0 ? periodoEmCurso : (ultimoHistorico ?? null);
		grupos.push(...gruposDoPlano(planoFormaturaStore.plano?.plano ?? [], anterior));
		return grupos;
	});

	const grupos = $derived([...gruposDoHistorico(historicoIra.historico), ...gruposEmCursoEPlano]);
	const opcoes = $derived({ primeiroPeriodo: historicoIra.historico.primeiroPeriodo });

	/** Cenário automático + ajustes manuais. */
	const efetivas = $derived(escolhasEfetivas(grupos, cenario, escolhas));
	const simulacaoAtiva = $derived(temEscolhaAplicavel(grupos, efetivas));

	/**
	 * IRA no cabeçalho de cada coluna do plano: o acumulado ao fim do semestre,
	 * em todas as colunas (a trajetória não tem buracos). Sem simulação ativa,
	 * o semestre em curso mostra o IRA atual do histórico.
	 */
	const iraColunas = $derived.by(() => {
		const porPeriodo = new Map(trajetoriaIra(grupos, efetivas, opcoes).map((p) => [p.periodo, p.ira]));
		const rotulo = (g: GrupoSimulacao) => {
			if (!simulacaoAtiva) return undefined;
			const v = porPeriodo.get(g.periodo);
			return v != null ? `IRA simulado ${formatarNumeroIra(v, 2)}` : undefined;
		};
		const emCurso = gruposEmCursoEPlano.find((g) => g.tipo === 'em_curso');
		const iraAtual = formatarIraParaExibicao(dadosUser?.ira, dadosUser?.iraTexto);
		return {
			emCurso: (emCurso && rotulo(emCurso)) ?? (iraAtual ? `IRA atual ${iraAtual}` : undefined),
			plano: gruposEmCursoEPlano.filter((g) => g.tipo === 'plano').map(rotulo)
		};
	});

	/** IRA ao fim do plano; `null` enquanto nenhuma escolha vale. */
	const iraSimuladoFinal = $derived(
		simulacaoAtiva ? calcularIra(registrosSimulados(grupos, efetivas), opcoes) : null
	);

	return {
		get grupos() { return grupos; },
		get opcoes() { return opcoes; },
		get efetivas() { return efetivas; },
		get materiasMATR() { return materiasMATR; },
		get iraColunas() { return iraColunas; },
		get iraSimuladoFinal() { return iraSimuladoFinal; },
		/** Há histórico importado? Sem ele não há o que simular. */
		get temHistorico() { return dadosUser != null; },
		get iraOficial() { return dadosUser?.ira ?? null; },
		get iraTexto() { return dadosUser?.iraTexto ?? null; },
		/** Upload antigo: histórico sem as reprovações superadas. */
		get aproximado() { return historicoIra.aproximado; },

		get escolhas() { return escolhas; },
		set escolhas(valor: EscolhasIra) {
			escolhas = valor;
			persistir();
		},
		get cenario() { return cenario; },
		set cenario(valor: CenarioIra) {
			cenario = valor;
			persistir();
		},

		/** O plano (semestres futuros) está sendo gerado. */
		get planoCarregando() { return planoFormaturaStore.status === 'loading'; },
		/** A geração do plano falhou; `garantirPlano()` tenta de novo. */
		get planoComErro() { return planoFormaturaStore.status === 'error'; },

		/**
		 * Garante as matérias do curso do aluno (créditos das disciplinas antigas).
		 * O curso em cache pode ser outro, aberto em /fluxogramas: confere a matriz.
		 * `sem-curso` = falta importar o histórico.
		 */
		async garantirCurso(): Promise<'ok' | 'sem-curso'> {
			const curriculo = authStore.getUser()?.dadosFluxograma?.matrizCurricular ?? null;
			if (!curriculo) return 'sem-curso';
			const atual = fluxogramaStore.state.courseData;
			const mesmoCurso =
				atual != null && (atual.curriculoCompleto === curriculo || atual.matrizCurricular === curriculo);
			if (!mesmoCurso) await fluxogramaStore.loadCourseDataByCurriculoCompleto(curriculo);
			return 'ok';
		},

		/**
		 * Gera os semestres futuros quando a tela é aberta direto (sem passar pelo
		 * Plano de Formatura). Não regenera um plano pronto; tenta de novo após erro.
		 */
		async garantirPlano(): Promise<void> {
			const st = planoFormaturaStore.status;
			if (st === 'loading' || st === 'success') return;
			if (st === 'idle') await planoFormaturaStore.loadPreferencias();
			if (!planoFormaturaStore.needsOnboarding) await planoFormaturaStore.gerar();
		}
	};
}

export const iraSimuladorStore = createIraSimuladorStore();
