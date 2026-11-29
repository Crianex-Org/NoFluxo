import { describe, it, expect, vi, beforeEach } from 'vitest';
import { get } from 'svelte/store';

vi.mock('$app/navigation', () => ({ goto: vi.fn() }));
vi.mock('svelte-sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('$lib/stores/plano-formatura.store.svelte', () => ({
	planoFormaturaStore: { reset: vi.fn() }
}));
vi.mock('$lib/stores/auth', () => ({
	authStore: { getUser: vi.fn(), updateDadosFluxograma: vi.fn() }
}));
vi.mock('$lib/services/supabase-data.service', () => ({
	supabaseDataService: { saveFluxogramaData: vi.fn().mockResolvedValue(undefined) }
}));
vi.mock('$lib/services/upload.service', () => ({
	uploadService: { parsePdfLocally: vi.fn(), casarDisciplinas: vi.fn() }
}));

import { uploadService } from '$lib/services/upload.service';
import { uploadStore } from './uploadStore';
import type { UploadPdfResponse } from '$lib/services/upload.service';

/** Histórico do SIGAA (backend /sigaa/importar-historico): mesmo formato do parser, matriz resolvida. */
const DO_SIGAA = {
	filename: 'SIGAA UFRN',
	curso_extraido: 'TECNOLOGIA DA INFORMACAO',
	matriz_curricular: '1000000003/03 - 2019.1 - NOTURNO',
	matriz_selecionada: '1000000003/03 - 2019.1 - NOTURNO',
	id_curso_selecionado: 1000000003,
	extracted_data: [{ tipo_dado: 'Disciplina Regular', codigo: 'IMD0017', status: 'APR' }]
} as unknown as UploadPdfResponse;

const SUCESSO = {
	disciplinas_casadas: [],
	materias_concluidas: [],
	materias_pendentes: [],
	materias_optativas: [],
	resumo: {
		percentual_conclusao_obrigatorias: 0,
		total_disciplinas: 0,
		total_obrigatorias: 0,
		total_obrigatorias_concluidas: 0,
		total_obrigatorias_pendentes: 0,
		total_optativas: 0
	},
	dados_validacao: {}
};

beforeEach(() => {
	vi.clearAllMocks();
	uploadStore.reset();
});

describe('uploadStore.processarHistoricoSigaa', () => {
	it('pula a leitura do PDF, casa com a matriz resolvida e mostra o resultado', async () => {
		vi.mocked(uploadService.casarDisciplinas).mockResolvedValue(SUCESSO as never);
		await uploadStore.processarHistoricoSigaa(DO_SIGAA);
		expect(uploadService.parsePdfLocally).not.toHaveBeenCalled();
		expect(uploadService.casarDisciplinas).toHaveBeenCalledWith(DO_SIGAA);
		const s = get(uploadStore);
		expect(s.state).toBe('success');
		expect(s.extractedData).toBe(DO_SIGAA);
		expect(s.fileName).toBe('Histórico do SIGAA');
	});

	it('falha no casamento vira erro na tela, sem travar o progresso', async () => {
		vi.mocked(uploadService.casarDisciplinas).mockRejectedValue(
			new Error('Erro ao processar disciplinas')
		);
		await uploadStore.processarHistoricoSigaa(DO_SIGAA);
		const s = get(uploadStore);
		expect(s.state).toBe('error');
		expect(s.error).toBe('Erro ao processar disciplinas');
	});
});
