/**
 * PDF do cálculo do IRA (Resolução CEG 0001/2020) — desenhado a partir dos DADOS
 * do resultado, não de um print da tela: texto nítido e selecionável, sempre em tema
 * claro, e a tabela quebra bem entre páginas quando o histórico é longo.
 *
 * As fontes padrão do PDF só cobrem Latin-1, então a fórmula é escrita em texto
 * ("soma de ...") com a fração desenhada à mão, em vez do TeX da tela.
 *
 * `montarModeloIraPdf` é puro (testável); `gerarIraPdf` só desenha; a entrega
 * reaproveita `baixarArquivo` do PDF da grade.
 */
import { formatarNumeroIra, SE_MAXIMO, type ResultadoIra } from '$lib/utils/ira-simulador';
import { formatarIra } from '$lib/utils/ira';
import { nomeLegivel, textoPdf } from '$lib/utils/grade-pdf';

export interface LinhaIraPdf {
	i: string;
	disciplina: string;
	periodo: string;
	mencao: string;
	peso: string;
	creditos: string;
	se: string;
	numerador: string;
	denominador: string;
}

export interface ModeloIraPdf {
	linhas: LinhaIraPdf[];
	somaNumerador: string;
	somaDenominador: string;
	ira: string;
	/** Aviso de que o resultado é uma simulação, quando o chamador informa. */
	simulado: boolean;
}

export function montarModeloIraPdf(
	resultado: ResultadoIra,
	opcoes: { simulado?: boolean } = {}
): ModeloIraPdf {
	const n = (v: number) => formatarNumeroIra(v, 4);
	return {
		linhas: resultado.termos.map((t, i) => ({
			i: String(i + 1),
			disciplina: t.registro.nome
				? `${t.registro.codigo} - ${nomeLegivel(t.registro.nome)}`
				: t.registro.codigo,
			periodo: t.registro.anoPeriodo ?? '',
			mencao: String(t.registro.mencao).trim().toUpperCase(),
			peso: n(t.peso),
			creditos: n(t.creditos),
			se: n(t.se),
			numerador: n(t.numerador),
			denominador: n(t.denominador)
		})),
		somaNumerador: n(resultado.somaNumerador),
		somaDenominador: n(resultado.somaDenominador),
		ira: formatarIra(resultado.ira),
		simulado: opcoes.simulado ?? false
	};
}

export function nomeArquivoIraPdf(data = new Date()): string {
	return `calculo-ira-${data.toISOString().slice(0, 10)}.pdf`;
}

const MARGEM = 14;
const COR_TEXTO = '#18181b';
const COR_SUAVE = '#71717a';
const COR_LINHA = '#e4e4e7';
const COR_FUNDO_CAB = '#f4f4f5';

export async function gerarIraPdf(
	modelo: ModeloIraPdf,
	opcoes: { geradoEm?: Date } = {}
): Promise<File> {
	const [{ jsPDF }, { autoTable }] = await Promise.all([
		import('jspdf'),
		import('jspdf-autotable')
	]);
	const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
	const largura = doc.internal.pageSize.getWidth();
	const t = textoPdf;
	const geradoEm = opcoes.geradoEm ?? new Date();

	// ── Título ────────────────────────────────────────────────────────────────
	doc.setFont('helvetica', 'bold');
	doc.setFontSize(16);
	doc.setTextColor(COR_TEXTO);
	doc.text('Cálculo do IRA', MARGEM, MARGEM + 5);
	doc.setFont('helvetica', 'normal');
	doc.setFontSize(9);
	doc.setTextColor(COR_SUAVE);
	doc.text(
		t(
			`Resolução CEG 0001/2020  ·  ${modelo.simulado ? 'simulação  ·  ' : ''}gerado em ${geradoEm.toLocaleDateString('pt-BR')} pelo NoFluxo`
		),
		MARGEM,
		MARGEM + 11
	);

	// ── Fórmula (fração desenhada à mão) ──────────────────────────────────────
	let y = MARGEM + 24;
	doc.setFontSize(11);
	doc.setTextColor(COR_TEXTO);
	doc.setFont('helvetica', 'bold');
	doc.text('IRA  =', MARGEM, y);
	const xFracao = MARGEM + 16;
	const numeradorTxt = 'soma de (E · Cr · Se)';
	const denominadorTxt = 'soma de (Cr · Se)';
	doc.setFont('helvetica', 'normal');
	const larguraFracao = Math.max(doc.getTextWidth(t(numeradorTxt)), doc.getTextWidth(t(denominadorTxt))) + 4;
	doc.text(t(numeradorTxt), xFracao + larguraFracao / 2, y - 1.5, { align: 'center' });
	doc.setDrawColor(COR_TEXTO);
	doc.setLineWidth(0.3);
	doc.line(xFracao, y, xFracao + larguraFracao, y);
	doc.text(t(denominadorTxt), xFracao + larguraFracao / 2, y + 4.5, { align: 'center' });

	doc.setFontSize(8.5);
	doc.setTextColor(COR_SUAVE);
	y += 11;
	const legenda = [
		'E = peso da menção: SS = 5, MS = 4, MM = 3, MI = 2, II = 1, SR = 0.',
		'Cr = créditos da disciplina.',
		`Se = semestre da disciplina contado a partir do ingresso (máximo ${SE_MAXIMO}).`
	];
	for (const linha of legenda) {
		doc.text(t(linha), MARGEM, y);
		y += 4.5;
	}

	// ── Tabela termo a termo ──────────────────────────────────────────────────
	autoTable(doc, {
		startY: y + 2,
		margin: { left: MARGEM, right: MARGEM, bottom: 16 },
		theme: 'grid',
		head: [['#', 'Disciplina', 'Período', 'Menção', 'E', 'Cr', 'Se', 'E · Cr · Se', 'Cr · Se']],
		body: modelo.linhas.map((l) => [
			l.i,
			t(l.disciplina),
			l.periodo,
			l.mencao,
			l.peso,
			l.creditos,
			l.se,
			l.numerador,
			l.denominador
		]),
		foot: [['', 'Total', '', '', '', '', '', modelo.somaNumerador, modelo.somaDenominador]],
		showFoot: 'lastPage',
		styles: {
			font: 'helvetica',
			fontSize: 8,
			cellPadding: 1.6,
			textColor: COR_TEXTO,
			lineColor: COR_LINHA,
			lineWidth: 0.2,
			overflow: 'ellipsize'
		},
		headStyles: { fillColor: COR_FUNDO_CAB, textColor: COR_TEXTO, fontStyle: 'bold' },
		footStyles: { fillColor: COR_FUNDO_CAB, textColor: COR_TEXTO, fontStyle: 'bold' },
		columnStyles: {
			0: { halign: 'right', cellWidth: 8 },
			1: { cellWidth: 'auto' },
			2: { halign: 'center', cellWidth: 16 },
			3: { halign: 'center', cellWidth: 15 },
			4: { halign: 'center', cellWidth: 8 },
			5: { halign: 'center', cellWidth: 8 },
			6: { halign: 'center', cellWidth: 8 },
			7: { halign: 'right', cellWidth: 21 },
			8: { halign: 'right', cellWidth: 17 }
		}
	});

	// ── Resultado ─────────────────────────────────────────────────────────────
	// `lastAutoTable` é anexado ao doc pelo plugin; sem ele, cai na margem de baixo.
	const fimTabela = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY;
	const alturaPagina = doc.internal.pageSize.getHeight();
	let yRes = (fimTabela ?? MARGEM) + 10;
	if (yRes > alturaPagina - 24) {
		doc.addPage();
		yRes = MARGEM + 6;
	}
	doc.setFont('helvetica', 'bold');
	doc.setFontSize(12);
	doc.setTextColor(COR_TEXTO);
	doc.text(
		t(`IRA = ${modelo.somaNumerador} / ${modelo.somaDenominador} = ${modelo.ira}`),
		MARGEM,
		yRes
	);

	// ── Rodapé com numeração de páginas ───────────────────────────────────────
	const paginas = doc.getNumberOfPages();
	doc.setFont('helvetica', 'normal');
	doc.setFontSize(8);
	doc.setTextColor(COR_SUAVE);
	for (let p = 1; p <= paginas; p++) {
		doc.setPage(p);
		doc.text(`${p} / ${paginas}`, largura - MARGEM, alturaPagina - 8, { align: 'right' });
	}

	const blob = doc.output('blob');
	return new File([blob], nomeArquivoIraPdf(geradoEm), { type: 'application/pdf' });
}
