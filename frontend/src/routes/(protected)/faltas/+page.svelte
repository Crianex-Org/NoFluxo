<script lang="ts">
	/**
	 * Controle de Faltas: as disciplinas em que o aluno está matriculado (MATR no
	 * histórico), o limite de 25% da carga de cada uma e o registro das faltas por
	 * aula. Lista + detalhe lado a lado no desktop; no celular o detalhe ocupa a
	 * tela e "Disciplinas" volta.
	 */
	import { onMount, tick } from 'svelte';
	import { toast } from 'svelte-sonner';
	import { AlertTriangle, ArrowLeft, CalendarCheck, Info, Loader2, RefreshCw, Upload } from 'lucide-svelte';
	import PageMeta from '$lib/components/seo/PageMeta.svelte';
	import DisciplinaFaltasCard from '$lib/components/faltas/DisciplinaFaltasCard.svelte';
	import DetalheFaltas from '$lib/components/faltas/DetalheFaltas.svelte';
	import RegistrarFaltaSheet from '$lib/components/faltas/RegistrarFaltaSheet.svelte';
	import { faltasStore, type DisciplinaVisao } from '$lib/stores/faltas.store.svelte';
	import { useIsDesktop } from '$lib/hooks/useMediaQuery.svelte';
	import { ROUTES } from '$lib/config/routes';
	import { formatarData, formatarDataCurta, type RegistroFalta } from '$lib/utils/faltas';

	const desktop = useIsDesktop();

	let sheetCodigo = $state<string | null>(null);
	let registroEditado = $state<RegistroFalta | null>(null);
	let detalheEl = $state<HTMLElement | null>(null);

	const sheetDisciplina = $derived(
		sheetCodigo ? (faltasStore.disciplinas.find((d) => d.codigo === sheetCodigo) ?? null) : null
	);
	const totalFaltas = $derived(faltasStore.disciplinas.reduce((s, d) => s + d.situacao.faltas, 0));
	const historicoDesatualizado = $derived(
		!!faltasStore.periodo &&
			!!faltasStore.periodoHistorico &&
			faltasStore.periodo !== faltasStore.periodoHistorico
	);
	// Em atenção primeiro: é ali que o aluno precisa olhar.
	const ordem: Record<string, number> = { reprovado: 0, limite: 1, atencao: 2, ok: 3 };
	const ordenadas = $derived(
		[...faltasStore.disciplinas].sort(
			(a, b) => ordem[a.situacao.nivel] - ordem[b.situacao.nivel] || a.nome.localeCompare(b.nome, 'pt-BR')
		)
	);

	onMount(() => {
		// No celular, voltar à tela começa pela lista, não pelo último detalhe aberto.
		if (!window.matchMedia('(min-width: 1024px)').matches) faltasStore.selecionar(null);
		void faltasStore.carregar();
	});

	// No desktop o detalhe está sempre à vista: abre na primeira da lista.
	$effect(() => {
		if (desktop.matches && !faltasStore.selecionada && ordenadas.length > 0) {
			faltasStore.selecionar(ordenadas[0].codigo);
		}
	});

	async function abrir(codigo: string) {
		faltasStore.selecionar(codigo);
		if (!desktop.matches) {
			window.scrollTo({ top: 0 });
			await tick();
			detalheEl?.focus();
		}
	}

	function abrirRegistro(d: DisciplinaVisao) {
		faltasStore.atualizarHoje();
		registroEditado = null;
		sheetCodigo = d.codigo;
	}

	function abrirEdicao(d: DisciplinaVisao, r: RegistroFalta) {
		faltasStore.atualizarHoje();
		registroEditado = r;
		sheetCodigo = d.codigo;
	}

	async function voltarParaLista() {
		const codigo = faltasStore.selecionada?.codigo;
		faltasStore.selecionar(null);
		await tick();
		// Foco volta ao card de onde o aluno saiu.
		document.querySelector<HTMLElement>(`[data-codigo="${codigo}"] button`)?.focus();
	}

	function fecharSheet() {
		sheetCodigo = null;
		registroEditado = null;
	}

	function confirmar({ data, aulas, obs }: { data: string; aulas: number; obs: string }) {
		const d = sheetDisciplina;
		if (!d) return;
		if (registroEditado) {
			faltasStore.editar(d.codigo, registroEditado.id, { data, aulas, obs: obs.trim() || undefined });
			fecharSheet();
			toast.success('Registro atualizado.');
			return;
		}
		const desfazer = faltasStore.registrar(d.codigo, data, aulas, obs);
		fecharSheet();
		const depois = faltasStore.disciplinas.find((x) => x.codigo === d.codigo)?.situacao;
		const resto = depois
			? depois.restantes > 0
				? `Restam ${depois.restantes} ${depois.restantes === 1 ? 'aula' : 'aulas'}.`
				: depois.restantes === 0
					? 'Você atingiu o limite.'
					: 'Você passou do limite.'
			: '';
		toast(`${aulas} ${aulas === 1 ? 'falta' : 'faltas'} em ${d.nome} (${formatarDataCurta(data)}). ${resto}`, {
			action: { label: 'Desfazer', onClick: desfazer }
		});
	}

	function removerUltima(d: DisciplinaVisao) {
		const r = faltasStore.remover(d.codigo);
		if (!r) return;
		toast(`Falta de ${formatarData(r.removido.data)} removida de ${d.nome}.`, {
			action: { label: 'Desfazer', onClick: r.desfazer }
		});
	}

	function excluir(d: DisciplinaVisao, reg: RegistroFalta) {
		const r = faltasStore.remover(d.codigo, reg.id);
		if (!r) return;
		toast(`Falta de ${formatarData(reg.data)} excluída.`, {
			action: { label: 'Desfazer', onClick: r.desfazer }
		});
	}
</script>

<PageMeta
	title="Controle de Faltas | NoFluxo UNB"
	description="Registre suas faltas e veja quanto ainda pode faltar em cada disciplina da UnB."
/>

<div class="mx-auto flex w-full max-w-6xl flex-col gap-5 px-4 py-6 sm:px-6">
	<header class={faltasStore.selecionada && !desktop.matches ? 'hidden' : ''}>
		<div class="flex items-center gap-2.5">
			<div class="flex h-8 w-8 items-center justify-center rounded-xl bg-blue-600/20">
				<CalendarCheck class="h-4 w-4 text-blue-700 dark:text-blue-400" />
			</div>
			<h1 class="text-xl font-bold tracking-tight text-foreground">Controle de Faltas</h1>
		</div>
		<p class="mt-1.5 text-sm text-muted-foreground">
			{#if faltasStore.periodo}
				Semestre {faltasStore.periodo}
				{#if faltasStore.periodoLetivo}
					· aulas de {formatarData(faltasStore.periodoLetivo.inicio)} a {formatarData(faltasStore.periodoLetivo.fim)}
				{/if}
				·
			{/if}
			Você pode faltar até 25% da carga horária de cada disciplina.
		</p>
	</header>

	{#if faltasStore.estado === 'idle' || faltasStore.estado === 'carregando'}
		<div class="flex flex-col items-center gap-3 py-16 text-sm text-muted-foreground" role="status">
			<Loader2 class="h-6 w-6 animate-spin" />
			Buscando suas disciplinas e os horários das turmas…
		</div>
	{:else if faltasStore.estado === 'sem-historico' || faltasStore.estado === 'sem-matricula'}
		<div class="flex flex-col items-center gap-3 rounded-xl border border-dashed border-border px-4 py-12 text-center">
			<p class="max-w-md text-sm text-muted-foreground">
				{#if faltasStore.estado === 'sem-historico'}
					Importe seu histórico do SIGAA para trazer as disciplinas em que você está matriculado.
				{:else}
					Seu histórico não tem disciplinas com matrícula ativa. Se você já se matriculou neste semestre,
					importe o histórico atualizado.
				{/if}
			</p>
			<a
				href={ROUTES.UPLOAD_HISTORICO}
				class="flex min-h-10 items-center gap-1.5 rounded-lg bg-blue-600 px-4 text-sm font-semibold text-white hover:bg-blue-700"
			>
				<Upload class="h-4 w-4" />
				Importar histórico
			</a>
		</div>
	{:else if faltasStore.estado === 'erro'}
		<div class="flex flex-col items-center gap-3 rounded-xl border border-dashed border-border px-4 py-12 text-center">
			<p class="text-sm text-muted-foreground">Não conseguimos carregar suas disciplinas agora.</p>
			<button type="button" class="mg-btn mg-btn-secondary min-h-10 gap-1.5 px-4" onclick={() => faltasStore.carregar()}>
				<RefreshCw class="h-4 w-4" /> Tentar de novo
			</button>
		</div>
	{:else}
		{#if historicoDesatualizado && !(faltasStore.selecionada && !desktop.matches)}
			<div class="flex items-start gap-2.5 rounded-xl border border-amber-600/30 bg-amber-500/[0.08] p-3 text-sm dark:border-amber-400/30">
				<Info class="mt-0.5 h-4 w-4 shrink-0 text-amber-700 dark:text-amber-400" aria-hidden="true" />
				<p class="text-foreground">
					Seu histórico mostra matrículas de {faltasStore.periodoHistorico}, mas o semestre atual é
					{faltasStore.periodo}.
					<a href={ROUTES.UPLOAD_HISTORICO} class="font-semibold underline underline-offset-2">Importe o histórico atualizado</a>
					para ver as disciplinas deste semestre.
				</p>
			</div>
		{/if}

		<div class="grid gap-5 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:items-start">
			<section
				aria-label="Disciplinas em curso"
				class="flex flex-col gap-3 {faltasStore.selecionada && !desktop.matches ? 'hidden' : ''}"
			>
				<div class="flex items-baseline justify-between gap-2">
					<h2 class="text-sm font-semibold text-foreground">
						{faltasStore.disciplinas.length}
						{faltasStore.disciplinas.length === 1 ? 'disciplina' : 'disciplinas'} em curso
					</h2>
					<span class="flex items-center gap-1 text-xs text-muted-foreground">
						{#if faltasStore.emAtencao > 0}
							<AlertTriangle class="h-3.5 w-3.5 text-amber-700 dark:text-amber-400" aria-hidden="true" />
							{faltasStore.emAtencao} em atenção ·
						{/if}
						{totalFaltas} {totalFaltas === 1 ? 'falta' : 'faltas'} no total
					</span>
				</div>

				{#each ordenadas as d (d.codigo)}
					<div data-codigo={d.codigo} class="contents">
					<DisciplinaFaltasCard
						disciplina={d}
						selecionada={desktop.matches && faltasStore.selecionada?.codigo === d.codigo}
						hoje={faltasStore.hoje}
						periodo={faltasStore.periodoLetivo}
						onAbrir={() => abrir(d.codigo)}
						onRegistrar={() => abrirRegistro(d)}
						onRemoverUltima={() => removerUltima(d)}
					/>
					</div>
				{/each}

				<p class="px-1 text-xs text-muted-foreground">
					Cada horário do SIGAA conta como uma aula: faltar num dia com 2 horários são 2 faltas.
					{#if faltasStore.salvaNoNavegador}
						Seus registros ficam salvos neste navegador.
					{:else}
						<b class="text-foreground">Não conseguimos identificar o semestre: os registros não serão salvos.</b>
					{/if}
				</p>
			</section>

			{#if faltasStore.selecionada}
				{@const sel = faltasStore.selecionada}
				<div bind:this={detalheEl} tabindex="-1" class="outline-none lg:sticky lg:top-20">
					{#if !desktop.matches}
						<button
							type="button"
							class="mb-3 inline-flex min-h-10 items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
							onclick={voltarParaLista}
						>
							<ArrowLeft class="h-4 w-4" /> Disciplinas
						</button>
					{/if}
					<DetalheFaltas
						disciplina={sel}
						hoje={faltasStore.hoje}
						periodo={faltasStore.periodoLetivo}
						onRegistrar={() => abrirRegistro(sel)}
						onEditar={(r) => abrirEdicao(sel, r)}
						onExcluir={(r) => excluir(sel, r)}
						onEscolherTurma={(id) => faltasStore.escolherTurma(sel.codigo, id)}
						onHorarioManual={(h) => faltasStore.definirHorarioManual(sel.codigo, h)}
					/>
				</div>
			{/if}
		</div>
	{/if}
</div>

<RegistrarFaltaSheet
	aberto={sheetCodigo !== null}
	disciplina={sheetDisciplina}
	hoje={faltasStore.hoje}
	periodo={faltasStore.periodoLetivo}
	{registroEditado}
	onClose={fecharSheet}
	onConfirmar={confirmar}
/>
