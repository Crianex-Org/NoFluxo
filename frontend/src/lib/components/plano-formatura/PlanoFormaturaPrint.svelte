<script lang="ts">
	import type { PlanoFormatura } from '$lib/types/plano-formatura';
	import {
		formatarCarga,
		montarSemestresImpressao,
		type IntegralizacaoImpressao,
		type MateriaEmCurso
	} from './plano-impressao';

	/**
	 * Versão impressa do Plano de Formatura (Exportar PDF = window.print()).
	 *
	 * Fica oculta na tela e é a única coisa visível na impressão: lista o plano
	 * inteiro por semestre, em A4, sempre com fundo claro — independente do tema,
	 * do zoom/pan do canvas ou do tamanho da janela. Cores fixas de propósito:
	 * os tokens do design system mudam com `.dark`, e o papel não.
	 */
	interface Props {
		plano: PlanoFormatura;
		materiasMATR: MateriaEmCurso[];
		semestreAtual: number;
		nomeCurso?: string;
		formaturaEstimada?: string | null;
		semestresRestantes?: number | null;
		totalCriticas: number;
		displayUnit: 'creditos' | 'horas';
		/** Integralização por coluna, a mesma do cabeçalho do canvas. */
		integralizacao?: IntegralizacaoImpressao | null;
	}

	let {
		plano,
		materiasMATR,
		semestreAtual,
		nomeCurso,
		formaturaEstimada,
		semestresRestantes,
		totalCriticas,
		displayUnit,
		integralizacao
	}: Props = $props();

	const semestres = $derived(
		montarSemestresImpressao(plano, materiasMATR, semestreAtual, integralizacao)
	);
	const geradoEm = new Date().toLocaleDateString('pt-BR');

	/** Move o nó para o <body>: a impressão esconde todos os outros filhos do body. */
	function paraBody(node: HTMLElement) {
		document.body.appendChild(node);
		return { destroy: () => node.remove() };
	}
</script>

<div class="plano-print" use:paraBody>
	<header class="cabecalho">
		<div>
			<h1>Plano de Formatura</h1>
			{#if nomeCurso}<p class="curso">{nomeCurso}</p>{/if}
		</div>
		<p class="marca">NoFluxo · gerado em {geradoEm}</p>
	</header>

	<dl class="resumo">
		<div><dt>Formatura prevista</dt><dd>{formaturaEstimada ?? '—'}</dd></div>
		<div><dt>Semestres restantes</dt><dd>{semestresRestantes ?? '—'}</dd></div>
		<div><dt>Matérias críticas</dt><dd>{totalCriticas}</dd></div>
	</dl>

	{#each semestres as semestre, i (i)}
		<section class="semestre">
			<h2>
				<span>{semestre.titulo}</span>
				<span class="total">
					{formatarCarga(semestre.horas, displayUnit)}{semestre.integralizado
						? ` · ${semestre.integralizado}`
						: ''}
				</span>
			</h2>
			<table>
				<thead>
					<tr><th class="codigo">Código</th><th>Disciplina</th><th class="carga">Carga</th></tr>
				</thead>
				<tbody>
					{#each semestre.linhas as linha, j (j)}
						<tr>
							<td class="codigo">{linha.codigo ?? '—'}</td>
							<td>
								{linha.nome}
								{#if linha.critica}<span class="tag critica">crítica</span>{/if}
								{#if linha.optativa}<span class="tag">optativa</span>{/if}
							</td>
							<td class="carga">{formatarCarga(linha.horas, displayUnit)}</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</section>
	{:else}
		<p>Nenhum semestre no plano — você pode estar prestes a se formar!</p>
	{/each}

	<p class="rodape">
		Plano estimado pelo NoFluxo a partir do seu histórico; confira ofertas e pré-requisitos na
		matrícula.
	</p>
</div>

<style>
	.plano-print {
		display: none;
	}

	@media print {
		@page {
			size: A4 portrait;
			margin: 14mm 12mm;
		}

		/*
		 * Só o plano vai para o papel; o resto do app (navbar, canvas, chat) some.
		 * O `:has` limita as regras globais à página com o plano montado: o CSS do
		 * componente continua carregado depois de navegar para outra rota da SPA.
		 */
		:global(body:has(> .plano-print) > :not(.plano-print)) {
			display: none !important;
		}

		/* O tema escuro põe color-scheme: dark no <html>, que pinta as margens da página. */
		:global(html:has(body > .plano-print)),
		:global(body:has(> .plano-print)) {
			color-scheme: light !important;
			background: #fff !important;
			height: auto !important;
			min-height: 0 !important;
			overflow: visible !important;
		}

		.plano-print {
			display: block;
			color-scheme: light;
			color: #111827;
			background: #fff;
			font-family: system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
			font-size: 10pt;
			line-height: 1.35;
			-webkit-print-color-adjust: exact;
			print-color-adjust: exact;
		}
	}

	.cabecalho {
		display: flex;
		justify-content: space-between;
		align-items: flex-end;
		gap: 12pt;
		border-bottom: 2px solid #1d4ed8;
		padding-bottom: 6pt;
		margin-bottom: 10pt;
	}

	/* Títulos têm cor explícita: o app.css os pinta com --foreground, claro no dark. */
	h1,
	h2 {
		color: #111827;
	}

	h1 {
		font-size: 18pt;
		font-weight: 700;
		margin: 0;
	}

	.curso {
		margin: 2pt 0 0;
		color: #374151;
	}

	.marca {
		margin: 0;
		font-size: 8.5pt;
		color: #6b7280;
		white-space: nowrap;
	}

	.resumo {
		display: grid;
		grid-template-columns: repeat(3, 1fr);
		gap: 8pt;
		margin: 0 0 12pt;
	}

	.resumo div {
		border: 1px solid #d1d5db;
		border-radius: 4pt;
		padding: 5pt 8pt;
	}

	.resumo dt {
		font-size: 7.5pt;
		text-transform: uppercase;
		letter-spacing: 0.04em;
		color: #6b7280;
	}

	.resumo dd {
		margin: 1pt 0 0;
		font-size: 13pt;
		font-weight: 700;
	}

	.semestre {
		break-inside: avoid;
		page-break-inside: avoid;
		margin-bottom: 10pt;
	}

	h2 {
		display: flex;
		justify-content: space-between;
		gap: 8pt;
		font-size: 11pt;
		font-weight: 700;
		margin: 0;
		padding: 4pt 6pt;
		background: #eff6ff;
		border: 1px solid #bfdbfe;
		border-bottom: none;
		border-radius: 4pt 4pt 0 0;
		break-after: avoid;
	}

	.total {
		font-weight: 500;
		color: #374151;
		white-space: nowrap;
	}

	table {
		width: 100%;
		border-collapse: collapse;
		table-layout: fixed;
	}

	th,
	td {
		border: 1px solid #d1d5db;
		padding: 3pt 6pt;
		text-align: left;
		vertical-align: top;
	}

	th {
		font-size: 8pt;
		font-weight: 600;
		color: #4b5563;
		background: #f9fafb;
	}

	tr {
		break-inside: avoid;
	}

	.codigo {
		width: 20%;
		font-family: ui-monospace, 'SF Mono', Menlo, monospace;
		font-size: 9pt;
	}

	.carga {
		width: 14%;
		text-align: right;
		white-space: nowrap;
	}

	.tag {
		display: inline-block;
		margin-left: 4pt;
		padding: 0 4pt;
		border: 1px solid #9ca3af;
		border-radius: 3pt;
		font-size: 7.5pt;
		color: #374151;
	}

	.tag.critica {
		border-color: #c2410c;
		color: #9a3412;
	}

	.rodape {
		margin-top: 12pt;
		font-size: 8pt;
		color: #6b7280;
	}
</style>
