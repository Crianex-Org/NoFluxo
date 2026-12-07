<script lang="ts">
	import { ArrowRightLeft, GraduationCap } from 'lucide-svelte';
	import { fluxogramaStore } from '$lib/stores/fluxograma.store.svelte';
	import MudancaCursoModal from '$lib/components/fluxograma/modal/MudancaCursoModal.svelte';
	import DuplaDiplomacaoModal from '$lib/components/fluxograma/modal/DuplaDiplomacaoModal.svelte';
	import { replaceState } from '$app/navigation';
	import { page } from '$app/state';

	const store = fluxogramaStore;

	let showMudancaModal = $state(false);
	let showDuplaModal = $state(false);

	// O item "Mudança de Curso" do menu leva a /meu-fluxograma?mudanca=1: abre o seletor
	// aqui e tira o parâmetro da URL, para não reabrir ao recarregar a página.
	$effect(() => {
		if (page.url.searchParams.get('mudanca') !== '1') return;
		const url = new URL(page.url);
		url.searchParams.delete('mudanca');
		replaceState(url, {});
		if (!store.state.isAnonymous) showMudancaModal = true;
	});

	function handleMudancaClick() {
		if (store.state.isAnonymous) return;
		showMudancaModal = true;
	}

	function handleDuplaClick() {
		if (store.state.isAnonymous) return;
		showDuplaModal = true;
	}
</script>

<div class="flex flex-wrap items-center gap-2">
	<button
		type="button"
		onclick={handleMudancaClick}
		disabled={store.state.isAnonymous}
		title="Simule integralização em outro curso"
		class="inline-flex min-h-11 items-center gap-2 rounded-lg border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-xs font-semibold text-amber-800 dark:text-amber-200 transition-colors hover:border-amber-400/60 hover:bg-amber-500/20 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-300 disabled:cursor-not-allowed disabled:opacity-50 md:min-h-10"
	>
		<ArrowRightLeft class="h-4 w-4 shrink-0" aria-hidden="true" />
		Mudança de curso
	</button>
	<button
		type="button"
		onclick={handleDuplaClick}
		disabled={store.state.isAnonymous}
		title="Simule elegibilidade em outro curso"
		class="inline-flex min-h-11 items-center gap-2 rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-3 py-2 text-xs font-semibold text-emerald-800 dark:text-emerald-200 transition-colors hover:border-emerald-400/60 hover:bg-emerald-500/20 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-300 disabled:cursor-not-allowed disabled:opacity-50 md:min-h-10"
	>
		<GraduationCap class="h-4 w-4 shrink-0" aria-hidden="true" />
		Dupla diplomação
	</button>
</div>

<MudancaCursoModal open={showMudancaModal} onclose={() => (showMudancaModal = false)} />
<DuplaDiplomacaoModal open={showDuplaModal} onclose={() => (showDuplaModal = false)} />
