<script lang="ts">
	import { fade } from 'svelte/transition';
	import DarcyMascote from '$lib/components/icons/DarcyMascote.svelte';

	/**
	 * O mascote organizando os blocos, por cima do conteúdo desfocado. O pai precisa
	 * ser `relative`. Decorativo: quem anuncia o carregamento é o chat.
	 */
	let { ativo }: { ativo: boolean } = $props();

	/**
	 * Centraliza na parte visível do conteúdo, que pode ser mais alto que a tela: abaixo do
	 * cabeçalho e acima da barra do celular. (`sticky` não serve: o contêiner do app tem
	 * `overflow-x-hidden`.)
	 */
	function noMeioVisivel(node: HTMLElement) {
		const area = node.parentElement!.getBoundingClientRect();
		const topo = Math.max(area.top, 96);
		const base = Math.min(area.bottom, window.innerHeight - (window.innerWidth < 768 ? 112 : 24));
		if (base - topo < node.offsetHeight) return;
		node.style.translate = `0 ${(topo + base - area.top - area.bottom) / 2}px`;
	}
</script>

{#if ativo}
	<div
		data-testid="darcy-trabalhando"
		aria-hidden="true"
		transition:fade={{ duration: 200 }}
		class="pointer-events-none absolute inset-0 z-20 flex flex-col items-center justify-center print:hidden"
	>
		<div class="palco" use:noMeioVisivel>
			<svg class="constelacao" viewBox="0 0 160 128" fill="none">
				<path d="M20 38L44 14M118 20L144 52L132 94" />
				<circle cx="20" cy="38" r="3" />
				<circle cx="44" cy="14" r="2" />
				<circle cx="118" cy="20" r="2" />
				<circle cx="144" cy="52" r="3" />
				<circle cx="132" cy="94" r="2" />
			</svg>
			<div class="mascote">
				<DarcyMascote class="h-20 w-20" />
			</div>
			<div class="sombra"></div>
		</div>
	</div>
{/if}

<style>
	.palco {
		position: relative;
		flex-shrink: 0;
		display: flex;
		width: 10rem;
		height: 8rem;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		/* Halo na cor do fundo, para o mascote destacar nos dois temas. */
		background: radial-gradient(closest-side, hsl(var(--background) / 0.85), transparent);
	}
	.constelacao {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		stroke: hsl(var(--ai) / 0.45);
		stroke-width: 1;
	}
	.constelacao circle {
		fill: hsl(var(--ai));
		stroke: none;
		animation: cintilar 2.4s ease-in-out infinite;
	}
	.constelacao circle:nth-of-type(even) {
		animation-delay: -1.2s;
	}
	.mascote {
		position: relative;
		animation: organizar 2.4s ease-in-out infinite;
	}
	.sombra {
		width: 2.75rem;
		height: 0.4rem;
		margin-top: 0.4rem;
		border-radius: 50%;
		background: hsl(0 0% 0% / 0.3);
		filter: blur(2px);
		animation: sombra 2.4s ease-in-out infinite;
	}
	@keyframes organizar {
		0%,
		100% {
			translate: -6px 0;
			rotate: -8deg;
		}
		25%,
		75% {
			translate: 0 -5px;
		}
		50% {
			translate: 6px 0;
			rotate: 8deg;
		}
	}
	@keyframes sombra {
		0%,
		100% {
			translate: -6px 0;
		}
		25%,
		75% {
			translate: 0 0;
			scale: 0.8;
			opacity: 0.7;
		}
		50% {
			translate: 6px 0;
		}
	}
	@keyframes cintilar {
		50% {
			opacity: 0.35;
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.mascote,
		.sombra,
		.constelacao circle {
			animation: none;
		}
	}
	:global(.a11y-reduced-motion) :is(.mascote, .sombra, .constelacao circle) {
		animation: none;
	}
</style>
