<script lang="ts">
	import { LoaderCircle, Scale, Check, X, Minus, TriangleAlert, 
		BookOpen, ClipboardList, ChevronDown, ListChecks } from 'lucide-svelte';
	import type { CargaHorariaIntegralizada, DadosFluxogramaUser } from '$lib/types/user';
	import type { IntegralizacaoResult } from '$lib/types/matriz';
	import MudancaCursoPopup from './MudancaCursoPopup.svelte';
	import {
		avaliarRequisitosMudancaCurso,
		type AvaliacaoMudancaCurso
	} from '$lib/services/mudanca-curso-requisitos.service';
	// import type { effect } from 'zod/v3';
	import Modal from '$lib/components/fluxograma/modal/RequisitosMudancaCursoModal.svelte'
	let detalhesAbertos = $state(false);
	type Props = {
		dadosFluxograma: DadosFluxogramaUser;
		integralizacao: IntegralizacaoResult | null;
		integralizacaoOrigem?: IntegralizacaoResult | null;
		cargaHorariaIntegralizada?: CargaHorariaIntegralizada | null;
		integralizacaoLoading?: boolean;
	};
	let { dadosFluxograma, integralizacao, 
		integralizacaoOrigem, cargaHorariaIntegralizada = null, integralizacaoLoading = false }: Props = $props();

	type Status = 'ok' | 'fail' | 'unknown' | 'manual';
	type Tom = 'roxo' | 'verde' | 'laranja' | 'azul' | 'vermelho';
	type Requisito = {
		id: String;
		grupo: 'origem' | 'destino' | 'edital';
		titulo: string;
		detalhe: string;
		valor?: string;
		status: Status;
	};	
	
	let avaliacao = $state<AvaliacaoMudancaCurso | null>(null);
	let avaliacaoRodando = $state(false);
	let modalAberto = $state(false);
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
			const r = await avaliarRequisitosMudancaCurso(
				dadosFluxograma, integralizacao, integralizacaoOrigem, cargaHorariaIntegralizada
			);
			if (id !== seq) return;
			avaliacao = r;
			avaliacaoRodando = false;
		})();
	});

		function pctFmt(v: number | null): string {
		if (v === null) return '—';
		return `${(v * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`;
	}

	const impeditivo = (v: boolean | null): Status => (v === null ? 'unknown' : v ? 'fail' : 'ok');

let requisitos = $derived.by<Requisito[]>(() => {
		if (!avaliacao) return [];
		const { origem: o, destino: d } = avaliacao;
		const faltam = o.codigosPendentes.length;

		const lista: Requisito[] = [
			{
				id: 'obrig12',
				grupo: 'origem',
				titulo: 'Obrigatórias dos 1º e 2º períodos',
				valor: `${o.obrigatoriosConcluidos}/${o.obrigatoriosPeriodos12Total}`,
				status: !o.podeAvaliar ? 'unknown' : faltam === 0 ? 'ok' : 'fail',
				detalhe: !o.podeAvaliar
					? 'Não foi possível carregar a grade do curso de origem.'
					: faltam === 0
						? 'Todas as obrigatórias dos dois primeiros semestres do curso de origem foram integralizadas.'
						: `Faltam ${faltam}: ${o.codigosPendentes.slice(0, 5).join(', ')}${faltam > 5 ? '…' : ''}`
			},
			{
				id: 'ch75',
				grupo: 'origem',
				titulo: 'Carga horária concluída abaixo de 75%',
				valor: o.percentualCargaConcluida !== null ? `${o.percentualCargaConcluida.toLocaleString('pt-BR')}%` : undefined,
				status: impeditivo(o.ultrapassou75PorcentoCarga),
				detalhe:
					o.ultrapassou75PorcentoCarga === null
						? 'Não foi possível calcular o percentual de carga concluída.'
						: o.ultrapassou75PorcentoCarga
							? 'Impeditivo: você já concluiu 75% ou mais da carga do curso de origem.'
							: 'Dentro do limite permitido.'
			},
			{
				id: 'tempo50',
				grupo: 'origem',
				titulo: 'Tempo de permanência abaixo de 50% do prazo',
				valor: o.semestresCursados !== null && o.prazoMaximoSemestres !== null
					? `${o.semestresCursados}/${o.prazoMaximoSemestres} semestres`
					: undefined,
				status: impeditivo(o.ultrapassou50PorcentoTempo),
				detalhe:
					o.ultrapassou50PorcentoTempo === null
						? 'Não foi possível obter os semestres cursados ou o prazo máximo da matriz de origem.'
						: o.ultrapassou50PorcentoTempo
							? 'Impeditivo: você atingiu 50% ou mais do prazo máximo.'
							: 'Dentro do limite permitido.'
			},
			{
				id: 'chDestino',
				grupo: 'destino',
				titulo: `Mínimo de ${d.minimoHorasInstitucional} h no curso pretendido`,
				valor: `${d.horasObrigatoriasEOptativas.toLocaleString('pt-BR')} h`,
				status: d.atendeCargaDestino ? 'ok' : 'fail',
				detalhe: d.atendeCargaDestino
					? 'Carga horária mínima atingida (obrigatórias + optativas).'
					: `Faltam ${Math.max(0, d.minimoHorasInstitucional - d.horasObrigatoriasEOptativas).toLocaleString('pt-BR')} h.`
			},
			{
				id: 'vaga',
				grupo: 'edital',
				titulo: 'Vaga remanescente no curso pretendido',
				status: 'manual',
				detalhe: 'Depende da oferta do edital vigente.'
			},
			{
				id: 'unica',
				grupo: 'edital',
				titulo: 'Mudança de curso feita apenas uma vez',
				status: 'manual',
				detalhe: 'Não consta no histórico carregado. Confirme que você ainda não usou essa autorização.'
			}
		];

		if (d.requerHabilidadeEspecifica) {
			lista.push({
				id: 'phe',
				grupo: 'edital',
				titulo: 'Certificação na Prova de Habilidade Específica (PHE)',
				status: 'manual',
				detalhe: 'Exigida para Música (licenciatura e bacharelado), dentro do prazo de validade.'
			});
		}
		return lista;
	});

	let cumpridos = $derived(requisitos.filter((r) => r.status === 'ok'));
	let naoCumpridos = $derived(requisitos.filter((r) => r.status === 'fail'));
	let aConferir = $derived(requisitos.filter((r) => r.status === 'unknown'));
	let doEdital = $derived(requisitos.filter((r) => r.status === 'manual'));
	let totalVerificaveis = $derived(requisitos.filter((r) => r.status !== 'manual').length);

	let veredito = $derived<'apto' | 'nao-apto' | 'incompleto'>(
		naoCumpridos.length > 0
			? 'nao-apto'
			: requisitos.some((r) => r.status === 'unknown')
				? 'incompleto'
				: 'apto'
	);

	let toastAberto = $state(false);

$effect(() => {
	toastAberto = !!avaliacao && !avaliacaoRodando;
});

let toastMensagem = $derived(
	veredito === 'apto'
		? 'Você atende a todos os requisitos verificados.'
		: veredito === 'nao-apto'
			? `${naoCumpridos.length} requisito(s) não cumprido(s). Veja os detalhes abaixo.`
			: 'Alguns dados não puderam ser verificados. Veja "A conferir".'
);

	const tons: Record<Tom, { card: string; icone: string; texto: string; borda: string }> = {
	roxo:    { card: 'border-[#2a2142] bg-[#1d1630]', icone: 'bg-[#2c1f4a] text-[#b57bff]', texto: 'text-[#c9a6ff]', borda: 'border-[#2a2142]' },
	verde:   { card: 'border-[#1a3a2b] bg-[#0f2319]', icone: 'bg-emerald-500/10 text-emerald-400', texto: 'text-emerald-400', borda: 'border-[#1a3a2b]' },
	laranja: { card: 'border-[#3b2518] bg-[#2a1a12]', icone: 'bg-orange-500/10 text-orange-400', texto: 'text-orange-400', borda: 'border-[#3b2518]' },
	azul:    { card: 'border-[#1c2c48] bg-[#111c30]', icone: 'bg-[#16294d] text-[#4a90ff]', texto: 'text-[#6aa5ff]', borda: 'border-[#1c2c48]' },
	vermelho: { card: 'border-[#3d1a20] bg-[#2a1216]', icone: 'bg-[#4a1a22] text-[#ff4d5e]', texto: 'text-[#ff6b7a]', borda: 'border-[#3d1a20]' }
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
			<Scale class="h-4 w-4 shrink-0 text-cyan-400" />
			Requisitos de mudança de curso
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
		<div class="flex items-center gap-2 rounded-lg border border-white/10 bg-white/[0.04] px-3 py-4 text-xs opacity-70">
			<LoaderCircle class="h-4 w-4 shrink-0 animate-spin text-cyan-400" />
			Analisando seu histórico…
		</div>
	{:else if !integralizacao}
		<p class="text-xs opacity-60">Carregue a integralização para ver o indicativo de elegibilidade.</p>
	{:else if avaliacao}
	<!-- <div class="mt-3 flex flex-wrap items-center justify-between gap-2">
			<p class="text-xs text-white/60">
				{cumpridos.length} de {totalVerificaveis} requisitos cumpridos
			</p>

			<button
				type="button"
				onclick={() => (modalAberto = true)}
				class="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-medium text-white/80 transition-colors hover:bg-white/10 hover:text-white"
			>
				<ListChecks class="h-3.5 w-3.5" />
				Ver detalhes
			</button>
		</div>
	{/if} -->

<div class="mt-3 space-y-3">
  <div class="flex flex-wrap items-center justify-between gap-2">
    <p class="text-xs text-white/60">
      {cumpridos.length} de {totalVerificaveis} requisitos cumpridos
    </p>

    <span class="text-xs text-white/50">
      {Math.round(
        totalVerificaveis > 0
          ? (cumpridos.length / totalVerificaveis) * 100
          : 0
      )}% concluído
    </span>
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
      style:width="{totalVerificaveis > 0
        ? (cumpridos.length / totalVerificaveis) * 100
        : 0}%"
    ></div>
  </div>

 <button
  type="button"
  aria-expanded={detalhesAbertos}
  aria-controls="detalhes-requisitos"
  onclick={() => (detalhesAbertos = !detalhesAbertos)}
  class="flex min-h-11 w-full items-center justify-center gap-2
    rounded-xl bg-purple-600 px-4 py-3 text-sm font-semibold
    text-white shadow-lg shadow-purple-950/20
    transition-colors hover:bg-purple-500
    focus-visible:outline-none focus-visible:ring-2
    focus-visible:ring-purple-400 focus-visible:ring-offset-2
    focus-visible:ring-offset-[#0b0b0e]"
>
  <ListChecks class="h-4 w-4 shrink-0" />

  {detalhesAbertos ? 'Ocultar detalhes' : 'Ver detalhes dos requisitos'}

  <!-- <ChevronDown
    class="h-4 w-4 shrink-0 transition-transform duration-200"
    class:rotate-180={detalhesAbertos}
  /> -->
</button>
</div>

{/if}
</div>

<!-- <Modal bind:open={modalAberto} titulo="Detalhes dos requisitos">
	<div class="grid grid-cols-2 gap-3 sm:grid-cols-4">
		{@render stat(totalVerificaveis, 'Requisitos', 'roxo', BookOpen)}
		{@render stat(cumpridos.length, 'Cumpridos', 'verde', Check)}
		{@render stat(naoCumpridos.length, 'Não cumpridos', 'laranja', TriangleAlert)}
		{@render stat(aConferir.length, 'A conferir', 'azul', ClipboardList)}
	</div>

	<div class="mt-4 space-y-2">
		{@render acordeao('Requisitos não cumpridos', naoCumpridos, 'laranja')}
		{@render acordeao('Requisitos cumpridos', cumpridos, 'verde')}
		{@render acordeao('A conferir (dados ausentes)', aConferir, 'azul')}
		{@render acordeao('Conferir no edital', doEdital, 'roxo')}
	</div>

	<p class="mt-4 text-[10px] leading-relaxed text-white/40">
		Guia rápido: a decisão oficial segue o PPC, o histórico no SIGAA e o edital vigente.
	</p>
</Modal> -->


{#if detalhesAbertos && avaliacao}
  <section
    id="detalhes-requisitos"
    aria-label="Detalhes dos requisitos de mudança de curso"
    class="mt-3 space-y-4 rounded-xl border border-white/10
      bg-[#0b0b0e]/90 p-3 shadow-lg
      sm:p-5"
  >
    <!-- Resumo dos requisitos -->
    <div class="grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-3">
      {@render stat(totalVerificaveis, 'Verificáveis', 'roxo', BookOpen)}
      {@render stat(cumpridos.length, 'Cumpridos', 'verde', Check)}
      {@render stat(naoCumpridos.length, 'Não cumpridos', 'laranja', TriangleAlert)}
      {@render stat(aConferir.length, 'A conferir', 'azul', ClipboardList)}
    </div>

    <!-- Detalhes agrupados por situação -->
    <div class="space-y-2">
      {@render acordeao(
        'Requisitos não cumpridos',
        naoCumpridos,
        'laranja'
      )}

      {@render acordeao(
        'Requisitos cumpridos',
        cumpridos,
        'verde'
      )}

      {@render acordeao(
        'A conferir (dados ausentes)',
        aConferir,
        'azul'
      )}

      {@render acordeao(
        'Conferir no edital',
        doEdital,
        'roxo'
      )}
    </div>

    <p class="text-xs leading-relaxed text-white/40">
      Este resultado é indicativo. A decisão oficial depende das regras
      institucionais, do histórico no SIGAA e do edital vigente.
    </p>
  </section>
{/if}


<MudancaCursoPopup bind:open={toastAberto} mensagem={toastMensagem} />
