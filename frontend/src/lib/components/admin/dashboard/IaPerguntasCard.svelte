<script lang="ts">
	import { MessageCircleQuestion } from 'lucide-svelte';
	import type { AiPerguntasMetrics } from '$lib/types/dashboard';
	import { haQuanto } from '$lib/utils/dashboard-admin';
	import { linhasTemas } from '$lib/utils/ia-perguntas';

	/**
	 * Perguntas mais feitas à IA, por tema (get_ai_perguntas_metrics). Serve
	 * para escolher o que vai para o FAQ e ver o que foge do produto. Os trechos
	 * são os 120 primeiros caracteres da pergunta; os que traziam dado pessoal
	 * já foram apagados no banco e não chegam aqui.
	 */
	let { metricas }: { metricas: AiPerguntasMetrics } = $props();

	const agora = new Date();
	const linhas = $derived(linhasTemas(metricas));
	const fora = $derived(metricas.fora_de_escopo_exemplos ?? []);
	const n = (v: number) => (Number(v) || 0).toLocaleString('pt-BR');
</script>

<section class="rounded-xl border border-border bg-card px-5 py-4 text-card-foreground" data-testid="ia-perguntas">
	<h2 class="mb-3.5 flex items-center gap-2 text-sm font-bold text-card-foreground">
		<MessageCircleQuestion class="h-4 w-4" /> Perguntas mais feitas à IA ({metricas.dias} dias)
	</h2>

	{#if metricas.total === 0}
		<p class="text-[13px] leading-relaxed text-muted-foreground">
			Nenhuma pergunta classificada ainda. A classificação roda no backend a cada 6 horas.
			{#if metricas.pendentes > 0}
				Há {n(metricas.pendentes)}{metricas.pendentes >= 200 ? ' ou mais' : ''} na fila.
			{/if}
		</p>
	{:else}
		<div class="grid grid-cols-[repeat(auto-fit,minmax(140px,1fr))] gap-4">
			<div class="flex flex-col gap-1.5">
				<span class="rotulo">Digitadas</span>
				<span class="text-2xl font-bold text-card-foreground">{n(metricas.digitadas)}</span>
				<span class="text-xs text-muted-foreground">de {n(metricas.total)} classificadas</span>
			</div>
			<div class="flex flex-col gap-1.5">
				<span class="rotulo">De botão do site</span>
				<span class="text-2xl font-bold text-card-foreground">{n(metricas.automaticas)}</span>
				<span class="text-xs text-muted-foreground">texto pronto, não digitado</span>
			</div>
			<div class="flex flex-col gap-1.5">
				<span class="rotulo">Fora de escopo</span>
				<span class="text-2xl font-bold {metricas.fora_de_escopo > 0 ? 'text-status-warning' : 'text-card-foreground'}">
					{n(metricas.fora_de_escopo)}
				</span>
				<span class="text-xs text-muted-foreground">sem relação com o produto</span>
			</div>
			<div class="flex flex-col gap-1.5">
				<span class="rotulo">Texto apagado</span>
				<span class="text-2xl font-bold text-card-foreground">{n(metricas.sensiveis_removidas)}</span>
				<span class="text-xs text-muted-foreground">traziam dado pessoal</span>
			</div>
		</div>

		{#if linhas.length > 0}
			<span class="rotulo mt-5 block">Por tema</span>
			<ul class="mt-2 flex flex-col gap-2">
				{#each linhas as l (l.tema)}
					<li>
						<details class="tema">
							<summary class="grid cursor-pointer grid-cols-[1fr_auto] items-center gap-3 text-[13px]">
								<span class="flex min-w-0 flex-col gap-1">
									<span class="truncate font-semibold text-card-foreground">{l.rotulo}</span>
									<span class="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden="true">
										<span class="block h-full rounded-full bg-primary" style:width="{l.barra}%"></span>
									</span>
								</span>
								<span class="text-right text-muted-foreground">
									<strong class="text-card-foreground">{n(l.perguntas)}</strong> · {l.pct}%
									{#if l.automaticas > 0}
										<span class="block text-[11px]">{n(l.automaticas)} de botão</span>
									{/if}
								</span>
							</summary>
							{#if l.exemplos.length > 0}
								<ul class="mt-2 flex flex-col gap-1 border-l-2 border-border pl-3 text-[13px] text-muted-foreground">
									{#each l.exemplos as e, i (i)}
										<li>“{e}”</li>
									{/each}
								</ul>
							{:else}
								<p class="mt-2 pl-3 text-[13px] text-muted-foreground">Sem exemplo digitado neste período.</p>
							{/if}
						</details>
					</li>
				{/each}
			</ul>
		{/if}

		{#if fora.length > 0}
			<span class="rotulo mt-5 block">Fora de escopo (mais recentes)</span>
			<ul class="mt-2 flex flex-col gap-1 text-[13px] text-muted-foreground" data-testid="ia-perguntas-fora">
				{#each fora as f, i (i)}
					<li class="grid grid-cols-[1fr_auto] gap-3">
						<span class="min-w-0 break-words">“{f.texto}”</span>
						<span class="whitespace-nowrap text-xs">{haQuanto(f.created_at, agora)}</span>
					</li>
				{/each}
			</ul>
		{/if}

		<p class="mt-4 text-xs leading-relaxed text-muted-foreground">
			Trechos de até 120 caracteres. Respostas curtas ao assistente ({n(metricas.continuacoes)}) ficam fora do
			ranking. Última classificação {haQuanto(metricas.ultima_classificacao, agora)}{#if metricas.pendentes > 0}; {n(metricas.pendentes)}{metricas.pendentes >= 200 ? ' ou mais' : ''} na fila{/if}.
		</p>
	{/if}
</section>

<style>
	.rotulo {
		font-size: 11px;
		font-weight: 700;
		letter-spacing: 0.06em;
		text-transform: uppercase;
		color: hsl(var(--muted-foreground));
	}
	.tema summary {
		list-style: none;
	}
	.tema summary::-webkit-details-marker {
		display: none;
	}
	.tema summary:focus-visible {
		outline: 2px solid hsl(var(--ring));
		outline-offset: 2px;
		border-radius: 6px;
	}
</style>
