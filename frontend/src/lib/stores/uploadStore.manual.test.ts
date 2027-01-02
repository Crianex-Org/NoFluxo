import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
	getPeriodoLetivo: vi.fn(),
	saveFluxogramaData: vi.fn(),
	getUser: vi.fn(),
	updateDadosFluxograma: vi.fn(),
	toastError: vi.fn(),
	toastSuccess: vi.fn()
}));

vi.mock('$app/navigation', () => ({ goto: vi.fn() }));
vi.mock('svelte-sonner', () => ({
	toast: { success: mocks.toastSuccess, error: mocks.toastError }
}));
vi.mock('$lib/stores/plano-formatura.store.svelte', () => ({ planoFormaturaStore: { reset: vi.fn() } }));
vi.mock('$lib/stores/auth', () => ({
	authStore: { getUser: mocks.getUser, updateDadosFluxograma: mocks.updateDadosFluxograma }
}));
vi.mock('$lib/services/supabase-data.service', () => ({
	supabaseDataService: { saveFluxogramaData: mocks.saveFluxogramaData }
}));
vi.mock('$lib/services/upload.service', () => ({ uploadService: {} }));
vi.mock('$lib/services/turmas.service', () => ({ getPeriodoLetivo: mocks.getPeriodoLetivo }));

import { uploadStore } from './uploadStore';

const curso = { nomeCurso: 'CIÊNCIA DA COMPUTAÇÃO', matrizCurricular: '8117/-2 - 2018.2' };

beforeEach(() => {
	vi.clearAllMocks();
	vi.spyOn(console, 'error').mockImplementation(() => {});
	mocks.getUser.mockReturnValue({ idUser: 7 });
	mocks.saveFluxogramaData.mockResolvedValue(undefined);
});

describe('startManualMode e o período letivo', () => {
	it('grava anoAtual com o período vigente vindo do serviço (não o ano do relógio)', async () => {
		mocks.getPeriodoLetivo.mockResolvedValue({ periodo: '2027.1' });

		await uploadStore.startManualMode(curso);

		expect(mocks.saveFluxogramaData).toHaveBeenCalledTimes(1);
		expect(JSON.stringify(mocks.saveFluxogramaData.mock.calls[0][1])).toContain('2027.1');
		expect(mocks.updateDadosFluxograma.mock.calls[0][0]).toMatchObject({ anoAtual: '2027.1' });
	});

	it('com o serviço falhando avisa com toast de erro e não salva nada', async () => {
		mocks.getPeriodoLetivo.mockRejectedValue(new Error('offline'));

		await uploadStore.startManualMode(curso);

		expect(mocks.toastError).toHaveBeenCalledWith(expect.stringContaining('período letivo atual'));
		expect(mocks.saveFluxogramaData).not.toHaveBeenCalled();
		expect(mocks.updateDadosFluxograma).not.toHaveBeenCalled();
	});

	it('sem usuário nem consulta o período', async () => {
		mocks.getUser.mockReturnValue(null);

		await uploadStore.startManualMode(curso);

		expect(mocks.getPeriodoLetivo).not.toHaveBeenCalled();
		expect(mocks.saveFluxogramaData).not.toHaveBeenCalled();
	});
});
