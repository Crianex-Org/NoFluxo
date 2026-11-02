import { beforeEach, describe, expect, it, vi } from 'vitest';

const { from } = vi.hoisted(() => ({
    from: vi.fn()
}));

vi.mock('$lib/supabase/client', () => ({
    createSupabaseBrowserClient: () => ({ from })
}));

vi.mock('$lib/utils/expressao-logica', () => ({
    getCodigosFromExpressaoLogica: () => [],
    getLogicalCodeGroups: () => []
}));

vi.mock('$lib/config', () => ({
    config: { apiUrl: 'http://api.test' }
}));

import { assistenteUIService } from './assistente-ui.service';

function consulta(resultado: unknown) {
    const query = {
        select: vi.fn(),
        eq: vi.fn(),
        ilike: vi.fn(),
        order: vi.fn(),
        limit: vi.fn()
    };

    query.select.mockReturnValue(query);
    query.eq.mockReturnValue(query);
    query.ilike.mockReturnValue(query);
    query.order.mockReturnValue(query);
    query.limit.mockResolvedValue(resultado);

    return query;
}

describe('AssistenteUIService', () => {
    beforeEach(() => {
        from.mockReset();

        from.mockImplementation((tabela: string) => {
            if (tabela === 'matrizes') return consulta({ data: [], error: null });

            if (tabela === 'materias') {
                return consulta({
                    data: [
                        {
                            id_materia: 1,
                            codigo_materia: 'MAT0001',
                            nome_materia: 'Cálculo'
                        }
                    ],
                    error: null
                });
            }

            if (tabela === 'materias_por_curso') {
                return consulta({ data: [], error: null });
            }

            if (tabela === 'pre_requisitos') {
                return consulta({ data: [], error: null });
            }

            if (tabela === 'turmas') {
                return consulta({
                    data: [
                        {
                            turma: 'A',
                            ano_periodo: '2026.1',
                            last_updated_at: '2025-01-01T00:30:00+03:00'
                        },
                        {
                            turma: 'B',
                            ano_periodo: '2026.1',
                            last_updated_at: '2024-12-31T22:00:00.000Z'
                        }
                    ],
                    error: null
                });
            }

            throw new Error(`Tabela não esperada: ${tabela}`);
        });
    });

    it('calcula a atualização mais recente pelo instante, não pela ordem textual', async () => {
        const contexto = await assistenteUIService.getMateriaContext('MAT0001', '');

        expect(contexto?.ultimaAtualizacaoTurmas).toBe('2024-12-31T22:00:00.000Z');
    });
});