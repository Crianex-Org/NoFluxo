import { describe, it, expect, vi, beforeEach } from 'vitest';
import { avaliarRequisitosMudancaCurso } from './mudanca-curso-requisitos.service';
import { fluxogramaService } from '$lib/services/fluxograma.service';
import type { CursoModel } from '$lib/types/curso';
import type { EquivalenciaModel } from '$lib/types/equivalencia';
import type { MateriaModel } from '$lib/types/materia';
import type { IntegralizacaoResult } from '$lib/types/matriz';
import type { DadosFluxogramaUser, DadosMateria } from '$lib/types/user';

// Padrão de mock de serviço do frontend, copiado de src/lib/stores/fluxograma.store.race.test.ts:
// (Só a busca da matriz de origem vira mock)

vi.mock('$lib/services/fluxograma.service', () => ({
	fluxogramaService: { getCourseDataByCurriculoCompleto: vi.fn() }
}));

const buscarMatriz = vi.mocked(fluxogramaService.getCourseDataByCurriculoCompleto);

const MATRIZ = '8117/-2 - 2018.2';

// Códigos fictícios no formato 3 letras + 4 dígitos.
function materia(codigoMateria: string, nivel: number, tipoNatureza?: number): MateriaModel {
	return {
		ementa: '',
		idMateria: 1,
		nomeMateria: `Matéria ${codigoMateria}`,
		codigoMateria,
		nivel,
		...(tipoNatureza === undefined ? {} : { tipoNatureza }),
		creditos: 4
	};
}

function equivalencia(codigoMateriaOrigem: string, expressao: string): EquivalenciaModel {
	return {
		idEquivalencia: 1,
		codigoMateriaOrigem,
		nomeMateriaOrigem: `Matéria ${codigoMateriaOrigem}`,
		codigoMateriaEquivalente: expressao,
		nomeMateriaEquivalente: expressao,
		expressao
	};
}

function curso(materias: MateriaModel[], equivalencias: EquivalenciaModel[] = []): CursoModel {
	return {
		nomeCurso: 'ENGENHARIA DE SOFTWARE',
		matrizCurricular: MATRIZ,
		idCurso: 1,
		totalCreditos: 240,
		classificacao: 'GRADUACAO',
		tipoCurso: 'BACHARELADO',
		materias,
		semestres: 8,
		equivalencias,
		preRequisitos: [],
		coRequisitos: []
	};
}

function cursada(
	codigoMateria: string,
	status: string,
	mencao = '-',
	extra: Partial<DadosMateria> = {}
): DadosMateria {
	return { codigoMateria, mencao, professor: '', status, ...extra };
}

function historico(
	materias: DadosMateria[],
	matrizCurricular = MATRIZ
): DadosFluxogramaUser {
	return {
		nomeCurso: 'ENGENHARIA DE SOFTWARE',
		ira: 4,
		matricula: '241016767',
		horasIntegralizadas: 0,
		suspensoes: [],
		anoAtual: '2026.2',
		matrizCurricular,
		semestreAtual: 3,
		dadosFluxograma: materias.length ? [materias] : []
	};
}

function destino(chObrigatoria: number, chOptativa: number, chComplementar = 0): IntegralizacaoResult {
	const realizado = {
		chObrigatoria,
		chOptativa,
		chComplementar,
		chTotal: chObrigatoria + chOptativa + chComplementar
	};
	const exigido = { chObrigatoria: 2400, chOptativa: 480, chComplementar: 240, chTotal: 3120 };
	return {
		curriculoCompleto: '6360/-2 - 2017.1',
		idMatriz: 2,
		idCurso: 2,
		exigido,
		realizado,
		faltam: {
			chObrigatoria: exigido.chObrigatoria - realizado.chObrigatoria,
			chOptativa: exigido.chOptativa - realizado.chOptativa,
			chComplementar: exigido.chComplementar - realizado.chComplementar,
			chTotal: exigido.chTotal - realizado.chTotal
		},
		codigosObrigatorios: [],
		codigosConcluidos: [],
		pctObrigatoria: 0,
		pctOptativa: 0,
		pctComplementar: 0,
		pctTotal: 0
	};
}

// Destino neutro "D400": 240 + 160 = 400 h
const D400 = () => destino(240, 160);

// Origem não avaliável
const naoAvaliavel = expect.objectContaining({ podeAvaliar: false, atendeIntegralizacaoOrigem: null });

// Resultado esperado da origem: total de obrigatorias, as concluídas e as pendentes. A origem só atende quando não falta nenhuma.
const origemAvaliada = (total: number, concluidos: number, pendentes: string[]) => ({
	podeAvaliar: true,
	obrigatoriosPeriodos12Total: total,
	obrigatoriosConcluidos: concluidos,
	codigosPendentes: pendentes,
	atendeIntegralizacaoOrigem: pendentes.length === 0
});

// Resultado esperado do destino: as horas obrigatórias e optativas somadas e se o aluno atende o mínimo de 360 h.
const destinoEsperado = (horas: number, atende: boolean) => ({
	horasObrigatoriasEOptativas: horas,
	minimoHorasInstitucional: 360,
	atendeCargaDestino: atende
});

// Histórico com MAT0101 e FIS0201 aprovadas, e o resultado em que só falta CIC0202. Usados nos CT12, CT13 e CT14 da caixa-preta e no CT21 da caixa-branca.
const aprovadasBase = () => [cursada('MAT0101', 'APR'), cursada('FIS0201', 'APR')];
// Resultado dos CT12 a CT14 e do CT21: falta CIC0202, origem não atende, destino 400 h atende.
const pendenteCIC0202 = { origem: origemAvaliada(3, 2, ['CIC0202']), destino: destinoEsperado(400, true) };

// Matrizes de origem fictícias.
const MAT0101 = () => materia('MAT0101', 1, 0);
const FIS0201 = () => materia('FIS0201', 2, 0);
const CIC0202 = () => materia('CIC0202', 2, 0);
const M1 = () => [MAT0101()];
const M2 = () => [MAT0101(), FIS0201()];
const M3 = () => [MAT0101(), FIS0201(), CIC0202()];

// ==================== CAIXA-PRETA ====================

type CasoCaixaPreta = {
	id: number;
	caso: string;
	matriz: MateriaModel[] | 'indisponível';
	equivalencias?: EquivalenciaModel[];
	cursadas: DadosMateria[];
	matrizCurricular?: string;
	destino: [number, number, number?] | null;
	esperado: unknown;
	falhaEsperada?: boolean; // true quando o método não faz o que a regra pede
};

const aprovadaMAT0101 = () => [cursada('MAT0101', 'APR')];

const CASOS_CAIXA_PRETA: CasoCaixaPreta[] = [
	// CT1 - Tudo cumprido e destino exatamente no mínimo
	{
		id: 1,
		caso: 'Tudo cumprido e destino exatamente no mínimo',
		matriz: M3(),
		equivalencias: [equivalencia('CIC0202', 'CIC0999')],
		cursadas: [...aprovadasBase(), cursada('CIC0999', 'APR')],
		destino: [240, 120],
		esperado: { origem: origemAvaliada(3, 3, []), destino: destinoEsperado(360, true) }
	},
	// CT2 - Destino a 0,1 h do mínimo, com horas complementares
	{
		id: 2,
		caso: 'Destino a 0,1 h do mínimo, com horas complementares',
		matriz: M1(),
		cursadas: aprovadaMAT0101(),
		destino: [200, 159.9, 100],
		esperado: { origem: origemAvaliada(1, 1, []), destino: destinoEsperado(359.9, false) }
	},
	// CT3 - Destino 0,1 h acima do mínimo, só com optativas
	{
		id: 3,
		caso: 'Destino 0,1 h acima do mínimo, só com optativas',
		matriz: M1(),
		cursadas: aprovadaMAT0101(),
		destino: [0, 360.1],
		esperado: { origem: origemAvaliada(1, 1, []), destino: destinoEsperado(360.1, true) }
	},
	// CT4 - Nada cursado e nenhuma hora
	{
		id: 4,
		caso: 'Nada cursado e nenhuma hora',
		matriz: M2(),
		cursadas: [],
		destino: [0, 0],
		esperado: {
			origem: {
				...origemAvaliada(2, 0, ['MAT0101', 'FIS0201']),
				codigosPendentes: expect.arrayContaining(['MAT0101', 'FIS0201'])
			},
			destino: destinoEsperado(0, false)
		}
	},
	// CT5 - Sem simulação do curso pretendido
	{
		id: 5,
		caso: 'Sem simulação do curso pretendido',
		matriz: M1(),
		cursadas: aprovadaMAT0101(),
		destino: null,
		esperado: null
	},
	// CT6 - Aluno sem matriz de origem informada
	{
		id: 6,
		caso: 'Aluno sem matriz de origem informada',
		matriz: [],
		matrizCurricular: '',
		cursadas: [],
		destino: [240, 160],
		esperado: { origem: naoAvaliavel, destino: destinoEsperado(400, true) }
	},
	// CT7 - Matriz de origem indisponível
	{
		id: 7,
		caso: 'Matriz de origem indisponível',
		matriz: 'indisponível',
		cursadas: aprovadaMAT0101(),
		destino: [200, 100],
		esperado: { origem: naoAvaliavel, destino: destinoEsperado(300, false) }
	},
	// CT8 - Matriz sem obrigatórias nos dois primeiros períodos
	{
		id: 8,
		caso: 'Matriz sem obrigatórias nos dois primeiros períodos',
		matriz: [],
		cursadas: aprovadaMAT0101(),
		destino: [240, 160],
		esperado: { origem: naoAvaliavel, destino: destinoEsperado(400, true) }
	},
	// CT9 - Disciplina sem período não entra
	{
		id: 9,
		caso: 'Disciplina sem período não entra',
		matriz: [...M1(), materia('CIC0001', 0, 0)],
		cursadas: aprovadaMAT0101(),
		destino: [240, 160],
		esperado: { origem: origemAvaliada(1, 1, []), destino: destinoEsperado(400, true) }
	},
	// CT10 - Disciplina do 3º período não entra
	{
		id: 10,
		caso: 'Disciplina do 3º período não entra',
		matriz: [...M1(), materia('CIC0301', 3, 0)],
		cursadas: aprovadaMAT0101(),
		destino: [240, 160],
		esperado: { origem: origemAvaliada(1, 1, []), destino: destinoEsperado(400, true) }
	},
	// CT11 - Optativa não entra
	{
		id: 11,
		caso: 'Optativa não entra',
		matriz: [...M1(), materia('CIC0401', 1, 1)],
		cursadas: aprovadaMAT0101(),
		destino: [240, 160],
		esperado: { origem: origemAvaliada(1, 1, []), destino: destinoEsperado(400, true) }
	},
	// CT12 - Uma obrigatória não cursada
	{
		id: 12,
		caso: 'Uma obrigatória não cursada',
		matriz: M3(),
		cursadas: aprovadasBase(),
		destino: [240, 160],
		esperado: pendenteCIC0202
	},
	// CT13 - Reprovação não conta
	{
		id: 13,
		caso: 'Reprovação não conta',
		matriz: M3(),
		cursadas: [...aprovadasBase(), cursada('CIC0202', 'REP', 'II')],
		destino: [240, 160],
		esperado: pendenteCIC0202
	},
	// CT14 - Disciplina em curso não conta
	{
		id: 14,
		caso: 'Disciplina em curso não conta',
		matriz: M3(),
		cursadas: [...aprovadasBase(), cursada('CIC0202', 'MATR')],
		destino: [240, 160],
		esperado: pendenteCIC0202
	},
	// CT15 - Carga horária negativa é rejeitada
	{
		id: 15,
		caso: 'Carga horária negativa é rejeitada',
		matriz: M1(),
		cursadas: aprovadaMAT0101(),
		destino: [-0.1, 0],
		esperado: 'erro',
		falhaEsperada: true
	}
];

describe('avaliarRequisitosMudancaCurso - caixa-preta', () => {
	beforeEach(() => {
		buscarMatriz.mockReset();
	});

	for (const c of CASOS_CAIXA_PRETA) {
		// Caso com defeito conhecido usa it.fails (o teste passa enquanto o método continuar errado)
		const teste = c.falhaEsperada ? it.fails : it;

		teste(`CT${c.id} - ${c.caso}`, async () => {
			if (c.matriz === 'indisponível') buscarMatriz.mockRejectedValue(new Error('falha de rede'));
			else buscarMatriz.mockResolvedValue(curso(c.matriz, c.equivalencias ?? []));

			const chamada = avaliarRequisitosMudancaCurso(
				historico(c.cursadas, c.matrizCurricular),
				c.destino && destino(c.destino[0], c.destino[1], c.destino[2])
			);

			if (c.esperado === 'erro') await expect(chamada).rejects.toThrow();
			else expect(await chamada).toEqual(c.esperado);
		});
	}
});

// ==================== CAIXA-BRANCA ====================
// Só os casos que a caixa-preta não cobriu

describe('avaliarRequisitosMudancaCurso - caixa-branca', () => {
	beforeEach(() => {
		buscarMatriz.mockReset();
	});

	it('CT16 - Soma 359,95 h é arredondada para 360 h e atende', async () => {
		buscarMatriz.mockResolvedValue(curso(M1()));

		const r = await avaliarRequisitosMudancaCurso(
			historico([cursada('MAT0101', 'APR')]),
			destino(200, 159.95)
		);

		expect(r?.destino).toEqual(destinoEsperado(360, true));
	});

	it('CT17 - Histórico sem o campo matrizCurricular não é avaliado', async () => {
		const dados = historico([cursada('MAT0101', 'APR')]);
		delete (dados as Partial<DadosFluxogramaUser>).matrizCurricular;

		const r = await avaliarRequisitosMudancaCurso(dados, D400());

		// Além de não avaliável, a origem vem com os contadores zerados
		expect(r).toEqual({
			origem: {
				podeAvaliar: false,
				obrigatoriosPeriodos12Total: 0,
				obrigatoriosConcluidos: 0,
				codigosPendentes: [],
				atendeIntegralizacaoOrigem: null
			},
			destino: destinoEsperado(400, true)
		});
		expect(buscarMatriz).not.toHaveBeenCalled();
	});

	it('CT18 - Matéria com nível não numérico fica fora do requisito', async () => {
		const semNivel = { ...materia('CIC0501', 1, 0), nivel: undefined as unknown as number };
		buscarMatriz.mockResolvedValue(curso([...M1(), semNivel]));

		const r = await avaliarRequisitosMudancaCurso(historico([cursada('MAT0101', 'APR')]), D400());

		expect(r).toEqual({ origem: origemAvaliada(1, 1, []), destino: destinoEsperado(400, true) });
	});

	it('CT19 - Matéria da matriz sem código é descartada', async () => {
		const semCodigo = { ...materia('', 1, 0), codigoMateria: undefined as unknown as string };
		buscarMatriz.mockResolvedValue(curso([...M1(), semCodigo]));

		const r = await avaliarRequisitosMudancaCurso(historico([cursada('MAT0101', 'APR')]), D400());

		expect(r).toEqual({ origem: origemAvaliada(1, 1, []), destino: destinoEsperado(400, true) });
	});

	it('CT20 - Matriz sem a lista de equivalências ainda é avaliada', async () => {
		const semEquivalencias: Partial<CursoModel> = curso(M2());
		delete semEquivalencias.equivalencias;
		buscarMatriz.mockResolvedValue(semEquivalencias as CursoModel);

		const r = await avaliarRequisitosMudancaCurso(historico([cursada('MAT0101', 'APR')]), D400());

		expect(r).toEqual({ origem: origemAvaliada(2, 1, ['FIS0201']), destino: destinoEsperado(400, true) });
	});

	it('CT21 - Equivalência E satisfeita só em parte não conta', async () => {
		buscarMatriz.mockResolvedValue(
			curso(M3(), [equivalencia('CIC0202', 'CIC0999 E CIC0998')])
		);

		const r = await avaliarRequisitosMudancaCurso(
			historico([...aprovadasBase(), cursada('CIC0999', 'CUMP')]),
			D400()
		);

		expect(r).toEqual(pendenteCIC0202);
	});
});
