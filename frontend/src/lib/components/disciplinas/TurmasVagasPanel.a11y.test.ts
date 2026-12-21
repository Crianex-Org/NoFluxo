/**
 * TurmasVagasPanel em férias com oferta estimada: a listagem vem de `periodoOferta`
 * (semestre encerrado), mas a assinatura de vaga só dispara para o mesmo
 * `ano_periodo` (trigger em backend/docs/database_triggers.sql). Por isso "Seguir
 * toda a matéria" grava em `periodo` (o que vai começar) e as turmas estimadas não
 * podem ser seguidas.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/svelte';

const mocks = vi.hoisted(() => ({
	getPeriodoLetivo: vi.fn(),
	getOfertaDeMateria: vi.fn(),
	seguirMateria: vi.fn(),
	deixarDeSeguir: vi.fn(),
	listarMinhasAssinaturas: vi.fn()
}));

vi.mock('$lib/services/turmas.service', () => ({ getPeriodoLetivo: mocks.getPeriodoLetivo }));
vi.mock('$lib/services/oferta-turmas.service', () => ({
	getOfertaDeMateria: mocks.getOfertaDeMateria
}));
vi.mock('$lib/services/vaga-notificacao.service', () => ({
	vagaNotificacaoService: {
		seguirMateria: mocks.seguirMateria,
		deixarDeSeguir: mocks.deixarDeSeguir,
		listarMinhasAssinaturas: mocks.listarMinhasAssinaturas
	}
}));
vi.mock('$lib/utils/toast', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import TurmasVagasPanel from './TurmasVagasPanel.svelte';

function turma(anoPeriodo: string) {
	return {
		turma: {
			id_turmas: 1,
			id_materia: 42,
			turma: '01',
			ano_periodo: anoPeriodo,
			docente: 'Fulano',
			horario: '24M12',
			local: null,
			vagas_ofertadas: 40,
			vagas_ocupadas: 40,
			vagas_sobrando: 0
		},
		codigoOfertado: null
	};
}

beforeEach(() => {
	vi.clearAllMocks();
	mocks.listarMinhasAssinaturas.mockResolvedValue([]);
	mocks.seguirMateria.mockResolvedValue(undefined);
});
afterEach(() => cleanup());

describe('TurmasVagasPanel — oferta estimada (férias)', () => {
	beforeEach(() => {
		mocks.getPeriodoLetivo.mockResolvedValue({
			periodo: '2027.1',
			proximo: '2027.2',
			emAulas: false,
			periodoOferta: '2026.2',
			ofertaEstimada: true
		});
		mocks.getOfertaDeMateria.mockResolvedValue([turma('2026.2')]);
	});

	it('consulta a oferta em periodoOferta', async () => {
		render(TurmasVagasPanel, { idMateria: 42, codigoMateria: 'MAT0001' });
		await screen.findByText('Turma 01');
		expect(mocks.getOfertaDeMateria).toHaveBeenCalledWith('MAT0001', 42, [], '2026.2');
	});

	it('"Seguir toda a matéria" grava a assinatura em `periodo` (2027.1), turma null', async () => {
		render(TurmasVagasPanel, { idMateria: 42, codigoMateria: 'MAT0001' });
		await fireEvent.click(await screen.findByRole('button', { name: /Seguir toda a matéria/ }));
		await waitFor(() => expect(mocks.seguirMateria).toHaveBeenCalledWith(42, null, '2027.1'));
	});

	it('turma da oferta estimada não pode ser seguida e o botão explica por quê', async () => {
		render(TurmasVagasPanel, { idMateria: 42, codigoMateria: 'MAT0001' });
		await screen.findByText('Turma 01');
		expect(screen.queryByRole('button', { name: /Seguir esta turma/ })).toBeNull();
		const bloqueado = screen.getByRole('button', { name: /período encerrado/i });
		expect((bloqueado as HTMLButtonElement).disabled).toBe(true);
		await fireEvent.click(bloqueado);
		expect(mocks.seguirMateria).not.toHaveBeenCalled();
	});
});

describe('TurmasVagasPanel — oferta publicada', () => {
	beforeEach(() => {
		mocks.getPeriodoLetivo.mockResolvedValue({
			periodo: '2026.2',
			proximo: '2027.1',
			emAulas: true,
			periodoOferta: '2026.2',
			ofertaEstimada: false
		});
		mocks.getOfertaDeMateria.mockResolvedValue([turma('2026.2')]);
	});

	it('"Seguir toda a matéria" e "Seguir esta turma" usam o período da oferta', async () => {
		render(TurmasVagasPanel, { idMateria: 42, codigoMateria: 'MAT0001' });
		await fireEvent.click(await screen.findByRole('button', { name: /Seguir toda a matéria/ }));
		await waitFor(() => expect(mocks.seguirMateria).toHaveBeenCalledWith(42, null, '2026.2'));
		await fireEvent.click(await screen.findByRole('button', { name: /Seguir esta turma/ }));
		await waitFor(() => expect(mocks.seguirMateria).toHaveBeenCalledWith(42, '01', '2026.2'));
	});
});
