<script lang="ts">
	import { Activity, Loader2 } from 'lucide-svelte';
	import type { AnalyticsAcessos } from '$lib/types/dashboard';
	import {
		ATALHOS_PERIODO,
		formatarDia,
		geometriaLinha,
		indiceMaisProximo,
		nomeDaRota,
		resumirDau,
		type AtalhoPeriodo
	} from '$lib/utils/analytics-dashboard';

	/**
	 * Card "Uso do app" (#353): usuários ativos por dia (linha) e telas mais
	 * abertas (barras). O período muda pelos atalhos ou pelas datas; quem busca
	 * os dados é a página (onPeriodo).
	 */
	let {
		dados,
		carregando = false,
		erro = null,
		atalho = 30,
		onAtalho,
		onDatas
	}: {
		dados: AnalyticsAcessos | null;
		carregando?: boolean;
		erro?: string | null;
		/** Atalho ativo; null = período personalizado. */
		atalho?: AtalhoPeriodo | null;
		onAtalho: (dias: AtalhoPeriodo) => void;
		onDatas: (inicio: string, fim: string) => void;
	} = $props();

	const LARGURA = 600;
	const ALTURA = 140;

	const dias = $derived(dados?.dias ?? []);
	const resumo = $derived(resumirDau(dias));
	const linha = $derived(geometriaLinha(dias, LARGURA, ALTURA));
	const maxRota = $derived(Math.max(1, ...(dados?.rotas ?? []).map((r) => r.acessos)));
	const semUso = $derived(dias.every((d) => d.acessos === 0));
	/** A RPC não existe: o PostgREST responde "Could not find the function". */
	const semMigration = $derived(/get_analytics_acessos|could not find the function/i.test(erro ?? ''));
	/** Período que cruza anos mostra o ano nas datas. */
	const comAno = $derived(!!dados && dados.inicio.slice(0, 4) !== dados.fim.slice(0, 4));
	const fmt = (dia: string) => formatarDia(dia, comAno);

	let foco = $state<number | null>(null);
	const pontoFoco = $derived(foco != null ? dias[foco] : null);

	let inicioTexto = $state('');
	let fimTexto = $state('');
	$effect(() => {
		if (dados) {
			inicioTexto = dados.inicio;
			fimTexto = dados.fim;
		}
	});

	function aoMover(e: PointerEvent) {
		const el = e.currentTarget as SVGElement;
		const r = el.getBoundingClientRect();
		if (r.width === 0 || dias.length === 0) return;
		foco = indiceMaisProximo(linha.xs, ((e.clientX - r.left) / r.width) * LARGURA);
	}

	function aoTeclar(e: KeyboardEvent) {
		if (dias.length === 0) return;
		const atual = foco ?? dias.length - 1;
		if (e.key === 'ArrowLeft') foco = Math.max(0, atual - 1);
		else if (e.key === 'ArrowRight') foco = Math.min(dias.length - 1, atual + 1);
		else if (e.key === 'Home') foco = 0;
		else if (e.key === 'End') foco = dias.length - 1;
		else return;
		e.preventDefault();
	}

	function aplicarDatas(e: SubmitEvent) {
		e.preventDefault();
		if (inicioTexto && fimTexto) onDatas(inicioTexto, fimTexto);
	}
</script>

<section class="rounded-xl border border-border bg-card px-5 py-4 text-card-foreground" aria-busy={carregando}>
	<div class="mb-4 flex flex-wrap items-center justify-between gap-3">
		<h2 class="flex items-center gap-2 text-sm font-bold">
			<Activity class="h-4 w-4" /> Uso do app
			{#if carregando}<Loader2 class="h-3.5 w-3.5 animate-spin text-muted-foreground" aria-label="Carregando" />{/if}
		</h2>

		<div class="flex flex-wrap items-center gap-2">
			<div class="flex gap-1 rounded-lg bg-muted p-1" role="group" aria-label="Período">
				{#each ATALHOS_PERIODO as n (n)}
					<button
						type="button"
						aria-pressed={atalho === n}
						onclick={() => onAtalho(n)}
						class="min-h-9 rounded-md px-3 text-xs font-semibold transition-colors
							{atalho === n ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'}"
					>
						{n} dias
					</button>
				{/each}
			</div>
			<form class="flex flex-wrap items-end gap-2" onsubmit={aplicarDatas}>
				<label class="flex flex-col text-[11px] text-muted-foreground">
					De
					<input type="date" bind:value={inicioTexto} max={fimTexto || undefined} class="data" />
				</label>
				<label class="flex flex-col text-[11px] text-muted-foreground">
					Até
					<input type="date" bind:value={fimTexto} min={inicioTexto || undefined} class="data" />
				</label>
				<button
					type="submit"
					disabled={!inicioTexto || !fimTexto}
					class="min-h-9 rounded-md border border-border px-3 text-xs font-semibold hover:bg-muted disabled:opacity-40"
				>
					Ver período
				</button>
			</form>
		</div>
	</div>

	{#if erro && semMigration}
		<p class="text-sm text-muted-foreground">
			Sem dados de uso. Aplique a migration <code>20261117000000_analytics_acessos.sql</code> no Supabase.
		</p>
	{:else if erro}
		<p class="text-sm text-muted-foreground" role="status">
			Não foi possível carregar o uso do app: {erro}
		</p>
	{:else if !dados}
		<p class="text-sm text-muted-foreground">Carregando o uso do app…</p>
	{:else}
		<div class="grid grid-cols-2 gap-4 sm:grid-cols-4">
			<div class="bloco">
				<span class="rotulo">Média de ativos/dia</span>
				<span class="grande">{resumo.media.toLocaleString('pt-BR')}</span>
			</div>
			<div class="bloco">
				<span class="rotulo">Pico</span>
				<span class="grande">{resumo.pico?.usuarios ?? 0}</span>
				<span class="sub">{resumo.pico ? fmt(resumo.pico.dia) : 'sem uso'}</span>
			</div>
			<div class="bloco">
				<span class="rotulo">Ativos em {resumo.ultimo ? fmt(resumo.ultimo.dia) : '—'}</span>
				<span class="grande">{resumo.ultimo?.usuarios ?? 0}</span>
				<span class="sub">dia mais recente do período</span>
			</div>
			<div class="bloco">
				<span class="rotulo">Telas abertas</span>
				<span class="grande">{resumo.totalAcessos.toLocaleString('pt-BR')}</span>
				<span class="sub">logados ou não</span>
			</div>
		</div>

		<div class="mt-5 grid gap-6 lg:grid-cols-[3fr_2fr]">
			<!-- DAU -->
			<figure>
				<figcaption class="mb-2 text-xs font-semibold text-muted-foreground">
					Usuários ativos por dia (logados)
				</figcaption>
				{#if semUso}
					<p class="py-8 text-center text-sm text-muted-foreground">Nenhum acesso registrado no período.</p>
				{:else}
					<div class="relative">
						<svg
							viewBox="0 0 {LARGURA} {ALTURA}"
							preserveAspectRatio="none"
							class="h-36 w-full touch-pan-y overflow-visible outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
							role="slider"
							aria-label="Usuários ativos por dia de {fmt(dados.inicio)} a {fmt(dados.fim)}: média {resumo.media}, pico {resumo.pico?.usuarios ?? 0}. Use as setas para percorrer os dias."
							aria-valuemin={0}
							aria-valuemax={dias.length - 1}
							aria-valuenow={foco ?? dias.length - 1}
							aria-valuetext={(() => {
								const d = dias[foco ?? dias.length - 1];
								return d ? `${fmt(d.dia)}: ${d.usuarios} ativos, ${d.acessos} telas` : '';
							})()}
							tabindex="0"
							onpointermove={aoMover}
							onpointerleave={() => (foco = null)}
							onkeydown={aoTeclar}
							onblur={() => (foco = null)}
						>
							<!-- grade recessiva: base, meio e topo -->
							{#each [0, 0.5, 1] as f (f)}
								<line
									x1="0"
									x2={LARGURA}
									y1={ALTURA * f}
									y2={ALTURA * f}
									class="stroke-border"
									stroke-width="1"
									vector-effect="non-scaling-stroke"
									stroke-dasharray={f === 1 ? undefined : '3 3'}
								/>
							{/each}
							<path
								d={linha.d}
								fill="none"
								class="stroke-primary"
								stroke-width="2"
								stroke-linejoin="round"
								stroke-linecap="round"
								vector-effect="non-scaling-stroke"
							/>
							{#if foco != null}
								<line
									x1={linha.xs[foco]}
									x2={linha.xs[foco]}
									y1="0"
									y2={ALTURA}
									class="stroke-muted-foreground/60"
									stroke-width="1"
									vector-effect="non-scaling-stroke"
								/>
							{/if}
						</svg>
						{#if foco != null}
							<!-- marcador fora do SVG esticado, para ficar redondo -->
							<span
								class="pointer-events-none absolute h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-card bg-primary"
								style="left: {(linha.xs[foco] / LARGURA) * 100}%; top: {(linha.ys[foco] / ALTURA) * 100}%"
							></span>
						{/if}
						<span class="eixo-y top-0">{linha.topo}</span>
						<span class="eixo-y top-1/2 -translate-y-1/2">{linha.topo / 2}</span>
						{#if pontoFoco}
							<div
								class="pointer-events-none absolute -top-2 z-10 -translate-y-full rounded-lg border border-border bg-popover px-2.5 py-1.5 text-xs text-popover-foreground shadow-md"
								style="left: clamp(0px, calc({(linha.xs[foco!] / LARGURA) * 100}% - 4.5rem), calc(100% - 9rem))"
								aria-hidden="true"
							>
								<div class="font-semibold">{fmt(pontoFoco.dia)}</div>
								<div>{pontoFoco.usuarios} ativos · {pontoFoco.acessos} telas</div>
							</div>
						{/if}
					</div>
					<div class="mt-1 flex justify-between text-[11px] text-muted-foreground">
						<span>{fmt(dados.inicio)}</span>
						<span>{fmt(dados.fim)}</span>
					</div>
				{/if}
			</figure>

			<!-- Ranking de rotas -->
			<div>
				<h3 class="mb-2 text-xs font-semibold text-muted-foreground">Telas mais abertas</h3>
				{#if dados.rotas.length === 0}
					<p class="text-sm text-muted-foreground">Sem acessos no período.</p>
				{:else}
					<ol class="flex flex-col gap-1.5">
						{#each dados.rotas as r (r.rota)}
							<li class="grid grid-cols-[minmax(0,9rem)_1fr_auto] items-center gap-2 text-xs" title={r.rota}>
								<span class="truncate text-foreground/85">{nomeDaRota(r.rota)}</span>
								<span class="h-2 rounded-full bg-muted" aria-hidden="true">
									<span class="block h-2 rounded-full bg-primary" style="width: {(r.acessos / maxRota) * 100}%"></span>
								</span>
								<span class="tabular-nums text-muted-foreground">{r.acessos.toLocaleString('pt-BR')}</span>
							</li>
						{/each}
					</ol>
				{/if}
			</div>
		</div>

		<details class="mt-4 text-xs">
			<summary class="cursor-pointer text-muted-foreground hover:text-foreground">Ver dados por dia em tabela</summary>
			<div class="mt-2 max-h-64 overflow-auto">
				<table class="w-full text-left tabular-nums">
					<thead class="text-muted-foreground">
						<tr><th class="py-1 font-medium">Dia</th><th class="font-medium">Ativos</th><th class="font-medium">Telas</th></tr>
					</thead>
					<tbody>
						{#each dias as d (d.dia)}
							<tr class="border-t border-border"><td class="py-1">{fmt(d.dia)}</td><td>{d.usuarios}</td><td>{d.acessos}</td></tr>
						{/each}
					</tbody>
				</table>
			</div>
		</details>

		<p class="mt-3 text-[11px] leading-relaxed text-muted-foreground">
			Ativos = pessoas logadas que abriram ao menos uma tela no dia (não dá para somar dias: o mesmo aluno
			não é identificável entre dias). Telas do admin não entram.
		</p>
	{/if}
</section>

<style>
	.bloco {
		display: flex;
		flex-direction: column;
		gap: 0.125rem;
	}
	.rotulo {
		font-size: 0.75rem;
		color: hsl(var(--muted-foreground));
	}
	.grande {
		font-size: 1.5rem;
		font-weight: 700;
		font-variant-numeric: tabular-nums;
	}
	.sub {
		font-size: 0.6875rem;
		color: hsl(var(--muted-foreground));
	}
	.eixo-y {
		position: absolute;
		left: 0.25rem;
		font-size: 0.625rem;
		color: hsl(var(--muted-foreground));
		pointer-events: none;
	}
	.data {
		min-height: 2.25rem;
		border-radius: 0.375rem;
		border: 1px solid hsl(var(--border));
		background: hsl(var(--background));
		padding: 0 0.5rem;
		font-size: 0.75rem;
		color: hsl(var(--foreground));
	}
</style>
