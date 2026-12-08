import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const fonte = readFileSync(new URL('./+page.svelte', import.meta.url), 'utf8');

/**
 * A lista de /fluxogramas tem um card por curso, não por matriz. O filtro
 * "Ativas / Inativas" comparava um campo que a lista nunca preenche, então
 * qualquer escolha zerava a tela ("Nenhum curso encontrado").
 */
describe('/fluxogramas — filtros', () => {
	it('não oferece filtro por situação da matriz', () => {
		expect(fonte).not.toContain('Filtrar por situação da matriz');
		expect(fonte).not.toMatch(/selectedStatus|statusOptions/);
	});

	it('mantém os filtros que a lista consegue aplicar', () => {
		expect(fonte).toContain('selectedTurno');
		expect(fonte).toContain('turnoOptions');
	});
});
