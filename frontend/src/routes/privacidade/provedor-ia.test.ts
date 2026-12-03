import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const fonte = readFileSync(new URL('./+page.svelte', import.meta.url), 'utf8');

/** Trecho da seção 3, onde a política diz quem processa as conversas da Darcy. */
function secaoDarcy(): string {
	const inicio = fonte.indexOf('3. Assistente Darcy');
	const fim = fonte.indexOf('</section>', inicio);
	return fonte.slice(inicio, fim);
}

describe('/privacidade — quem processa as conversas da Darcy', () => {
	it('a seção 3 cita a Claude, que é o provedor atual', () => {
		expect(secaoDarcy()).toContain('processadas pela Claude, da Anthropic');
	});

	it('a seção 3 não diz mais que as mensagens vão para a Maritaca', () => {
		expect(secaoDarcy()).not.toMatch(/processadas pela Maritaca/);
	});
});
