import { describe, it, expect, vi, beforeEach } from 'vitest';

/** Quantas turmas o "banco" tem por período. */
const turmasPorPeriodo: Record<string, number> = { '2026.2': 120 };

/** Períodos consultados em `turmas.ano_periodo` pelo getTurmasPorMaterias. */
const consultas: string[] = [];

vi.mock('$lib/supabase/client', () => ({
	createSupabaseBrowserClient: () => ({
		from: () => ({
			select: () => ({
				eq: async (_coluna: string, periodo: string) => ({
					count: turmasPorPeriodo[periodo] ?? 0,
					error: null
				}),
				in: () => ({
					eq: (_coluna: string, periodo: string) => {
						consultas.push(periodo);
						return { order: async () => ({ data: [], error: null }) };
					}
				})
			})
		})
	})
}));

const apiRequest = vi.fn();
vi.mock('$lib/utils/api', () => ({ apiRequest: (...a: unknown[]) => apiRequest(...a) }));

const {
	proximoPeriodo,
	temOfertaNoPeriodo,
	getPeriodoLetivo,
	getPeriodoAtivo,
	getPeriodoOferta,
	getTurmasPorMaterias,
	resetPeriodoLetivoCache
} = await import('./turmas.service');

beforeEach(() => {
	apiRequest.mockReset();
	resetPeriodoLetivoCache();
	consultas.length = 0;
});

describe('próximo semestre no Montador', () => {
	it.each([
		['2026.1', '2026.2'],
		['2026.2', '2027.1'],
		['2029.2', '2030.1']
	])('%s → %s', (atual, seguinte) => {
		expect(proximoPeriodo(atual)).toBe(seguinte);
	});

	it('só considera a oferta do próximo semestre quando ela já foi coletada', async () => {
		expect(await temOfertaNoPeriodo('2026.2')).toBe(true);
		expect(await temOfertaNoPeriodo('2027.1')).toBe(false);
	});
});

describe('período letivo vindo do backend', () => {
	const resposta = (data: Record<string, unknown>) =>
		apiRequest.mockResolvedValue({ data, error: null, status: 200 });

	it('em férias (2026-12-20) sem oferta publicada: estado em 2027.1, oferta estimada de 2026.2', async () => {
		resposta({
			periodo: '2027.1',
			proximo: '2027.2',
			emAulas: false,
			fonte: 'calendario',
			periodoOferta: '2026.2',
			ofertaEstimada: true
		});
		expect(await getPeriodoLetivo()).toEqual({
			periodo: '2027.1',
			proximo: '2027.2',
			emAulas: false,
			fonte: 'calendario',
			periodoOferta: '2026.2',
			ofertaEstimada: true
		});
		expect(await getPeriodoAtivo()).toBe('2027.1');
		expect(await getPeriodoOferta()).toBe('2026.2');
		expect(apiRequest).toHaveBeenCalledWith('/planejamento/periodo-letivo', { requireAuth: false });
	});

	it('consulta de turmas usa periodoOferta (2026.2); o período vigente é mapeado, outros não', async () => {
		resposta({
			periodo: '2027.1',
			proximo: '2027.2',
			emAulas: false,
			periodoOferta: '2026.2',
			ofertaEstimada: true
		});
		await getTurmasPorMaterias([1]); // omitido
		await getTurmasPorMaterias([1], '2027.1'); // chave de estado → oferta
		await getTurmasPorMaterias([1], '2027.2'); // outro período: como está
		expect(consultas).toEqual(['2026.2', '2026.2', '2027.2']);
	});

	it('sem estimativa: periodoOferta === periodo e ofertaEstimada=false', async () => {
		resposta({
			periodo: '2027.1',
			proximo: '2027.2',
			emAulas: false,
			periodoOferta: '2027.1',
			ofertaEstimada: false
		});
		const l = await getPeriodoLetivo();
		expect(l.periodoOferta).toBe('2027.1');
		expect(l.ofertaEstimada).toBe(false);
		await getTurmasPorMaterias([1]);
		expect(consultas).toEqual(['2027.1']);
	});

	it('resposta antiga (sem os campos novos) cai para periodoOferta=periodo, sem estimativa', async () => {
		resposta({ periodo: '2026.1', proximo: '2026.2', emAulas: true, fonte: 'calendario' });
		const l = await getPeriodoLetivo();
		expect(l.periodoOferta).toBe('2026.1');
		expect(l.ofertaEstimada).toBe(false);
	});

	it('periodoOferta inválido é ignorado (fallback seguro)', async () => {
		resposta({
			periodo: '2027.1',
			proximo: '2027.2',
			emAulas: false,
			periodoOferta: 'lixo',
			ofertaEstimada: true
		});
		const l = await getPeriodoLetivo();
		expect(l.periodoOferta).toBe('2027.1');
		expect(l.ofertaEstimada).toBe(false);
	});

	it('memoiza a promessa: várias leituras = 1 round-trip; reset e falha refazem', async () => {
		resposta({ periodo: '2026.1', proximo: '2026.2', emAulas: true });
		await Promise.all([getPeriodoLetivo(), getPeriodoAtivo(), getPeriodoOferta()]);
		await getTurmasPorMaterias([1]);
		expect(apiRequest).toHaveBeenCalledTimes(1);

		resetPeriodoLetivoCache();
		await getPeriodoLetivo();
		expect(apiRequest).toHaveBeenCalledTimes(2);
	});

	it('memo expira após o TTL de 2 min', async () => {
		vi.useFakeTimers();
		try {
			resposta({ periodo: '2026.1', proximo: '2026.2', emAulas: true });
			await getPeriodoLetivo();
			vi.advanceTimersByTime(119_000);
			await getPeriodoLetivo();
			expect(apiRequest).toHaveBeenCalledTimes(1);
			vi.advanceTimersByTime(2_000);
			await getPeriodoLetivo();
			expect(apiRequest).toHaveBeenCalledTimes(2);
		} finally {
			vi.useRealTimers();
		}
	});

	it('falha não fica em cache: a próxima chamada tenta de novo', async () => {
		apiRequest.mockResolvedValueOnce({ data: null, error: 'boom', status: 500 });
		await expect(getPeriodoLetivo()).rejects.toThrow();
		resposta({ periodo: '2026.1', proximo: '2026.2', emAulas: true });
		expect((await getPeriodoLetivo()).periodo).toBe('2026.1');
		expect(apiRequest).toHaveBeenCalledTimes(2);
	});

	it('falha do backend é explícita (lança), sem chute por mês', async () => {
		apiRequest.mockResolvedValue({ data: null, error: 'boom', status: 500 });
		await expect(getPeriodoLetivo()).rejects.toThrow(/período letivo/);
		await expect(getPeriodoAtivo()).rejects.toThrow(/boom/);
	});

	it('resposta com período malformado é rejeitada', async () => {
		apiRequest.mockResolvedValue({
			data: { periodo: 'x', proximo: 'y', emAulas: true },
			error: null,
			status: 200
		});
		await expect(getPeriodoLetivo()).rejects.toThrow();
	});
});
