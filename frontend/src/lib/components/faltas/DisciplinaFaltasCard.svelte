<script lang="ts">
	/**
	 * Uma disciplina em curso na lista: contador − / + (o + abre o registro, o −
	 * desfaz a falta mais recente com "Desfazer" no toast), barra até o limite e
	 * a próxima aula. Tocar no card abre o detalhe.
	 */
	import { AlertTriangle, CheckCircle2, ChevronRight, Minus, Plus } from 'lucide-svelte';
	import type { DisciplinaVisao } from '$lib/stores/faltas.store.svelte';
	import { horarioLegivel } from '$lib/utils/sigaa';
	import { formatarDataCurta, nomeDiaSemana, proximaAula, type PeriodoLetivo } from '$lib/utils/faltas';
	import { BARRA_NIVEL, ROTULO_NIVEL, SELO_NIVEL } from './nivel';

	let {
		disciplina,
		selecionada = false,
		hoje,
		periodo = null,
		onAbrir,
		onRegistrar,
		onRemoverUltima
	}: {
		disciplina: DisciplinaVisao;
		selecionada?: boolean;
		hoje: string;
		periodo?: PeriodoLetivo | null;
		onAbrir: () => void;
		onRegistrar: () => void;
		onRemoverUltima: () => void;
	} = $props();

	const s = $derived(disciplina.situacao);
	const largura = $derived(Math.min(100, s.usoDoLimite * 100));
	const proxima = $derived(proximaAula(disciplina.aulasPorDia, hoje, periodo));
</script>

<article
	class="mg-panel group relative rounded-2xl p-4 transition-colors {selecionada
		? 'ring-2 ring-blue-600/60 dark:ring-blue-400/60'
		: ''}"
>
	<div class="flex items-start gap-3">
		<button
			type="button"
			class="min-w-0 flex-1 rounded-lg text-left after:absolute after:inset-0 after:rounded-2xl focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-blue-600"
			onclick={onAbrir}
			aria-label="Ver detalhes de {disciplina.nome}"
			aria-current={selecionada ? 'true' : undefined}
		>
			<span class="block truncate text-sm font-semibold text-foreground">
				{disciplina.nome}
			</span>
			<span class="mt-0.5 block truncate text-xs text-muted-foreground">
				{disciplina.codigo}
				{#if disciplina.turmaEfetiva}· Turma {disciplina.turmaEfetiva.turma}{/if}
				· {disciplina.horario ? horarioLegivel(disciplina.horario) : 'Horário não definido'}
			</span>
		</button>

		<!-- Botões ficam acima do link que cobre o card. -->
		<div class="relative z-10 flex shrink-0 items-center gap-1.5">
			<button
				type="button"
				class="mg-icon-btn h-10 w-10"
				aria-label="Remover a falta mais recente de {disciplina.nome}"
				title="Remover a falta mais recente"
				disabled={s.faltas === 0}
				onclick={onRemoverUltima}
			>
				<Minus class="h-4 w-4" />
			</button>
			<div class="min-w-12 text-center leading-none">
				<span class="block text-xl font-bold tabular-nums text-foreground">{s.faltas}</span>
				<span class="text-[10px] text-muted-foreground">{s.faltas === 1 ? 'falta' : 'faltas'}</span>
			</div>
			<button
				type="button"
				class="mg-btn mg-btn-primary h-10 w-10 !px-0"
				aria-label="Registrar falta em {disciplina.nome}"
				title="Registrar falta"
				onclick={onRegistrar}
			>
				<Plus class="h-4 w-4" />
			</button>
		</div>
	</div>

	<div class="mt-3 flex items-center gap-3">
		<div
			class="h-2 flex-1 overflow-hidden rounded-full bg-muted"
			role="progressbar"
			aria-valuemin={0}
			aria-valuemax={Math.max(1, s.limite)}
			aria-valuenow={Math.min(s.faltas, Math.max(1, s.limite))}
			aria-valuetext="{s.faltas} de {s.limite} faltas"
			aria-label="Faltas de {disciplina.nome} em relação ao limite"
		>
			<div class="h-full rounded-full transition-[width] duration-300 {BARRA_NIVEL[s.nivel]}" style="width: {largura}%"></div>
		</div>
		<span class="text-xs tabular-nums text-muted-foreground">{s.faltas}/{s.limite}</span>
	</div>

	<div class="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
		<span class="inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-medium ring-1 {SELO_NIVEL[s.nivel]}">
			{#if s.nivel === 'ok'}
				<CheckCircle2 class="h-3.5 w-3.5" aria-hidden="true" />
			{:else}
				<AlertTriangle class="h-3.5 w-3.5" aria-hidden="true" />
			{/if}
			{ROTULO_NIVEL[s.nivel]}
			{#if s.restantes > 0}<span class="font-normal">· restam {s.restantes}</span>{/if}
		</span>
		<span class="inline-flex items-center gap-1 text-muted-foreground">
			{#if proxima}
				Próxima aula: {nomeDiaSemana(proxima).slice(0, 3)}, {formatarDataCurta(proxima)}
			{/if}
			<ChevronRight class="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
		</span>
	</div>
</article>
