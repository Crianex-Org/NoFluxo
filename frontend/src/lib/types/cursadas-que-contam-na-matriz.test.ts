import { describe, expect, it } from 'vitest';
import { cursadasQueContamNaMatriz, type EquivalenciaModel } from './equivalencia';
import { codigoNaMatriz, isModuloLivre, type MateriaModel } from './materia';

const logica = (origem: string, expressaoLogica: unknown) =>
	({ codigoMateriaOrigem: origem, expressao: '', expressaoLogica }) as EquivalenciaModel;
const texto = (origem: string, expressao: string) =>
	({ codigoMateriaOrigem: origem, expressao, expressaoLogica: null }) as EquivalenciaModel;

const opt = new Set(['OPT0001']);
const e = { operador: 'E', condicoes: ['AAA0001', 'BBB0001'] };
const mapear = (eqs: EquivalenciaModel[], concluidas: string[], cursando: string[] = []) => [
	...cursadasQueContamNaMatriz(opt, eqs, new Set(concluidas), new Set(cursando), [])
];

describe('cursadasQueContamNaMatriz: equivalências', () => {
	it('só origem da matriz; a cursada aponta para ela', () => {
		const mapa = cursadasQueContamNaMatriz(
			opt,
			[logica('OPT0001', 'FOR0001'), logica('OBR0001', 'FOR0002')],
			new Set(['FOR0001', 'FOR0002']),
			new Set(),
			[]
		);
		expect([...mapa]).toEqual([['FOR0001', 'OPT0001']]);
	});

	it('E incompleto não consome, mesmo com a origem cumprida por outro caminho', () => {
		expect(mapear([logica('OPT0001', e)], ['AAA0001', 'OPT0001'])).toEqual([]);
		expect(mapear([logica('OPT0001', e), logica('OPT0001', 'CCC0001')], ['AAA0001', 'CCC0001'])).toEqual([
			['CCC0001', 'OPT0001']
		]);
	});

	it('E completo consome as duas', () => {
		expect(mapear([logica('OPT0001', e)], ['AAA0001', 'BBB0001'])).toEqual([
			['AAA0001', 'OPT0001'],
			['BBB0001', 'OPT0001']
		]);
	});

	it('satisfeita só com a matéria em curso: consome só a em curso', () => {
		expect(mapear([logica('OPT0001', e)], ['AAA0001'], ['BBB0001'])).toEqual([['BBB0001', 'OPT0001']]);
	});

	it('expressão textual: todos os códigos cursados da expressão satisfeita, como na lógica', () => {
		expect(mapear([texto('OPT0001', '( AAA0001 E BBB0001 ) OU CCC0001')], ['AAA0001', 'CCC0001'])).toEqual([
			['AAA0001', 'OPT0001'],
			['CCC0001', 'OPT0001']
		]);
		expect(mapear([texto('OPT0001', 'AAA0001 E BBB0001')], ['AAA0001'])).toEqual([]);
	});
});

describe('cursadasQueContamNaMatriz: par codigoEquivalente', () => {
	const pares = (historico: { codigoMateria: string; codigoEquivalente?: string | null }[]) => [
		...cursadasQueContamNaMatriz(opt, [], new Set(), new Set(), historico)
	];

	it('nos dois sentidos, normalizando caixa e espaços', () => {
		expect(pares([{ codigoMateria: ' opt0001 ', codigoEquivalente: ' for0001 ' }])).toEqual([['FOR0001', 'OPT0001']]);
		expect(pares([{ codigoMateria: 'FOR0003', codigoEquivalente: 'OPT0001' }])).toEqual([['FOR0003', 'OPT0001']]);
	});

	it('ignora par nulo, vazio ou fora da matriz', () => {
		expect(
			pares([
				{ codigoMateria: 'OPT0001', codigoEquivalente: null },
				{ codigoMateria: 'OPT0001', codigoEquivalente: '' },
				{ codigoMateria: 'OBR0001', codigoEquivalente: 'FOR0002' }
			])
		).toEqual([]);
	});
});

describe('isModuloLivre e codigoNaMatriz', () => {
	it('quem vale optativa deixa de ser módulo livre e conta pelo código dela', () => {
		const fora = { idMateria: -1, codigoMateria: 'for0001 ' } as MateriaModel;
		expect(isModuloLivre(fora)).toBe(true);
		expect(codigoNaMatriz(fora)).toBe('FOR0001');
		const vale = { ...fora, equivaleOptativa: 'OPT0001' };
		expect(isModuloLivre(vale)).toBe(false);
		expect(codigoNaMatriz(vale)).toBe('OPT0001');
	});

	it('card da matriz (id positivo) nunca é módulo livre', () => {
		expect(isModuloLivre({ idMateria: 5 } as MateriaModel)).toBe(false);
	});
});
