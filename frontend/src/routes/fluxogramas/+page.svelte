<script lang="ts">
	import PageMeta from '$lib/components/seo/PageMeta.svelte';
	import PageBackground from '$lib/components/effects/PageBackground.svelte';
	import CourseCard from '$lib/components/fluxograma/cards/CourseCard.svelte';
	import { fluxogramaService } from '$lib/services/fluxograma.service';
	import { ROUTES } from '$lib/config/routes';
	import { goto } from '$app/navigation';
	import type { MinimalCursoModel } from '$lib/types/curso';
	import { Search, Filter, ChevronLeft, ChevronRight, Loader2, AlertTriangle, GraduationCap } from 'lucide-svelte';
	import { onMount } from 'svelte';
	import Error from '../+error.svelte';

	// Agora cada item representa uma MATRIZ (curso + currículo).
	let courses = $state<MinimalCursoModel[]>([]);
	let loading = $state(true);
	let error = $state<string | null>(null);

	let searchQuery = $state('');
	let selectedType = $state('');
	let selectedTurno = $state('');
	let selectedCampus = $state('');
	let selectedUnidade = $state('');
	let currentPage = $state(1);
	const perPage = 6;

	function normalizeSearchText(value: string | null | undefined): string {
		return (value ?? '')
			.normalize('NFD')
			.replace(/[\u0300-\u036f]/g, '')
			.replace(/ç/g, 'c')
			.replace(/Ç/g, 'C')
			.toLowerCase()
			.trim()
			.replace(/\s+/g, ' ');
	}

	// Tipos de curso para o filtro (valores únicos)
	let courseTypes = $derived.by(() => {
		const types = new Set(courses.map((c) => c.tipoCurso).filter(Boolean));
		return Array.from(types).sort();
	});

	const turnoOptions = [
		{ value: '', label: 'Todos os turnos' },
		{ value: 'DIURNO', label: 'Diurno' },
		{ value: 'NOTURNO', label: 'Noturno' }
	];

	const chaveUnidade = (c: MinimalCursoModel) => c.unidade?.sigla || c.unidade?.nome || '';

	let campusOptions = $derived(
		Array.from(new Set(courses.flatMap((c) => (c.campus ? [c.campus] : [])))).sort((a, b) =>
			a.localeCompare(b, 'pt-BR')
		)
	);

	// Só as unidades do campus escolhido.
	let unidadeOptions = $derived.by(() => {
		const opcoes = new Map<string, string>();
		for (const c of courses) {
			if (!c.unidade || (selectedCampus && c.campus !== selectedCampus)) continue;
			const { sigla, nome } = c.unidade;
			opcoes.set(chaveUnidade(c), sigla ? `${sigla} · ${nome}` : nome);
		}
		return Array.from(opcoes).sort((a, b) => a[1].localeCompare(b[1], 'pt-BR'));
	});

	// A lista de unidades aparece conforme a pessoa digita.
	let sugestoes = $derived.by(() => {
		const q = normalizeSearchText(searchQuery);
		if (q.length < 2 || selectedUnidade) return [];
		return unidadeOptions.filter(([, rotulo]) => normalizeSearchText(rotulo).includes(q));
	});

	function escolherUnidade(chave: string) {
		selectedUnidade = chave;
		searchQuery = '';
		onSearchOrFilterChange();
	}

	function removerUnidade() {
		selectedUnidade = '';
		onSearchOrFilterChange();
	}

	function escolherCampus(campus: string) {
		selectedCampus = campus;
		if (!unidadeOptions.some(([chave]) => chave === selectedUnidade)) selectedUnidade = '';
		onSearchOrFilterChange();
	}

	let filtrosAbertos = $state(false);
	let filtrosAtivos = $derived([selectedType, selectedTurno].filter(Boolean).length);

	// Filtered courses: busca por nome (sempre); opcional por tipo, turno e texto em currículo
	let filtered = $derived.by(() => {
		let result = courses;
		// Busca por texto: nome do curso; se tiver tipo/turno, também busca neles
		if (searchQuery.trim()) {
			const q = normalizeSearchText(searchQuery);
			result = result.filter((c) => {
				const nome = normalizeSearchText(c.nomeCurso);
				if (nome.includes(q)) return true;
				const tipo = normalizeSearchText((c.tipoCurso ?? '').toString());
				if (tipo && tipo.includes(q)) return true;
				const turno = normalizeSearchText((c.turno ?? '').toString());
				if (turno && turno.includes(q)) return true;
				if (normalizeSearchText(c.campus).includes(q)) return true;
				if (normalizeSearchText(c.unidade?.sigla).includes(q)) return true;
				if (normalizeSearchText(c.unidade?.nome).includes(q)) return true;
				const curriculo = normalizeSearchText(c.matrizCurricular ?? '');
				if (curriculo.includes(q)) return true;
				return false;
			});
		}
		if (selectedType) {
			result = result.filter((c) => (c.tipoCurso ?? '') === selectedType);
		}
		if (selectedTurno) {
			result = result.filter((c) => (c.turno ?? '').toString().toUpperCase() === selectedTurno);
		}
		if (selectedCampus) {
			result = result.filter((c) => c.campus === selectedCampus);
		}
		if (selectedUnidade) {
			result = result.filter((c) => chaveUnidade(c) === selectedUnidade);
		}
		return result;
	});

	// Pagination
	let totalPages = $derived(Math.max(1, Math.ceil(filtered.length / perPage)));
	let paginated = $derived(filtered.slice((currentPage - 1) * perPage, currentPage * perPage));

	function onSearchOrFilterChange() {
		currentPage = 1;
	}

	// onMount(async () => {
	// 	try {
	// 		// Lista TODAS as matrizes com informações de curso
	// 		courses = await fluxogramaService.getAllMatrizesIndex();
	// 	} catch (err) {
	// 		error = err instanceof Error ? err.message : 'Erro ao carregar cursos';
	// 	} finally {
	// 		loading = false;
	// 	}
	// });

	onMount(async () => {
	    try {
		    // Lista todos os cursos únicos
		    courses = await fluxogramaService.getAllCursos();
		} catch (err) {
		    error = err instanceof Error ? err.message : 'Erro ao carregar cursos';
		    console.error('FluxogramaService.getAllCursos error:', err);
		} finally {
		    loading = false;
		}
    });

	function navigateToCourse(curso: MinimalCursoModel) {
		const url = ROUTES.meuFluxograma(curso.nomeCurso);
		const params = curso.matrizCurricular
			? `?matriz=${encodeURIComponent(curso.matrizCurricular)}`
			: '';
		goto(url + params);
	}

	// Generate page numbers with ellipsis
	// Returns array of page numbers or 'ellipsis' strings
	let paginationItems = $derived.by(() => {
		const total = totalPages;
		const current = currentPage;
		const items: (number | 'ellipsis')[] = [];

		if (total <= 7) {
			// Show all pages if 7 or fewer
			for (let i = 1; i <= total; i++) items.push(i);
			return items;
		}

		// Always show first page
		items.push(1);

		if (current <= 3) {
			// Near start: 1 2 3 4 ... N-1 N
			items.push(2, 3, 4);
			items.push('ellipsis');
			items.push(total - 1, total);
		} else if (current >= total - 2) {
			// Near end: 1 2 ... N-3 N-2 N-1 N
			items.push(2);
			items.push('ellipsis');
			items.push(total - 3, total - 2, total - 1, total);
		} else {
			// Middle: 1 ... N-1 N N+1 ... X
			items.push('ellipsis');
			items.push(current - 1, current, current + 1);
			items.push('ellipsis');
			items.push(total);
		}

		return items;
	});
</script>

<PageMeta
	title="Fluxogramas"
	description="Explore os fluxogramas de cursos disponíveis na UnB"
/>

<PageBackground />

<div
	class="relative z-10 container mx-auto min-w-0 max-w-6xl overflow-x-hidden px-3 pb-6 pt-3 sm:px-4 sm:pb-8 sm:pt-4"
>
	<!-- Header -->
	<div class="mb-4 sm:mb-6">
		<h1 class="text-xl font-bold text-foreground sm:text-2xl">Fluxogramas</h1>
		<p class="text-sm text-foreground/80 sm:text-base">Explore e selecione o fluxograma do seu curso.</p>
	</div>

	<!-- Busca, filtros e campus -->
	<div class="mb-6 flex flex-col gap-3">
		<div class="flex gap-2">
			<div class="relative min-w-0 flex-1">
				<Search class="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
				<input
					type="search"
					aria-label="Buscar curso ou unidade"
					bind:value={searchQuery}
					oninput={onSearchOrFilterChange}
					onkeydown={(e) => e.key === 'Escape' && (searchQuery = '')}
					placeholder="Buscar curso ou unidade..."
					class="w-full rounded-xl border border-border-strong bg-card py-2.5 pl-10 pr-4 text-sm text-foreground placeholder:text-muted-foreground backdrop-blur-md outline-none focus:border-ring/50 focus:ring-1 focus:ring-ring/30 dark:bg-background/80 dark:placeholder:text-foreground/40"
				/>
				{#if sugestoes.length > 0}
					<ul
						aria-label="Unidades"
						class="absolute inset-x-0 top-full z-20 mt-1 max-h-60 overflow-y-auto rounded-xl border border-border-strong bg-card py-1 shadow-lg"
					>
						{#each sugestoes as [chave, rotulo] (chave)}
							<li>
								<button
									type="button"
									onclick={() => escolherUnidade(chave)}
									class="w-full px-3 py-2.5 text-left text-xs text-foreground hover:bg-muted"
								>
									{rotulo}
								</button>
							</li>
						{/each}
					</ul>
				{/if}
			</div>
			<button
				type="button"
				aria-expanded={filtrosAbertos}
				onclick={() => (filtrosAbertos = !filtrosAbertos)}
				class="flex shrink-0 items-center gap-1.5 rounded-xl border border-border-strong bg-card px-3 text-sm text-foreground dark:bg-background/80"
			>
				<Filter class="h-4 w-4" />
				Filtros{filtrosAtivos ? ` (${filtrosAtivos})` : ''}
			</button>
		</div>

		{#if filtrosAbertos}
			<div class="flex flex-col gap-2 sm:flex-row">
				<select
					aria-label="Filtrar por tipo de curso"
					bind:value={selectedType}
					onchange={onSearchOrFilterChange}
					class="w-full appearance-none rounded-xl border border-border-strong bg-card py-2.5 pl-4 pr-8 text-sm text-foreground backdrop-blur-md outline-none focus:border-ring/50 focus:ring-1 focus:ring-ring/30 dark:bg-background/80 sm:w-auto"
				>
					<option value="">Todos os tipos</option>
					{#each courseTypes as type}
						<option value={type}>{type}</option>
					{/each}
				</select>
				<select
					aria-label="Filtrar por turno"
					bind:value={selectedTurno}
					onchange={onSearchOrFilterChange}
					class="w-full appearance-none rounded-xl border border-border-strong bg-card py-2.5 pl-4 pr-8 text-sm text-foreground backdrop-blur-md outline-none focus:border-ring/50 focus:ring-1 focus:ring-ring/30 dark:bg-background/80 sm:w-auto"
				>
					{#each turnoOptions as opt}
						<option value={opt.value}>{opt.label}</option>
					{/each}
				</select>
			</div>
		{/if}

		{#if campusOptions.length > 0}
			<div class="flex gap-2 overflow-x-auto [scrollbar-width:none]" role="group" aria-label="Campus">
				{#each ['', ...campusOptions] as campus (campus)}
					<button
						type="button"
						aria-pressed={selectedCampus === campus}
						onclick={() => escolherCampus(campus)}
						class="shrink-0 rounded-full border px-3 py-1.5 text-xs font-semibold {selectedCampus === campus
							? 'border-sky-600/60 bg-sky-500/20 text-sky-800 dark:border-sky-400/60 dark:text-sky-200'
							: 'border-border-strong bg-card text-foreground/80 dark:bg-background/80'}"
					>
						{campus || 'Todos'}
					</button>
				{/each}
			</div>
		{/if}

		{#if selectedUnidade}
			<button
				type="button"
				onclick={removerUnidade}
				aria-label="Remover unidade {selectedUnidade}"
				class="w-fit max-w-full truncate rounded-full border border-primary/40 bg-primary/15 px-3 py-1.5 text-xs font-medium text-foreground"
			>
				{selectedUnidade} ×
			</button>
		{/if}
	</div>

	<!-- Content -->
	{#if loading}
		<!-- Loading skeleton -->
		<div class="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
			{#each Array(6) as _}
				<div class="animate-pulse rounded-2xl border border-border bg-card p-5 backdrop-blur-md dark:bg-background/80">
					<div class="mb-3 flex items-start justify-between">
						<div class="h-10 w-10 rounded-xl bg-foreground/10"></div>
						<div class="h-5 w-16 rounded-full bg-foreground/10"></div>
					</div>
					<div class="mb-2 h-4 w-3/4 rounded bg-foreground/10"></div>
					<div class="h-3 w-1/2 rounded bg-foreground/10"></div>
				</div>
			{/each}
		</div>
	{:else if error}
		<div class="rounded-2xl border border-red-500/20 bg-red-500/10 p-8 text-center backdrop-blur-md">
			<AlertTriangle class="mx-auto mb-3 h-8 w-8 text-red-700 dark:text-red-400" />
			<h2 class="mb-2 text-lg font-semibold text-foreground">Erro ao carregar cursos</h2>
			<p class="text-sm text-red-700 dark:text-red-300/80">{error}</p>
		</div>
	{:else if filtered.length === 0}
		<div class="rounded-2xl border border-border bg-card p-8 text-center backdrop-blur-md dark:bg-background/80">
			<GraduationCap class="mx-auto mb-3 h-8 w-8 text-muted-foreground" />
			<h2 class="mb-2 text-lg font-semibold text-foreground">Nenhum curso encontrado</h2>
			<p class="text-sm text-muted-foreground">Tente alterar os filtros de busca.</p>
		</div>
	{:else}
		<!-- Course grid -->
		<div class="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
			{#each paginated as curso, i (`${curso.idCurso ?? 'curso'}-${curso.matrizCurricular ?? ''}-${i}`)}
				<CourseCard {curso} onclick={() => navigateToCourse(curso)} />
			{/each}
		</div>

		<!-- Pagination -->
		{#if totalPages > 1}
			<div class="mt-6 flex items-center justify-center gap-1 sm:gap-2">
				<button
					onclick={() => (currentPage = Math.max(1, currentPage - 1))}
					disabled={currentPage <= 1}
					aria-label="Página anterior"
					class="flex h-9 w-9 items-center justify-center rounded-lg border border-border bg-card text-muted-foreground transition-colors hover:bg-foreground/10 hover:text-foreground disabled:opacity-30 dark:bg-background/80 dark:hover:bg-foreground/10 disabled:cursor-not-allowed"
				>
					<ChevronLeft class="h-4 w-4" />
				</button>

				{#each paginationItems as item, idx}
					{#if item === 'ellipsis'}
						<span class="flex h-9 w-6 items-center justify-center text-muted-foreground">…</span>
					{:else}
						<button
							onclick={() => (currentPage = item)}
							aria-label={`Página ${item}`}
							aria-current={currentPage === item ? 'page' : undefined}
							class="flex h-9 w-9 items-center justify-center rounded-lg border text-sm font-medium transition-colors {currentPage === item ? 'border-primary/50 bg-primary/20 text-accent-foreground dark:text-purple-300' : 'border-border bg-card text-muted-foreground hover:bg-foreground/10 hover:text-foreground dark:bg-background/80 dark:hover:bg-foreground/10'}"
						>
							{item}
						</button>
					{/if}
				{/each}

				<button
					onclick={() => (currentPage = Math.min(totalPages, currentPage + 1))}
					disabled={currentPage >= totalPages}
					aria-label="Próxima página"
					class="flex h-9 w-9 items-center justify-center rounded-lg border border-border bg-card text-muted-foreground transition-colors hover:bg-foreground/10 hover:text-foreground disabled:opacity-30 dark:bg-background/80 dark:hover:bg-foreground/10 disabled:cursor-not-allowed"
				>
					<ChevronRight class="h-4 w-4" />
				</button>
			</div>
		{/if}

		<p class="mt-3 text-center text-xs text-muted-foreground">
			Mostrando {(currentPage - 1) * perPage + 1}–{Math.min(currentPage * perPage, filtered.length)} de {filtered.length} curso{filtered.length !== 1 ? 's' : ''}
		</p>
	{/if}
</div>
