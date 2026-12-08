<script lang="ts" module>
	/** Duração total da abertura, em ms (o modal entra logo depois). */
	export const DURACAO_ABERTURA_MS = 2100;

	/** Sem animação para quem pediu movimento reduzido (sistema ou menu de acessibilidade). */
	export function movimentoReduzido(): boolean {
		if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return true;
		return (
			window.matchMedia('(prefers-reduced-motion: reduce)').matches ||
			document.documentElement.classList.contains('a11y-reduced-motion')
		);
	}
</script>

<script lang="ts">
	/**
	 * Abertura do release: o caminho em violeta se revela, a marca entra e o selo
	 * da versão aparece. Só CSS (transform, opacity e um clip-path), sem
	 * biblioteca, imagem ou vídeo — leve no celular. Toque ou tecla pula.
	 */
	import { onMount } from 'svelte';
	import { fade } from 'svelte/transition';

	let { versao, onfim }: { versao: string; onfim: () => void } = $props();

	let encerrada = false;
	function encerrar() {
		if (encerrada) return;
		encerrada = true;
		onfim();
	}

	onMount(() => {
		const t = setTimeout(encerrar, DURACAO_ABERTURA_MS);
		return () => clearTimeout(t);
	});
</script>

<svelte:window onkeydown={encerrar} />

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div
	class="abertura fixed inset-0 z-[120] flex flex-col items-center justify-center overflow-hidden bg-background"
	data-testid="release-abertura"
	onclick={encerrar}
	out:fade={{ duration: 220 }}
>
	<!--
		Caminho em violeta: a assinatura da marca, revelado da esquerda para a direita.
		O SVG estica com a tela (retrato ou paisagem) e o traço mantém a espessura.
	-->
	<div class="caminho pointer-events-none absolute inset-0 text-primary dark:text-ai" aria-hidden="true">
		<svg class="h-full w-full" viewBox="0 0 100 100" preserveAspectRatio="none" fill="none">
			<path
				d="M-5 94 C 14 94, 18 78, 32 78 S 50 90, 62 85 S 92 68, 105 42"
				stroke="currentColor"
				stroke-width="3"
				stroke-linecap="round"
				vector-effect="non-scaling-stroke"
			/>
		</svg>
		<span class="no no-1" style="left: 32%; top: 78%"></span>
		<span class="no no-2" style="left: 62%; top: 85%"></span>
	</div>

	<div class="brilho pointer-events-none absolute h-72 w-72 rounded-full bg-primary/25 blur-3xl"></div>

	<div class="relative flex flex-col items-center px-6 text-center">
		<p class="marca nf-wordmark nf-wordmark--hero" aria-hidden="true">
			<span class="nf-wordmark-noflx">NOFLX</span><span class="nf-wordmark-unb">UNB</span>
		</p>
		<p
			class="selo mt-5 rounded-full border border-primary/40 bg-primary/10 px-5 py-2 text-3xl font-bold tracking-tight text-foreground sm:text-4xl"
		>
			{versao}
		</p>
		<p class="chamada mt-4 text-sm font-medium uppercase tracking-[0.25em] text-muted-foreground">
			Nova versão no ar
		</p>
	</div>

	<p class="pular absolute bottom-[max(1.5rem,env(safe-area-inset-bottom))] text-xs text-muted-foreground">
		Toque para pular
	</p>
</div>

<style>
	.abertura {
		animation: entrar 180ms ease-out both;
	}
	.caminho {
		clip-path: inset(0 100% 0 0);
		animation: revelar 1100ms cubic-bezier(0.65, 0, 0.35, 1) 120ms forwards;
	}
	.no {
		position: absolute;
		width: 12px;
		height: 12px;
		margin: -6px 0 0 -6px;
		border-radius: 9999px;
		background: currentColor;
		opacity: 0;
		animation: surgir 320ms cubic-bezier(0.34, 1.56, 0.64, 1) both;
	}
	.no-1 {
		animation-delay: 520ms;
	}
	.no-2 {
		animation-delay: 860ms;
	}
	.marca :global(span) {
		font-size: clamp(2rem, 9vw, 3rem);
	}
	.brilho {
		opacity: 0;
		animation: brilhar 1400ms ease-out 500ms both;
	}
	.marca {
		opacity: 0;
		animation: subir 420ms ease-out 250ms both;
	}
	.selo {
		opacity: 0;
		animation: surgir 520ms cubic-bezier(0.34, 1.56, 0.64, 1) 800ms both;
	}
	.chamada {
		opacity: 0;
		animation: subir 380ms ease-out 1150ms both;
	}
	.pular {
		opacity: 0;
		animation: entrar 300ms ease-out 900ms both;
	}

	@keyframes entrar {
		from {
			opacity: 0;
		}
		to {
			opacity: 1;
		}
	}
	@keyframes revelar {
		to {
			clip-path: inset(0 0 0 0);
		}
	}
	@keyframes surgir {
		from {
			opacity: 0;
			transform: scale(0.6);
		}
		to {
			opacity: 1;
			transform: scale(1);
		}
	}
	@keyframes subir {
		from {
			opacity: 0;
			transform: translateY(10px);
		}
		to {
			opacity: 1;
			transform: translateY(0);
		}
	}
	@keyframes brilhar {
		from {
			opacity: 0;
			transform: scale(0.5);
		}
		to {
			opacity: 1;
			transform: scale(1.15);
		}
	}
</style>
