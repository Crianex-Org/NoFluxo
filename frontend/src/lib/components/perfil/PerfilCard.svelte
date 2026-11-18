<script lang="ts">
	import type { Snippet } from 'svelte';

	interface Props {
		/** Título da seção (renderizado como `<h2 class="section-title">`). */
		titulo?: string;
		/** Id do título; quando há título, a seção é rotulada por ele. */
		tituloId?: string;
		/** Elemento raiz (padrão `section`). */
		tag?: 'section' | 'nav' | 'div';
		/** Rótulo acessível quando não há título visível (ex.: `nav`). */
		ariaLabel?: string;
		/** Padding reduzido (listas de atalhos). */
		compacto?: boolean;
		class?: string;
		children: Snippet;
	}

	let {
		titulo,
		tituloId,
		tag = 'section',
		ariaLabel,
		compacto = false,
		class: className = '',
		children
	}: Props = $props();

	const idTitulo = $derived(titulo ? tituloId : undefined);
</script>

<svelte:element
	this={tag}
	class="perfil-card {compacto ? 'perfil-card--compacto' : ''} {className}"
	aria-labelledby={idTitulo}
	aria-label={idTitulo ? undefined : ariaLabel}
>
	{#if titulo}
		<h2 id={idTitulo} class="section-title">{titulo}</h2>
	{/if}
	{@render children()}
</svelte:element>

<style>
	.perfil-card {
		min-width: 0;
		padding: 1.25rem;
		background: hsl(var(--card));
		border: 1px solid hsl(var(--border) / 0.9);
		border-radius: 20px;
		box-shadow: var(--nf-shadow-card);
	}

	@media (min-width: 640px) {
		.perfil-card {
			padding: 1.75rem;
		}
	}

	.perfil-card.perfil-card--compacto {
		padding: 0.5rem;
	}

	.section-title {
		margin: 0 0 1rem;
		font-size: 0.8125rem;
		font-weight: 600;
		letter-spacing: 0.04em;
		text-transform: uppercase;
		color: hsl(var(--muted-foreground));
	}
</style>
