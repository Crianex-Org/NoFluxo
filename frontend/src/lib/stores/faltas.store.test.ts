import { describe, it, expect, beforeEach, vi } from 'vitest';

/**
 * Store do Controle de Faltas: disciplinas MATR do histórico, turma real
 * casada com a oferta, calendário e persistência por usuário/período.
 */

const memoria = new Map<string, string>();
const localStorageFake = {
	getItem: (k: string) => (memoria.has(k) ? memoria.get(k)! : null),
	setItem: (k: string, v: string) => void memoria.set(k, String(v)),
	removeItem: (k: string) => void memoria.delete(k),
	clear: () => memoria.clear()
};

const h = vi.hoisted(() => ({
	user: null as unknown,
	materias: [] as unknown[],
	periodoAtivo: '2026.2' as string | null,
	datas: null as { inicio: string; fim: string } | null,
	construirFalha: false
}));

vi.mock('$lib/stores/auth', () => ({ authStore: { getUser: () => h.user } }));
vi.mock('$lib/stores/fluxograma.store.svelte', () => ({
	fluxogramaStore: {
		state: { courseData: { curriculoCompleto: 'X/2020' } },
		loadCourseDataByCurriculoCompleto: vi.fn(async () => undefined)
	}
}));
vi.mock('$lib/services/grade-pool.service', () => ({
	construirMateriasGrade: vi.fn(async () => {
		if (h.construirFalha) throw new Error('boom');
		return h.materias;
	})
}));
vi.mock('$lib/services/turmas.service', () => ({
	getPeriodoAtivo: vi.fn(async () => h.periodoAtivo),
	getDatasDoPeriodo: vi.fn(async () => h.datas)
}));

const { faltasStore, chaveFaltas, matriculasDoHistorico } = await import('./faltas.store.svelte');

const CHAVE = 'nofluxo:faltas:7:2026.2';

function mat(codigo: string, extra: Record<string, unknown> = {}) {
	return {
		codigoMateria: codigo,
		nomeMateria: `Nome ${codigo}`,
		status: 'MATR',
		creditos: 4,
		turma: '01',
		anoPeriodo: '2026.2',
		...extra
	};
}

function usuario(semestres: unknown[][], idUser = 7) {
	return { idUser, dadosFluxograma: { dadosFluxograma: semestres, matrizCurricular: 'X/2020' } };
}

function materiaGrade(codigo: string, turmas: Array<Record<string, unknown>>) {
	return {
		codigo,
		nome: `Oferta ${codigo}`,
		creditos: 4,
		turmas: turmas.map((t) => ({ turma: { id_turmas: 0, turma: '01', horario: null, docente: null, ...t } }))
	};
}

beforeEach(() => {
	memoria.clear();
	vi.stubGlobal('localStorage', localStorageFake);
	h.user = usuario([[mat('FGA0001')]]);
	h.materias = [materiaGrade('FGA0001', [{ id_turmas: 10, turma: '01', horario: '24M12' }])];
	h.periodoAtivo = '2026.2';
	h.datas = { inicio: '2026-08-10', fim: '2026-12-19' };
	h.construirFalha = false;
	faltasStore._reset();
});

describe('chaveFaltas / matriculasDoHistorico', () => {
	it('chave por usuário e período; null para entrada inválida', () => {
		expect(chaveFaltas(7, '2026.2')).toBe(CHAVE);
		expect(chaveFaltas(7, '2026-2')).toBeNull();
		expect(chaveFaltas(7, null)).toBeNull();
		expect(chaveFaltas(null, '2026.2')).toBeNull();
		expect(chaveFaltas(undefined, '2026.2')).toBeNull();
	});

	it('deduplica, normaliza código e ignora não MATR', () => {
		const dados = {
			dadosFluxograma: [
				[mat('fga0001'), mat('FGA0002', { status: 'APR' })],
				[mat('FGA0001', { nomeMateria: 'Outro' }), mat('FGA0003', { codigoMateria: '  ' })]
			]
		};
		const r = matriculasDoHistorico(dados as never);
		expect(r.map((m) => m.codigo)).toEqual(['FGA0001']);
		expect(r[0].nome).toBe('Nome fga0001');
	});

	it('aceita dados nulos', () => {
		expect(matriculasDoHistorico(null)).toEqual([]);
	});
});

describe('carregar', () => {
	it('sem usuário/histórico -> sem-historico', async () => {
		h.user = { idUser: 7, dadosFluxograma: null };
		await faltasStore.carregar();
		expect(faltasStore.estado).toBe('sem-historico');
	});

	it('histórico sem MATR -> sem-matricula', async () => {
		h.user = usuario([[mat('FGA0001', { status: 'APR' })]]);
		await faltasStore.carregar();
		expect(faltasStore.estado).toBe('sem-matricula');
	});

	it('monta disciplina com nome, créditos, carga e turma real', async () => {
		await faltasStore.carregar();
		expect(faltasStore.estado).toBe('ok');
		expect(faltasStore.periodo).toBe('2026.2');
		expect(faltasStore.periodoLetivo).toEqual(h.datas);
		const [d] = faltasStore.disciplinas;
		expect(d.nome).toBe('Oferta FGA0001');
		expect(d.creditos).toBe(4);
		expect(d.cargaHoraria).toBe(60);
		expect(d.idTurmaReal).toBe(10);
		expect(d.horario).toBe('24M12');
		expect(d.origemHorario).toBe('turma-real');
		expect(d.aulasPorDia).toEqual({ '2': 2, '4': 2 });
		expect(d.situacao.limite).toBe(15);
	});

	it('sem oferta usa dados do histórico e fica sem horário', async () => {
		h.materias = [];
		await faltasStore.carregar();
		const [d] = faltasStore.disciplinas;
		expect(d.nome).toBe('Nome FGA0001');
		expect(d.cargaHoraria).toBe(60);
		expect(d.idTurmaReal).toBeNull();
		expect(d.horario).toBeNull();
		expect(d.origemHorario).toBeNull();
	});

	it('só casa a turma real com a turma do histórico', async () => {
		h.user = usuario([[mat('FGA0001', { turma: '2' })]]);
		h.materias = [
			materiaGrade('FGA0001', [
				{ id_turmas: 10, turma: '01', horario: '24M12' },
				{ id_turmas: 11, turma: '02', horario: '35T23' }
			])
		];
		await faltasStore.carregar();
		expect(faltasStore.disciplinas[0].idTurmaReal).toBe(11);
		expect(faltasStore.disciplinas[0].horario).toBe('35T23');
	});

	it('falha ao montar a oferta não derruba (cai no histórico)', async () => {
		h.construirFalha = true;
		await faltasStore.carregar();
		expect(faltasStore.estado).toBe('ok');
		expect(faltasStore.disciplinas[0].idTurmaReal).toBeNull();
	});

	it('sem período ativo usa o período do histórico', async () => {
		h.periodoAtivo = null;
		await faltasStore.carregar();
		expect(faltasStore.periodo).toBe('2026.2');
		expect(faltasStore.periodoHistorico).toBe('2026.2');
	});
});

describe('precedência do horário', () => {
	beforeEach(async () => {
		h.materias = [
			materiaGrade('FGA0001', [
				{ id_turmas: 10, turma: '01', horario: '24M12' },
				{ id_turmas: 11, turma: '02', horario: '35T23' }
			])
		];
		await faltasStore.carregar();
	});

	it('manual > turma escolhida > turma real', () => {
		expect(faltasStore.disciplinas[0].origemHorario).toBe('turma-real');
		faltasStore.escolherTurma('FGA0001', 11);
		expect(faltasStore.disciplinas[0].origemHorario).toBe('turma-escolhida');
		expect(faltasStore.disciplinas[0].horario).toBe('35T23');
		faltasStore.definirHorarioManual('FGA0001', ' 6m12 ');
		expect(faltasStore.disciplinas[0].origemHorario).toBe('manual');
		expect(faltasStore.disciplinas[0].horario).toBe('6M12');
	});

	it('horário manual inválido é ignorado; escolherTurma limpa o manual', () => {
		faltasStore.definirHorarioManual('FGA0001', 'lixo');
		expect(faltasStore.disciplinas[0].origemHorario).toBe('turma-real');
		faltasStore.definirHorarioManual('FGA0001', '6M12');
		faltasStore.escolherTurma('FGA0001', null);
		expect(faltasStore.disciplinas[0].salvos.horarioManual).toBeNull();
		expect(faltasStore.disciplinas[0].horario).toBe('24M12');
	});
});

describe('registros e persistência', () => {
	beforeEach(async () => {
		await faltasStore.carregar();
	});

	const regs = () => faltasStore.disciplinas[0].salvos.registros;

	it('registrar atualiza a situação, ordena por data e grava', () => {
		faltasStore.registrar('FGA0001', '2026-09-09', 2, '  consulta  ');
		faltasStore.registrar('FGA0001', '2026-09-02', 2);
		expect(regs().map((r) => r.data)).toEqual(['2026-09-02', '2026-09-09']);
		expect(regs()[1].obs).toBe('consulta');
		expect(faltasStore.disciplinas[0].situacao.faltas).toBe(4);
		const salvo = JSON.parse(memoria.get(CHAVE)!);
		expect(salvo.disciplinas.FGA0001.registros).toHaveLength(2);
	});

	it('desfazer do registrar remove só aquele registro', () => {
		faltasStore.registrar('FGA0001', '2026-09-02', 2);
		const desfazer = faltasStore.registrar('FGA0001', '2026-09-09', 2);
		desfazer();
		expect(regs().map((r) => r.data)).toEqual(['2026-09-02']);
	});

	it('editar muda aulas/data e reordena', () => {
		faltasStore.registrar('FGA0001', '2026-09-02', 2);
		faltasStore.registrar('FGA0001', '2026-09-09', 2);
		faltasStore.editar('FGA0001', regs()[0].id, { data: '2026-09-20', aulas: 1 });
		expect(regs().map((r) => [r.data, r.aulas])).toEqual([
			['2026-09-09', 2],
			['2026-09-20', 1]
		]);
		expect(faltasStore.disciplinas[0].situacao.faltas).toBe(3);
	});

	it('remover sem id tira o mais recente e desfazer devolve', () => {
		faltasStore.registrar('FGA0001', '2026-09-02', 2);
		faltasStore.registrar('FGA0001', '2026-09-09', 2);
		const r = faltasStore.remover('FGA0001')!;
		expect(r.removido.data).toBe('2026-09-09');
		expect(regs()).toHaveLength(1);
		r.desfazer();
		expect(regs().map((x) => x.data)).toEqual(['2026-09-02', '2026-09-09']);
	});

	it('remover por id e remover inexistente', () => {
		faltasStore.registrar('FGA0001', '2026-09-02', 2);
		expect(faltasStore.remover('FGA0001', 'nao-existe')).toBeNull();
		expect(faltasStore.remover('FGA9999')).toBeNull();
		const id = regs()[0].id;
		expect(faltasStore.remover('FGA0001', id)?.removido.id).toBe(id);
		expect(regs()).toEqual([]);
	});

	it('dados voltam após _reset + carregar', async () => {
		faltasStore.registrar('FGA0001', '2026-09-02', 2);
		faltasStore.escolherTurma('FGA0001', 10);
		faltasStore.definirHorarioManual('FGA0001', '6M12');
		faltasStore._reset();
		expect(faltasStore.disciplinas).toEqual([]);
		await faltasStore.carregar();
		const d = faltasStore.disciplinas[0];
		expect(d.salvos.registros.map((r) => r.data)).toEqual(['2026-09-02']);
		expect(d.salvos.idTurma).toBe(10);
		expect(d.salvos.horarioManual).toBe('6M12');
	});

	it('usuários diferentes não compartilham registros', async () => {
		faltasStore.registrar('FGA0001', '2026-09-02', 2);
		h.user = usuario([[mat('FGA0001')]], 8);
		faltasStore._reset();
		await faltasStore.carregar();
		expect(faltasStore.disciplinas[0].salvos.registros).toEqual([]);
	});

	it('emAtencao e selecionar', () => {
		expect(faltasStore.emAtencao).toBe(0);
		faltasStore.registrar('FGA0001', '2026-09-02', 14);
		expect(faltasStore.emAtencao).toBe(1);
		faltasStore.selecionar('FGA0001');
		expect(faltasStore.selecionada?.codigo).toBe('FGA0001');
		faltasStore.selecionar('XXX');
		expect(faltasStore.selecionada).toBeNull();
	});
});

describe('localStorage corrompido', () => {
	it('JSON inválido é ignorado', async () => {
		memoria.set(CHAVE, '{nao e json');
		await faltasStore.carregar();
		expect(faltasStore.estado).toBe('ok');
		expect(faltasStore.disciplinas[0].salvos.registros).toEqual([]);
	});

	it('formato inesperado é ignorado e registros inválidos são filtrados', async () => {
		memoria.set(CHAVE, JSON.stringify({ disciplinas: 'x' }));
		await faltasStore.carregar();
		expect(faltasStore.disciplinas[0].salvos.registros).toEqual([]);

		memoria.set(
			CHAVE,
			JSON.stringify({
				v: 1,
				disciplinas: {
					FGA0001: {
						registros: [
							{ id: 'a', data: '2026-09-02', aulas: 2 },
							{ id: 'b', data: '02/09/2026', aulas: 2 },
							{ id: 'c', data: '2026-09-03', aulas: 0 },
							{ id: 'd', data: '2026-09-04', aulas: 1.5 },
							null
						],
						idTurma: 'x'
					},
					FGA0002: null
				}
			})
		);
		faltasStore._reset();
		await faltasStore.carregar();
		const s = faltasStore.disciplinas[0].salvos;
		expect(s.registros.map((r) => r.id)).toEqual(['a']);
		expect(s.idTurma).toBeNull();
	});
});

describe('reset no início de carregar e salvaNoNavegador', () => {
	it('recarregar sem matrícula limpa disciplinas e período do carregamento anterior', async () => {
		await faltasStore.carregar();
		faltasStore.registrar('FGA0001', '2026-09-02', 2);
		expect(faltasStore.disciplinas).toHaveLength(1);
		expect(faltasStore.salvaNoNavegador).toBe(true);

		h.user = usuario([[mat('FGA0001', { status: 'APR' })]]);
		await faltasStore.carregar();
		expect(faltasStore.estado).toBe('sem-matricula');
		expect(faltasStore.disciplinas).toEqual([]);
		expect(faltasStore.periodo).toBeNull();
		expect(faltasStore.periodoLetivo).toBeNull();
		expect(faltasStore.salvaNoNavegador).toBe(false);
	});

	it('troca de conta não herda registros nem a chave do usuário anterior', async () => {
		await faltasStore.carregar();
		faltasStore.registrar('FGA0001', '2026-09-02', 2);
		h.user = { idUser: 8, dadosFluxograma: null };
		await faltasStore.carregar();
		expect(faltasStore.estado).toBe('sem-historico');
		expect(faltasStore.disciplinas).toEqual([]);
		expect(faltasStore.salvaNoNavegador).toBe(false);
	});

	it('salvaNoNavegador é true com período válido', async () => {
		await faltasStore.carregar();
		expect(faltasStore.salvaNoNavegador).toBe(true);
	});

	it('salvaNoNavegador é false com período inválido e nada é gravado', async () => {
		h.periodoAtivo = 'invalido';
		await faltasStore.carregar();
		expect(faltasStore.estado).toBe('ok');
		expect(faltasStore.salvaNoNavegador).toBe(false);
		faltasStore.registrar('FGA0001', '2026-09-02', 2);
		expect(faltasStore.disciplinas[0].salvos.registros).toHaveLength(1);
		expect(memoria.size).toBe(0);
	});

	it('chamada atropelada: só o último carregar vale', async () => {
		const primeira = faltasStore.carregar();
		h.user = usuario([[mat('FGA0001', { status: 'APR' })]]);
		const segunda = faltasStore.carregar();
		await Promise.all([primeira, segunda]);
		expect(faltasStore.estado).toBe('sem-matricula');
		expect(faltasStore.disciplinas).toEqual([]);
	});

	it('atualizarHoje mantém hoje no formato ISO', async () => {
		await faltasStore.carregar();
		faltasStore.atualizarHoje();
		expect(faltasStore.hoje).toMatch(/^\d{4}-\d{2}-\d{2}$/);
	});
});
