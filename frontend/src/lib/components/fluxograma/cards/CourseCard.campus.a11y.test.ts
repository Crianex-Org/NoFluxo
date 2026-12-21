import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/svelte';
import CourseCard from './CourseCard.svelte';

afterEach(cleanup);

const curso = {
	idCurso: 7412,
	nomeCurso: 'ENFERMAGEM',
	matrizCurricular: '7412/1 - 2015.1',
	creditos: 268,
	tipoCurso: 'Enfermeiro',
	classificacao: ''
};

describe('CourseCard — campus e unidade', () => {
	it('mostra o campus e só a sigla da unidade, com o nome completo no título', () => {
		const { container, getByTitle } = render(CourseCard, {
			curso: {
				...curso,
				campus: 'Darcy',
				unidade: { sigla: 'FCS', nome: 'FACULDADE DE CIÊNCIAS DA SAÚDE' }
			},
			onclick: () => {}
		});
		expect(container.textContent).toContain('Darcy');
		expect(getByTitle('FACULDADE DE CIÊNCIAS DA SAÚDE').textContent?.trim()).toBe('FCS');
		expect(container.textContent).not.toContain('FACULDADE');
	});

	it('não reserva a linha quando o curso não tem campus nem unidade', () => {
		const { container } = render(CourseCard, {
			curso: { ...curso, campus: null, unidade: null },
			onclick: () => {}
		});
		expect(container.querySelector('h3')?.nextElementSibling?.textContent).toContain('Enfermeiro');
	});
});
