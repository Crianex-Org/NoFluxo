import { describe, it, expect } from 'vitest';
import { resolvePostLoginRedirect, buildGoogleRedirectTo, rotaPrimeiroAcesso } from './post-login-redirect';

describe('rotaPrimeiroAcesso', () => {
	it('leva o destino codificado em ?next= e, sem destino, vai só para a página', () => {
		expect(rotaPrimeiroAcesso('/planejamento?aba=grade')).toBe(
			'/primeiro-acesso?next=%2Fplanejamento%3Faba%3Dgrade'
		);
		expect(rotaPrimeiroAcesso('')).toBe('/primeiro-acesso');
		expect(rotaPrimeiroAcesso()).toBe('/primeiro-acesso');
	});
});

describe('resolvePostLoginRedirect', () => {
	it('honra um redirect explícito interno válido, com ou sem fluxograma salvo', () => {
		expect(resolvePostLoginRedirect('/plano-formatura', false)).toBe('/plano-formatura');
		expect(resolvePostLoginRedirect('/plano-formatura', true)).toBe('/plano-formatura');
	});

	it('ignora redirect externo/malicioso e cai no fallback baseado em ter fluxograma', () => {
		expect(resolvePostLoginRedirect('https://evil.com', false)).toBe('/upload-historico');
		expect(resolvePostLoginRedirect('//evil.com', true)).toBe('/meu-fluxograma');
	});

	it('recusa barra invertida, que o navegador normaliza para "/" (/\\evil.com)', () => {
		expect(resolvePostLoginRedirect('/\\evil.com', false)).toBe('/upload-historico');
		expect(resolvePostLoginRedirect('/\\evil.com', true)).toBe('/meu-fluxograma');
		expect(resolvePostLoginRedirect('/ok\\evil.com', true)).toBe('/meu-fluxograma');
	});

	it('sem redirect explícito, manda usuário com fluxograma salvo para /meu-fluxograma', () => {
		expect(resolvePostLoginRedirect('', true)).toBe('/meu-fluxograma');
	});

	it('sem redirect explícito, manda usuário sem fluxograma salvo para /upload-historico', () => {
		expect(resolvePostLoginRedirect('', false)).toBe('/upload-historico');
	});
});

describe('buildGoogleRedirectTo (botão Google do LoginForm)', () => {
	it('repassa o redirect interno codificado em /auth/callback?next=', () => {
		expect(buildGoogleRedirectTo('https://no-fluxo.crianex.com', '/excluir-conta')).toBe(
			'https://no-fluxo.crianex.com/auth/callback?next=%2Fexcluir-conta'
		);
		expect(buildGoogleRedirectTo('http://localhost:5173', '/a?b=1&c=2')).toBe(
			'http://localhost:5173/auth/callback?next=%2Fa%3Fb%3D1%26c%3D2'
		);
	});

	it('sem redirect ou com redirect perigoso devolve undefined (usa o callback padrão)', () => {
		expect(buildGoogleRedirectTo('https://x.com', '')).toBeUndefined();
		expect(buildGoogleRedirectTo('https://x.com', '//evil.com')).toBeUndefined();
		expect(buildGoogleRedirectTo('https://x.com', 'https://evil.com')).toBeUndefined();
		expect(buildGoogleRedirectTo('https://x.com', '/\\evil.com')).toBeUndefined();
	});
});
