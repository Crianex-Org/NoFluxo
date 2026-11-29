/**
 * Cliente do "Conectar SIGAA" (EPIC #394, F5; DEC-UFRN-002). Rotas autenticadas do backend:
 * `GET /sigaa/status`, `POST /sigaa/iniciar`, `POST /sigaa/concluir` e `POST /sigaa/desconectar`.
 * Nenhuma resposta traz token do SIGAA: o backend guarda o refresh token cifrado.
 *
 * Retorno da UFRN: se o `redirect_uri` da autorização for esta mesma página, a UFRN traz o aluno
 * de volta com `?code=&state=`. Enquanto a credencial da UFRN apontar para outro endereço
 * (hoje `mobile.sti.ufrn.br`), o aluno cola aqui o endereço em que parou.
 */

export interface VinculoSigaa {
	id: string;
	matricula: string;
	curso: string;
	tipo: string;
	ativo: boolean;
}

export type StatusSigaa = {
	disponivel: boolean;
	conectado: boolean;
	login: string | null;
	conectadoEm: string | null;
	id_discente_externo?: string | null;
	matricula?: string | null;
	id_matriz_externo?: string | null;
	vinculos?: VinculoSigaa[];
	precisa_selecionar_vinculo?: boolean;
};

export type CodigoErroSigaa =
	| 'LOGIN_NECESSARIO'
	| 'SIGAA_SO_UFRN'
	| 'SIGAA_TESTE_FECHADO'
	| 'MUITAS_TENTATIVAS'
	| 'SIGAA_INDISPONIVEL'
	| 'PEDIDO_INVALIDO'
	| 'STATE_INVALIDO'
	| 'STATE_EXPIRADO'
	| 'SIGAA_RECUSOU'
	| 'SIGAA_RESPOSTA_INESPERADA'
	| 'SIGAA_JA_CONECTADO'
	| 'VINCULO_NAO_ENCONTRADO'
	| 'SIGAA_NAO_CONECTADO'
	| 'SIGAA_SESSAO_EXPIRADA'
	| 'VINCULO_NECESSARIO'
	| 'CATALOGO_AUSENTE'
	| 'SITUACAO_DESCONHECIDA'
	| 'HISTORICO_VAZIO'
	| 'FALHA';

export type Resultado<T> = { tipo: 'ok'; valor: T } | { tipo: 'erro'; codigo: CodigoErroSigaa };

export interface SigaaDeps {
	fetch: typeof fetch;
	baseUrl: string;
	getAccessToken: () => Promise<string | null>;
	timeoutMs?: number;
}

const TIMEOUT_PADRAO_MS = 30_000;

const CODIGOS = new Set<string>([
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
	'HISTORICO_VAZIO'
]);

type Corpo = Record<string, unknown>;

async function chamar(
	deps: SigaaDeps,
	caminho: string,
	method: 'GET' | 'POST',
	body?: unknown
): Promise<{ status: number; corpo: Corpo } | null> {
	const token = await deps.getAccessToken();
	if (!token) return { status: 401, corpo: { codigo: 'LOGIN_NECESSARIO' } };
	const headers: Record<string, string> = {
		Accept: 'application/json',
		Authorization: `Bearer ${token}`
	};
	if (body !== undefined) headers['Content-Type'] = 'application/json';
	const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
	const timer = controller
		? setTimeout(() => controller.abort(), deps.timeoutMs ?? TIMEOUT_PADRAO_MS)
		: null;
	try {
		const resposta = await deps.fetch(`${deps.baseUrl}${caminho}`, {
			method,
			headers,
			body: body === undefined ? undefined : JSON.stringify(body),
			signal: controller?.signal
		});
		let corpo: Corpo = {};
		try {
			const json: unknown = await resposta.json();
			if (json && typeof json === 'object' && !Array.isArray(json)) corpo = json as Corpo;
		} catch {
			/* corpo vazio ou não-JSON */
		}
		return { status: resposta.status, corpo };
	} catch {
		return null;
	} finally {
		if (timer) clearTimeout(timer);
	}
}

function erro(r: { status: number; corpo: Corpo } | null): {
	tipo: 'erro';
	codigo: CodigoErroSigaa;
} {
	const codigo = r?.corpo.codigo;
	if (typeof codigo === 'string' && CODIGOS.has(codigo)) {
		return { tipo: 'erro', codigo: codigo as CodigoErroSigaa };
	}
	return { tipo: 'erro', codigo: r?.status === 401 ? 'LOGIN_NECESSARIO' : 'FALHA' };
}

function lerStatus(corpo: Corpo): StatusSigaa {
	const out: StatusSigaa = {
		disponivel: corpo.disponivel === true,
		conectado: corpo.conectado === true,
		login: typeof corpo.login === 'string' ? corpo.login : null,
		conectadoEm: typeof corpo.conectado_em === 'string' ? corpo.conectado_em : null
	};
	if ('id_discente_externo' in corpo) {
		out.id_discente_externo =
			typeof corpo.id_discente_externo === 'string' ? corpo.id_discente_externo : null;
	}
	if ('matricula' in corpo) {
		out.matricula = typeof corpo.matricula === 'string' ? corpo.matricula : null;
	}
	if ('id_matriz_externo' in corpo) {
		out.id_matriz_externo =
			typeof corpo.id_matriz_externo === 'string' ? corpo.id_matriz_externo : null;
	}
	if (Array.isArray(corpo.vinculos)) {
		out.vinculos = corpo.vinculos.map((v: any) => ({
			id: String(v.id ?? ''),
			matricula: String(v.matricula ?? ''),
			curso: String(v.curso ?? ''),
			tipo: String(v.tipo ?? ''),
			ativo: v.ativo === true
		}));
	}
	if ('precisa_selecionar_vinculo' in corpo) {
		out.precisa_selecionar_vinculo = corpo.precisa_selecionar_vinculo === true;
	}
	return out;
}

export async function obterStatus(deps: SigaaDeps): Promise<Resultado<StatusSigaa>> {
	const r = await chamar(deps, '/sigaa/status', 'GET');
	return r?.status === 200 ? { tipo: 'ok', valor: lerStatus(r.corpo) } : erro(r);
}

export async function obterVinculosSigaa(
	deps: SigaaDeps
): Promise<Resultado<{ vinculos: VinculoSigaa[]; selecionado: string | null }>> {
	const r = await chamar(deps, '/sigaa/vinculos', 'GET');
	if (r?.status === 200) {
		const raw = Array.isArray(r.corpo.vinculos) ? r.corpo.vinculos : [];
		const vinculos: VinculoSigaa[] = raw.map((v: any) => ({
			id: String(v.id ?? ''),
			matricula: String(v.matricula ?? ''),
			curso: String(v.curso ?? ''),
			tipo: String(v.tipo ?? ''),
			ativo: v.ativo === true
		}));
		const selecionado = typeof r.corpo.selecionado === 'string' ? r.corpo.selecionado : null;
		return { tipo: 'ok', valor: { vinculos, selecionado } };
	}
	return erro(r);
}

export async function selecionarVinculoSigaa(
	deps: SigaaDeps,
	idVinculo: string
): Promise<
	Resultado<{
		id_discente_externo: string;
		matricula: string;
		curso: string;
		tipo: string;
	}>
> {
	const r = await chamar(deps, '/sigaa/selecionar-vinculo', 'POST', { idVinculo });
	if (r?.status === 200) {
		return {
			tipo: 'ok',
			valor: {
				id_discente_externo: String(r.corpo.id_discente_externo ?? ''),
				matricula: String(r.corpo.matricula ?? ''),
				curso: String(r.corpo.curso ?? ''),
				tipo: String(r.corpo.tipo ?? '')
			}
		};
	}
	return erro(r);
}

export async function iniciarConexao(
	deps: SigaaDeps
): Promise<Resultado<{ url: string; state: string }>> {
	const r = await chamar(deps, '/sigaa/iniciar', 'POST', {});
	const url = r?.corpo.url;
	const state = r?.corpo.state;
	if (r?.status === 200 && typeof url === 'string' && typeof state === 'string') {
		// Só segue para a UFRN por https: o endereço vem do backend, mas é a página que navega.
		if (!url.startsWith('https://')) return { tipo: 'erro', codigo: 'FALHA' };
		return { tipo: 'ok', valor: { url, state } };
	}
	return erro(r);
}

export async function concluirConexao(
	deps: SigaaDeps,
	pedido: { code: string; state: string }
): Promise<Resultado<StatusSigaa>> {
	const r = await chamar(deps, '/sigaa/concluir', 'POST', pedido);
	return r?.status === 200 ? { tipo: 'ok', valor: lerStatus(r.corpo) } : erro(r);
}

export async function conectarSigaaScrape(
	deps: SigaaDeps,
	credenciais: { username: string; password: string }
): Promise<Resultado<StatusSigaa>> {
	const r = await chamar(deps, '/sigaa/conectar-scrape', 'POST', credenciais);
	return r?.status === 200 ? { tipo: 'ok', valor: lerStatus(r.corpo) } : erro(r);
}

export async function desconectarSigaa(deps: SigaaDeps): Promise<Resultado<StatusSigaa>> {
	const r = await chamar(deps, '/sigaa/desconectar', 'POST', {});
	return r?.status === 200 ? { tipo: 'ok', valor: lerStatus(r.corpo) } : erro(r);
}

/** Várias chamadas à UFRN por importação: mais tempo que as demais rotas. */
const TIMEOUT_IMPORTACAO_MS = 90_000;

/**
 * Histórico do SIGAA no mesmo formato do parser de PDF (`ParsedPdfResult`), com a matriz já resolvida
 * (`id_curso_selecionado`, `matriz_selecionada`); segue para o `casar_disciplinas` como um upload.
 */
export async function importarHistoricoSigaa(
	deps: SigaaDeps
): Promise<Resultado<{ dados: Record<string, unknown>; foraDoCatalogo: number }>> {
	const r = await chamar(
		{ ...deps, timeoutMs: Math.max(deps.timeoutMs ?? 0, TIMEOUT_IMPORTACAO_MS) },
		'/sigaa/importar-historico',
		'POST',
		{}
	);
	const dados = r?.corpo.dados;
	if (r?.status === 200) {
		if (!dados || typeof dados !== 'object' || !Array.isArray((dados as Corpo).extracted_data)) {
			return { tipo: 'erro', codigo: 'SIGAA_RESPOSTA_INESPERADA' };
		}
		const fora = Number(r.corpo.fora_do_catalogo ?? 0);
		return {
			tipo: 'ok',
			valor: {
				dados: dados as Record<string, unknown>,
				foraDoCatalogo: Number.isFinite(fora) ? fora : 0
			}
		};
	}
	return erro(r);
}

/** A UFRN devolve o aluno a esta página (o `redirect_uri` da autorização é o endereço atual)? */
export function retornoVemParaCa(urlAutorizacao: string, urlAtual: string): boolean {
	try {
		const destino = new URL(urlAutorizacao).searchParams.get('redirect_uri');
		if (!destino) return false;
		const a = new URL(destino);
		const b = new URL(urlAtual);
		const sem = (p: string) => p.replace(/\/+$/, '');
		return a.origin === b.origin && sem(a.pathname) === sem(b.pathname);
	} catch {
		return false;
	}
}

export type Retorno =
	| { tipo: 'codigo'; code: string; state: string | null }
	| { tipo: 'negado' }
	| { tipo: 'invalido' };

/**
 * Lê o retorno da UFRN: o endereço inteiro (com `code` e `state`, ou `error` se o aluno negou)
 * ou só o código.
 */
export function lerRetorno(texto: string): Retorno {
	const t = texto.trim();
	if (!t) return { tipo: 'invalido' };
	let url: URL | null = null;
	try {
		url = new URL(t);
	} catch {
		url = null;
	}
	if (url) {
		const params = new URLSearchParams(url.search);
		if (params.get('error')) return { tipo: 'negado' };
		const code = params.get('code');
		return code ? { tipo: 'codigo', code, state: params.get('state') } : { tipo: 'invalido' };
	}
	return /^[A-Za-z0-9._~+/=-]{4,2048}$/.test(t)
		? { tipo: 'codigo', code: t, state: null }
		: { tipo: 'invalido' };
}

export function mensagemErroSigaa(codigo: CodigoErroSigaa): string {
	switch (codigo) {
		case 'LOGIN_NECESSARIO':
			return 'Sua sessão no NoFluxo expirou. Entre de novo e tente outra vez.';
		case 'SIGAA_SO_UFRN':
			return 'A conexão com o SIGAA está disponível só para contas da UFRN.';
		case 'SIGAA_TESTE_FECHADO':
			return 'A conexão com o SIGAA está em teste fechado e ainda não foi liberada para a sua conta.';
		case 'MUITAS_TENTATIVAS':
			return 'Muitas tentativas de entrar no SIGAA em pouco tempo. Espere 15 minutos e tente de novo.';
		case 'SIGAA_INDISPONIVEL':
			return 'A conexão com o SIGAA está fora do ar no momento. Tente mais tarde.';
		case 'PEDIDO_INVALIDO':
			return 'Não encontramos o código da UFRN no que você colou. Copie o endereço inteiro da barra do navegador.';
		case 'STATE_INVALIDO':
		case 'STATE_EXPIRADO':
			return 'Esse retorno da UFRN não vale mais. Clique em "Conectar SIGAA" e faça o login de novo.';
		case 'SIGAA_RECUSOU':
			return 'O SIGAA não aceitou o código. Ele vale por pouco tempo: clique em "Conectar SIGAA" e tente de novo.';
		case 'SIGAA_RESPOSTA_INESPERADA':
			return 'O SIGAA respondeu de um jeito que ainda não sabemos ler. Tente mais tarde.';
		case 'SIGAA_JA_CONECTADO':
			return 'Essa conta do SIGAA já está conectada a outro usuário do NoFluxo.';
		case 'VINCULO_NAO_ENCONTRADO':
			return 'O vínculo selecionado não foi encontrado ou não pertence a esta conta.';
		case 'SIGAA_NAO_CONECTADO':
			return 'Conecte sua conta do SIGAA antes de selecionar o vínculo.';
		case 'SIGAA_SESSAO_EXPIRADA':
			return 'A conexão com o SIGAA expirou. Desconecte e conecte de novo.';
		case 'VINCULO_NECESSARIO':
			return 'Escolha o seu vínculo (curso) antes de importar o histórico.';
		case 'CATALOGO_AUSENTE':
			return 'O currículo do seu curso ainda não está no NoFluxo. Avisamos a equipe; por enquanto, envie o PDF do histórico.';
		case 'SITUACAO_DESCONHECIDA':
			return 'Seu histórico tem uma situação de matrícula que ainda não sabemos ler. Envie o PDF do histórico por enquanto.';
		case 'HISTORICO_VAZIO':
			return 'O SIGAA não devolveu nenhuma disciplina para esse vínculo.';
		default:
			return 'Não foi possível falar com o NoFluxo agora. Tente de novo.';
	}
}
