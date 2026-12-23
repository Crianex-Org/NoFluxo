<script lang="ts">
	import { onMount } from 'svelte';
	import PageMeta from '$lib/components/seo/PageMeta.svelte';
	import PageBackground from '$lib/components/effects/PageBackground.svelte';
	import AdminNav from '$lib/components/admin/AdminNav.svelte';
	import IaSaldoAlertas from '$lib/components/admin/dashboard/IaSaldoAlertas.svelte';
	import IaSaldoCard from '$lib/components/admin/dashboard/IaSaldoCard.svelte';
	import IaSaudeLogCard from '$lib/components/admin/dashboard/IaSaudeLogCard.svelte';
	import IaPerguntasCard from '$lib/components/admin/dashboard/IaPerguntasCard.svelte';
	import IaSemPrecoAlerta from '$lib/components/admin/dashboard/IaSemPrecoAlerta.svelte';
	import SuporteCard from '$lib/components/admin/dashboard/SuporteCard.svelte';
	import AcessosCard from '$lib/components/admin/dashboard/AcessosCard.svelte';
	import PeriodoVigenteCalendario from '$lib/components/admin/dashboard/PeriodoVigenteCalendario.svelte';
	import { getPeriodoLetivo } from '$lib/services/turmas.service';
	import type { PeriodoLetivo as PeriodoLetivoAluno } from '$lib/utils/periodo-letivo';
	import { hojeBrasilia, periodoDoAtalho, type AtalhoPeriodo } from '$lib/utils/analytics-dashboard';
	import GraficoBarras from '$lib/components/admin/dashboard/GraficoBarras.svelte';
	import { preencherDias, resumirDias } from '$lib/components/admin/dashboard/serie-diaria';
	import { custoModeloAtual } from '$lib/components/admin/dashboard/custo-modelo-atual';
	import { ROUTES } from '$lib/config/routes';
	import { dashboardService } from '$lib/services/dashboard.service';
	import { buscarCotacaoDolar, emReais, textoCotacao, type CotacaoDolar } from '$lib/utils/cotacao-dolar';
	import type {
		AiCostMetrics,
		AiPerguntasMetrics,
		AiSaldoStatus,
		AiSaldoTipoRegistro,
		AnalyticsAcessos,
		DarcyUsoMetrics,
		DashboardOverview,
		FasePeriodo,
		PeriodoLetivo,
		ScrapingHealth,
		SecurityHealth,
		TicketMetrics,
		TopCurso,
		TurmasDemanda,
		UserGrowthPoint
	} from '$lib/types/dashboard';
	import {
		AlertTriangle,
		Loader2,
		TrendingUp,
		Users,
		FileCheck2,
		GitBranch,
		LifeBuoy,
		Bot,
		CalendarClock,
		Database,
		ShieldCheck,
		ShieldAlert
	} from 'lucide-svelte';
	import DarcyIcon from '$lib/components/icons/DarcyIcon.svelte';

	let loading = $state(true);
	let error = $state<string | null>(null);

	let overview = $state<DashboardOverview | null>(null);
	let growth = $state<UserGrowthPoint[]>([]);
	let topCursos = $state<TopCurso[]>([]);
	let ticketMetrics = $state<TicketMetrics | null>(null);
	let aiCost = $state<AiCostMetrics | null>(null);
	let darcyUso = $state<DarcyUsoMetrics | null>(null);
	let saldoIa = $state<AiSaldoStatus | null>(null);
	let perguntasIa = $state<AiPerguntasMetrics | null>(null);
	let turmas = $state<TurmasDemanda | null>(null);
	let scraping = $state<ScrapingHealth | null>(null);
	let security = $state<SecurityHealth | null>(null);
	let periodo = $state<PeriodoLetivo | null>(null);
	// Analytics de uso (#353): o card troca de período sem recarregar o resto.
	let acessos = $state<AnalyticsAcessos | null>(null);
	let acessosCarregando = $state(false);
	let acessosErro = $state<string | null>(null);
	let acessosAtalho = $state<AtalhoPeriodo | null>(30);

	const FASES: Record<FasePeriodo, string> = {
		pre_matricula: 'Pré-matrícula',
		matricula: 'Matrícula aberta',
		letivo: 'Aulas em curso',
		recesso: 'Recesso',
		desconhecido: 'Calendário indisponível'
	};

	const DIAS_CRESCIMENTO = 30;
	const cadastrosDia = $derived(preencherDias(growth, DIAS_CRESCIMENTO));
	const resumoCadastros = $derived(resumirDias(cadastrosDia));
	const maxCurso = $derived(Math.max(1, ...topCursos.map((c) => c.usuarios)));
	const moedaFmt = $derived((v: number) =>
		new Intl.NumberFormat('pt-BR', {
			style: 'currency',
			currency: aiCost?.moeda || 'BRL'
		}).format(v ?? 0)
	);

	// Custos de IA vêm em dólar (Anthropic): a cotação é só para leitura em reais.
	let cotacao = $state<CotacaoDolar | null>(null);
	const reaisDe = $derived((v: number | null | undefined) => emReais(v, aiCost?.moeda, cotacao));
	// Destaque do card de custos: o provedor atual (Claude). Sem modelo claude-* no
	// período, o destaque volta a ser o total.
	const custoAtual = $derived(custoModeloAtual(aiCost?.por_modelo));

	// Período vigente do backend (calendário + eventos, com verão): o que o aluno vê.
	let letivoAluno = $state<PeriodoLetivoAluno | null>(null);

	onMount(() => {
		void buscarCotacaoDolar().then((c) => (cotacao = c));
		void getPeriodoLetivo()
			.then((l) => (letivoAluno = l))
			.catch(() => (letivoAluno = null));
		void loadAll();
	});

	async function loadAll() {
		loading = true;
		error = null;
		try {
			const [o, g, t, m, ai, tu, sc, se, pl, du, sd, ac, pi] = await Promise.all([
				dashboardService.getOverview(),
				dashboardService.getUserGrowth(DIAS_CRESCIMENTO, 'day'),
				dashboardService.getTopCursos(8),
				dashboardService.getTicketMetrics(),
				dashboardService.getAiCostMetrics(30),
				dashboardService.getTurmasDemanda(),
				dashboardService.getScrapingHealth(),
				// RPC pode ainda não existir no banco — não derruba o dashboard
				dashboardService.getSecurityHealth().catch(() => null),
				dashboardService.getPeriodoLetivo().catch(() => null),
				// Só existe depois da migration 20260929_darcy_cota.sql
				dashboardService.getDarcyUsoMetrics().catch(() => null),
				// Só existe depois da migration 20260930_ai_saldo.sql
				dashboardService.getAiSaldoStatus().catch(() => null),
				// Só existe depois da migration 20261117000000_analytics_acessos.sql
				dashboardService.getAnalyticsAcessos().catch((e: unknown) => {
					acessosErro = e instanceof Error ? e.message : 'erro desconhecido';
					return null;
				}),
				// Só existe depois da migration 20261116_ia_perguntas_temas.sql
				dashboardService.getAiPerguntasMetrics(30).catch(() => null)
			]);
			overview = o;
			growth = g;
			topCursos = t;
			ticketMetrics = m;
			aiCost = ai;
			turmas = tu;
			scraping = sc;
			security = se;
			periodo = pl;
			darcyUso = du;
			saldoIa = sd;
			acessos = ac;
			perguntasIa = pi;
		} catch (e) {
			error = e instanceof Error ? e.message : 'Erro ao carregar o dashboard.';
		} finally {
			loading = false;
		}
	}

	// Troca rápida de período: só a resposta do último pedido vale.
	let acessosPedido = 0;
	async function carregarAcessos(inicio: string, fim: string, atalho: AtalhoPeriodo | null) {
		const pedido = ++acessosPedido;
		acessosCarregando = true;
		acessosErro = null;
		acessosAtalho = atalho;
		try {
			const r = await dashboardService.getAnalyticsAcessos(inicio, fim);
			if (pedido === acessosPedido) acessos = r;
		} catch (e) {
			if (pedido === acessosPedido) acessosErro = e instanceof Error ? e.message : 'erro desconhecido';
		} finally {
			if (pedido === acessosPedido) acessosCarregando = false;
		}
	}

	function acessosPorAtalho(dias: AtalhoPeriodo) {
		const p = periodoDoAtalho(dias, hojeBrasilia());
		void carregarAcessos(p.inicio, p.fim, dias);
	}

	/** Formulário do card de saldo: grava e já mostra o status recalculado. */
	async function registrarSaldoIa(tipo: AiSaldoTipoRegistro, valor: number, observacao: string | null) {
		saldoIa = await dashboardService.registrarAiSaldo(tipo, valor, observacao);
	}

	const plural = (n: number, um: string, varios: string) =>
		`${n.toLocaleString('pt-BR')} ${n === 1 ? um : varios}`;

	function fmtDiaSemana(iso: string): string {
		const [a, m, d] = iso.split('-').map(Number);
		return new Date(a, m - 1, d).toLocaleDateString('pt-BR', { weekday: 'short' }).replace('.', '');
	}

	function fmtDate(value: string): string {
		// Data-só ('2026-09-02'): new Date() leria meia-noite UTC e mostraria o
		// dia anterior no fuso de Brasília (o gráfico de custo por dia saía
		// deslocado). Monta a data local direto.
		const soData = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
		if (soData) {
			const [, a, m, d] = soData;
			return new Date(Number(a), Number(m) - 1, Number(d)).toLocaleDateString('pt-BR', {
				day: '2-digit',
				month: 'short'
			});
		}
		try {
			return new Date(value).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' });
		} catch {
			return value;
		}
	}

	/**
	 * '2026-08-10' -> '10/08/2026'. Não passa por new Date(): uma data-só é
	 * parseada como meia-noite UTC e voltaria um dia atrás no fuso de Brasília.
	 */
	function fmtDataISO(iso: string | null): string {
		if (!iso) return '—';
		const [ano, mes, dia] = iso.split('-');
		return `${dia}/${mes}/${ano}`;
	}
</script>

<PageMeta title="Dashboard — Admin" description="Métricas do NoFluxoUNB." />

<PageBackground />

<main class="relative z-10 mx-auto w-full max-w-6xl px-4 py-6 sm:py-8">
	<div class="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
		<div>
			<h1 class="text-2xl font-bold text-foreground sm:text-3xl">Dashboard</h1>
			<p class="text-sm text-muted-foreground">Visão geral do produto e do suporte.</p>
		</div>
		<AdminNav />
	</div>

	{#if loading}
		<div class="flex min-h-[50vh] items-center justify-center gap-3 text-muted-foreground">
			<Loader2 class="h-5 w-5 animate-spin" />
			<span>Carregando métricas…</span>
		</div>
	{:else if error}
		<div class="alert">
			<AlertTriangle class="h-4 w-4 shrink-0" />
			<span>{error}</span>
		</div>
	{:else if overview}
		<!-- Saldo da IA: créditos acabaram / urgente / atenção / desatualizado -->
		<IaSaldoAlertas status={saldoIa} />

		<!-- Período letivo vigente: mesma fonte (calendario_academico) que o
		     scraper e o filtro de turmas usam, pra não divergir do sistema. -->
		{#if periodo}
			<section class="periodo-card">
				<CalendarClock class="h-5 w-5 shrink-0 text-primary" />
				<div class="periodo-main">
					<span class="periodo-label">Período atual</span>
					<span class="periodo-value">{periodo.periodo}</span>
				</div>
				<span class="periodo-fase">{FASES[periodo.fase] ?? periodo.fase}</span>
				{#if periodo.data_inicio && periodo.data_fim}
					<div class="periodo-datas">
						<span>{fmtDataISO(periodo.data_inicio)} a {fmtDataISO(periodo.data_fim)}</span>
						<span class="periodo-limite">
							matrícula até {fmtDataISO(periodo.limite_matricula_25pct)} (25%)
						</span>
					</div>
				{:else}
					<div class="periodo-datas">
						<span>Sem datas no calendário — período estimado pela data de hoje.</span>
						<span class="periodo-limite">Rode o workflow “Sync Calendario Academico”.</span>
					</div>
				{/if}
				<PeriodoVigenteCalendario letivo={letivoAluno} periodoRpc={periodo.periodo} />
			</section>
		{/if}

		<!-- Stat cards -->
		<section class="mt-3 grid grid-cols-2 gap-3 lg:grid-cols-4">
			<div class="stat">
				<Users class="h-5 w-5 text-primary" />
				<span class="stat-value">{overview.total_users.toLocaleString('pt-BR')}</span>
				<span class="stat-label">Usuários</span>
				<span class="stat-sub" title="Mesma contagem do gráfico de novos cadastros (dias de Brasília)">
					+{resumoCadastros.total.toLocaleString('pt-BR')} em {DIAS_CRESCIMENTO} dias
				</span>
			</div>
			<div class="stat">
				<FileCheck2 class="h-5 w-5 text-primary" />
				<span class="stat-value">{overview.com_historico.toLocaleString('pt-BR')}</span>
				<span class="stat-label">Importaram histórico</span>
			</div>
			<div class="stat">
				<GitBranch class="h-5 w-5 text-primary" />
				<span class="stat-value">{overview.com_fluxograma.toLocaleString('pt-BR')}</span>
				<span class="stat-label">Fluxograma salvo</span>
				<span class="stat-sub">{overview.taxa_ativacao}% ativação</span>
			</div>
			<div class="stat">
				<LifeBuoy class="h-5 w-5 text-primary" />
				<span class="stat-value">{overview.tickets_abertos}</span>
				<span class="stat-label">Tickets não resolvidos</span>
				<span class="stat-sub">aberto, em andamento ou aguardando info</span>
			</div>
		</section>

		<!-- Funil de ativação -->
		<section class="card mt-5">
			<h2 class="card-title">Funil de ativação</h2>
			<div class="funnel">
				{#each [{ l: 'Cadastrou', v: overview.total_users }, { l: 'Importou histórico', v: overview.com_historico }, { l: 'Salvou fluxograma', v: overview.com_fluxograma }] as step}
					<div class="funnel-row">
						<span class="funnel-label">{step.l}</span>
						<div class="funnel-track">
							<div
								class="funnel-fill"
								style="width: {overview.total_users > 0
									? (step.v / overview.total_users) * 100
									: 0}%"
							></div>
						</div>
						<span class="funnel-value">
							{step.v.toLocaleString('pt-BR')}
							<span class="funnel-pct">
								{overview.total_users > 0 ? Math.round((step.v / overview.total_users) * 100) : 0}%
							</span>
						</span>
					</div>
				{/each}
			</div>
		</section>

		<div class="mt-5 grid gap-5 lg:grid-cols-2">
			<!-- Crescimento -->
			<section class="card">
				<h2 class="card-title">
					<TrendingUp class="h-4 w-4" /> Novos cadastros (30 dias)
				</h2>
				{#if resumoCadastros.total === 0}
					<p class="empty">Sem cadastros no período.</p>
				{:else}
					<div class="resumo">
						<div>
							<span class="resumo-valor">{resumoCadastros.total.toLocaleString('pt-BR')}</span>
							<span class="resumo-label">no período</span>
						</div>
						<div>
							<span class="resumo-valor">
								{resumoCadastros.mediaDia.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}
							</span>
							<span class="resumo-label">por dia, em média</span>
						</div>
						{#if resumoCadastros.pico}
							<div>
								<span class="resumo-valor">{resumoCadastros.pico.novos}</span>
								<span class="resumo-label">pico, em {fmtDataISO(resumoCadastros.pico.dia)}</span>
							</div>
						{/if}
					</div>
					<GraficoBarras
						rotuloAria={`Novos cadastros por dia nos últimos ${DIAS_CRESCIMENTO} dias: ${resumoCadastros.total} no total. Use as setas para ver cada dia.`}
						pontos={cadastrosDia.map((d) => ({
							rotulo: `${fmtDiaSemana(d.dia)}, ${fmtDataISO(d.dia)}`,
							valor: d.novos,
							valorFmt: plural(d.novos, 'cadastro', 'cadastros')
						}))}
					/>
				{/if}
			</section>

			<!-- Top cursos -->
			<section class="card">
				<h2 class="card-title">Cursos mais usados</h2>
				{#if topCursos.length === 0}
					<p class="empty">Sem dados.</p>
				{:else}
					<ul class="ranklist">
						{#each topCursos as c}
							<li class="rank-row">
								<span class="rank-label" title={c.curso}>{c.curso}</span>
								<div class="rank-track">
									<div class="rank-fill" style="width: {(c.usuarios / maxCurso) * 100}%"></div>
								</div>
								<span class="rank-value">{c.usuarios}</span>
							</li>
						{/each}
					</ul>
				{/if}
			</section>
		</div>

		<!-- Uso do app (#353) -->
		<div class="mt-5">
			<AcessosCard
				dados={acessos}
				carregando={acessosCarregando}
				erro={acessosErro}
				atalho={acessosAtalho}
				onAtalho={acessosPorAtalho}
				onDatas={(inicio, fim) => carregarAcessos(inicio, fim, null)}
			/>
		</div>

		<!-- Tickets -->
		{#if ticketMetrics}
			<div class="mt-5">
				<SuporteCard metricas={ticketMetrics} hrefTickets={ROUTES.ADMIN_TICKETS} />
			</div>
		{/if}

		<!-- Saldo da IA (Claude): estimativa e registro do saldo/recarga -->
		<div class="mt-5">
			<IaSaldoCard status={saldoIa} onRegistrar={registrarSaldoIa} {cotacao} />
		</div>

		<!-- Custos de IA -->
		{#if aiCost}
			<section class="card mt-5">
				<h2 class="card-title"><Bot class="h-4 w-4" /> Custos de IA (30 dias)</h2>
				{#if aiCost.precos_nao_configurados}
					<div class="alert mb-3">
						<AlertTriangle class="h-4 w-4 shrink-0" />
						<span>
							Preços não configurados — defina <code>input_per_1k</code>/<code
								>output_per_1k</code
							> na tabela <code>ai_pricing</code> para o custo refletir valores reais.
						</span>
					</div>
				{/if}
				<IaSemPrecoAlerta modelos={aiCost.modelos_sem_preco} />
				<div class="ticket-grid">
					<div class="ticket-block">
						{#if custoAtual}
							<span class="block-title" data-testid="custo-modelo-atual-titulo">Custo Claude (modelo atual)</span>
							<span class="block-big" data-testid="custo-modelo-atual">{moedaFmt(custoAtual.custo)}</span>
							{#if reaisDe(custoAtual.custo)}
								<span class="block-sub">{reaisDe(custoAtual.custo)}</span>
							{/if}
							<span class="block-sub" title={custoAtual.modelos.join(', ')}>
								{custoAtual.requisicoes.toLocaleString('pt-BR')} chamadas ·
								{custoAtual.tokens.toLocaleString('pt-BR')} tokens
							</span>
							{#if custoAtual.semPreco}
								<span class="block-sub sem-preco">Modelo sem preço em ai_pricing: custo parcial</span>
							{/if}
						{:else}
							<span class="block-title">Custo total</span>
							<span class="block-big">{moedaFmt(aiCost.custo_total)}</span>
							{#if reaisDe(aiCost.custo_total)}
								<span class="block-sub" data-testid="custo-total-reais">{reaisDe(aiCost.custo_total)}</span>
							{/if}
						{/if}
					</div>
					<div class="ticket-block">
						<span class="block-title">Tokens</span>
						<span class="block-big">{aiCost.total_tokens.toLocaleString('pt-BR')}</span>
						{#if aiCost.tokens_medios_por_pergunta !== undefined}
							<span
								class="block-sub"
								title="Soma das chamadas ao modelo de cada pergunta; perguntas e chamadas sem tokens (falhas, sem usage) ficam fora da média."
							>
								~{aiCost.tokens_medios_por_pergunta.toLocaleString('pt-BR')} por pergunta ·
								~{aiCost.tokens_medios_por_req.toLocaleString('pt-BR')} por chamada
							</span>
						{:else}
							<span class="block-sub">~{aiCost.tokens_medios_por_req} por requisição</span>
						{/if}
					</div>
					<div class="ticket-block">
						<span class="block-title">Por modelo</span>
						{#if custoAtual}
							<div class="total-modelos" data-testid="custo-total">
								<span>Total</span>
								<strong
									>{moedaFmt(aiCost.custo_total)}{#if reaisDe(aiCost.custo_total)}<span
											class="em-reais"
											data-testid="custo-total-reais">{reaisDe(aiCost.custo_total)}</span
										>{/if}</strong
								>
							</div>
						{/if}
						<ul class="kv">
							{#each Object.entries(aiCost.por_modelo) as [model, m]}
								<li>
									<span>{model}</span>
									{#if m.sem_preco}
										<strong class="sem-preco" title="Sem preço em ai_pricing: custo não calculado">sem preço</strong>
									{:else}
										<strong title={reaisDe(m.custo) ?? undefined}
											>{moedaFmt(m.custo)}{#if reaisDe(m.custo)}<span class="em-reais">{reaisDe(m.custo)}</span>{/if}</strong
										>
									{/if}
								</li>
							{:else}
								<li><span>Sem dados</span></li>
							{/each}
						</ul>
						<span
							class="block-sub"
							title={aiCost.total_perguntas !== undefined
								? 'Perguntas dos alunos ao Darcy. Buscas semânticas e a dificuldade do plano entram no custo, mas não como pergunta. Antes de 29/09/2026 (sem pergunta_id) a contagem é aproximada.'
								: undefined}
						>
							{#if aiCost.total_perguntas !== undefined}
								{aiCost.total_perguntas} perguntas · {aiCost.total_requisicoes} chamadas ao modelo
							{:else}
								{aiCost.total_requisicoes} requisições
							{/if}
						</span>
						{#if aiCost.perguntas_com_falha}
							<span
								class="block-sub"
								title="Perguntas cuja chamada paga terminou com success=false: falhas (estornadas da cota do aluno) e streams abandonados pelo aluno depois de o modelo responder (esses contam na cota). O log ainda não distingue os dois casos. Não entram na contagem de perguntas, mas o que o modelo cobrou está no custo."
							>
								{aiCost.perguntas_com_falha} com falha ou abandonadas (custo incluído)
							</span>
						{/if}
						{#if aiCost.custo_hoje !== undefined}
							<span class="block-sub"
								>Hoje: {moedaFmt(aiCost.custo_hoje)}{reaisDe(aiCost.custo_hoje) ? ` (${reaisDe(aiCost.custo_hoje)})` : ''}</span
							>
						{/if}
					</div>
					{#if aiCost.por_endpoint && Object.keys(aiCost.por_endpoint).length > 0}
						<div class="ticket-block">
							<span class="block-title">Por rota</span>
							<ul class="kv">
								{#each Object.entries(aiCost.por_endpoint).sort((a, b) => b[1].custo - a[1].custo) as [ep, e] (ep)}
									<li title={`${e.perguntas} perguntas · ${e.requisicoes} chamadas`}>
										<span>{ep}</span><strong
											>{moedaFmt(e.custo)}{#if reaisDe(e.custo)}<span class="em-reais">{reaisDe(e.custo)}</span>{/if}</strong
										>
									</li>
								{/each}
							</ul>
							{#if aiCost.requisicoes_sem_tokens}
								<span class="block-sub">{aiCost.requisicoes_sem_tokens} chamadas sem tokens (custo 0)</span>
							{/if}
						</div>
					{/if}
				</div>
				{#if aiCost.por_dia.length > 0}
					<div class="mt-4">
						<span class="block-title">Custo por dia</span>
						<div class="mt-2">
							<GraficoBarras
								rotuloAria={`Custo de IA por dia: ${moedaFmt(aiCost.custo_total)} no total. Use as setas para ver cada dia.`}
								pontos={aiCost.por_dia.map((d) => ({
									rotulo: `${fmtDiaSemana(d.dia)}, ${fmtDataISO(d.dia)}`,
									valor: d.custo,
									valorFmt: reaisDe(d.custo)
										? `${moedaFmt(d.custo)} (${reaisDe(d.custo)})`
										: moedaFmt(d.custo),
									detalhe:
										d.perguntas !== undefined
											? `${plural(d.perguntas, 'pergunta', 'perguntas')} · ${plural(d.requisicoes, 'chamada', 'chamadas')}`
											: plural(d.requisicoes, 'requisição', 'requisições')
								}))}
							/>
						</div>
					</div>
				{/if}
				{#if cotacao && aiCost.moeda === 'USD'}
					<p class="nota-cotacao" data-testid="nota-cotacao">{textoCotacao(cotacao)}</p>
				{/if}
			</section>
		{/if}

		{#if aiCost?.saude_log}
			<div class="mt-5">
				<IaSaudeLogCard saude={aiCost.saude_log} dias={30} />
			</div>
		{/if}

		{#if perguntasIa}
			<div class="mt-5">
				<IaPerguntasCard metricas={perguntasIa} />
			</div>
		{/if}

		<!-- Darcy: uso das cotas hoje -->
		{#if darcyUso}
			<section class="card mt-5">
				<h2 class="card-title"><DarcyIcon class="h-4 w-4" /> Darcy hoje — cotas de perguntas</h2>
				<div class="ticket-grid">
					<div class="ticket-block">
						<span class="block-title">Perguntas hoje</span>
						<span class="block-big">{darcyUso.perguntas_hoje}</span>
						<span class="block-sub">{darcyUso.usuarios_hoje} alunos · {moedaFmt(darcyUso.custo_hoje)}{reaisDe(darcyUso.custo_hoje) ? ` (${reaisDe(darcyUso.custo_hoje)})` : ''}</span>
					</div>
					<div class="ticket-block">
						<span class="block-title">No limite</span>
						<span class="block-big">{darcyUso.usuarios_no_limite}</span>
						<span class="block-sub">alunos que usaram a cota inteira</span>
					</div>
					<div class="ticket-block">
						<span class="block-title">Pedidos de mais perguntas</span>
						<span class="block-big">{darcyUso.pedidos_pendentes}</span>
						<span class="block-sub">{darcyUso.concessoes_vigentes} concessões vigentes</span>
					</div>
					{#if darcyUso.top_usuarios.length > 0}
						<div class="ticket-block">
							<span class="block-title">Quem mais perguntou</span>
							<ul class="kv">
								{#each darcyUso.top_usuarios as u, i (i)}
									<li title={u.email ?? ''}>
										<span>{u.nome || u.email || 'sem cadastro'}</span><strong>{u.usadas}/{u.limite}</strong>
									</li>
								{/each}
							</ul>
						</div>
					{/if}
				</div>
				{#if darcyUso.pedidos_pendentes > 0}
					<a class="ticket-link" href={ROUTES.ADMIN_TICKETS}>Ver pedidos nos tickets →</a>
				{/if}
			</section>
		{/if}

		<!-- Demanda de turmas -->
		{#if turmas}
			<section class="card mt-5">
				<h2 class="card-title">
					<CalendarClock class="h-4 w-4" /> Demanda de turmas — {turmas.periodo || '—'}
				</h2>
				<div class="ticket-grid">
					<div class="ticket-block">
						<span class="block-title">Ocupação</span>
						<span class="block-big">{turmas.taxa_ocupacao}%</span>
						<span class="block-sub">
							{turmas.vagas_ocupadas.toLocaleString('pt-BR')} /
							{turmas.vagas_ofertadas.toLocaleString('pt-BR')} vagas
						</span>
					</div>
					<div class="ticket-block">
						<span class="block-title">Vagas sobrando</span>
						<span class="block-big">{turmas.vagas_sobrando.toLocaleString('pt-BR')}</span>
					</div>
				</div>
				{#if turmas.top_concorridas.length > 0}
					<span class="block-title mt-4 block">Matérias mais concorridas</span>
					<ul class="ranklist mt-2">
						{#each turmas.top_concorridas as t}
							<li class="rank-row">
								<span class="rank-label" title={`${t.codigo} — ${t.nome}`}>
									{t.codigo} · {t.nome}
								</span>
								<div class="rank-track">
									<div class="rank-fill" style="width: {Math.min(100, t.ocupacao)}%"></div>
								</div>
								<span class="rank-value">{t.ocupacao}%</span>
							</li>
						{/each}
					</ul>
				{/if}
			</section>
		{/if}

		<!-- Saúde do scraping -->
		{#if scraping}
			<section class="card mt-5">
				<h2 class="card-title"><Database class="h-4 w-4" /> Saúde do catálogo</h2>
				<div class="ticket-grid">
					<div class="ticket-block">
						<span class="block-title">Turmas atualizadas em</span>
						<span class="block-big">
							{scraping.turmas_atualizado_em
								? fmtDate(scraping.turmas_atualizado_em)
								: '—'}
						</span>
						<span class="block-sub">
							mais antigo: {scraping.turmas_mais_antigo_em
								? fmtDate(scraping.turmas_mais_antigo_em)
								: '—'}
						</span>
					</div>
					<div class="ticket-block">
						<span class="block-title">Matérias sem ementa</span>
						<span class="block-big">{scraping.materias_sem_ementa_pct}%</span>
						<span class="block-sub">
							{scraping.materias_sem_ementa.toLocaleString('pt-BR')} de
							{scraping.materias_total.toLocaleString('pt-BR')}
						</span>
					</div>
					<div class="ticket-block">
						<span class="block-title">Cursos sem matriz</span>
						<span class="block-big">{scraping.cursos_sem_matriz}</span>
					</div>
				</div>
			</section>
		{/if}

		<!-- Segurança das chaves (gitleaks) -->
		<section class="card mt-5">
			{#if !security || !security.ultimo_scan_em}
				<h2 class="card-title"><ShieldCheck class="h-4 w-4" /> Segurança das chaves</h2>
				<p class="empty">
					Sem dados de varredura ainda — o workflow <code>Security Scan</code> grava aqui a cada
					push e diariamente.
				</p>
			{:else if security.ultimo_status === 'ok'}
				<h2 class="card-title">
					<ShieldCheck class="h-4 w-4 text-emerald-700 dark:text-emerald-500" /> Segurança das chaves
				</h2>
				<div class="ticket-grid">
					<div class="ticket-block">
						<span class="block-title">Último scan</span>
						<span class="block-big text-emerald-700 dark:text-emerald-500">Limpo</span>
						<span class="block-sub">
							{fmtDate(security.ultimo_scan_em)} · {security.ultimo_tipo === 'schedule'
								? 'diário'
								: security.ultimo_tipo}
						</span>
					</div>
					<div class="ticket-block">
						<span class="block-title">Últimos 7 dias</span>
						<span class="block-big">{security.scans_7d}</span>
						<span class="block-sub">
							varreduras · {security.falhas_7d} com vazamento
						</span>
					</div>
					<div class="ticket-block">
						<span class="block-title">Cobertura</span>
						<span class="block-sub mt-1">
							Histórico git completo, a cada push na main e 1× por dia (gitleaks).
						</span>
					</div>
				</div>
			{:else}
				<h2 class="card-title">
					<ShieldAlert class="h-4 w-4 text-destructive" /> Segurança das chaves
				</h2>
				<div class="alert mb-3">
					<AlertTriangle class="h-4 w-4 shrink-0" />
					<span>
						<strong>{security.novos_achados} segredo(s) novo(s)</strong> detectado(s) no
						repositório em {fmtDate(security.ultimo_scan_em)} — rotacione a credencial
						imediatamente e limpe o commit.
					</span>
				</div>
				<ul class="kv">
					{#each security.achados.slice(0, 8) as a}
						<li>
							<span title={a.fingerprint}>{a.file}</span><strong>{a.rule}</strong>
						</li>
					{/each}
				</ul>
				{#if security.ultimo_run_url}
					<a
						class="ticket-link"
						href={security.ultimo_run_url}
						target="_blank"
						rel="noopener noreferrer">Ver run no GitHub Actions →</a
					>
				{/if}
			{/if}
		</section>
	{/if}
</main>

<style>
	.alert {
		display: flex;
		gap: 10px;
		padding: 12px 14px;
		border-radius: 8px;
		font-size: 13px;
		background: hsl(var(--destructive) / 0.12);
		border: 1px solid hsl(var(--destructive) / 0.3);
		color: hsl(var(--destructive));
	}
	.periodo-card {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 10px 16px;
		padding: 14px 18px;
		border-radius: 12px;
		background: hsl(var(--card));
		border: 1px solid hsl(var(--primary) / 0.35);
	}
	.periodo-main {
		display: flex;
		align-items: baseline;
		gap: 8px;
	}
	.periodo-label {
		font-size: 12px;
		color: hsl(var(--muted-foreground));
	}
	.periodo-value {
		font-size: 22px;
		font-weight: 700;
		line-height: 1.1;
		color: hsl(var(--foreground));
	}
	.periodo-fase {
		padding: 3px 10px;
		border-radius: 999px;
		font-size: 11px;
		font-weight: 700;
		background: hsl(var(--primary) / 0.15);
		color: hsl(var(--primary));
		white-space: nowrap;
	}
	.periodo-datas {
		display: flex;
		flex-direction: column;
		margin-left: auto;
		text-align: right;
		font-size: 12px;
		color: hsl(var(--muted-foreground));
	}
	.periodo-limite {
		font-size: 11px;
	}
	@media (max-width: 640px) {
		.periodo-datas {
			margin-left: 0;
			text-align: left;
		}
	}
	.stat {
		display: flex;
		flex-direction: column;
		gap: 4px;
		padding: 16px;
		border-radius: 12px;
		background: hsl(var(--card));
		border: 1px solid hsl(var(--border));
	}
	.stat-value {
		font-size: 26px;
		font-weight: 700;
		color: hsl(var(--foreground));
		line-height: 1.1;
		margin-top: 4px;
	}
	.stat-label {
		font-size: 12px;
		color: hsl(var(--muted-foreground));
	}
	.stat-sub {
		font-size: 11px;
		color: hsl(var(--primary));
		font-weight: 600;
	}
	.card {
		padding: 18px 20px;
		border-radius: 12px;
		background: hsl(var(--card));
		border: 1px solid hsl(var(--border));
	}
	.card-title {
		display: flex;
		align-items: center;
		gap: 7px;
		font-size: 14px;
		font-weight: 700;
		color: hsl(var(--foreground));
		margin: 0 0 14px;
	}
	.empty {
		color: hsl(var(--muted-foreground));
		font-size: 13px;
	}
	/* Funnel */
	.funnel {
		display: flex;
		flex-direction: column;
		gap: 10px;
	}
	.funnel-row {
		display: grid;
		grid-template-columns: 140px 1fr 96px;
		align-items: center;
		gap: 12px;
	}
	.funnel-label {
		font-size: 13px;
		color: hsl(var(--muted-foreground));
	}
	.funnel-track {
		height: 22px;
		border-radius: 6px;
		background: hsl(var(--muted) / 0.5);
		overflow: hidden;
	}
	.funnel-fill {
		height: 100%;
		background: linear-gradient(90deg, hsl(var(--primary)), hsl(var(--primary) / 0.6));
		border-radius: 6px;
		transition: width 400ms ease;
	}
	.funnel-value {
		font-size: 13px;
		font-weight: 700;
		color: hsl(var(--foreground));
		text-align: right;
	}
	.funnel-pct {
		margin-left: 4px;
		font-weight: 500;
		color: hsl(var(--muted-foreground));
	}
	/* Resumo do gráfico de cadastros */
	.resumo {
		display: flex;
		flex-wrap: wrap;
		gap: 6px 20px;
		margin-bottom: 14px;
	}
	.resumo > div {
		display: flex;
		align-items: baseline;
		gap: 5px;
	}
	.resumo-valor {
		font-size: 18px;
		font-weight: 700;
		color: hsl(var(--foreground));
	}
	.resumo-label {
		font-size: 12px;
		color: hsl(var(--muted-foreground));
	}
	/* Rank */
	.ranklist {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
		gap: 8px;
	}
	.rank-row {
		display: grid;
		grid-template-columns: 140px 1fr 36px;
		align-items: center;
		gap: 10px;
	}
	.rank-label {
		font-size: 12px;
		color: hsl(var(--foreground));
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.rank-track {
		height: 8px;
		border-radius: 4px;
		background: hsl(var(--muted) / 0.5);
		overflow: hidden;
	}
	.rank-fill {
		height: 100%;
		background: hsl(var(--primary));
		border-radius: 4px;
	}
	.rank-value {
		font-size: 12px;
		font-weight: 700;
		color: hsl(var(--foreground));
		text-align: right;
	}
	/* Tickets */
	.ticket-grid {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(160px, 1fr));
		gap: 16px;
	}
	.ticket-block {
		display: flex;
		flex-direction: column;
		gap: 6px;
	}
	.block-title {
		font-size: 11px;
		text-transform: uppercase;
		letter-spacing: 0.06em;
		color: hsl(var(--muted-foreground));
		font-weight: 700;
	}
	.block-big {
		font-size: 24px;
		font-weight: 700;
		color: hsl(var(--foreground));
	}
	.block-sub {
		font-size: 12px;
		color: hsl(var(--muted-foreground));
	}
	.kv {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
		gap: 4px;
	}
	.kv li {
		display: flex;
		justify-content: space-between;
		font-size: 13px;
		color: hsl(var(--muted-foreground));
	}
	.kv strong {
		color: hsl(var(--foreground));
	}
	.kv li {
		gap: 12px;
	}
	.kv strong {
		flex-shrink: 0;
		text-align: right;
		white-space: nowrap;
	}
	.kv .em-reais {
		display: block;
		font-weight: 400;
		font-size: 12px;
		color: hsl(var(--muted-foreground));
	}
	.nota-cotacao {
		margin-top: 14px;
		font-size: 12px;
		line-height: 1.5;
		color: hsl(var(--muted-foreground));
	}
	.kv strong.sem-preco,
	.block-sub.sem-preco {
		color: hsl(var(--status-warning));
	}
	/* Total geral no topo da lista por modelo, separado das linhas por modelo. */
	.total-modelos {
		display: flex;
		justify-content: space-between;
		gap: 12px;
		padding-bottom: 6px;
		margin-bottom: 2px;
		border-bottom: 1px solid hsl(var(--border));
		font-size: 14px;
		font-weight: 600;
		color: hsl(var(--foreground));
	}
	.total-modelos strong {
		flex-shrink: 0;
		text-align: right;
		white-space: nowrap;
		font-size: 16px;
	}
	.total-modelos .em-reais {
		display: block;
		font-weight: 400;
		font-size: 12px;
		color: hsl(var(--muted-foreground));
	}
	.ticket-link {
		display: inline-block;
		margin-top: 14px;
		font-size: 13px;
		font-weight: 600;
		color: hsl(var(--primary));
		text-decoration: none;
	}
	.ticket-link:hover {
		text-decoration: underline;
	}
	/* No escuro o --primary fica em 4,2:1 sobre o card; o lilás --ai passa de 4,5:1. */
	:global(.dark) .ticket-link {
		color: hsl(var(--ai));
	}
</style>
