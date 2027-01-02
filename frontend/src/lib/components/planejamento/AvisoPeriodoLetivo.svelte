<script lang="ts">
	/**
	 * Aviso discreto do calendário: fase fora de aulas (férias / matrícula / rematrícula /
	 * matrícula extraordinária) e oferta estimada num único bloco âmbar. Não renderiza
	 * nada quando não há o que avisar.
	 */
	import {
		avisoOfertaEstimada,
		resumoJanelas,
		rotuloFase,
		type PeriodoLetivo
	} from '$lib/utils/periodo-letivo';

	let {
		letivo,
		agora = new Date(),
		class: className = ''
	}: { letivo: PeriodoLetivo | null; agora?: Date; class?: string } = $props();

	const estimativa = $derived(avisoOfertaEstimada(letivo));
	// A janela em curso já sai como "aberta até dd/MM HH:mm"; as demais, como intervalos.
	// Em aulas, só aparece se o próximo período já tem janelas futuras divulgadas.
	const linhas = $derived(letivo ? resumoJanelas(letivo, agora) : []);
	const mostrarFase = $derived(
		!!letivo && (letivo.fase !== 'em_aulas' || linhas.length > 0)
	);
</script>

{#if estimativa || mostrarFase}
	<div
		data-testid="aviso-periodo-letivo"
		class="rounded-xl border border-amber-300/30 bg-amber-500/10 px-3 py-2 text-xs leading-snug text-amber-800 dark:text-amber-200/90 {className}"
	>
		{#if letivo && mostrarFase}
			<div data-testid="aviso-fase-periodo">
				<p class="font-medium">{rotuloFase(letivo)}</p>
				<ul class="mt-0.5 space-y-0.5">
					{#each linhas as linha (linha)}
						<li>{linha}</li>
					{/each}
				</ul>
			</div>
		{/if}
		{#if estimativa}
			<p data-testid="aviso-oferta-estimada" class={mostrarFase ? 'mt-1.5' : ''}>{estimativa}</p>
		{/if}
	</div>
{/if}
