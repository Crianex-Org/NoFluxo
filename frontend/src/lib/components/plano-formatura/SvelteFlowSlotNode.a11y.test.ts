import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/svelte';
import SvelteFlowSlotNode from './SvelteFlowSlotNode.svelte';

afterEach(() => cleanup());

const renderNode = (data: Record<string, unknown>) =>
	// NodeProps traz muito mais campos; o nó só lê `data`.
	render(SvelteFlowSlotNode, { props: { data } as never });

describe('SvelteFlowSlotNode: slot do plano no canvas', () => {
	it('mostra o slot de optativa com as horas que entram no cabeçalho do semestre', () => {
		renderNode({ slot: { tipo: 'optativa_slot', ch: 240, descricao: 'Slot de Optativa (~240h)' } });
		expect(screen.getByText(/Optativas/)).toBeTruthy();
		expect(screen.getByText('~240h')).toBeTruthy();
	});

	it('mostra o slot de atividades complementares', () => {
		renderNode({ slot: { tipo: 'complementar_slot', ch: 60, descricao: 'Atividades Complementares (~60h)' } });
		expect(screen.getAllByText(/Atividades Complementares/).length).toBeGreaterThan(0);
		expect(screen.getByText('~60h')).toBeTruthy();
	});
});
