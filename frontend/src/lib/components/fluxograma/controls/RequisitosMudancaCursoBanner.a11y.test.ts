import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, waitFor, within } from '@testing-library/svelte';
import type { AvaliacaoMudancaCurso } from '$lib/services/mudanca-curso-requisitos.service';
import type { IntegralizacaoResult } from '$lib/types/matriz';
import type { DadosFluxogramaUser } from '$lib/types/user';

const { avaliar } = vi.hoisted(() => ({ avaliar: vi.fn() }));
vi.mock('$lib/services/mudanca-curso-requisitos.service', () => ({
	avaliarRequisitosMudancaCurso: avaliar
}));
vi.mock('svelte-sonner', () => ({
	toast: { dismiss: vi.fn(), loading: vi.fn(), success: vi.fn(), warning: vi.fn(), error: vi.fn() }
}));
import Banner from './RequisitosMudancaCursoBanner.svelte';

beforeAll(() => {
	vi.stubGlobal(
		'ResizeObserver',
		class {
			observe() {}
			unobserve() {}
			disconnect() {}
		}
	);
	vi.stubGlobal('matchMedia', () => ({
		matches: false,
		addEventListener() {},
		removeEventListener() {}
	}));
	HTMLElement.prototype.scrollIntoView = vi.fn();
});
afterEach(cleanup);

function dados(ira: number | null): DadosFluxogramaUser {
	return {
		nomeCurso: 'Curso atual',
		ira,
		matricula: '',
		horasIntegralizadas: 950,
		suspensoes: [],
		anoAtual: '2026.2',
		matrizCurricular: 'ORIGEM',
		semestreAtual: 4,
		dadosFluxograma: []
	} as DadosFluxogramaUser;
}

const avaliacao = {
	origem: {
		podeAvaliar: true,
		obrigatoriosPeriodos12Total: 10,
		obrigatoriosConcluidos: 10,
		codigosPendentes: [],
		percentualCargaConcluida: 40,
		ultrapassou75PorcentoCarga: false,
		semestresCursados: 4,
		prazoMaximoSemestres: 14,
		ultrapassou50PorcentoTempo: false
	},
	destino: {
		minimoHorasInstitucional: 360,
		horasObrigatoriasEOptativas: 1230,
		atendeCargaDestino: true,
		requerHabilidadeEspecifica: false
	}
} as unknown as AvaliacaoMudancaCurso;

async function abrir(ira: number | null) {
	avaliar.mockResolvedValue(avaliacao);
	const view = render(Banner, {
		dadosFluxograma: dados(ira),
		integralizacao: {} as IntegralizacaoResult
	});
	await waitFor(() => expect(avaliar).toHaveBeenCalled());
	await fireEvent.click(view.getByRole('button', { name: 'Ver análise de mudança de curso' }));
	const bloco = await view.findByRole('region', { name: 'Critérios de desempate' });
	return { view, bloco };
}

// #323: os critérios de desempate aparecem só como informação, não como requisito.
describe('critérios de desempate na análise de mudança de curso', () => {
	it('mostra a carga horária no curso pretendido e o IRA do aluno', async () => {
		const { bloco } = await abrir(3.8567);
		expect(within(bloco).getByText('1.230 h')).toBeTruthy();
		expect(within(bloco).getByText('3,8567')).toBeTruthy();
		expect(bloco.textContent).toMatch(
			/média ponderada no curso pretendido, a carga horária e o\s+IRA/
		);
	});

	it('deixa claro que não é requisito e não entra na contagem do resultado', async () => {
		const { view, bloco } = await abrir(3.8567);
		expect(bloco.textContent).toMatch(/não são requisitos/);
		// 4 requisitos verificáveis (obrig12, ch75, tempo50, chDestino): o desempate não soma.
		expect(view.getByText('4 de 4 requisitos verificados atendidos.')).toBeTruthy();
		expect(view.getByText('APTO')).toBeTruthy();
	});

	it('sem IRA no histórico, informa em vez de mostrar zero', async () => {
		const { bloco } = await abrir(null);
		expect(within(bloco).getByText('Não informado no histórico')).toBeTruthy();
	});
});
