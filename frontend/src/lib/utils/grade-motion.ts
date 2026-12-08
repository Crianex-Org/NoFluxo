/**
 * Movimentos dos blocos da grade (biblioteca `motion`). São só enfeite: com
 * "reduzir movimento" (sistema ou menu de acessibilidade) nada anima.
 */
import { animate } from 'motion';

export function semMovimento(): boolean {
	return (
		typeof window === 'undefined' ||
		document.documentElement.classList.contains('a11y-reduced-motion') ||
		window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true
	);
}

/**
 * Entrada em ordem aleatória: cada bloco novo salta com um atraso sorteado, o
 * mesmo efeito de `stagger(…, { from: 'random' })` sem precisar da lista toda.
 */
export function entrarSorteado(node: HTMLElement): void {
	if (semMovimento()) return;
	animate(
		node,
		{ opacity: [0, 1], scale: [0, 1] },
		{ type: 'spring', bounce: 0.4, delay: Math.random() * 0.45 }
	);
}

/** Cutucão com mola ao passar o mouse; quanto mais rápido o ponteiro, mais balança. */
export function balancar(node: HTMLElement): { destroy: () => void } {
	function onEnter(e: PointerEvent): void {
		if (e.pointerType !== 'mouse' || semMovimento()) return;
		const limitar = (v: number) => Math.max(-10, Math.min(10, v));
		const x = limitar(e.movementX);
		const y = limitar(e.movementY);
		const forca = Math.min(1, Math.hypot(x, y) / 10);
		animate(
			node,
			{ x: [x, 0], y: [y, 0], rotate: [x * 0.4, 0], scale: [1 + 0.03 + forca * 0.07, 1] },
			{ type: 'spring', stiffness: 400, damping: 10 }
		);
	}
	node.addEventListener('pointerenter', onEnter);
	return { destroy: () => node.removeEventListener('pointerenter', onEnter) };
}
