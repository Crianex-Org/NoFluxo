import { describe, it, expect } from 'vitest';
import { ehUniversidade, universidadesDisponiveis } from './universidades';

describe('universidadesDisponiveis', () => {
	it('sem PUBLIC_UNIVERSIDADES oferece só a UnB (a produção não pergunta nada)', () => {
		expect(universidadesDisponiveis(undefined)).toEqual(['unb']);
		expect(universidadesDisponiveis('')).toEqual(['unb']);
	});

	it('lê a lista na ordem dada, sem repetição, ignorando caixa, espaços e valores desconhecidos', () => {
		expect(universidadesDisponiveis(' UFRN, unb ,ufrn,usp')).toEqual(['ufrn', 'unb']);
		expect(universidadesDisponiveis('usp')).toEqual(['unb']);
	});
});

describe('ehUniversidade', () => {
	it('aceita só os valores do enum do banco', () => {
		expect(ehUniversidade('unb')).toBe(true);
		expect(ehUniversidade('ufrn')).toBe(true);
		expect(ehUniversidade('UFRN')).toBe(false);
		expect(ehUniversidade('toString')).toBe(false);
		expect(ehUniversidade(null)).toBe(false);
	});
});
