import { describe, it, expect } from 'vitest';
import { ROUTES } from '$lib/config/routes';
import { buildNavEntries, isEntryActive } from './nav-config';

describe('buildNavEntries', () => {
	it.each([
		{ isAnonymous: true, hasHistorico: false },
		{ isAnonymous: false, hasHistorico: false },
		{ isAnonymous: false, hasHistorico: true }
	])('não leva para Disciplinas (#368): %o', (args) => {
		const entries = buildNavEntries(args);
		expect(entries.some((e) => isEntryActive(e, ROUTES.DISCIPLINAS))).toBe(false);
	});
});

describe('item "Mudança de Curso" no Planejamento', () => {
	const planejamento = (hasHistorico: boolean) => {
		const grupo = buildNavEntries({ isAnonymous: false, hasHistorico }).find(
			(e) => e.kind === 'group' && e.label === 'Planejamento'
		);
		return grupo?.kind === 'group' ? grupo.children : [];
	};

	it('aparece com histórico e abre o seletor no Meu Fluxograma', () => {
		const item = planejamento(true).find((c) => c.label === 'Mudança de Curso');
		expect(item?.href).toBe(`${ROUTES.MEU_FLUXOGRAMA}?mudanca=1`);
	});

	it('não aparece sem histórico (a simulação precisa dele)', () => {
		expect(planejamento(false).some((c) => c.label === 'Mudança de Curso')).toBe(false);
	});

	it('mantém os demais itens do Planejamento', () => {
		expect(planejamento(true).map((c) => c.label)).toEqual([
			'Plano de Formatura',
			'Montador de Grade',
			'Simulador de IRA',
			'Controle de Faltas',
			'Assistente IA',
			'Mudança de Curso'
		]);
	});

	it('Controle de Faltas só aparece com histórico (as disciplinas vêm dele)', () => {
		expect(planejamento(true).find((c) => c.label === 'Controle de Faltas')?.href).toBe(
			ROUTES.CONTROLE_FALTAS
		);
		expect(planejamento(false).some((c) => c.label === 'Controle de Faltas')).toBe(false);
	});
});
