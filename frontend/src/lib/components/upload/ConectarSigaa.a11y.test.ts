// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/svelte';
import axe from 'axe-core';

const mocks = vi.hoisted(() => ({
	obterStatus: vi.fn(),
	iniciarConexao: vi.fn(),
	concluirConexao: vi.fn(),
	conectarSigaaScrape: vi.fn(),
	desconectarSigaa: vi.fn(),
	obterVinculosSigaa: vi.fn(),
	selecionarVinculoSigaa: vi.fn(),
	importarHistoricoSigaa: vi.fn(),
	processarHistoricoSigaa: vi.fn(),
	replaceState: vi.fn()
}));

vi.mock('$env/static/public', () => ({ PUBLIC_API_URL: 'http://api.test' }));
vi.mock('$app/navigation', () => ({ replaceState: mocks.replaceState }));
vi.mock('$lib/supabase/client', () => ({
	createSupabaseBrowserClient: () => ({
		auth: { getSession: async () => ({ data: { session: { access_token: 'a.b.c' } } }) }
	})
}));
vi.mock('$lib/services/sigaa-conexao.service', async (orig) => {
	const real = await orig<typeof import('$lib/services/sigaa-conexao.service')>();
	return {
		...real,
		obterStatus: mocks.obterStatus,
		iniciarConexao: mocks.iniciarConexao,
		concluirConexao: mocks.concluirConexao,
		conectarSigaaScrape: mocks.conectarSigaaScrape,
		desconectarSigaa: mocks.desconectarSigaa,
		obterVinculosSigaa: mocks.obterVinculosSigaa,
		selecionarVinculoSigaa: mocks.selecionarVinculoSigaa,
		importarHistoricoSigaa: mocks.importarHistoricoSigaa
	};
});
vi.mock('$lib/stores/uploadStore', () => ({
	uploadStore: { processarHistoricoSigaa: mocks.processarHistoricoSigaa }
}));

import ConectarSigaa from './ConectarSigaa.svelte';

const AUTORIZACAO = `https://autenticacao.ufrn.br/authz-server/oauth/authorize?client_id=c&redirect_uri=${encodeURIComponent('https://mobile.sti.ufrn.br/callback')}&state=st-1`;
const DESCONECTADO = { disponivel: true, conectado: false, login: null, conectadoEm: null };
const CONECTADO = {
	disponivel: true,
	conectado: true,
	login: 'aluno.ufrn',
	conectadoEm: '2026-11-28T12:00:00Z',
	id_discente_externo: '1001',
	matricula: '2021001001'
};

async function semViolacoes(container: HTMLElement) {
	const r = await axe.run(container, { rules: { 'color-contrast': { enabled: false } } });
	expect(r.violations.map((v) => v.id)).toEqual([]);
}

function irPara(url: string) {
	window.history.replaceState({}, '', url);
}

let abrir: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
	vi.clearAllMocks();
	irPara('/upload-historico');
	abrir = vi.spyOn(window, 'open').mockImplementation(() => null);
});

afterEach(() => {
	cleanup();
	abrir.mockRestore();
});

describe('ConectarSigaa', () => {
	it('conta da UnB (indisponível) ou status com erro: não renderiza nada', async () => {
		mocks.obterStatus.mockResolvedValue({
			tipo: 'ok',
			valor: { ...DESCONECTADO, disponivel: false }
		});
		const a = render(ConectarSigaa);
		await waitFor(() => expect(mocks.obterStatus).toHaveBeenCalled());
		expect(a.container.textContent?.trim()).toBe('');
		cleanup();
		mocks.obterStatus.mockResolvedValue({ tipo: 'erro', codigo: 'FALHA' });
		const b = render(ConectarSigaa);
		await waitFor(() => expect(mocks.obterStatus).toHaveBeenCalledTimes(2));
		expect(b.container.textContent?.trim()).toBe('');
	});

	it('UFRN: conecta abrindo a UFRN em outra aba e colando o endereço de retorno', async () => {
		mocks.obterStatus.mockResolvedValue({ tipo: 'ok', valor: DESCONECTADO });
		mocks.iniciarConexao.mockResolvedValue({
			tipo: 'ok',
			valor: { url: AUTORIZACAO, state: 'st-1' }
		});
		mocks.concluirConexao.mockResolvedValue({ tipo: 'ok', valor: CONECTADO });
		const { container } = render(ConectarSigaa);

		await fireEvent.click(await screen.findByRole('button', { name: 'Conectar SIGAA' }));
		expect(abrir).toHaveBeenCalledWith(AUTORIZACAO, '_blank', 'noopener');
		expect(screen.getByRole('link', { name: 'Abrir o login da UFRN' }).getAttribute('href')).toBe(
			AUTORIZACAO
		);
		await semViolacoes(container);

		const campo = screen.getByLabelText('Endereço da página de retorno da UFRN');
		await fireEvent.input(campo, {
			target: { value: 'https://mobile.sti.ufrn.br/callback?code=COD123&state=st-1' }
		});
		await fireEvent.click(screen.getByRole('button', { name: 'Concluir conexão' }));

		expect(mocks.concluirConexao).toHaveBeenCalledWith(expect.anything(), {
			code: 'COD123',
			state: 'st-1'
		});
		expect(await screen.findByText('aluno.ufrn')).toBeTruthy();
		expect(screen.getByText(/Conectado como/)).toBeTruthy();
		await semViolacoes(container);
	});

	it('código colado sem state usa o state do início', async () => {
		mocks.obterStatus.mockResolvedValue({ tipo: 'ok', valor: DESCONECTADO });
		mocks.iniciarConexao.mockResolvedValue({
			tipo: 'ok',
			valor: { url: AUTORIZACAO, state: 'st-1' }
		});
		mocks.concluirConexao.mockResolvedValue({ tipo: 'ok', valor: CONECTADO });
		render(ConectarSigaa);
		await fireEvent.click(await screen.findByRole('button', { name: 'Conectar SIGAA' }));
		await fireEvent.input(screen.getByLabelText('Endereço da página de retorno da UFRN'), {
			target: { value: 'SoOCodigo' }
		});
		await fireEvent.click(screen.getByRole('button', { name: 'Concluir conexão' }));
		expect(mocks.concluirConexao).toHaveBeenCalledWith(expect.anything(), {
			code: 'SoOCodigo',
			state: 'st-1'
		});
	});

	it('aluno negou na UFRN: avisa e não chama o backend', async () => {
		mocks.obterStatus.mockResolvedValue({ tipo: 'ok', valor: DESCONECTADO });
		mocks.iniciarConexao.mockResolvedValue({
			tipo: 'ok',
			valor: { url: AUTORIZACAO, state: 'st-1' }
		});
		render(ConectarSigaa);
		await fireEvent.click(await screen.findByRole('button', { name: 'Conectar SIGAA' }));
		await fireEvent.input(screen.getByLabelText('Endereço da página de retorno da UFRN'), {
			target: { value: 'https://mobile.sti.ufrn.br/callback?error=access_denied' }
		});
		await fireEvent.click(screen.getByRole('button', { name: 'Concluir conexão' }));
		expect((await screen.findByRole('alert')).textContent).toMatch(/não autorizou/);
		expect(mocks.concluirConexao).not.toHaveBeenCalled();
		expect(screen.getByRole('button', { name: 'Conectar SIGAA' })).toBeTruthy();
	});

	it('erro do backend ao concluir volta ao botão com a mensagem', async () => {
		mocks.obterStatus.mockResolvedValue({ tipo: 'ok', valor: DESCONECTADO });
		mocks.iniciarConexao.mockResolvedValue({
			tipo: 'ok',
			valor: { url: AUTORIZACAO, state: 'st-1' }
		});
		mocks.concluirConexao.mockResolvedValue({ tipo: 'erro', codigo: 'SIGAA_RECUSOU' });
		render(ConectarSigaa);
		await fireEvent.click(await screen.findByRole('button', { name: 'Conectar SIGAA' }));
		await fireEvent.input(screen.getByLabelText('Endereço da página de retorno da UFRN'), {
			target: { value: 'https://mobile.sti.ufrn.br/callback?code=X1Y2&state=st-1' }
		});
		await fireEvent.click(screen.getByRole('button', { name: 'Concluir conexão' }));
		expect((await screen.findByRole('alert')).textContent).toMatch(/não aceitou o código/);
		expect(screen.getByRole('button', { name: 'Conectar SIGAA' })).toBeTruthy();
	});

	it('retorno direto da UFRN nesta página: tira o código do endereço e conclui', async () => {
		irPara('/upload-historico?code=DIRETO&state=st-9&x=1');
		mocks.obterStatus.mockResolvedValue({ tipo: 'ok', valor: DESCONECTADO });
		mocks.concluirConexao.mockResolvedValue({ tipo: 'ok', valor: CONECTADO });
		render(ConectarSigaa);
		await screen.findByText('aluno.ufrn');
		expect(mocks.replaceState).toHaveBeenCalledWith('/upload-historico?x=1', {});
		expect(mocks.concluirConexao).toHaveBeenCalledWith(expect.anything(), {
			code: 'DIRETO',
			state: 'st-9'
		});
	});

	it('conectado: mostra o login e desconecta', async () => {
		mocks.obterStatus.mockResolvedValue({ tipo: 'ok', valor: CONECTADO });
		mocks.desconectarSigaa.mockResolvedValue({ tipo: 'ok', valor: DESCONECTADO });
		const { container } = render(ConectarSigaa);
		expect(await screen.findByText('aluno.ufrn')).toBeTruthy();
		await semViolacoes(container);
		await fireEvent.click(screen.getByRole('button', { name: 'Desconectar' }));
		expect(await screen.findByRole('button', { name: 'Conectar SIGAA' })).toBeTruthy();
	});

	it('com vínculo: importa o histórico do SIGAA e segue o fluxo do upload', async () => {
		const dados = { extracted_data: [{ codigo: 'IMD0017' }] };
		mocks.obterStatus.mockResolvedValue({ tipo: 'ok', valor: CONECTADO });
		mocks.importarHistoricoSigaa.mockResolvedValue({
			tipo: 'ok',
			valor: { dados, foraDoCatalogo: 0 }
		});
		const { container } = render(ConectarSigaa);
		const botao = await screen.findByRole('button', { name: 'Importar histórico do SIGAA' });
		await semViolacoes(container);
		await fireEvent.click(botao);
		await waitFor(() => expect(mocks.processarHistoricoSigaa).toHaveBeenCalledWith(dados));
	});

	it('currículo fora do catálogo: avisa e não segue para o upload', async () => {
		mocks.obterStatus.mockResolvedValue({ tipo: 'ok', valor: CONECTADO });
		mocks.importarHistoricoSigaa.mockResolvedValue({ tipo: 'erro', codigo: 'CATALOGO_AUSENTE' });
		render(ConectarSigaa);
		await fireEvent.click(
			await screen.findByRole('button', { name: 'Importar histórico do SIGAA' })
		);
		expect(
			await screen.findByText(/currículo do seu curso ainda não está no NoFluxo/)
		).toBeTruthy();
		expect(mocks.processarHistoricoSigaa).not.toHaveBeenCalled();
	});

	it('UFRN: conecta diretamente via usuario e senha usando scrape', async () => {
		mocks.obterStatus.mockResolvedValue({ tipo: 'ok', valor: DESCONECTADO });
		mocks.conectarSigaaScrape.mockResolvedValue({ tipo: 'ok', valor: CONECTADO });
		const { container } = render(ConectarSigaa);

		const campoUsuario = await screen.findByLabelText('Usuário do SIGAA');
		const campoSenha = screen.getByLabelText('Senha do SIGAA');

		await fireEvent.input(campoUsuario, { target: { value: 'aluno.ufrn' } });
		await fireEvent.input(campoSenha, { target: { value: 'senha123' } });

		await semViolacoes(container);

		await fireEvent.click(screen.getByRole('button', { name: 'Conectar SIGAA' }));

		expect(mocks.conectarSigaaScrape).toHaveBeenCalledWith(expect.anything(), {
			username: 'aluno.ufrn',
			password: 'senha123'
		});
		expect(await screen.findByText('aluno.ufrn')).toBeTruthy();
		expect(screen.getByText(/Conectado como/)).toBeTruthy();
		await semViolacoes(container);
	});

	it('UFRN: quando há múltiplos vínculos, apresenta seleção e permite confirmar', async () => {
		const vinculos = [
			{
				id: '1001',
				matricula: '2021001',
				curso: 'ENGENHARIA DE SOFTWARE',
				tipo: 'GRADUAÇÃO',
				ativo: true
			},
			{
				id: '2002',
				matricula: '2024002',
				curso: 'CIÊNCIA DA COMPUTAÇÃO',
				tipo: 'GRADUAÇÃO',
				ativo: true
			}
		];
		mocks.obterStatus.mockResolvedValue({
			tipo: 'ok',
			valor: {
				...CONECTADO,
				id_discente_externo: null,
				matricula: null,
				precisa_selecionar_vinculo: true,
				vinculos
			}
		});
		mocks.selecionarVinculoSigaa.mockResolvedValue({
			tipo: 'ok',
			valor: {
				id_discente_externo: '2002',
				matricula: '2024002',
				curso: 'CIÊNCIA DA COMPUTAÇÃO',
				tipo: 'GRADUAÇÃO'
			}
		});

		const { container } = render(ConectarSigaa);

		expect(await screen.findByText('Selecione seu vínculo / curso')).toBeTruthy();
		expect(screen.getByText('ENGENHARIA DE SOFTWARE')).toBeTruthy();
		expect(screen.getByText('CIÊNCIA DA COMPUTAÇÃO')).toBeTruthy();

		await semViolacoes(container);

		const radios = screen.getAllByRole('radio');
		expect(radios).toHaveLength(2);
		await fireEvent.click(radios[1]); // Seleciona o segundo (2002)

		await fireEvent.click(screen.getByRole('button', { name: 'Confirmar vínculo' }));

		expect(mocks.selecionarVinculoSigaa).toHaveBeenCalledWith(expect.anything(), '2002');
		expect(await screen.findByText(/Matrícula: 2024002/)).toBeTruthy();
		expect(screen.getByRole('button', { name: 'Trocar vínculo / curso' })).toBeTruthy();

		await semViolacoes(container);
	});

	it('UFRN: estudante conectado pode trocar de vínculo', async () => {
		const vinculos = [
			{
				id: '1001',
				matricula: '2021001',
				curso: 'ENGENHARIA DE SOFTWARE',
				tipo: 'GRADUAÇÃO',
				ativo: true
			},
			{
				id: '2002',
				matricula: '2024002',
				curso: 'CIÊNCIA DA COMPUTAÇÃO',
				tipo: 'GRADUAÇÃO',
				ativo: true
			}
		];
		mocks.obterStatus.mockResolvedValue({ tipo: 'ok', valor: CONECTADO });
		mocks.obterVinculosSigaa.mockResolvedValue({
			tipo: 'ok',
			valor: { vinculos, selecionado: '1001' }
		});

		const { container } = render(ConectarSigaa);

		expect(await screen.findByText('aluno.ufrn')).toBeTruthy();
		const btnTrocar = screen.getByRole('button', { name: 'Trocar vínculo / curso' });
		await fireEvent.click(btnTrocar);

		expect(await screen.findByText('Selecione seu vínculo / curso')).toBeTruthy();
		expect(mocks.obterVinculosSigaa).toHaveBeenCalled();
		await semViolacoes(container);

		// Pode cancelar e voltar
		await fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
		expect(screen.queryByText('Selecione seu vínculo / curso')).toBeNull();
		expect(screen.getByRole('button', { name: 'Trocar vínculo / curso' })).toBeTruthy();
	});

	it('UFRN: quando todos os vínculos estão inativos, mostra os inativos e permite selecionar', async () => {
		const vinculosInativos = [
			{
				id: '701',
				matricula: '2019001',
				curso: 'TECNOLOGIA DA INFORMAÇÃO',
				tipo: 'GRADUAÇÃO',
				ativo: false
			},
			{
				id: '702',
				matricula: '2021002',
				curso: 'ENGENHARIA DE SOFTWARE',
				tipo: 'GRADUAÇÃO',
				ativo: false
			}
		];
		mocks.obterStatus.mockResolvedValue({
			tipo: 'ok',
			valor: {
				...CONECTADO,
				id_discente_externo: null,
				matricula: null,
				precisa_selecionar_vinculo: true,
				vinculos: vinculosInativos
			}
		});
		mocks.selecionarVinculoSigaa.mockResolvedValue({
			tipo: 'ok',
			valor: {
				id_discente_externo: '702',
				matricula: '2021002',
				curso: 'ENGENHARIA DE SOFTWARE',
				tipo: 'GRADUAÇÃO'
			}
		});

		const { container } = render(ConectarSigaa);

		expect(await screen.findByText(/Nenhum vínculo ativo encontrado no SIGAA/)).toBeTruthy();
		expect(screen.getByText('TECNOLOGIA DA INFORMAÇÃO')).toBeTruthy();
		expect(screen.getByText('ENGENHARIA DE SOFTWARE')).toBeTruthy();
		await semViolacoes(container);

		const radios = screen.getAllByRole('radio');
		await fireEvent.click(radios[1]);
		await fireEvent.click(screen.getByRole('button', { name: 'Confirmar vínculo' }));

		expect(mocks.selecionarVinculoSigaa).toHaveBeenCalledWith(expect.anything(), '702');
		expect(await screen.findByText(/Matrícula: 2021002/)).toBeTruthy();
		await semViolacoes(container);
	});
});
