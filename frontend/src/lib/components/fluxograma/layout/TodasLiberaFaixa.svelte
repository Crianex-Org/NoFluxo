<!--
	Modo "Todas" no celular: ao tocar numa matéria, uma faixa no rodapé lista o que
	ela libera. A seta longa costuma sair da tela; tocar num nome rola até o card.
	Só aparece no modo compacto (quem decide é FluxogramViewportChrome).
-->
<script lang="ts">
	import { portal } from '$lib/actions/portal';
	import { fluxogramaStore as store } from '$lib/stores/fluxograma.store.svelte';
	import { materiasLiberadas } from '$lib/utils/conexoes-modo-todas';
	import { X } from 'lucide-svelte';

	let foco = $derived(
		store.state.connectionMode === 'all'
			? (store.state.hoveredSubjectCode?.trim().toUpperCase() ?? null)
			: null
	);
	let materiaFoco = $derived(
		foco
			? store.state.courseData?.materias.find((m) => m.codigoMateria.trim().toUpperCase() === foco)
			: undefined
	);
	let liberadas = $derived(materiasLiberadas(store.state.courseData?.materias ?? [], foco));

	/** Primeiro ancestral que rola (o diagrama); a página não deve pular junto. */
	function rolador(el: HTMLElement): HTMLElement | null {
		for (let p = el.parentElement; p; p = p.parentElement) {
			const { overflowX, overflowY } = getComputedStyle(p);
			if (/(auto|scroll)/.test(overflowX + overflowY)) return p;
		}
		return null;
	}

	function irPara(codigo: string) {
		const card = document.querySelector<HTMLElement>(`[data-subject-code="${CSS.escape(codigo)}"]`);
		const sc = card && rolador(card);
		if (!card || !sc) return card?.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
		const c = card.getBoundingClientRect();
		const s = sc.getBoundingClientRect();
		sc.scrollTo({
			left: sc.scrollLeft + c.left - s.left - (sc.clientWidth - c.width) / 2,
			top: sc.scrollTop + c.top - s.top - Math.max(16, (sc.clientHeight - c.height) / 3),
			behavior: 'smooth'
		});
	}
</script>

{#if foco && materiaFoco}
	<div
		use:portal
		data-faixa-libera
		role="region"
		aria-label="O que {materiaFoco.nomeMateria} libera"
		class="fixed inset-x-0 bottom-0 z-[480] border-t border-border bg-background/95 px-3 pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom,0px))] shadow-2xl backdrop-blur-xl"
	>
		<div class="flex items-center justify-between gap-2">
			<p class="min-w-0 truncate text-xs font-semibold text-foreground">
				<span class="text-muted-foreground">{foco}</span>
				{materiaFoco.nomeMateria}
			</p>
			<button
				type="button"
				onclick={() => store.setHoveredSubject(null)}
				class="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-foreground/10"
				aria-label="Fechar"
			>
				<X class="h-4 w-4" />
			</button>
		</div>
		{#if liberadas.length === 0}
			<p class="pb-1 text-xs text-muted-foreground">Não é pré-requisito de outra matéria da grade.</p>
		{:else}
			<p class="mb-1 text-[10px] font-semibold tracking-wide text-muted-foreground uppercase">
				Libera {liberadas.length}
			</p>
			<div class="flex gap-1.5 overflow-x-auto pb-1">
				{#each liberadas as l (l.codigo)}
					<button
						type="button"
						onclick={() => irPara(l.codigo)}
						class="flex min-h-[44px] max-w-[14rem] shrink-0 flex-col items-start justify-center rounded-xl border border-border bg-muted/60 px-3 py-1 text-left active:scale-95"
					>
						<span class="text-[10px] font-semibold text-muted-foreground">
							{l.codigo} · {l.semestre > 0 ? `${l.semestre}º sem.` : 'optativa'}
						</span>
						<span class="line-clamp-1 text-xs font-medium text-foreground">{l.nome}</span>
					</button>
				{/each}
			</div>
		{/if}
	</div>
{/if}
