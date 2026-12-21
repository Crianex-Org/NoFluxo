import { describe, expect, it } from 'vitest';
import {
	compararPeriodos,
	distribuicaoMencoes,
	gerarLeads,
	registrosDoPerfil,
	ritmoMedio,
	taxaAprovacao,
	trajetoriaIraPerfil,
	type ContextoLeads
} from './insights-perfil';
import type { RegistroIra } from './ira-simulador';
import type { DadosFluxogramaUser } from '$lib/types/user';
import type { IntegralizacaoResult } from '$lib/types/matriz';
import { FLUXOGRAMA_SCHEMA_VERSION } from '$lib/config/release';
import { ROUTES } from '$lib/config/routes';

const reg = (codigo: string, mencao: string, anoPeriodo: string, creditos = 4): RegistroIra => ({
	codigo,
	mencao,
	anoPeriodo,
	creditos
});

const dados = (extra: Partial<DadosFluxogramaUser> = {}): DadosFluxogramaUser => ({
	nomeCurso: 'ENGENHARIA DE SOFTWARE',
	ira: 4,
	matricula: '200000000',
	horasIntegralizadas: 0,
	suspensoes: [],
	anoAtual: '2026.2',
	matrizCurricular: '6360/2 - 2017.1',
	semestreAtual: 5,
	dadosFluxograma: [],
	...extra
});

const integ = (
	faltam: Partial<IntegralizacaoResult['faltam']>,
	exigido: Partial<IntegralizacaoResult['exigido']> = {}
): IntegralizacaoResult =>
	({
		curriculoCompleto: 'x',
		idMatriz: 1,
		idCurso: 1,
		exigido: { chObrigatoria: 2000, chOptativa: 300, chComplementar: 200, chTotal: 2500, ...exigido },
		realizado: { chObrigatoria: 0, chOptativa: 0, chComplementar: 0, chTotal: 0 },
		faltam: { chObrigatoria: 0, chOptativa: 0, chComplementar: 0, chTotal: 0, ...faltam }
	}) as IntegralizacaoResult;

const resumo = { concluidas: 10, cursando: 0, reprovacoes: 0, periodoEmCurso: null };

const base = (over: Partial<ContextoLeads> = {}): ContextoLeads => ({
	dados: dados({
		historicoIra: { primeiroPeriodo: '2024.1', registros: [] },
		schemaVersion: FLUXOGRAMA_SCHEMA_VERSION
	}),
	resumo,
	reprovacoesPendentes: [],
	integralizacao: null,
	progressoTotal: null,
	trajetoria: { pontos: [], tendencia: null },
	assinaturasAtivas: null,
	periodoCorrente: '2026.2',
	...over
});

describe('registrosDoPerfil', () => {
	it('nulo => vazio', () => {
		expect(registrosDoPerfil(null)).toEqual([]);
		expect(registrosDoPerfil(undefined)).toEqual([]);
	});

	it('usa historicoIra quando existe', () => {
		const r = [reg('A', 'SS', '2024.1')];
		expect(registrosDoPerfil(dados({ historicoIra: { primeiroPeriodo: '2024.1', registros: r } }))).toBe(r);
	});

	it('deriva de dadosFluxograma filtrando inválidos', () => {
		const d = dados({
			dadosFluxograma: [
				[
					{ codigoMateria: 'A', mencao: 'ss', professor: '', status: 'APR', anoPeriodo: '2024.1', creditos: 4 },
					{ codigoMateria: 'B', mencao: '-', professor: '', status: 'MATR', anoPeriodo: '2024.1', creditos: 4 },
					{ codigoMateria: 'C', mencao: 'MM', professor: '', status: 'APR', anoPeriodo: 'xx', creditos: 4 },
					{ codigoMateria: 'D', mencao: 'MM', professor: '', status: 'APR', anoPeriodo: '2024.2', creditos: 0 }
				]
			]
		});
		const r = registrosDoPerfil(d);
		expect(r).toHaveLength(1);
		expect(r[0].codigo).toBe('A');
	});
});

describe('distribuicaoMencoes / taxaAprovacao', () => {
	it('inclui zeros na ordem SS..SR', () => {
		const d = distribuicaoMencoes([reg('A', 'SS', '2024.1'), reg('B', 'ss', '2024.1'), reg('C', 'SR', '2024.1')]);
		expect(d.total).toBe(3);
		expect(d.itens.map((i) => i.mencao)).toEqual(['SS', 'MS', 'MM', 'MI', 'II', 'SR']);
		expect(d.itens.map((i) => i.quantidade)).toEqual([2, 0, 0, 0, 0, 1]);
	});

	it('sem menções válidas', () => {
		expect(distribuicaoMencoes([reg('A', '-', '2024.1')]).total).toBe(0);
		expect(taxaAprovacao([])).toBeNull();
		expect(taxaAprovacao([reg('A', '-', '2024.1')])).toBeNull();
	});

	it('taxa inteira', () => {
		const rs = [reg('A', 'SS', '2024.1'), reg('B', 'MM', '2024.1'), reg('C', 'MI', '2024.1')];
		expect(taxaAprovacao(rs)).toBe(67);
	});
});

describe('trajetoriaIraPerfil', () => {
	it('sem historicoIra', () => {
		expect(trajetoriaIraPerfil(dados())).toEqual({ pontos: [], tendencia: null });
		expect(trajetoriaIraPerfil(null)).toEqual({ pontos: [], tendencia: null });
	});

	it('um ponto => tendencia null', () => {
		const t = trajetoriaIraPerfil(
			dados({ historicoIra: { primeiroPeriodo: '2024.1', registros: [reg('A', 'SS', '2024.1')] } })
		);
		expect(t.pontos).toHaveLength(1);
		expect(t.tendencia).toBeNull();
	});

	it('alta', () => {
		const t = trajetoriaIraPerfil(
			dados({
				historicoIra: {
					primeiroPeriodo: '2024.1',
					registros: [reg('A', 'MM', '2024.1'), reg('B', 'SS', '2024.2')]
				}
			})
		);
		expect(t.pontos.map((p) => p.periodo)).toEqual(['2024.1', '2024.2']);
		expect(t.tendencia).toBe('alta');
	});

	it('queda', () => {
		const t = trajetoriaIraPerfil(
			dados({
				historicoIra: {
					primeiroPeriodo: '2024.1',
					registros: [reg('A', 'SS', '2024.1'), reg('B', 'II', '2024.2')]
				}
			})
		);
		expect(t.tendencia).toBe('queda');
	});

	it('estável', () => {
		const t = trajetoriaIraPerfil(
			dados({
				historicoIra: {
					primeiroPeriodo: '2024.1',
					registros: [reg('A', 'SS', '2024.1'), reg('B', 'SS', '2024.2')]
				}
			})
		);
		expect(t.tendencia).toBe('estavel');
	});
});

describe('ritmoMedio', () => {
	it('null sem períodos', () => {
		expect(ritmoMedio([])).toBeNull();
	});

	it('média por período e ignora verão', () => {
		const r = ritmoMedio([
			reg('A', 'SS', '2024.1', 20),
			reg('B', 'SS', '2024.1', 4),
			reg('C', 'SS', '2024.2', 16),
			reg('D', 'SS', '2024.3', 40),
			reg('E', 'SS', '2024.4', 40)
		]);
		expect(r).toEqual({ horasPorPeriodo: 300, periodos: 2 });
	});

	it('só verão => null', () => {
		expect(ritmoMedio([reg('A', 'SS', '2024.3')])).toBeNull();
	});
});

describe('compararPeriodos', () => {
	it('compara', () => {
		expect(compararPeriodos('2025.2', '2026.1')).toBeLessThan(0);
		expect(compararPeriodos('2026.2', '2026.1')).toBeGreaterThan(0);
		expect(compararPeriodos('2026.1', '2026.1')).toBe(0);
	});
});

describe('gerarLeads', () => {
	const ids = (c: ContextoLeads) => gerarLeads(c).map((l) => l.id);

	it('nenhum lead no caso tranquilo', () => {
		expect(gerarLeads(base())).toEqual([]);
	});

	it('reimportar: sem historicoIra', () => {
		const l = gerarLeads(base({ dados: dados({ schemaVersion: FLUXOGRAMA_SCHEMA_VERSION }) }));
		expect(l[0]).toMatchObject({ id: 'reimportar', tom: 'alerta', href: ROUTES.UPLOAD_HISTORICO });
	});

	it('reimportar: schema antigo, e suprime histórico desatualizado', () => {
		const c = base({
			dados: dados({
				historicoIra: { primeiroPeriodo: '2024.1', registros: [] },
				schemaVersion: FLUXOGRAMA_SCHEMA_VERSION - 1,
				anoAtual: '2025.1'
			})
		});
		expect(ids(c)).toEqual(['reimportar']);
	});

	it('histórico desatualizado', () => {
		const c = base({
			dados: dados({
				historicoIra: { primeiroPeriodo: '2024.1', registros: [] },
				schemaVersion: FLUXOGRAMA_SCHEMA_VERSION,
				anoAtual: '2025.2'
			})
		});
		expect(gerarLeads(c)[0]).toMatchObject({ id: 'historico-desatualizado', tom: 'alerta' });
	});

	it('férias (20/12/2026, backend em 2027.1 fora de aulas): histórico 2026.2 está em dia', () => {
		const c = base({
			periodoCorrente: '2027.1',
			emAulas: false,
			dados: dados({
				historicoIra: { primeiroPeriodo: '2024.1', registros: [] },
				schemaVersion: FLUXOGRAMA_SCHEMA_VERSION,
				anoAtual: '2026.2'
			})
		});
		expect(ids(c)).not.toContain('historico-desatualizado');
	});

	it('férias (20/12/2026, backend em 2027.1 fora de aulas): histórico 2026.1 está desatualizado', () => {
		const c = base({
			periodoCorrente: '2027.1',
			emAulas: false,
			dados: dados({
				historicoIra: { primeiroPeriodo: '2024.1', registros: [] },
				schemaVersion: FLUXOGRAMA_SCHEMA_VERSION,
				anoAtual: '2026.1'
			})
		});
		expect(gerarLeads(c)[0]).toMatchObject({
			id: 'historico-desatualizado',
			descricao: 'Seu histórico é de 2026.1. Envie o mais recente.'
		});
	});

	it('em aulas (2027.1): histórico 2026.2 fica desatualizado', () => {
		const c = base({
			periodoCorrente: '2027.1',
			emAulas: true,
			dados: dados({
				historicoIra: { primeiroPeriodo: '2024.1', registros: [] },
				schemaVersion: FLUXOGRAMA_SCHEMA_VERSION,
				anoAtual: '2026.2'
			})
		});
		expect(gerarLeads(c)[0]).toMatchObject({ id: 'historico-desatualizado' });
	});

	it('sem período letivo do backend, não alega histórico desatualizado', () => {
		const c = base({
			periodoCorrente: null,
			dados: dados({
				historicoIra: { primeiroPeriodo: '2024.1', registros: [] },
				schemaVersion: FLUXOGRAMA_SCHEMA_VERSION,
				anoAtual: '2020.1'
			})
		});
		expect(ids(c)).not.toContain('historico-desatualizado');
	});

	it('reprovações pendentes', () => {
		const l = gerarLeads(base({ reprovacoesPendentes: ['FGA0001', 'FGA0002'] }));
		expect(l[0]).toMatchObject({ id: 'reprovacoes-pendentes', href: ROUTES.MEU_FLUXOGRAMA, tom: 'alerta' });
	});

	it('simular-ira e meta-ira exclusivos', () => {
		const queda = { pontos: [], tendencia: 'queda' as const };
		expect(ids(base({ resumo: { ...resumo, cursando: 3 }, trajetoria: queda }))).toEqual(['simular-ira']);
		const l = gerarLeads(base({ trajetoria: queda }));
		expect(l).toHaveLength(1);
		expect(l[0]).toMatchObject({ id: 'meta-ira', href: ROUTES.SIMULADOR_IRA, tom: 'info' });
	});

	it('optativas cumpridas', () => {
		const l = gerarLeads(base({ integralizacao: integ({ chObrigatoria: 400, chOptativa: 0 }) }));
		expect(l[0]).toMatchObject({ id: 'optativas-cumpridas', tom: 'sucesso', href: ROUTES.MONTADOR_GRADE });
		expect(ids(base({ integralizacao: integ({ chObrigatoria: 0, chOptativa: 0 }) }))).toEqual([]);
		expect(
			ids(base({ integralizacao: integ({ chObrigatoria: 400 }, { chOptativa: 0 }) }))
		).toEqual([]);
	});

	it('módulo livre', () => {
		const l = gerarLeads(base({ integralizacao: integ({ chComplementar: 120 }) }));
		expect(l[0]).toMatchObject({ id: 'modulo-livre', titulo: 'Faltam 120h de módulo livre', tom: 'info' });
	});

	it('reta final', () => {
		expect(ids(base({ progressoTotal: 84 }))).toEqual([]);
		const l = gerarLeads(base({ progressoTotal: 85 }));
		expect(l[0]).toMatchObject({ id: 'reta-final', href: ROUTES.PLANO_FORMATURA, tom: 'sucesso' });
	});

	it('vagas seguidas', () => {
		expect(ids(base({ assinaturasAtivas: 0 }))).toEqual([]);
		expect(ids(base({ assinaturasAtivas: null }))).toEqual([]);
		expect(gerarLeads(base({ assinaturasAtivas: 2 }))[0]).toMatchObject({
			id: 'vagas-seguidas',
			href: ROUTES.BUSCAR_TURMAS
		});
	});

	it('limita a 4 respeitando a prioridade', () => {
		const c = base({
			dados: dados({ anoAtual: '2020.1' }),
			reprovacoesPendentes: ['X'],
			resumo: { ...resumo, cursando: 2 },
			integralizacao: integ({ chObrigatoria: 100, chOptativa: 0, chComplementar: 60 }),
			progressoTotal: 90,
			assinaturasAtivas: 3
		});
		expect(ids(c)).toEqual(['reimportar', 'reprovacoes-pendentes', 'simular-ira', 'optativas-cumpridas']);
	});
});
