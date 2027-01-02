import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { IntegralizacaoResult, MatrizModel } from '$lib/types/matriz';
import type { DadosFluxogramaUser } from '$lib/types/user';
import type { CursoModel } from '$lib/types/curso';

const mocks = vi.hoisted(() => ({
	curso: vi.fn(),
	matriz: vi.fn(),
	grade: vi.fn()
}));
vi.mock('$lib/services/fluxograma.service', () => ({
	fluxogramaService: { getCourseDataByCurriculoCompleto: mocks.curso }
}));
vi.mock('$lib/services/supabase-data.service', () => ({
	supabaseDataService: { getMatrizByCurriculoCompleto: mocks.matriz, getGradeByMatriz: mocks.grade }
}));

import { avaliarRequisitosMudancaCurso } from './mudanca-curso-requisitos.service';

const dados: DadosFluxogramaUser = {
	nomeCurso: 'Origem',
	ira: 4,
	matricula: '000',
	horasIntegralizadas: 0,
	suspensoes: [],
	anoAtual: '2026.2',
	matrizCurricular: 'ORIGEM',
	semestreAtual: 5,
	dadosFluxograma: [[{ codigoMateria: 'OBR001', status: 'APR', mencao: 'SS', professor: '' }]]
};
const matriz: MatrizModel = {
	idMatriz: 1,
	idCurso: 1,
	curriculoCompleto: 'ORIGEM',
	versao: '1',
	anoVigor: null,
	chObrigatoriaExigida: 700,
	chOptativaExigida: 200,
	chComplementarExigida: 100,
	chTotalExigida: 1000,
	formatura: { minimo: 8, medio: 8, maximo: 12 }
};
const curso: CursoModel = {
	nomeCurso: 'Origem',
	matrizCurricular: 'ORIGEM',
	idCurso: 1,
	totalCreditos: null,
	classificacao: '',
	tipoCurso: 'graduacao',
	semestres: 8,
	equivalencias: [],
	preRequisitos: [],
	coRequisitos: [],
	materias: [
		{
			idMateria: 1,
			codigoMateria: 'OBR001',
			nomeMateria: 'Obrigatória',
			nivel: 1,
			creditos: 4,
			ementa: ''
		}
	]
};
const destino: IntegralizacaoResult = {
	curriculoCompleto: 'DESTINO',
	idMatriz: 2,
	idCurso: 2,
	exigido: { chObrigatoria: 1500, chOptativa: 300, chComplementar: 200, chTotal: 2000 },
	realizado: { chObrigatoria: 360, chOptativa: 0, chComplementar: 0, chTotal: 360 },
	faltam: { chObrigatoria: 1140, chOptativa: 300, chComplementar: 200, chTotal: 1640 },
	codigosObrigatorios: [],
	codigosConcluidos: [],
	pctObrigatoria: 24,
	pctOptativa: 0,
	pctComplementar: 0,
	pctTotal: 18
};

beforeEach(() => {
	vi.resetAllMocks();
	mocks.curso.mockResolvedValue(curso);
	mocks.matriz.mockResolvedValue(matriz);
	mocks.grade.mockResolvedValue([
		{ codigoMateria: 'OBR001', cargaHoraria: 60, categoria: 'obrigatoria' }
	]);
});

describe('requisitos de mudança de curso — dados da origem', () => {
	it('busca a integralização de origem usando a CH do PDF, sem usar a simulação do destino', async () => {
		const result = await avaliarRequisitosMudancaCurso(dados, destino, undefined, {
			obrigatoria: 500,
			optativa: 100,
			complementar: 50,
			total: 650
		});
		expect(mocks.matriz).toHaveBeenCalledWith('ORIGEM');
		expect(result?.origem.percentualCargaConcluida).toBe(65);
		expect(result?.origem.ultrapassou75PorcentoCarga).toBe(false);
		expect(result?.origem).toMatchObject({
			semestresCursados: 5,
			prazoMaximoSemestres: 12,
			ultrapassou50PorcentoTempo: false
		});
	});

	it('recalcula as concluídas na grade de origem quando não há CH do PDF', async () => {
		const result = await avaliarRequisitosMudancaCurso(dados, destino);
		expect(result?.origem.percentualCargaConcluida).toBe(6);
		expect(result?.origem.obrigatoriosConcluidos).toBe(1);
	});

	it.each([
		[749.99, false],
		[750, true],
		[751, true]
	])('compara o limite de 75%% sem arredondar antes (%s h)', async (horas, impeditivo) => {
		const origem: IntegralizacaoResult = {
			...destino,
			curriculoCompleto: 'ORIGEM',
			exigido: { chObrigatoria: 700, chOptativa: 200, chComplementar: 100, chTotal: 1000 },
			realizado: { chObrigatoria: horas - 100, chOptativa: 100, chComplementar: 0, chTotal: horas }
		};
		const result = await avaliarRequisitosMudancaCurso(dados, destino, origem);
		expect(mocks.grade).not.toHaveBeenCalled();
		expect(result?.origem.ultrapassou75PorcentoCarga).toBe(impeditivo);
	});

	it('limita as optativas e complementares ao exigido', async () => {
		const result = await avaliarRequisitosMudancaCurso(dados, destino, undefined, {
			obrigatoria: 400,
			optativa: 1000,
			complementar: 1000,
			total: 2400
		});
		expect(result?.origem.percentualCargaConcluida).toBe(70);
		expect(result?.origem.ultrapassou75PorcentoCarga).toBe(false);
	});

	it('identifica exatamente 50% do prazo máximo e prioriza os semestres cursados explícitos', async () => {
		const result = await avaliarRequisitosMudancaCurso({ ...dados, semestresCursados: 6 }, destino);
		expect(result?.origem).toMatchObject({
			semestresCursados: 6,
			prazoMaximoSemestres: 12,
			ultrapassou50PorcentoTempo: true
		});
	});

	it('não confunde o número de semestres da grade com o prazo máximo ausente', async () => {
		mocks.matriz.mockResolvedValue({ ...matriz, formatura: null });
		const result = await avaliarRequisitosMudancaCurso(dados, destino);
		expect(result?.origem.ultrapassou50PorcentoTempo).toBeNull();
		expect(result?.origem.percentualCargaConcluida).toBe(6);
	});

	it('não usa o número de colunas do fluxograma quando os semestres cursados não são conhecidos', async () => {
		const result = await avaliarRequisitosMudancaCurso({ ...dados, semestreAtual: 0 }, destino);
		expect(result?.origem.semestresCursados).toBeNull();
		expect(result?.origem.ultrapassou50PorcentoTempo).toBeNull();
	});

	it('mantém CH e prazo verificáveis quando a grade não tem obrigatórias nos períodos 1 e 2', async () => {
		mocks.curso.mockResolvedValue({ ...curso, materias: [] });
		const result = await avaliarRequisitosMudancaCurso(dados, destino);
		expect(result?.origem).toMatchObject({
			podeAvaliar: false,
			percentualCargaConcluida: 6,
			ultrapassou50PorcentoTempo: false
		});
		expect(result?.origem.atendeIntegralizacaoOrigem).toBeNull();
	});

	it('preserva prazo e disciplinas quando a integralização falha', async () => {
		mocks.grade.mockRejectedValue(new Error('Sem acesso à CH'));
		const result = await avaliarRequisitosMudancaCurso(dados, destino);
		expect(result?.origem).toMatchObject({
			podeAvaliar: true,
			percentualCargaConcluida: null,
			ultrapassou50PorcentoTempo: false
		});
	});

	it('preserva CH do PDF e prazo mesmo quando a busca da grade falha', async () => {
		mocks.curso.mockRejectedValue(new Error('Grade indisponível'));
		const result = await avaliarRequisitosMudancaCurso(dados, destino, undefined, {
			obrigatoria: 500,
			optativa: 100,
			complementar: 0,
			total: 600
		});
		expect(result?.origem).toMatchObject({
			podeAvaliar: false,
			percentualCargaConcluida: 60,
			ultrapassou50PorcentoTempo: false
		});
	});
});
