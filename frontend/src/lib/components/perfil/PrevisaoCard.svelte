<script lang="ts">
	import { CalendarClock, Gauge, CirclePause } from 'lucide-svelte';
	import PerfilCard from './PerfilCard.svelte';
	import type { PrevisaoFormatura, Ritmo } from '$lib/utils/insights-perfil';

	interface Props {
		ritmo: Ritmo | null;
		previsao: PrevisaoFormatura | null;
		/** Quantidade de trancamentos/suspensões no histórico. */
		suspensoes: number;
	}

	let { ritmo, previsao, suspensoes }: Props = $props();

	/** Referência UnB: 1 crédito = 15 h. */
	const creditosAprox = $derived(ritmo ? Math.round(ritmo.horasPorPeriodo / 15) : null);
</script>

<PerfilCard titulo="Ritmo e previsão" tituloId="titulo-previsao">
	{#if !ritmo && !previsao && suspensoes === 0}
		<p class="text-muted-foreground text-sm">
			Ainda não há períodos suficientes no histórico para estimar seu ritmo.
		</p>
	{:else}
		<ul class="space-y-4">
			{#if ritmo}
				<li class="flex gap-3">
					<Gauge class="text-muted-foreground mt-0.5 size-4 shrink-0" aria-hidden="true" />
					<div class="min-w-0">
						<p class="text-muted-foreground text-xs">Ritmo médio</p>
						<p class="text-foreground text-sm font-semibold tabular-nums">
							{Math.round(ritmo.horasPorPeriodo)} h/semestre
							<span class="text-muted-foreground font-normal">· ~{creditosAprox} créditos</span>
						</p>
						<p class="text-muted-foreground text-xs tabular-nums">
							em {ritmo.periodos} {ritmo.periodos === 1 ? 'período cursado' : 'períodos cursados'}
						</p>
					</div>
				</li>
			{/if}

			{#if previsao}
				<li class="flex gap-3">
					<CalendarClock class="text-muted-foreground mt-0.5 size-4 shrink-0" aria-hidden="true" />
					<div class="min-w-0">
						<p class="text-muted-foreground flex items-center gap-2 text-xs">
							Previsão de formatura
							<span
								class="border-border text-muted-foreground rounded-full border px-1.5 py-px text-[0.625rem] font-semibold tracking-wide uppercase"
							>
								Estimativa
							</span>
						</p>
						<p class="text-foreground text-sm font-semibold tabular-nums">
							~{previsao.periodoEstimado}
							<span class="text-muted-foreground font-normal">
								· {previsao.semestresRestantes}
								{previsao.semestresRestantes === 1 ? 'semestre restante' : 'semestres restantes'}
							</span>
						</p>
						<p class="text-muted-foreground mt-0.5 text-xs">
							Com base no seu ritmo médio; não considera pré-requisitos nem oferta.
						</p>
					</div>
				</li>
			{/if}

			{#if suspensoes > 0}
				<li class="flex gap-3">
					<CirclePause class="text-muted-foreground mt-0.5 size-4 shrink-0" aria-hidden="true" />
					<div class="min-w-0">
						<p class="text-muted-foreground text-xs">Trancamentos/suspensões</p>
						<p class="text-foreground text-sm font-semibold tabular-nums">
							{suspensoes}
							{suspensoes === 1 ? 'período' : 'períodos'}
						</p>
					</div>
				</li>
			{/if}
		</ul>
	{/if}
</PerfilCard>
