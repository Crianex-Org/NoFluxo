import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/svelte';
import DesempenhoCard from './DesempenhoCard.svelte';

afterEach(() => cleanup());

const distribuicao = { itens: [], total: 0 };

describe('DesempenhoCard: IRA com 4 casas, sem arredondar', () => {
	it('mostra o último IRA cortado na 4ª casa (3,45678 → 3,4567)', () => {
		render(DesempenhoCard, {
			distribuicao,
			taxaAprovacao: null,
			trajetoria: {
				pontos: [
					{ periodo: '2025.1', ira: 3 },
					{ periodo: '2025.2', ira: 3.45678 }
				],
				tendencia: 'alta'
			}
		});
		expect(screen.getByText('3,4567')).toBeTruthy();
		expect(screen.queryByText('3,4568')).toBeNull();
		expect(
			screen.getByLabelText('Trajetória do IRA: de 3,0000 em 2025.1 a 3,4567 em 2025.2')
		).toBeTruthy();
	});
});
