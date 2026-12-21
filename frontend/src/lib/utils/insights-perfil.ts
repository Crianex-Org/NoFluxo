import type { DadosFluxogramaUser } from '$lib/types/user';
import type { IntegralizacaoResult } from '$lib/types/matriz';
import { FLUXOGRAMA_SCHEMA_VERSION } from '$lib/config/release';
import { ROUTES } from '$lib/config/routes';
import {
	MENCOES_IRA,
	iraAcumuladoPorPeriodo,
	normalizarMencao,
	type MencaoIra,
	type RegistroIra
} from '$lib/utils/ira-simulador';
import type { ResumoDisciplinas } from '$lib/utils/resumo-perfil';
import { periodoAnterior } from '$lib/utils/periodo-letivo';

export type Tendencia = 'alta' | 'queda' | 'estavel';

export interface DistribuicaoMencoes {
	itens: { mencao: MencaoIra; quantidade: number }[];
	total: number;
}

export interface PontoIra {
	periodo: string;
	ira: number;
}

export interface TrajetoriaIra {
	pontos: PontoIra[];
	tendencia: Tendencia | null;
}

export interface Ritmo {
	horasPorPeriodo: number;
	periodos: number;
}

export type TomLead = 'info' | 'alerta' | 'sucesso';

export interface Lead {
	id: string;
	titulo: string;
	descricao: string;
	href: string;
	tom: TomLead;
}

export interface ContextoLeads {
	dados: DadosFluxogramaUser;
	resumo: ResumoDisciplinas;
	reprovacoesPendentes: string[];
	integralizacao: IntegralizacaoResult | null;
	progressoTotal: number | null;
	trajetoria: TrajetoriaIra;
	assinaturasAtivas: number | null;
	/** Período letivo vigente do backend; `null` quando indisponível (sem checar defasagem). */
	periodoCorrente: string | null;
	/**
	 * `emAulas` do backend. Em férias (`false`) `periodoCorrente` já é o próximo
	 * semestre (2027.1 em 20/12/2026) e o histórico só fica defasado se for anterior
	 * ao semestre que acabou. Ausente/`null`: compara direto com `periodoCorrente`.
	 */
	emAulas?: boolean | null;
}

const RE_PERIODO = /^\d{4}\.\d$/;
const MAX_LEADS = 4;
const LIMIAR_ESTAVEL = 0.05;
const HORAS_POR_CREDITO = 15;

export function registrosDoPerfil(dados: DadosFluxogramaUser | null | undefined): RegistroIra[] {
	if (!dados) return [];
	if (dados.historicoIra?.registros) return dados.historicoIra.registros;
	const out: RegistroIra[] = [];
	for (const nivel of dados.dadosFluxograma ?? []) {
		for (const m of nivel ?? []) {
			const periodo = String(m.anoPeriodo ?? '').trim();
			const creditos = Number(m.creditos ?? 0);
			if (!normalizarMencao(m.mencao) || !RE_PERIODO.test(periodo) || !(creditos > 0)) continue;
			out.push({
				codigo: m.codigoMateria,
				nome: m.nomeMateria ?? null,
				mencao: String(m.mencao),
				creditos,
				anoPeriodo: periodo
			});
		}
	}
	return out;
}

export function distribuicaoMencoes(registros: RegistroIra[]): DistribuicaoMencoes {
	const contagem = new Map<MencaoIra, number>(MENCOES_IRA.map((m) => [m, 0]));
	let total = 0;
	for (const r of registros) {
		const m = normalizarMencao(r.mencao);
		if (!m) continue;
		contagem.set(m, (contagem.get(m) ?? 0) + 1);
		total++;
	}
	return {
		itens: MENCOES_IRA.map((mencao) => ({ mencao, quantidade: contagem.get(mencao) ?? 0 })),
		total
	};
}

export function taxaAprovacao(registros: RegistroIra[]): number | null {
	let validos = 0;
	let aprovados = 0;
	for (const r of registros) {
		const m = normalizarMencao(r.mencao);
		if (!m) continue;
		validos++;
		if (m === 'SS' || m === 'MS' || m === 'MM') aprovados++;
	}
	return validos === 0 ? null : Math.round((aprovados / validos) * 100);
}

export function compararPeriodos(a: string, b: string): number {
	const [anoA, perA] = a.split('.').map(Number);
	const [anoB, perB] = b.split('.').map(Number);
	return anoA - anoB || perA - perB;
}

export function trajetoriaIraPerfil(dados: DadosFluxogramaUser | null | undefined): TrajetoriaIra {
	const historico = dados?.historicoIra;
	if (!historico) return { pontos: [], tendencia: null };
	const mapa = iraAcumuladoPorPeriodo(historico.registros ?? [], {
		primeiroPeriodo: historico.primeiroPeriodo
	});
	const pontos: PontoIra[] = [...mapa.entries()]
		.map(([periodo, ira]) => ({ periodo, ira }))
		.sort((a, b) => compararPeriodos(a.periodo, b.periodo));
	let tendencia: Tendencia | null = null;
	if (pontos.length >= 2) {
		const delta = pontos[pontos.length - 1].ira - pontos[pontos.length - 2].ira;
		tendencia = Math.abs(delta) < LIMIAR_ESTAVEL ? 'estavel' : delta > 0 ? 'alta' : 'queda';
	}
	return { pontos, tendencia };
}

export function ritmoMedio(registros: RegistroIra[]): Ritmo | null {
	const porPeriodo = new Map<string, number>();
	for (const r of registros) {
		const p = String(r.anoPeriodo ?? '').trim();
		if (!RE_PERIODO.test(p)) continue;
		const sufixo = p.split('.')[1];
		if (sufixo === '3' || sufixo === '4') continue;
		if (!(r.creditos > 0)) continue;
		porPeriodo.set(p, (porPeriodo.get(p) ?? 0) + r.creditos * HORAS_POR_CREDITO);
	}
	if (porPeriodo.size === 0) return null;
	const soma = [...porPeriodo.values()].reduce((a, b) => a + b, 0);
	return { horasPorPeriodo: soma / porPeriodo.size, periodos: porPeriodo.size };
}

export function gerarLeads(ctx: ContextoLeads): Lead[] {
	const { dados, resumo, integralizacao } = ctx;
	const leads: Lead[] = [];

	const precisaReimportar =
		!dados.historicoIra || (dados.schemaVersion ?? 0) < FLUXOGRAMA_SCHEMA_VERSION;
	if (precisaReimportar) {
		leads.push({
			id: 'reimportar',
			titulo: 'Reimporte seu histórico',
			descricao: 'Assim liberamos as estatísticas e o simulador de IRA.',
			href: ROUTES.UPLOAD_HISTORICO,
			tom: 'alerta'
		});
	}

	const anoAtual = String(dados.anoAtual ?? '').trim();
	// Em férias o backend já aponta o próximo semestre; o histórico esperado é o do
	// semestre que acabou (o próximo nem começou).
	const periodoEsperado =
		ctx.periodoCorrente !== null && RE_PERIODO.test(ctx.periodoCorrente)
			? ctx.emAulas === false
				? periodoAnterior(ctx.periodoCorrente)
				: ctx.periodoCorrente
			: null;
	if (
		!precisaReimportar &&
		RE_PERIODO.test(anoAtual) &&
		periodoEsperado !== null &&
		compararPeriodos(anoAtual, periodoEsperado) < 0
	) {
		leads.push({
			id: 'historico-desatualizado',
			titulo: 'Atualize seu histórico',
			descricao: `Seu histórico é de ${anoAtual}. Envie o mais recente.`,
			href: ROUTES.UPLOAD_HISTORICO,
			tom: 'alerta'
		});
	}

	const pend = ctx.reprovacoesPendentes.length;
	if (pend > 0) {
		leads.push({
			id: 'reprovacoes-pendentes',
			titulo: pend === 1 ? '1 reprovação para refazer' : `${pend} reprovações para refazer`,
			descricao: 'Veja no fluxograma o que ainda precisa ser cursado de novo.',
			href: ROUTES.MEU_FLUXOGRAMA,
			tom: 'alerta'
		});
	}

	const simular = resumo.cursando > 0;
	if (simular) {
		leads.push({
			id: 'simular-ira',
			titulo: 'Simule as notas deste semestre',
			descricao: 'Veja como cada menção muda o seu IRA.',
			href: ROUTES.SIMULADOR_IRA,
			tom: 'info'
		});
	}

	if (ctx.trajetoria.tendencia === 'queda' && !simular) {
		leads.push({
			id: 'meta-ira',
			titulo: 'Seu IRA caiu',
			descricao: 'Simule menções para traçar uma meta de recuperação.',
			href: ROUTES.SIMULADOR_IRA,
			tom: 'info'
		});
	}

	if (
		integralizacao &&
		integralizacao.faltam.chOptativa <= 0 &&
		integralizacao.faltam.chObrigatoria > 0 &&
		integralizacao.exigido.chOptativa > 0
	) {
		leads.push({
			id: 'optativas-cumpridas',
			titulo: 'Optativas concluídas',
			descricao: 'Agora o foco são as obrigatórias que faltam.',
			href: ROUTES.MONTADOR_GRADE,
			tom: 'sucesso'
		});
	}

	if (integralizacao && integralizacao.faltam.chComplementar > 0) {
		leads.push({
			id: 'modulo-livre',
			titulo: `Faltam ${Math.round(integralizacao.faltam.chComplementar)}h de módulo livre`,
			descricao: 'Monte sua grade com disciplinas que completam essa carga.',
			href: ROUTES.MONTADOR_GRADE,
			tom: 'info'
		});
	}

	if (ctx.progressoTotal !== null && ctx.progressoTotal >= 85) {
		leads.push({
			id: 'reta-final',
			titulo: 'Reta final',
			descricao: 'Você está perto de formar. Monte seu plano de formatura.',
			href: ROUTES.PLANO_FORMATURA,
			tom: 'sucesso'
		});
	}

	if (ctx.assinaturasAtivas !== null && ctx.assinaturasAtivas > 0) {
		leads.push({
			id: 'vagas-seguidas',
			titulo: 'Você segue vagas em turmas',
			descricao: 'Confira se alguma turma que você acompanha abriu vaga.',
			href: ROUTES.BUSCAR_TURMAS,
			tom: 'info'
		});
	}

	return leads.slice(0, MAX_LEADS);
}
