import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';

/**
 * #320: a seção "Disciplinas planejadas" saiu do fluxograma. O que ficou no lugar
 * é só a barra de "Salvar no perfil", que aparece quando há alteração pendente.
 * (Plano de Formatura e Montador de Grade não têm nada a ver com isto e ficam.)
 */
const ler = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8');

const PAGINAS = ['./+page.svelte', './[courseName]/+page.svelte'];
const DASHBOARD = '../../lib/components/fluxograma/dashboard/';

describe('fluxograma sem a seção "Disciplinas planejadas"', () => {
	it.each(PAGINAS)('%s não monta mais a seção', (pagina) => {
		const fonte = ler(pagina);
		expect(fonte).not.toContain('OptativasAdicionadasSection');
		expect(fonte).not.toContain('optativasAdicionadas.length');
		expect(fonte).toContain('<AlteracoesPendentesSection />');
	});

	it('o componente antigo foi apagado', () => {
		expect(existsSync(new URL(`${DASHBOARD}OptativasAdicionadasSection.svelte`, import.meta.url))).toBe(
			false
		);
	});

	it('a barra que ficou não fala em disciplina planejada', () => {
		expect(ler(`${DASHBOARD}AlteracoesPendentesSection.svelte`)).not.toMatch(/planejad/i);
	});

	it('o card de carga horária não soma mais horas "planejadas"', () => {
		expect(ler(`${DASHBOARD}CargaHorariaDashboard.svelte`)).not.toMatch(/planej/i);
	});
});
