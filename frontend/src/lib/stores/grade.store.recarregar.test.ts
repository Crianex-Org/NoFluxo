/**
 * Recarregar a página do Montador não pode desfazer o que o aluno decidiu.
 *
 * - #462: a turma escolhida à mão trava a matéria ("Montar grade" não troca), e a
 *   trava sumia no reload porque não era salva.
 * - #465: com "Sem as cursando", o carregamento punha a matéria em curso de volta
 *   na grade, na turma da matrícula, e o total passava do limite.
 *
 * "Recarregar" aqui é o que a rota faz: `init` lendo o que ficou salvo, depois a
 * matrícula (`definirCursandoAtual`) e a turma real (`definirTurmasReais`).
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';

vi.mock('$lib/services/grade-estado.service', async (orig) => ({
	...(await orig<typeof import('$lib/services/grade-estado.service')>()),
	agendarEnvio: vi.fn()
}));

import { gradeStore, type MateriaGrade } from './grade.store.svelte';
import { cenariosKey, normalizar } from '$lib/services/grade-estado.service';
import type { TurmaOferta } from '$lib/services/turmas.service';

const USER = 7;
const PERIODO = '2026.2';
const CTX = { idUser: USER, periodo: PERIODO };

function turmaOferta(id: number): TurmaOferta {
	return {
		id_turmas: id,
		id_materia: id,
		turma: 'A',
		docente: null,
		horario: null,
		local: null,
		ano_periodo: PERIODO,
		vagas_ofertadas: null,
		vagas_ocupadas: null,
		vagas_sobrando: null
	};
}

/** Uma turma por bit de horário; os ids começam em `baseId`. */
function materia(codigo: string, bits: number[], baseId: number, creditos = 4): MateriaGrade {
	return {
		codigo,
		nome: codigo,
		creditos,
		idMateria: baseId,
		natureza: 'obrigatoria',
		turmas: bits.map((bit, i) => ({ mask: 1n << BigInt(bit), turma: turmaOferta(baseId + i) }))
	};
}

const salvo = () => JSON.parse(localStorage.getItem(cenariosKey(USER, PERIODO)!) ?? '{}');

beforeEach(() => {
	const mem = new Map<string, string>();
	vi.stubGlobal('localStorage', {
		getItem: (k: string) => mem.get(k) ?? null,
		setItem: (k: string, v: string) => void mem.set(k, v),
		removeItem: (k: string) => void mem.delete(k),
		key: (i: number) => [...mem.keys()][i] ?? null,
		get length() {
			return mem.size;
		}
	});
});

describe('#462 — a trava manual sobrevive ao recarregar', () => {
	// FGA0078 tem duas turmas; a 11 (bit 1) é a que o aluno escolhe à mão.
	const pool = () => [materia('FGA0078', [0, 1], 10), materia('FGA0060', [2], 20)];

	it('turma escolhida à mão continua travada depois do reload', () => {
		gradeStore.init(pool(), CTX);
		gradeStore.selecionarTurma('FGA0078', 11);
		expect(gradeStore.isTravada('FGA0078')).toBe(true);

		gradeStore.init(pool(), CTX);

		expect(gradeStore.turmaSelecionada('FGA0078')?.turma.id_turmas).toBe(11);
		expect(gradeStore.isTravada('FGA0078')).toBe(true);
	});

	it('depois do reload, "Montar grade" não troca a turma travada', () => {
		gradeStore.init(pool(), CTX);
		gradeStore.selecionarTurma('FGA0078', 11);

		gradeStore.init(pool(), CTX);
		gradeStore.montarAutomatico({ limiteCreditos: 24 });

		expect(gradeStore.turmaSelecionada('FGA0078')?.turma.id_turmas).toBe(11);
	});

	it('"Destravar" também é lembrado no reload', () => {
		gradeStore.init(pool(), CTX);
		gradeStore.selecionarTurma('FGA0078', 11);
		gradeStore.destravar('FGA0078');

		gradeStore.init(pool(), CTX);

		expect(gradeStore.turmaSelecionada('FGA0078')?.turma.id_turmas).toBe(11);
		expect(gradeStore.isTravada('FGA0078')).toBe(false);
	});

	it('tirar a turma ou limpar a grade não deixa trava salva', () => {
		gradeStore.init(pool(), CTX);
		gradeStore.selecionarTurma('FGA0078', 11);
		gradeStore.selecionarTurma('FGA0060', 20);

		gradeStore.removerTurma('FGA0078');
		expect(salvo().travadas).toEqual(['FGA0060']);

		gradeStore.limpar();
		expect(salvo().travadas).toEqual([]);
	});

	it('trava de matéria que saiu da oferta não volta', () => {
		gradeStore.init(pool(), CTX);
		gradeStore.selecionarTurma('FGA0078', 11);

		// No carregamento seguinte a FGA0078 não tem mais a turma 11.
		gradeStore.init([materia('FGA0078', [0], 10), materia('FGA0060', [2], 20)], CTX);

		expect(gradeStore.turmaSelecionada('FGA0078')).toBeUndefined();
		expect(gradeStore.isTravada('FGA0078')).toBe(false);
	});

	it('cache salvo antes de a trava existir abre sem trava e sem erro', () => {
		gradeStore.init(pool(), CTX);
		gradeStore.selecionarTurma('FGA0078', 11);
		const { travadas: _omit, ...antigo } = salvo();
		localStorage.setItem(cenariosKey(USER, PERIODO)!, JSON.stringify(antigo));

		gradeStore.init(pool(), CTX);

		expect(gradeStore.turmaSelecionada('FGA0078')?.turma.id_turmas).toBe(11);
		expect(gradeStore.isTravada('FGA0078')).toBe(false);
	});

	it('o estado que vai para o servidor leva as travas', () => {
		const base = {
			grades: [{ id: 'a', nome: 'Grade 1', selecao: { FGA0078: 11 }, origem: 'usuario' as const }],
			activeId: 'a',
			pool: ['FGA0078'],
			prioritarias: [],
			turnos: ['M' as const, 'T' as const, 'N' as const],
			dispensadas: [],
			incluirCursando: true
		};
		expect(normalizar({ ...base, travadas: [' fga0078 ', 'x'] }).travadas).toEqual(['FGA0078']);
		// Linha gravada antes do campo existir.
		expect(normalizar(base as never).travadas).toEqual([]);
	});
});

describe('#465 — "Sem as cursando" continua valendo depois do reload', () => {
	// FGA0060 é a matéria em curso (turma real 20); as outras foram montadas.
	const pool = () => [
		materia('FGA0060', [0], 20),
		materia('FGA0078', [1], 10),
		materia('FGA0137', [2], 30)
	];

	/** O que a rota faz ao abrir a tela. */
	function abrir(): void {
		gradeStore.init(pool(), CTX);
		gradeStore.definirCursandoAtual(['FGA0060']);
		gradeStore.definirTurmasReais({ FGA0060: 20 });
	}

	it('recarregar não põe a matéria em curso na grade montada', () => {
		abrir();
		gradeStore.setIncluirCursando(false);
		gradeStore.criarCenario('Próximo');
		gradeStore.montarAutomatico({ limiteCreditos: 8 });
		const antes = [...gradeStore.selecao.keys()].sort();
		expect(antes).toEqual(['FGA0078', 'FGA0137']);

		abrir();

		expect(gradeStore.incluirCursando).toBe(false);
		expect([...gradeStore.selecao.keys()].sort()).toEqual(antes);
		expect(gradeStore.creditosSelecionados).toBeLessThanOrEqual(8);
	});

	it('com "Incluindo cursando", a turma real continua pré-selecionada e travada', () => {
		abrir();

		expect(gradeStore.incluirCursando).toBe(true);
		expect(gradeStore.turmaSelecionada('FGA0060')?.turma.id_turmas).toBe(20);
		expect(gradeStore.isTravada('FGA0060')).toBe(true);
	});

	it('a "Grade atual" continua guardando a matrícula, numa aba ao lado', () => {
		abrir();
		gradeStore.setIncluirCursando(false);
		gradeStore.criarCenario('Próximo');
		gradeStore.montarAutomatico({ limiteCreditos: 8 });

		abrir();

		const atual = (salvo().grades as Array<{ nome: string; selecao: unknown }>).find(
			(g) => g.nome === 'Grade atual'
		);
		expect(atual?.selecao).toEqual({ FGA0060: 20 });
	});
});
