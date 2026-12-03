/**
 * Monta, fora da tela, a cópia usada nas exportações com conexões (PNG do
 * fluxograma "Com todas as conexões" e PDF do plano de formatura): cards
 * reordenados, setas só entre semestres vizinhos e "também requer …" nos
 * cards cujo pré-requisito pula semestres. A tela do usuário não é tocada.
 *
 * Serve a qualquer origem com colunas `[data-semester]` cujo filho direto é uma
 * lista de cards `[data-subject-code]` (cópia do fluxograma ou quadro do plano).
 *
 * A cópia é feita antes da captura (e não no `onclone` do html2canvas) porque o
 * texto extra muda a altura: o tamanho da imagem precisa ser medido depois.
 */
import {
	atribuirCoresDeOrigem,
	caminhoComPontes,
	verticaisDasRotas,
	interseccoesDaRota,
	alturaMinimaDoCard,
	classesSemTruncamento,
	rodapesDosCards,
	textoDoItemRodape,
	type ItemRodape,
	classesSemDestaque,
	contarPortas,
	corCoRequisito,
	corRotuloRodape,
	LARGURA_CO,
	LARGURA_PRE,
	TRACEJADO_CO,
	tracoDaRota,
	corDaTrilha,
	corTextoDaTrilha,
	PASSO_PORTA,
	PASSO_PORTA_CHEGADA,
	FOLGA_PONTA,
	FUNDO_CLARO,
	FUNDO_ESCURO,
	PONTA_PX,
	TOCO_BASE_PX,
	TOCO_PX,
	pontaCheia,
	corNeutra,
	larguraDoVao,
	larguraDoVaoFinal,
	ordenarComBlocos,
	pontaAberta,
	rotearConexoes,
	separarArestas,
	separarCoRequisitos,
	type Aresta,
	type Caixa
} from './export-conexoes';

const SVG_NS = 'http://www.w3.org/2000/svg';
/** Vão entre colunas na imagem: espaço para as faixas das setas. */
const VAO_COLUNAS_PX = 96;
const norm = (c: string) => c.trim().toUpperCase();

/** Filho direto de `pai` que contém `el`. */
function filhoDireto(pai: Element, el: Element): Element | null {
	let atual: Element | null = el;
	while (atual && atual.parentElement !== pai) atual = atual.parentElement;
	return atual;
}

export function montarCopiaComConexoes(
	origem: HTMLElement,
	arestas: Aresta[],
	_nomes: Record<string, string> = {}
): { el: HTMLElement; remover: () => void } {
	const escuro = document.documentElement.classList.contains('dark');
	// mesmo valor concreto do fundo do canvas (screenshot.ts): sem var()/token que destoe
	const fundo = escuro ? FUNDO_ESCURO : FUNDO_CLARO;
	const copia = origem.cloneNode(true) as HTMLElement;
	copia.style.zoom = '1';
	copia.style.gap = `${VAO_COLUNAS_PX}px`;
	copia.style.transition = 'none';
	copia.style.background = fundo;
	// a origem pode estar fora da tela (quadro do plano): a cópia entra no fluxo da moldura
	copia.style.position = 'relative';
	copia.style.left = 'auto';
	copia.style.top = 'auto';
	// camada de setas da tela (hover/modo "todas") não entra na imagem
	for (const svg of copia.querySelectorAll(':scope > svg')) svg.remove();
	// estado de seleção/hover/cadeia da tela (anéis, bordas de destaque) não entra na imagem
	for (const card of copia.querySelectorAll<HTMLElement>('.subject-card')) {
		card.className = classesSemDestaque([...card.classList]).join(' ');
	}
	// nomes completos: sem line-clamp/truncate/overflow oculto na cópia (o card cresce)
	for (const el of copia.querySelectorAll<HTMLElement>('.subject-card *, [data-subject-code] *')) {
		if (el.className && typeof el.className === 'string') {
			const limpas = classesSemTruncamento([...el.classList]);
			if (limpas.length !== el.classList.length) {
				el.className = limpas.join(' ');
				el.style.overflow = 'visible';
				el.style.setProperty('-webkit-line-clamp', 'unset');
				el.style.display = el.style.display || 'block';
				el.style.maxHeight = 'none';
				el.style.textOverflow = 'clip';
			}
		}
	}
	for (const card of copia.querySelectorAll<HTMLElement>('.subject-card, [data-subject-code]')) {
		card.style.height = 'auto';
		card.style.maxHeight = 'none';
		card.style.overflow = 'visible';
	}
	// contêiner em coluna: fluxograma em cima, legenda embaixo
	const moldura = document.createElement('div');
	moldura.setAttribute('aria-hidden', 'true');
	moldura.style.cssText =
		`position:absolute;left:-100000px;top:0;display:inline-flex;flex-direction:column;background:${fundo};`;
	moldura.setAttribute('data-exportacao', '');
	// sem transições na cópia (a lista do fluxograma anima `gap`): senão a medição pega o
	// valor no meio da animação e as setas saem desalinhadas dos cards na imagem
	const semTransicao = document.createElement('style');
	semTransicao.textContent =
		'[data-exportacao], [data-exportacao] * { transition: none !important; animation: none !important; }';
	moldura.append(semTransicao, copia);
	document.body.appendChild(moldura);
	// nome/descrição com altura fixa na tela (ex.: h-[2.5rem]) cortava a 3ª linha: onde o
	// conteúdo passa da caixa, a altura vira automática e o card cresce
	for (const el of copia.querySelectorAll<HTMLElement>('.subject-card *, [data-subject-code] *')) {
		if (!el.classList.contains('sr-only') && el.scrollHeight > el.clientHeight + 1 && el.clientHeight > 0) {
			el.style.height = 'auto';
			el.style.maxHeight = 'none';
			el.style.overflow = 'visible';
		}
	}

	const colunas = [...copia.querySelectorAll<HTMLElement>('[data-semester]')].sort(
		(a, b) => Number(a.dataset.semester) - Number(b.dataset.semester)
	);
	const colunaDe = new Map<string, number>();
	const ordemAtual: string[][] = [];
	const listaDaColuna: (Element | null)[] = [];
	const itemDoCard = new Map<string, Element>();
	colunas.forEach((col, ci) => {
		const cards = [...col.querySelectorAll<HTMLElement>('[data-subject-code]')];
		const lista = cards[0] ? (filhoDireto(col, cards[0]) ?? null) : null;
		listaDaColuna.push(lista);
		const codigos: string[] = [];
		for (const card of cards) {
			const cod = norm(card.dataset.subjectCode ?? '');
			if (!cod || colunaDe.has(cod)) continue; // mesma matéria em 2 colunas: vale a primeira
			colunaDe.set(cod, ci);
			codigos.push(cod);
			const item = lista ? filhoDireto(lista, card) : null;
			if (item) itemDoCard.set(cod, item);
		}
		ordemAtual.push(codigos);
	});

	const { vizinhas, longas } = separarArestas(arestas, colunaDe);
	const { colchetes, vizinhasCo, textos: textosCo } = separarCoRequisitos(arestas, colunaDe);
	const comSeta = [...vizinhas, ...vizinhasCo];
	// Cor por ORIGEM direta (a exportação passou a colorir por origem, não por trilha,
	// por legibilidade: a cor da raiz da trilha enganava sobre quem exige quem). O índice de
	// cada origem só é conhecido depois de rotear; até lá os códigos das notas ficam sem cor.
	let indiceDeCor = new Map<string, number>();
	const corDe = (cod: string) => {
		const i = indiceDeCor.get(cod);
		return i === undefined ? corNeutra(escuro) : corDaTrilha(i, escuro); // concreta: sem `var()` no SVG
	};
	const corTexto = (cod: string) => {
		const i = indiceDeCor.get(cod);
		return i === undefined ? corNeutra(escuro) : corTextoDaTrilha(i, escuro);
	};
	/** Cor do co-requisito: fixa, a mesma para todos (fora da paleta das origens). */
	const corCo = () => corCoRequisito(escuro);
	/** Códigos de origem das notas "também requer": ganham a cor da origem depois do roteamento. */
	const codigosDeOrigem: { el: HTMLElement; cod: string }[] = [];
	// baricentro por BLOCOS (co-requisitos do mesmo semestre juntos) e transposição de blocos
	const novaOrdem = ordenarComBlocos(ordemAtual, vizinhas, colchetes, { cruzamentos: comSeta });

	// reordena os cards de cada coluna (o que não é card da ordem fica no fim, na ordem de antes)
	novaOrdem.forEach((codigos, ci) => {
		const lista = listaDaColuna[ci];
		if (!lista) return;
		const itens = codigos.map((c) => itemDoCard.get(c)).filter((x): x is Element => !!x);
		const resto = [...lista.children].filter((ch) => !itens.includes(ch));
		for (const it of [...itens, ...resto]) lista.appendChild(it);
	});

	// mais espaço vertical entre os cards (+16 px): espalha portas e ramos
	for (const lista of listaDaColuna) {
		if (!lista) continue;
		const gap = Number.parseFloat(getComputedStyle(lista).rowGap) || 0;
		(lista as HTMLElement).style.rowGap = `${gap + 16}px`;
	}

	// dependências sem seta (pulos de semestre) viram RODAPÉ DENTRO do card, com um "toco"
	// de chegada na borda esquerda; o card cresce e a medição vem depois
	const semestreDe = (cod: string, coluna?: number) => {
		const ci = coluna ?? colunaDe.get(cod) ?? 0;
		// número do cabeçalho: no PNG é o próprio data-semester; no PDF, o do rótulo do plano
		return Number(colunas[ci]?.dataset.semestreRotulo ?? colunas[ci]?.dataset.semester ?? ci + 1);
	};
	const rodapes = rodapesDosCards(longas, textosCo, semestreDe);
	const rodapeDoCard = new Map<string, HTMLElement>();
	const itensDeRodape: { el: HTMLElement; cod: string; item: ItemRodape; para: string }[] = [];
	for (const [para, linhas] of rodapes) {
		const card = copia.querySelector<HTMLElement>(`[data-subject-code="${CSS.escape(para)}"]`);
		if (!card) continue;
		const rodape = document.createElement('div');
		rodape.style.cssText =
			`margin-top:6px;padding-top:4px;border-top:1px solid hsl(var(--border));font-size:12px;line-height:15px;font-weight:600;color:${corRotuloRodape(escuro)};display:flex;flex-direction:column;gap:2px;`;
		for (const l of linhas) {
			const linha = document.createElement('div');
			linha.style.cssText = 'display:flex;gap:6px;align-items:flex-start;';
			const rotulo = document.createElement('span');
			rotulo.textContent = l.rotulo;
			rotulo.style.cssText = 'font-weight:800;flex:none;';
			const cods = document.createElement('div');
			cods.style.cssText = 'display:flex;flex-direction:column;';
			for (const item of l.itens) {
				const linhaItem = document.createElement('div');
				const cod = document.createElement('span');
				cod.textContent = item.codigo;
				cod.style.cssText = `font-weight:700;color:${item.tipo === 'co' ? corCoRequisito(escuro) : corNeutra(escuro)};`;
				linhaItem.append(cod, ` ${textoDoItemRodape(item)}`);
				cods.appendChild(linhaItem);
				itensDeRodape.push({ el: linhaItem, cod: item.codigo, item, para });
				if (item.tipo === 'pre') codigosDeOrigem.push({ el: cod, cod: item.codigo });
			}
			linha.append(rotulo, cods);
			rodape.appendChild(linha);
		}
		card.appendChild(rodape);
		rodapeDoCard.set(para, rodape);
	}

	// cada aresta tem porta própria: o card cresce (só na cópia) para caber as portas
	// na parte de cima (acima do rodapé)
	for (const [cod, n] of contarPortas(comSeta, colchetes, colunaDe)) {
		const card = copia.querySelector<HTMLElement>(`[data-subject-code="${CSS.escape(cod)}"]`);
		if (!card) continue;
		const rod = rodapeDoCard.get(cod);
		const cs = getComputedStyle(card);
		const resto = rod
			? rod.getBoundingClientRect().height + 6 + Number.parseFloat(cs.paddingBottom) + Number.parseFloat(cs.borderBottomWidth)
			: 0;
		card.style.minHeight = `${resto + Math.max(
			alturaMinimaDoCard(n.dir, PASSO_PORTA),
			alturaMinimaDoCard(n.esq, PASSO_PORTA_CHEGADA)
		)}px`;
	}

	// mede depois de reordenar/anotar
	const medir = () => {
		const base = copia.getBoundingClientRect();
		const caixas = new Map<string, Caixa>();
		for (const card of copia.querySelectorAll<HTMLElement>('[data-subject-code]')) {
			const cod = norm(card.dataset.subjectCode ?? '');
			if (caixas.has(cod)) continue;
			const r = card.getBoundingClientRect();
			// as portas ficam na parte de cima do card, acima do rodapé
			const rod = rodapeDoCard.get(cod);
			const baixo = rod ? rod.getBoundingClientRect().top - 6 : r.bottom;
			caixas.set(cod, {
				left: r.left - base.left,
				right: r.right - base.left,
				top: r.top - base.top,
				bottom: baixo - base.top
			});
		}
		return { base, caixas };
	};
	// passada 1: quantas faixas cada vão precisa; ajusta a largura dos vãos e mede de novo
	let { base, caixas } = medir();
	const entrada = { vizinhas: comSeta, colchetes };
	const primeira = rotearConexoes(caixas, entrada, colunaDe);
	colunas.forEach((col, ci) => {
		const f = primeira.faixas.get(ci);
		let extra = 0;
		if (f) {
			extra =
				ci === colunas.length - 1
					? larguraDoVaoFinal(f.colchete)
					: Math.max(0, larguraDoVao(f.pre, f.colchete) - VAO_COLUNAS_PX);
		}
		col.style.marginRight = extra ? `${extra}px` : '';
	});
	({ base, caixas } = medir());
	const { rotas, ramificacoes } = rotearConexoes(caixas, entrada, colunaDe);
	indiceDeCor = atribuirCoresDeOrigem(rotas, arestas, colunaDe, escuro);
	for (const { el, cod } of codigosDeOrigem) el.style.color = corTexto(cod);
	const verticais = verticaisDasRotas(rotas);

	// SVG pelo bounding box das rotas + margem (html2canvas-pro ignora overflow:visible)
	const maxX = Math.max(0, ...rotas.flatMap((r) => r.pontos.map(([x]) => x)));
	const maxY = Math.max(0, ...rotas.flatMap((r) => r.pontos.map(([, y]) => y)));
	const svg = document.createElementNS(SVG_NS, 'svg');
	svg.setAttribute('width', String(Math.ceil(Math.max(base.width, maxX + 8))));
	svg.setAttribute('height', String(Math.ceil(Math.max(base.height, maxY + 8))));
	svg.style.cssText = 'position:absolute;left:0;top:0;pointer-events:none;overflow:visible;';
	const attrs = (el: Element, a: Record<string, string | number>) => {
		for (const [k, v] of Object.entries(a)) el.setAttribute(k, String(v));
	};
	const pts = (p: [number, number][]) => p.map(([x, y]) => `${Math.round(x * 10) / 10},${Math.round(y * 10) / 10}`).join(' ');
	const cores = {
		origem: (cod: string) => (indiceDeCor.has(cod) ? corDe(cod) : undefined),
		co: corCoRequisito(escuro),
		neutra: corNeutra(escuro)
	};
	const chevron = (x: number, y: number, dx: number, dy: number, cor: string, largura: number, comprimento = PONTA_PX) => {
		const ponta = document.createElementNS(SVG_NS, 'polyline');
		attrs(ponta, {
			points: pts(pontaAberta(x, y, dx, dy, comprimento, 6)),
			fill: 'none',
			stroke: cor,
			'stroke-width': largura,
			'stroke-linecap': 'round',
			'stroke-linejoin': 'round'
		});
		svg.appendChild(ponta);
	};
	// cada aresta: traço de cor sólida + ponta. Sem halo: as linhas se cruzam contínuas
	for (const r of rotas) {
		const n = r.pontos.length;
		const [xs, ys] = r.pontos[0];
		const [xt, yt] = r.pontos[n - 1];
		const [px, py] = r.pontos[n - 2];
		const traco = tracoDaRota(r, cores);
		const co = r.tipo === 'co';
		// seta pré: o traço para na base da ponta cheia (senão o traço fura a ponta)
		const corpo = r.pontos.map((p) => [...p] as [number, number]);
		if (!co) {
			const dx = Math.sign(xt - px) || 0;
			const dy = Math.sign(yt - py) || 0;
			corpo[n - 1] = [xt - dx * (PONTA_PX - 2), yt - dy * (PONTA_PX - 2)];
		}
		const path = document.createElementNS(SVG_NS, 'path');
		attrs(path, {
			d: caminhoComPontes(corpo, r.aresta.de, verticais),
			fill: 'none',
			stroke: traco.cor,
			'stroke-width': traco.largura,
			'stroke-linejoin': 'round'
		});
		if (traco.tracejado) path.setAttribute('stroke-dasharray', traco.tracejado);
		svg.appendChild(path);
		if (co) {
			// ponta aberta (polyline própria, sem marker); par mútuo: nas duas extremidades
			chevron(xt, yt, xt - px, yt - py, traco.cor, traco.largura);
			if (r.mutuo) {
				const [qx, qy] = r.pontos[1];
				chevron(xs, ys, xs - qx, ys - qy, traco.cor, traco.largura);
			}
		} else {
			const ponta = document.createElementNS(SVG_NS, 'polygon');
			attrs(ponta, { points: pts(pontaCheia(xt, yt, xt - px, yt - py)), fill: traco.cor });
			svg.appendChild(ponta);
		}
	}
	// ponto cheio onde uma seta se divide (mesma origem), na cor da origem
	for (const rm of ramificacoes) {
		const ponto = document.createElementNS(SVG_NS, 'circle');
		attrs(ponto, {
			cx: Math.round(rm.x * 10) / 10,
			cy: Math.round(rm.y * 10) / 10,
			r: 5,
			fill: rm.tipo === 'co' ? cores.co : (cores.origem(rm.de) ?? cores.neutra)
		});
		svg.appendChild(ponto);
	}
	// "toco" de chegada na borda esquerda, alinhado com cada item do rodapé: sem linha atrás,
	// aponta para dentro do card (pré = ponta cheia na cor da origem; co = ponta aberta)
	for (const it of itensDeRodape) {
		const cx = caixas.get(it.para);
		if (!cx) continue;
		const r = it.el.getBoundingClientRect();
		const y = r.top + r.height / 2 - base.top;
		const x = cx.left - FOLGA_PONTA;
		if (it.item.tipo === 'co') {
			chevron(x, y, 1, 0, cores.co, LARGURA_CO, TOCO_PX);
		} else {
			const toco = document.createElementNS(SVG_NS, 'polygon');
			attrs(toco, { points: pts(pontaCheia(x, y, 1, 0, TOCO_PX, TOCO_BASE_PX / 2)), fill: corDe(it.cod) });
			svg.appendChild(toco);
		}
	}
	copia.insertBefore(svg, copia.firstChild);

	// legenda (HTML, não <text> do SVG): amostras de traço, leitura dos textos e uma faixa por trilha
	const temCo = colchetes.length > 0 || vizinhasCo.length > 0 || textosCo.size > 0;
	if (vizinhas.length || longas.size || temCo) {
		const legenda = document.createElement('div');
		legenda.style.cssText =
			'display:flex;flex-direction:column;gap:8px;padding:4px 16px 20px;font-size:12px;font-weight:600;color:hsl(var(--foreground));';
		const neutra = corNeutra(escuro);
		const amostra = (tipo: 'pre' | 'co' | 'mutuo') => {
			const co = tipo !== 'pre';
			const cor = co ? corCoRequisito(escuro) : neutra;
			const larg = co ? LARGURA_CO : LARGURA_PRE;
			const el = document.createElementNS(SVG_NS, 'svg');
			if (tipo === 'mutuo') {
				// mesma forma do desenho: colchete em U pela direita de dois cards, com a ponta
				// aberta entrando em cada um (as bordas dos cards são os traços verticais à esquerda)
				attrs(el, { width: 44, height: 24, viewBox: '0 0 44 24' });
				el.style.cssText = 'flex:none;';
				for (const y of [4, 20]) {
					const borda = document.createElementNS(SVG_NS, 'line');
					attrs(borda, { x1: 4, y1: y - 4, x2: 4, y2: y + 4, stroke: neutra, 'stroke-width': 2, 'stroke-linecap': 'round' });
					el.appendChild(borda);
				}
				const u = document.createElementNS(SVG_NS, 'path');
				attrs(u, {
					d: 'M10,4 H34 Q40,4 40,10 V14 Q40,20 34,20 H10',
					fill: 'none',
					stroke: cor,
					'stroke-width': larg,
					'stroke-dasharray': TRACEJADO_CO,
					'stroke-linejoin': 'round'
				});
				el.appendChild(u);
				for (const y of [4, 20]) {
					const ponta = document.createElementNS(SVG_NS, 'polyline');
					attrs(ponta, {
						points: pts(pontaAberta(10, y, -1, 0, 8, 4)),
						fill: 'none',
						stroke: cor,
						'stroke-width': larg,
						'stroke-linecap': 'round',
						'stroke-linejoin': 'round'
					});
					el.appendChild(ponta);
				}
				return el;
			}
			attrs(el, { width: 44, height: 12, viewBox: '0 0 44 12' });
			el.style.cssText = 'flex:none;';
			const linha = document.createElementNS(SVG_NS, 'line');
			attrs(linha, {
				x1: 2,
				y1: 6,
				x2: co ? 38 : 32,
				y2: 6,
				stroke: cor,
				'stroke-width': larg
			});
			if (co) linha.setAttribute('stroke-dasharray', TRACEJADO_CO);
			el.appendChild(linha);
			if (co) {
				const ponta = document.createElementNS(SVG_NS, 'polyline');
				attrs(ponta, {
					points: pts(pontaAberta(42, 6, 1, 0)),
					fill: 'none',
					stroke: cor,
					'stroke-width': larg,
					'stroke-linecap': 'round',
					'stroke-linejoin': 'round'
				});
				el.appendChild(ponta);
			} else {
				const tri = document.createElementNS(SVG_NS, 'polygon');
				attrs(tri, { points: '32 2, 42 6, 32 10', fill: cor });
				el.appendChild(tri);
			}
			return el;
		};
		const itemLegenda = (tipo: 'pre' | 'co' | 'mutuo', texto: string) => {
			const item = document.createElement('span');
			item.style.cssText = 'display:inline-flex;align-items:center;gap:8px;';
			item.append(amostra(tipo), texto);
			return item;
		};
		const tracos = document.createElement('div');
		tracos.style.cssText = 'display:flex;flex-wrap:wrap;gap:6px 26px;align-items:center;';
		tracos.append(itemLegenda('pre', 'pré-requisito (A → B: B depende de A)'));
		if (temCo) tracos.append(itemLegenda('co', 'co-requisito (cursar junto, ou antes)'));
		if (colchetes.some((c) => c.mutuo)) {
			tracos.append(itemLegenda('mutuo', 'co-requisito mútuo (cada uma exige a outra)'));
		}
		legenda.appendChild(tracos);
		const leitura = document.createElement('div');
		leitura.style.cssText = 'display:flex;flex-wrap:wrap;gap:6px 22px;align-items:center;';
		const pulo = document.createElement('span');
		pulo.append('▸ toco de seta + “Também requer” no card = pré-requisito de semestre não vizinho');
		leitura.append(pulo);
		if (textosCo.size) {
			const junto = document.createElement('span');
			junto.append('toco aberto + “Cursar junto com” no card = co-requisito de outro semestre');
			leitura.append(junto);
		}
		if (ramificacoes.length) {
			const ponto = document.createElement('span');
			ponto.append('● ponto = a seta se divide (mesma origem)');
			leitura.append(ponto);
		}
		if (rotas.some((r) => interseccoesDaRota(r.pontos, r.aresta.de, verticais).length > 0)) {
			const ponte = document.createElement('span');
			ponte.append('⌒ ponte = as linhas se cruzam sem se ligar');
			leitura.append(ponte);
		}
		legenda.appendChild(leitura);
		if (vizinhas.length) {
			const cor = document.createElement('div');
			cor.style.cssText = 'color:hsl(var(--muted-foreground));font-weight:600;';
			cor.textContent =
				'A cor identifica a disciplina de origem da seta (cores só se repetem longe umas das outras).';
			legenda.appendChild(cor);
		}
		moldura.appendChild(legenda);
	}

	return { el: moldura, remover: () => moldura.remove() };
}
