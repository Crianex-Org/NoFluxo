import { beforeEach, describe, expect, it, vi } from 'vitest';

const rpc = vi.hoisted(() => vi.fn());
vi.mock('$lib/supabase/client', () => ({ createSupabaseBrowserClient: () => ({ rpc }) }));

import { DashboardService } from './dashboard.service';

describe('DashboardService.getAiPerguntasMetrics', () => {
	beforeEach(() => rpc.mockReset());

	it('chama a RPC com o período e devolve o JSON', async () => {
		rpc.mockResolvedValue({ data: { total: 5, por_tema: [] }, error: null });
		await expect(new DashboardService().getAiPerguntasMetrics(30)).resolves.toEqual({ total: 5, por_tema: [] });
		expect(rpc).toHaveBeenCalledWith('get_ai_perguntas_metrics', { p_days: 30 });
	});

	it('erro da RPC vira exceção (a página trata como card ausente)', async () => {
		rpc.mockResolvedValue({ data: null, error: { message: 'forbidden: dashboard scope required' } });
		await expect(new DashboardService().getAiPerguntasMetrics()).rejects.toThrow('forbidden');
	});
});
