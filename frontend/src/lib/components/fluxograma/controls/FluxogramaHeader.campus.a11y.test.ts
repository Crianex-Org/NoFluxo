import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/svelte';
import Header from './FluxogramaHeader.svelte';

afterEach(cleanup);

describe('FluxogramaHeader — campus', () => {
	const base = { courseName: 'ENFERMAGEM', matrizCurricular: '7412/1 - 2015.1' };

	it('mostra o campus do curso', () => {
		const { getByTitle } = render(Header, { ...base, campus: 'Darcy' });
		expect(getByTitle('Campus').textContent?.trim()).toBe('Darcy');
	});

	it('não mostra nada quando o curso não tem campus', () => {
		const { queryByTitle } = render(Header, { ...base, campus: null });
		expect(queryByTitle('Campus')).toBeNull();
	});
});
