<script lang="ts" module>
	export interface NaturezaResumo {
		nome: string;
		realizado: number;
		exigido: number;
		/** Percentual (0–100) já calculado pela página. */
		pct: number;
	}
</script>

<script lang="ts">
	import { Loader2 } from 'lucide-svelte';
	import PerfilCard from './PerfilCard.svelte';
	import type { ResumoDisciplinas } from '$lib/utils/resumo-perfil';
	import type { IntegralizacaoResult } from '$lib/types/matriz';

	interface Props {
		/** IRA já formatado para exibição ('' quando ausente). */
		ira: string;
		semestreAtual: number | null | undefined;
		matrizCurricular: string | null | undefined;
		resumo: ResumoDisciplinas;
		integralizacao: IntegralizacaoResult | null;
		carregandoIntegralizacao: boolean;
		progressoTotal: number | null;
		naturezas: NaturezaResumo[];
	}

	let {
		ira,
		semestreAtual,
		matrizCurricular,
		resumo,
		integralizacao,
		carregandoIntegralizacao,
		progressoTotal,
		naturezas
	}: Props = $props();

	const destaques = $derived<{ rotulo: string; valor: string | number; legenda?: string }[]>([
		{ rotulo: 'IRA', valor: ira || '—' },
		{ rotulo: 'Semestre', valor: semestreAtual ? `${semestreAtual}º` : '—' },
		{ rotulo: 'Concluídas', valor: resumo.concluidas },
		{
			rotulo: 'Matérias cursando',
			valor: resumo.cursando,
			legenda: resumo.periodoEmCurso ? `em ${resumo.periodoEmCurso}` : undefined
		}
	]);
</script>

<PerfilCard titulo="Resumo acadêmico" tituloId="titulo-resumo">
	<dl class="grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-3">
		{#each destaques as d (d.rotulo)}
			<div
				class="bg-muted/50 flex flex-col-reverse rounded-xl p-3 text-center dark:bg-foreground/[0.04]"
			>
				<dt class="text-muted-foreground text-xs">
					{d.rotulo}
					{#if d.legenda}
						<span class="text-muted-foreground/80 block text-[0.6875rem] tabular-nums">
							{d.legenda}
						</span>
					{/if}
				</dt>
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
					{#each naturezas as n (n.nome)}
						<li>
							<div class="mb-1 flex justify-between gap-3 text-xs">
								<span class="text-foreground/85">{n.nome}</span>
								<span class="text-muted-foreground tabular-nums">
									{Math.min(n.realizado, n.exigido)}/{n.exigido} h
								</span>
							</div>
							<div class="bg-border h-1.5 overflow-hidden rounded-full dark:bg-foreground/10">
								<div class="bg-primary/70 h-full rounded-full" style:width="{n.pct}%"></div>
							</div>
						</li>
					{/each}
				</ul>
			{/if}
		{/if}
	</div>

	<p class="text-muted-foreground mt-5 border-t border-border pt-3 text-xs">
		Matriz {matrizCurricular || '—'}
		{#if resumo.reprovacoes > 0}
			· {resumo.reprovacoes} {resumo.reprovacoes === 1 ? 'reprovação' : 'reprovações'} no histórico
		{/if}
	</p>
</PerfilCard>
