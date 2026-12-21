import { describe, expect, it } from 'vitest';
import { resolverUnidade, type UnidadeRow } from './unidade';

const porId = new Map<number, UnidadeRow>(
	[
		{ id_unidade: 410, nome: 'FACULDADE DE CIÊNCIAS DA SAÚDE', sigla: 'FCS', id_unidade_pai: 69 },
		{ id_unidade: 422, nome: 'DEPTO ENFERMAGEM', sigla: 'ENF', id_unidade_pai: 410 },
		{ id_unidade: 69, nome: 'REITORIA', sigla: 'GRE', id_unidade_pai: null }
	].map((u) => [u.id_unidade, u])
);

describe('resolverUnidade', () => {
	it('de um departamento sobe para a faculdade', () => {
		expect(resolverUnidade(422, porId)).toEqual({
			sigla: 'FCS',
			nome: 'FACULDADE DE CIÊNCIAS DA SAÚDE'
		});
	});

	it('faculdade fica nela mesma, sem subir para a reitoria', () => {
		expect(resolverUnidade(410, porId)?.sigla).toBe('FCS');
	});

	it('sem unidade conhecida devolve null', () => {
		expect(resolverUnidade(null, porId)).toBeNull();
		expect(resolverUnidade(999, porId)).toBeNull();
	});
});
