import { describe, it, expect } from 'vitest';
import { decideProtectedRouteAccess, isPublicRoute } from './authGuard';
import type { AuthState } from '$lib/types/auth';

type GuardState = Pick<AuthState, 'isAuthenticated' | 'isAnonymous' | 'user'>;

const loggedOut: GuardState = { isAuthenticated: false, isAnonymous: false, user: null };
const anonymous: GuardState = { isAuthenticated: false, isAnonymous: true, user: null };

function realUser(
	overrides: { isAdmin?: boolean; adminRole?: 'admin' | 'superadmin' | null; adminScopes?: string[] } = {}
): GuardState {
	return {
		isAuthenticated: true,
		isAnonymous: false,
		user: {
			idUser: 1,
			email: 'a@a.com',
			nomeCompleto: 'A',
			isAdmin: overrides.isAdmin ?? false,
			adminRole: overrides.adminRole ?? null,
			adminScopes: overrides.adminScopes ?? []
		}
	};
}

describe('decideProtectedRouteAccess', () => {
	it('bloqueia usuário deslogado em qualquer rota protegida', () => {
		expect(decideProtectedRouteAccess('/assistente', loggedOut)).toEqual({
			action: 'redirect',
			to: '/login?redirect=%2Fassistente'
		});
	});

	it('permite anônimo em /assistente', () => {
		expect(decideProtectedRouteAccess('/assistente', anonymous)).toEqual({ action: 'allow' });
	});

	// #469: visitante enviava o PDF, processava tudo e só falhava ao salvar.
	it('bloqueia anônimo em /upload-historico (importar histórico exige conta real)', () => {
		expect(decideProtectedRouteAccess('/upload-historico', anonymous)).toEqual({
			action: 'redirect',
			to: '/login?redirect=%2Fupload-historico'
		});
	});

	it('bloqueia anônimo em /plano-formatura e /suporte (exigem conta real)', () => {
		expect(decideProtectedRouteAccess('/plano-formatura', anonymous)).toEqual({
			action: 'redirect',
			to: '/login?redirect=%2Fplano-formatura'
		});
		expect(decideProtectedRouteAccess('/suporte', anonymous)).toEqual({
			action: 'redirect',
			to: '/login?redirect=%2Fsuporte'
		});
	});

	it('bloqueia anônimo e deslogado em /simulador-ira (exige conta real)', () => {
		const esperado = { action: 'redirect', to: '/login?redirect=%2Fsimulador-ira' };
		expect(decideProtectedRouteAccess('/simulador-ira', anonymous)).toEqual(esperado);
		expect(decideProtectedRouteAccess('/simulador-ira', loggedOut)).toEqual(esperado);
	});

	it('permite conta real em /simulador-ira', () => {
		expect(decideProtectedRouteAccess('/simulador-ira', realUser())).toEqual({ action: 'allow' });
	});

	it('permite conta real (sem escopo admin) em /plano-formatura e /suporte', () => {
		expect(decideProtectedRouteAccess('/plano-formatura', realUser())).toEqual({ action: 'allow' });
		expect(decideProtectedRouteAccess('/suporte', realUser())).toEqual({ action: 'allow' });
	});

	// Regressão: "Enviar Novamente" no fluxograma apaga o fluxograma e manda para
	// /upload-historico. Se o guard mandasse essa rota para /suporte (o destino do
	// access_denied), o aluno cairia na tela de chamados sem entender por quê.
	it('permite /upload-historico para conta real, admin ou não', () => {
		expect(decideProtectedRouteAccess('/upload-historico', realUser())).toEqual({
			action: 'allow'
		});
		expect(
			decideProtectedRouteAccess('/upload-historico', realUser({ isAdmin: true, adminScopes: [] }))
		).toEqual({ action: 'allow' });
		expect(
			decideProtectedRouteAccess(
				'/upload-historico',
				realUser({ isAdmin: true, adminScopes: ['tickets'] })
			)
		).toEqual({ action: 'allow' });
	});

	it('bloqueia anônimo em rota admin — corrige o bypass que existia no checkAuth central', () => {
		expect(decideProtectedRouteAccess('/admin/dashboard', anonymous)).toEqual({
			action: 'redirect',
			to: '/login?redirect=%2Fadmin%2Fdashboard'
		});
	});

	it('bloqueia conta real sem o escopo admin necessário', () => {
		expect(
			decideProtectedRouteAccess('/admin/dashboard', realUser({ isAdmin: true, adminScopes: ['tickets'] }))
		).toEqual({ action: 'redirect', to: '/suporte?error=access_denied' });
	});

	it('permite conta real com o escopo admin necessário; superadmin passa em qualquer escopo', () => {
		expect(
			decideProtectedRouteAccess('/admin/dashboard', realUser({ isAdmin: true, adminScopes: ['dashboard'] }))
		).toEqual({ action: 'allow' });
		expect(
			decideProtectedRouteAccess('/admin/tickets', realUser({ isAdmin: true, adminScopes: ['dashboard'] }))
		).toEqual({ action: 'redirect', to: '/suporte?error=access_denied' });
		expect(
			decideProtectedRouteAccess('/admin/tickets', realUser({ isAdmin: true, adminRole: 'superadmin' }))
		).toEqual({ action: 'allow' });
	});
});

describe('superadmin-only studies workspace',()=>{
 it('rejects regular admin even with studies and dashboard scopes',()=>{expect(decideProtectedRouteAccess('/admin/estudos',realUser({isAdmin:true,adminRole:'admin',adminScopes:['studies','dashboard']})).action).toBe('redirect');});
 it('allows superadmin and rejects anonymous deep links',()=>{expect(decideProtectedRouteAccess('/admin/estudos/autoria',realUser({isAdmin:true,adminRole:'superadmin'}))).toEqual({action:'allow'});expect(decideProtectedRouteAccess('/admin/estudos',anonymous).action).toBe('redirect');});
});

describe('isPublicRoute', () => {
	it('abre sem login as páginas do app ligadas pelas lojas', () => {
		expect(isPublicRoute('/estudos/privacidade')).toBe(true);
		expect(isPublicRoute('/estudos/suporte')).toBe(true);
		expect(isPublicRoute('/estudos/regras')).toBe(true);
		expect(isPublicRoute('/estudos/regras/')).toBe(true);
		expect(isPublicRoute('/estudos/suporte/')).toBe(true);
		expect(isPublicRoute('/estudos/outra')).toBe(false);
	});

	it('abre /excluir-conta sem login (o Google Play exige URL acessível deslogado)', () => {
		expect(isPublicRoute('/excluir-conta')).toBe(true);
		expect(isPublicRoute('/excluir-conta/')).toBe(true);
		expect(isPublicRoute('/excluir-conta/outra')).toBe(false);
	});

	// Há login, mas ainda não há linha em public.users: o guard trataria como deslogado.
	it('abre /primeiro-acesso, que confere a sessão por conta própria', () => {
		expect(isPublicRoute('/primeiro-acesso')).toBe(true);
	});
});
