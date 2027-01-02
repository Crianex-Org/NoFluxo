import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * PR7 (EPIC #394): as consultas de entrada do catálogo (listar cursos e matrizes, buscar por nome,
 * por código ou por texto do currículo) só devolvem linhas da universidade do aluno. Os dois
 * catálogos do teste têm um curso com o mesmo nome, uma matéria com o mesmo código e o mesmo texto
 * de currículo, o que a 20261125c permite.
 *
 * O cliente falso aplica `eq`, `in` e `like` como o PostgREST, e `maybeSingle` falha com mais de
 * uma linha; `or` e `ilike` não filtram.
 */
type Linha = Record<string, unknown>;
const tabelas: Record<string, Linha[]> = {};

function builder(tabela: string) {
	const filtros: Array<(l: Linha) => boolean> = [];
	let limite: number | null = null;
	const linhas = () => {
		const r = (tabelas[tabela] ?? []).filter((l) => filtros.every((f) => f(l)));
		return limite == null ? r : r.slice(0, limite);
	};
	const b: Record<string, unknown> = {
		select: () => b,
		eq: (col: string, v: unknown) => {
			filtros.push((l) => l[col] === v);
			return b;
		},
		in: (col: string, vs: unknown[]) => {
			filtros.push((l) => vs.includes(l[col]));
			return b;
		},
		like: (col: string, padrao: string) => {
			const re = new RegExp(
				'^' + padrao.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/%/g, '.*') + '$'
			);
			filtros.push((l) => re.test(String(l[col] ?? '')));
			return b;
		},
		or: () => b,
		ilike: () => b,
		order: () => b,
		limit: (n: number) => {
			limite = n;
			return b;
		},
		maybeSingle: async () => {
			const r = linhas();
			return r.length > 1
				? { data: null, error: { message: 'JSON object requested, multiple (or no) rows returned' } }
				: { data: r[0] ?? null, error: null };
		},
		then: (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) =>
			Promise.resolve({ data: linhas(), error: null }).then(res, rej)
	};
	return b;
}

vi.mock('$lib/supabase/client', () => ({
	createSupabaseBrowserClient: () => ({ from: (t: string) => builder(t) })
}));

const universidade = vi.hoisted(() => ({ atual: 'unb' as 'unb' | 'ufrn' }));
vi.mock('$lib/services/universidade-atual', () => ({
	universidadeDoCatalogo: async () => universidade.atual
}));

const { supabaseDataService } = await import('./supabase-data.service');
const { searchMaterias, getMateriasByCodigos } = await import('./materias.service');
const { searchTurmas } = await import('./turmas.service');

const UFRN_ES = 1000000003;

beforeEach(() => {
	universidade.atual = 'unb';
	tabelas['cursos'] = [
		{ id_curso: 6360, nome_curso: 'ENGENHARIA DE SOFTWARE', codigo_curso: '6360', universidade: 'unb' },
		{ id_curso: UFRN_ES, nome_curso: 'ENGENHARIA DE SOFTWARE', codigo_curso: '6360', universidade: 'ufrn' },
		{ id_curso: 1000000004, nome_curso: 'TECNOLOGIA DA INFORMAÇÃO', universidade: 'ufrn' }
	];
	tabelas['matrizes'] = [
		{ id_matriz: 2, id_curso: 6360, curriculo_completo: '6360/2 - 2024.1', versao: '2', ano_vigor: '2024.1', universidade: 'unb' },
		{ id_matriz: 9, id_curso: UFRN_ES, curriculo_completo: '6360/2 - 2024.1', versao: '03', ano_vigor: '2019.1', universidade: 'ufrn' }
	];
	tabelas['materias'] = [
		{ id_materia: 20, codigo_materia: 'MAT0025', nome_materia: 'CALCULO 1', carga_horaria: 60, universidade: 'unb' },
		{ id_materia: 40, codigo_materia: 'MAT0025', nome_materia: 'CALCULO I', carga_horaria: 90, universidade: 'ufrn' },
		{ id_materia: 41, codigo_materia: 'IMD0029', nome_materia: 'ESTRUTURAS DE DADOS', carga_horaria: 90, universidade: 'ufrn' }
	];
	tabelas['turmas'] = [
		{ id_turmas: 1, id_materia: 20, turma: '01', docente: 'FULANO', ano_periodo: '2026.1' },
		{ id_turmas: 2, id_materia: 40, turma: '01', docente: 'FULANO', ano_periodo: '2026.1' }
	];
});

describe('lista de cursos e matrizes', () => {
	it('getAllCursos devolve só os cursos da universidade do aluno, com cache separado por universidade', async () => {
		universidade.atual = 'ufrn';
		const ufrn = (await supabaseDataService.getAllCursos()) as Linha[];
		expect(ufrn.map((c) => c.id_curso).sort()).toEqual([UFRN_ES, 1000000004]);

		universidade.atual = 'unb';
		const unb = (await supabaseDataService.getAllCursos()) as Linha[];
		expect(unb.map((c) => c.id_curso)).toEqual([6360]);
	});

	it('getAllMatrizesWithCurso e getMatrizesResumoPorCurso só trazem matrizes da universidade', async () => {
		universidade.atual = 'ufrn';
		const index = (await supabaseDataService.getAllMatrizesWithCurso()) as Linha[];
		expect(index.map((m) => m.id_matriz)).toEqual([9]);
		const resumo = await supabaseDataService.getMatrizesResumoPorCurso();
		expect([...resumo.keys()]).toEqual([UFRN_ES]);
	});
});

describe('matriz pelo texto do currículo', () => {
	it('o mesmo texto nas duas universidades resolve para a matriz de quem pergunta', async () => {
		universidade.atual = 'ufrn';
		expect((await supabaseDataService.getMatrizByCurriculoCompleto('6360/2 - 2024.1'))?.idMatriz).toBe(9);
		universidade.atual = 'unb';
		expect((await supabaseDataService.getMatrizByCurriculoCompleto('6360/2 - 2024.1'))?.idMatriz).toBe(2);
	});

	it('o fallback "código/versão" da UnB não acha nada para o aluno da UFRN', async () => {
		universidade.atual = 'ufrn';
		expect(await supabaseDataService.getMatrizByCurriculoCompleto('6360/2')).toBeNull();
		universidade.atual = 'unb';
		expect((await supabaseDataService.getMatrizByCurriculoCompleto('6360/2'))?.idMatriz).toBe(2);
	});

	it('o fallback de getMatrizesByCurso pelo prefixo fica na universidade do próprio curso', async () => {
		// O curso da UFRN sem matriz pelo id cai no prefixo "6360/": não pode pegar a matriz da UnB.
		tabelas['matrizes'] = tabelas['matrizes'].filter((m) => m.universidade === 'unb');
		tabelas['matrizes'].push({ id_matriz: 10, id_curso: 77, curriculo_completo: '6360/9 - 2020.1', universidade: 'ufrn' });
		const matrizes = await supabaseDataService.getMatrizesByCurso(UFRN_ES);
		expect(matrizes.map((m) => m.idMatriz)).toEqual([10]);
	});
});

describe('matérias por código e por busca', () => {
	it('getMateriasByCode e getMateriasByCodigos resolvem o código no catálogo do aluno', async () => {
		universidade.atual = 'ufrn';
		const porCodigo = (await supabaseDataService.getMateriasByCode(['MAT0025'])) as Linha[];
		expect(porCodigo.map((m) => m.nome_materia)).toEqual(['CALCULO I']);
		expect((await getMateriasByCodigos(['mat0025'])).map((m) => m.idMateria)).toEqual([40]);
		universidade.atual = 'unb';
		expect((await getMateriasByCodigos(['MAT0025', 'IMD0029'])).map((m) => m.idMateria)).toEqual([20]);
	});

	it('searchMaterias não devolve matéria de outra universidade', async () => {
		universidade.atual = 'unb';
		expect((await searchMaterias('CALCULO')).map((m) => m.idMateria)).toEqual([20]);
	});

	it('searchTurmas descarta a turma achada pelo docente cuja matéria é de outra universidade', async () => {
		universidade.atual = 'ufrn';
		const turmas = await searchTurmas('FULANO', '2026.1');
		expect(turmas.map((t) => t.id_turmas)).toEqual([2]);
		expect(turmas[0]).toMatchObject({ codigoMateria: 'MAT0025', nomeMateria: 'CALCULO I' });
	});
});
