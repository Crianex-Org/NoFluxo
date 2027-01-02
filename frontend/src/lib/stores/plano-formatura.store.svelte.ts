/**
 * Plano Formatura Store — Motor 2
 * Svelte 5 runes-based store for the graduation planner.
 * Wires together fluxogramaStore, authStore, and planoFormaturaService.
 */

import { authStore } from '$lib/stores/auth';
import { pct } from '$lib/utils/percentual-integralizacao';
import { fluxogramaStore } from '$lib/stores/fluxograma.store.svelte';
import { planoFormaturaService } from '$lib/services/plano-formatura.service';
import { darcyStore } from '$lib/stores/darcy.store.svelte';
import { embaralhoStore } from '$lib/stores/embaralho.store.svelte';
import type {
	PlanoFormatura,
	PlanoFormaturav2,
	PreferenciasPlano,
	PreferenciaModuloLivre,
	PlannerChatMessage,
	RestricoesPlano,
	SemestrePlano
} from '$lib/types/plano-formatura';
import {
	DEFAULT_PREFERENCIAS,
	LIMITE_CREDITOS_MAX,
	LIMITE_CREDITOS_MIN
} from '$lib/types/plano-formatura';
import type { AuthState } from '$lib/types/auth';

export type PlanoFormaturaStatus = 'idle' | 'loading' | 'success' | 'error';

export interface IntegralizacaoSemestre {
	/** Carga horária adicionada neste semestre (em horas). */
	horasDoSemestre: number;
	/** Total de créditos deste semestre. */
	creditosDoSemestre: number;
	/** Horas acumuladas integralizadas ao final deste semestre. */
	horasAcumuladas: number;
	/** Total de horas exigidas pela matriz curricular (0 quando indisponível). */
	horasExigidasTotal: number;
	/** Percentual integralizado ao fim do semestre (0–100), ou null se horasExigidasTotal <= 0. */
	percentual: number | null;
	/** Rótulo de horas integralizadas para o cabeçalho da coluna. */
	rotuloIntegralizacao: string;
}

export interface IntegralizacaoColunas {
	/** Horas já integralizadas antes do semestre em curso / plano. */
	horasIniciais: number;
	/** Total de horas exigidas pela matriz curricular. */
	horasExigidasTotal: number;
	/** Horas acumuladas ao final de todo o plano. */
	horasFinais: number;
	/** Percentual acumulado ao final de todo o plano (0–100), ou null. */
	percentualFinal: number | null;
	/** Coluna do semestre em curso (quando há matérias MATR). */
	emCurso: IntegralizacaoSemestre | null;
	/** Uma entrada para cada semestre planejado em `plano.plano`. */
	plano: IntegralizacaoSemestre[];
}

/** Calcula a carga horária (em horas) de um semestre planejado. */
export function calcularHorasSemestrePlano(semestre: SemestrePlano): number {
	if (typeof semestre._horasInternas === 'number' && semestre._horasInternas > 0) {
		return Math.round(semestre._horasInternas);
	}
	const somaItens = (semestre.materias ?? []).reduce(
		(acc, m) => acc + ('codigo' in m ? (m.creditos ?? 4) * 15 : m.ch),
		0
	);
	if (somaItens > 0) return Math.round(somaItens);
	return Math.max(0, Math.round((semestre.creditos ?? 0) * 15));
}

/** Calcula o total de créditos de um semestre planejado. */
export function calcularCreditosSemestrePlano(semestre: SemestrePlano): number {
	if (typeof semestre.creditos === 'number' && semestre.creditos > 0) {
		return semestre.creditos;
	}
	return Math.round(calcularHorasSemestrePlano(semestre) / 15);
}

/**
 * Calcula a evolução das horas integralizadas por semestre (em curso + cada
 * semestre futuro do plano).
 */
export function calcularIntegralizacaoPorSemestre(
	plano: PlanoFormatura | null,
	materiasMATROverride?: { creditos?: number }[]
): IntegralizacaoColunas | null {
	if (!plano || !plano.plano) return null;

	const integ = 'integralizacao' in plano ? plano.integralizacao : undefined;
	const horasIniciais = Math.max(0, Math.round(integ?.horasIntegralizadas ?? 0));
	const horasExigidasTotal = Math.max(0, Math.round(integ?.horasExigidasTotal ?? 0));

	const listaMatr =
		materiasMATROverride ??
		('semestreAtual' in plano && plano.semestreAtual?.materias
			? plano.semestreAtual.materias
			: []);
	const temMATR = listaMatr.length > 0;

	let horasAcumuladas = horasIniciais;

	const criarEntrada = (
		horasDoSemestre: number,
		creditosDoSemestre: number
	): IntegralizacaoSemestre => {
		horasAcumuladas += horasDoSemestre;
		const percentual =
			horasExigidasTotal > 0
				? pct(horasExigidasTotal, horasAcumuladas)
				: null;
		const rotuloIntegralizacao =
			horasExigidasTotal > 0
				? `${horasAcumuladas}/${horasExigidasTotal}h (~${percentual}% integralizado)`
				: `${horasAcumuladas}h integralizadas`;
		return {
			horasDoSemestre,
			creditosDoSemestre,
			horasAcumuladas,
			horasExigidasTotal,
			percentual,
			rotuloIntegralizacao
		};
	};

	let emCurso: IntegralizacaoSemestre | null = null;
	if (temMATR) {
		const creditosEmCurso = listaMatr.reduce((acc, m) => acc + (m.creditos ?? 4), 0);
		const horasCalculadas = creditosEmCurso * 15;
		const horasEmCurso =
			integ?.horasEmCurso && integ.horasEmCurso > 0
				? Math.round(integ.horasEmCurso)
				: horasCalculadas;
		emCurso = criarEntrada(horasEmCurso, creditosEmCurso);
	}

	const planoCols = plano.plano.map((sem) =>
		criarEntrada(calcularHorasSemestrePlano(sem), calcularCreditosSemestrePlano(sem))
	);

	const percentualFinal =
		horasExigidasTotal > 0
			? pct(horasExigidasTotal, horasAcumuladas)
			: null;

	return {
		horasIniciais,
		horasExigidasTotal,
		horasFinais: horasAcumuladas,
		percentualFinal,
		emCurso,
		plano: planoCols
	};
}

export interface PlanoFormaturaStoreState {
	status: PlanoFormaturaStatus;
	plano: PlanoFormatura | null;
	preferencias: PreferenciasPlano;
	/** Erro descritivo ao gerar plano, se houver. */
	error: string | null;
	/** Indica se o modal de onboarding deve estar aberto. */
	showOnboarding: boolean;
	/** Mensagens da conversa única com a Darcy (`darcyStore`). */
	chatMessages: PlannerChatMessage[];
	/** Restrições ativas (adiar/priorizar). */
	restricoes: RestricoesPlano;
	/** Estado do chat (carregando resposta). */
	chatLoading: boolean;
}

function createPlanoFormaturaStore() {
	// ─── State ────────────────────────────────────────────────────────────────

	let status = $state<PlanoFormaturaStatus>('idle');
	let plano = $state<PlanoFormatura | null>(null);
	let preferencias = $state<PreferenciasPlano>({ ...DEFAULT_PREFERENCIAS });
	let error = $state<string | null>(null);
	let showOnboarding = $state(false);
	let restricoes = $state<RestricoesPlano>({ adiar: [], priorizar: [] });

	// Mirror the Svelte 4 writable authStore into a $state variable so that
	// $derived expressions can reactively track auth changes.
	let authState = $state<AuthState>({
		user: null,
		isAuthenticated: false,
		isAnonymous: false,
		isLoading: true,
		error: null
	});
	authStore.subscribe((value) => {
		authState = value;
	});

	// ─── Derived ──────────────────────────────────────────────────────────────

	/** Semestres restantes — compatível com v1 (snake_case) e v2 (camelCase). */
	const semestresRestantes = $derived(
		(plano as any)?.semestresRestantes ?? (plano as any)?.semestres_restantes ?? null
	);

	/** Formatura estimada — compatível com v1 e v2. */
	const formaturaEstimada = $derived(
		(plano as any)?.formaturaEstimada ?? (plano as any)?.formatura_estimada ?? null
	);

	/** Período letivo do backend devolvido junto do plano (semestre inicial). */
	const periodoLetivo = $derived((plano as any)?.periodoLetivo ?? null);

	/** true quando o usuário ainda não concluiu o onboarding. */
	const needsOnboarding = $derived(!preferencias.onboardingConcluido);

	/** Horas integralizadas acumuladas por semestre do plano. */
	const integralizacaoColunas = $derived(calcularIntegralizacaoPorSemestre(plano));

	// ─── Internal helpers ─────────────────────────────────────────────────────

	function getIdUser(): number | null {
		return authState.user?.idUser ?? null;
	}

	function getCurriculoCompleto(): string | null {
		return fluxogramaStore.state.courseData?.curriculoCompleto ?? null;
	}

	function getSemestreAtual(): number {
		return authState.user?.dadosFluxograma?.semestreAtual ?? 1;
	}

	function getCodigosConcluidos(): string[] {
		return [...fluxogramaStore.completedCodes];
	}

	// ─── Public API ───────────────────────────────────────────────────────────


	return {
		// Expose reactive state as getters
		get status() { return status; },
		get plano() { return plano; },
		get preferencias() { return preferencias; },
		get error() { return error; },
		get showOnboarding() { return showOnboarding; },
		get semestresRestantes() { return semestresRestantes; },
		get formaturaEstimada() { return formaturaEstimada; },
		get periodoLetivo() { return periodoLetivo; },
		get needsOnboarding() { return needsOnboarding; },
		get integralizacaoColunas() { return integralizacaoColunas; },
		/** Conversa única da Darcy (a mesma das outras telas). */
		get chatMessages() { return darcyStore.mensagens; },
		get restricoes() { return restricoes; },
		get chatLoading() { return darcyStore.carregando; },


		/**
		 * Carrega preferências do usuário a partir do Supabase.
		 * Se não houver preferências salvas, mantém os defaults e abre o onboarding.
		 */
		async loadPreferencias(): Promise<void> {
			const idUser = getIdUser();
			if (!idUser) {
				// Usuário não autenticado — usa defaults sem abrir onboarding
				preferencias = { ...DEFAULT_PREFERENCIAS };
				return;
			}

			try {
				const prefs = await planoFormaturaService.loadPreferencias(idUser);
				preferencias = prefs;
				
				if (prefs.restricoes) {
					restricoes = prefs.restricoes;
				}

				if (!prefs.onboardingConcluido) {
					showOnboarding = true;
				}
			} catch {
				preferencias = { ...DEFAULT_PREFERENCIAS };
				showOnboarding = true;
			}
		},

		/**
		 * Gera o plano de formatura chamando o backend (Motor 2).
		 * Atualiza status, plano e error reativamente.
		 */
		async gerar(): Promise<void> {
			const curriculoCompleto = getCurriculoCompleto();
			if (!curriculoCompleto) {
				error = 'Dados do curso não carregados. Acesse seu fluxograma primeiro.';
				status = 'error';
				return;
			}

			status = 'loading';
			error = null;

			try {
				const resultado = await planoFormaturaService.gerarPlano({
					curriculoCompleto,
					codigosConcluidos: getCodigosConcluidos(),
					semestreAtual: getSemestreAtual(),
					limiteCreditos: preferencias.limiteCreditos
				});
				plano = resultado;
				status = 'success';
			} catch (err) {
				const msg = err instanceof Error ? err.message : 'Erro ao gerar plano de formatura.';
				error = msg;
				status = 'error';
				plano = null;
			}
		},

		/**
		 * Persiste as preferências e fecha o onboarding. Em seguida, regenera o plano.
		 */
		async savePreferencias(novasPreferencias: PreferenciasPlano): Promise<void> {
			preferencias = { ...novasPreferencias, onboardingConcluido: true };
			showOnboarding = false;

			const idUser = getIdUser();
			if (idUser) {
				try {
					await planoFormaturaService.savePreferencias(idUser, preferencias);
				} catch {
					// Falha silenciosa — preferências ficam em memória
				}
			}

			// Regenera o plano com as novas preferências
			await this.gerar();
		},

		/**
		 * Guarda a resposta do aluno sobre módulo livre no Montador.
		 *
		 * Único caminho de escrita desse campo, e de propósito: `savePreferencias`
		 * grava o objeto de preferências INTEIRO a partir do estado em memória, então
		 * escrever por fora faria a próxima mexida no slider apagar a resposta.
		 *
		 * Não regenera o plano — a preferência é do Montador (Motor 1), não do plano
		 * de formatura, e regenerar custaria uma volta ao backend por nada.
		 */
		async setPreferenciaModuloLivre(moduloLivre: PreferenciaModuloLivre): Promise<void> {
			preferencias = { ...preferencias, moduloLivre };

			const idUser = getIdUser();
			if (!idUser) return;
			try {
				await planoFormaturaService.savePreferencias(idUser, preferencias);
			} catch {
				// Best-effort: vale nesta sessão mesmo se o banco falhar; o aluno só
				// terá de responder de novo numa próxima visita.
			}
		},

		/**
		 * Guarda o limite de créditos SEM regenerar o plano.
		 *
		 * É o que o slider do Montador usa. Ele mexe na mesma preferência do plano de
		 * formatura — limite de carga por semestre é um só —, mas arrastar o slider
		 * lá não pode disparar uma volta ao backend a cada ajuste, e o Montador
		 * precisa funcionar mesmo com o plano indisponível. O plano se atualiza na
		 * próxima vez que for gerado.
		 *
		 * Sem isto o valor vivia só na sessão da tela e voltava ao padrão a cada
		 * recarga, desfazendo em silêncio a escolha do aluno.
		 */
		async salvarLimiteCreditos(limite: number): Promise<void> {
			// Trava na faixa aceita pelo resto do sistema: o que for salvo aqui abre a
			// próxima visita, e um zero persistido deixaria o aluno sem nenhuma
			// matéria semeada e sem pista do porquê.
			const dentroDaFaixa = Math.min(
				LIMITE_CREDITOS_MAX,
				Math.max(LIMITE_CREDITOS_MIN, Math.round(limite))
			);
			if (preferencias.limiteCreditos === dentroDaFaixa) return;
			preferencias = { ...preferencias, limiteCreditos: dentroDaFaixa };

			const idUser = getIdUser();
			if (!idUser) return;
			try {
				await planoFormaturaService.savePreferencias(idUser, preferencias);
			} catch {
				// Best-effort: vale nesta sessão mesmo se o banco falhar.
			}
		},

		/**
		 * Atualiza apenas o limite de créditos e regenera o plano imediatamente.
		 * Usado pelo slider de carga (8–32 créditos) na PlanoFormaturaView.
		 */
		async setLimiteCreditos(limite: number): Promise<void> {
			if (preferencias.limiteCreditos === limite) return;
			preferencias = { ...preferencias, limiteCreditos: limite };

			const idUser = getIdUser();
			if (idUser) {
				try {
					await planoFormaturaService.savePreferencias(idUser, preferencias);
				} catch {
					// Falha silenciosa
				}
			}

			await this.gerar();
		},

		/**
		 * Abre o modal de onboarding (ex: botão "Ajustar preferências").
		 */
		openOnboarding(): void {
			showOnboarding = true;
		},

		/**
		 * Fecha o modal de onboarding sem salvar.
		 */
		closeOnboarding(): void {
			showOnboarding = false;
		},


		/**
		 * Envia uma mensagem para a Darcy a partir do Plano de Formatura. A conversa é
		 * a mesma de todas as telas (`darcyStore`); quem aplica `plano`/`restricoes`
		 * da resposta é `aplicarPlanoDoChat`/`aplicarRestricoesDoChat`, registrados
		 * pela rota do plano como handlers da superfície.
		 */
		async enviarMensagem(mensagem: string): Promise<void> {
			await darcyStore.enviar(mensagem);
		},

		/** Plano que uma tool de plano da Darcy recalculou (adiar, mover, ajustar carga…). */
		aplicarPlanoDoChat(novo: PlanoFormaturav2): void {
			plano = novo;
			status = 'success';
			embaralhoStore.pedir();
		},

		/** Restrições que a Darcy alterou — atualiza e persiste em background. */
		aplicarRestricoesDoChat(novas: RestricoesPlano): void {
			restricoes = novas;
			preferencias = { ...preferencias, restricoes: novas };

			const idUser = getIdUser();
			if (idUser) {
				// Salva de forma silenciosa para o usuário não perder as edições do bot
				planoFormaturaService.savePreferencias(idUser, preferencias).catch(() => {
					console.warn('Falha ao persistir restrições do agente em background.');
				});
			}
		},

		/**
		 * Remove um código das restrições de adiar ou priorizar (o "x" do chip).
		 * Persiste e regenera: antes só mudava a memória, o plano seguia adiado e a
		 * restrição voltava no próximo carregamento.
		 */
		async removerRestricao(codigo: string, tipo: 'adiar' | 'priorizar'): Promise<void> {
			restricoes = {
				...restricoes,
				[tipo]: restricoes[tipo].filter((c) => c !== codigo)
			};
			preferencias = { ...preferencias, restricoes };

			const idUser = getIdUser();
			if (idUser) {
				try {
					await planoFormaturaService.savePreferencias(idUser, preferencias);
				} catch {
					// Falha silenciosa — a restrição removida vale nesta sessão
				}
			}

			await this.gerar();
		},

		/**
		 * Esquece o plano em memória sem gravar nada no backend — para troca de
		 * conta na mesma aba, em que o plano carregado é do usuário anterior.
		 * (`reset()` não serve: ele salva as preferências padrão do usuário atual.)
		 */
		limparMemoria(): void {
			status = 'idle';
			plano = null;
			preferencias = { ...DEFAULT_PREFERENCIAS };
			error = null;
			showOnboarding = false;
			restricoes = { adiar: [], priorizar: [] };
		},

		/**
		 * Reseta o store para o estado inicial.
		 */
		reset(): void {
			status = 'idle';
			plano = null;
			preferencias = { ...DEFAULT_PREFERENCIAS };
			error = null;
			showOnboarding = false;
			restricoes = { adiar: [], priorizar: [] };

			const idUser = getIdUser();
			if (idUser) {
				planoFormaturaService.savePreferencias(idUser, preferencias).catch(() => {});
			}
		}
	};
}

export const planoFormaturaStore = createPlanoFormaturaStore();
