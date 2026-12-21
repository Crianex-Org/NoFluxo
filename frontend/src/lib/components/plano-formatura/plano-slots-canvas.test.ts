import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// O canvas (xyflow) não monta no Node: aqui, a fiação. O card está em
// SvelteFlowSlotNode.a11y.test.ts e as horas do cabeçalho em
// plano-formatura.integralizacao.test.ts.
const flow = readFileSync(new URL('./PlannerSvelteFlow.svelte', import.meta.url), 'utf8');

describe('slots de optativa/complementar no canvas do Plano de Formatura', () => {
	// O cabeçalho mostrava "420h" com só 180h de matérias visíveis: os slots
	// contavam nas horas, mas só a visão em lista os desenhava.
	it('registra o nó de slot', () => {
		expect(flow).toContain("import SvelteFlowSlotNode from './SvelteFlowSlotNode.svelte'");
		expect(flow).toMatch(/slot: SvelteFlowSlotNode/);
	});

	it('cria um nó para cada item sem código (slot) dos semestres do plano', () => {
		expect(flow).toContain("type: 'slot'");
		expect(flow).toContain('data: { slot: item }');
	});

	it('coluna de verão vazia (verão no calendário, nada ofertado) avisa no cabeçalho', () => {
		expect(flow).toContain('avisoVeraoVazio(semestre)');
	});
});
