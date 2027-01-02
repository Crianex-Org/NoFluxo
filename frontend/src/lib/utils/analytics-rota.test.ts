import { describe, expect, it } from 'vitest';
import { deveRegistrarRota, normalizarRotaAnalytics, ROTA_NAO_ENCONTRADA } from './analytics-rota';

describe('normalizarRotaAnalytics', () => {
	it('tira grupos de layout e troca parâmetros pelo nome', () => {
		expect(normalizarRotaAnalytics('/(protected)/plano-formatura')).toBe('/plano-formatura');
		expect(normalizarRotaAnalytics('/meu-fluxograma/[courseName]')).toBe('/meu-fluxograma/:courseName');
		expect(normalizarRotaAnalytics('/(protected)/admin/[[aba]]')).toBe('/admin/:aba');
		expect(normalizarRotaAnalytics('/docs/[...resto]')).toBe('/docs/:resto');
		expect(normalizarRotaAnalytics('/x/[id=inteiro]')).toBe('/x/:id');
	});

	it('raiz e rota sem página', () => {
		expect(normalizarRotaAnalytics('/')).toBe('/');
		expect(normalizarRotaAnalytics('/(protected)')).toBe('/');
		expect(normalizarRotaAnalytics(null)).toBe(ROTA_NAO_ENCONTRADA);
		expect(normalizarRotaAnalytics(undefined)).toBe(ROTA_NAO_ENCONTRADA);
	});

	it('o que não cabe no formato do banco vira /outros', () => {
		expect(normalizarRotaAnalytics('/página-com-acento')).toBe('/outros');
		expect(normalizarRotaAnalytics('/' + 'a'.repeat(90))).toBe('/outros');
	});
});

describe('deveRegistrarRota', () => {
	it('ignora admin, dev e callback de login', () => {
		expect(deveRegistrarRota('/admin')).toBe(false);
		expect(deveRegistrarRota('/admin/dashboard')).toBe(false);
		expect(deveRegistrarRota('/dev/impersonar')).toBe(false);
		expect(deveRegistrarRota('/auth/callback')).toBe(false);
	});

	it('conta o resto, inclusive rotas que só começam parecido', () => {
		expect(deveRegistrarRota('/')).toBe(true);
		expect(deveRegistrarRota('/perfil')).toBe(true);
		expect(deveRegistrarRota('/administracao')).toBe(true);
	});
});
