<script lang="ts">
	import {
		LoaderCircle,
		GraduationCap,
		Check,
		X,
		Minus,
		TriangleAlert,
		BookOpen,
		ClipboardList,
		ChevronDown,
		ListChecks
	} from 'lucide-svelte';
	import type { CargaHorariaIntegralizada, DadosFluxogramaUser } from '$lib/types/user';
	import type { IntegralizacaoResult } from '$lib/types/matriz';
	import type { MateriaModel } from '$lib/types/materia';
	import {
		avaliarRequisitosDuplaDiplomacao,
		type AvaliacaoDuplaDiplomacao
	} from '$lib/services/dupla-diplomacao-requisitos.service';
	import MudancaCursoPopup from './MudancaCursoPopup.svelte';

	type Props = {
		dadosFluxograma: DadosFluxogramaUser;
		integralizacao: IntegralizacaoResult | null;
		integralizacaoLoading?: boolean;
		materiasDestino: MateriaModel[];
		/** CH integralizada (PDF/SIGAA) do curso ATUAL do aluno, para o gate de "provável formando". */
		cargaHorariaIntegralizada?: CargaHorariaIntegralizada | null;
	};
	let {
		dadosFluxograma,
		integralizacao,
		integralizacaoLoading = false,
		materiasDestino,
		cargaHorariaIntegralizada = null
	}: Props = $props();

	type Status = 'ok' | 'fail' | 'unknown' | 'manual';
	type Tom = 'roxo' | 'verde' | 'laranja' | 'azul' | 'vermelho';
	type Requisito = {
		id: string;
		grupo: 'formando' | 'destino' | 'ira' | 'edital';
		titulo: string;
		detalhe: string;
		valor?: string;
		status: Status;
	};

	let avaliacao = $state<AvaliacaoDuplaDiplomacao | null>(null);
	let avaliacaoRodando = $state(false);
	let detalhesAbertos = $state(false);
	let seq = 0;

	$effect(() => {
		const id = ++seq;
		(async () => {
			if (!integralizacao || integralizacaoLoading) {
				avaliacao = null;
				if (id === seq) avaliacaoRodando = false;
				return;
			}
			avaliacaoRodando = true;
			avaliacao = null;
			const r = await avaliarRequisitosDuplaDiplomacao(
				dadosFluxograma,
				integralizacao,
				materiasDestino,
				cargaHorariaIntegralizada
			);
			if (id !== seq) return;
			avaliacao = r;
			avaliacaoRodando = false;
		})();
	});

	// Os percentuais do service são frações (0 a 1)
	function pctFmt(v: number | null | undefined): string {
		if (v === null || v === undefined) return '—';
		return `${(v * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`;
	}

	function iraFmt(v: number): string {
		return v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
	}

	let requisitos = $derived.by<Requisito[]>(() => {
		if (!avaliacao) return [];
		const { formando: f, integralizacao: i, ira: r } = avaliacao;

		// ── Provável formando ──
		const formandoStatus: Status =
			!f.podeAvaliar || f.atendeProvavelFormando === null
				? 'unknown'
				: f.atendeProvavelFormando
					? 'ok'
					: 'fail';

		// ── IRA ──
		const iraNumero = typeof r.ira === 'number' ? r.ira : null;
		const iraStatus: Status = iraNumero === null ? 'unknown' : r.atendeIra ? 'ok' : 'fail';

		return [
			{
				id: 'formando',
				grupo: 'formando',
				titulo: 'Provável formando no curso atual',
				valor: formandoStatus === 'unknown' ? undefined : pctFmt(f.pctIntegralizacaoSeConcluir),
				status: formandoStatus,
				detalhe:
					formandoStatus === 'unknown'
						? 'Não conseguimos calcular a CH exigida do seu curso atual. Valide pelo PPC ou atualize seu currículo no perfil.'
						: formandoStatus === 'ok'
							? 'Ao concluir as disciplinas matriculadas, você atinge 100% da CH do curso atual.'
							: `Ao concluir as disciplinas matriculadas, a integralização chegaria a ${pctFmt(f.pctIntegralizacaoSeConcluir)}, abaixo dos 100% exigidos.`
			},
			{
				id: 'integ70',
				grupo: 'destino',
				titulo: 'Mínimo de 70% de integralização no curso pretendido',
				valor: pctFmt(i.pctIntegralizacaoDupla),
				status: i.atende70porcento ? 'ok' : 'fail',
				detalhe: i.atende70porcento
					? 'Atende ao mínimo de 70% (obrigatórias + optativas, sem estágio e complementares no cálculo).'
					: 'Abaixo do mínimo de 70%. Cálculo: obrigatórias + optativas (limitadas ao exigido), sem estágio e complementares.'
			},
			{
				id: 'ira',
				grupo: 'ira',
				titulo: 'IRA igual ou maior que 3,0',
				valor: iraNumero === null ? undefined : iraFmt(iraNumero),
				status: iraStatus,
				detalhe:
					iraStatus === 'unknown'
						? 'Não foi possível ler o seu IRA.'
						: iraStatus === 'ok'
							? 'Atende ao mínimo de 3,0.'
							: 'Abaixo do mínimo de 3,0.'
			},
			{
				id: 'ingresso',
				grupo: 'edital',
				titulo: 'Não ter ingressado no curso atual por dupla diplomação',
				status: 'manual',
				detalhe: 'Não verificamos essa condição. Confira por conta própria.'
			},
			{
				id: 'edital',
				grupo: 'edital',
				titulo: 'Data de referência e vagas do edital',
				status: 'manual',
				detalhe: 'Confira a data de referência oficial da coordenação e as vagas ofertadas no edital vigente.'
			}
		];
	});

	let cumpridos = $derived(requisitos.filter((r) => r.status === 'ok'));
	let naoCumpridos = $derived(requisitos.filter((r) => r.status === 'fail'));
	let aConferir = $derived(requisitos.filter((r) => r.status === 'unknown'));
	let doEdital = $derived(requisitos.filter((r) => r.status === 'manual'));
	let totalVerificaveis = $derived(requisitos.filter((r) => r.status !== 'manual').length);
	let pctProgresso = $derived(totalVerificaveis > 0 ? (cumpridos.length / totalVerificaveis) * 100 : 0);

	let veredito = $derived<'apto' | 'nao-apto' | 'incompleto'>(
		naoCumpridos.length > 0 ? 'nao-apto' : aConferir.length > 0 ? 'incompleto' : 'apto'
	);

	let toastAberto = $state(false);
	$effect(() => {
		toastAberto = !!avaliacao && !avaliacaoRodando;
	});

	let toastMensagem = $derived(
		veredito === 'apto'
			? 'Você atende a todos os requisitos verificados.'
			: veredito === 'nao-apto'
				? `${naoCumpridos.length} requisito(s) não cumprido(s). Veja os detalhes.`
				: 'Alguns dados não puderam ser verificados. Veja "A conferir".'
	);

	const tons: Record<Tom, { card: string; icone: string; texto: string; borda: string }> = {
		roxo:     { card: 'border-[#2a2142] bg-[#1d1630]', icone: 'bg-[#2c1f4a] text-[#b57bff]',        texto: 'text-[#c9a6ff]',   borda: 'border-[#2a2142]' },
		verde:    { card: 'border-[#1a3a2b] bg-[#0f2319]', icone: 'bg-emerald-500/10 text-emerald-400', texto: 'text-emerald-400', borda: 'border-[#1a3a2b]' },
		laranja:  { card: 'border-[#3b2518] bg-[#2a1a12]', icone: 'bg-orange-500/10 text-orange-400',   texto: 'text-orange-400',  borda: 'border-[#3b2518]' },
		azul:     { card: 'border-[#1c2c48] bg-[#111c30]', icone: 'bg-[#16294d] text-[#4a90ff]',        texto: 'text-[#6aa5ff]',   borda: 'border-[#1c2c48]' },
		vermelho: { card: 'border-[#3d1a20] bg-[#2a1216]', icone: 'bg-[#4a1a22] text-[#ff4d5e]',        texto: 'text-[#ff6b7a]',   borda: 'border-[#3d1a20]' }
	};
</script>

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
				class="flex cursor-pointer list-none items-center justify-between px-4 py-3 text-sm font-medium [&::-webkit-details-marker]:hidden {tons[tom].texto}"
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

<div class="rounded-xl border border-white/12 bg-black/35 p-3.5 text-sm shadow-lg backdrop-blur-md sm:p-4">
	<!-- Cabeçalho -->
	<div class="flex flex-wrap items-center justify-between gap-2">
		<h3 class="flex items-center gap-2 font-semibold">
			<GraduationCap class="h-4 w-4 shrink-0 text-emerald-400" />
			Requisitos de dupla diplomação
		</h3>

		{#if avaliacao && !avaliacaoRodando}
			{#if veredito === 'apto'}
				<span class="inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold {tons.verde.card} {tons.verde.texto}">
					<Check class="h-3 w-3" /> APTO
				</span>
			{:else if veredito === 'nao-apto'}
				<span class="inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold {tons.vermelho.card} {tons.vermelho.texto}">
					<X class="h-3 w-3" /> NÃO APTO
				</span>
			{:else}
				<span class="inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold {tons.azul.card} {tons.azul.texto}">
					<Minus class="h-3 w-3" /> INCOMPLETO
				</span>
			{/if}
		{/if}
	</div>

	{#if avaliacaoRodando || integralizacaoLoading}
		<div class="mt-3 flex items-center gap-2 rounded-lg border border-white/10 bg-white/[0.04] px-3 py-4 text-xs opacity-70">
			<LoaderCircle class="h-4 w-4 shrink-0 animate-spin text-emerald-400" />
			Analisando seu histórico…
		</div>
	{:else if !integralizacao}
		<p class="mt-3 text-xs opacity-60">Carregue a integralização para ver o indicativo de elegibilidade.</p>
	{:else if avaliacao}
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
				<div class="h-full rounded-full bg-purple-500 transition-all duration-300" style:width="{pctProgresso}%"></div>
			</div>

			<button
				type="button"
				aria-expanded={detalhesAbertos}
				aria-controls="detalhes-dupla-diplomacao"
				onclick={() => (detalhesAbertos = !detalhesAbertos)}
				class="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-purple-600 px-4 py-3 text-sm font-semibold text-white shadow-lg shadow-purple-950/20 transition-colors hover:bg-purple-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-400 focus-visible:ring-offset-2 focus-visible:ring-offset-[#0b0b0e]"
			>
				<ListChecks class="h-4 w-4 shrink-0" />
				{detalhesAbertos ? 'Ocultar detalhes' : 'Ver detalhes dos requisitos'}
			</button>

			{#if detalhesAbertos}
				<section id="detalhes-dupla-diplomacao" aria-label="Detalhes dos requisitos de dupla diplomação" class="space-y-4 pt-1">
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
						Este resultado é indicativo. A decisão oficial depende das regras institucionais, do histórico no SIGAA e do
						edital vigente.
					</p>
				</section>
			{/if}
		</div>
	{/if}
</div>

<MudancaCursoPopup bind:open={toastAberto} mensagem={toastMensagem} />