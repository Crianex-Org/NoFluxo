import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/svelte';
import type { CursoModel } from '$lib/types/curso';
import type { IntegralizacaoResult } from '$lib/types/matriz';
import type { DadosFluxogramaUser } from '$lib/types/user';
import ProgressSummaryBar from './ProgressSummaryBar.svelte';

afterEach(() => cleanup());

const courseData = { materias: [] } as unknown as CursoModel;
const userFluxograma = {
	nomeCurso: 'Curso atual',
	ira: 4.1234,
	matricula: '',
	horasIntegralizadas: 0,
	suspensoes: [],
	anoAtual: '2026.2',
	matrizCurricular: 'ORIGEM',
	semestreAtual: 5,
	dadosFluxograma: []
} as DadosFluxogramaUser;

describe('ProgressSummaryBar na simulação de outro curso', () => {
	it('no próprio curso mostra semestre e IRA, sem o selo', () => {
		render(ProgressSummaryBar, { courseData, userFluxograma });
		expect(screen.getByLabelText('Resumo de progresso')).toBeTruthy();
		expect(screen.queryByText('Curso pretendido')).toBeNull();
		expect(screen.getByText('5º')).toBeTruthy();
		expect(screen.getByText('IRA')).toBeTruthy();
	});

	it('na simulação mostra o selo e esconde semestre e IRA, que são do curso atual', () => {
		render(ProgressSummaryBar, { courseData, userFluxograma, isSimulacao: true });
		expect(screen.getByLabelText('Resumo de progresso no curso pretendido')).toBeTruthy();
		expect(screen.getByText('Curso pretendido')).toBeTruthy();
		expect(screen.queryByText('5º')).toBeNull();
		expect(screen.queryByText('IRA')).toBeNull();
	});
});

describe('ProgressSummaryBar: percentual de integralização', () => {
	it('69,83% aparece como 69%, sem arredondar para cima', () => {
		const integralizacao = {
			exigido: { chTotal: 3849 },
			realizado: { chTotal: 2688 }
		} as unknown as IntegralizacaoResult;
		render(ProgressSummaryBar, { courseData, userFluxograma, integralizacao });
		expect(screen.getByText('· 69%')).toBeTruthy();
		expect(screen.queryByText('· 70%')).toBeNull();
	});
});
