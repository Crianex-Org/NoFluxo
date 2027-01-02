import { describe, expect, it } from 'vitest';
import { nomeCookieSessao } from './nome-cookie-sessao';

describe('nomeCookieSessao', () => {
	it('mantém o nome em produção, para não deslogar ninguém', () => {
		expect(nomeCookieSessao('https://lijmhbstgdinsukovyfl.supabase.co')).toBe('sb-auth-token');
	});

	it('separa a sessão do Supabase local, que não vale em produção', () => {
		expect(nomeCookieSessao('http://127.0.0.1:54321')).toBe('sb-local-auth-token');
		expect(nomeCookieSessao('http://localhost:54321')).toBe('sb-local-auth-token');
	});
});
