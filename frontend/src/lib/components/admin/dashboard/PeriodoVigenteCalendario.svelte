<script lang="ts">
	/**
	 * Período vigente segundo o backend (calendário acadêmico + eventos, verão incluído).
	 * O card acima vem da RPC `periodo_letivo_vigente`, que ignora o verão; esta linha
	 * mostra o que o sistema usa para o aluno e avisa quando os dois divergem.
	 */
	import { resumoJanelas, rotuloFase, type PeriodoLetivo } from '$lib/utils/periodo-letivo';

	let {
		letivo,
		periodoRpc = null,
		agora = new Date()
	}: { letivo: PeriodoLetivo | null; periodoRpc?: string | null; agora?: Date } = $props();

	const vigente = $derived(letivo ? (letivo.periodoVigente ?? letivo.periodo) : null);
	const linhas = $derived(letivo ? resumoJanelas(letivo, agora) : []);
	const dataPura = (d: string | null) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}` : null);
	const aulasVerao = $derived(
		letivo?.verao && letivo.verao.dataInicio && letivo.verao.dataFim
			? `${dataPura(letivo.verao.dataInicio)} a ${dataPura(letivo.verao.dataFim)}`
			: null
	);
</script>

{#if letivo && vigente}
	<div class="periodo-vigente" data-testid="periodo-vigente-calendario">
		<p>
			<strong>Vigente para o aluno: {vigente}</strong> — {rotuloFase(letivo)}
			{#if periodoRpc && periodoRpc !== vigente}
				<span class="divergente">(a RPC do banco diz {periodoRpc})</span>
			{/if}
		</p>
		{#if letivo.verao}
			<p>
				Verão {letivo.verao.periodo}{#if aulasVerao}: aulas {aulasVerao}{/if}{#if !letivo.verao.vigente} · ainda não aberto{/if}
			</p>
		{:else}
			<p class="sem-verao">Nenhum verão cadastrado no calendário.</p>
		{/if}
		{#if linhas.length > 0}
			<ul>
				{#each linhas as linha (linha)}
					<li>{linha}</li>
				{/each}
			</ul>
		{/if}
	</div>
{/if}

<style>
	.periodo-vigente {
		flex-basis: 100%;
		font-size: 0.75rem;
		line-height: 1.4;
		opacity: 0.9;
	}
	.divergente {
		color: rgb(217 119 6);
	}
	.sem-verao {
		opacity: 0.7;
	}
	ul {
		margin-top: 0.125rem;
	}
</style>
