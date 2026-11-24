<script lang="ts">
	import { ArrowDownRight, ArrowRight, ArrowUpRight, FileUp } from 'lucide-svelte';
	import PerfilCard from './PerfilCard.svelte';
	import { ROUTES } from '$lib/config/routes';
	import { formatarNumeroIra, type MencaoIra } from '$lib/utils/ira-simulador';
	import type { DistribuicaoMencoes, Tendencia, TrajetoriaIra } from '$lib/utils/insights-perfil';

	interface Props {
		distribuicao: DistribuicaoMencoes;
		/** % inteiro, ou null sem menções. */
		taxaAprovacao: number | null;
		trajetoria: TrajetoriaIra;
	}

	let { distribuicao, taxaAprovacao, trajetoria }: Props = $props();

	/** Cores por menção — só tokens do tema (aprovação em verde/primary, reprovação em alerta/destrutivo). */
	const COR_MENCAO: Record<MencaoIra, string> = {
		SS: 'hsl(var(--status-success))',
		MS: 'hsl(var(--primary))',
		MM: 'hsl(var(--primary) / 0.5)',
		MI: 'hsl(var(--status-warning))',
		II: 'hsl(var(--status-danger) / 0.75)',
		SR: 'hsl(var(--destructive))'
	};

	const TENDENCIA: Record<Tendencia, { texto: string; cor: string }> = {
		alta: { texto: 'Em alta', cor: 'hsl(var(--status-success))' },
		queda: { texto: 'Em queda', cor: 'hsl(var(--status-danger))' },
		estavel: { texto: 'Estável', cor: 'hsl(var(--muted-foreground))' }
	};

	const segmentos = $derived(distribuicao.itens.filter((i) => i.quantidade > 0));

	const rotuloDistribuicao = $derived(
		`Distribuição de menções: ${distribuicao.itens
			.map((i) => `${i.mencao} ${i.quantidade}`)
			.join(', ')} (total ${distribuicao.total})`
	);

	// ── Sparkline (geometria de apresentação) ──────────────────────────
	const LARGURA = 300;
	const ALTURA = 72;
	const MARGEM = 8;

	const pontos = $derived(trajetoria.pontos);
	const ultimo = $derived(pontos.length ? pontos[pontos.length - 1] : null);
	const primeiro = $derived(pontos.length ? pontos[0] : null);

	const coords = $derived.by(() => {
		if (!pontos.length) return [] as { x: number; y: number }[];
		const valores = pontos.map((p) => p.ira);
		let min = Math.min(...valores);
		let max = Math.max(...valores);
		// Faixa mínima para não exagerar oscilações pequenas.
		const faixaMinima = 0.5;
		if (max - min < faixaMinima) {
			const meio = (max + min) / 2;
			min = meio - faixaMinima / 2;
			max = meio + faixaMinima / 2;
		}
		const larguraUtil = LARGURA - MARGEM * 2;
		const alturaUtil = ALTURA - MARGEM * 2;
		return pontos.map((p, i) => ({
			x: pontos.length === 1 ? LARGURA / 2 : MARGEM + (i / (pontos.length - 1)) * larguraUtil,
			y: MARGEM + (1 - (p.ira - min) / (max - min)) * alturaUtil
		}));
	});

	const linha = $derived(coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' '));
	const area = $derived(
		coords.length > 1
			? `M${coords[0].x.toFixed(1)},${ALTURA} ${coords
					.map((c) => `L${c.x.toFixed(1)},${c.y.toFixed(1)}`)
					.join(' ')} L${coords[coords.length - 1].x.toFixed(1)},${ALTURA} Z`
			: ''
	);
	const pontoFinal = $derived(coords.length ? coords[coords.length - 1] : null);

	const rotuloTrajetoria = $derived(
		primeiro && ultimo
			? pontos.length === 1
				? `IRA ${formatarNumeroIra(ultimo.ira, 2)} em ${ultimo.periodo}`
				: `Trajetória do IRA: de ${formatarNumeroIra(primeiro.ira, 2)} em ${primeiro.periodo} a ${formatarNumeroIra(ultimo.ira, 2)} em ${ultimo.periodo}`
			: ''
	);
</script>

<PerfilCard titulo="Desempenho" tituloId="titulo-desempenho">
	{#if distribuicao.total > 0}
		<div class="flex items-baseline justify-between gap-3">
			<h3 class="text-foreground text-sm font-medium">Menções</h3>
			{#if taxaAprovacao != null}
				<p class="text-muted-foreground text-xs">
					<span class="text-foreground text-base font-semibold tabular-nums">{taxaAprovacao}%</span>
					de aprovação
				</p>
			{/if}
		</div>

		<div
			class="bg-border mt-2 flex h-3 gap-px overflow-hidden rounded-full dark:bg-foreground/10"
			role="img"
			aria-label={rotuloDistribuicao}
		>
			{#each segmentos as s (s.mencao)}
				<div
					class="h-full"
					style:width="{(s.quantidade / distribuicao.total) * 100}%"
					style:background={COR_MENCAO[s.mencao]}
				></div>
			{/each}
		</div>

		<ul class="mt-3 grid grid-cols-3 gap-x-3 gap-y-1.5 sm:grid-cols-6" aria-hidden="true">
			{#each distribuicao.itens as i (i.mencao)}
				<li class="flex items-center gap-1.5 text-xs {i.quantidade === 0 ? 'opacity-50' : ''}">
					<span class="size-2.5 shrink-0 rounded-sm" style:background={COR_MENCAO[i.mencao]}></span>
					<span class="text-foreground/85 font-medium">{i.mencao}</span>
					<span class="text-muted-foreground tabular-nums">{i.quantidade}</span>
				</li>
			{/each}
		</ul>
	{/if}

	<div class={distribuicao.total > 0 ? 'mt-5 border-t border-border pt-4' : ''}>
		<div class="flex items-baseline justify-between gap-3">
			<h3 class="text-foreground text-sm font-medium">Trajetória do IRA</h3>
			{#if ultimo}
				<p class="flex items-center gap-2 text-xs">
					<span class="text-foreground text-base font-semibold tabular-nums">
						{formatarNumeroIra(ultimo.ira, 2)}
					</span>
					{#if trajetoria.tendencia}
						{@const t = TENDENCIA[trajetoria.tendencia]}
						<span class="inline-flex items-center gap-0.5 font-medium" style:color={t.cor}>
							{#if trajetoria.tendencia === 'alta'}
								<ArrowUpRight class="size-3.5" aria-hidden="true" />
							{:else if trajetoria.tendencia === 'queda'}
								<ArrowDownRight class="size-3.5" aria-hidden="true" />
							{:else}
								<ArrowRight class="size-3.5" aria-hidden="true" />
							{/if}
							{t.texto}
						</span>
					{/if}
				</p>
			{/if}
		</div>

		{#if pontos.length && pontoFinal}
			<svg
				class="mt-2 block h-auto w-full"
				viewBox="0 0 {LARGURA} {ALTURA}"
				role="img"
				aria-label={rotuloTrajetoria}
			>
				{#if area}
					<path d={area} style:fill="hsl(var(--primary) / 0.1)" />
				{/if}
				{#if coords.length > 1}
					<polyline
						points={linha}
						fill="none"
						style:stroke="hsl(var(--primary))"
						stroke-width="2"
						stroke-linejoin="round"
						stroke-linecap="round"
						vector-effect="non-scaling-stroke"
					/>
				{/if}
				<circle
					cx={pontoFinal.x}
					cy={pontoFinal.y}
					r="4.5"
					style:fill="hsl(var(--primary))"
					style:stroke="hsl(var(--card))"
					stroke-width="2"
				/>
			</svg>
			<div class="text-muted-foreground mt-1 flex justify-between text-[0.6875rem] tabular-nums">
				<span>{primeiro?.periodo}</span>
				{#if pontos.length > 1}
					<span>{ultimo?.periodo}</span>
				{/if}
			</div>
		{:else}
			<p class="text-muted-foreground mt-2 text-sm">
				Sem IRA por período no seu histórico.
				<a
					href={ROUTES.UPLOAD_HISTORICO}
					class="text-primary inline-flex items-center gap-1 rounded font-medium underline-offset-2 hover:underline focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:outline-none"
				>
					<FileUp class="size-3.5" aria-hidden="true" />
					Reimporte o histórico
				</a>
				para ver sua evolução.
			</p>
		{/if}
	</div>
</PerfilCard>
