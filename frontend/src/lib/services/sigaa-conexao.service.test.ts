import { describe, expect, it, vi } from 'vitest';
import {
	concluirConexao,
	conectarSigaaScrape,
	desconectarSigaa,
	importarHistoricoSigaa,
	iniciarConexao,
	lerRetorno,
	mensagemErroSigaa,
	obterStatus,
	obterVinculosSigaa,
	selecionarVinculoSigaa,
	retornoVemParaCa,
	type CodigoErroSigaa,
	type SigaaDeps
} from './sigaa-conexao.service';

function resposta(status: number, corpo: unknown): Response {
	return new Response(corpo === undefined ? null : JSON.stringify(corpo), {
		status,
		headers: { 'Content-Type': 'application/json' }
	});
}

function deps(
	r: Response | Error,
	token: string | null = 'tok'
): SigaaDeps & { fetch: ReturnType<typeof vi.fn> } {
	const fetchFalso = vi.fn(async () => {
		if (r instanceof Error) throw r;
		return r;
	});
	return {
		fetch: fetchFalso as never,
		baseUrl: 'http://api.test',
		getAccessToken: async () => token
	};
}

describe('chamadas ao backend', () => {
	it('status: GET autenticado e campos normalizados', async () => {
		const d = deps(
			resposta(200, {
				disponivel: true,
				conectado: true,
				login: 'aluno.ufrn',
				conectado_em: '2026-11-28T12:00:00Z'
			})
		);
		expect(await obterStatus(d)).toEqual({
			tipo: 'ok',
			valor: {
				disponivel: true,
				conectado: true,
				login: 'aluno.ufrn',
				conectadoEm: '2026-11-28T12:00:00Z'
			}
		});
		const [url, init] = d.fetch.mock.calls[0] as unknown as [
			string,
			{ method: string; headers: Record<string, string>; body?: string }
		];
		expect(url).toBe('http://api.test/sigaa/status');
		expect(init.method).toBe('GET');
		expect(init.headers.Authorization).toBe('Bearer tok');
	});

	it('sem sessão não chama o backend', async () => {
		const d = deps(resposta(200, {}), null);
		expect(await obterStatus(d)).toEqual({ tipo: 'erro', codigo: 'LOGIN_NECESSARIO' });
		expect(d.fetch).not.toHaveBeenCalled();
	});

	it('iniciar: só aceita URL https', async () => {
		const ok = await iniciarConexao(
			deps(resposta(200, { url: 'https://autenticacao.ufrn.br/x', state: 's' }))
		);
		expect(ok).toEqual({
			tipo: 'ok',
			valor: { url: 'https://autenticacao.ufrn.br/x', state: 's' }
		});
		expect(
			await iniciarConexao(deps(resposta(200, { url: 'javascript:alert(1)', state: 's' })))
		).toEqual({
			tipo: 'erro',
			codigo: 'FALHA'
		});
		expect(await iniciarConexao(deps(resposta(403, { codigo: 'SIGAA_SO_UFRN' })))).toEqual({
			tipo: 'erro',
			codigo: 'SIGAA_SO_UFRN'
		});
	});

	it('concluir: POST com code e state; erro com codigo do backend', async () => {
		const d = deps(resposta(409, { codigo: 'SIGAA_JA_CONECTADO' }));
		expect(await concluirConexao(d, { code: 'c', state: 's' })).toEqual({
			tipo: 'erro',
			codigo: 'SIGAA_JA_CONECTADO'
		});
		const [url, init] = d.fetch.mock.calls[0] as unknown as [
			string,
			{ method: string; headers: Record<string, string>; body?: string }
		];
		expect(url).toBe('http://api.test/sigaa/concluir');
		expect(JSON.parse(String(init.body))).toEqual({ code: 'c', state: 's' });
	});

	it('conectarSigaaScrape: POST com username e password; devolve status se ok', async () => {
		const d = deps(
			resposta(200, {
				disponivel: true,
				conectado: true,
				login: 'aluno.ufrn',
				conectado_em: '2026-11-28T12:00:00Z'
			})
		);
		expect(await conectarSigaaScrape(d, { username: 'aluno', password: '123' })).toEqual({
			tipo: 'ok',
			valor: {
				disponivel: true,
				conectado: true,
				login: 'aluno.ufrn',
				conectadoEm: '2026-11-28T12:00:00Z'
			}
		});
		const [url, init] = d.fetch.mock.calls[0] as unknown as [
			string,
			{ method: string; headers: Record<string, string>; body?: string }
		];
		expect(url).toBe('http://api.test/sigaa/conectar-scrape');
		expect(JSON.parse(String(init.body))).toEqual({ username: 'aluno', password: '123' });
	});

	it('obterVinculosSigaa: GET autenticado e lista normalizada', async () => {
		const d = deps(
			resposta(200, {
				vinculos: [
					{
						id: '1001',
						matricula: '2021001',
						curso: 'CIÊNCIA DA COMPUTAÇÃO',
						tipo: 'GRADUAÇÃO',
						ativo: true
					}
				],
				selecionado: '1001'
			})
		);
		expect(await obterVinculosSigaa(d)).toEqual({
			tipo: 'ok',
			valor: {
				vinculos: [
					{
						id: '1001',
						matricula: '2021001',
						curso: 'CIÊNCIA DA COMPUTAÇÃO',
						tipo: 'GRADUAÇÃO',
						ativo: true
					}
				],
				selecionado: '1001'
			}
		});
		const [url, init] = d.fetch.mock.calls[0] as unknown as [
			string,
			{ method: string; headers: Record<string, string> }
		];
		expect(url).toBe('http://api.test/sigaa/vinculos');
		expect(init.method).toBe('GET');
	});

	it('selecionarVinculoSigaa: POST com idVinculo', async () => {
		const d = deps(
			resposta(200, {
				ok: true,
				id_discente_externo: '1001',
				matricula: '2021001',
				curso: 'CIÊNCIA DA COMPUTAÇÃO',
				tipo: 'GRADUAÇÃO'
			})
		);
		expect(await selecionarVinculoSigaa(d, '1001')).toEqual({
			tipo: 'ok',
			valor: {
				id_discente_externo: '1001',
				matricula: '2021001',
				curso: 'CIÊNCIA DA COMPUTAÇÃO',
				tipo: 'GRADUAÇÃO'
			}
		});
		const [url, init] = d.fetch.mock.calls[0] as unknown as [
			string,
			{ method: string; headers: Record<string, string>; body?: string }
		];
		expect(url).toBe('http://api.test/sigaa/selecionar-vinculo');
		expect(init.method).toBe('POST');
		expect(JSON.parse(String(init.body))).toEqual({ idVinculo: '1001' });
	});

	it('importarHistoricoSigaa: POST autenticado; devolve o JSON do parser e o que ficou fora do catálogo', async () => {
		const dados = {
			extracted_data: [{ codigo: 'IMD0017', status: 'APR' }],
			matriz_selecionada: 'M'
		};
		const d = deps(resposta(200, { dados, fora_do_catalogo: 2 }));
		expect(await importarHistoricoSigaa(d)).toEqual({
			tipo: 'ok',
			valor: { dados, foraDoCatalogo: 2 }
		});
		const [url, init] = d.fetch.mock.calls[0] as unknown as [
			string,
			{ method: string; headers: Record<string, string> }
		];
		expect(url).toBe('http://api.test/sigaa/importar-historico');
		expect(init.method).toBe('POST');
		expect(init.headers.Authorization).toBe('Bearer tok');
	});

	it('importarHistoricoSigaa: resposta sem extracted_data é inesperada; códigos do backend passam', async () => {
		expect(await importarHistoricoSigaa(deps(resposta(200, { dados: {} })))).toEqual({
			tipo: 'erro',
			codigo: 'SIGAA_RESPOSTA_INESPERADA'
		});
		for (const codigo of [
			'CATALOGO_AUSENTE',
			'VINCULO_NECESSARIO',
			'SITUACAO_DESCONHECIDA',
			'HISTORICO_VAZIO',
			'SIGAA_SESSAO_EXPIRADA'
		]) {
			expect(await importarHistoricoSigaa(deps(resposta(409, { codigo })))).toEqual({
				tipo: 'erro',
				codigo
			});
		}
	});

	it('desconectar devolve o status novo', async () => {
		expect(
			await desconectarSigaa(deps(resposta(200, { disponivel: true, conectado: false })))
		).toEqual({
			tipo: 'ok',
			valor: { disponivel: true, conectado: false, login: null, conectadoEm: null }
		});
	});

	it('rede fora, 5xx sem codigo ou codigo desconhecido viram FALHA; 401 sem codigo vira LOGIN_NECESSARIO', async () => {
		expect(await obterStatus(deps(new Error('offline')))).toEqual({
			tipo: 'erro',
			codigo: 'FALHA'
		});
		expect(await obterStatus(deps(resposta(500, { error: 'Internal server error' })))).toEqual({
			tipo: 'erro',
			codigo: 'FALHA'
		});
		expect(await obterStatus(deps(resposta(400, { codigo: 'OUTRA_COISA' })))).toEqual({
			tipo: 'erro',
			codigo: 'FALHA'
		});
		expect(await obterStatus(deps(resposta(401, undefined)))).toEqual({
			tipo: 'erro',
			codigo: 'LOGIN_NECESSARIO'
		});
	});
});

describe('retornoVemParaCa', () => {
	const autorizacao = (redirect: string) =>
		`https://autenticacao.ufrn.br/authz-server/oauth/authorize?client_id=c&redirect_uri=${encodeURIComponent(redirect)}&state=s`;

	it('mesma origem e caminho: a UFRN devolve para esta página', () => {
		const aqui = 'https://nofluxo.test/upload-historico';
		expect(retornoVemParaCa(autorizacao('https://nofluxo.test/upload-historico/'), aqui)).toBe(
			true
		);
		expect(retornoVemParaCa(autorizacao('https://mobile.sti.ufrn.br/callback'), aqui)).toBe(false);
		expect(retornoVemParaCa(autorizacao('https://nofluxo.test/outra'), aqui)).toBe(false);
		expect(retornoVemParaCa('https://autenticacao.ufrn.br/sem-redirect', aqui)).toBe(false);
		expect(retornoVemParaCa('nao-e-url', aqui)).toBe(false);
	});
});

describe('lerRetorno', () => {
	it.each([
		[
			'https://mobile.sti.ufrn.br/callback?code=AbC123&state=xyz',
			{ tipo: 'codigo', code: 'AbC123', state: 'xyz' }
		],
		[
			'  https://mobile.sti.ufrn.br/callback?code=AbC123  ',
			{ tipo: 'codigo', code: 'AbC123', state: null }
		],
		['https://mobile.sti.ufrn.br/callback?error=access_denied&state=xyz', { tipo: 'negado' }],
		['https://mobile.sti.ufrn.br/callback', { tipo: 'invalido' }],
		['AbC123', { tipo: 'codigo', code: 'AbC123', state: null }],
		['tem espaço no meio', { tipo: 'invalido' }],
		['', { tipo: 'invalido' }]
	])('%s', (texto, esperado) => {
		expect(lerRetorno(texto)).toEqual(esperado);
	});
});

describe('mensagemErroSigaa', () => {
	it('todo código tem mensagem própria e nenhuma cita token ou senha do aluno', () => {
		const codigos: CodigoErroSigaa[] = [
			'LOGIN_NECESSARIO',
			'SIGAA_SO_UFRN',
			'SIGAA_TESTE_FECHADO',
			'MUITAS_TENTATIVAS',
			'SIGAA_INDISPONIVEL',
			'PEDIDO_INVALIDO',
			'STATE_INVALIDO',
			'STATE_EXPIRADO',
			'SIGAA_RECUSOU',
			'SIGAA_RESPOSTA_INESPERADA',
			'SIGAA_JA_CONECTADO',
			'VINCULO_NAO_ENCONTRADO',
			'SIGAA_NAO_CONECTADO',
			'SIGAA_SESSAO_EXPIRADA',
			'VINCULO_NECESSARIO',
			'CATALOGO_AUSENTE',
			'SITUACAO_DESCONHECIDA',
			'HISTORICO_VAZIO',
			'FALHA'
		];
		for (const c of codigos) {
			const m = mensagemErroSigaa(c);
			expect(m.length).toBeGreaterThan(10);
			expect(m).not.toMatch(/token|—/i);
		}
	});
});
