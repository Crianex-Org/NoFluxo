<script lang="ts">
	import { ArrowRight, CircleCheck, Lightbulb, TriangleAlert } from 'lucide-svelte';
	import PerfilCard from './PerfilCard.svelte';
	import type { Lead, TomLead } from '$lib/utils/insights-perfil';

	interface Props {
		leads: Lead[];
	}

	let { leads }: Props = $props();

	const ICONE = { info: Lightbulb, alerta: TriangleAlert, sucesso: CircleCheck } as const;

	const COR: Record<TomLead, string> = {
		info: 'hsl(var(--primary))',
		alerta: 'hsl(var(--status-warning))',
		sucesso: 'hsl(var(--status-success))'
	};
</script>

{#if leads.length}
	<PerfilCard titulo="Próximos passos" tituloId="titulo-proximos-passos">
		<ul class="-mx-2 -mb-2 space-y-1">
			{#each leads as lead (lead.id)}
				{@const Icone = ICONE[lead.tom]}
				<li>
					<a href={lead.href} class="passo">
						<span
							class="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-lg"
							style:color={COR[lead.tom]}
							style:background="color-mix(in srgb, {COR[lead.tom]} 12%, transparent)"
						>
							<Icone class="size-4" aria-hidden="true" />
						</span>
						<span class="min-w-0 flex-1">
							<span class="text-foreground block text-sm font-medium">{lead.titulo}</span>
							<span class="text-muted-foreground block text-xs">{lead.descricao}</span>
						</span>
						<ArrowRight class="mt-1.5 size-4 shrink-0 opacity-60" aria-hidden="true" />
					</a>
				</li>
			{/each}
		</ul>
	</PerfilCard>
{/if}

<style>
	.passo {
		display: flex;
		align-items: flex-start;
		gap: 0.75rem;
		padding: 0.6rem 0.5rem;
		border-radius: 12px;
		color: hsl(var(--foreground));
		transition: background 0.15s ease;
	}

	.passo:hover {
		background: hsl(var(--foreground) / 0.05);
	}

	.passo:focus-visible {
		outline: none;
		box-shadow: 0 0 0 3px hsl(var(--ring) / 0.35);
	}
</style>
