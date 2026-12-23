import { render } from 'svelte/server';
import { describe, expect, it } from 'vitest';
import DarcyTrabalhando from './DarcyTrabalhando.svelte';

describe('DarcyTrabalhando', () => {
	it('mostra o mascote como camada decorativa que não captura o toque', () => {
		const { body } = render(DarcyTrabalhando, { props: { ativo: true } });
		expect(body).toContain('data-testid="darcy-trabalhando"');
		expect(body).toContain('aria-hidden="true"');
		expect(body).toContain('pointer-events-none');
		expect(body).toContain('viewBox="24 24 464 464"');
	});

	it('não renderiza nada quando parado', () => {
		const { body } = render(DarcyTrabalhando, { props: { ativo: false } });
		expect(body).not.toContain('darcy-trabalhando');
	});
});
