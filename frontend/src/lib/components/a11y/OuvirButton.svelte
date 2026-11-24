<!-- frontend/src/lib/components/a11y/OuvirButton.svelte
     Botão "Ouvir" (leitura da página em voz alta). O recurso ainda não existe: o botão fica
     desativado e mostra o selo "Em implementação". Usa aria-disabled em vez de disabled para
     continuar focável e o leitor de tela anunciar o motivo (WCAG 4.1.2). -->
<script lang="ts">
	import { Volume2, Hourglass } from 'lucide-svelte';
	import { cn } from '$lib/utils';

	interface Props {
		id?: string;
		/** 'sm' para menus e barras compactas. */
		size?: 'sm' | 'md';
		class?: string;
	}

	let { id = 'ouvir-pagina', size = 'md', class: className }: Props = $props();

	const statusId = $derived(`${id}-status`);
</script>

<div class={cn('flex flex-wrap items-center gap-2', className)}>
	<button
		type="button"
		{id}
		aria-disabled="true"
		aria-describedby={statusId}
		onclick={(e) => e.preventDefault()}
		class={cn(
			'inline-flex cursor-not-allowed items-center gap-2 rounded-full border border-border-strong bg-muted font-semibold text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background',
			size === 'sm' ? 'px-3 py-1 text-xs' : 'px-4 py-2 text-sm'
		)}
	>
		<Volume2 class={size === 'sm' ? 'h-3.5 w-3.5' : 'h-4 w-4'} aria-hidden="true" />
		Ouvir a página
	</button>
	<span
		id={statusId}
		class="inline-flex items-center gap-1 rounded-full border border-dashed border-status-warning/50 bg-status-warning/10 px-2 py-0.5 text-xs font-semibold text-status-warning"
	>
		<Hourglass class="h-3 w-3" aria-hidden="true" />
		Em implementação
	</span>
</div>
