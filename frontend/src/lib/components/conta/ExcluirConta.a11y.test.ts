// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/svelte';
import axe from 'axe-core';

const ESPERADO = '11111111-2222-4333-8444-555555555555';
const OUTRO = '99999999-2222-4333-8444-555555555555';

const mocks = vi.hoisted(() => ({
	getSession: vi.fn(),
	signOut: vi.fn(async () => ({ error: null })),
	obterResumo: vi.fn(),
	solicitarExclusao: vi.fn(),
	consultarStatus: vi.fn(),
	acompanharStatus: vi.fn(),
	reautenticarComSenha: vi.fn(),
	enviarCodigoEmail: vi.fn(),
	verificarCodigoEmail: vi.fn()
}));

vi.mock('$env/static/public', () => ({ PUBLIC_API_URL: 'http://api.test' }));
vi.mock('$app/stores', async () => {
	const { readable } = await import('svelte/store');
	return { page: readable({ url: new URL('http://localhost/excluir-conta') }) };
});
vi.mock('$lib/supabase/client', () => ({
	createSupabaseBrowserClient: () => ({ auth: { getSession: mocks.getSession, signOut: mocks.signOut } })
}));
vi.mock('$lib/services/conta-exclusao.service', async (orig) => {
	const real = await orig<typeof import('$lib/services/conta-exclusao.service')>();
	return {
		...real,
		obterResumo: mocks.obterResumo,
		solicitarExclusao: mocks.solicitarExclusao,
		consultarStatus: mocks.consultarStatus,
		acompanharStatus: mocks.acompanharStatus
	};
});
vi.mock('$lib/services/reautenticar', async (orig) => {
	const real = await orig<typeof import('$lib/services/reautenticar')>();
	return {
		...real,
		reautenticarComSenha: mocks.reautenticarComSenha,
		enviarCodigoEmail: mocks.enviarCodigoEmail,
		verificarCodigoEmail: mocks.verificarCodigoEmail
	};
});

import { authStore } from '$lib/stores/auth';
import Pagina from '../../../routes/excluir-conta/+page.svelte';
import ExcluirContaFluxo from './ExcluirContaFluxo.svelte';

function sessao(id = ESPERADO, providers = ['email']) {
	return {
		data: {
			session: {
				access_token: 'a.b.c',
				user: { id, email: 'aluno@exemplo.com', app_metadata: { providers } }
			}
		}
	};
}

function logar() {
	authStore.setUser({ idUser: 1, email: 'aluno@exemplo.com', nomeCompleto: 'A' } as never);
}

async function ateConfirmar() {
	render(Pagina);
	await screen.findByText(/conectado como/i);
	await fireEvent.click(screen.getByRole('button', { name: 'Continuar' }));
	await fireEvent.input(await screen.findByLabelText('Senha'), { target: { value: 'segredo' } });
	await fireEvent.click(screen.getByRole('button', { name: /confirmar com a senha/i }));
	await screen.findByText(/Passo 2 de 2/);
}

afterEach(() => cleanup());

beforeEach(() => {
	vi.clearAllMocks();
	sessionStorage.clear();
	window.history.replaceState({}, '', '/excluir-conta');
	mocks.getSession.mockResolvedValue(sessao());
	mocks.obterResumo.mockResolvedValue({
		tipo: 'ok',
		resumo: { bloqueio: null, contagens: { comentarios: 2 } }
	});
	mocks.consultarStatus.mockResolvedValue({ tipo: 'desconhecido' });
	mocks.reautenticarComSenha.mockResolvedValue({ ok: true });
	authStore.clear();
});

describe('/excluir-conta — topo fixo', () => {
	it('h1 com Project Agave, sem Crianex no título; 3 passos; vale para site e app', async () => {
		render(Pagina);
		const h1 = screen.getByRole('heading', { level: 1 });
		expect(h1.textContent).toBe('Excluir sua conta — NoFluxo e Project Agave');
		expect(h1.textContent).not.toMatch(/crianex/i);
		expect(screen.getByText('Entre com a sua conta nesta página.')).toBeTruthy();
		expect(screen.getByText('Confirme sua identidade.')).toBeTruthy();
		expect(screen.getByText('Digite EXCLUIR e confirme.')).toBeTruthy();
		expect(screen.getByText('Vale para o site e para o app, que usam a mesma conta.')).toBeTruthy();
	});
});

describe('/excluir-conta — estados', () => {
	it('deslogado (e modo anônimo) mostra "Entrar para continuar" e o email em destaque', async () => {
		authStore.setAnonymous(true);
		render(Pagina);
		const link = await screen.findByRole('link', { name: 'Entrar para continuar' });
		expect(link.getAttribute('href')).toBe('/login?redirect=%2Fexcluir-conta');
		expect(screen.getByText(/Não consegue entrar\?/)).toBeTruthy();
	});

	it('sem violações axe (deslogado)', async () => {
		authStore.clear();
		const { container } = render(Pagina);
		await screen.findByRole('link', { name: 'Entrar para continuar' });
		const r = await axe.run(container, {
			runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag22aa'] },
			rules: { 'color-contrast': { enabled: false }, 'landmark-one-main': { enabled: false }, region: { enabled: false } }
		});
		expect(r.violations).toEqual([]);
	});

	it('protocolo visível e copiável no passo 2, ANTES de qualquer POST; EXCLUIR/ excluir  habilita com o checkbox', async () => {
		logar();
		const copiar = vi.fn(async () => {});
		Object.defineProperty(navigator, 'clipboard', { value: { writeText: copiar }, configurable: true });
		await ateConfirmar();

		const protocolo = document.getElementById('protocolo-valor')!.textContent!;
		expect(protocolo).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
		expect(sessionStorage.getItem('excluir_conta.pedido_id')).toBe(protocolo);
		expect(mocks.solicitarExclusao).not.toHaveBeenCalled();

		await fireEvent.click(screen.getByRole('button', { name: 'Copiar protocolo' }));
		expect(copiar).toHaveBeenCalledWith(protocolo);

		const botao = screen.getByRole('button', { name: 'Excluir minha conta' }) as HTMLButtonElement;
		expect(botao.disabled).toBe(true);
		await fireEvent.input(screen.getByLabelText('Digite EXCLUIR para confirmar'), {
			target: { value: ' excluir ' }
		});
		expect(botao.disabled).toBe(true); // falta o checkbox
		await fireEvent.click(screen.getByRole('checkbox'));
		expect(botao.disabled).toBe(false);
		await fireEvent.input(screen.getByLabelText('Digite EXCLUIR para confirmar'), {
			target: { value: 'excluir conta' }
		});
		expect(botao.disabled).toBe(true);
	});

	it('troca de conta em outra aba: getSession relido devolve outro id -> nenhum POST', async () => {
		logar();
		await ateConfirmar();
		mocks.getSession.mockResolvedValue(sessao(OUTRO));
		await fireEvent.input(screen.getByLabelText('Digite EXCLUIR para confirmar'), { target: { value: 'EXCLUIR' } });
		await fireEvent.click(screen.getByRole('checkbox'));
		await fireEvent.click(screen.getByRole('button', { name: 'Excluir minha conta' }));
		await screen.findByText(/A conta conectada mudou em outra aba\. Nada foi apagado\./);
		expect(mocks.solicitarExclusao).not.toHaveBeenCalled();
	});

	it('exclusão concluída: body com user_id_esperado, tela de sucesso e signOut local', async () => {
		logar();
		mocks.solicitarExclusao.mockImplementation(async (p: { pedidoId: string }) => ({
			tipo: 'concluida',
			protocolo: p.pedidoId
		}));
		await ateConfirmar();
		await fireEvent.input(screen.getByLabelText('Digite EXCLUIR para confirmar'), { target: { value: 'EXCLUIR' } });
		await fireEvent.click(screen.getByRole('checkbox'));
		await fireEvent.click(screen.getByRole('button', { name: 'Excluir minha conta' }));
		await screen.findByText('Sua conta foi excluída');
		expect(mocks.solicitarExclusao).toHaveBeenCalledTimes(1);
		expect(mocks.solicitarExclusao.mock.calls[0][0]).toMatchObject({
			confirmacao: 'EXCLUIR',
			userIdEsperado: ESPERADO
		});
		await waitFor(() => expect(mocks.signOut).toHaveBeenCalledWith({ scope: 'local' }));
		expect(document.activeElement?.id).toBe('estado-titulo');
	});

	it('NADA_APAGADO mostra a mensagem de desconexão em todos os aparelhos', async () => {
		logar();
		mocks.solicitarExclusao.mockResolvedValue({ tipo: 'nada_apagado' });
		await ateConfirmar();
		await fireEvent.input(screen.getByLabelText('Digite EXCLUIR para confirmar'), { target: { value: 'EXCLUIR' } });
		await fireEvent.click(screen.getByRole('checkbox'));
		await fireEvent.click(screen.getByRole('button', { name: 'Excluir minha conta' }));
		const alerta = await screen.findByRole('alert');
		expect(alerta.textContent).toMatch(/Nada foi apagado\. Por segurança, você foi desconectado em todos os aparelhos/);
	});

	it('conta bloqueada por papel admin/editorial: recusa com email e sem botão Continuar', async () => {
		logar();
		mocks.obterResumo.mockResolvedValue({
			tipo: 'ok',
			resumo: { bloqueio: 'CONTA_COM_AUTORIA_EDITORIAL', contagens: {} }
		});
		render(Pagina);
		await screen.findByText(/conectado como/i);
		expect(screen.queryByRole('button', { name: 'Continuar' })).toBeNull();
		expect(screen.getByRole('alert').textContent).toMatch(/mantenedor transfere a autoria/);
	});

	it('retomada: pedido desta aba em andamento consulta o status antes de pedir login', async () => {
		sessionStorage.setItem('excluir_conta.pedido_id', '3f9c2a64-1b7e-4c1a-9d3e-2f6a8b0c1d4e');
		sessionStorage.setItem('excluir_conta.user_id_esperado', ESPERADO);
		mocks.consultarStatus.mockResolvedValue({ tipo: 'status', status: 'em_andamento' });
		mocks.acompanharStatus.mockResolvedValue({ tipo: 'concluida' });
		render(Pagina);
		await screen.findByText('Sua conta foi excluída');
		expect(mocks.consultarStatus).toHaveBeenCalled();
		expect(mocks.obterResumo).not.toHaveBeenCalled();
	});

	it('PEDIDO_ATIVO: passa a acompanhar o pedido ativo, sem novo POST', async () => {
		logar();
		const ativo = '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d';
		mocks.solicitarExclusao.mockResolvedValue({ tipo: 'pedido_ativo', pedidoId: ativo, status: 'apagando' });
		mocks.acompanharStatus.mockResolvedValue({ tipo: 'concluida' });
		await ateConfirmar();
		await fireEvent.input(screen.getByLabelText('Digite EXCLUIR para confirmar'), { target: { value: 'EXCLUIR' } });
		await fireEvent.click(screen.getByRole('checkbox'));
		await fireEvent.click(screen.getByRole('button', { name: 'Excluir minha conta' }));
		await screen.findByText('Sua conta foi excluída');
		expect(mocks.solicitarExclusao).toHaveBeenCalledTimes(1);
		expect(mocks.acompanharStatus.mock.calls[0][0]).toBe(ativo);
	});
});

describe('/excluir-conta — pedido salvo na aba (regressões da revisão)', () => {
	const PEDIDO_A = 'aaaaaaaa-2222-4333-8444-555555555555';

	it('usuário B na aba onde A concluiu: vê o resumo de B, sem signOut e sem tela de sucesso', async () => {
		sessionStorage.setItem('excluir_conta.pedido_id', PEDIDO_A);
		sessionStorage.setItem('excluir_conta.user_id_esperado', ESPERADO);
		sessionStorage.setItem(`excluir_conta.reenviado.${PEDIDO_A}`, '1');
		mocks.getSession.mockResolvedValue(sessao(OUTRO));
		mocks.consultarStatus.mockResolvedValue({ tipo: 'status', status: 'concluida' });
		logar();
		render(Pagina);
		await screen.findByText(/conectado como/i);
		expect(screen.queryByText(/Sua conta foi exclu/i)).toBeNull();
		expect(mocks.signOut).not.toHaveBeenCalled();
		expect(mocks.consultarStatus).not.toHaveBeenCalled();
		expect(mocks.obterResumo).toHaveBeenCalled();
		expect(sessionStorage.getItem('excluir_conta.pedido_id')).toBeNull();
		expect(sessionStorage.getItem('excluir_conta.user_id_esperado')).toBeNull();
		expect(sessionStorage.getItem(`excluir_conta.reenviado.${PEDIDO_A}`)).toBeNull();
	});

	it('sucesso limpa as chaves guardadas e mantém o protocolo na tela', async () => {
		sessionStorage.setItem('excluir_conta.pedido_id', PEDIDO_A);
		sessionStorage.setItem('excluir_conta.user_id_esperado', ESPERADO);
		mocks.consultarStatus.mockResolvedValue({ tipo: 'status', status: 'concluida' });
		render(ExcluirContaFluxo);
		await screen.findByText('Sua conta foi excluída');
		expect(screen.getByText(/desinstale o app Project Agave/)).toBeTruthy();
		expect(screen.getByText(PEDIDO_A)).toBeTruthy();
		expect(sessionStorage.getItem('excluir_conta.pedido_id')).toBeNull();
		expect(sessionStorage.getItem('excluir_conta.user_id_esperado')).toBeNull();
	});

	it('NADA_APAGADO limpa as chaves guardadas', async () => {
		sessionStorage.setItem('excluir_conta.pedido_id', PEDIDO_A);
		sessionStorage.setItem('excluir_conta.user_id_esperado', ESPERADO);
		mocks.consultarStatus.mockResolvedValue({ tipo: 'status', status: 'falhou_sem_efeito' });
		render(Pagina);
		await screen.findByText('Nada foi apagado');
		expect(sessionStorage.getItem('excluir_conta.pedido_id')).toBeNull();
		expect(sessionStorage.getItem('excluir_conta.user_id_esperado')).toBeNull();
	});

	it('PEDIDO_ENCERRADO: descarta o pedido antigo e segue com protocolo novo', async () => {
		logar();
		mocks.solicitarExclusao.mockResolvedValue({ tipo: 'pedido_encerrado' });
		await ateConfirmar();
		const antigo = document.getElementById('protocolo-valor')!.textContent!;
		sessionStorage.setItem(`excluir_conta.reenviado.${antigo}`, '1');
		await fireEvent.input(screen.getByLabelText('Digite EXCLUIR para confirmar'), { target: { value: 'EXCLUIR' } });
		await fireEvent.click(screen.getByRole('checkbox'));
		await fireEvent.click(screen.getByRole('button', { name: 'Excluir minha conta' }));
		await waitFor(() => expect(document.getElementById('protocolo-valor')!.textContent).not.toBe(antigo));
		expect(sessionStorage.getItem(`excluir_conta.reenviado.${antigo}`)).toBeNull();
		expect(sessionStorage.getItem('excluir_conta.pedido_id')).toBe(
			document.getElementById('protocolo-valor')!.textContent
		);
	});

	it('polling com 404 (pedido nunca chegou ao servidor): "nada foi registrado", não a tela de 24 h', async () => {
		sessionStorage.setItem('excluir_conta.pedido_id', PEDIDO_A);
		sessionStorage.setItem('excluir_conta.user_id_esperado', ESPERADO);
		mocks.consultarStatus.mockResolvedValue({ tipo: 'erro' }); // ex.: 429 na checagem inicial
		logar();
		mocks.acompanharStatus.mockResolvedValue({ tipo: 'desconhecido' });
		mocks.solicitarExclusao.mockResolvedValue({ tipo: 'em_andamento', pedidoId: PEDIDO_A });
		await ateConfirmar();
		await fireEvent.input(screen.getByLabelText('Digite EXCLUIR para confirmar'), { target: { value: 'EXCLUIR' } });
		await fireEvent.click(screen.getByRole('checkbox'));
		await fireEvent.click(screen.getByRole('button', { name: 'Excluir minha conta' }));
		await screen.findByText('O pedido não foi registrado');
		expect(screen.queryByText(/Vamos terminar automaticamente/)).toBeNull();
		expect(screen.getByRole('link', { name: 'Tentar de novo' })).toBeTruthy();
		expect(mocks.signOut).not.toHaveBeenCalled();
		expect(sessionStorage.getItem('excluir_conta.pedido_id')).toBeNull();
	});
});
