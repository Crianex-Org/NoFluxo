// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/svelte';
import axe from 'axe-core';
import OuvirButton from './OuvirButton.svelte';

// Contraste é medido no navegador real (tests-e2e/a11y.spec.ts); no jsdom só gera ruído.
const WCAG_AA = {
	runOnly: { type: 'tag' as const, values: ['wcag2a', 'wcag2aa', 'wcag22aa'] },
	rules: { 'color-contrast': { enabled: false } }
};

describe('OuvirButton — recurso ainda em implementação', () => {
	it('fica desativado mas focável, anuncia o selo e não tem violações WCAG 2 A/AA', async () => {
		const { container, getByRole } = render(OuvirButton, { props: { id: 'ouvir-teste' } });

		const btn = getByRole('button', { name: /ouvir a página/i });
		expect(btn.getAttribute('aria-disabled')).toBe('true');
		expect(btn.hasAttribute('disabled')).toBe(false);
		expect(btn.getAttribute('aria-describedby')).toBe('ouvir-teste-status');
		expect(container.querySelector('#ouvir-teste-status')?.textContent).toMatch(/em implementação/i);

		const results = await axe.run(container, WCAG_AA);
		expect(results.violations).toEqual([]);
	});
});
