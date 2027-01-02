import { describe, it, expect } from 'vitest';
import type { DadosFluxogramaUser } from '$lib/types/user';
import type { SemestrePlano } from '$lib/types/plano-formatura';
import {
	escolhasDoCenario,
	escolhasEfetivas,
	mencaoParaMeta,
	mencaoRealista,
	trajetoriaIra,
	gruposDoHistorico,
	gruposDoPlano,
	grupoEmCurso,
	historicoParaIra,
	registrosSimulados,
	temEscolhaAplicavel
} from './ira-simulacao';
import { calcularIra } from './ira-simulador';

const historico = {
	primeiroPeriodo: '2023.1',
	registros: [
		{ codigo: 'A', mencao: 'MM', creditos: 4, anoPeriodo: '2023.1' },
		{ codigo: 'B', mencao: 'MI', creditos: 4, anoPeriodo: '2023.2' },
		{ codigo: 'B', mencao: 'SS', creditos: 4, anoPeriodo: '2024.1' }
	]
};

describe('simulação do IRA', () => {
	it('sem escolhas, reproduz o histórico', () => {
		const grupos = gruposDoHistorico(historico);
		expect(grupos.map((g) => g.periodo)).toEqual(['2023.1', '2023.2', '2024.1']);
		expect(registrosSimulados(grupos, {})).toHaveLength(3);
	});

	it('escolha troca a menção e "" tira a linha do IRA', () => {
		const grupos = gruposDoHistorico(historico);
		const regs = registrosSimulados(grupos, {
			'h:2023.1:A:0': 'SS',
			'h:2023.2:B:0': ''
		});
		expect(regs.map((r) => r.mencao)).toEqual(['SS', 'SS']);
	});

	it('matérias em curso e do plano só contam quando o aluno escolhe a menção', () => {
		const plano: SemestrePlano[] = [
			{
				indice: 0,
				tipo: 'recomendado',
				creditos: 6,
				materias: [
					{ codigo: 'c1', nome: 'C', creditos: 4, critica: false, desbloqueia_direto: 0, desbloqueia_indireto: 0, motivo: '' },
					{ tipo: 'optativa_slot', ch: 30, descricao: 'Optativa livre' }
				]
			}
		];
		const grupos = [
			...gruposDoHistorico(historico),
			grupoEmCurso('2024.2', [{ codigo: 'D', creditos: 2 }]),
			...gruposDoPlano(plano, '2024.2')
		];
		expect(grupos.at(-1)!.periodo).toBe('2025.1');
		expect(grupos.at(-1)!.linhas[1].creditos).toBe(2);
		expect(registrosSimulados(grupos, {})).toHaveLength(3);

		const regs = registrosSimulados(grupos, { 'm:D': 'MS', 'p:2025.1:C1': 'SS' });
		expect(regs).toHaveLength(5);
		const r = calcularIra(regs, { primeiroPeriodo: historico.primeiroPeriodo });
		// Se: 2024.2 → 4, 2025.1 → 5
		expect(r!.termos.slice(-2).map((t) => t.se)).toEqual([4, 5]);
	});

	it('upload antigo sem historicoIra cai nas linhas consolidadas (aproximado)', () => {
		const dados = {
			dadosFluxograma: [
				[
					{ codigoMateria: 'A', mencao: 'MS', status: 'APR', professor: '', anoPeriodo: '2023.1' },
					{ codigoMateria: 'B', mencao: '-', status: 'MATR', professor: '', anoPeriodo: '2023.2' },
					{ codigoMateria: 'C', mencao: '-', status: 'CUMP', professor: '' }
				]
			]
		} as unknown as DadosFluxogramaUser;
		const { historico: h, aproximado } = historicoParaIra(dados, [
			{ codigoMateria: 'A', creditos: 6 } as never
		]);
		expect(aproximado).toBe(true);
		expect(h.registros).toEqual([
			{ codigo: 'A', nome: null, mencao: 'MS', creditos: 6, anoPeriodo: '2023.1' }
		]);
	});

	it('a chave da menção não depende da ordem do histórico (reenvio do histórico)', () => {
		const invertido = { ...historico, registros: [...historico.registros].reverse() };
		const chaves = (h: typeof historico) =>
			gruposDoHistorico(h).flatMap((g) => g.linhas.map((l) => `${l.codigo}@${g.periodo}=${l.chave}`)).sort();
		expect(chaves(invertido)).toEqual(chaves(historico));
	});

	it('mesma disciplina duas vezes no mesmo período ganha chaves distintas', () => {
		const h = {
			primeiroPeriodo: '2023.1',
			registros: [
				{ codigo: 'X', mencao: 'MI', creditos: 4, anoPeriodo: '2023.1' },
				{ codigo: 'X', mencao: 'SS', creditos: 4, anoPeriodo: '2023.1' }
			]
		};
		const chaves = gruposDoHistorico(h).flatMap((g) => g.linhas.map((l) => l.chave));
		expect(new Set(chaves).size).toBe(2);
	});

	it('escolha de linha que não existe mais não conta como simulação', () => {
		const grupos = gruposDoHistorico(historico);
		expect(temEscolhaAplicavel(grupos, {})).toBe(false);
		expect(temEscolhaAplicavel(grupos, { 'm:CIC0004': 'MS' })).toBe(false);
		expect(temEscolhaAplicavel(grupos, { 'h:2023.1:A:0': 'SS' })).toBe(true);
	});
});

describe('cenários automáticos e meta', () => {
	const materia = (codigo: string) => ({
		codigo,
		nome: codigo,
		creditos: 4,
		critica: false,
		desbloqueia_direto: 0,
		desbloqueia_indireto: 0,
		motivo: ''
	});
	const plano: SemestrePlano[] = [
		{ indice: 0, tipo: 'recomendado', creditos: 8, semestre: '2024.2', materias: [materia('x1'), materia('x2')] },
		{
			indice: 1,
			tipo: 'recomendado',
			creditos: 4,
			semestre: '2025.1',
			materias: [materia('x3'), { tipo: 'complementar_slot', ch: 60, descricao: 'Compl.' }]
		}
	];
	const montar = () => [...gruposDoHistorico(historico), ...gruposDoPlano(plano, '2024.1')];

	it('realista é a média do histórico ponderada por créditos, arredondada', () => {
		// MM(3) + MI(2) + SS(5), 4 cr cada → 3,33 → MM
		expect(mencaoRealista(gruposDoHistorico(historico))).toBe('MM');
		expect(mencaoRealista([])).toBe('MS');
	});

	it('cenário só preenche o que é futuro e ignora complementar', () => {
		const escolhas = escolhasDoCenario(montar(), 'otimista');
		expect(Object.keys(escolhas).sort()).toEqual(['p:2024.2:X1', 'p:2024.2:X2', 'p:2025.1:X3']);
		expect(Object.values(escolhas).every((m) => m === 'SS')).toBe(true);
		expect(escolhasDoCenario(montar(), 'nenhum')).toEqual({});
	});

	it('ajuste manual prevalece sobre o cenário', () => {
		const escolhas = escolhasEfetivas(montar(), 'otimista', { 'p:2024.2:X1': 'MI' });
		expect(escolhas['p:2024.2:X1']).toBe('MI');
		expect(escolhas['p:2024.2:X2']).toBe('SS');
	});

	it('trajetória cobre todos os períodos, sem buracos, e o otimista não fica abaixo do pessimista', () => {
		const grupos = montar();
		const opt = trajetoriaIra(grupos, escolhasEfetivas(grupos, 'otimista', {}), { primeiroPeriodo: '2023.1' });
		const pes = trajetoriaIra(grupos, escolhasEfetivas(grupos, 'pessimista', {}), { primeiroPeriodo: '2023.1' });
		expect(opt.map((p) => p.periodo)).toEqual(['2023.1', '2023.2', '2024.1', '2024.2', '2025.1']);
		expect(opt[0].delta).toBeNull();
		expect(opt.at(-1)!.ira).toBeGreaterThan(pes.at(-1)!.ira);
	});

	it('meta: acha a menor menção que atinge, ou informa o máximo', () => {
		const grupos = montar();
		const op = { primeiroPeriodo: '2023.1' };
		const atual = mencaoParaMeta(grupos, 0, op);
		expect(atual.mencao).toBe('II');
		const alvo = mencaoParaMeta(grupos, 4.2, op);
		expect(alvo.mencao).not.toBeNull();
		expect(alvo.ira!).toBeGreaterThanOrEqual(4.2);
		const impossivel = mencaoParaMeta(grupos, 5.5, op);
		expect(impossivel.mencao).toBeNull();
		expect(impossivel.ira).toBeLessThan(5);
	});
});
