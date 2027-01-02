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
// O Dialog do bits-ui devolve o scroll do <body> num setTimeout de 24 ms depois de
// desmontar. Se o arquivo termina antes disso, o timer roda com o jsdom já desfeito
// ("document is not defined") e o Vitest reprova a execução mesmo com todos os testes
// passando. Espera o timer antes de seguir.
afterEach(async () => {
	cleanup();
	await new Promise((resolve) => setTimeout(resolve, 50));
});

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
		integralizacao: {
			realizado: { chObrigatoria: 900, chOptativa: 330, chComplementar: 0, chTotal: 1230 }
		} as IntegralizacaoResult
	});
	await waitFor(() => expect(avaliar).toHaveBeenCalled());
	await fireEvent.click(view.getByRole('button', { name: 'Ver análise de mudança de curso' }));
	const bloco = await view.findByRole('region', { name: 'Classificação e desempate' });
	return { view, bloco };
}

// #323: classificação e desempate aparecem só como informação, não como requisito.
// Regra: Edital DEG/SAA 04/2026, itens 3.3 e 3.5; Resolução CEPE 0130/2026, art. 12, IV.
describe('classificação e desempate na análise de mudança de curso', () => {
	it('classifica pela carga horária em obrigatórias do curso pretendido', async () => {
		const { bloco } = await abrir(3.8567);
		expect(within(bloco).getByText('900 h')).toBeTruthy();
		expect(bloco.textContent).toMatch(/Carga horária em obrigatórias do curso pretendido/);
	});

	it('lista o desempate na ordem do edital: média ponderada, carga horária total e IRA', async () => {
		const { bloco } = await abrir(3.8567);
		const itens = within(bloco)
			.getAllByRole('listitem')
			.map((li) => li.textContent ?? '');
		expect(itens).toHaveLength(3);
		expect(itens[0]).toMatch(/1\. Média ponderada/);
		expect(itens[0]).toMatch(/Não calculada aqui/);
		expect(itens[1]).toMatch(/2\. Carga horária total/);
		expect(itens[1]).toContain('1.230 h');
		expect(itens[2]).toMatch(/3\. IRA/);
		expect(itens[2]).toContain('3,8567');
		expect(bloco.textContent).toMatch(/Edital DEG\/SAA 04\/2026/);
	});

	it('deixa claro que não é requisito e não entra na contagem do resultado', async () => {
		const { view, bloco } = await abrir(3.8567);
		expect(bloco.textContent).toMatch(/não são requisitos/);
		// 4 requisitos verificáveis (obrig12, ch75, tempo50, chDestino): o bloco não soma.
		expect(view.getByText('4 de 4 requisitos verificados atendidos.')).toBeTruthy();
		expect(view.getByText('APTO')).toBeTruthy();
	});

	it('mostra o IRA com 4 casas, cortando em vez de arredondar para cima', async () => {
		const { bloco } = await abrir(3.45678);
		expect(bloco.textContent).toContain('3,4567');
		expect(bloco.textContent).not.toContain('3,4568');
	});

	it('sem IRA no histórico, informa em vez de mostrar zero', async () => {
		const { bloco } = await abrir(null);
		expect(within(bloco).getByText('Não informado no histórico')).toBeTruthy();
	});
});
