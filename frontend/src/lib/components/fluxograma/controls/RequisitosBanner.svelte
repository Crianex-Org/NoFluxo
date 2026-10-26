<script lang="ts">
	import {
		LoaderCircle,
		GraduationCap,
		Scale,
		Check,
		X,
		Minus,
		TriangleAlert,
		BookOpen,
		ClipboardList,
		ChevronDown,
		ListChecks
	} from 'lucide-svelte';
	import MudancaCursoPopup from './MudancaCursoPopup.svelte';
	import type { Requisito, StatusRequisito } from './requisitos-banner';

	type Tom = 'roxo' | 'verde' | 'laranja' | 'azul' | 'vermelho';
	type Props = {
		tipo: 'dupla' | 'mudanca';
		requisitos: Requisito[];
		avaliacaoPronta: boolean;
		carregando: boolean;
		temIntegralizacao: boolean;
	};
	let { tipo, requisitos, avaliacaoPronta, carregando, temIntegralizacao }: Props = $props();
	let detalhesAbertos = $state(false);
	let toastAberto = $state(false);

	const variantes = {
		dupla: {
			titulo: 'Requisitos de dupla diplomação',
			Icone: GraduationCap,
			cor: 'text-emerald-400',
			id: 'detalhes-dupla-diplomacao',
			espacoEstado: 'mt-3',
			detalhesClass: 'space-y-4 pt-1'
		},
		mudanca: {
			titulo: 'Requisitos de mudança de curso',
			Icone: Scale,
			cor: 'text-cyan-400',
			id: 'detalhes-requisitos',
			espacoEstado: '',
			detalhesClass:
				'mt-3 space-y-4 rounded-xl border border-white/10 bg-[#0b0b0e]/90 p-3 shadow-lg sm:p-5'
		}
	};
	let config = $derived(variantes[tipo]);

	let grupos = $derived.by(() => {
		const grupos: Record<StatusRequisito, Requisito[]> = {
			ok: [],
			fail: [],
			unknown: [],
			manual: []
		};
		for (const requisito of requisitos) grupos[requisito.status].push(requisito);
		return grupos;
	});
	let cumpridos = $derived(grupos.ok);
	let naoCumpridos = $derived(grupos.fail);
	let aConferir = $derived(grupos.unknown);
	let doEdital = $derived(grupos.manual);
	let totalVerificaveis = $derived(requisitos.length - doEdital.length);
	let pctProgresso = $derived(
		totalVerificaveis > 0 ? (cumpridos.length / totalVerificaveis) * 100 : 0
	);

	const vereditos = {
		apto: { texto: 'APTO', Icone: Check, tom: 'verde' },
		'nao-apto': { texto: 'NÃO APTO', Icone: X, tom: 'vermelho' },
		incompleto: { texto: 'INCOMPLETO', Icone: Minus, tom: 'azul' }
	} satisfies Record<string, { texto: string; Icone: typeof Check; tom: Tom }>;
	let status = $derived<keyof typeof vereditos>(
		naoCumpridos.length > 0 ? 'nao-apto' : aConferir.length > 0 ? 'incompleto' : 'apto'
	);
	let veredito = $derived(vereditos[status]);
	let toastMensagem = $derived(
		status === 'apto'
			? 'Você atende a todos os requisitos verificados.'
			: status === 'nao-apto'
				? `${naoCumpridos.length} requisito(s) não cumprido(s). Veja os detalhes${tipo === 'mudanca' ? ' abaixo' : ''}.`
				: 'Alguns dados não puderam ser verificados. Veja "A conferir".'
	);
	$effect(() => {
		toastAberto = avaliacaoPronta;
	});

	const tons: Record<Tom, { card: string; icone: string; texto: string; borda: string }> = {
		roxo: {
			card: 'border-[#2a2142] bg-[#1d1630]',
			icone: 'bg-[#2c1f4a] text-[#b57bff]',
			texto: 'text-[#c9a6ff]',
			borda: 'border-[#2a2142]'
		},
		verde: {
			card: 'border-[#1a3a2b] bg-[#0f2319]',
			icone: 'bg-emerald-500/10 text-emerald-400',
			texto: 'text-emerald-400',
			borda: 'border-[#1a3a2b]'
		},
		laranja: {
			card: 'border-[#3b2518] bg-[#2a1a12]',
			icone: 'bg-orange-500/10 text-orange-400',
			texto: 'text-orange-400',
			borda: 'border-[#3b2518]'
		},
		azul: {
			card: 'border-[#1c2c48] bg-[#111c30]',
			icone: 'bg-[#16294d] text-[#4a90ff]',
			texto: 'text-[#6aa5ff]',
			borda: 'border-[#1c2c48]'
		},
		vermelho: {
			card: 'border-[#3d1a20] bg-[#2a1216]',
			icone: 'bg-[#4a1a22] text-[#ff4d5e]',
			texto: 'text-[#ff6b7a]',
			borda: 'border-[#3d1a20]'
		}
	};
</script>

{#snippet detalhes()}
	{#if detalhesAbertos && avaliacaoPronta}
		<section
			id={config.id}
			aria-label="Detalhes dos {config.titulo.toLowerCase()}"
			class={config.detalhesClass}
		>
			<div class="grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-3">
				{@render stat(totalVerificaveis, 'Verificáveis', 'roxo', BookOpen)}
				{@render stat(cumpridos.length, 'Cumpridos', 'verde', Check)}
				{@render stat(naoCumpridos.length, 'Não cumpridos', 'laranja', TriangleAlert)}
				{@render stat(aConferir.length, 'A conferir', 'azul', ClipboardList)}
			</div>

			<div class="space-y-2">
				{@render acordeao('Requisitos não cumpridos', naoCumpridos, 'laranja')}
				{@render acordeao('Requisitos cumpridos', cumpridos, 'verde')}
				{@render acordeao('A conferir (dados ausentes)', aConferir, 'azul')}
				{@render acordeao('Conferir no edital', doEdital, 'roxo')}
			</div>

			<p class="text-xs leading-relaxed text-white/40">
				Este resultado é indicativo. A decisão oficial depende das regras institucionais, do
				histórico no SIGAA e do edital vigente.
			</p>
		</section>
	{/if}
{/snippet}

{#snippet stat(valor: number, label: string, tom: Tom, Icone: typeof Check)}
	<div class="flex flex-col items-center rounded-xl border px-3 py-4 text-center {tons[tom].card}">
		<span class="mb-2 flex h-8 w-8 items-center justify-center rounded-full {tons[tom].icone}">
			<Icone class="h-4 w-4" />
		</span>
		<span class="text-2xl font-bold text-white">{valor}</span>
		<span class="mt-0.5 text-[11px] text-white/50">{label}</span>
	</div>
{/snippet}

{#snippet acordeao(titulo: string, itens: Requisito[], tom: Tom)}
	{#if itens.length}
		<details class="group rounded-xl border {tons[tom].card}">
			<summary
				class="flex cursor-pointer list-none items-center justify-between px-4 py-3 text-sm font-medium [&::-webkit-details-marker]:hidden {tons[
					tom
				].texto}"
			>
				<span>{titulo} ({itens.length})</span>
				<ChevronDown class="h-4 w-4 transition-transform duration-200 group-open:rotate-180" />
			</summary>
			<ul class="space-y-3 border-t px-4 py-3 {tons[tom].borda}">
				{#each itens as r (r.id)}
					<li class="text-[12px]">
						<div class="flex items-center justify-between gap-2">
							<span class="font-medium text-white/90">{r.titulo}</span>
							{#if r.valor}<span class="font-mono text-[10px] text-white/60">{r.valor}</span>{/if}
						</div>
						<p class="mt-0.5 leading-relaxed text-white/55">{r.detalhe}</p>
					</li>
				{/each}
			</ul>
		</details>
	{/if}
{/snippet}

<div
	class="rounded-xl border border-white/12 bg-black/35 p-3.5 text-sm shadow-lg backdrop-blur-md sm:p-4"
>
	<div class="flex flex-wrap items-center justify-between gap-2">
		<h3 class="flex items-center gap-2 font-semibold">
			<config.Icone class="h-4 w-4 shrink-0 {config.cor}" />
			{config.titulo}
		</h3>

		{#if avaliacaoPronta}
			<span
				class="inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold {tons[
					veredito.tom
				].card} {tons[veredito.tom].texto}"
			>
				<veredito.Icone class="h-3 w-3" />
				{veredito.texto}
			</span>
		{/if}
	</div>

	{#if carregando}
		<div
			class="{config.espacoEstado} flex items-center gap-2 rounded-lg border border-white/10 bg-white/[0.04] px-3 py-4 text-xs opacity-70"
		>
			<LoaderCircle class="h-4 w-4 shrink-0 animate-spin {config.cor}" />
			Analisando seu histórico…
		</div>
	{:else if !temIntegralizacao}
		<p class="{config.espacoEstado} text-xs opacity-60">
			Carregue a integralização para ver o indicativo de elegibilidade.
		</p>
	{:else if avaliacaoPronta}
		<div class="mt-3 space-y-3">
			<div class="flex flex-wrap items-center justify-between gap-2">
				<p class="text-xs text-white/60">
					{cumpridos.length} de {totalVerificaveis} requisitos cumpridos
				</p>
				<span class="text-xs text-white/50">{Math.round(pctProgresso)}% concluído</span>
			</div>

			<div
				class="h-1.5 overflow-hidden rounded-full bg-white/10"
				role="progressbar"
				aria-label="Progresso dos requisitos cumpridos"
				aria-valuemin={0}
				aria-valuemax={totalVerificaveis}
				aria-valuenow={cumpridos.length}
			>
				<div
					class="h-full rounded-full bg-purple-500 transition-all duration-300"
					style:width="{pctProgresso}%"
				></div>
			</div>

			<button
				type="button"
				aria-expanded={detalhesAbertos}
				aria-controls={config.id}
				onclick={() => (detalhesAbertos = !detalhesAbertos)}
				class="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-purple-600 px-4 py-3 text-sm font-semibold text-white shadow-lg shadow-purple-950/20 transition-colors hover:bg-purple-500 focus-visible:ring-2 focus-visible:ring-purple-400 focus-visible:ring-offset-2 focus-visible:ring-offset-[#0b0b0e] focus-visible:outline-none"
			>
				<ListChecks class="h-4 w-4 shrink-0" />
				{detalhesAbertos ? 'Ocultar detalhes' : 'Ver detalhes dos requisitos'}
			</button>

			{#if tipo === 'dupla'}
				{@render detalhes()}
			{/if}
		</div>
	{/if}
</div>

{#if tipo === 'mudanca'}
	{@render detalhes()}
{/if}

<MudancaCursoPopup bind:open={toastAberto} mensagem={toastMensagem} />
