/**
 * /conheca apresenta a Darcy pelo provedor de IA em uso. Com a troca para a
 * Claude, selos e nota não podem mais citar a Maritaca nem "modelo brasileiro".
 */
import { render } from 'svelte/server';
import { describe, expect, it, vi } from 'vitest';

// PageMeta lê a store de página do SvelteKit, que não existe fora do roteador.
vi.mock('$lib/components/seo/PageMeta.svelte', () => ({ default: () => {} }));

import Conheca from './+page.svelte';

describe('/conheca', () => {
	const t = render(Conheca).body.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

	it('apresenta a Darcy como Claude', () => {
		expect(t).toContain('Powered by Claude');
		expect(t).toContain('A Darcy AI roda sobre a Claude, modelo de linguagem da Anthropic, e responde em português.');
	});

	it('não cita mais a Maritaca nem modelo brasileiro', () => {
		expect(t).not.toMatch(/Maritaca/i);
		expect(t).not.toMatch(/modelo de linguagem brasileiro/i);
	});
});
