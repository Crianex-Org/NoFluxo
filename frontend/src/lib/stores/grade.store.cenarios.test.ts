/**
 * Os momentos do semestre em que o aluno abre o Montador (ver
 * `docs/montador-de-grade.md`, "Cenários de uso"):
 *
 * - S2/S3 — depois da matrícula (ou na extraordinária): completar em volta do que já tem;
 * - S4 — até 25% do semestre: simular trancar uma e pegar outra;
 * - S5 — meio do semestre, sem como pegar mais: ver a "Grade atual".
 *
 * S1 (férias, sem matrícula) é o caminho de sempre, coberto pelos outros testes do store.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { gradeStore, type MateriaGrade } from './grade.store.svelte';
import type { TurmaOferta } from '$lib/services/turmas.service';

function turmaOferta(id: number, vagasSobrando: number | null = null): TurmaOferta {
	return {
		id_turmas: id,
		id_materia: id,
		turma: 'A',
		docente: null,
		horario: null,
		local: null,
		ano_periodo: '2026.2',
		vagas_ofertadas: null,
		vagas_ocupadas: null,
		vagas_sobrando: vagasSobrando
	};
}

/** Uma turma por bit; `vagas[i]` é o `vagas_sobrando` da turma i (ausente = sem dado). */
function materia(
	codigo: string,
	creditos: number,
	bits: number[],
	baseId: number,
	vagas: Array<number | null> = []
): MateriaGrade {
	return {
		codigo,
		nome: codigo,
		creditos,
		idMateria: baseId,
		natureza: 'obrigatoria',
		turmas: bits.map((bit, i) => ({
			mask: 1n << BigInt(bit),
			turma: turmaOferta(baseId + i, vagas[i] ?? null)
		}))
	};
}

/** O que a rota faz ao abrir a tela: init → matrícula → turma real. */
function abrirComMatricula(pool: MateriaGrade[], reais: Record<string, number>): void {
	gradeStore.init(pool, { idUser: null, periodo: '2026.2' });
	gradeStore.definirCursandoAtual(Object.keys(reais));
	gradeStore.definirTurmasReais(reais);
}

describe('gradeStore — cenários do semestre', () => {
	beforeEach(() => {
		gradeStore.init([], { idUser: null, periodo: '2026.2' });
		gradeStore.setIncluirCursando(true);
		gradeStore.setSoTurmasComVaga(false);
	});

	describe('S2 — completar a matrícula', () => {
		it('as opções trazem a matrícula na turma real e a matéria nova em volta', () => {
			abrirComMatricula([materia('L', 4, [0], 1), materia('C', 4, [0, 1], 10)], { L: 1 });

			const opcoes = gradeStore.montarOpcoes({ limiteCreditos: 8 });
			const novas = gradeStore.popularOpcoes(opcoes);

			expect(novas).toBeGreaterThan(0);
			const opcao = gradeStore.grades.find((g) => g.origem === 'opcao-solver');
			expect(opcao?.selecao).toEqual({ L: 1, C: 11 });
			// A "Grade atual" fica intacta ao lado, para comparar.
			expect(gradeStore.grades[0]).toMatchObject({ nome: 'Grade atual', selecao: { L: 1 } });
		});
	});

	describe('mexer na grade que já existe', () => {
		it('opção gerada que foi editada não é substituída na próxima geração', () => {
			gradeStore.init([materia('A', 4, [0], 1), materia('B', 4, [16], 10)], {
				idUser: null,
				periodo: '2026.2'
			});
			gradeStore.popularOpcoes(gradeStore.montarOpcoes({ limiteCreditos: 8 }));
			const editada = gradeStore.grades.find((g) => g.origem === 'opcao-solver')!;
			gradeStore.selecionarCenario(editada.id);
			gradeStore.aplicarSelecao({ A: 1 });

			gradeStore.popularOpcoes(gradeStore.montarOpcoes({ limiteCreditos: 8 }));

			expect(gradeStore.grades.find((g) => g.id === editada.id)?.origem).toBe('usuario');
		});
	});

	describe('encaixar', () => {
		it('usa a primeira turma livre sem mexer no resto; sem vaga, diz com quem colide', () => {
			gradeStore.init(
				[materia('A', 4, [0], 1), materia('B', 2, [0, 1], 10), materia('C', 2, [0], 20)],
				{ idUser: null, periodo: '2026.2' }
			);
			gradeStore.aplicarSelecao({ A: 1 });

			expect(gradeStore.encaixar('B')).toEqual({ turma: 'A', colideCom: [] });
			expect(gradeStore.selecao.get('B')?.turma.id_turmas).toBe(11);
			expect(gradeStore.selecao.get('A')?.turma.id_turmas).toBe(1);
			expect(gradeStore.encaixar('C')).toEqual({ turma: null, colideCom: ['A'] });
		});
	});

	describe('S3 — extraordinária: só turma com vaga', () => {
		it('ligado, turma lotada sai da montagem; sem dado de vaga continua', () => {
			// C: turma 10 lotada, 11 sem dado. D: única turma lotada.
			abrirComMatricula(
				[materia('L', 4, [0], 1), materia('C', 4, [1, 2], 10, [0, null]), materia('D', 4, [3], 20, [0])],
				{ L: 1 }
			);
			gradeStore.setSoTurmasComVaga(true);

			gradeStore.montarAutomatico({ limiteCreditos: 12 });

			expect(gradeStore.turmaSelecionada('C')?.turma.id_turmas).toBe(11);
			expect(gradeStore.turmaSelecionada('D')).toBeUndefined();
			// A matrícula não depende de vaga: o aluno já está nela.
			expect(gradeStore.turmaSelecionada('L')?.turma.id_turmas).toBe(1);
		});

		it('desligado (padrão), vaga não filtra', () => {
			abrirComMatricula([materia('L', 4, [0], 1), materia('D', 4, [3], 20, [0])], { L: 1 });

			gradeStore.montarAutomatico({ limiteCreditos: 12 });

			expect(gradeStore.turmaSelecionada('D')?.turma.id_turmas).toBe(20);
		});
	});

	describe('S4 — simular trancamento', () => {
		it('a matéria trancada sai da grade e devolve horário e crédito', () => {
			// X só cabe no horário de L, e o limite só comporta uma das duas.
			abrirComMatricula([materia('L', 4, [0], 1), materia('X', 4, [0], 10)], { L: 1 });

			gradeStore.simularTrancamento('L');
			gradeStore.montarAutomatico({ limiteCreditos: 4 });

			expect(gradeStore.isTrancamentoSimulado('L')).toBe(true);
			expect(gradeStore.turmaSelecionada('L')).toBeUndefined();
			expect(gradeStore.turmaSelecionada('X')?.turma.id_turmas).toBe(10);
			// Continua sendo matéria que ele cursa, e continua na lista.
			expect(gradeStore.isCursandoAtual('L')).toBe(true);
			expect(gradeStore.hasMateria('L')).toBe(true);
		});

		it('vale só para a grade em que foi simulado', () => {
			abrirComMatricula([materia('L', 4, [0], 1), materia('X', 4, [0], 10)], { L: 1 });
			gradeStore.criarCenario('Teste');
			gradeStore.simularTrancamento('L');
			const teste = gradeStore.activeId;

			gradeStore.selecionarCenario(gradeStore.grades[0].id);
			gradeStore.montarAutomatico({ limiteCreditos: 4 });
			expect(gradeStore.isTrancamentoSimulado('L')).toBe(false);
			expect(gradeStore.turmaSelecionada('L')?.turma.id_turmas).toBe(1);

			gradeStore.selecionarCenario(teste);
			expect(gradeStore.isTrancamentoSimulado('L')).toBe(true);
		});

		it('desfazer devolve a turma real, travada', () => {
			abrirComMatricula([materia('L', 4, [0], 1), materia('C', 4, [1], 10)], { L: 1 });
			gradeStore.simularTrancamento('L');

			gradeStore.desfazerTrancamento('L');

			expect(gradeStore.isTrancamentoSimulado('L')).toBe(false);
			expect(gradeStore.turmaSelecionada('L')?.turma.id_turmas).toBe(1);
			expect(gradeStore.isTravada('L')).toBe(true);
		});

		it('o horário da trancada não pesa no que a semeadura considera ocupado', () => {
			abrirComMatricula([materia('L', 4, [0], 1)], { L: 1 });
			gradeStore.simularTrancamento('L');

			expect(gradeStore.orcamentoParaSemear()).toEqual({ mask: 0n, creditos: 0 });
			expect(gradeStore.trancamentosSimulados).toEqual(['L']);
		});
	});

	describe('S5 — meio do semestre, matrícula fechada', () => {
		it('gerar opções sem nada a acrescentar não cria aba nem sai da "Grade atual"', () => {
			// A matrícula enche o limite: o solver só devolve ela mesma.
			abrirComMatricula([materia('L', 4, [0], 1), materia('C', 4, [1], 10)], { L: 1 });
			const atual = gradeStore.activeId;

			const novas = gradeStore.popularOpcoes(gradeStore.montarOpcoes({ limiteCreditos: 4 }));

			expect(novas).toBe(0);
			expect(gradeStore.grades.map((g) => g.nome)).toEqual(['Grade atual']);
			expect(gradeStore.activeId).toBe(atual);
		});

		it('planejando o próximo semestre, a "Grade atual" existe mas não toma a tela', () => {
			gradeStore.init([materia('L', 4, [0], 1), materia('C', 4, [1], 10)], {
				idUser: null,
				periodo: '2026.2'
			});
			gradeStore.selecionarTurma('C', 10);
			const minha = gradeStore.activeId;
			gradeStore.setIncluirCursando(false);
			gradeStore.definirCursandoAtual(['L']);

			gradeStore.definirTurmasReais({ L: 1 });

			expect(gradeStore.grades.some((g) => g.nome === 'Grade atual')).toBe(true);
			expect(gradeStore.activeId).toBe(minha);
		});
	});
});
