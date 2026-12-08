<script lang="ts">
	import type { Snippet } from 'svelte';
	import { X } from 'lucide-svelte';

	type Props = {
		open: boolean;
		titulo: string;
		children: Snippet;
	};
	let { open = $bindable(false), titulo, children }: Props = $props();

	let dialog = $state<HTMLDialogElement>();

	$effect(() => {
		if (!dialog) return;
		if (open && !dialog.open) dialog.showModal();
		if (!open && dialog.open) dialog.close();
	});

	// Clique no fundo escurecido (o alvo é o próprio <dialog>) fecha o modal
	function aoClicarNoFundo(e: MouseEvent) {
		if (e.target === dialog) open = false;
	}
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
<dialog
	bind:this={dialog}
	onclose={() => (open = false)}
	onclick={aoClicarNoFundo}
	class="m-auto max-h-[85vh] w-[calc(100%-2rem)] max-w-xl overflow-y-auto rounded-2xl border border-white/10 bg-zinc-950 p-0 text-white shadow-2xl backdrop:bg-black/70 backdrop:backdrop-blur-sm"
>
	<!-- Cabeçalho fixo -->
	<div class="sticky top-0 z-10 flex items-center justify-between border-b border-white/10 bg-zinc-950 px-4 py-3">
		<h2 class="text-sm font-semibold text-white/90">{titulo}</h2>
		<button
			type="button"
			onclick={() => (open = false)}
			aria-label="Fechar"
			class="rounded-md p-1 text-white/50 transition-colors hover:bg-white/10 hover:text-white"
		>
			<X class="h-4 w-4" />
		</button>
	</div>

	<div class="p-4">
		{@render children()}
	</div>
</dialog>