import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';

/**
 * #320: a seção "Disciplinas planejadas" saiu do fluxograma. O que ficou no lugar
 * é só a barra de "Salvar no perfil", que aparece quando há alteração pendente.
 * (Plano de Formatura e Montador de Grade não têm nada a ver com isto e ficam.)
 */
const fonte = (url: URL) => readFileSync(url, 'utf8');

const PAGINA_PROPRIA = new URL('./+page.svelte', import.meta.url);
const PAGINA_CURSO = new URL('./[courseName]/+page.svelte', import.meta.url);
const SECAO_ANTIGA = new URL(
	'../../lib/components/fluxograma/dashboard/OptativasAdicionadasSection.svelte',
	import.meta.url
);
const BARRA_SALVAR = new URL(
	'../../lib/components/fluxograma/dashboard/AlteracoesPendentesSection.svelte',
	import.meta.url
);
const CARD_HORAS = new URL(
	'../../lib/components/fluxograma/dashboard/CargaHorariaDashboard.svelte',
	import.meta.url
);
const MODAL_MATERIA = new URL(
	'../../lib/components/fluxograma/modal/SubjectDetailsModal.svelte',
	import.meta.url
);

describe('fluxograma sem a seção "Disciplinas planejadas"', () => {
	it.each([
		['/meu-fluxograma', PAGINA_PROPRIA],
		['/meu-fluxograma/[courseName]', PAGINA_CURSO]
	])('%s não monta mais a seção', (_rota, pagina) => {
		const f = fonte(pagina);
		expect(f).not.toContain('OptativasAdicionadasSection');
		expect(f).not.toContain('optativasAdicionadas.length');
		expect(f).toContain('<AlteracoesPendentesSection />');
	});

	it('o componente antigo foi apagado', () => {
		expect(existsSync(SECAO_ANTIGA)).toBe(false);
	});

	it('a barra que ficou só aparece com alteração pendente e não fala em planejada', () => {
		const f = fonte(BARRA_SALVAR);
		expect(f).toContain('{#if store.precisaSalvarPerfil && !store.state.isAnonymous}');
		expect(f).toContain('store.salvarAlteracoesPerfil()');
		expect(f).not.toMatch(/planejad/i);
	});

	it('o card de carga horária não soma mais horas "planejadas"', () => {
		const f = fonte(CARD_HORAS);
		expect(f).not.toMatch(/planej/i);
		// O percentual do anel e o texto vêm só do realizado.
		expect(f).toContain('circleProgress(cat.pct, 24)');
		expect(f).toContain('{formatarValor(cat.realizado, unidade)} / {formatarValor(cat.exigido, unidade)}');
	});

	it('o modal da matéria remove a optativa pelo método que continua no store', () => {
		const f = fonte(MODAL_MATERIA);
		expect(f).toContain('await store.removeOptativa(materia.codigoMateria)');
		expect(f).not.toContain('removeOptativaPlanejada');
	});
});
