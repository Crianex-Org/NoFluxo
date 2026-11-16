import { describe, expect, it } from 'vitest';
import { linhasTemas, rotuloTema } from './ia-perguntas';

describe('ia-perguntas', () => {
	it('rótulo em português; tema desconhecido aparece como veio', () => {
		expect(rotuloTema('pre_requisitos')).toBe('Pré-requisitos');
		expect(rotuloTema('tema_novo')).toBe('tema_novo');
	});

	it('percentual sobre o total do ranking e barra relativa ao maior tema', () => {
		const linhas = linhasTemas({
			por_tema: [
				{ tema: 'optativas', perguntas: 60, automaticas: 45, exemplos: [] },
				{ tema: 'pre_requisitos', perguntas: 30, automaticas: 0, exemplos: ['o que cálculo 1 libera?'] },
				{ tema: 'formatura', perguntas: 10, automaticas: 0, exemplos: [] }
			]
		});
		expect(linhas.map((l) => [l.rotulo, l.pct, l.barra, l.digitadas])).toEqual([
			['Escolher optativas', 60, 100, 15],
			['Pré-requisitos', 30, 50, 30],
			['Quanto falta para formar', 10, 17, 10]
		]);
	});

	it('sem perguntas não divide por zero', () => {
		expect(linhasTemas({ por_tema: [] })).toEqual([]);
	});
});
