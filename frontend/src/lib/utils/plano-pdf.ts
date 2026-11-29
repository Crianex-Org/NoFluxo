/**
 * PDF do Plano de Formatura — mesmo esquema do PDF do Montador de Grade
 * (`grade-pdf.ts`): desenhado a partir dos DADOS do plano, não de um print do
 * canvas. Sai vetorial (texto nítido e selecionável), sempre em tema claro, igual
 * em qualquer tela, e com o plano inteiro — nada fica de fora por zoom ou pan.
 *
 * `montarModeloPlanoPdf` é puro (testável); `gerarPlanoPdf` só desenha; a entrega
 * reaproveita `compartilharArquivo` / `baixarArquivo` / `abrirArquivo` do grade-pdf.
 */
import type { PlanoFormatura } from '$lib/types/plano-formatura';
import {
	formatarCarga,
	montarSemestresImpressao,
	type MateriaEmCurso,
	type SemestreImpressao
} from '$lib/components/plano-formatura/plano-impressao';
import { nomeLegivel, textoPdf } from '$lib/utils/grade-pdf';

export type UnidadeCarga = 'creditos' | 'horas';

export interface ModeloPlanoPdf {
	titulo: string;
	curso: string | null;
	formaturaEstimada: string | null;
	semestresRestantes: number | null;
	totalCriticas: number;
	unidade: UnidadeCarga;
	semestres: SemestreImpressao[];
	/** Carga somada de todos os semestres listados (em horas). */
	horasTotais: number;
}

export function montarModeloPlanoPdf(entrada: {
	plano: PlanoFormatura;
	materiasMATR: MateriaEmCurso[];
	semestreAtual: number;
	nomeCurso?: string | null;
	formaturaEstimada?: string | null;
	semestresRestantes?: number | null;
	totalCriticas: number;
	unidade: UnidadeCarga;
}): ModeloPlanoPdf {
	const semestres = montarSemestresImpressao(
		entrada.plano,
		entrada.materiasMATR,
		entrada.semestreAtual
	);
	return {
		titulo: 'Plano de Formatura',
		curso: entrada.nomeCurso?.trim() || null,
		formaturaEstimada: entrada.formaturaEstimada ?? null,
		semestresRestantes: entrada.semestresRestantes ?? null,
		totalCriticas: entrada.totalCriticas,
		unidade: entrada.unidade,
		semestres,
		horasTotais: semestres.reduce((t, s) => t + s.horas, 0)
	};
}

export function nomeArquivoPlanoPdf(curso: string | null): string {
	const slug = (curso ?? '')
		.normalize('NFD')
		.replace(/[̀-ͯ]/g, '')
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-|-$/g, '');
	return `plano-formatura${slug ? `-${slug}` : ''}.pdf`;
}

/** Linha do resumo sob o título: "Curso · Formatura prevista 2028.2 · 5 semestres restantes · 3 críticas". */
export function resumoPlanoPdf(modelo: ModeloPlanoPdf): string {
	const r = modelo.semestresRestantes;
	const c = modelo.totalCriticas;
	return [
		modelo.curso ? nomeLegivel(modelo.curso) : null,
		modelo.formaturaEstimada ? `Formatura prevista ${modelo.formaturaEstimada}` : null,
		r != null ? `${r} ${r === 1 ? 'semestre restante' : 'semestres restantes'}` : null,
		`${c} ${c === 1 ? 'matéria crítica' : 'matérias críticas'}`
	]
		.filter(Boolean)
		.join('  ·  ');
}

// ---------------------------------------------------------------------------
// Desenho
// ---------------------------------------------------------------------------

const MARGEM = 12;
const COR_TEXTO = '#18181b';
const COR_SUAVE = '#71717a';
const COR_LINHA = '#e4e4e7';
const COR_FUNDO_CAB = '#f4f4f5';
/** Faixas de cor — mesmas famílias do canvas: crítica laranja, optativa azul-céu. */
const FAIXA_CRITICA = '#ea580c';
const FAIXA_OPTATIVA = '#0284c7';
const FAIXA_SEMESTRE = '#9333ea';

export async function gerarPlanoPdf(modelo: ModeloPlanoPdf): Promise<File> {
	const [{ jsPDF }, { autoTable }] = await Promise.all([
		import('jspdf'),
		import('jspdf-autotable')
	]);
	const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
	const largura = doc.internal.pageSize.getWidth();
	const altura = doc.internal.pageSize.getHeight();
	const t = textoPdf;
	const carga = (h: number) => formatarCarga(h, modelo.unidade);

	// ── Cabeçalho ──────────────────────────────────────────────────────────────
	doc.setFont('helvetica', 'bold');
	doc.setFontSize(16);
	doc.setTextColor(COR_TEXTO);
	doc.text(t(modelo.titulo), MARGEM, MARGEM + 5);

	const geradoEm = new Intl.DateTimeFormat('pt-BR', {
		dateStyle: 'short',
		timeStyle: 'short'
	}).format(new Date());
	doc.setFont('helvetica', 'bold');
	doc.setFontSize(10);
	doc.text('NoFluxo UnB', largura - MARGEM, MARGEM + 5, { align: 'right' });
	doc.setFont('helvetica', 'normal');
	doc.setFontSize(8);
	doc.setTextColor(COR_SUAVE);
	const marca = t(`no-fluxo.com  ·  gerado em ${geradoEm}`);
	doc.text(marca, largura - MARGEM, MARGEM + 11, { align: 'right' });
	const larguraMarca = doc.getTextWidth(marca);

	// O resumo pode ser longo (nome do curso): quebra antes de invadir a marca.
	doc.setFontSize(9.5);
	const resumo = doc.splitTextToSize(
		t(resumoPlanoPdf(modelo)),
		largura - 2 * MARGEM - larguraMarca - 6
	) as string[];
	doc.text(resumo, MARGEM, MARGEM + 11);

	let y = MARGEM + 11 + resumo.length * 4 + 3;

	// Legenda das faixas
	const legenda: Array<[string, string]> = [
		[FAIXA_CRITICA, 'crítica (trava outras matérias)'],
		[FAIXA_OPTATIVA, 'optativa']
	];
	doc.setFontSize(7.5);
	let lx = MARGEM;
	for (const [cor, rotulo] of legenda) {
		doc.setFillColor(cor);
		doc.rect(lx, y - 2.4, 1.6, 3, 'F');
		doc.text(t(rotulo), lx + 3, y);
		lx += 3 + doc.getTextWidth(t(rotulo)) + 6;
	}
	y += 4;

	// ── Semestres ──────────────────────────────────────────────────────────────
	if (modelo.semestres.length === 0) {
		doc.setFont('helvetica', 'normal');
		doc.setFontSize(10);
		doc.setTextColor(COR_TEXTO);
		doc.text(t('Nenhum semestre no plano — você pode estar prestes a se formar!'), MARGEM, y + 6);
	}

	for (const semestre of modelo.semestres) {
		const extra = [carga(semestre.horas), semestre.integralizado].filter(Boolean).join('  ·  ');
		autoTable(doc, {
			startY: y,
			// Semestre inteiro na mesma folha sempre que couber.
			pageBreak: 'avoid',
			rowPageBreak: 'avoid',
			showHead: 'everyPage',
			margin: { left: MARGEM, right: MARGEM, top: MARGEM, bottom: MARGEM + 4 },
			head: [
				[
					{
						content: '',
						styles: { fillColor: COR_FUNDO_CAB, cellPadding: 0 }
					},
					{
						content: t(semestre.titulo),
						colSpan: 2,
						styles: { fontSize: 9.5, fillColor: COR_FUNDO_CAB }
					},
					{
						content: t(extra),
						styles: {
							halign: 'right',
							fontStyle: 'normal',
							fontSize: 8,
							textColor: COR_SUAVE,
							fillColor: COR_FUNDO_CAB
						}
					}
				]
			],
			body: semestre.linhas.map((l) => [
				'',
				l.codigo ?? '-',
				t(
					(l.codigo ? nomeLegivel(l.nome) : l.nome) +
						(l.critica ? '  ·  crítica' : '') +
						(l.optativa && l.codigo ? '  ·  optativa' : '')
				),
				carga(l.horas)
			]),
			theme: 'plain',
			styles: {
				font: 'helvetica',
				fontSize: 8.5,
				textColor: COR_TEXTO,
				cellPadding: { top: 1.3, bottom: 1.3, left: 1.8, right: 1.8 },
				minCellHeight: 6,
				valign: 'middle'
			},
			headStyles: { fontStyle: 'bold' },
			columnStyles: {
				// Só a faixa de cor: sem padding, senão o texto vazio quebra linha e dobra a altura.
				0: { cellWidth: 3, cellPadding: 0 },
				1: { cellWidth: 24, font: 'courier', fontStyle: 'bold' },
				3: { cellWidth: 40, halign: 'right' }
			},
			bodyStyles: { lineColor: COR_LINHA, lineWidth: { bottom: 0.2 } },
			didDrawCell: (data) => {
				if (data.column.index !== 0) return;
				if (data.section === 'head') {
					doc.setFillColor(FAIXA_SEMESTRE);
					doc.rect(data.cell.x, data.cell.y, 1.2, data.cell.height, 'F');
					return;
				}
				const l = semestre.linhas[data.row.index];
				if (!l || (!l.critica && !l.optativa)) return;
				doc.setFillColor(l.critica ? FAIXA_CRITICA : FAIXA_OPTATIVA);
				doc.rect(data.cell.x + 0.6, data.cell.y + 1.2, 1.6, data.cell.height - 2.4, 'F');
			}
		});
		y =
			((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? y) + 5;
	}

	if (modelo.semestres.length > 0) {
		if (y + 6 > altura - MARGEM - 4) {
			doc.addPage();
			y = MARGEM + 4;
		}
		doc.setFont('helvetica', 'bold');
		doc.setFontSize(9);
		doc.setTextColor(COR_TEXTO);
		doc.text(t(`Total no plano: ${carga(modelo.horasTotais)}`), largura - MARGEM, y, {
			align: 'right'
		});
	}

	// ── Rodapé ─────────────────────────────────────────────────────────────────
	const paginas = doc.getNumberOfPages();
	for (let p = 1; p <= paginas; p++) {
		doc.setPage(p);
		doc.setFont('helvetica', 'normal');
		doc.setFontSize(7);
		doc.setTextColor(COR_SUAVE);
		doc.text(
			t(
				'Plano estimado pelo NoFluxo a partir do seu histórico: confira ofertas e pré-requisitos no SIGAA antes da matrícula.'
			),
			MARGEM,
			altura - MARGEM + 4
		);
		if (paginas > 1) {
			doc.text(`${p}/${paginas}`, largura - MARGEM, altura - MARGEM + 4, { align: 'right' });
		}
	}

	return new File([doc.output('blob')], nomeArquivoPlanoPdf(modelo.curso), {
		type: 'application/pdf'
	});
}
