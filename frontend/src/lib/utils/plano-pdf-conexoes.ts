/**
 * PDF do Plano de Formatura no formato "Quadro com conexões": o plano montado em
 * colunas por semestre (export-plano-quadro), com as setas de pré/co-requisito do
 * mesmo desenho do PNG do fluxograma (export-conexoes), numa página do tamanho do
 * conteúdo. É o complemento do PDF em lista (`plano-pdf.ts`): serve para ler a
 * ordem e o que trava o quê com zoom na tela, não para imprimir em A4.
 *
 * `paginaEmMm` e `nomeArquivoPlanoPdfConexoes` são puros (testáveis); o resto
 * precisa do DOM do navegador.
 */
import type { CursoModel } from '$lib/types/curso';
import type { PlanoFormatura } from '$lib/types/plano-formatura';
import type { UnidadeCarga } from './plano-pdf';
import { nomeArquivoPlanoPdf } from './plano-pdf';

/** 1 px CSS em mm (96 dpi): 14 px de texto = 10,5 pt a 100% no leitor de PDF. */
export const MM_POR_PX_CSS = 0.2646;
/** Acima disso o PNG é trocado por JPEG 0,92 para o arquivo não estourar. */
const LIMITE_PNG_BYTES = 15_000_000;

/** Tamanho da página (mm) para um canvas de `largura`×`altura` px a `escala` px por px CSS. */
export function paginaEmMm(
	largura: number,
	altura: number,
	escala: number
): { larguraMm: number; alturaMm: number; orientacao: 'landscape' | 'portrait' } {
	const larguraMm = (largura / escala) * MM_POR_PX_CSS;
	const alturaMm = (altura / escala) * MM_POR_PX_CSS;
	return { larguraMm, alturaMm, orientacao: larguraMm > alturaMm ? 'landscape' : 'portrait' };
}

export function nomeArquivoPlanoPdfConexoes(curso: string | null): string {
	return nomeArquivoPlanoPdf(curso).replace(/\.pdf$/, '-conexoes.pdf');
}

export interface EntradaPlanoPdfConexoes {
	plano: PlanoFormatura;
	materiasMATR: readonly unknown[];
	semestreAtual: number;
	unidade: UnidadeCarga;
	curso: CursoModel | null | undefined;
}

export async function gerarPlanoPdfConexoes(entrada: EntradaPlanoPdfConexoes): Promise<File> {
	const [{ montarQuadroDoPlano }, { arestasDiretas }, { montarCopiaComConexoes }, { capturarCanvasComEscala }] =
		await Promise.all([
			import('./export-plano-quadro'),
			import('./export-arestas'),
			import('./export-conexoes-dom'),
			import('./screenshot')
		]);

	let quadro: HTMLElement | null = null;
	let removerCopia: (() => void) | null = null;
	try {
		quadro = montarQuadroDoPlano({
			plano: entrada.plano,
			materiasMATR: entrada.materiasMATR,
			semestreAtual: entrada.semestreAtual,
			displayUnit: entrada.unidade
		});
		const codigos = [...quadro.querySelectorAll<HTMLElement>('[data-subject-code]')].map(
			(c) => c.dataset.subjectCode ?? ''
		);
		const curso = entrada.curso;
		const arestas = curso ? arestasDiretas(curso, codigos) : [];
		const nomes = Object.fromEntries(
			(curso?.materias ?? []).map((m) => [m.codigoMateria.trim().toUpperCase(), m.nomeMateria])
		);
		const copia = montarCopiaComConexoes(quadro, arestas, nomes);
		removerCopia = copia.remover;
		const { canvas, escala } = await capturarCanvasComEscala(copia.el);
		removerCopia();
		removerCopia = null;
		quadro.remove();
		quadro = null;

		let imgData = canvas.toDataURL('image/png');
		let formato: 'PNG' | 'JPEG' = 'PNG';
		if (imgData.length > LIMITE_PNG_BYTES) {
			imgData = canvas.toDataURL('image/jpeg', 0.92);
			formato = 'JPEG';
		}

		const { jsPDF } = await import('jspdf');
		const { larguraMm, alturaMm, orientacao } = paginaEmMm(canvas.width, canvas.height, escala);
		const pdf = new jsPDF({
			orientation: orientacao,
			unit: 'mm',
			format: [Math.min(larguraMm, alturaMm), Math.max(larguraMm, alturaMm)]
		});
		// 'FAST': sem compressão o jsPDF embute o PNG descomprimido (~65 MB por plano)
		pdf.addImage(imgData, formato, 0, 0, larguraMm, alturaMm, undefined, 'FAST');
		return new File([pdf.output('blob')], nomeArquivoPlanoPdfConexoes(curso?.nomeCurso ?? null), {
			type: 'application/pdf'
		});
	} finally {
		removerCopia?.();
		quadro?.remove();
	}
}
