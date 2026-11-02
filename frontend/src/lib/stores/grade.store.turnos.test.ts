/**
 * Issue #336 — "excluir noturno" no Montador.
 *
 * O bloqueio de turno MORA no store (`turnosPermitidos`, ligado pelos botões
 * M/T/N da tela e pelo chat), mas quem o APLICA é o solver: `autoMontarGrade`
 * recebe os turnos permitidos e descarta sozinho as turmas fora deles. O dublê
 * abaixo embrulha o solver real só para observar com que turnos o store o chama.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { gradeStore, type MateriaGrade } from './grade.store.svelte';
import { autoMontarGrade, slotMaskFromHorario } from '$lib/utils/horario-slots';

vi.mock('$lib/utils/horario-slots', async (importOriginal) => {
	const original = await importOriginal<typeof import('$lib/utils/horario-slots')>();
	return { ...original, autoMontarGrade: vi.fn(original.autoMontarGrade) };
});

/** Matéria com uma turma por horário informado, na ordem dada. */
function materia(codigo: string, horarios: string[]): MateriaGrade {
	const base = Number(codigo.replace(/\D/g, '')) * 100;
	return {
		codigo,
		nome: codigo,
		creditos: 4,
		idMateria: base,
		turmas: horarios.map((h, i) => ({
			mask: slotMaskFromHorario(h),
			turma: { id_turmas: base + i, horario: h, turma: String(i + 1) } as never
		}))
	};
}

describe('gradeStore — turno bloqueado no estado', () => {
	beforeEach(() => {
		gradeStore.init([], { idUser: null, periodo: '2026.2' });
		vi.mocked(autoMontarGrade).mockClear();
	});

	it('com o noturno bloqueado, fica com a turma diurna mesmo a noturna vindo antes', () => {
		gradeStore.init([materia('MAT0001', ['2N12', '3M12'])], {
			idUser: null,
			periodo: '2026.2'
		});
		gradeStore.toggleTurno('N');

		const r = gradeStore.montarAutomatico();

		expect(r.naoAlocadas).toEqual([]);
		expect(gradeStore.turmaSelecionada('MAT0001')?.turma.horario).toBe('3M12');
	});

	it('matéria só ofertada à noite fica de fora com o noturno bloqueado', () => {
		gradeStore.init([materia('MAT0001', ['2M12']), materia('MAT0002', ['4N34'])], {
			idUser: null,
			periodo: '2026.2'
		});
		gradeStore.toggleTurno('N');

		const r = gradeStore.montarAutomatico();

		expect(r.naoAlocadas).toEqual(['MAT0002']);
		expect(gradeStore.selecao.has('MAT0001')).toBe(true);
	});

	it('repassa ao solver os turnos que o estado deixou permitidos', () => {
		gradeStore.init([materia('MAT0001', ['2M12'])], { idUser: null, periodo: '2026.2' });
		gradeStore.toggleTurno('N');

		gradeStore.montarAutomatico();

		const turnos = vi.mocked(autoMontarGrade).mock.lastCall?.[3];
		expect([...(turnos ?? [])].sort()).toEqual(['M', 'T']);
	});
});
