<script lang="ts">
	import { RotateCcw, Sigma, AlertTriangle, Target, Loader2, FileDown } from 'lucide-svelte';
	import { ROUTES } from '$lib/config/routes';
	import { calcularIra, MENCOES_IRA, type MencaoIra } from '$lib/utils/ira-simulador';
	import {
		CENARIOS_IRA,
		mencaoDoCenario,
		mencaoEfetiva,
		mencaoParaMeta,
		registrosSimulados,
		trajetoriaIra,
		type CenarioIra,
		type GrupoSimulacao
	} from '$lib/utils/ira-simulacao';
	import { formatarIra, formatarIraParaExibicao } from '$lib/utils/ira';
	import { iraSimuladorStore } from '$lib/stores/ira-simulador.store.svelte';
	import CalculoIraTex from './CalculoIraTex.svelte';
	import { baixarArquivo } from '$lib/utils/grade-pdf';

	// Estado compartilhado com o Plano de Formatura (rótulos das colunas).
	const grupos = $derived(iraSimuladorStore.grupos);
	/** Ajustes manuais do aluno; prevalecem sobre o cenário. */
	const escolhas = $derived(iraSimuladorStore.escolhas);
	const cenario = $derived(iraSimuladorStore.cenario);
	const opcoes = $derived(iraSimuladorStore.opcoes);
	const efetivas = $derived(iraSimuladorStore.efetivas);
	const iraOficial = $derived(iraSimuladorStore.iraOficial);
	const iraTexto = $derived(iraSimuladorStore.iraTexto);
	const aproximado = $derived(iraSimuladorStore.aproximado);

	const AUTOMATICO = '__auto';
	const SEM_MENCAO = '-';

	const ROTULO_CENARIO: Record<CenarioIra, string> = {
		nenhum: 'Manual',
		pessimista: 'Pessimista',
		realista: 'Realista',
		otimista: 'Otimista'
	};
	const ROTULO_GRUPO: Record<GrupoSimulacao['tipo'], string> = {
		historico: 'Cursado',
		em_curso: 'Em curso',
		plano: 'Plano'
	};

	let mostrarCalculo = $state(false);
	let exportando = $state(false);
	let erroExportar = $state(false);

	async function exportarPdf() {
		if (!simulado || exportando) return;
		exportando = true;
		erroExportar = false;
		try {
			// Import dinâmico: jsPDF só baixa quando o aluno pede o PDF.
			const { gerarIraPdf, montarModeloIraPdf } = await import('$lib/utils/ira-pdf');
			const arquivo = await gerarIraPdf(
				montarModeloIraPdf(simulado, { simulado: cenario !== 'nenhum' || nAjustes > 0 })
			);
			baixarArquivo(arquivo);
		} catch (e) {
			console.error('Erro ao gerar o PDF do cálculo do IRA:', e);
			erroExportar = true;
		} finally {
			exportando = false;
		}
	}
	let confirmandoLimpar = $state(false);
	let metaTexto = $state('');

	const simulado = $derived(calcularIra(registrosSimulados(grupos, efetivas), opcoes));
	const mencaoCenario = $derived(mencaoDoCenario(grupos, cenario));
	const nAjustes = $derived(
		grupos.reduce((n, g) => n + g.linhas.filter((l) => l.chave in escolhas).length, 0)
	);

	/** Trajetória a mostrar: o último período cursado ("Hoje") e tudo que é futuro. */
	const trajetoria = $derived.by(() => {
		const todos = trajetoriaIra(grupos, efetivas, opcoes);
		const ultimoCursado = todos.findLast((p) => p.tipo === 'historico');
		return todos.filter((p) => p === ultimoCursado || p.tipo !== 'historico');
	});
	const faixa = $derived.by(() => {
		const valores = trajetoria.map((p) => p.ira);
		return { min: Math.min(...valores), max: Math.max(...valores) };
	});
	const chavePonto = (p: { tipo: string; periodo: string }) => `${p.tipo}:${p.periodo}`;
	let selecionado = $state<string | null>(null);
	/** Semestre aberto: o clicado, senão o primeiro futuro. */
	const pontoSel = $derived(
		trajetoria.find((p) => chavePonto(p) === selecionado) ??
			trajetoria.find((p) => p.tipo !== 'historico') ??
			trajetoria[0] ??
			null
	);
	const grupoSel = $derived(
		pontoSel ? (grupos.find((g) => g.tipo === pontoSel.tipo && g.periodo === pontoSel.periodo) ?? null) : null
	);
	const gruposCursados = $derived(grupos.filter((g) => g.tipo === 'historico'));
	const alturaBarra = (ira: number) =>
		faixa.max === faixa.min ? 60 : 25 + (75 * (ira - faixa.min)) / (faixa.max - faixa.min);

	const meta = $derived(Number.parseFloat(metaTexto.replace(',', '.')));
	const metaValida = $derived(Number.isFinite(meta) && meta > 0 && meta <= 5);
	const resultadoMeta = $derived(metaValida ? mencaoParaMeta(grupos, meta, opcoes) : null);
	const temFuturo = $derived(grupos.some((g) => g.tipo !== 'historico'));

	function formatarDelta(delta: number | null): string {
		if (delta == null) return '';
		// Com 4 casas, só é "=" o que nem aparece na 4ª casa.
		if (Math.abs(delta) < 0.0001) return '=';
		return `${delta > 0 ? '+' : '−'}${formatarIra(Math.abs(delta))}`;
	}

	function escolher(chave: string, valor: string) {
		const novo = { ...escolhas };
		if (valor === AUTOMATICO) delete novo[chave];
		else novo[chave] = valor === SEM_MENCAO ? '' : (valor as MencaoIra);
		iraSimuladorStore.escolhas = novo;
	}

	function aplicarAoGrupo(grupo: GrupoSimulacao, valor: string) {
		if (!valor) return;
		const novo = { ...escolhas };
		for (const l of grupo.linhas) {
			if (valor === AUTOMATICO) delete novo[l.chave];
			else novo[l.chave] = valor === SEM_MENCAO ? '' : (valor as MencaoIra);
		}
		iraSimuladorStore.escolhas = novo;
	}

	function limparAjustes() {
		if (!confirmandoLimpar) {
			confirmandoLimpar = true;
			return;
		}
		iraSimuladorStore.escolhas = {};
		confirmandoLimpar = false;
	}
</script>

{#snippet seletorTodas(grupo: GrupoSimulacao)}
	<select
		class="ira-select"
		aria-label="Aplicar menção a todas de {grupo.periodo}"
		onchange={(e) => {
			aplicarAoGrupo(grupo, e.currentTarget.value);
			e.currentTarget.value = '';
		}}
	>
		<option value="">Todas do semestre…</option>
		{#each MENCOES_IRA as m (m)}
			<option value={m}>{m}</option>
		{/each}
		<option value={SEM_MENCAO}>Sem menção</option>
		<option value={AUTOMATICO}>Automático</option>
	</select>
{/snippet}

{#snippet linhasGrupo(grupo: GrupoSimulacao)}
	<ul class="divide-y divide-border border-t border-border">
		{#each grupo.linhas as linha (linha.chave)}
			{@const ajustada = linha.chave in escolhas}
			{@const automatica = mencaoEfetiva(linha, efetivas)}
			<li class="flex items-center gap-2 px-3 py-2 text-sm {ajustada ? 'bg-blue-600/5' : ''}">
				<span class="hidden w-20 shrink-0 font-mono text-xs text-muted-foreground sm:block">{linha.codigo}</span>
				<span class="min-w-0 flex-1 truncate text-foreground/85" title="{linha.codigo} — {linha.nome}">{linha.nome}</span>
				<span class="shrink-0 text-xs tabular-nums text-muted-foreground">{linha.creditos} cr</span>
				<select
					class="ira-select"
					aria-label="Menção em {linha.codigo}"
					value={ajustada ? escolhas[linha.chave] || SEM_MENCAO : AUTOMATICO}
					onchange={(e) => escolher(linha.chave, e.currentTarget.value)}
				>
					<option value={AUTOMATICO}>
						{grupo.tipo === 'historico' ? 'Real' : 'Auto'} ({automatica ?? '—'})
					</option>
					{#each MENCOES_IRA as m (m)}
						<option value={m}>{m}</option>
					{/each}
					<option value={SEM_MENCAO}>Sem menção</option>
				</select>
			</li>
		{/each}
	</ul>
{/snippet}

<div class="flex flex-col gap-5">
		<!-- Resumo: de onde parte e aonde chega -->
		<div class="grid grid-cols-2 gap-3">
			<div class="rounded-xl border border-border bg-muted/50 px-4 py-3">
				<p class="text-xs font-medium text-muted-foreground">IRA atual</p>
				<p class="mt-0.5 text-2xl font-bold tabular-nums text-foreground/85">
					{formatarIraParaExibicao(iraOficial, iraTexto) || '—'}
				</p>
				<p class="text-xs text-muted-foreground">do seu histórico</p>
			</div>
			<div class="rounded-xl border border-blue-500/30 bg-blue-600/10 px-4 py-3">
				<p class="text-xs font-medium text-blue-800 dark:text-blue-300">IRA ao fim do plano</p>
				<p class="mt-0.5 text-2xl font-bold tabular-nums text-blue-900 dark:text-blue-100">
					{simulado ? formatarIra(simulado.ira) : '—'}
				</p>
				<p class="text-xs text-blue-800/80 dark:text-blue-300/70">
					{cenario === 'nenhum' ? 'só com seus ajustes' : `cenário ${ROTULO_CENARIO[cenario].toLowerCase()}`}

				</p>
			</div>
		</div>

		{#if aproximado}
			<div class="flex gap-2 rounded-lg border border-amber-500/25 bg-amber-600/10 px-3 py-2 text-xs leading-relaxed text-amber-900 dark:text-amber-200/90">
				<AlertTriangle class="mt-0.5 h-4 w-4 shrink-0" />
				<span>
					Seu histórico foi enviado antes do simulador e não guarda as reprovações já superadas, então o
					valor calculado pode divergir do oficial. Reenvie o histórico para ficar exato.
				</span>
			</div>
		{/if}

		<!-- Cenário -->
		<section aria-labelledby="ira-cenario">
			<h2 id="ira-cenario" class="text-sm font-semibold text-foreground">Como você espera ir nas próximas matérias?</h2>
			<div class="mt-2 grid grid-cols-4 gap-1 rounded-xl bg-muted p-1" role="radiogroup" aria-labelledby="ira-cenario">
				{#each CENARIOS_IRA as c (c)}
					<button
						type="button"
						role="radio"
						aria-checked={cenario === c}
						onclick={() => (iraSimuladorStore.cenario = c)}
						class="min-h-10 touch-manipulation rounded-lg px-2 text-sm font-medium transition-colors
							{cenario === c ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'}"
					>
						{ROTULO_CENARIO[c]}
					</button>
				{/each}
				<button
					type="button"
					role="radio"
					aria-checked={cenario === 'nenhum'}
					onclick={() => (iraSimuladorStore.cenario = 'nenhum')}
					class="min-h-10 touch-manipulation rounded-lg px-2 text-sm font-medium transition-colors
						{cenario === 'nenhum' ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'}"
				>
					Manual
				</button>
			</div>
			<p class="mt-2 text-xs text-muted-foreground">
				{#if mencaoCenario}
					Assume <strong class="text-foreground">{mencaoCenario}</strong> em todas as disciplinas que ainda
					não têm menção{cenario === 'realista' ? ' (a média do seu histórico)' : ''}. Você pode ajustar
					matérias específicas abaixo.
				{:else}
					Só as menções que você escolher abaixo entram na simulação.
				{/if}
			</p>
		</section>

		<!-- Trajetória -->
		{#if trajetoria.length > 1}
			<section aria-labelledby="ira-trajetoria">
				<h2 id="ira-trajetoria" class="text-sm font-semibold text-foreground">IRA ao fim de cada semestre <span class="font-normal text-muted-foreground">— toque para ver as matérias e menções</span></h2>
					<ol class="mt-2 flex gap-2 overflow-x-auto pb-1">
						{#each trajetoria as ponto, i (i)}
							{@const aberto = pontoSel != null && chavePonto(ponto) === chavePonto(pontoSel)}
							<li class="shrink-0">
								<button
									type="button"
									aria-pressed={aberto}
									aria-label="Ver matérias de {ponto.tipo === 'historico' ? 'último semestre cursado' : ponto.periodo}"
									onclick={() => (selecionado = chavePonto(ponto))}
									class="flex w-20 touch-manipulation flex-col items-center rounded-xl border px-2 py-2 transition-colors
										{aberto
										? 'border-blue-500 bg-blue-600/15 ring-2 ring-blue-500/40'
										: ponto.tipo === 'historico'
											? 'border-border bg-muted/50 hover:bg-muted'
											: 'border-blue-500/30 bg-blue-600/5 hover:bg-blue-600/10'}"
								>
									<span class="text-sm font-bold tabular-nums text-foreground">{formatarIra(ponto.ira)}</span>
									<div class="flex h-16 w-full items-end justify-center">
										<div
											class="w-6 rounded-t {ponto.tipo === 'historico' ? 'bg-foreground/25' : 'bg-blue-500/70'}"
											style="height: {alturaBarra(ponto.ira)}%"
										></div>
									</div>
									<span class="mt-1 text-xs font-medium text-foreground">{ponto.tipo === 'historico' ? 'Hoje' : ponto.periodo}</span>
									<span
										class="text-xs tabular-nums {ponto.tipo === 'historico' || ponto.delta == null
											? 'text-muted-foreground'
											: ponto.delta < -0.005
												? 'text-red-600 dark:text-red-400'
												: ponto.delta > 0.005
													? 'text-emerald-700 dark:text-emerald-400'
													: 'text-muted-foreground'}"
									>
										{ponto.tipo === 'historico' ? 'cursado' : formatarDelta(ponto.delta) || ' '}
									</span>
								</button>
							</li>
						{/each}
					</ol>
					{#if grupoSel}
						<div class="mt-3 rounded-xl border border-border">
							<div class="flex items-center justify-between gap-2 px-3 py-2">
								<h3 class="text-sm font-semibold text-foreground">
									Matérias de {grupoSel.periodo}
									<span class="ml-1 rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground">{ROTULO_GRUPO[grupoSel.tipo]}</span>
								</h3>
								{@render seletorTodas(grupoSel)}
							</div>
							{@render linhasGrupo(grupoSel)}
						</div>
					{/if}
			</section>
		{:else}
			<div class="flex flex-col items-center gap-3 rounded-xl border border-dashed border-border px-4 py-6 text-center text-sm text-muted-foreground">
				{#if iraSimuladorStore.planoCarregando}
					<span class="flex items-center gap-2"><Loader2 class="h-4 w-4 animate-spin" /> Gerando os próximos semestres…</span>
				{:else if temFuturo}
					<p>Escolha um cenário ou ajuste menções para ver o IRA de cada semestre.</p>
				{:else if iraSimuladorStore.planoComErro}
					<p>Não deu para gerar os próximos semestres agora.</p>
					<button
						type="button"
						onclick={() => iraSimuladorStore.garantirPlano()}
						class="min-h-10 rounded-lg border border-border bg-background px-4 font-medium text-foreground hover:bg-muted"
					>
						Tentar de novo
					</button>
				{:else}
					<p>Monte seu plano de formatura para ver como o IRA evolui nos próximos semestres.</p>
					<a
						href={ROUTES.PLANO_FORMATURA}
						class="flex min-h-10 items-center rounded-lg bg-blue-600 px-4 font-semibold text-white hover:bg-blue-700"
					>
						Ir para o Plano de Formatura
					</a>
				{/if}
			</div>
		{/if}

		<!-- Meta -->
		{#if temFuturo}
			<section aria-labelledby="ira-meta">
				<h2 id="ira-meta" class="flex items-center gap-1.5 text-sm font-semibold text-foreground">
					<Target class="h-4 w-4" /> Qual IRA você quer ter?
				</h2>
				<div class="mt-2 flex items-center gap-2">
					<label class="sr-only" for="ira-meta-input">IRA desejado</label>
					<input
						id="ira-meta-input"
						type="text"
						inputmode="decimal"
						placeholder="Ex.: 4,2"
						bind:value={metaTexto}
						class="h-10 w-24 rounded-lg border border-border bg-background px-3 text-sm tabular-nums"
					/>
					<p class="min-w-0 flex-1 text-xs text-muted-foreground" aria-live="polite">
						{#if !metaTexto}
							Informe uma meta entre 0 e 5 para ver a menção necessária.
						{:else if !metaValida}
							Use um valor entre 0 e 5.
						{:else if resultadoMeta?.mencao}
							Tirando <strong class="text-foreground">{resultadoMeta.mencao}</strong> em todas as matérias
							restantes você chega a
							<strong class="tabular-nums text-foreground">{formatarIra(resultadoMeta.ira ?? 0)}</strong>.
						{:else if resultadoMeta?.ira != null}
							Meta fora de alcance: o máximo possível (SS em tudo) é
							<strong class="tabular-nums text-foreground">{formatarIra(resultadoMeta.ira)}</strong>.
						{:else}
							Ainda não há disciplinas com menção para calcular a meta.
						{/if}
					</p>
				</div>
			</section>
		{/if}

		<!-- Passo a passo -->
		<div class="flex flex-wrap items-center gap-2">
			<button
				type="button"
				onclick={() => (mostrarCalculo = !mostrarCalculo)}
				disabled={!simulado}
				class="flex min-h-10 touch-manipulation items-center gap-1.5 rounded-lg border border-blue-500/40 bg-blue-600/10 px-3 text-sm font-semibold text-blue-800 transition-colors hover:bg-blue-600/20 disabled:opacity-40 dark:text-blue-200"
				aria-expanded={mostrarCalculo}
			>
				<Sigma class="h-4 w-4" />
				{mostrarCalculo ? 'Esconder o passo a passo' : 'Ver passo a passo do cálculo'}
			</button>
			<button
				type="button"
				onclick={exportarPdf}
				disabled={!simulado || exportando}
				class="flex min-h-10 touch-manipulation items-center gap-1.5 rounded-lg border border-border px-3 text-sm font-semibold text-foreground transition-colors hover:bg-muted disabled:opacity-40"
			>
				{#if exportando}
					<Loader2 class="h-4 w-4 animate-spin" />
				{:else}
					<FileDown class="h-4 w-4" />
				{/if}
				Exportar cálculo em PDF
			</button>
		</div>
		{#if erroExportar}
			<p class="text-xs text-red-700 dark:text-red-300" role="alert">
				Não deu para gerar o PDF. Tente de novo.
			</p>
		{/if}
		{#if mostrarCalculo && simulado}
			<div class="max-h-96 overflow-auto rounded-xl border border-border p-2">
				<CalculoIraTex resultado={simulado} />
			</div>
		{/if}

		<!-- Ajustes manuais -->
		{#if nAjustes > 0}
			<div class="flex items-center justify-between gap-2 rounded-xl bg-blue-600/10 px-3 py-2">
				<span class="text-sm text-blue-900 dark:text-blue-100">
					{nAjustes} {nAjustes === 1 ? 'matéria ajustada' : 'matérias ajustadas'} por você
				</span>
				<button
					type="button"
					onclick={limparAjustes}
					onblur={() => (confirmandoLimpar = false)}
					class="flex min-h-10 touch-manipulation items-center gap-1.5 rounded-lg border px-3 text-sm font-medium transition-colors
						{confirmandoLimpar
						? 'border-red-500/40 bg-red-600/10 text-red-700 dark:text-red-300'
						: 'border-border bg-background text-muted-foreground hover:text-foreground'}"
				>
					<RotateCcw class="h-4 w-4" />
					{confirmandoLimpar ? 'Confirmar: limpar ajustes' : 'Limpar ajustes'}
				</button>
			</div>
		{/if}

		{#if gruposCursados.length > 0}
			<details class="rounded-xl border border-border">
				<summary class="flex min-h-11 cursor-pointer items-center px-3 text-sm font-medium text-foreground">
					Corrigir menções de semestres já cursados
				</summary>
				<div class="flex flex-col gap-3 border-t border-border p-3">
					{#each gruposCursados as grupo, i (i)}
						<div class="rounded-lg border border-border">
							<div class="flex items-center justify-between gap-2 px-3 py-2">
								<span class="text-sm font-semibold text-foreground">{grupo.periodo}</span>
								{@render seletorTodas(grupo)}
							</div>
							{@render linhasGrupo(grupo)}
						</div>
					{/each}
				</div>
			</details>
		{/if}

		<p class="text-xs leading-relaxed text-muted-foreground">
			IRA = Σ(E·Cr·Se) / Σ(Cr·Se), com SS=5 … SR=0 e Se (semestre cursado) limitado a 6 — Resolução CEG
			0001/2020. Como no SIGAA, reprovação por falta (REPF), trancamentos e aproveitamentos não entram.
			Complementares não recebem menção e ficam fora da simulação automática.
		</p>
</div>

<style>
	.ira-select {
		flex-shrink: 0;
		min-height: 2.5rem;
		border-radius: 0.5rem;
		border: 1px solid hsl(var(--border));
		background: hsl(var(--background));
		padding: 0 0.5rem;
		font-size: 0.875rem;
		font-weight: 600;
		color: hsl(var(--foreground));
	}
</style>
