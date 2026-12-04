// @vitest-environment jsdom
/**
 * #322 — "Montar grade" mora no centro da visão semanal. Enquanto a semana está
 * vazia, o `ScheduleGrid` mostra a ação que a view entrega (`acaoVazia`) no meio
 * do quadro; com aula na grade o quadro não a desenha (a view a põe acima).
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, cleanup } from '@testing-library/svelte';

// jsdom sem localStorage funcional: o store de auth (que o da grade importa) lê ao importar.
vi.hoisted(() => {
	const mem = new Map<string, string>();
	Object.defineProperty(window, 'localStorage', {
		configurable: true,
		value: {
			getItem: (k: string) => mem.get(k) ?? null,
			setItem: (k: string, v: string) => void mem.set(k, String(v)),
			removeItem: (k: string) => void mem.delete(k),
			clear: () => mem.clear()
		}
	});
});

import { createRawSnippet } from 'svelte';
import axe from 'axe-core';
import ScheduleGrid from './ScheduleGrid.svelte';
import { gradeStore, type MateriaGrade } from '$lib/stores/grade.store.svelte';
import { slotMaskFromHorario } from '$lib/utils/horario-slots';

const acaoVazia = createRawSnippet(() => ({
	render: () => '<button type="button" data-tour="montar">Montar grade</button>'
}));

const FISICA: MateriaGrade = {
	codigo: 'IFD0171',
	nome: 'Física 1',
	creditos: 4,
	idMateria: 1,
	natureza: 'obrigatoria',
	turmas: [
		{
			mask: slotMaskFromHorario('24M12'),
			turma: { id_turmas: 1, horario: '24M12', turma: '01' } as never
		}
	]
};

beforeEach(() => {
	gradeStore.init([FISICA], { idUser: null, periodo: '2026.2' });
});
afterEach(cleanup);

describe('ScheduleGrid — ação no centro da semana vazia', () => {
	it('semana vazia mostra o botão dentro do quadro, junto do convite', () => {
		render(ScheduleGrid, { onBlocoClick: () => {}, acaoVazia });

		const botao = screen.getByRole('button', { name: 'Montar grade' });
		const quadro = screen.getByText('Sua semana aparece aqui').parentElement!;
		expect(quadro.contains(botao)).toBe(true);
		expect(quadro.className).toContain('items-center');
	});

	it('com aula na grade o quadro não desenha a ação (nada cobre as aulas)', () => {
		gradeStore.selecionarTurma('IFD0171', 1);
		render(ScheduleGrid, { onBlocoClick: () => {}, acaoVazia });

		expect(screen.queryByRole('button', { name: 'Montar grade' })).toBeNull();
		expect(screen.queryByText('Sua semana aparece aqui')).toBeNull();
	});

	it('o quadro vazio com o botão não tem violação de acessibilidade', async () => {
		const { container } = render(ScheduleGrid, { onBlocoClick: () => {}, acaoVazia });
		const r = await axe.run(container, { rules: { 'color-contrast': { enabled: false } } });
		expect(r.violations.map((v) => v.id)).toEqual([]);
	});

	it('sem ação informada, o estado vazio continua só com o convite', () => {
		render(ScheduleGrid, { onBlocoClick: () => {} });

		expect(screen.getByText('Sua semana aparece aqui')).toBeTruthy();
		expect(screen.queryByRole('button', { name: 'Montar grade' })).toBeNull();
	});
});
