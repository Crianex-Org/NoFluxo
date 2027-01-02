<script lang="ts" module>
	/** Previsão vinda do Plano de formatura (Motor 2) — a mesma da tela do plano. */
	export type PrevisaoPlano =
		| { estado: 'carregando' }
		| { estado: 'sem-plano' }
		| { estado: 'erro' }
		| { estado: 'ok'; formatura: string | null; semestres: number | null };
</script>

<script lang="ts">
	import { ArrowRight, CalendarClock, Gauge, CirclePause, Loader2 } from 'lucide-svelte';
	import PerfilCard from './PerfilCard.svelte';
	import { ROUTES } from '$lib/config/routes';
	import type { Ritmo } from '$lib/utils/insights-perfil';

	interface Props {
		ritmo: Ritmo | null;
		previsao: PrevisaoPlano;
		/** Quantidade de trancamentos/suspensões no histórico. */
		suspensoes: number;
	}

	let { ritmo, previsao, suspensoes }: Props = $props();

	/** Referência UnB: 1 crédito = 15 h. */
	const creditosAprox = $derived(ritmo ? Math.round(ritmo.horasPorPeriodo / 15) : null);
</script>

<PerfilCard titulo="Ritmo e formatura" tituloId="titulo-previsao">
	<ul class="space-y-4">
		<li class="flex gap-3">
			<CalendarClock class="text-muted-foreground mt-0.5 size-4 shrink-0" aria-hidden="true" />
			<div class="min-w-0 flex-1">
				<p class="text-muted-foreground text-xs">Formatura prevista</p>
				{#if previsao.estado === 'ok' && previsao.formatura}
					<p class="text-foreground text-sm font-semibold tabular-nums">
						{previsao.formatura}
						{#if previsao.semestres != null}
							<span class="text-muted-foreground font-normal">
								· {previsao.semestres}
								{previsao.semestres === 1 ? 'semestre restante' : 'semestres restantes'}
							</span>
						{/if}
					</p>
					<a href={ROUTES.PLANO_FORMATURA} class="link-plano">
						Ver plano de formatura
						<ArrowRight class="size-3.5" aria-hidden="true" />
					</a>
				{:else if previsao.estado === 'carregando'}
					<p class="text-muted-foreground flex items-center gap-2 text-sm">
						<Loader2 class="size-4 animate-spin" aria-hidden="true" />
						Calculando pelo seu plano…
					</p>
				{:else}
					<p class="text-muted-foreground text-sm">
						{previsao.estado === 'erro'
							? 'Não foi possível calcular agora.'
							: 'Monte seu plano para ver quando você se forma.'}
					</p>
					<a href={ROUTES.PLANO_FORMATURA} class="link-plano">
						{previsao.estado === 'erro' ? 'Abrir plano de formatura' : 'Gerar plano de formatura'}
						<ArrowRight class="size-3.5" aria-hidden="true" />
					</a>
				{/if}
			</div>
		</li>

		{#if ritmo}
			<li class="flex gap-3">
				<Gauge class="text-muted-foreground mt-0.5 size-4 shrink-0" aria-hidden="true" />
				<div class="min-w-0">
					<p class="text-muted-foreground text-xs">Ritmo médio até aqui</p>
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
</PerfilCard>

<style>
	.link-plano {
		display: inline-flex;
		align-items: center;
		gap: 0.25rem;
		margin-top: 0.25rem;
		font-size: 0.75rem;
		font-weight: 600;
		color: hsl(var(--primary));
		border-radius: 6px;
	}

	.link-plano:hover {
		text-decoration: underline;
	}

	.link-plano:focus-visible {
		outline: none;
		box-shadow: 0 0 0 3px hsl(var(--ring) / 0.35);
	}
</style>
