/**
 * Quadro do plano de formatura para o PDF.
 *
 * O PDF deixou de rasterizar o canvas interativo (xyflow): o quadro é montado
 * fora da tela a partir dos dados do plano, com uma coluna por semestre
 * (`data-semester`) e cards de exportação (`data-subject-code`) — o mesmo
 * formato que `montarCopiaComConexoes` já entende no PNG do fluxograma.
 *
 * Parte pura (testada): `rotulosDoPlano` e `colunasDoQuadro`. O % integralizado
 * replica o do PlannerSvelteFlow.svelte; o número do semestre vem de
 * `numeroDoSemestre` (plano-impressao.ts), o mesmo da tela.
 */
import { numeroDoSemestre } from '$lib/components/plano-formatura/plano-impressao';
import { FUNDO_CLARO, FUNDO_ESCURO } from './export-conexoes';
import type {
	ItemSemestre,
	PlanoFormatura,
	SemestrePlano
} from '$lib/types/plano-formatura';

export type UnidadeCarga = 'creditos' | 'horas';

export interface RotuloColuna {
	rotulo: string;
	sublabel?: string;
	/** Número de semestre que o cabeçalho mostra (não a posição da coluna no quadro). */
	semestre: number;
}

export type ItemQuadro =
	| {
			tipo: 'materia';
			codigo: string;
			nome: string;
			creditos: number;
			critica: boolean;
			optativa: boolean;
	  }
	| {
			tipo: 'slot';
			slot: 'optativa' | 'complementar';
			descricao: string;
			/** Carga horária em horas. */
			ch: number;
	  };

export interface ColunaQuadro extends RotuloColuna {
	/** 1..N, vira o `data-semester`. */
	numero: number;
	/** Semestre pai recomendado (estilo do card). */
	recomendado: boolean;
	itens: ItemQuadro[];
}

const norm = (c: string) => c.trim().toUpperCase();

/** Horas de um semestre do plano (mesma conta do PlannerSvelteFlow). */
function horasDoSemestre(s: SemestrePlano): number {
	return (
		s._horasInternas ??
		s.materias.reduce(
			(acc, m) => acc + ('codigo' in m ? (m.creditos ?? 4) * 15 : m.ch),
			0
		)
	);
}

/**
 * Rótulo e % integralizado de cada coluna, na ordem: "Em curso" (quando há MATR)
 * e depois um por semestre do plano.
 */
export function rotulosDoPlano(
	plano: PlanoFormatura,
	materiasMATR: readonly unknown[],
	semestreAtual: number
): RotuloColuna[] {
	const temMATR = materiasMATR.length > 0;
	const integ = 'integralizacao' in plano ? plano.integralizacao : undefined;
	const pct = (horas: number): string | undefined =>
		integ && integ.horasExigidasTotal > 0
			? `~${Math.min(100, Math.round((horas / integ.horasExigidasTotal) * 100))}% integralizado`
			: undefined;

	let horasAcumuladas = integ?.horasIntegralizadas ?? 0;
	const saida: RotuloColuna[] = [];
	if (temMATR) {
		horasAcumuladas += integ?.horasEmCurso ?? 0;
		saida.push({
			rotulo: `Semestre ${semestreAtual} (Em Curso)`,
			sublabel: pct(horasAcumuladas),
			semestre: semestreAtual
		});
	}
	plano.plano.forEach((semestre, index) => {
		const numero = numeroDoSemestre(semestre, index, semestreAtual, temMATR);
		// "Semestre atual" só quando a coluna é o próprio semestre do histórico.
		const tipo =
			!temMATR && numero === semestreAtual
				? 'Semestre atual'
				: semestre.tipo === 'recomendado'
					? 'Recomendado'
					: 'Estimado';
		const periodo = semestre.semestre ? ` (${semestre.semestre})` : '';
		horasAcumuladas += horasDoSemestre(semestre);
		saida.push({
			rotulo: semestre.tipo === 'verao' ? `Verão${periodo}` : `Semestre ${numero}${periodo} — ${tipo}`,
			sublabel: pct(horasAcumuladas),
			semestre: numero
		});
	});
	return saida;
}

interface ItemBruto {
	codigo?: string;
	nome?: string;
	creditos?: number;
	critica?: boolean;
	optativa?: boolean;
	tipo?: string;
	ch?: number;
	descricao?: string;
}

/**
 * Colunas do quadro: "Em curso" (MATR) + semestres do plano. Código repetido:
 * vale a primeira ocorrência (MATR antes do plano). Slots de
 * optativa/complementar viram itens sem código.
 */
export function colunasDoQuadro(
	plano: PlanoFormatura,
	materiasMATR: readonly unknown[],
	semestreAtual: number
): ColunaQuadro[] {
	const rotulos = rotulosDoPlano(plano, materiasMATR, semestreAtual);
	const vistos = new Set<string>();
	const converter = (itens: readonly unknown[]): ItemQuadro[] => {
		const saida: ItemQuadro[] = [];
		for (const bruto of itens as ItemBruto[]) {
			if (bruto && typeof bruto.codigo === 'string') {
				const cod = norm(bruto.codigo);
				if (!cod || vistos.has(cod)) continue;
				vistos.add(cod);
				saida.push({
					tipo: 'materia',
					codigo: bruto.codigo,
					nome: bruto.nome || bruto.codigo,
					creditos: bruto.creditos ?? 4,
					critica: !!bruto.critica,
					optativa: !!bruto.optativa
				});
			} else if (bruto && (bruto.tipo === 'optativa_slot' || bruto.tipo === 'complementar_slot')) {
				saida.push({
					tipo: 'slot',
					slot: bruto.tipo === 'optativa_slot' ? 'optativa' : 'complementar',
					descricao: bruto.descricao ?? '',
					ch: Number(bruto.ch) || 0
				});
			}
		}
		return saida;
	};

	const colunas: ColunaQuadro[] = [];
	let i = 0;
	if (materiasMATR.length > 0) {
		colunas.push({ ...rotulos[i++], numero: colunas.length + 1, recomendado: false, itens: converter(materiasMATR) });
	}
	for (const semestre of plano.plano) {
		colunas.push({
			...rotulos[i++],
			numero: colunas.length + 1,
			recomendado: semestre.tipo === 'recomendado',
			itens: converter(semestre.materias as ItemSemestre[])
		});
	}
	return colunas;
}

/** Texto de carga de um card/slot na unidade escolhida. */
export function textoDeCarga(creditos: number, unidade: UnidadeCarga): string {
	return unidade === 'horas' ? `${creditos * 15}h` : `${creditos} cr`;
}

/** Carga de um slot (dado em horas) na unidade escolhida. */
export function textoDeCargaSlot(ch: number, unidade: UnidadeCarga): string {
	return unidade === 'horas' ? `${ch}h` : `${Math.round(ch / 15)} cr`;
}

// ─── Parte DOM ───────────────────────────────────────────────────────────────

const LARGURA_CARD_PX = 260;

function el<K extends keyof HTMLElementTagNameMap>(
	tag: K,
	classe: string,
	texto?: string,
	estilo?: string
): HTMLElementTagNameMap[K] {
	const e = document.createElement(tag);
	if (classe) e.className = classe;
	if (texto !== undefined) e.textContent = texto;
	if (estilo) e.style.cssText = estilo;
	return e;
}

export interface OpcoesQuadro {
	plano: PlanoFormatura;
	materiasMATR?: readonly unknown[];
	semestreAtual?: number;
	displayUnit?: UnidadeCarga;
}

/**
 * Monta o quadro fora da tela e o anexa ao body (precisa estar no documento para
 * ser medido). Quem chama remove o elemento depois da captura. Sem botões de
 * ação nem motivo/dificuldade: só o que orienta a leitura das dependências.
 */
export function montarQuadroDoPlano(opcoes: OpcoesQuadro): HTMLElement {
	const { plano, materiasMATR = [], semestreAtual = 1, displayUnit = 'creditos' } = opcoes;
	const colunas = colunasDoQuadro(plano, materiasMATR, semestreAtual);

	const quadro = el(
		'div',
		'text-foreground',
		undefined,
		'position:absolute;left:-100000px;top:0;display:flex;align-items:flex-start;gap:48px;padding:24px;' +
			`background:${document.documentElement.classList.contains('dark') ? FUNDO_ESCURO : FUNDO_CLARO};font-family:inherit;`
	);
	quadro.setAttribute('aria-hidden', 'true');

	for (const col of colunas) {
		const coluna = el(
			'div',
			'',
			undefined,
			`width:${LARGURA_CARD_PX}px;flex:none;display:flex;flex-direction:column;gap:14px;`
		);
		coluna.dataset.semester = String(col.numero);
		// número que o cabeçalho mostra: é ele que o rodapé "(sem. N)" cita
		coluna.dataset.semestreRotulo = String(col.semestre);

		const cab = el(
			'div',
			'rounded-xl border border-border bg-card text-center',
			undefined,
			'padding:10px 12px;display:flex;flex-direction:column;gap:2px;'
		);
		cab.append(el('span', 'text-foreground', col.rotulo, 'font-size:15px;font-weight:900;line-height:20px;'));
		if (col.sublabel) {
			cab.append(
				el('span', 'text-muted-foreground', col.sublabel, 'font-size:11px;font-weight:600;line-height:14px;')
			);
		}
		coluna.append(cab);

		const lista = el('div', '', undefined, 'display:flex;flex-direction:column;gap:12px;');
		for (const item of col.itens) {
			if (item.tipo === 'materia') {
				const card = el(
					'div',
					'rounded-lg border border-border bg-card text-foreground',
					undefined,
					'box-sizing:border-box;width:100%;padding:10px 12px;display:flex;flex-direction:column;gap:6px;' +
						`border-left:4px solid ${col.recomendado ? '#2563eb' : 'hsl(var(--border-strong))'};`
				);
				card.dataset.subjectCode = item.codigo;
				const topo = el('div', '', undefined, 'display:flex;align-items:center;justify-content:space-between;gap:8px;');
				topo.append(
					el('span', 'text-foreground', item.codigo, 'font-family:ui-monospace,monospace;font-size:12px;font-weight:900;letter-spacing:0.08em;')
				);
				const selos = el('div', '', undefined, 'display:flex;align-items:center;gap:6px;');
				if (item.optativa) {
					selos.append(
						el('span', '', 'opt.', 'border-radius:4px;background:#1d4ed8;color:#fff;padding:2px 6px;font-size:9px;font-weight:600;')
					);
				}
				selos.append(
					el(
						'span',
						'text-foreground',
						textoDeCarga(item.creditos, displayUnit),
						'border-radius:999px;background:hsl(var(--foreground) / 0.1);padding:2px 10px;font-size:10px;font-weight:700;'
					)
				);
				topo.append(selos);
				card.append(topo);
				card.append(el('p', 'text-foreground', item.nome, 'margin:0;font-size:14px;font-weight:700;line-height:1.2;'));
				if (item.critica) {
					const linha = el('div', '', undefined, 'display:flex;');
					linha.append(
						el('span', '', 'Crítica', 'border-radius:999px;background:#993c1d;color:#fff;padding:2px 8px;font-size:10px;font-weight:600;')
					);
					card.append(linha);
				}
				lista.append(card);
			} else {
				const rotulo = item.slot === 'optativa' ? 'Optativa' : 'Complementar';
				const slot = el(
					'div',
					'rounded-lg border border-dashed border-border text-muted-foreground',
					undefined,
					'box-sizing:border-box;width:100%;padding:8px 12px;display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:12px;font-weight:600;'
				);
				slot.append(
					el('span', '', item.descricao || `Slot de ${rotulo.toLowerCase()}`),
					el('span', '', textoDeCargaSlot(item.ch, displayUnit), 'font-weight:700;')
				);
				lista.append(slot);
			}
		}
		coluna.append(lista);
		quadro.append(coluna);
	}

	document.body.appendChild(quadro);
	return quadro;
}
