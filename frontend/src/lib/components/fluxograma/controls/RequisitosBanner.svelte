<script lang="ts">
	import {
		LoaderCircle,
		GraduationCap,
		Scale,
		Check,
		X,
		CircleX,
		Minus,
		ChevronDown
	} from 'lucide-svelte';
	import * as Dialog from '$lib/components/ui/dialog';
	import { untrack, onDestroy, onMount, tick } from 'svelte';
	import { toast } from 'svelte-sonner';
	import AnaliseRequisitosDica from './AnaliseRequisitosDica.svelte';
	import type { Requisito, StatusRequisito } from './requisitos-banner';
	import type { Snippet } from 'svelte';

	type Tom = 'roxo' | 'verde' | 'laranja' | 'azul' | 'vermelho';
	type Props = {
		tipo: 'dupla' | 'mudanca';
		requisitos: Requisito[];
		avaliacaoPronta: boolean;
		carregando: boolean;
		temIntegralizacao: boolean;
		erro?: string | null;
		complemento?: Snippet;
	};
	let {
		tipo,
		requisitos,
		avaliacaoPronta,
		carregando,
		temIntegralizacao,
		erro = null,
		complemento
	}: Props = $props();
	let aberto = $state(false);
	let botaoAnalise = $state<HTMLButtonElement | null>(null);
	let dicaAberta = $state(false);
	const instanciaId = $props.id();
	const avisoId = `analise-${instanciaId}`;
	let notificado = false;
	let iniciouProcessamento = false;
	let notificacoesProntas = $state(false);

	// O Toaster global precisa estar inscrito antes do primeiro aviso da página.
	onMount(() => {
		let ativo = true;
		void tick().then(() => {
			if (ativo) notificacoesProntas = true;
		});
		return () => {
			ativo = false;
		};
	});

	function fecharDica() {
		dicaAberta = false;
		try {
			localStorage.setItem(`nofluxo:analise:dica:${tipo}`, 'vista');
		} catch {
			/* Storage opcional. */
		}
	}

	function abrirAnalise() {
		fecharDica();
		toast.dismiss(avisoId);
		aberto = true;
	}

	$effect(() => {
		if (!notificacoesProntas) return;
		const carregandoAgora = carregando;
		const pronta = avaliacaoPronta;
		const falha = erro;
		const temDados = temIntegralizacao;
		const modo = tipo;
		if (carregandoAgora) {
			iniciouProcessamento = true;
			notificado = false;
			dicaAberta = false;
			untrack(() =>
				toast.loading(`Processando ${variantes[modo].titulo.toLowerCase()}…`, { id: avisoId })
			);
			return;
		}
		if (notificado) return;
		if (falha || (iniciouProcessamento && !temDados && !pronta)) {
			notificado = true;
			untrack(() =>
				toast.error(`Não foi possível processar a ${variantes[modo].titulo.toLowerCase()}`, {
					id: avisoId,
					description:
						falha ||
						'Não foi possível carregar a integralização. Tente novamente ou escolha outra matriz.',
					duration: 8000,
					closeButton: true
				})
			);
			return;
		}
		if (!pronta) return;
		notificado = true;
		untrack(() => {
			const titulo = `Simulação de ${variantes[modo].titulo.toLowerCase()} processada`;
			const options = {
				id: avisoId,
				description:
					aConferir.length > 0
						? 'Alguns dados não puderam ser verificados. Confira os detalhes em “Ver análise”.'
						: 'O resultado está em “Ver análise”, junto às informações do curso.',
				duration: 7000,
				closeButton: true,
				action: { label: 'Ver análise', onClick: abrirAnalise }
			};
			if (aConferir.length) toast.warning(titulo, options);
			else toast.success(titulo, options);
			try {
				dicaAberta = localStorage.getItem(`nofluxo:analise:dica:${modo}`) !== 'vista';
			} catch {
				dicaAberta = true;
			}
		});
	});

	onDestroy(() => toast.dismiss(avisoId));

	const variantes = {
		dupla: {
			titulo: 'Dupla diplomação',
			Icone: GraduationCap,
			cor: 'text-status-success'
		},
		mudanca: {
			titulo: 'Mudança de curso',
			Icone: Scale,
			cor: 'text-status-info'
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

	const vereditos = {
		apto: { texto: 'APTO', Icone: Check, tom: 'verde' },
		'nao-apto': { texto: 'NÃO APTO', Icone: X, tom: 'vermelho' },
		incompleto: { texto: 'INCOMPLETO', Icone: Minus, tom: 'azul' }
	} satisfies Record<string, { texto: string; Icone: typeof Check; tom: Tom }>;
	let status = $derived<keyof typeof vereditos>(
		naoCumpridos.length > 0 ? 'nao-apto' : aConferir.length > 0 ? 'incompleto' : 'apto'
	);
	let veredito = $derived(vereditos[status]);
	let tituloResultado = $derived(
		tipo === 'dupla'
			? {
					apto: 'Requisitos verificados atendidos',
					'nao-apto': 'Ainda faltam requisitos',
					incompleto: 'Precisamos de mais dados'
				}[status]
			: veredito.texto
	);
	const tons: Record<Tom, { card: string; texto: string }> = {
		roxo: {
			card: 'border-primary/25 bg-primary/5',
			texto: 'text-ai'
		},
		verde: {
			card: 'border-status-success/30 bg-status-success/10',
			texto: 'text-status-success'
		},
		laranja: {
			card: 'border-status-warning/30 bg-status-warning/10',
			texto: 'text-status-warning'
		},
		azul: {
			card: 'border-status-info/30 bg-status-info/10',
			texto: 'text-status-info'
		},
		vermelho: {
			card: 'border-status-danger/30 bg-status-danger/10',
			texto: 'text-status-danger'
		}
	};
	const destaqueResultado = {
		apto: 'border-status-success/70 bg-status-success/10',
		'nao-apto': 'border-status-danger/70 bg-status-danger/10',
		incompleto: 'border-status-info/70 bg-status-info/10'
	};
	let resultadoClasses = $derived(
		tipo === 'dupla'
			? `border-l-4 shadow-[var(--nf-shadow-card)] ${destaqueResultado[status]}`
			: tons[veredito.tom].card
	);
</script>

{#snippet lista(itens: Requisito[])}
	<ul class="divide-border divide-y">
		{#each itens as requisito (requisito.id)}
			<li class="py-3 first:pt-0 last:pb-0">
				<div class="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
					<p class="text-foreground min-w-0 flex-1 text-sm font-medium">{requisito.titulo}</p>
					{#if requisito.valor}
						<span class="bg-muted text-foreground rounded-md px-2 py-0.5 text-xs font-semibold"
							>{requisito.valor}</span
						>
					{/if}
				</div>
				<p class="text-muted-foreground mt-1 text-sm leading-relaxed">{requisito.detalhe}</p>
			</li>
		{/each}
	</ul>
{/snippet}

{#snippet checklistDupla()}
	<section aria-label="Requisitos de dupla diplomação" class="border-border rounded-xl border px-4">
		<ul class="divide-border divide-y">
			{#each requisitos.filter((requisito) => requisito.status !== 'manual') as requisito (requisito.id)}
				<li class="flex gap-3 py-3">
					<span class="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center">
						{#if requisito.status === 'ok'}
							<Check class="text-status-success h-4 w-4" aria-hidden="true" /><span class="sr-only"
								>Atendido</span
							>
						{:else if requisito.status === 'fail'}
							<CircleX
								class="text-status-danger h-5 w-5"
								strokeWidth={2.5}
								aria-hidden="true"
							/><span class="sr-only">Não atendido</span>
						{:else}
							<Minus class="text-status-info h-4 w-4" aria-hidden="true" /><span class="sr-only"
								>Dados a conferir</span
							>
						{/if}
					</span>
					<div class="min-w-0 flex-1">
						<div class="flex items-start justify-between gap-3 text-sm">
							<p class="text-foreground font-medium">{requisito.titulo}</p>
							{#if requisito.valor}<span class="text-muted-foreground shrink-0 tabular-nums"
									>{requisito.valor}</span
								>{/if}
						</div>
						{#if requisito.status !== 'ok' && (requisito.id !== 'integ70' || requisito.status === 'unknown')}
							<p class="text-muted-foreground mt-1 text-xs leading-relaxed">{requisito.detalhe}</p>
						{/if}
					</div>
				</li>
			{/each}
		</ul>
	</section>
{/snippet}

{#snippet grupo(titulo: string, itens: Requisito[], tom: Tom)}
	{#if itens.length}
		<section class="rounded-xl border p-4 {tons[tom].card}">
			<h3 class="mb-3 text-sm font-semibold {tons[tom].texto}">{titulo} ({itens.length})</h3>
			{@render lista(itens)}
		</section>
	{/if}
{/snippet}

<Dialog.Root
	bind:open={aberto}
	onOpenChange={(open) => {
		if (open) {
			fecharDica();
			toast.dismiss(avisoId);
		}
	}}
>
	<Dialog.Trigger
		bind:ref={botaoAnalise}
		aria-label="Ver análise de {config.titulo.toLowerCase()}"
		class="border-primary/40 bg-primary text-primary-foreground hover:bg-primary/90 focus-visible:outline-ring inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 md:min-h-10 {dicaAberta
			? 'ring-ring ring-offset-background ring-2 ring-offset-2'
			: ''}"
	>
		<config.Icone class="h-4 w-4 shrink-0" aria-hidden="true" />
		<span>Ver análise</span>
		{#if carregando}
			<LoaderCircle class="h-3.5 w-3.5 animate-spin" aria-label="Analisando seu histórico" />
		{:else if avaliacaoPronta}
			<span
				class="bg-primary-foreground/20 rounded px-1.5 py-0.5 text-[10px] tabular-nums"
				aria-label="{cumpridos.length} de {totalVerificaveis} requisitos verificados atendidos"
				>{cumpridos.length}/{totalVerificaveis}</span
			>
		{/if}
	</Dialog.Trigger>

	<Dialog.Content
		showCloseButton={false}
		class="border-border bg-popover text-popover-foreground top-auto bottom-0 left-0 flex max-h-[90dvh] w-full max-w-full translate-x-0 translate-y-0 flex-col gap-0 overflow-hidden rounded-t-2xl rounded-b-none p-0 sm:top-1/2 sm:bottom-auto sm:left-1/2 sm:max-h-[85dvh] sm:max-w-xl sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-2xl"
	>
		<div
			class="bg-muted-foreground/30 mx-auto mt-2 h-1 w-10 shrink-0 rounded-full sm:hidden"
			aria-hidden="true"
		></div>
		<div class="border-border flex shrink-0 items-start justify-between gap-3 border-b p-4 sm:p-5">
			<div class="min-w-0">
				<Dialog.Title class="flex items-center gap-2 text-base font-semibold">
					<config.Icone class="h-5 w-5 shrink-0 {config.cor}" aria-hidden="true" />
					Análise de {config.titulo.toLowerCase()}
				</Dialog.Title>
				<Dialog.Description class="text-muted-foreground mt-1 text-sm">
					{#if tipo === 'dupla'}
						Confira os 3 requisitos para solicitar o segundo curso.
					{:else}
						Simulação com base no seu histórico acadêmico.
					{/if}
				</Dialog.Description>
			</div>
			<Dialog.Close
				class="text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-ring flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg transition-colors focus-visible:outline-2"
				aria-label="Fechar análise"
			>
				<X class="h-5 w-5" />
			</Dialog.Close>
		</div>

		<div
			class="min-h-0 space-y-4 overflow-y-auto overscroll-contain p-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:p-5"
		>
			{#if carregando}
				<p class="text-muted-foreground flex items-center gap-2 py-6 text-sm" role="status">
					<LoaderCircle class="h-5 w-5 animate-spin" /> Analisando seu histórico…
				</p>
			{:else if erro}
				<p
					class="border-status-danger/30 bg-status-danger/10 text-status-danger rounded-xl border p-4 text-sm"
					role="alert"
				>
					{erro}
				</p>
			{:else if !temIntegralizacao}
				<p class="text-muted-foreground py-4 text-sm">
					Carregue a integralização para ver o indicativo de elegibilidade.
				</p>
			{:else if avaliacaoPronta}
				<div class="rounded-xl border p-4 {resultadoClasses}">
					<p
						class="flex items-center gap-2 {tipo === 'dupla'
							? 'text-foreground text-base font-bold'
							: `text-sm font-semibold ${tons[veredito.tom].texto}`}"
					>
						{#if tipo === 'dupla' && status === 'nao-apto'}
							<CircleX class="text-status-danger h-5 w-5 shrink-0" strokeWidth={2.5} />
						{:else}
							<veredito.Icone class="h-4 w-4 shrink-0" />
						{/if}
						{tituloResultado}
					</p>
					{#if tipo !== 'dupla'}
						<p class="text-foreground mt-2 text-sm font-medium">
							{#if status === 'nao-apto'}
								Você ainda não atende a todos os requisitos verificados.
							{:else if status === 'incompleto'}
								Faltam dados para concluir a análise.
							{:else}
								Você atende a todos os requisitos verificados.
							{/if}
						</p>
					{/if}
					<p
						class="mt-1 {tipo === 'dupla'
							? 'text-foreground text-sm font-medium'
							: 'text-muted-foreground text-xs'}"
					>
						{cumpridos.length} de {totalVerificaveis} requisitos verificados atendidos.
					</p>
				</div>

				{@render complemento?.()}

				{#if tipo === 'dupla'}
					{@render checklistDupla()}
					<details class="group border-border rounded-xl border">
						<summary
							class="text-muted-foreground flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-sm [&::-webkit-details-marker]:hidden"
						>
							Requisitos a conferir no edital
							<ChevronDown class="h-4 w-4 transition-transform group-open:rotate-180" />
						</summary>
						<div class="border-border border-t p-4">{@render lista(doEdital)}</div>
					</details>
					<p class="text-muted-foreground text-xs">
						Simulação indicativa. Confirme as regras no edital.
					</p>
				{:else}
					{@render grupo('O que falta', naoCumpridos, 'laranja')}
					{@render grupo('Dados a conferir', aConferir, 'azul')}
					{@render grupo('Condições a conferir no edital', doEdital, 'roxo')}
					{#if cumpridos.length}
						<details class="group rounded-xl border {tons.verde.card}">
							<summary
								class="text-status-success flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 p-4 text-sm font-semibold [&::-webkit-details-marker]:hidden"
							>
								Requisitos atendidos ({cumpridos.length})
								<ChevronDown class="h-4 w-4 shrink-0 transition-transform group-open:rotate-180" />
							</summary>
							<div class="border-border border-t p-4">{@render lista(cumpridos)}</div>
						</details>
					{/if}
					<p class="text-muted-foreground text-xs leading-relaxed">
						Este resultado é indicativo. A decisão oficial depende das regras institucionais, do
						histórico no SIGAA e do edital vigente.
					</p>
				{/if}
			{:else}
				<p class="text-muted-foreground py-4 text-sm" role="status">Preparando a análise…</p>
			{/if}
		</div>
	</Dialog.Content>
</Dialog.Root>

<AnaliseRequisitosDica
	alvo={botaoAnalise}
	open={dicaAberta && !aberto}
	tipo={config.titulo.toLowerCase()}
	onDismiss={fecharDica}
	onOpen={abrirAnalise}
/>
