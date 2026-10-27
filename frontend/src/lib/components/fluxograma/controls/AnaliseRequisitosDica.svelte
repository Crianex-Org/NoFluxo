<script lang="ts">
	import { X, ArrowRight } from 'lucide-svelte';
	import { portal } from '$lib/actions/portal';

	let {
		alvo,
		open,
		tipo,
		onDismiss,
		onOpen
	}: {
		alvo: HTMLElement | null;
		open: boolean;
		tipo: string;
		onDismiss: () => void;
		onOpen: () => void;
	} = $props();
	let card = $state<HTMLElement | null>(null);
	let posicao = $state({ left: 0, top: 0, width: 0, seta: 24, acima: false, visivel: false });

	$effect(() => {
		if (!open || !alvo) return;
		const elemento = alvo;
		const painel = card;
		function posicionar() {
			const rect = elemento.getBoundingClientRect();
			const width = Math.min(304, window.innerWidth - 24);
			const height = painel?.offsetHeight ?? 200;
			const left = Math.max(12, Math.min(rect.left, window.innerWidth - width - 12));
			const acima = rect.bottom + height + 24 > window.innerHeight && rect.top > height + 24;
			const top = acima ? rect.top - height - 12 : rect.bottom + 12;
			posicao = {
				left,
				width,
				acima,
				top: Math.max(12, Math.min(top, window.innerHeight - height - 12)),
				seta: Math.max(20, Math.min(rect.left + rect.width / 2 - left, width - 20)),
				visivel:
					rect.bottom > 0 &&
					rect.top < window.innerHeight &&
					rect.right > 0 &&
					rect.left < window.innerWidth
			};
		}
		function aoTeclar(event: KeyboardEvent) {
			if (event.key === 'Escape') onDismiss();
		}
		let frame = 0;
		let resizeTimer: ReturnType<typeof setTimeout>;
		function aoRedimensionar() {
			agendarPosicao();
			clearTimeout(resizeTimer);
			resizeTimer = setTimeout(agendarPosicao, 200);
		}
		function agendarPosicao() {
			cancelAnimationFrame(frame);
			frame = requestAnimationFrame(posicionar);
		}
		posicionar();
		agendarPosicao();
		window.addEventListener('resize', aoRedimensionar);
		window.addEventListener('scroll', agendarPosicao, true);
		window.addEventListener('keydown', aoTeclar);
		const observer = new ResizeObserver(agendarPosicao);
		observer.observe(elemento);
		const header = elemento.closest('header');
		if (header) observer.observe(header);
		if (painel) observer.observe(painel);
		return () => {
			window.removeEventListener('resize', aoRedimensionar);
			window.removeEventListener('scroll', agendarPosicao, true);
			window.removeEventListener('keydown', aoTeclar);
			clearTimeout(resizeTimer);
			cancelAnimationFrame(frame);
			observer.disconnect();
		};
	});
</script>

{#if open}
	<aside
		use:portal
		bind:this={card}
		aria-label="Onde ver a análise"
		class="bg-card text-card-foreground fixed z-[150] rounded-xl border border-violet-300 p-4 shadow-2xl dark:border-purple-400/50 dark:bg-zinc-950"
		style:left="{posicao.left}px"
		style:top="{posicao.top}px"
		style:width="{posicao.width}px"
		style:visibility={posicao.visivel ? 'visible' : 'hidden'}
	>
		<span
			aria-hidden="true"
			class="bg-card absolute h-3 w-3 rotate-45 border-violet-300 dark:border-purple-400/50 dark:bg-zinc-950 {posicao.acima
				? '-bottom-1.5 border-r border-b'
				: '-top-1.5 border-t border-l'}"
			style:left="{posicao.seta - 6}px"
		></span>
		<div class="flex items-start justify-between gap-2">
			<p class="pt-1 text-sm font-semibold text-violet-900 dark:text-purple-200">
				A análise fica aqui
			</p>
			<button
				type="button"
				onclick={onDismiss}
				aria-label="Fechar dica da análise"
				class="text-muted-foreground hover:bg-muted hover:text-foreground -mt-2 -mr-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-lg focus-visible:outline-2 focus-visible:outline-purple-400"
			>
				<X class="h-4 w-4" />
			</button>
		</div>
		<p class="text-muted-foreground text-sm leading-relaxed" role="status">
			Toque em <strong class="text-foreground font-semibold">Ver análise</strong> para conferir os
			requisitos de {tipo} e o que falta atender.
		</p>
		<div class="mt-3 flex items-center justify-between gap-2">
			<button
				type="button"
				onclick={onDismiss}
				class="text-muted-foreground hover:bg-muted hover:text-foreground min-h-11 rounded-lg px-2 text-xs font-medium focus-visible:outline-2 focus-visible:outline-purple-400"
				>Entendi</button
			>
			<button
				type="button"
				onclick={onOpen}
				class="inline-flex min-h-11 items-center gap-2 rounded-lg bg-purple-600 px-3 text-xs font-semibold text-white hover:bg-purple-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-purple-400"
				>Abrir análise <ArrowRight class="h-4 w-4" /></button
			>
		</div>
	</aside>
{/if}
