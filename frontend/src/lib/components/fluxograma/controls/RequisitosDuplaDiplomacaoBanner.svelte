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
		return `${(v * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`;
	}

	function iraFmt(v: number): string {
		return v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
	}

	let requisitos = $derived.by<Requisito[]>(() => {
		if (!avaliacao) return [];
		const { formando: f, integralizacao: i, ira: r } = avaliacao;

		// ── Provável formando ──
		const formandoStatus: Status =
			!f.podeAvaliar || f.atendeProvavelFormando === null
				? 'unknown'
				: f.atendeProvavelFormando
					? 'ok'
					: 'fail';

		// ── IRA ──
		const iraNumero = typeof r.ira === 'number' ? r.ira : null;
		const iraStatus: Status = iraNumero === null ? 'unknown' : r.atendeIra ? 'ok' : 'fail';

		return [
			{
				id: 'formando',
				titulo: 'Provável formando no curso atual',
				valor: formandoStatus === 'unknown' ? undefined : pctFmt(f.pctIntegralizacaoSeConcluir),
				status: formandoStatus,
				detalhe:
					formandoStatus === 'unknown'
						? 'Não conseguimos calcular a CH exigida do seu curso atual. Valide pelo PPC ou atualize seu currículo no perfil.'
						: formandoStatus === 'ok'
							? 'Ao concluir as disciplinas matriculadas, você atinge 100% da CH do curso atual.'
							: `Ao concluir as disciplinas matriculadas, a integralização chegaria a ${pctFmt(f.pctIntegralizacaoSeConcluir)}, abaixo dos 100% exigidos.`
			},
			{
				id: 'integ70',
				titulo: 'Mínimo de 70% de integralização no curso pretendido',
				valor: pctFmt(i.pctIntegralizacaoDupla),
				status: i.atende70porcento ? 'ok' : 'fail',
				detalhe: i.atende70porcento
					? 'Atende ao mínimo de 70% (obrigatórias + optativas, sem estágio e complementares no cálculo).'
					: 'Abaixo do mínimo de 70%. Cálculo: obrigatórias + optativas (limitadas ao exigido), sem estágio e complementares.'
			},
			{
				id: 'ira',
				titulo: 'IRA igual ou maior que 3,0',
				valor: iraNumero === null ? undefined : iraFmt(iraNumero),
				status: iraStatus,
				detalhe:
					iraStatus === 'unknown'
						? 'Não foi possível ler o seu IRA.'
						: iraStatus === 'ok'
							? 'Atende ao mínimo de 3,0.'
							: 'Abaixo do mínimo de 3,0.'
			},
			{
				id: 'ingresso',
				titulo: 'Não ter ingressado no curso atual por dupla diplomação',
				status: 'manual',
				detalhe: 'Não verificamos essa condição. Confira por conta própria.'
			},
			{
				id: 'edital',
				titulo: 'Data de referência e vagas do edital',
				status: 'manual',
				detalhe:
					'Confira a data de referência oficial da coordenação e as vagas ofertadas no edital vigente.'
			}
		];
	});
</script>

<RequisitosBanner
	tipo="dupla"
	{requisitos}
	{erro}
	avaliacaoPronta={!!avaliacao && !avaliacaoRodando}
	carregando={avaliacaoRodando || integralizacaoLoading}
	temIntegralizacao={!!integralizacao}
/>
