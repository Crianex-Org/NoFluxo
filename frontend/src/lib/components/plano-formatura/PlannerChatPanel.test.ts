import { describe, expect, it, vi } from 'vitest';
import { render } from 'svelte/server';
import { readable } from 'svelte/store';

const estado = vi.hoisted(() => ({ plano: null as unknown }));

vi.mock('$lib/stores/plano-formatura.store.svelte', () => ({
	planoFormaturaStore: {
		get plano() {
			return estado.plano;
		},
		chatMessages: [],
		chatLoading: false,
		enviarMensagem: vi.fn()
	}
}));
vi.mock('$lib/stores/fluxograma.store.svelte', () => ({ fluxogramaStore: { state: { courseData: null } } }));
vi.mock('$lib/stores/auth', () => ({
	authStore: readable({ user: { dadosFluxograma: { semestreAtual: 8 } } })
}));
vi.mock('$lib/stores/darcy.store.svelte', () => ({ darcyStore: { novaConversa: vi.fn() } }));

import PlannerChatPanel from './PlannerChatPanel.svelte';

const texto = (html: string) =>
	html.replace(/<!--[\s\S]*?-->/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

const pesada = (codigo: string) => ({ codigo, nome: codigo, creditos: 24, dificuldadeEstimada: 9 });

describe('PlannerChatPanel: starter do semestre pesado', () => {
	it('numera pelo numeroSemestre do backend (9º, não 8º, em férias depois do 8º)', () => {
		estado.plano = {
			plano: [{ indice: 0, tipo: 'recomendado', semestre: '2027.1', numeroSemestre: 9, creditos: 24, materias: [pesada('AAA0001')] }]
		};
		const { body } = render(PlannerChatPanel, { props: { onFechar: () => {}, onRestaurar: () => {} } });
		const t = texto(body);
		// O badge passa pelo MarqueeText, que repete o texto no HTML.
		expect(t).toMatch(/Semestre (9 )+tá muito pesado/);
		expect(t).not.toMatch(/Semestre (8 )+tá muito pesado/);
	});
});
