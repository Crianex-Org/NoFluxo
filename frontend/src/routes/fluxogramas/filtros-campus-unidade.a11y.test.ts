import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/svelte';

const curso = (idCurso: number, nomeCurso: string, campus: string, sigla: string, nome: string) => ({
	idCurso,
	nomeCurso,
	campus,
	unidade: { sigla, nome },
	matrizCurricular: `${idCurso}/1`,
	creditos: 200,
	tipoCurso: 'Bacharelado',
	classificacao: '',
	turno: 'DIURNO'
});

vi.mock('$lib/services/fluxograma.service', () => ({
	fluxogramaService: {
		getAllCursos: vi.fn(async () => [
			curso(1, 'ENFERMAGEM', 'Darcy', 'FCS', 'FACULDADE DE CIÊNCIAS DA SAÚDE'),
			curso(2, 'DIREITO', 'Darcy', 'FD', 'FACULDADE DE DIREITO'),
			curso(3, 'FARMACIA', 'Ceilândia', 'FCTS', 'FACULDADE DE CEILÂNDIA')
		])
	}
}));
vi.mock('$app/navigation', () => ({ goto: vi.fn() }));
vi.mock('$lib/components/seo/PageMeta.svelte', async () => ({
	default: (await import('svelte')).createRawSnippet(() => ({ render: () => '<i></i>' }))
}));
import Pagina from './+page.svelte';

afterEach(cleanup);

const titulos = (c: HTMLElement) => [...c.querySelectorAll('h3')].map((h) => h.textContent?.trim());

describe('/fluxogramas — campus e unidade', () => {
	it('filtra pelo botão de campus', async () => {
		const { container, getByRole } = render(Pagina);
		await waitFor(() => expect(titulos(container)).toHaveLength(3));
		await fireEvent.click(getByRole('button', { name: 'Ceilândia' }));
		expect(titulos(container)).toEqual(['FARMACIA']);
		await fireEvent.click(getByRole('button', { name: 'Todos' }));
		expect(titulos(container)).toHaveLength(3);
	});

	it('digitar mostra a lista de unidades; escolher filtra e pode ser removida', async () => {
		const { container, getByRole, queryByRole } = render(Pagina);
		await waitFor(() => expect(titulos(container)).toHaveLength(3));
		expect(queryByRole('button', { name: /FACULDADE DE DIREITO/ })).toBeNull();

		const busca = getByRole('searchbox');
		await fireEvent.input(busca, { target: { value: 'direi' } });
		await fireEvent.click(getByRole('button', { name: 'FD · FACULDADE DE DIREITO' }));

		expect(titulos(container)).toEqual(['DIREITO']);
		expect((busca as HTMLInputElement).value).toBe('');
		await fireEvent.click(getByRole('button', { name: 'Remover unidade FD' }));
		expect(titulos(container)).toHaveLength(3);
	});
});
