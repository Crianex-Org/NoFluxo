/**
 * Screenshot utility — captura um elemento DOM como PNG e faz o download.
 * Usa html2canvas-pro (suporta oklab/oklch do Tailwind v4), com fallback nativo.
 */

import type { Aresta } from './export-conexoes';

const PADDING = 32;
const BORDER_RADIUS = 12;
/** Fundo histórico do PNG no tema escuro — mantido idêntico ao original. */
const BG_COLOR_DARK = '#0a0a0f';
/** Fundo do PNG no tema claro: hex de `--background` (255 71% 99%) do app.css. */
const BG_COLOR_LIGHT = '#fcfbfe';

/**
 * Fundo opaco do PNG segue o tema ativo (classe `.dark` no <html>), como
 * MontadorGradeView e PlanoFormaturaView: fundo preto sob texto escuro (light)
 * saía ilegível.
 */
function resolveBackgroundColor(): string {
	return document.documentElement.classList.contains('dark') ? BG_COLOR_DARK : BG_COLOR_LIGHT;
}

/**
 * Tamanho natural (sem o CSS `zoom` do pan/zoom do fluxograma) e o zoom vigente.
 * O html2canvas não entende `zoom`: capturar o elemento com zoom ≠ 1 saía com os
 * cards encolhidos, palavras sobrepostas e as conexões fora do lugar. A captura
 * usa o clone com `zoom: 1` e este tamanho — a tela do usuário não muda.
 */
export function naturalCaptureSize(element: HTMLElement): { width: number; height: number; zoom: number } {
	const zoom = Number.parseFloat(getComputedStyle(element).zoom) || 1;
	const rect = element.getBoundingClientRect();
	return {
		width: Math.ceil(rect.width / zoom),
		height: Math.ceil(rect.height / zoom),
		zoom
	};
}

/** Maior lado do canvas da captura (px). */
export const MAX_LADO_CANVAS = 12000;
/** Maior área do canvas da captura (px): limite de canvas do Safari/iOS. */
export const MAX_AREA_CANVAS = 16_000_000;

/**
 * Escala da captura para um conteúdo de `width × height` px CSS: até 3x (texto
 * nítido), limitada pelo maior lado (≤ 12000) e pela área (≤ 16 Mpx). Piso de
 * 0.1 só para a conta não degenerar em conteúdo absurdo.
 */
export function escalaDeCaptura(width: number, height: number): number {
	const w = Math.max(width, 1);
	const h = Math.max(height, 1);
	const porLado = MAX_LADO_CANVAS / Math.max(w, h);
	const porArea = Math.sqrt(MAX_AREA_CANVAS / (w * h));
	return Math.max(0.1, Math.min(3, porLado, porArea));
}

export interface CaptureOptions {
	/**
	 * Pré-requisitos (de → para). Quando presente, a imagem sai com o desenho
	 * de conexões da exportação (ver export-conexoes-dom.ts), não o da tela.
	 */
	conexoes?: Aresta[];
	/** Nome por código (legenda das trilhas). */
	nomes?: Record<string, string>;
}

export interface CapturaCanvas {
	canvas: HTMLCanvasElement;
	/** Pixels do canvas por px CSS (1 px CSS = `escala` px no canvas). */
	escala: number;
}

/**
 * Captura o elemento num canvas com padding e fundo opaco do tema. Quando
 * `options.conexoes` vem, monta antes a cópia com as conexões da exportação e
 * a remove ao terminar.
 */
export async function capturarCanvasComEscala(
	element: HTMLElement,
	options: CaptureOptions = {}
): Promise<CapturaCanvas> {
	let removerCopia: (() => void) | null = null;
	try {
		if (options.conexoes) {
			const { montarCopiaComConexoes } = await import('./export-conexoes-dom');
			const copia = montarCopiaComConexoes(element, options.conexoes, options.nomes);
			element = copia.el;
			removerCopia = copia.remover;
		}
		const bgColor = resolveBackgroundColor();
		let html2canvas: ((el: HTMLElement, opts: Record<string, unknown>) => Promise<HTMLCanvasElement>) | null = null;
		try {
			const mod = await import('html2canvas-pro');
			html2canvas = mod.default ?? mod;
		} catch {
			// html2canvas não instalado — usa fallback
		}

		if (!html2canvas) {
			return { canvas: await captureWithSvgFallback(element, bgColor), escala: 2 };
		}

		// Resolução: até 3x para texto nítido, limitada por lado e por área do canvas
		const { width, height } = naturalCaptureSize(element);
		const scale = escalaDeCaptura(width, height);

		const bruto = await html2canvas(element, {
			backgroundColor: bgColor,
			scale,
			width,
			height,
			useCORS: true,
			logging: false,
			allowTaint: false,
			onclone: (doc: Document, clonedEl: HTMLElement) => {
				clonedEl.style.zoom = '1';
				clonedEl.style.overflow = 'visible';
				clonedEl.style.background = bgColor;
				// html2canvas pinta box-shadow/backdrop-filter como manchas claras
				// ("escudo" em volta dos cards) — zera tudo no clone para a
				// captura sair limpa; só afeta a imagem, não a tela real.
				const style = doc.createElement('style');
				style.textContent = `
					*, *::before, *::after {
						box-shadow: none !important;
						text-shadow: none !important;
						filter: none !important;
						backdrop-filter: none !important;
						-webkit-backdrop-filter: none !important;
					}
				`;
				doc.head.appendChild(style);
			}
		});
		return { canvas: addPaddingAndRoundedCorners(bruto, bgColor), escala: scale };
	} finally {
		removerCopia?.();
	}
}

/** Captura o elemento num canvas (ver `capturarCanvasComEscala`). */
export async function capturarCanvas(
	element: HTMLElement,
	options: CaptureOptions = {}
): Promise<HTMLCanvasElement> {
	return (await capturarCanvasComEscala(element, options)).canvas;
}

export async function captureScreenshot(
	element: HTMLElement,
	filename = 'fluxograma.png',
	options: CaptureOptions = {}
): Promise<void> {
	try {
		const canvas = await capturarCanvas(element, options);
		downloadCanvas(canvas, filename);
	} catch (error) {
		console.error('Screenshot failed:', error);
		throw new Error('Não foi possível capturar a imagem do fluxograma.');
	}
}

async function captureWithSvgFallback(element: HTMLElement, bgColor: string): Promise<HTMLCanvasElement> {
	const { width, height } = naturalCaptureSize(element);

	const clone = element.cloneNode(true) as HTMLElement;
	const styles = getComputedStyle(element);
	clone.style.zoom = '1';
	clone.style.width = `${width}px`;
	clone.style.height = `${height}px`;
	clone.style.overflow = 'visible';
	clone.style.background = styles.background || bgColor;

	const svgData = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><foreignObject width="100%" height="100%"><div xmlns="http://www.w3.org/1999/xhtml">${clone.outerHTML}</div></foreignObject></svg>`;
	const svgBlob = new Blob([svgData], { type: 'image/svg+xml;charset=utf-8' });
	const url = URL.createObjectURL(svgBlob);

	return new Promise((resolve, reject) => {
		const img = new Image();
		img.onload = () => {
			const canvas = document.createElement('canvas');
			canvas.width = (width + PADDING * 2) * 2;
			canvas.height = (height + PADDING * 2) * 2;
			const ctx = canvas.getContext('2d')!;
			ctx.fillStyle = bgColor;
			ctx.fillRect(0, 0, canvas.width, canvas.height);
			ctx.scale(2, 2);
			ctx.drawImage(img, PADDING, PADDING);
			URL.revokeObjectURL(url);
			resolve(canvas);
		};
		img.onerror = () => {
			URL.revokeObjectURL(url);
			reject(new Error('Falha ao renderizar screenshot'));
		};
		img.src = url;
	});
}

function addPaddingAndRoundedCorners(source: HTMLCanvasElement, bgColor: string): HTMLCanvasElement {
	const pad = PADDING * 2;
	const w = source.width + pad;
	const h = source.height + pad;

	const canvas = document.createElement('canvas');
	canvas.width = w;
	canvas.height = h;
	const ctx = canvas.getContext('2d')!;

	ctx.fillStyle = bgColor;
	if (typeof ctx.roundRect === 'function') {
		ctx.beginPath();
		ctx.roundRect(0, 0, w, h, BORDER_RADIUS * 2);
		ctx.fill();
	} else {
		ctx.fillRect(0, 0, w, h);
	}
	ctx.drawImage(source, PADDING, PADDING);

	return canvas;
}

function downloadCanvas(canvas: HTMLCanvasElement, filename: string): void {
	const link = document.createElement('a');
	link.download = filename;
	link.href = canvas.toDataURL('image/png');
	document.body.appendChild(link);
	link.click();
	document.body.removeChild(link);
}
