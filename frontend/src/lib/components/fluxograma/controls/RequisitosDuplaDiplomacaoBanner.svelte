<script lang="ts">
	import type { CargaHorariaIntegralizada, DadosFluxogramaUser } from '$lib/types/user';
	import type { IntegralizacaoResult } from '$lib/types/matriz';
	import type { MateriaModel } from '$lib/types/materia';
	import {
		avaliarRequisitosDuplaDiplomacao,
		type AvaliacaoDuplaDiplomacao
	} from '$lib/services/dupla-diplomacao-requisitos.service';
	import RequisitosBanner from './RequisitosBanner.svelte';
	import type { Requisito, StatusRequisito as Status } from './requisitos-banner';

	type Props = {
		dadosFluxograma: DadosFluxogramaUser;
		integralizacao: IntegralizacaoResult | null;
		integralizacaoLoading?: boolean;
		materiasDestino: MateriaModel[];
		/** CH integralizada (PDF/SIGAA) do curso ATUAL do aluno, para o gate de "provável formando". */
		cargaHorariaIntegralizada?: CargaHorariaIntegralizada | null;
	};
	let {
		dadosFluxograma,
		integralizacao,
		integralizacaoLoading = false,
		materiasDestino,
		cargaHorariaIntegralizada = null
	}: Props = $props();

	let avaliacao = $state<AvaliacaoDuplaDiplomacao | null>(null);
	let avaliacaoRodando = $state(false);
	let erro = $state<string | null>(null);
	$effect(() => {
		avaliacao = null;
		erro = null;
		avaliacaoRodando = !!integralizacao && !integralizacaoLoading;
		if (!integralizacao || integralizacaoLoading) return;

		let cancelada = false;
		void avaliarRequisitosDuplaDiplomacao(
			dadosFluxograma,
			integralizacao,
			materiasDestino,
			cargaHorariaIntegralizada
		)
			.then((resultado) => {
				if (cancelada) return;
				avaliacao = resultado;
				if (!resultado)
					erro = 'Não foi possível concluir a análise. Tente novamente ou escolha outra matriz.';
				avaliacaoRodando = false;
			})
			.catch(() => {
				if (cancelada) return;
				erro = 'Não foi possível concluir a análise. Tente novamente ou escolha outra matriz.';
				avaliacaoRodando = false;
			});

		return () => {
			cancelada = true;
		};
	});

	// Os percentuais do service são frações (0 a 1)
	function pctFmt(v: number | null | undefined): string {
		if (v === null || v === undefined) return '—';
		// Não exibe 70% por arredondamento quando o requisito ainda não foi atingido.
		return `${(Math.floor(v * 1000) / 10).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`;
	}

	function iraFmt(v: number): string {
		return v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
	}
	const horasFmt = (valor: number) =>
		`${valor.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} h`;
	let progresso = $derived(avaliacao?.integralizacao);
	let plano = $derived(progresso?.planoPara70);

	let requisitos = $derived.by<Requisito[]>(() => {
		if (!avaliacao) return [];
		const { formando: f, integralizacao: i, ira: r } = avaliacao;
		const formandoStatus: Status =
			!f.podeAvaliar || f.atendeProvavelFormando === null
				? 'unknown'
				: f.atendeProvavelFormando
					? 'ok'
					: 'fail';
		const iraNumero = Number.isFinite(r.ira) ? r.ira : null;
		return [
			{
				id: 'formando',
				titulo: 'Provável formando no curso atual',
				valor: formandoStatus === 'unknown' ? undefined : pctFmt(f.pctIntegralizacaoSeConcluir),
				status: formandoStatus,
				detalhe:
					formandoStatus === 'unknown'
						? 'Atualize o histórico ou confirme sua condição com a coordenação.'
						: formandoStatus === 'ok'
							? 'As disciplinas matriculadas cobrem as horas que faltam para concluir o curso.'
							: `Ainda faltam ${horasFmt(Math.max(0, f.chFaltanteOrigem - f.chMatriculadaAtual))}, além das disciplinas matriculadas.`
			},
			{
				id: 'integ70',
				titulo: '70% das horas do segundo curso',
				valor: i.podeAvaliar ? pctFmt(i.pctIntegralizacaoDupla) : undefined,
				status: !i.podeAvaliar ? 'unknown' : i.atende70porcento ? 'ok' : 'fail',
				detalhe: !i.podeAvaliar
					? 'Carga horária da matriz indisponível. Confira com a coordenação.'
					: i.atende70porcento
						? 'Meta atingida.'
						: `Faltam ${horasFmt(i.planoPara70.horasFaltantes)} para atingir a meta.`
			},
			{
				id: 'ira',
				titulo: 'IRA de pelo menos 3,0',
				valor: iraNumero === null ? undefined : iraFmt(iraNumero),
				status: iraNumero === null ? 'unknown' : r.atendeIra ? 'ok' : 'fail',
				detalhe:
					iraNumero === null
						? 'Não foi possível ler seu IRA.'
						: r.atendeIra
							? 'Mínimo atendido.'
							: 'Seu IRA ainda está abaixo de 3,0.'
			},
			{
				id: 'verao',
				titulo: 'Semestre da solicitação',
				status: 'manual',
				detalhe:
					'Seja provável formando no semestre da solicitação. Em editais do segundo semestre para ingresso no primeiro período do ano seguinte, confira a exceção de verão: é preciso concluir o curso nesse período.'
			},
			{
				id: 'ingresso',
				titulo: 'Ingresso no curso atual',
				status: 'manual',
				detalhe: 'Confirme que você não ingressou no curso atual por dupla diplomação.'
			},
			{
				id: 'edital',
				titulo: 'Prazos e vagas',
				status: 'manual',
				detalhe: 'Confira as datas e as vagas do edital vigente.'
			}
		];
	});
</script>

{#snippet complemento()}
	{#if progresso?.podeAvaliar && plano}
		<section
			aria-label="Disciplinas para atingir 70%"
			class="border-primary/60 bg-accent rounded-xl border border-l-4 p-4 shadow-[var(--nf-shadow-card)]"
		>
			<div class="flex items-center justify-between gap-3">
				<h3 class="text-foreground text-base font-bold">Para chegar a 70%</h3>
				<span class="text-foreground text-sm font-semibold tabular-nums"
					>{pctFmt(progresso.pctIntegralizacaoDupla)} / 70%</span
				>
			</div>
			<div
				class="bg-primary/15 mt-3 h-1.5 overflow-hidden rounded-full"
				role="progressbar"
				aria-label="Progresso até a meta de 70%"
				aria-valuemin={0}
				aria-valuemax={70}
				aria-valuenow={Math.min(70, progresso.pctIntegralizacaoDupla * 100)}
			>
				<div
					class="bg-primary h-full rounded-full"
					style:width="{Math.min(100, (progresso.pctIntegralizacaoDupla / 0.7) * 100)}%"
				></div>
			</div>
			{#if progresso.atende70porcento}
				<p class="text-status-success mt-3 text-xl font-semibold">Meta atingida</p>
				<p class="text-foreground mt-1 text-sm">Nenhuma matéria adicional para este requisito.</p>
			{:else if plano.quantidadeMinima !== null}
				<p class="text-foreground mt-3 text-2xl font-semibold">
					{plano.quantidadeMinima}
					{plano.quantidadeMinima === 1 ? 'matéria' : 'matérias'}
				</p>
				<p class="text-foreground mt-1 text-sm">
					Estimativa mínima · faltam {horasFmt(plano.horasFaltantes)}
				</p>
				<details class="border-border mt-3 border-t pt-1">
					<summary
						class="text-accent-foreground flex min-h-11 cursor-pointer items-center text-sm font-medium"
						>Ver matérias sugeridas</summary
					>
					<ul class="divide-border divide-y">
						{#each plano.disciplinas as disciplina (disciplina.codigo)}
							<li class="py-2 text-sm">
								<p class="text-foreground font-medium">{disciplina.nome || disciplina.codigo}</p>
								<p class="text-muted-foreground mt-0.5 text-xs">
									{disciplina.codigo} · {horasFmt(disciplina.horas)} · {disciplina.optativa
										? 'Optativa'
										: 'Obrigatória'}
								</p>
							</li>
						{/each}
					</ul>
					<p class="text-muted-foreground mt-2 text-xs leading-relaxed">
						Exemplo de combinação. Confira a oferta e os pré-requisitos antes de montar sua grade.
					</p>
				</details>
			{:else}
				<p class="text-foreground mt-3 text-xl font-semibold">
					Faltam {horasFmt(plano.horasFaltantes)}
				</p>
				<p class="text-foreground mt-1 text-sm">
					A grade disponível não permite estimar quantas matérias.
				</p>
			{/if}
			<details class="mt-2">
				<summary class="text-muted-foreground flex min-h-11 cursor-pointer items-center text-xs"
					>Como calculamos?</summary
				>
				<p class="text-muted-foreground mt-1 text-xs leading-relaxed">
					A meta é de {horasFmt(plano.horasMeta)}. Contam obrigatórias e optativas, até o limite
					exigido. Estágios e atividades complementares obrigatórias ficam fora. A estimativa usa o
					menor número de matérias pendentes conhecidas; outras escolhas podem exigir mais.
				</p>
			</details>
		</section>
	{/if}
{/snippet}

<RequisitosBanner
	tipo="dupla"
	{requisitos}
	{erro}
	{complemento}
	avaliacaoPronta={!!avaliacao && !avaliacaoRodando}
	carregando={avaliacaoRodando || integralizacaoLoading}
	temIntegralizacao={!!integralizacao}
/>
