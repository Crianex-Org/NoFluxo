import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// #326: a página da simulação de mudança de curso tinha um $effect só para logar
// curso e matriz de origem/destino do aluno no console, inclusive em produção.
const pagina = readFileSync(new URL('./+page.svelte', import.meta.url), 'utf8');

describe('simulação de mudança de curso', () => {
	it('não deixa log de depuração no console', () => {
		expect(pagina).not.toMatch(/console\.(log|debug|table|group)\(/);
		expect(pagina).not.toMatch(/Debug/);
	});
});
