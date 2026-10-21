<script lang="ts">
	import { goto } from '$app/navigation';
	import PageMeta from '$lib/components/seo/PageMeta.svelte';
	import PageBackground from '$lib/components/effects/PageBackground.svelte';
	import { authStore } from '$lib/stores/auth';
	import { ROUTES } from '$lib/config/routes';
	import { createSupabaseBrowserClient } from '$lib/supabase/client';
	import { getIntegralizacao, pct } from '$lib/services/integralizacao.service';
	import { formatarIraParaExibicao } from '$lib/utils/ira';
	import { iniciais, resumirDisciplinas } from '$lib/utils/resumo-perfil';
	import type { IntegralizacaoResult } from '$lib/types/matriz';
	import {
		ArrowRight,
		FileUp,
		LayoutDashboard,
		LifeBuoy,
		LogOut,
		Loader2
	} from 'lucide-svelte';

	const supabase = createSupabaseBrowserClient();

	const user = $derived($authStore.user);
	const isAnonymous = $derived($authStore.isAnonymous);
	const dados = $derived(user?.dadosFluxograma ?? null);
	const resumo = $derived(resumirDisciplinas(dados));
	const ira = $derived(dados ? formatarIraParaExibicao(dados.ira, dados.iraTexto) : '');

	let integralizacao = $state<IntegralizacaoResult | null>(null);
	let carregandoIntegralizacao = $state(false);

	$effect(() => {
		const cc = dados?.matrizCurricular?.trim();
		if (!cc || !dados) {
			integralizacao = null;
			return;
		}
		let cancelado = false;
		carregandoIntegralizacao = true;
		getIntegralizacao({
			curriculoCompleto: cc,
			dadosFluxograma: dados,
			cargaHorariaIntegralizada: user?.cargaHorariaIntegralizada ?? null
		})
			.then((r) => {
				if (!cancelado) integralizacao = r;
			})
			.catch((e) => {
				console.error('Erro ao calcular integralização no perfil:', e);
				if (!cancelado) integralizacao = null;
			})
			.finally(() => {
				if (!cancelado) carregandoIntegralizacao = false;
			});
		return () => {
			cancelado = true;
		};
	});

	const progressoTotal = $derived(
		integralizacao ? pct(integralizacao.exigido.chTotal, integralizacao.realizado.chTotal) : null
	);

	const naturezas = $derived(
		integralizacao
			? [
					{
						nome: 'Obrigatórias',
						realizado: integralizacao.realizado.chObrigatoria,
						exigido: integralizacao.exigido.chObrigatoria
					},
					{
						nome: 'Optativas',
						realizado: integralizacao.realizado.chOptativa,
						exigido: integralizacao.exigido.chOptativa
					},
					{
						nome: 'Complementares',
						realizado: integralizacao.realizado.chComplementar,
						exigido: integralizacao.exigido.chComplementar
					}
				].filter((n) => n.exigido > 0)
			: []
	);

	const destaques = $derived(
		dados
			? [
					{ rotulo: 'IRA', valor: ira || '—' },
					{ rotulo: 'Semestre', valor: dados.semestreAtual ? `${dados.semestreAtual}º` : '—' },
					{ rotulo: 'Concluídas', valor: resumo.concluidas },
					{ rotulo: 'Cursando', valor: resumo.cursando }
				]
			: []
	);

	async function sair() {
		await supabase.auth.signOut();
		authStore.clear();
		goto(ROUTES.LOGIN);
	}
</script>

<PageMeta title="Meu perfil" description="Resumo da sua conta e do seu progresso no curso" noIndex={true} />

<PageBackground />

<main class="relative z-10 flex min-h-[calc(100vh-64px)] justify-center px-4 pt-6 pb-14 sm:pt-10">
	<div class="w-full max-w-2xl min-w-0 space-y-4">
		<!-- Identificação -->
		<section class="perfil-card flex items-center gap-4 sm:gap-5">
			<div
				class="bg-primary text-primary-foreground flex size-16 shrink-0 items-center justify-center rounded-full text-xl font-bold shadow-[0_8px_24px_-6px_hsl(var(--primary)/0.5)] sm:size-20 sm:text-2xl"
				aria-hidden="true"
			>
				{isAnonymous ? 'V' : iniciais(user?.nomeCompleto)}
			</div>
			<div class="min-w-0">
				<h1 class="text-foreground truncate text-xl font-bold tracking-tight sm:text-2xl">
					{isAnonymous ? 'Visitante' : user?.nomeCompleto || 'Usuário'}
				</h1>
				{#if !isAnonymous && user?.email}
					<p class="text-muted-foreground truncate text-sm">{user.email}</p>
				{/if}
				{#if dados}
					<p class="text-foreground/85 mt-1 text-sm">
						<span class="font-medium">{dados.nomeCurso}</span>
						{#if dados.matricula}
							<span class="text-muted-foreground"> · Matrícula {dados.matricula}</span>
						{/if}
					</p>
				{/if}
			</div>
		</section>

		{#if isAnonymous}
			<section class="perfil-card text-center">
				<p class="text-foreground font-semibold">Você está navegando como visitante</p>
				<p class="text-muted-foreground mx-auto mt-1 max-w-sm text-sm">
					Crie uma conta para salvar seu histórico e acompanhar seu progresso aqui.
				</p>
				<button
					type="button"
					class="btn-primary mt-4"
					onclick={() => {
						authStore.clear();
						goto(ROUTES.LOGIN);
					}}
				>
					Entrar / Criar conta
				</button>
			</section>
		{:else if dados}
			<!-- Resumo acadêmico -->
			<section class="perfil-card" aria-labelledby="titulo-resumo">
				<h2 id="titulo-resumo" class="section-title">Resumo acadêmico</h2>

				<dl class="grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-3">
					{#each destaques as d}
						<div class="bg-muted/50 flex flex-col-reverse rounded-xl p-3 text-center dark:bg-foreground/[0.04]">
							<dt class="text-muted-foreground text-xs">{d.rotulo}</dt>
							<dd class="text-foreground text-xl font-bold tabular-nums sm:text-2xl">{d.valor}</dd>
						</div>
					{/each}
				</dl>

				<div class="mt-5">
					{#if carregandoIntegralizacao && !integralizacao}
						<p class="text-muted-foreground flex items-center gap-2 text-sm">
							<Loader2 class="size-4 animate-spin" aria-hidden="true" />
							Calculando carga horária…
						</p>
					{:else if integralizacao && progressoTotal != null}
						<div class="mb-1.5 flex items-baseline justify-between gap-3 text-sm">
							<span class="text-foreground font-medium">Progresso no curso</span>
							<span class="text-foreground font-semibold tabular-nums">{progressoTotal}%</span>
						</div>
						<div
							class="bg-border h-2.5 overflow-hidden rounded-full dark:bg-foreground/10"
							role="progressbar"
							aria-label="Progresso no curso"
							aria-valuemin={0}
							aria-valuemax={100}
							aria-valuenow={progressoTotal}
						>
							<div class="bg-primary h-full rounded-full" style:width="{progressoTotal}%"></div>
						</div>
						<p class="text-muted-foreground mt-1.5 text-xs tabular-nums">
							{integralizacao.realizado.chTotal} de {integralizacao.exigido.chTotal} horas integralizadas
						</p>

						{#if naturezas.length}
							<ul class="mt-4 space-y-2.5">
								{#each naturezas as n}
									{@const p = pct(n.exigido, n.realizado)}
									<li>
										<div class="mb-1 flex justify-between gap-3 text-xs">
											<span class="text-foreground/85">{n.nome}</span>
											<span class="text-muted-foreground tabular-nums">
												{Math.min(n.realizado, n.exigido)}/{n.exigido} h
											</span>
										</div>
										<div class="bg-border h-1.5 overflow-hidden rounded-full dark:bg-foreground/10">
											<div class="bg-primary/70 h-full rounded-full" style:width="{p}%"></div>
										</div>
									</li>
								{/each}
							</ul>
						{/if}
					{/if}
				</div>

				<p class="text-muted-foreground mt-5 border-t border-border pt-3 text-xs">
					Matriz {dados.matrizCurricular || '—'}
					{#if resumo.reprovacoes > 0}
						· {resumo.reprovacoes} {resumo.reprovacoes === 1 ? 'reprovação' : 'reprovações'} no histórico
					{/if}
				</p>
			</section>
		{:else}
			<section class="perfil-card text-center">
				<p class="text-foreground font-semibold">Você ainda não importou seu histórico</p>
				<p class="text-muted-foreground mx-auto mt-1 max-w-sm text-sm">
					Envie o PDF do SIGAA para ver aqui seu IRA, disciplinas concluídas e quanto falta para
					formar.
				</p>
				<a href={ROUTES.UPLOAD_HISTORICO} class="btn-primary mt-4">
					<FileUp class="size-4" aria-hidden="true" />
					Importar histórico
				</a>
			</section>
		{/if}

		{#if !isAnonymous}
			<!-- Atalhos da conta -->
			<nav class="perfil-card !p-2" aria-label="Atalhos da conta">
				<ul>
					{#if dados}
						<li>
							<a href={ROUTES.MEU_FLUXOGRAMA} class="atalho">
								<LayoutDashboard class="size-4" aria-hidden="true" />
								<span>Abrir meu fluxograma</span>
								<ArrowRight class="ml-auto size-4 opacity-60" aria-hidden="true" />
							</a>
						</li>
						<li>
							<a href={ROUTES.UPLOAD_HISTORICO} class="atalho">
								<FileUp class="size-4" aria-hidden="true" />
								<span>Atualizar histórico</span>
								<ArrowRight class="ml-auto size-4 opacity-60" aria-hidden="true" />
							</a>
						</li>
					{/if}
					<li>
						<a href={ROUTES.SUPORTE} class="atalho">
							<LifeBuoy class="size-4" aria-hidden="true" />
							<span>Suporte</span>
							<ArrowRight class="ml-auto size-4 opacity-60" aria-hidden="true" />
						</a>
					</li>
					<li>
						<button type="button" class="atalho atalho--sair" onclick={sair}>
							<LogOut class="size-4" aria-hidden="true" />
							<span>Sair da conta</span>
						</button>
					</li>
				</ul>
			</nav>
		{/if}
	</div>
</main>

<style>
	.perfil-card {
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

	.section-title {
		margin: 0 0 1rem;
		font-size: 0.8125rem;
		font-weight: 600;
		letter-spacing: 0.04em;
		text-transform: uppercase;
		color: hsl(var(--muted-foreground));
	}

	.btn-primary {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 0.45rem;
		padding: 0.65rem 1.35rem;
		border: none;
		border-radius: 12px;
		font-size: 0.875rem;
		font-weight: 600;
		color: hsl(var(--primary-foreground));
		background: hsl(var(--primary));
		cursor: pointer;
		transition: filter 0.15s ease;
	}

	.btn-primary:hover {
		filter: brightness(1.06);
	}

	.atalho {
		display: flex;
		width: 100%;
		align-items: center;
		gap: 0.75rem;
		min-height: 2.75rem;
		padding: 0.5rem 0.85rem;
		border: none;
		border-radius: 12px;
		background: none;
		font-size: 0.9375rem;
		font-weight: 500;
		text-align: left;
		color: hsl(var(--foreground));
		cursor: pointer;
		transition: background 0.15s ease;
	}

	.atalho--sair {
		color: hsl(var(--destructive));
	}

	.atalho:hover {
		background: hsl(var(--foreground) / 0.05);
	}

	.atalho:focus-visible {
		outline: none;
		box-shadow: 0 0 0 3px hsl(var(--ring) / 0.35);
	}
</style>
