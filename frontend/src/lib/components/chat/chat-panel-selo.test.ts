/**
 * Selo do chat da Darcy: informa o provedor de IA em uso. Com a troca para a
 * Claude, não pode mais dizer Maritaca.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const painel = readFileSync(new URL('./ChatPanel.svelte', import.meta.url), 'utf8');

describe('ChatPanel: selo do provedor', () => {
	it('diz "Powered by Claude" e não cita a Maritaca', () => {
		expect(painel).toContain('>Powered by Claude</span');
		expect(painel).not.toMatch(/Maritaca/i);
	});
});
