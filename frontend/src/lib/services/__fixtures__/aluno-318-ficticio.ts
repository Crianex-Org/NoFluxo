/**
 * Fixture FICTÍCIO do chamado #318 ("analisador de grade sugere matérias erradas").
 *
 * Não é dado de aluno. O fixture original era extraído do banco e, por conter o
 * histórico de uma pessoa real, nunca foi versionado — o teste ficava pulado no CI.
 * Este arquivo recria só a ESTRUTURA do caso, com um aluno inventado:
 *
 * - os códigos citados no relato (FGA0238, FGA0240, FGA0314, FGA0211, FGA0170,
 *   FGA0060, FGA0137, IFD0171, CIC0197, CIC0090, EST0161) são mantidos, porque os
 *   testes falam deles; a relação entre eles é a descrita no chamado;
 * - os códigos `FIC****` não existem na UnB: só ocupam as matrículas em curso;
 * - nomes, horários, vagas, menções e ids são inventados.
 *
 * Não use este arquivo como fonte sobre a matriz 6360/1: é um recorte mínimo.
 */

const PERIODO = '2026.2';
const MATRIZ = '6360/1';
const ID_CURSO = 1;
const ID_USER = 318;

/** 0 = obrigatória, 1 = optativa (mesma convenção de `materias_por_curso`). */
type Natureza = 0 | 1;

interface MateriaDef {
	id: number;
	codigo: string;
	nome: string;
	nivel: number;
	natureza: Natureza;
	/** Pré-requisitos (todos exigidos). */
	exige?: string[];
	/** Horário da única turma no período; ausente = sem oferta. */
	horario?: string;
}

const NA_MATRIZ: MateriaDef[] = [
	// Já cursada com aprovação.
	{ id: 1, codigo: 'FGA0137', nome: 'Disciplina fictícia A', nivel: 1, natureza: 0 },
	// Em curso agora (16 créditos). FGA0238 não tem turma própria no período: a
	// oferta vem pela equivalente FGA0314, e o histórico lança a matrícula no
	// código da matriz.
	{ id: 2, codigo: 'FGA0238', nome: 'Testes de Software', nivel: 5, natureza: 0 },
	{
		id: 3,
		codigo: 'FIC0001',
		nome: 'Disciplina fictícia B',
		nivel: 4,
		natureza: 0,
		horario: '24T23'
	},
	{
		id: 4,
		codigo: 'FIC0002',
		nome: 'Disciplina fictícia C',
		nivel: 4,
		natureza: 0,
		horario: '35T23'
	},
	{
		id: 5,
		codigo: 'FIC0003',
		nome: 'Disciplina fictícia D',
		nivel: 4,
		natureza: 0,
		horario: '24T45'
	},
	// Pendentes com oferta: o que o montador deveria recomendar.
	{
		id: 6,
		codigo: 'IFD0171',
		nome: 'Disciplina fictícia E',
		nivel: 2,
		natureza: 0,
		horario: '24M12'
	},
	{
		id: 7,
		codigo: 'FGA0060',
		nome: 'Disciplina fictícia F',
		nivel: 2,
		natureza: 0,
		exige: ['FGA0137'],
		horario: '35M12'
	},
	{
		id: 8,
		codigo: 'FGA0211',
		nome: 'Disciplina fictícia G',
		nivel: 3,
		natureza: 0,
		exige: ['FGA0170'],
		horario: '24M34'
	},
	// Pré-requisito de FGA0211 que ele não cursou; sem turma no período.
	{ id: 9, codigo: 'FGA0170', nome: 'Disciplina fictícia H', nivel: 2, natureza: 0 },
	// Depende de FGA0238, que ele cursa agora: "em curso", não "pendente".
	{
		id: 10,
		codigo: 'FGA0240',
		nome: 'Gerência de Configuração',
		nivel: 7,
		natureza: 0,
		exige: ['FGA0238'],
		horario: '35M34'
	},
	// Optativa cujo pré-requisito (CIC0090) ele não tem de forma nenhuma.
	{
		id: 11,
		codigo: 'CIC0197',
		nome: 'Disciplina fictícia I',
		nivel: 0,
		natureza: 1,
		exige: ['CIC0090'],
		horario: '35T45'
	}
];

/** Fora da matriz: equivalentes, pré-requisito externo e a "forasteira" do plano. */
const FORA_DA_MATRIZ: MateriaDef[] = [
	{
		id: 101,
		codigo: 'FGA0314',
		nome: 'Testes de Software (código novo)',
		nivel: 0,
		natureza: 1,
		horario: '24M56'
	},
	{ id: 102, codigo: 'FGA0237', nome: 'Testes de Software (código antigo)', nivel: 0, natureza: 1 },
	{ id: 103, codigo: 'CIC0090', nome: 'Disciplina fictícia J', nivel: 0, natureza: 1 },
	{
		id: 104,
		codigo: 'EST0161',
		nome: 'Disciplina fictícia K',
		nivel: 0,
		natureza: 1,
		horario: '6M1234'
	}
];

const CARGA_HORARIA = 60;

function linhaMateria(m: MateriaDef) {
	return {
		id_materia: m.id,
		codigo_materia: m.codigo,
		nome_materia: m.nome,
		carga_horaria: CARGA_HORARIA
	};
}

function turmaDe(m: MateriaDef, indice: number) {
	return {
		id_turmas: 9000 + indice,
		id_materia: m.id,
		turma: '01',
		docente: 'DOCENTE FICTÍCIO',
		horario: m.horario,
		local: 'Sala fictícia',
		ano_periodo: PERIODO,
		vagas_ofertadas: 40,
		vagas_ocupadas: 10,
		vagas_sobrando: 30
	};
}

const todas = [...NA_MATRIZ, ...FORA_DA_MATRIZ];

const cursada = (codigo: string, status: 'APR' | 'MATR', anoPeriodo: string) => ({
	codigo,
	status,
	mencao: status === 'APR' ? 'MS' : '-',
	ano_periodo: anoPeriodo
});

export const fixtureAluno318 = {
	periodo: PERIODO,
	alunos: [
		{
			id_user: ID_USER,
			semestre_atual: 5,
			matriz: MATRIZ,
			nome_curso: 'ENGENHARIA DE SOFTWARE',
			dados_fluxograma: [
				[cursada('FGA0137', 'APR', '2025.1')],
				[
					cursada('FGA0238', 'MATR', PERIODO),
					cursada('FIC0001', 'MATR', PERIODO),
					cursada('FIC0002', 'MATR', PERIODO),
					cursada('FIC0003', 'MATR', PERIODO)
				]
			]
		}
	],
	courseDataPorMatriz: {
		[MATRIZ]: {
			curso: {
				id_curso: ID_CURSO,
				nome_curso: 'ENGENHARIA DE SOFTWARE',
				matriz_curricular: MATRIZ
			},
			materias: NA_MATRIZ.map((m) => ({
				id_materia: m.id,
				nivel: m.nivel,
				tipo_natureza: m.natureza,
				materias: linhaMateria(m)
			})),
			preRequisitos: NA_MATRIZ.filter((m) => m.exige?.length).map((m, i) => ({
				id_pre_requisito: 500 + i,
				id_materia: m.id,
				expressao_original: m.exige!.join(' E '),
				expressao_logica: { operador: 'E', condicoes: m.exige }
			})),
			coRequisitos: [],
			equivalenciasRaw: [
				{
					id_equivalencia: 700,
					id_curso: ID_CURSO,
					expressao_original: 'FGA0237 OU FGA0314',
					expressao_logica: { operador: 'OU', condicoes: ['FGA0237', 'FGA0314'] },
					materias: { codigo_materia: 'FGA0238', nome_materia: 'Testes de Software' }
				}
			]
		}
	},
	materiasPorCodigo: todas.map(linhaMateria),
	turmas: todas.filter((m) => m.horario).map(turmaDe),
	planoPorAluno: {
		[String(ID_USER)]: {
			plano: [
				{
					semestre: PERIODO,
					tipo: 'em_curso',
					materias: [{ codigo: 'FGA0238' }, { codigo: 'FIC0001' }]
				},
				{
					// O plano citava uma matéria de fora da matriz (EST0161): era ela que
					// entrava na lista como "matéria que nem é do meu curso".
					semestre: '2027.1',
					tipo: 'recomendado',
					materias: [{ codigo: 'FGA0240' }, { codigo: 'EST0161' }]
				}
			]
		}
	}
};
