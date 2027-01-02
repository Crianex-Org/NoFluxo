<script lang="ts">
	import {
		codigoNaMatriz,
		isModuloLivre,
		isOptativa,
		type MateriaModel,
		type OptativaAdicionada
	} from '$lib/types/materia';
	import { isMateriaAprovada, type DadosMateria } from '$lib/types/user';
	import SubjectCard from '$lib/components/fluxograma/cards/SubjectCard.svelte';
	import { fluxogramaStore } from '$lib/stores/fluxograma.store.svelte';
	import { ordenarPelaPosicao } from '$lib/utils/conexoes-modo-todas';

	interface Props {
		semester: number;
		subjects: MateriaModel[];
		/** Optativas planejadas pelo usuário neste semestre. */
		optPlanned?: OptativaAdicionada[];
		/** Optativas/eletivas do histórico cursadas/aproveitadas neste semestre. */
		extrasCursadas?: { materia: MateriaModel; dados: DadosMateria }[];
		onSubjectClick?: (materia: MateriaModel) => void;
		onSubjectOpenChain?: (materia: MateriaModel) => void;
		onSubjectLongPress?: (materia: MateriaModel) => void;
		/** Label customizado para o header. Se não fornecido, usa "Semestre {semester}". */
		headerLabel?: string;
	}

	let {
		semester,
		subjects,
		optPlanned = [],
		extrasCursadas = [],
		onSubjectClick,
		onSubjectOpenChain,
		onSubjectLongPress,
		headerLabel
	}: Props = $props();

	const store = fluxogramaStore;

	/**
	 * Filtros de exibição (menu ⚙): optativas e módulos livres podem ser
	 * ocultados — no mobile começam ocultos. Módulo livre = cursado fora da
	 * matriz sem valer optativa (isModuloLivre).
	 * Optatórias (optativas exigidas como pré-requisito de obrigatória) nunca
	 * são ocultadas: o aluno precisa delas para destravar o curso — nem o card
	 * que vale uma delas por equivalência.
	 */
	function ehOptatoria(m: MateriaModel): boolean {
		return store.optatorias.has(codigoNaMatriz(m));
	}
	let subjectsVisiveis = $derived(
		store.state.showOptativas
			? subjects
			: subjects.filter((m) => !isOptativa(m) || ehOptatoria(m))
	);
	let optPlannedVisiveis = $derived(
		store.state.showOptativas ? optPlanned : optPlanned.filter((o) => ehOptatoria(o.materia))
	);
	let extrasVisiveis = $derived(
		extrasCursadas.filter((e) => {
			if (isModuloLivre(e.materia)) return store.state.showModulosLivres;
			return store.state.showOptativas || ehOptatoria(e.materia);
		})
	);

	/**
	 * Cards da coluna numa lista só: no modo "Todas" a ordem vem do plano de conexões
	 * (mesma da exportação, cruza menos); fora dele, a ordem natural de sempre
	 * (obrigatórias, optativas planejadas, extras do histórico).
	 */
	type ItemColuna =
		| { tipo: 'materia'; chave: string; materia: MateriaModel }
		| { tipo: 'opt'; chave: string; materia: MateriaModel }
		| { tipo: 'extra'; chave: string; materia: MateriaModel; dados: DadosMateria };
	let itens = $derived.by((): ItemColuna[] => {
		const lista: ItemColuna[] = [
			...subjectsVisiveis.map(
				(materia): ItemColuna => ({ tipo: 'materia', chave: `m-${materia.idMateria}`, materia })
			),
			...optPlannedVisiveis.map(
				(opt): ItemColuna => ({
					tipo: 'opt',
					chave: `opt-${opt.materia.codigoMateria}-${semester}`,
					materia: opt.materia
				})
			),
			...extrasVisiveis.map(
				(extra): ItemColuna => ({
					tipo: 'extra',
					chave: `extra-${extra.materia.codigoMateria}-${extra.dados.anoPeriodo ?? 'cump'}-${semester}`,
					materia: extra.materia,
					dados: extra.dados
				})
			)
		];
		if (store.state.connectionMode !== 'all') return lista;
		return ordenarPelaPosicao(lista, (it) => it.materia.codigoMateria, store.layoutModoTodas?.posicao);
	});

	/** Margem extra à direita (modo "Todas"): faixas das setas que não cabem no vão base. */
	let margemDireita = $derived(
		store.state.connectionMode === 'all' ? (store.layoutModoTodas?.margem.get(semester) ?? 0) : 0
	);

	/** Espaço vertical entre cards — mais ar para leitura confortável. */
	const BASE_GAP_REM = 1; // conexões off / diretas / cadeia
	const MIN_GAP_REM = 1.25; // mínimo no modo "todas"
	const MAX_GAP_REM = 5.5; // teto no modo "todas" (densidade alta)
	const GAP_PER_CONNECTION = 0.28; // rem extra por conexão na coluna

	let verticalGap = $derived.by(() => {
		if (store.state.connectionMode !== 'all') return `${BASE_GAP_REM}rem`;

		const density = store.connectionDensityBySemester.get(semester) ?? 0;
		const gap = Math.min(MAX_GAP_REM, Math.max(MIN_GAP_REM, MIN_GAP_REM + density * GAP_PER_CONNECTION));
		return `${gap}rem`;
	});

	function codeConcluido(codigo: string, completed: Set<string>): boolean {
		const u = codigo.trim().toUpperCase();
		for (const c of completed) {
			if (c.trim().toUpperCase() === u) return true;
		}
		return false;
	}

	// Badge: horas/créditos do semestre (exigido e realizado), inclui optativas planejadas na coluna
	const stats = $derived.by(() => {
		void store.diagramLayoutRevision;
		void store.userFluxograma;
		const completed = store.completedCodes;
		const totalCredits =
			subjectsVisiveis.reduce((s, m) => s + (m.creditos ?? 0), 0) +
			optPlannedVisiveis.reduce((s, o) => s + (o.materia.creditos ?? 0), 0) +
			extrasVisiveis.reduce((s, e) => s + (e.materia.creditos ?? 0), 0);
		const totalHours = Math.round(totalCredits * 15);
		const completedCredits =
			subjectsVisiveis.reduce(
				(s, m) => (codeConcluido(m.codigoMateria, completed) ? s + (m.creditos ?? 0) : s),
				0
			) +
			optPlannedVisiveis.reduce(
				(s, o) =>
					codeConcluido(o.materia.codigoMateria, completed) ? s + (o.materia.creditos ?? 0) : s,
				0
			) +
			// Pela tentativa, não pelo código: repetível em curso não soma (#468).
			extrasVisiveis.reduce(
				(s, e) => (isMateriaAprovada(e.dados) ? s + (e.materia.creditos ?? 0) : s),
				0
			);
		const completedHours = Math.round(completedCredits * 15);
		return {
			totalCredits: Math.round(totalCredits * 10) / 10,
			totalHours,
			completedCredits: Math.round(completedCredits * 10) / 10,
			completedHours
		};
	});

	const displayUnit = $derived(store.state.displayUnit);
	const badgeLabel = $derived.by(() => {
		if (displayUnit === 'creditos') {
			const ex = stats.totalCredits;
			const re = stats.completedCredits;
			if (store.state.isAnonymous || !store.userFluxograma) return `${ex}cr`;
			return `${re} / ${ex}cr`;
		}
		const ex = stats.totalHours;
		const re = stats.completedHours;
		if (store.state.isAnonymous || !store.userFluxograma) return `${ex}h`;
		return `${re} / ${ex}h`;
	});
</script>

<div
	data-semester={semester}
	style:margin-right={margemDireita ? `${margemDireita}px` : undefined}
	class="semester-column flex w-[220px] shrink-0 snap-start scroll-ml-4 flex-col gap-3 [container-type:inline-size] sm:w-[240px]"
>
	<!-- sticky funciona porque o zoom (CSS zoom) não cria containing block como transform criava -->
	<div
		class="sticky top-0 z-10 rounded-[10px] border border-primary/35 px-3 py-1.5 text-center"
		style="background: hsl(var(--primary) / 0.18); backdrop-filter: blur(12px); -webkit-backdrop-filter: blur(12px); box-shadow: inset 0 1px 0 rgba(255,255,255,0.08), 0 0 12px hsl(var(--primary) / 0.15);"
	>
		<span class="text-[length:clamp(12px,5.8cqw,14px)] font-bold uppercase tracking-wider text-foreground/95">
			{headerLabel ?? `Semestre ${semester}`}
		</span>
	</div>

	<!-- Badge: horas/créditos no topo (menos transparência para fácil leitura) -->
	{#if subjectsVisiveis.length > 0 || optPlannedVisiveis.length > 0 || extrasVisiveis.length > 0}
		<div
			class="flex justify-center rounded-lg border border-border bg-foreground/5 px-2 py-1.5 text-center shadow-sm backdrop-blur-sm"
			title={displayUnit === 'creditos'
				? `${stats.completedCredits} de ${stats.totalCredits} créditos do semestre`
				: `${stats.completedHours} de ${stats.totalHours}h do semestre`}
		>
			<span class="text-[length:clamp(12px,5.6cqw,13.5px)] font-semibold text-foreground/90">{badgeLabel}</span>
		</div>
	{/if}

	<div class="flex flex-col" style="gap: {verticalGap}; transition: gap 0.3s ease;">
		{#each itens as item (item.chave)}
			<SubjectCard
				materia={item.materia}
				tentativa={item.tipo === 'extra' ? item.dados : undefined}
				showOptBadge={item.tipo !== 'materia'}
				onOpenDetails={() => onSubjectClick?.(item.materia)}
				onOpenChain={() => onSubjectOpenChain?.(item.materia)}
				onlongpress={() => onSubjectLongPress?.(item.materia)}
			/>
		{/each}
	</div>
</div>
