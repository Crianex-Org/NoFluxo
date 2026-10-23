/**
 * Carrega sob demanda o MathJax 3 que o site já serve para o leitor de estudos
 * (`static/studies/tex-svg-full.js`, fontes embutidas — nada de CDN).
 */
const MATHJAX_SRC = '/studies/tex-svg-full.js';

interface MathJaxGlobal {
	typesetPromise?: (els?: HTMLElement[]) => Promise<void>;
	typesetClear?: (els?: HTMLElement[]) => void;
	startup?: { promise?: Promise<void> };
}

let carregando: Promise<MathJaxGlobal> | null = null;

export function carregarMathJax(): Promise<MathJaxGlobal> {
	if (carregando) return carregando;
	carregando = new Promise<MathJaxGlobal>((resolve, reject) => {
		const w = window as unknown as { MathJax?: MathJaxGlobal | Record<string, unknown> };
		if (w.MathJax && typeof (w.MathJax as MathJaxGlobal).typesetPromise === 'function') {
			resolve(w.MathJax as MathJaxGlobal);
			return;
		}
		// Configuração precisa existir ANTES do script: só display \[...\], sem
		// varrer a página sozinho.
		w.MathJax = {
			tex: { inlineMath: [], displayMath: [['\\[', '\\]']] },
			svg: { fontCache: 'global' },
			startup: { typeset: false }
		};
		const script = document.createElement('script');
		script.src = MATHJAX_SRC;
		script.async = true;
		script.onload = async () => {
			const mj = w.MathJax as MathJaxGlobal;
			try {
				await mj.startup?.promise;
				resolve(mj);
			} catch (e) {
				// Sem isso a Promise ficava pendente e o cálculo preso em "Montando…".
				carregando = null;
				reject(e instanceof Error ? e : new Error('Falha ao iniciar o MathJax'));
			}
		};
		script.onerror = () => {
			carregando = null;
			reject(new Error('Não foi possível carregar o MathJax'));
		};
		document.head.appendChild(script);
	});
	return carregando;
}

let fila: Promise<unknown> = Promise.resolve();

/**
 * Renderiza os elementos em fila: o MathJax 3 não aceita typesets simultâneos,
 * e trocar uma menção com o passo a passo aberto dispara um novo a cada vez.
 */
export function renderizarEmFila(els: HTMLElement[]): Promise<void> {
	const run = fila.then(async () => {
		const mj = await carregarMathJax();
		mj.typesetClear?.(els);
		await mj.typesetPromise?.(els);
	});
	fila = run.catch(() => undefined);
	return run;
}
