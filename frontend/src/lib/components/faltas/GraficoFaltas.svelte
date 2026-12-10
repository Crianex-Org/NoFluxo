<script lang="ts">
	/**
	 * Faltas acumuladas por data contra a linha do limite (25% da CH). Uma série
	 * só: sem caixa de legenda — o título nomeia a linha e o limite tem rótulo
	 * direto. Passar o mouse (ou o dedo) mostra a data e o total daquele ponto.
	 * O histórico logo abaixo, na tela, é a visão em tabela dos mesmos dados.
	 */
	import { formatarData, formatarDataCurta, type PeriodoLetivo } from '$lib/utils/faltas';

	let {
		serie,
		limite,
		periodo = null,
		hoje
	}: {
		serie: Array<{ data: string; total: number }>;
		limite: number;
		periodo?: PeriodoLetivo | null;
		hoje: string;
	} = $props();

	const W = 360;
	const H = 180;
	const M = { l: 30, r: 12, t: 14, b: 26 };

	function dias(iso: string): number {
		const [y, m, d] = iso.split('-').map(Number);
		return Date.UTC(y, m - 1, d) / 86_400_000;
	}

	// Eixo X em tempo real (não por índice): do início do semestre até hoje (ou
	// até o fim, se já passou). Sem calendário, do primeiro registro até hoje.
	const x0 = $derived(periodo?.inicio ?? serie[0]?.data ?? hoje);
	const x1Bruto = $derived(periodo ? (hoje < periodo.fim ? hoje : periodo.fim) : hoje);
	const x1 = $derived(dias(x1Bruto) > dias(x0) ? x1Bruto : x0);
	const yMax = $derived(Math.max(limite, serie.at(-1)?.total ?? 0, 1) * 1.15);

	const X = (iso: string) => {
		const span = Math.max(1, dias(x1) - dias(x0));
		return M.l + ((dias(iso) - dias(x0)) / span) * (W - M.l - M.r);
	};
	const Y = (v: number) => M.t + (1 - v / yMax) * (H - M.t - M.b);

	// Degraus: a contagem só muda no dia da falta.
	const caminho = $derived.by(() => {
		if (serie.length === 0) return '';
		let d = `M${X(x0).toFixed(1)},${Y(0).toFixed(1)}`;
		let ant = 0;
		for (const p of serie) {
			d += ` L${X(p.data).toFixed(1)},${Y(ant).toFixed(1)} L${X(p.data).toFixed(1)},${Y(p.total).toFixed(1)}`;
			ant = p.total;
		}
		d += ` L${X(x1).toFixed(1)},${Y(ant).toFixed(1)}`;
		return d;
	});

	const ticksY = $derived([...new Set([0, Math.round(limite / 2), limite])].filter((v) => v >= 0));

	let ativo = $state<number | null>(null);

	function aoMover(e: PointerEvent) {
		const svg = e.currentTarget as SVGSVGElement;
		const r = svg.getBoundingClientRect();
		const px = ((e.clientX - r.left) / r.width) * W;
		let melhor: number | null = null;
		let dist = Infinity;
		serie.forEach((p, i) => {
			const dx = Math.abs(X(p.data) - px);
			if (dx < dist) {
				dist = dx;
				melhor = i;
			}
		});
		ativo = dist < 40 ? melhor : null;
	}

	const pontoAtivo = $derived(ativo != null ? serie[ativo] : null);
</script>

<figure class="relative">
	<figcaption class="mb-2 flex items-baseline justify-between gap-2">
		<span class="text-sm font-semibold text-foreground">Faltas acumuladas</span>
		<span class="text-xs text-muted-foreground">em aulas, por data</span>
	</figcaption>

	{#if serie.length === 0}
		<div class="mg-sunken flex h-32 items-center justify-center rounded-xl px-4 text-center text-sm text-muted-foreground">
			Nenhuma falta registrada. Quando você registrar, a evolução aparece aqui.
		</div>
	{:else}
		<!-- svelte-ignore a11y_no_static_element_interactions -->
		<svg
			viewBox="0 0 {W} {H}"
			class="h-auto w-full touch-pan-y select-none"
			role="img"
			aria-label="Faltas acumuladas: {serie.at(-1)?.total} de {limite} permitidas, em {serie.length} datas."
			onpointermove={aoMover}
			onpointerdown={aoMover}
			onpointerleave={() => (ativo = null)}
		>
			{#each ticksY as v (v)}
				<line x1={M.l} x2={W - M.r} y1={Y(v)} y2={Y(v)} class="stroke-border" stroke-width="1" />
				<text x={M.l - 6} y={Y(v) + 3.5} text-anchor="end" class="fill-muted-foreground text-[10px]">{v}</text>
			{/each}

			<!-- Limite: linha de referência tracejada com rótulo direto. -->
			<line
				x1={M.l}
				x2={W - M.r}
				y1={Y(limite)}
				y2={Y(limite)}
				class="stroke-red-600 dark:stroke-red-400"
				stroke-width="1.5"
				stroke-dasharray="5 4"
			/>
			<text x={W - M.r} y={Y(limite) - 5} text-anchor="end" class="fill-foreground text-[10px] font-semibold">
				Limite ({limite})
			</text>

			<path d={caminho} fill="none" class="stroke-blue-600 dark:stroke-blue-400" stroke-width="2" stroke-linejoin="round" />

			{#each serie as p, i (p.data)}
				<circle
					cx={X(p.data)}
					cy={Y(p.total)}
					r={ativo === i ? 5 : 4}
					class="fill-blue-600 stroke-card dark:fill-blue-400"
					stroke-width="2"
				/>
			{/each}

			{#if pontoAtivo}
				<line
					x1={X(pontoAtivo.data)}
					x2={X(pontoAtivo.data)}
					y1={M.t}
					y2={H - M.b}
					class="stroke-muted-foreground/50"
					stroke-width="1"
				/>
			{/if}

			<text x={M.l} y={H - 8} text-anchor="start" class="fill-muted-foreground text-[10px]">{formatarDataCurta(x0)}</text>
			<text x={W - M.r} y={H - 8} text-anchor="end" class="fill-muted-foreground text-[10px]">
				{x1 === hoje ? 'hoje' : formatarDataCurta(x1)}
			</text>
		</svg>

		{#if pontoAtivo}
			<div
				class="mg-overlay pointer-events-none absolute top-8 rounded-lg px-2.5 py-1.5 text-xs shadow-lg"
				style="left: clamp(0px, calc({(X(pontoAtivo.data) / W) * 100}% - 60px), calc(100% - 120px)); width: 120px;"
				role="status"
			>
				<div class="font-semibold text-foreground">{formatarData(pontoAtivo.data)}</div>
				<div class="text-muted-foreground">{pontoAtivo.total} de {limite} faltas</div>
			</div>
		{/if}
	{/if}
</figure>
