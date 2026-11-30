import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/svelte';
vi.mock('$app/stores', async () => {
	const { readable } = await import('svelte/store');
	return { page: readable({ url: new URL('https://no-fluxo.crianex.com/estudos/suporte') }) };
});
vi.mock('$app/state', () => ({
	page: { url: new URL('https://no-fluxo.crianex.com/estudos/suporte') }
}));
import Privacy from '../../routes/estudos/privacidade/+page.svelte';
import Support from '../../routes/estudos/suporte/+page.svelte';
import Rules from '../../routes/estudos/regras/+page.svelte';
import { COMMUNITY_TERMS_VERSION, formatCommunityTermsVersion } from './community-terms';
afterEach(cleanup);
describe('public Project Agave documents', () => {
	for (const [mount, heading] of [
		[() => render(Privacy), 'Política de privacidade'],
		[() => render(Support), 'Como podemos ajudar?'],
		[() => render(Rules), 'Regras da comunidade']
	] as const) {
		it(`keeps ${heading} under the app brand with working shared-account links`, () => {
			const { container } = mount();
			expect(screen.getByRole('heading', { level: 1, name: heading })).toBeTruthy();
			expect(container.textContent).toContain('Project Agave');
			expect(container.textContent).not.toMatch(/NoFluxo dos Estudos|\bNOFLX\b/);
			expect(
				container.querySelector(
					'a[href="/estudos/privacidade"], a[href="https://no-fluxo.crianex.com/excluir-conta"], a[href="mailto:contato@crianex.com"]'
				)
			).toBeTruthy();
			if (heading === 'Regras da comunidade')
				expect(screen.getByTestId('versao-regras').textContent).toBe(
					formatCommunityTermsVersion(COMMUNITY_TERMS_VERSION)
				);
		});
	}
});
