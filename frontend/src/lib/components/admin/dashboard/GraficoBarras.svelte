<script lang="ts">
	/**
	 * Barras diárias do dashboard com tooltip: passar o mouse (ou tocar, ou
	 * focar o gráfico e usar ← →) mostra o dia e o valor da barra.
	 */
	export interface PontoBarra {
		/** Rótulo do dia no tooltip e no eixo ("05 de nov."). */
		rotulo: string;
		valor: number;
		/** Valor já formatado ("12 cadastros", "R$ 1,20"). */
		valorFmt: string;
		/** Linha extra opcional no tooltip. */
		detalhe?: string;
	}

	interface Props {
		pontos: PontoBarra[];
		/** Descrição do gráfico para leitor de tela. */
		rotuloAria: string;
		altura?: number;
	}

	let { pontos, rotuloAria, altura = 140 }: Props = $props();

	let ativo = $state<number | null>(null);

	const max = $derived(Math.max(0, ...pontos.map((p) => p.valor)));
	const atual = $derived(ativo !== null ? pontos[ativo] : null);

	function teclado(e: KeyboardEvent) {
		if (pontos.length === 0) return;
		if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
			e.preventDefault();
			const passo = e.key === 'ArrowRight' ? 1 : -1;
			const base = ativo ?? (passo > 0 ? -1 : pontos.length);
			ativo = Math.min(pontos.length - 1, Math.max(0, base + passo));
		} else if (e.key === 'Home' || e.key === 'End') {
			e.preventDefault();
			ativo = e.key === 'Home' ? 0 : pontos.length - 1;
		} else if (e.key === 'Escape') {
			ativo = null;
		}
	}

	/** Perto das bordas o tooltip encosta no lado em vez de vazar do card. */
	function alinhamento(i: number): string {
		const frac = (i + 0.5) / pontos.length;
		if (frac < 0.15) return 'inicio';
		if (frac > 0.85) return 'fim';
		return 'meio';
	}
</script>

<div class="grafico">
	<!-- Gráfico focável: ← → percorrem os dias e o aria-live lê cada um. -->
	<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
	<div
		class="bars"
		style="height: {altura}px"
		role="img"
		aria-label={rotuloAria}
		tabindex="0"
		onkeydown={teclado}
		onmouseleave={() => (ativo = null)}
		onblur={() => (ativo = null)}
	>
		{#if max > 0}
			<span class="linha-max" aria-hidden="true"><span>{max.toLocaleString('pt-BR')}</span></span>
		{/if}
		{#each pontos as p, i (i)}
			<div
				class="bar-col"
				class:ativa={ativo === i}
				class:apagada={ativo !== null && ativo !== i}
				onmouseenter={() => (ativo = i)}
				onpointerdown={() => (ativo = i)}
				role="presentation"
			>
				<div
					class="bar"
					class:zero={p.valor === 0}
					style="height: {max > 0 ? (p.valor / max) * 100 : 0}%"
				></div>
			</div>
		{/each}
		{#if atual && ativo !== null}
			<div
				class="tooltip {alinhamento(ativo)}"
				style="left: {((ativo + 0.5) / pontos.length) * 100}%"
				aria-hidden="true"
			>
				<span class="tt-rotulo">{atual.rotulo}</span>
				<span class="tt-valor">{atual.valorFmt}</span>
				{#if atual.detalhe}<span class="tt-detalhe">{atual.detalhe}</span>{/if}
			</div>
		{/if}
	</div>
	<span class="sr-only" aria-live="polite">
		{atual ? `${atual.rotulo}: ${atual.valorFmt}${atual.detalhe ? `, ${atual.detalhe}` : ''}` : ''}
	</span>
	{#if pontos.length > 0}
		<div class="bars-axis">
			<span>{pontos[0].rotulo}</span>
			<span>{pontos[pontos.length - 1].rotulo}</span>
		</div>
	{/if}
</div>

<style>
	.grafico {
		position: relative;
	}
	.bars {
		position: relative;
		display: flex;
		align-items: flex-end;
		gap: 3px;
		padding-top: 4px;
		border-bottom: 1px solid hsl(var(--border));
		outline: none;
		touch-action: pan-y;
	}
	.bars:focus-visible {
		box-shadow: 0 0 0 2px hsl(var(--ring));
		border-radius: 4px;
	}
	.linha-max {
		position: absolute;
		inset: 4px 0 auto 0;
		border-top: 1px dashed hsl(var(--border));
		pointer-events: none;
	}
	.linha-max span {
		position: absolute;
		right: 0;
		top: -8px;
		padding-left: 4px;
		font-size: 10px;
		line-height: 1;
		color: hsl(var(--muted-foreground));
		background: hsl(var(--card));
	}
	.bar-col {
		position: relative;
		flex: 1;
		display: flex;
		align-items: flex-end;
		height: 100%;
		cursor: default;
	}
	.bar {
		width: 100%;
		min-height: 2px;
		background: hsl(var(--primary));
		border-radius: 3px 3px 0 0;
		transition:
			height 400ms ease,
			opacity 150ms ease;
	}
	.bar.zero {
		background: hsl(var(--muted-foreground) / 0.35);
	}
	.bar-col.apagada .bar {
		opacity: 0.45;
	}
	.bar-col.ativa .bar {
		box-shadow: 0 0 0 1px hsl(var(--foreground) / 0.5);
	}
	.tooltip {
		position: absolute;
		bottom: calc(100% + 6px);
		z-index: 2;
		display: flex;
		flex-direction: column;
		gap: 1px;
		padding: 6px 10px;
		border-radius: 8px;
		background: hsl(var(--popover));
		color: hsl(var(--popover-foreground));
		border: 1px solid hsl(var(--border));
		box-shadow: 0 4px 14px hsl(0 0% 0% / 0.18);
		white-space: nowrap;
		pointer-events: none;
		transform: translateX(-50%);
	}
	.tooltip.inicio {
		transform: translateX(-12px);
	}
	.tooltip.fim {
		transform: translateX(calc(-100% + 12px));
	}
	.tt-rotulo {
		font-size: 11px;
		color: hsl(var(--muted-foreground));
	}
	.tt-valor {
		font-size: 13px;
		font-weight: 700;
	}
	.tt-detalhe {
		font-size: 11px;
		color: hsl(var(--muted-foreground));
	}
	.bars-axis {
		display: flex;
		justify-content: space-between;
		margin-top: 6px;
		font-size: 11px;
		color: hsl(var(--muted-foreground));
	}
	@media (prefers-reduced-motion: reduce) {
		.bar {
			transition: none;
		}
	}
</style>
