// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, cleanup, fireEvent } from '@testing-library/svelte';

const { store } = vi.hoisted(() => ({
	store: {
		registro: null as Record<string, unknown> | null,
		alterados: [] as Array<Record<string, string>>,
		precisaSalvarPerfil: true,
		state: { isAnonymous: false },
		diagramLayoutRevision: 0,
		userFluxograma: null,
		historicoManualPendenteItens: [],
		get statusAlteradosManualmente() {
			return this.alterados;
		},
		getRegistroNoFluxograma: vi.fn(function (this: { registro: unknown }) {
			return this.registro;
		}),
		getSubjectUserData: vi.fn(() => null),
		registrarDisciplinaManual: vi.fn(async () => {}),
		removerDisciplinaManual: vi.fn(async () => {}),
		salvarAlteracoesPerfil: vi.fn(async () => {})
	}
}));
vi.mock('$lib/stores/fluxograma.store.svelte', () => ({ fluxogramaStore: store }));

import ManualStatusEditor from './ManualStatusEditor.svelte';
import AlteracoesPendentesSection from '../dashboard/AlteracoesPendentesSection.svelte';

const materia = {
	idMateria: 1,
	codigoMateria: 'MAT0025',
	nomeMateria: 'Cálculo 1',
	nivel: 1,
	tipoNatureza: 0,
	creditos: 6,
	ementa: ''
};
const botao = (c: HTMLElement, texto: string) =>
	[...c.querySelectorAll('button')].find((b) => b.textContent?.trim() === texto);

beforeEach(() => {
	store.registro = null;
	store.alterados = [];
	vi.clearAllMocks();
});
afterEach(cleanup);

describe('ManualStatusEditor', () => {
	it('avisa, antes do clique, que o status escolhido vale no lugar do histórico', () => {
		const { container } = render(ManualStatusEditor, { props: { materia } });
		expect(container.querySelector('[role="status"]')?.textContent).toMatch(
			/no lugar do que veio do seu histórico/
		);
		expect(botao(container, 'Reverter para o histórico')).toBeUndefined();
	});

	it('clicar em um status registra a alteração na disciplina', async () => {
		const { container } = render(ManualStatusEditor, { props: { materia } });
		await fireEvent.click(botao(container, 'REP')!);
		expect(store.registrarDisciplinaManual).toHaveBeenCalledWith(materia, 'REP', 1, expect.anything());
	});

	it('com alteração sobre o histórico: mostra o status original e reverte', async () => {
		store.registro = { codigoMateria: 'MAT0025', status: 'REP', isManual: true, statusOriginal: 'APR' };
		const { container } = render(ManualStatusEditor, { props: { materia } });
		const aviso = container.querySelector('[role="status"]')?.textContent ?? '';
		expect(aviso).toMatch(/alterou este status à mão/);
		expect(aviso).toContain('Aprovado');
		await fireEvent.click(botao(container, 'Reverter para o histórico')!);
		expect(store.removerDisciplinaManual).toHaveBeenCalledWith('MAT0025');
	});
});

describe('AlteracoesPendentesSection', () => {
	it('lista cada status trocado à mão, com o original, e reverte um ou todos', async () => {
		store.alterados = [
			{ codigoMateria: 'MAT0025', nomeMateria: 'Cálculo 1', statusOriginal: 'APR', statusAtual: 'REP' },
			{ codigoMateria: 'IFD0171', nomeMateria: 'Física 1', statusOriginal: 'REP', statusAtual: 'MATR' }
		];
		const { container } = render(AlteracoesPendentesSection);
		const bloco = container.querySelector('[data-testid="status-alterados"]')!;
		expect(bloco.textContent).toMatch(/2 disciplinas/);
		expect(bloco.textContent).toMatch(/Aprovado\s*→\s*Reprovado/);

		await fireEvent.click(
			bloco.querySelector('button[aria-label="Reverter IFD0171 para o status do histórico"]')!
		);
		expect(store.removerDisciplinaManual).toHaveBeenCalledWith('IFD0171');

		await fireEvent.click(botao(container, 'Reverter todas')!);
		expect(store.removerDisciplinaManual).toHaveBeenCalledTimes(3);
	});

	it('sem status trocado, mantém o aviso genérico de alteração local', () => {
		const { container } = render(AlteracoesPendentesSection);
		expect(container.querySelector('[data-testid="status-alterados"]')).toBeNull();
		expect(container.textContent).toMatch(/Alteração no histórico local/);
	});
});
