<script lang="ts">
	import type { CargaHorariaIntegralizada, DadosFluxogramaUser } from '$lib/types/user';
	import type { IntegralizacaoResult } from '$lib/types/matriz';
	import RequisitosBanner from './RequisitosBanner.svelte';
	import type { Requisito, StatusRequisito as Status } from './requisitos-banner';
	import {
		avaliarRequisitosMudancaCurso,
		type AvaliacaoMudancaCurso
	} from '$lib/services/mudanca-curso-requisitos.service';
	type Props = {
		dadosFluxograma: DadosFluxogramaUser;
		integralizacao: IntegralizacaoResult | null;
		integralizacaoOrigem?: IntegralizacaoResult | null;
		cargaHorariaIntegralizada?: CargaHorariaIntegralizada | null;
		integralizacaoLoading?: boolean;
	};
	let {
		dadosFluxograma,
		integralizacao,
		integralizacaoOrigem,
		cargaHorariaIntegralizada = null,
		integralizacaoLoading = false
	}: Props = $props();

	let avaliacao = $state<AvaliacaoMudancaCurso | null>(null);
	let avaliacaoRodando = $state(false);
	let erro = $state<string | null>(null);
	$effect(() => {
		avaliacao = null;
		erro = null;
		avaliacaoRodando = !!integralizacao && !integralizacaoLoading;
		if (!integralizacao || integralizacaoLoading) return;

		let cancelada = false;
		void avaliarRequisitosMudancaCurso(
			dadosFluxograma,
			integralizacao,
			integralizacaoOrigem,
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

	const impeditivo = (v: boolean | null): Status => (v === null ? 'unknown' : v ? 'fail' : 'ok');

	let requisitos = $derived.by<Requisito[]>(() => {
		if (!avaliacao) return [];
		const { origem: o, destino: d } = avaliacao;
		const faltam = o.codigosPendentes.length;

		const lista: Requisito[] = [
			{
				id: 'obrig12',
				titulo: 'Obrigatórias dos 1º e 2º períodos',
				valor: `${o.obrigatoriosConcluidos}/${o.obrigatoriosPeriodos12Total}`,
				status: !o.podeAvaliar ? 'unknown' : faltam === 0 ? 'ok' : 'fail',
				detalhe: !o.podeAvaliar
					? 'Não foi possível carregar a grade do curso de origem.'
					: faltam === 0
						? 'Todas as obrigatórias dos dois primeiros semestres do curso de origem foram integralizadas.'
						: `Faltam ${faltam}: ${o.codigosPendentes.slice(0, 5).join(', ')}${faltam > 5 ? '…' : ''}`
			},
			{
				id: 'ch75',
				titulo: 'Carga horária concluída abaixo de 75%',
				valor:
					o.percentualCargaConcluida !== null
						? `${o.percentualCargaConcluida.toLocaleString('pt-BR')}%`
						: undefined,
				status: impeditivo(o.ultrapassou75PorcentoCarga),
				detalhe:
					o.ultrapassou75PorcentoCarga === null
						? 'Não foi possível calcular o percentual de carga concluída.'
						: o.ultrapassou75PorcentoCarga
							? 'Impeditivo: você já concluiu 75% ou mais da carga do curso de origem.'
							: 'Dentro do limite permitido.'
			},
			{
				id: 'tempo50',
				titulo: 'Tempo de permanência abaixo de 50% do prazo',
				valor:
					o.semestresCursados !== null && o.prazoMaximoSemestres !== null
						? `${o.semestresCursados}/${o.prazoMaximoSemestres} semestres`
						: undefined,
				status: impeditivo(o.ultrapassou50PorcentoTempo),
				detalhe:
					o.ultrapassou50PorcentoTempo === null
						? 'Não foi possível obter os semestres cursados ou o prazo máximo da matriz de origem.'
						: o.ultrapassou50PorcentoTempo
							? 'Impeditivo: você atingiu 50% ou mais do prazo máximo.'
							: 'Dentro do limite permitido.'
			},
			{
				id: 'chDestino',
				titulo: `Mínimo de ${d.minimoHorasInstitucional} h no curso pretendido`,
				valor: `${d.horasObrigatoriasEOptativas.toLocaleString('pt-BR')} h`,
				status: d.atendeCargaDestino ? 'ok' : 'fail',
				detalhe: d.atendeCargaDestino
					? 'Carga horária mínima atingida (obrigatórias + optativas).'
					: `Faltam ${Math.max(0, d.minimoHorasInstitucional - d.horasObrigatoriasEOptativas).toLocaleString('pt-BR')} h.`
			},
			{
				id: 'vaga',
				titulo: 'Vaga remanescente no curso pretendido',
				status: 'manual',
				detalhe: 'Depende da oferta do edital vigente.'
			},
			{
				id: 'unica',
				titulo: 'Mudança de curso feita apenas uma vez',
				status: 'manual',
				detalhe:
					'Não consta no histórico carregado. Confirme que você ainda não usou essa autorização.'
			}
		];

		if (d.requerHabilidadeEspecifica) {
			lista.push({
				id: 'phe',
				titulo: 'Certificação na Prova de Habilidade Específica (PHE)',
				status: 'manual',
				detalhe: 'Exigida para Música (licenciatura e bacharelado), dentro do prazo de validade.'
			});
		}
		return lista;
	});

	/**
	 * Classificação e desempate da mudança de curso (Edital DEG/SAA 04/2026, itens 3.3 e
	 * 3.5; Resolução CEPE 0130/2026, art. 12, IV). São só informação: não entram no
	 * veredito nem na contagem de requisitos. A média ponderada (Resolução CEG 0001/2020)
	 * não é calculada aqui.
	 */
	const horas = (h: number) => `${(Math.round(h * 10) / 10).toLocaleString('pt-BR')} h`;
	let classificacao = $derived.by(() => {
		if (!avaliacao || !integralizacao?.realizado) return null;
		const ira = dadosFluxograma.ira;
		return {
			chObrigatoria: horas(integralizacao.realizado.chObrigatoria ?? 0),
			chTotal: horas(avaliacao.destino.horasObrigatoriasEOptativas),
			ira:
				typeof ira === 'number' && Number.isFinite(ira)
					? ira.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 4 })
					: null
		};
	});
</script>

{#snippet complemento()}
	{#if classificacao}
		<section
			aria-label="Classificação e desempate"
			class="border-border bg-muted/40 rounded-xl border p-4"
		>
			<h3 class="text-foreground text-sm font-semibold">Classificação e desempate</h3>
			<p class="text-muted-foreground mt-1 text-xs leading-relaxed">
				Só informação: não são requisitos e não mudam o resultado acima. Os valores são estimados a
				partir do seu histórico nesta simulação.
			</p>

			<h4 class="text-muted-foreground mt-3 text-xs font-semibold tracking-wide uppercase">
				Classificação
			</h4>
			<div class="flex items-start justify-between gap-3 py-2 text-sm">
				<p class="text-foreground">Carga horária em obrigatórias do curso pretendido</p>
				<p class="text-foreground shrink-0 font-semibold tabular-nums">
					{classificacao.chObrigatoria}
				</p>
			</div>
			<p class="text-muted-foreground text-xs leading-relaxed">
				Os candidatos são ordenados da maior para a menor.
			</p>

			<h4 class="text-muted-foreground mt-4 text-xs font-semibold tracking-wide uppercase">
				Desempate, nesta ordem
			</h4>
			<ol class="divide-border divide-y text-sm">
				<li class="flex items-start justify-between gap-3 py-2">
					<p class="text-foreground">
						1. Média ponderada das menções nas obrigatórias e optativas do curso pretendido cursadas
						na UnB
					</p>
					<p class="text-muted-foreground shrink-0">Não calculada aqui</p>
				</li>
				<li class="flex items-start justify-between gap-3 py-2">
					<p class="text-foreground">
						2. Carga horária total no curso pretendido (obrigatórias e optativas)
					</p>
					<p class="text-foreground shrink-0 font-semibold tabular-nums">
						{classificacao.chTotal}
					</p>
				</li>
				<li class="flex items-start justify-between gap-3 py-2">
					<p class="text-foreground">3. IRA</p>
					<p class="text-foreground shrink-0 font-semibold tabular-nums">
						{classificacao.ira ?? 'Não informado no histórico'}
					</p>
				</li>
			</ol>
			<p class="text-muted-foreground mt-2 text-xs leading-relaxed">
				Fonte: Edital DEG/SAA 04/2026, itens 3.3 e 3.5, e Resolução CEPE 0130/2026, art. 12. As
				regras mudam entre editais; confira o vigente na página da SAA.
			</p>
		</section>
	{/if}
{/snippet}

<RequisitosBanner
	tipo="mudanca"
	{requisitos}
	{erro}
	{complemento}
	avaliacaoPronta={!!avaliacao && !avaliacaoRodando}
	carregando={avaliacaoRodando || integralizacaoLoading}
	temIntegralizacao={!!integralizacao}
/>
