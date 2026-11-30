<script lang="ts">
	import { onMount } from 'svelte';
	import { ArrowLeft, Calculator, Loader2, Upload } from 'lucide-svelte';
	import PageMeta from '$lib/components/seo/PageMeta.svelte';
	import SimuladorIra from '$lib/components/ira/SimuladorIra.svelte';
	import { iraSimuladorStore } from '$lib/stores/ira-simulador.store.svelte';
	import { ROUTES } from '$lib/config/routes';

	let estado = $state<'carregando' | 'ok' | 'sem-curso'>('carregando');

	onMount(async () => {
		try {
			estado = await iraSimuladorStore.garantirCurso();
		} catch {
			// Curso não carregou: simula com os créditos que o histórico tiver.
			estado = 'ok';
		}
		// O plano chega depois, sem segurar a tela: os semestres futuros entram sozinhos.
		if (estado === 'ok') void iraSimuladorStore.garantirPlano();
	});
</script>

<PageMeta
	title="Simulador de IRA | NoFluxo UNB"
	description="Simule como seu IRA evolui na UnB a cada semestre."
/>

<div class="mx-auto flex w-full max-w-3xl flex-col gap-5 px-4 py-6 sm:px-6">
	<header>
		<a
			href={ROUTES.PLANO_FORMATURA}
			class="mb-3 inline-flex min-h-10 items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
		>
			<ArrowLeft class="h-4 w-4" />
			Plano de Formatura
		</a>
		<div class="flex items-center gap-2.5">
			<div class="flex h-8 w-8 items-center justify-center rounded-xl bg-blue-600/20">
				<Calculator class="h-4 w-4 text-blue-700 dark:text-blue-400" />
			</div>
			<h1 class="text-xl font-bold tracking-tight text-foreground">Simulador de IRA</h1>
		</div>
		<p class="mt-1.5 text-sm text-muted-foreground">
			Veja como o IRA evolui nas próximas grades. Nada aqui altera seu histórico.
		</p>
	</header>

	{#if estado === 'carregando'}
		<div class="flex flex-col items-center gap-3 py-16 text-sm text-muted-foreground">
			<Loader2 class="h-6 w-6 animate-spin" />
			Carregando as disciplinas do seu curso…
		</div>
	{:else if estado === 'sem-curso' || !iraSimuladorStore.temHistorico}
		<div class="flex flex-col items-center gap-3 rounded-xl border border-dashed border-border px-4 py-12 text-center">
			<p class="text-sm text-muted-foreground">
				Importe seu histórico do SIGAA para simular o IRA.
			</p>
			<a
				href={ROUTES.UPLOAD_HISTORICO}
				class="flex min-h-10 items-center gap-1.5 rounded-lg bg-blue-600 px-4 text-sm font-semibold text-white hover:bg-blue-700"
			>
				<Upload class="h-4 w-4" />
				Importar histórico
			</a>
		</div>
	{:else}
		<SimuladorIra />
	{/if}
</div>
