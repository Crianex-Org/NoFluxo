<script lang="ts">
	import { fluxogramaStore } from '$lib/stores/fluxograma.store.svelte';
	import { browser } from '$app/environment';
	import {
		classifyChainPrereqStroke,
		getDirectDependentCodes,
		getSubjectChain
	} from '$lib/utils/curriculum-graph';
	import {
		buildArcPath,
		buildGaps,
		buildRoutedPath,
		findColumnIndex,
		resolveEdgeGeometry,
		type CardBox,
		type ColumnGap,
		type ColumnRect,
		type EdgeGeometry,
		type FarRouting,
		type Interval
	} from '$lib/utils/prerequisite-routing';
	import { onDestroy } from 'svelte';
	import { arestasDiretas } from '$lib/utils/export-arestas';
	import {
		atribuirCoresDeOrigem,
		caminhoComPontes,
		corCoRequisito,
		corDaTrilha,
		corNeutra,
		corRotuloRodape,
		corTextoDaTrilha,
		pontaAberta,
		pontaCheia,
		PONTA_PX,
		rotearConexoes,
		tracoDaRota,
		verticaisDasRotas,
		type Aresta,
		type Caixa
	} from '$lib/utils/export-conexoes';
	import {
		chaveDeMapa,
		margensDasColunas,
		planejarModoTodas,
		sequenciasDeContinuacao,
		type ColunaDaTela
	} from '$lib/utils/conexoes-modo-todas';
	import type { LayoutModoTodas } from '$lib/stores/fluxograma.store.svelte';

	const store = fluxogramaStore;

	function normSubjectCode(code: string): string {
		return (code || '').trim().toUpperCase();
	}

	interface ConnectionLine extends EdgeGeometry {
		type: 'prerequisite' | 'dependent' | 'corequisite';
		/** Modo diretas (1 nível) e modo cadeia (cadeia transitiva completa) no hover. */
		chainStroke?: 'pre' | 'desc' | 'core';
		isAllMode?: boolean;
		fromCode: string;
		toCode: string;
		/** Só em `forward-far` no modo “todas”: rota ortogonal pelos vãos entre colunas. */
		routing?: FarRouting;
		/** Só em `same-column`: afastamento do “U” para curvas irmãs não se sobreporem. */
		bulge?: number;
	}

	let lines = $state<ConnectionLine[]>([]);

	/** Modo "Todas": rotas já traçadas pelo roteador da exportação (export-conexoes). */
	interface RotaTodas {
		chave: string;
		de: string;
		para: string;
		d: string;
		cor: string;
		largura: number;
		tracejado?: string;
		/** Ponta cheia (pré) = polygon; aberta (co) = polyline. */
		pontas: { cheia: boolean; pontos: string }[];
	}
	interface PontoTodas {
		chave: string;
		de: string;
		x: number;
		y: number;
		cor: string;
	}
	let rotasTodas = $state<RotaTodas[]>([]);
	let pontosTodas = $state<PontoTodas[]>([]);
	/** Chave do último layout enviado ao store (evita re-render quando nada mudou). */
	let chaveLayoutTodas = '';
	/** Quantas vezes seguidas o layout mudou sem um cálculo "principal" (limita o laço de convergência). */
	let passosDeConvergencia = 0;
	let svgWidth = $state(0);
	let svgHeight = $state(0);

	interface Props {
		container?: HTMLElement | null;
	}

	let { container = null }: Props = $props();

	/** Invalida follow-ups agendados quando um novo cálculo “principal” roda (evita corridas). */
	let followUpGeneration = 0;
	let followUpRaf1 = 0;
	let followUpRaf2 = 0;
	let followUpTimeout: ReturnType<typeof setTimeout> | null = null;

	function cancelScheduledFollowUps() {
		if (followUpRaf1) cancelAnimationFrame(followUpRaf1);
		if (followUpRaf2) cancelAnimationFrame(followUpRaf2);
		if (followUpTimeout) clearTimeout(followUpTimeout);
		followUpRaf1 = 0;
		followUpRaf2 = 0;
		followUpTimeout = null;
	}

	/**
	 * No modo "todas", `computeAndSetDensity` e as transições de `gap` (flex entre colunas e entre
	 * cards) mudam o layout depois do primeiro paint. Um único rAF mede cedo demais; precisamos
	 * remediar após reflow e após ~300ms (fim da transição CSS).
	 */
	function scheduleFollowUpsAfterDensity() {
		cancelScheduledFollowUps();
		const gen = ++followUpGeneration;
		followUpRaf1 = requestAnimationFrame(() => {
			followUpRaf1 = 0;
			followUpRaf2 = requestAnimationFrame(() => {
				followUpRaf2 = 0;
				if (gen !== followUpGeneration) return;
				calculateConnections(false);
			});
		});
		followUpTimeout = setTimeout(() => {
			followUpTimeout = null;
			if (gen !== followUpGeneration) return;
			calculateConnections(false);
		}, 360);
	}

	// ─── Medição do layout ────────────────────────────────────────────

	interface DiagramLayout {
		columns: ColumnRect[];
		gaps: ColumnGap[];
		/** Código normalizado → card. Códigos repetidos ficam com a ocorrência mais à esquerda. */
		cards: Map<string, CardBox>;
		/** Índice da coluna → faixas verticais ocupadas pelos cards dela. */
		cardIntervalsByColumn: Map<number, Interval[]>;
		bounds: Interval;
	}

	function measureLayout(
		containerEl: HTMLElement,
		containerRect: DOMRect,
		zoom: number
	): DiagramLayout {
		const columns: ColumnRect[] = Array.from(containerEl.querySelectorAll('.semester-column'))
			.map((col) => {
				const r = col.getBoundingClientRect();
				return {
					index: 0,
					left: (r.left - containerRect.left) / zoom,
					right: (r.right - containerRect.left) / zoom,
					top: (r.top - containerRect.top) / zoom,
					bottom: (r.bottom - containerRect.top) / zoom
				};
			})
			.sort((a, b) => a.left - b.left)
			.map((col, i) => ({ ...col, index: i }));

		const cards = new Map<string, CardBox>();
		const cardIntervalsByColumn = new Map<number, Interval[]>();
		let minTop = Infinity;
		let maxBottom = -Infinity;

		for (const el of containerEl.querySelectorAll('[data-subject-code]')) {
			const code = normSubjectCode(el.getAttribute('data-subject-code') ?? '');
			if (!code) continue;
			const r = el.getBoundingClientRect();
			const left = (r.left - containerRect.left) / zoom;
			const right = (r.right - containerRect.left) / zoom;
			const top = (r.top - containerRect.top) / zoom;
			const bottom = (r.bottom - containerRect.top) / zoom;
			const column = columns.length ? findColumnIndex(columns, (left + right) / 2) : 0;

			const box: CardBox = { left, right, top, bottom, centerY: (top + bottom) / 2, column };
			// Mesma matéria em duas colunas (optativa planejada + cursada no histórico): a seta
			// liga a ocorrência mais à esquerda, mantendo a leitura da esquerda para a direita.
			const existing = cards.get(code);
			if (!existing || left < existing.left) cards.set(code, box);

			if (!cardIntervalsByColumn.has(column)) cardIntervalsByColumn.set(column, []);
			cardIntervalsByColumn.get(column)!.push([top, bottom]);
			if (top < minTop) minTop = top;
			if (bottom > maxBottom) maxBottom = bottom;
		}

		return {
			columns,
			gaps: buildGaps(columns),
			cards,
			cardIntervalsByColumn,
			bounds: Number.isFinite(minTop) ? [minTop, maxBottom] : [0, 0]
		};
	}

	// ─── Cálculo principal ────────────────────────────────────────────

	function calculateConnections(allowFollowUp = true) {
		if (!browser || !container) {
			lines = [];
			return;
		}

		const hoveredCode = store.state.hoverPreviewSubjectCode ?? store.state.hoveredSubjectCode;
		const connectionMode = store.state.connectionMode;
		const courseData = store.state.courseData;

		const clear = () => {
			lines = [];
			if (allowFollowUp) {
				followUpGeneration++;
				cancelScheduledFollowUps();
			}
		};

		if (connectionMode !== 'all') limparModoTodas();
		if (connectionMode === 'off' || !courseData) return clear();
		if ((connectionMode === 'direct' || connectionMode === 'chain') && !hoveredCode) return clear();

		const containerRect = container.getBoundingClientRect();
		svgWidth = container.scrollWidth;
		svgHeight = container.scrollHeight;

		const zoom = store.state.zoomLevel || 1;
		const isAllMode = connectionMode === 'all';
		const layout = measureLayout(container, containerRect, zoom);

		const newLines: ConnectionLine[] = [];

		if (hoveredCode && connectionMode === 'direct') {
			// Só as liberadas DIRETAS (1 nível): uma seta foco→dependente por matéria
			// que tem o foco como pré-requisito imediato (cadeia transitiva completa
			// fica no modo "Cadeia" ou no roadmap por clique-direito/long-press).
			for (const depCode of getDirectDependentCodes(courseData, hoveredCode)) {
				const line = makeLine(layout, hoveredCode, depCode, 'dependent', false);
				if (line) {
					line.chainStroke = 'desc';
					newLines.push(line);
				}
			}
		} else if (hoveredCode && connectionMode === 'chain') {
			// Cadeia topológica completa: pré-requisitos transitivos (pra trás, até chegar no
			// foco) + desbloqueios transitivos (pra frente) + co-requisitos ligados à cadeia.
			const chain = getSubjectChain(courseData, hoveredCode);
			if (chain) {
				const S = chain.chainNodeSet;
				const M = chain.focusCode;
				const P = chain.precursors;
				const D = chain.descendants;

				for (const materia of courseData.materias) {
					const v = normSubjectCode(materia.codigoMateria);
					if (!S.has(v)) continue;
					for (const prereq of materia.preRequisitos ?? []) {
						const u = normSubjectCode(prereq.codigoMateria);
						if (!S.has(u)) continue;
						const stroke = classifyChainPrereqStroke(u, v, M, P, D);
						const line = makeLine(
							layout,
							prereq.codigoMateria,
							materia.codigoMateria,
							stroke === 'desc' ? 'dependent' : 'prerequisite',
							false
						);
						if (line) {
							line.chainStroke = stroke;
							newLines.push(line);
						}
					}
				}

				if (courseData.coRequisitos?.length) {
					const materiaMap = new Map(courseData.materias.map((m) => [m.idMateria, m]));
					const drawnPairs = new Set<string>();
					for (const coReq of courseData.coRequisitos) {
						const fromMateria = materiaMap.get(coReq.idMateria);
						if (!fromMateria) continue;
						const a = normSubjectCode(fromMateria.codigoMateria);
						const b = coReq.codigoMateriaCoRequisito
							? normSubjectCode(coReq.codigoMateriaCoRequisito)
							: '';
						if (!b || !S.has(a) || !S.has(b)) continue;
						const pairKey = [a, b].sort().join('\0');
						if (drawnPairs.has(pairKey)) continue;
						drawnPairs.add(pairKey);
						const line = makeLine(
							layout,
							fromMateria.codigoMateria,
							coReq.codigoMateriaCoRequisito,
							'corequisite',
							false
						);
						if (line) {
							line.chainStroke = 'core';
							newLines.push(line);
						}
					}
				}
			}
		} else if (isAllMode) {
			// Mesmo desenho da exportação (portas, troncos, pontes, cor por origem, rodapé).
			const mudou = calcularModoTodas(container, containerRect, zoom, courseData);
			if (mudou && passosDeConvergencia < 6) {
				passosDeConvergencia++;
				scheduleFollowUpsAfterDensity();
			}
		}

		assignSameColumnBulges(newLines);
		lines = newLines;

		// Compute per-semester connection density and push to store
		if (isAllMode) {
			computeAndSetDensity(densidadeTodas);
			if (allowFollowUp) {
				passosDeConvergencia = 0;
				scheduleFollowUpsAfterDensity();
			}
		} else {
			store.setConnectionDensity(new Map());
			if (allowFollowUp) {
				followUpGeneration++;
				cancelScheduledFollowUps();
			}
		}
	}

	/** Arestas do último cálculo do modo "Todas", só para a densidade (espaço entre cards). */
	let densidadeTodas: { fromCode: string; toCode: string }[] = [];

	function limparModoTodas() {
		if (rotasTodas.length) rotasTodas = [];
		if (pontosTodas.length) pontosTodas = [];
		densidadeTodas = [];
		chaveLayoutTodas = '';
		if (store.layoutModoTodas) store.setLayoutModoTodas(null);
	}

	/** Posição natural de cada código na coluna do semestre (independe da reordenação do modo). */
	function ordemNaturalPorSemestre(): Map<number, Map<string, number>> {
		const out = new Map<number, Map<string, number>>();
		const add = (sem: number, codigo: string) => {
			if (!out.has(sem)) out.set(sem, new Map());
			const m = out.get(sem)!;
			const cod = normSubjectCode(codigo);
			if (!m.has(cod)) m.set(cod, m.size);
		};
		for (const [sem, lista] of store.subjectsBySemester) for (const m of lista) add(sem, m.codigoMateria);
		for (const [sem, lista] of store.optativasBySemester) for (const o of lista) add(sem, o.materia.codigoMateria);
		for (const [sem, lista] of store.extrasCursadasBySemester)
			for (const e of lista) add(sem, e.materia.codigoMateria);
		return out;
	}

	/**
	 * Modo "Todas": mede colunas/cards, planeja (ordem, rodapés, portas), roteia com o
	 * roteador da exportação e guarda as rotas para o SVG. Devolve true se o layout
	 * enviado ao store mudou (a tela vai se rearrumar e precisa de nova medição).
	 */
	function calcularModoTodas(
		containerEl: HTMLElement,
		containerRect: DOMRect,
		zoom: number,
		courseData: NonNullable<typeof store.state.courseData>
	): boolean {
		const colunasEl = [...containerEl.querySelectorAll<HTMLElement>('.semester-column')].sort(
			(a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left
		);
		const natural = ordemNaturalPorSemestre();
		const colunas: ColunaDaTela[] = colunasEl.map((el) => {
			const semestre = Number(el.dataset.semester);
			const nat = natural.get(semestre);
			const codigos = [...el.querySelectorAll<HTMLElement>('[data-subject-code]')]
				.map((c) => normSubjectCode(c.dataset.subjectCode ?? ''))
				.filter(Boolean)
				.map((c, i) => ({ c, i, n: nat?.get(c) ?? Infinity }))
				.sort((a, b) => a.n - b.n || a.i - b.i)
				.map((x) => x.c);
			return { semestre, codigos };
		});
		const presentes = colunas.flatMap((c) => c.codigos);
		const arestas = arestasDiretas(courseData, presentes) as Aresta[];
		densidadeTodas = arestas.map((a) => ({ fromCode: normSubjectCode(a.de), toCode: normSubjectCode(a.para) }));
		const plano = planejarModoTodas(colunas, arestas);
		const escuro = document.documentElement.classList.contains('dark');

		// caixas no espaço sem zoom; as portas ficam acima do rodapé "Também requer"
		const caixas = new Map<string, Caixa>();
		colunasEl.forEach((colEl, ci) => {
			for (const card of colEl.querySelectorAll<HTMLElement>('[data-subject-code]')) {
				const cod = normSubjectCode(card.dataset.subjectCode ?? '');
				if (plano.colunaDe.get(cod) !== ci || caixas.has(cod)) continue;
				const r = card.getBoundingClientRect();
				const rod = card.querySelector('[data-rodape-todas]');
				const baixo = rod ? rod.getBoundingClientRect().top - 6 : r.bottom;
				caixas.set(cod, {
					left: (r.left - containerRect.left) / zoom,
					right: (r.right - containerRect.left) / zoom,
					top: (r.top - containerRect.top) / zoom,
					bottom: (baixo - containerRect.top) / zoom
				});
			}
		});

		const { rotas, faixas, ramificacoes } = rotearConexoes(
			caixas,
			{ vizinhas: plano.comSeta, colchetes: plano.colchetes, longas: plano.longas },
			plano.colunaDe
		);
		const vaoBase = Number.parseFloat(getComputedStyle(containerEl).columnGap) || 0;
		const margens = margensDasColunas(faixas, colunasEl.length, vaoBase);
		// cor por sequência: a continuação herda a cor (Cálculo 1 → Cálculo 2 → …)
		const indice = atribuirCoresDeOrigem(
			rotas,
			arestas,
			plano.colunaDe,
			escuro,
			sequenciasDeContinuacao([...plano.comSeta, ...plano.longas], plano.colunaDe)
		);
		const corOrigem = (cod: string) => {
			const i = indice.get(cod);
			return i === undefined ? undefined : corDaTrilha(i, escuro);
		};
		const cores = { origem: corOrigem, co: corCoRequisito(escuro), neutra: corNeutra(escuro) };

		const verticais = verticaisDasRotas(rotas);
		const fmt = (p: [number, number][]) =>
			p.map(([x, y]) => `${Math.round(x * 10) / 10},${Math.round(y * 10) / 10}`).join(' ');
		const novas: RotaTodas[] = rotas.map((r, i) => {
			const n = r.pontos.length;
			const [xs, ys] = r.pontos[0];
			const [xt, yt] = r.pontos[n - 1];
			const [px, py] = r.pontos[n - 2];
			const traco = tracoDaRota(r, cores);
			const co = r.tipo === 'co';
			const corpo = r.pontos.map((p) => [...p] as [number, number]);
			if (!co) {
				// o traço para na base da ponta cheia (senão fura a ponta)
				const dx = Math.sign(xt - px) || 0;
				const dy = Math.sign(yt - py) || 0;
				corpo[n - 1] = [xt - dx * (PONTA_PX - 2), yt - dy * (PONTA_PX - 2)];
			}
			const pontas: RotaTodas['pontas'] = co
				? [{ cheia: false, pontos: fmt(pontaAberta(xt, yt, xt - px, yt - py, PONTA_PX, 6)) }]
				: [{ cheia: true, pontos: fmt(pontaCheia(xt, yt, xt - px, yt - py)) }];
			if (co && r.mutuo) {
				const [qx, qy] = r.pontos[1];
				pontas.push({ cheia: false, pontos: fmt(pontaAberta(xs, ys, xs - qx, ys - qy, PONTA_PX, 6)) });
			}
			return {
				chave: `${r.aresta.de}>${r.aresta.para}:${r.tipo}:${i}`,
				de: normSubjectCode(r.aresta.de),
				para: normSubjectCode(r.aresta.para),
				d: caminhoComPontes(corpo, r.aresta.de, verticais),
				cor: traco.cor,
				largura: traco.largura,
				tracejado: traco.tracejado,
				pontas
			};
		});
		rotasTodas = novas;
		pontosTodas = ramificacoes.map((rm, i) => ({
			chave: `${rm.de}:${i}`,
			de: normSubjectCode(rm.de),
			x: Math.round(rm.x * 10) / 10,
			y: Math.round(rm.y * 10) / 10,
			cor: rm.tipo === 'co' ? cores.co : (corOrigem(rm.de) ?? cores.neutra)
		}));

		const corTexto = new Map<string, string>();
		for (const [cod, i] of indice) corTexto.set(cod, corTextoDaTrilha(i, escuro));
		const margem = new Map<number, number>();
		colunas.forEach((c, ci) => {
			if (margens[ci]) margem.set(c.semestre, margens[ci]);
		});
		const layout: LayoutModoTodas = {
			posicao: plano.posicao,
			rodapes: plano.rodapes,
			alturaPortas: plano.alturaPortas,
			margem,
			cores: {
				origem: corTexto,
				neutra: corNeutra(escuro),
				co: corCoRequisito(escuro),
				rotulo: corRotuloRodape(escuro)
			}
		};
		const chave = [
			chaveDeMapa(layout.posicao),
			chaveDeMapa(layout.rodapes),
			chaveDeMapa(layout.alturaPortas),
			chaveDeMapa(layout.margem),
			chaveDeMapa(layout.cores.origem),
			escuro
		].join('|');
		if (chave === chaveLayoutTodas) return false;
		chaveLayoutTodas = chave;
		store.setLayoutModoTodas(layout);
		return true;
	}

	function makeLine(
		layout: DiagramLayout,
		fromCode: string,
		toCode: string,
		type: 'prerequisite' | 'dependent' | 'corequisite',
		isAllMode: boolean
	): ConnectionLine | null {
		const from = normSubjectCode(fromCode);
		const to = normSubjectCode(toCode);
		if (!from || !to || from === to) return null;

		const fromCard = layout.cards.get(from);
		const toCard = layout.cards.get(to);
		if (!fromCard || !toCard) return null;

		return {
			...resolveEdgeGeometry(fromCard, toCard),
			type,
			isAllMode,
			fromCode: from,
			toCode: to
		};
	}

	/** “U”s do mesmo semestre ganham raios diferentes para não virarem uma curva só. */
	function assignSameColumnBulges(allLines: ConnectionLine[]) {
		const perColumn = new Map<number, ConnectionLine[]>();
		for (const line of allLines) {
			if (line.shape !== 'same-column') continue;
			if (!perColumn.has(line.sourceCol)) perColumn.set(line.sourceCol, []);
			perColumn.get(line.sourceCol)!.push(line);
		}
		for (const group of perColumn.values()) {
			group.sort((a, b) => Math.min(a.y1, a.y2) - Math.min(b.y1, b.y2));
			group.forEach((line, i) => {
				line.bulge = 26 + Math.min(i, 4) * 13;
			});
		}
	}

	/**
	 * Count connections per semester and push to the store.
	 * For each line, increment count for both the source and target subject's semester.
	 */
	function computeAndSetDensity(allLines: { fromCode: string; toCode: string }[]) {
		// code → semestre exibido (optativa planejada sobrepõe nivel 0 da matriz no mapa)
		const codeToSemester = new Map<string, number>();
		const plannedSem = store.optativaPlanejadaSemestrePorCodigo;
		for (const [sem, subjects] of store.subjectsBySemester) {
			for (const s of subjects) {
				const u = s.codigoMateria.trim().toUpperCase();
				const displaySem = plannedSem.get(u) ?? sem;
				codeToSemester.set(u, displaySem);
			}
		}

		const density = new Map<number, number>();
		for (const line of allLines) {
			const fromSem = codeToSemester.get(line.fromCode);
			const toSem = codeToSemester.get(line.toCode);
			if (fromSem !== undefined) {
				density.set(fromSem, (density.get(fromSem) ?? 0) + 1);
			}
			if (toSem !== undefined) {
				density.set(toSem, (density.get(toSem) ?? 0) + 1);
			}
		}

		store.setConnectionDensity(density);
	}

	// ─── Traçado ──────────────────────────────────────────────────────

	function pathForLine(line: ConnectionLine): string {
		return line.routing ? buildRoutedPath(line, line.routing) : buildArcPath(line, line.bulge);
	}

	// ─── Helpers ──────────────────────────────────────────────────────

	function isLineRelatedToHovered(line: ConnectionLine, hoveredCode: string): boolean {
		const h = normSubjectCode(hoveredCode);
		return line.fromCode === h || line.toCode === h;
	}

	/**
	 * Cores das linhas por tema: os hex vivem em CSS custom properties
	 * (--edge-* / --chain-* em app.css; paleta do modo "todas" no bloco de estilo deste componente).
	 * Light usa tons 600 (≥ 3:1 sobre o fundo claro); .dark mantém os hex históricos.
	 */
	function getStrokeColor(type: 'prerequisite' | 'dependent' | 'corequisite'): string {
		switch (type) {
			case 'prerequisite': return 'var(--edge-prereq)';  // violeta
			case 'dependent': return 'var(--edge-dep)';        // teal
			case 'corequisite': return 'var(--edge-coreq)';    // verde
			default: return 'var(--edge-prereq)';
		}
	}

	function chainStrokeColor(st: 'pre' | 'desc' | 'core'): string {
		switch (st) {
			case 'pre':
				return 'var(--chain-pre)';
			case 'desc':
				return 'var(--chain-desc)';
			case 'core':
				return 'var(--chain-core)';
		}
	}

	/** Paleta harmônica (círculo cromático): 12 cores para pré-requisitos no modo "todas" (valores no bloco de estilo). */
	const PALETTE_PREREQ = Array.from({ length: 12 }, (_, j) => `var(--edge-p${j})`);

	// ─── Reactivity ──────────────────────────────────────────────────

	// Sem o diagrama montado, o layout do modo "Todas" não pode reordenar colunas de outra tela.
	onDestroy(() => {
		if (store.layoutModoTodas) store.setLayoutModoTodas(null);
	});

	$effect(() => {
		const _hovered = store.state.hoveredSubjectCode;
		void store.state.hoverPreviewSubjectCode;
		const _mode = store.state.connectionMode;
		const _data = store.state.courseData;
		const el = container;
		const _zoom = store.state.zoomLevel;
		void store.diagramLayoutRevision;

		if (!browser) return;

		let resizeDebounce: ReturnType<typeof setTimeout> | null = null;
		const ro =
			el &&
			new ResizeObserver(() => {
				if (resizeDebounce) clearTimeout(resizeDebounce);
				resizeDebounce = setTimeout(() => {
					resizeDebounce = null;
					calculateConnections(true);
				}, 50);
			});

		if (el && ro) ro.observe(el);

		// tema claro/escuro: as cores do modo "Todas" são concretas, recalcula na troca
		const temaObs = new MutationObserver(() => calculateConnections(true));
		temaObs.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });

		// Dois frames: aguarda commit de layout do Svelte e primeiras transições de gap/zoom.
		requestAnimationFrame(() => {
			requestAnimationFrame(() => {
				calculateConnections(true);
			});
		});

		return () => {
			temaObs.disconnect();
			ro?.disconnect();
			if (resizeDebounce) clearTimeout(resizeDebounce);
		};
	});
</script>

{#if rotasTodas.length > 0 || pontosTodas.length > 0}
	{@const focoTodas = normSubjectCode(
		store.state.hoverPreviewSubjectCode ?? store.state.hoveredSubjectCode ?? ''
	)}
	<svg
		class="pointer-events-none absolute left-0 top-0 overflow-visible"
		width={svgWidth}
		height={svgHeight}
		style="z-index: 5;"
		data-conexoes-todas
	>
		{#each rotasTodas as r (r.chave)}
			{@const relacionada = !focoTodas || r.de === focoTodas || r.para === focoTodas}
			<g
				data-de={r.de}
				data-para={r.para}
				style:opacity={relacionada ? 1 : 0.15}
				style="transition: opacity 0.2s ease;"
			>
				<path
					d={r.d}
					fill="none"
					stroke={r.cor}
					stroke-width={focoTodas && relacionada ? r.largura + 0.5 : r.largura}
					stroke-dasharray={r.tracejado}
					stroke-linejoin="round"
				/>
				{#each r.pontas as ponta, k (k)}
					{#if ponta.cheia}
						<polygon points={ponta.pontos} fill={r.cor} />
					{:else}
						<polyline
							points={ponta.pontos}
							fill="none"
							stroke={r.cor}
							stroke-width={r.largura}
							stroke-linecap="round"
							stroke-linejoin="round"
						/>
					{/if}
				{/each}
			</g>
		{/each}
		{#each pontosTodas as p (p.chave)}
			<circle
				cx={p.x}
				cy={p.y}
				r="5"
				fill={p.cor}
				style:opacity={!focoTodas || p.de === focoTodas ? 1 : 0.15}
			/>
		{/each}
	</svg>
{/if}

{#if lines.length > 0}
	<svg
		class="pointer-events-none absolute left-0 top-0"
		width={svgWidth}
		height={svgHeight}
		style="z-index: 5;"
	>
		<defs>
			<!-- Marcadores por tipo (modo diretas) -->
			<marker
				id="arrow-prereq"
				markerUnits="userSpaceOnUse"
				markerWidth="10"
				markerHeight="8"
				refX="9"
				refY="4"
				orient="auto"
			>
				<polygon points="0 0, 9 4, 0 8" style="fill: var(--edge-prereq);" />
			</marker>
			<marker
				id="arrow-dep"
				markerUnits="userSpaceOnUse"
				markerWidth="10"
				markerHeight="8"
				refX="9"
				refY="4"
				orient="auto"
			>
				<polygon points="0 0, 9 4, 0 8" style="fill: var(--edge-dep);" />
			</marker>
			<marker
				id="arrow-coreq"
				markerUnits="userSpaceOnUse"
				markerWidth="10"
				markerHeight="8"
				refX="9"
				refY="4"
				orient="auto"
			>
				<polygon points="0 0, 9 4, 0 8" style="fill: var(--edge-coreq);" />
			</marker>
			<!-- Modo diretas: liberadas diretas no hover (cores alinhadas ao painel de referência) -->
			<marker
				id="arrow-chain-pre"
				markerUnits="userSpaceOnUse"
				markerWidth="10"
				markerHeight="8"
				refX="9"
				refY="4"
				orient="auto"
			>
				<polygon points="0 0, 9 4, 0 8" style="fill: var(--chain-pre);" />
			</marker>
			<marker
				id="arrow-chain-desc"
				markerUnits="userSpaceOnUse"
				markerWidth="10"
				markerHeight="8"
				refX="9"
				refY="4"
				orient="auto"
			>
				<polygon points="0 0, 9 4, 0 8" style="fill: var(--chain-desc);" />
			</marker>
			<marker
				id="arrow-chain-core"
				markerUnits="userSpaceOnUse"
				markerWidth="10"
				markerHeight="8"
				refX="9"
				refY="4"
				orient="auto"
			>
				<polygon points="0 0, 9 4, 0 8" style="fill: var(--chain-core);" />
			</marker>
			<!-- Paleta para pré-requisitos (modo "todas") — uma cor por seta -->
			{#each PALETTE_PREREQ as paletteColor, j}
				<marker
					id="arrow-palette-{j}"
					markerUnits="userSpaceOnUse"
					markerWidth="10"
					markerHeight="8"
					refX="9"
					refY="4"
					orient="auto"
				>
					<polygon
						points="0 0, 9 4, 0 8"
						style:fill={paletteColor}
						style:fill-opacity="var(--edge-alpha-all)"
					/>
				</marker>
			{/each}
		</defs>

		{#each lines as line, i}
			{@const hoveredCode =
				store.state.hoverPreviewSubjectCode ?? store.state.hoveredSubjectCode}
			{@const isAllMode = store.state.connectionMode === 'all'}
			{@const isDirectChain = !isAllMode && line.chainStroke}
			{@const isAllWithHover = isAllMode && !!hoveredCode}
			{@const isRelated = isAllWithHover && isLineRelatedToHovered(line, hoveredCode)}
			{@const isDimmed = isAllWithHover && !isRelated}
			{@const strokeColor = isDirectChain && line.chainStroke
				? chainStrokeColor(line.chainStroke)
				: isAllMode && line.type === 'prerequisite'
					? PALETTE_PREREQ[i % PALETTE_PREREQ.length]
					: getStrokeColor(line.type)}
			{@const markerUrl = isDirectChain && line.chainStroke
				? line.chainStroke === 'pre'
					? 'url(#arrow-chain-pre)'
					: line.chainStroke === 'desc'
						? 'url(#arrow-chain-desc)'
						: 'url(#arrow-chain-core)'
				: isAllMode && line.type === 'prerequisite'
					? `url(#arrow-palette-${i % PALETTE_PREREQ.length})`
					: line.type === 'prerequisite'
						? 'url(#arrow-prereq)'
						: line.type === 'dependent'
							? 'url(#arrow-dep)'
							: 'url(#arrow-coreq)'}
			<path
				d={pathForLine(line)}
				fill="none"
				style:stroke={strokeColor}
				stroke-width={isRelated ? '3' : isAllMode ? '2.5' : '2'}
				style:stroke-opacity={isDimmed ? '0.2' : isAllMode ? 'var(--edge-alpha-all)' : '0.85'}
				stroke-dasharray={line.type === 'corequisite' ? '8,5' : 'none'}
				marker-end={markerUrl}
				style="transition: stroke-opacity 0.2s ease, stroke-width 0.2s ease;"
			/>
		{/each}
	</svg>
{/if}

<style>
	/*
	 * Paleta do modo "todas" (uma cor por seta). Light: tons 600/700 da mesma matiz,
	 * todos ≥ 3:1 sobre #faf9fe; opacidade um pouco maior porque o fundo é claro.
	 */
	svg {
		--edge-alpha-all: 0.62;
		--edge-p0: #7c3aed; /* violeta */
		--edge-p1: #0284c7; /* azul */
		--edge-p2: #0d9488; /* teal */
		--edge-p3: #059669; /* esmeralda */
		--edge-p4: #4d7c0f; /* lima */
		--edge-p5: #a16207; /* amarelo */
		--edge-p6: #ea580c; /* laranja */
		--edge-p7: #dc2626; /* vermelho */
		--edge-p8: #db2777; /* rosa */
		--edge-p9: #9333ea; /* violeta claro */
		--edge-p10: #4f46e5; /* índigo */
		--edge-p11: #0e7490; /* ciano */
	}

	/* Dark: paleta e opacidade históricas, verbatim */
	:global(.dark) svg {
		--edge-alpha-all: 0.5;
		--edge-p0: #a78bfa;
		--edge-p1: #38bdf8;
		--edge-p2: #2dd4bf;
		--edge-p3: #34d399;
		--edge-p4: #a3e635;
		--edge-p5: #facc15;
		--edge-p6: #fb923c;
		--edge-p7: #f87171;
		--edge-p8: #f472b6;
		--edge-p9: #c084fc;
		--edge-p10: #818cf8;
		--edge-p11: #22d3ee;
	}
</style>
