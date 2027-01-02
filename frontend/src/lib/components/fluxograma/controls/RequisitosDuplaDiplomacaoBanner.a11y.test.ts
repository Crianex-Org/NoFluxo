import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/svelte';
import type { AvaliacaoDuplaDiplomacao } from '$lib/services/dupla-diplomacao-requisitos.service';
import type { IntegralizacaoResult } from '$lib/types/matriz';
import type { DadosFluxogramaUser } from '$lib/types/user';

const { avaliar } = vi.hoisted(() => ({ avaliar: vi.fn() }));
vi.mock('$lib/services/dupla-diplomacao-requisitos.service', () => ({
	avaliarRequisitosDuplaDiplomacao: avaliar
}));
vi.mock('svelte-sonner', () => ({
	toast: { dismiss: vi.fn(), loading: vi.fn(), success: vi.fn(), warning: vi.fn(), error: vi.fn() }
}));
import Banner from './RequisitosDuplaDiplomacaoBanner.svelte';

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

const dados: DadosFluxogramaUser = {
	nomeCurso: 'Curso atual',
	ira: 4,
	matricula: '',
	horasIntegralizadas: 950,
	suspensoes: [],
	anoAtual: '2026.2',
	matrizCurricular: 'ORIGEM',
	semestreAtual: 8,
	dadosFluxograma: []
};
function resultado(atende = false): AvaliacaoDuplaDiplomacao {
	return {
		formando: {
			podeAvaliar: true,
			horasIntegralizadas: 950,
			chTotalExigidaOrigem: 1000,
			chFaltanteOrigem: 50,
			chMatriculadaAtual: 60,
			pctIntegralizacaoSeConcluir: 1.01,
			atendeProvavelFormando: true
		},
		integralizacao: {
			podeAvaliar: true,
			T: 1100,
			C: 100,
			E: 0,
			realizadoNucleo: atende ? 700 : 500,
			P: atende ? 400 : 600,
			pctIntegralizacaoDupla: atende ? 0.7 : 0.5,
			atende70porcento: atende,
			planoPara70: {
				horasMeta: 700,
				horasFaltantes: atende ? 0 : 200,
				quantidadeMinima: atende ? 0 : 2,
				disciplinas: atende
					? []
					: [
							{ codigo: 'A', nome: 'Disciplina A', horas: 120, optativa: false },
							{ codigo: 'B', nome: 'Disciplina B', horas: 90, optativa: true }
						]
			}
		},
		ira: { ira: 4, minimoIra: 3, atendeIra: true },
		elegivel: atende
	};
}
async function abrir(avaliacao: AvaliacaoDuplaDiplomacao) {
	avaliar.mockResolvedValue(avaliacao);
	const view = render(Banner, {
		dadosFluxograma: dados,
		integralizacao: {} as IntegralizacaoResult,
		materiasDestino: []
	});
	await waitFor(() => expect(avaliar).toHaveBeenCalled());
	await fireEvent.click(view.getByRole('button', { name: 'Ver análise de dupla diplomação' }));
	await view.findByRole('heading', { name: 'Para chegar a 70%' });
	return view;
}

describe('análise de dupla diplomação', () => {
	it('explica as horas faltantes e permite abrir a combinação de matérias', async () => {
		const view = await abrir(resultado());
		expect(view.getByText('Ainda faltam requisitos')).toBeTruthy();
		const section = view.getByRole('region', { name: 'Disciplinas para atingir 70%' });
		expect(section.textContent).toContain('200 h');
		expect(section.textContent).toMatch(/2\s+matérias/);
		for (const label of [
			'Ver matérias sugeridas',
			'Como calculamos?',
			'Requisitos a conferir no edital'
		]) {
			expect(view.getByText(label).closest('details')?.hasAttribute('open')).toBe(false);
		}
		const summary = view.getByText('Ver matérias sugeridas');
		await fireEvent.click(summary);
		expect(view.getByText('Disciplina A')).toBeTruthy();
		expect(view.getByText('Disciplina B')).toBeTruthy();
		expect(view.getByText(/Confira a oferta e os pré-requisitos/)).toBeTruthy();
		expect(view.getByText(/Confira os 3 requisitos/)).toBeTruthy();
		expect(view.getByText(/Semestre da solicitação/)).toBeTruthy();
	});

	it('informa que nenhuma matéria adicional é necessária quando já atingiu 70%', async () => {
		const view = await abrir(resultado(true));
		expect(view.getByText('Requisitos verificados atendidos')).toBeTruthy();
		expect(view.getByText(/Nenhuma matéria adicional/)).toBeTruthy();
		expect(view.queryByText('Ver matérias sugeridas')).toBeNull();
	});

	it('mantém as horas faltantes quando não é possível estimar a quantidade', async () => {
		const avaliacao = resultado();
		avaliacao.integralizacao.planoPara70.quantidadeMinima = null;
		avaliacao.integralizacao.planoPara70.disciplinas = [];
		const view = await abrir(avaliacao);
		expect(view.getByText(/A grade disponível não permite estimar/)).toBeTruthy();
		expect(view.queryByText('Ver matérias sugeridas')).toBeNull();
	});

	it('não mostra 70% por arredondamento antes de atingir a meta', async () => {
		const avaliacao = resultado();
		avaliacao.integralizacao.pctIntegralizacaoDupla = 0.69999;
		const view = await abrir(avaliacao);
		const section = view.getByRole('region', { name: 'Disciplinas para atingir 70%' });
		expect(section.textContent).toContain('69,9% / 70%');
	});

	it('trata carga horária desconhecida como dados a conferir, sem sugerir zero matérias', async () => {
		const avaliacao = resultado();
		avaliacao.integralizacao.podeAvaliar = false;
		avaliar.mockResolvedValue(avaliacao);
		const view = render(Banner, {
			dadosFluxograma: dados,
			integralizacao: {} as IntegralizacaoResult,
			materiasDestino: []
		});
		await fireEvent.click(view.getByRole('button', { name: 'Ver análise de dupla diplomação' }));
		await view.findByText('Precisamos de mais dados');
		expect(view.getByText(/Carga horária da matriz indisponível/)).toBeTruthy();
		expect(view.queryByRole('region', { name: 'Disciplinas para atingir 70%' })).toBeNull();
	});
});
