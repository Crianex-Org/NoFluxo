<script lang="ts">
	import { ChevronDown } from 'lucide-svelte';
	import DisciplinaList from './DisciplinaList.svelte';
	import { getIntegralizacao, pct } from '$lib/services/integralizacao.service';
	import { formatarIraParaExibicao } from '$lib/utils/ira';
	import type { CasarDisciplinasResponse, UploadPdfResponse } from '$lib/services/upload.service';
	import type { IntegralizacaoResult } from '$lib/types/matriz';

	interface Props {
		data: CasarDisciplinasResponse;
		extractedData?: UploadPdfResponse | null;
	}

	let { data, extractedData = null }: Props = $props();

	let integralizacao = $state<IntegralizacaoResult | null>(null);

type MateriaListItem = Record<string, unknown> & {
	status?: string;
	status_fluxograma?: string;
};

	// Fonte única: carga_horaria_integralizada do PDF. Calcula integralização (exigido da matriz + realizado do PDF).
	$effect(() => {
		const cc = data.matriz_curricular ?? extractedData?.matriz_curricular ?? '';
		const ch = extractedData?.carga_horaria_integralizada;
		if (!cc || !ch) return;
		getIntegralizacao({
			curriculoCompleto: cc,
			dadosFluxograma: null,
			cargaHorariaIntegralizada: ch
		}).then((r) => {
			integralizacao = r;
		});
	});

	// Total só de obrigatórias (nivel > 0), sem optativas; vem do backend ou soma concluídas + pendentes
	let totalObrigatorias = $derived(
		data.resumo.total_obrigatorias ??
			(data.resumo.total_obrigatorias_concluidas ?? 0) + (data.resumo.total_obrigatorias_pendentes ?? 0)
	);

	/** Texto do IRA como no PDF (valor_texto), para não arredondar na tela de validação. */
	let iraTextoHistorico = $derived.by(() => {
		const row = extractedData?.extracted_data?.find(
			(d) => (d as { tipo_dado?: string }).tipo_dado === 'IRA'
		) as { valor_texto?: string } | undefined;
		return row?.valor_texto ?? data.dados_validacao?.ira_texto ?? null;
	});

	function isStatusConcluido(item: MateriaListItem): boolean {
		const status = String(item.status ?? '').trim().toUpperCase();
		const fluxo = String(item.status_fluxograma ?? '').trim().toLowerCase();
		return fluxo === 'concluida' || fluxo === 'concluida_equivalencia' || status === 'APR' || status === 'CUMP' || status === 'DISP';
	}

	function isStatusMatr(item: MateriaListItem): boolean {
		const status = String(item.status ?? '').trim().toUpperCase();
		const fluxo = String(item.status_fluxograma ?? '').trim().toLowerCase();
		return fluxo === 'em_andamento' || status === 'MATR';
	}

	// Na tela de upload, optativas TRANC/REP/CANC não devem aparecer:
	// exibimos somente concluídas e em andamento (MATR), em listas separadas.
	let optativasConcluidas = $derived.by(
		() => ((data.materias_optativas ?? []) as MateriaListItem[]).filter(isStatusConcluido)
	);
	let optativasEmAndamento = $derived.by(
		() => ((data.materias_optativas ?? []) as MateriaListItem[]).filter(isStatusMatr)
	);

	let totalOptativas = $derived(optativasConcluidas.length + optativasEmAndamento.length);

	let stats = $derived([
		{
			label: 'Obrigatórias concluídas',
			value: `${data.resumo.total_obrigatorias_concluidas ?? 0}/${totalObrigatorias}`,
			title: 'Obrigatórias concluídas (APR/CUMP/DISP ou por equivalência) do total da matriz'
		},
		{
			label: 'Obrigatórias pendentes',
			value: data.resumo.total_obrigatorias_pendentes ?? 0,
			title: 'Obrigatórias ainda não concluídas'
		},
		{
			label: 'Optativas',
			value: totalOptativas,
			title: 'Optativas concluídas + em andamento'
		}
	]);

	let curso = $derived(extractedData?.curso_extraido ?? null);
	let matriz = $derived(data.matriz_curricular ?? extractedData?.matriz_curricular ?? null);
	let ira = $derived(
		data.dados_validacao?.ira != null
			? formatarIraParaExibicao(data.dados_validacao.ira, iraTextoHistorico)
			: null
	);
	let progresso = $derived(
		integralizacao ? pct(integralizacao.exigido.chTotal, integralizacao.realizado.chTotal) : null
	);
	let totalListas = $derived(
		(data.materias_concluidas?.length ?? 0) + (data.materias_pendentes?.length ?? 0) + totalOptativas
	);
</script>

<div class="min-w-0 space-y-4">
	{#if curso || matriz || ira}
		<dl class="text-muted-foreground flex flex-wrap justify-center gap-x-4 gap-y-1 text-center text-xs sm:text-sm">
			{#if curso}
				<div><dt class="sr-only">Curso</dt><dd class="text-foreground font-semibold">{curso}</dd></div>
			{/if}
			{#if matriz}
				<div class="flex gap-1"><dt>Matriz</dt><dd class="text-foreground font-medium">{matriz}</dd></div>
			{/if}
			{#if ira}
				<div class="flex gap-1"><dt>IRA</dt><dd class="text-foreground font-medium">{ira}</dd></div>
			{/if}
		</dl>
	{/if}

	<div class="grid grid-cols-3 gap-2 sm:gap-3">
		{#each stats as stat}
			<div
				class="border-border bg-muted/40 rounded-xl border p-2.5 text-center sm:p-3 dark:border-foreground/5 dark:bg-foreground/[0.03]"
				title={stat.title}
			>
				<p class="text-foreground text-lg font-bold tabular-nums sm:text-2xl">{stat.value}</p>
				<p class="text-muted-foreground text-[11px] leading-tight sm:text-xs">{stat.label}</p>
			</div>
		{/each}
	</div>

	{#if integralizacao && progresso != null}
		<div>
			<div class="mb-1.5 flex items-baseline justify-between text-xs sm:text-sm">
				<span class="text-muted-foreground">Carga horária integralizada</span>
				<span class="text-foreground font-semibold tabular-nums">
					{integralizacao.realizado.chTotal}/{integralizacao.exigido.chTotal} h · {progresso}%
				</span>
			</div>
			<div
				class="bg-border h-2 overflow-hidden rounded-full dark:bg-foreground/10"
				role="progressbar"
				aria-label="Carga horária integralizada"
				aria-valuemin={0}
				aria-valuemax={100}
				aria-valuenow={progresso}
			>
				<div class="bg-primary h-full rounded-full" style:width="{progresso}%"></div>
			</div>
		</div>
	{/if}

	{#if totalListas > 0}
		<details class="group">
			<summary
				class="text-foreground flex cursor-pointer list-none items-center justify-center gap-1.5 rounded-lg py-2 text-sm font-medium hover:bg-foreground/5 [&::-webkit-details-marker]:hidden"
			>
				Conferir disciplinas
				<ChevronDown class="size-4 transition-transform group-open:rotate-180" aria-hidden="true" />
			</summary>
			<div class="mt-2 space-y-3">
				{#if data.materias_concluidas?.length}
					<DisciplinaList
						title="Disciplinas Concluídas"
						items={data.materias_concluidas as any[]}
						variant="found"
					/>
				{/if}

				{#if data.materias_pendentes?.length}
					<DisciplinaList
						title="Disciplinas Pendentes"
						items={data.materias_pendentes as any[]}
						variant="missing"
					/>
				{/if}

				{#if optativasConcluidas.length}
					<DisciplinaList
						title="Optativas Concluídas"
						items={optativasConcluidas as any[]}
						variant="found"
					/>
				{/if}

				{#if optativasEmAndamento.length}
					<DisciplinaList
						title="Optativas em Andamento (MATR)"
						items={optativasEmAndamento as any[]}
						variant="elective"
					/>
				{/if}
			</div>
		</details>
	{/if}
</div>
