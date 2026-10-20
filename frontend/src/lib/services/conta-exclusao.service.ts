/**
 * Cliente da exclusão de conta por autoatendimento (plano 2026-10-18, §3.3 e §4.1).
 *
 * Regra de ouro: na dúvida, perguntar o status. Depois de o backend banir a conta o token
 * deixa de valer, então um erro de rede ou 5xx sem `codigo` NÃO significa "nada foi apagado".
 * O cliente nunca retoma por conta própria depois do ban: só re-POSTa se o status devolver
 * 404 (pedido desconhecido) e no máximo uma vez por `pedido_id`.
 *
 * O módulo não registra listener de auth: o token é lido sob demanda (`getAccessToken`).
 */

export type StatusPedido = 'em_andamento' | 'concluida' | 'falhou_sem_efeito';

export type BloqueioConta = 'CONTA_ADMIN' | 'CONTA_COM_AUTORIA_EDITORIAL';

export type ResultadoExclusao =
	| { tipo: 'concluida'; protocolo: string }
	| { tipo: 'em_andamento'; pedidoId: string }
	| { tipo: 'reautenticar' }
	| { tipo: 'conta_diferente' }
	| { tipo: 'conta_bloqueada' }
	| { tipo: 'pedido_ativo'; pedidoId: string; status: string | null }
	| { tipo: 'pedido_encerrado' }
	| { tipo: 'bloqueio'; codigo: BloqueioConta }
	| { tipo: 'nada_apagado' }
	| { tipo: 'rate_limit' }
	| { tipo: 'indisponivel' }
	/** Nada confirmado: a página mostra só o caminho por email. */
	| { tipo: 'falha' };

export type RespostaStatus =
	| { tipo: 'status'; status: StatusPedido }
	| { tipo: 'desconhecido' }
	| { tipo: 'erro' };

export type ResultadoAcompanhamento =
	| { tipo: 'concluida' }
	| { tipo: 'nada_apagado' }
	| { tipo: 'desconhecido' }
	| { tipo: 'tempo_esgotado' }
	| { tipo: 'cancelado' };

export type ResumoConta = {
	bloqueio: BloqueioConta | null;
	contagens: Record<string, number>;
};

export type ResultadoResumo =
	| { tipo: 'ok'; resumo: ResumoConta }
	| { tipo: 'indisponivel' }
	| { tipo: 'sessao' }
	| { tipo: 'rate_limit' }
	| { tipo: 'erro' };

/** Marca "já re-POSTei este pedido" (sessionStorage na página; Map nos testes). */
export interface ReenvioStore {
	foiReenviado(pedidoId: string): boolean;
	marcarReenviado(pedidoId: string): void;
}

export interface ContaExclusaoDeps {
	fetch: typeof fetch;
	baseUrl: string;
	/** Lê o access token atual (sob demanda, fora de qualquer callback de auth). */
	getAccessToken: () => Promise<string | null>;
	reenvio: ReenvioStore;
	/** Timeout por requisição (ms). */
	timeoutMs?: number;
}

const TIMEOUT_PADRAO_MS = 45_000;

/** Atrasos do polling: 2 s, 4 s, 8 s, 16 s e teto de 30 s. */
export const ATRASO_MINIMO_MS = 2_000;
export const ATRASO_MAXIMO_MS = 30_000;
export const POLLING_MAX_MS = 10 * 60 * 1000;

export function proximoAtrasoMs(tentativa: number): number {
	const n = Math.max(0, Math.floor(tentativa));
	return Math.min(ATRASO_MINIMO_MS * 2 ** n, ATRASO_MAXIMO_MS);
}

type CorpoResposta = {
	codigo?: unknown;
	status?: unknown;
	protocolo?: unknown;
	pedido_id?: unknown;
	bloqueio?: unknown;
	contagens?: unknown;
};

async function lerCorpo(resposta: Response): Promise<CorpoResposta> {
	try {
		const json: unknown = await resposta.json();
		return json && typeof json === 'object' ? (json as CorpoResposta) : {};
	} catch {
		return {};
	}
}

async function chamar(
	deps: ContaExclusaoDeps,
	caminho: string,
	init: { method: 'GET' | 'POST'; body?: unknown; autenticado: boolean }
): Promise<{ status: number; corpo: CorpoResposta }> {
	const headers: Record<string, string> = { Accept: 'application/json' };
	if (init.body !== undefined) headers['Content-Type'] = 'application/json';
	if (init.autenticado) {
		const token = await deps.getAccessToken();
		if (token) headers.Authorization = `Bearer ${token}`;
	}
	const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
	const timer = controller
		? setTimeout(() => controller.abort(), deps.timeoutMs ?? TIMEOUT_PADRAO_MS)
		: null;
	try {
		const resposta = await deps.fetch(`${deps.baseUrl}${caminho}`, {
			method: init.method,
			headers,
			body: init.body === undefined ? undefined : JSON.stringify(init.body),
			signal: controller?.signal
		});
		return { status: resposta.status, corpo: await lerCorpo(resposta) };
	} finally {
		if (timer) clearTimeout(timer);
	}
}

/** `POST /conta/exclusao-status` (sem auth; o id vai no body para não cair no log de acesso). */
export async function consultarStatus(
	pedidoId: string,
	deps: ContaExclusaoDeps
): Promise<RespostaStatus> {
	try {
		const { status, corpo } = await chamar(deps, '/conta/exclusao-status', {
			method: 'POST',
			body: { pedido_id: pedidoId },
			autenticado: false
		});
		if (status === 404) return { tipo: 'desconhecido' };
		if (status === 200) {
			const s = corpo.status;
			if (s === 'em_andamento' || s === 'concluida' || s === 'falhou_sem_efeito') {
				return { tipo: 'status', status: s };
			}
		}
		return { tipo: 'erro' };
	} catch {
		return { tipo: 'erro' };
	}
}

function statusParaResultado(r: RespostaStatus, pedidoId: string): ResultadoExclusao | 'reenviar' {
	if (r.tipo === 'status') {
		if (r.status === 'concluida') return { tipo: 'concluida', protocolo: pedidoId };
		if (r.status === 'falhou_sem_efeito') return { tipo: 'nada_apagado' };
		return { tipo: 'em_andamento', pedidoId };
	}
	if (r.tipo === 'desconhecido') return 'reenviar';
	// Status inalcançável: não sabemos. Seguimos como "em andamento" e o polling continua
	// tentando (ele tem teto de 10 min e depois mostra o caminho por email).
	return { tipo: 'em_andamento', pedidoId };
}

function mapearRespostaDefinitiva(
	status: number,
	corpo: CorpoResposta,
	pedidoId: string
): ResultadoExclusao | null {
	const codigo = typeof corpo.codigo === 'string' ? corpo.codigo : undefined;

	if (status === 200 && corpo.status === 'concluida') {
		return {
			tipo: 'concluida',
			protocolo: typeof corpo.protocolo === 'string' ? corpo.protocolo : pedidoId
		};
	}
	if (status === 202) return { tipo: 'em_andamento', pedidoId };
	if (status === 401 && codigo === 'REAUTENTICACAO_NECESSARIA') return { tipo: 'reautenticar' };
	if (status === 409) {
		switch (codigo) {
			case 'CONTA_DIFERENTE':
				return { tipo: 'conta_diferente' };
			case 'CONTA_BLOQUEADA':
				return { tipo: 'conta_bloqueada' };
			case 'PEDIDO_ATIVO':
				return {
					tipo: 'pedido_ativo',
					pedidoId: typeof corpo.pedido_id === 'string' ? corpo.pedido_id : pedidoId,
					status: typeof corpo.status === 'string' ? corpo.status : null
				};
			case 'PEDIDO_ENCERRADO':
			case 'PEDIDO_INVALIDO':
				return { tipo: 'pedido_encerrado' };
			case 'CONTA_ADMIN':
			case 'CONTA_COM_AUTORIA_EDITORIAL':
				return { tipo: 'bloqueio', codigo };
		}
		return null;
	}
	if (status === 429) return { tipo: 'rate_limit' };
	if (status === 503 && codigo === 'EXCLUSAO_INDISPONIVEL') return { tipo: 'indisponivel' };
	if (status >= 500 && codigo === 'NADA_APAGADO') return { tipo: 'nada_apagado' };
	// 400: corpo inválido, sem efeito algum; não adianta consultar o status.
	if (status === 400) return { tipo: 'falha' };
	return null;
}

export interface ParametrosExclusao {
	pedidoId: string;
	confirmacao: string;
	userIdEsperado: string;
}

/**
 * Envia a exclusão e traduz a resposta no estado da tela (§3.3).
 * Qualquer resultado ambíguo consulta o status antes de decidir.
 */
export async function solicitarExclusao(
	params: ParametrosExclusao,
	deps: ContaExclusaoDeps
): Promise<ResultadoExclusao> {
	const { pedidoId } = params;
	const body = {
		pedido_id: pedidoId,
		confirmacao: params.confirmacao,
		user_id_esperado: params.userIdEsperado
	};

	let primeiraTentativa = true;
	for (;;) {
		let definitivo: ResultadoExclusao | null = null;
		try {
			const { status, corpo } = await chamar(deps, '/conta/excluir', {
				method: 'POST',
				body,
				autenticado: true
			});
			definitivo = mapearRespostaDefinitiva(status, corpo, pedidoId);
		} catch {
			definitivo = null; // erro de rede ou timeout: ambíguo
		}
		if (definitivo) return definitivo;

		// Ambíguo (401/403 de outro tipo, 5xx sem código, rede, timeout): pergunta o status.
		const decisao = statusParaResultado(await consultarStatus(pedidoId, deps), pedidoId);
		if (decisao !== 'reenviar') return decisao;

		// Status 404: o pedido nunca chegou. Re-POST no máximo uma vez por pedido_id.
		if (!primeiraTentativa || deps.reenvio.foiReenviado(pedidoId)) return { tipo: 'falha' };
		deps.reenvio.marcarReenviado(pedidoId);
		primeiraTentativa = false;
	}
}

/** `GET /conta/exclusao-resumo` (autenticada): só números e um eventual bloqueio. */
export async function obterResumo(deps: ContaExclusaoDeps): Promise<ResultadoResumo> {
	try {
		const { status, corpo } = await chamar(deps, '/conta/exclusao-resumo', {
			method: 'GET',
			autenticado: true
		});
		if (status === 503) return { tipo: 'indisponivel' };
		if (status === 401) return { tipo: 'sessao' };
		if (status === 429) return { tipo: 'rate_limit' };
		if (status !== 200) return { tipo: 'erro' };

		const bruto = corpo.bloqueio;
		const codigoBloqueio =
			typeof bruto === 'string'
				? bruto
				: bruto && typeof bruto === 'object' && typeof (bruto as { codigo?: unknown }).codigo === 'string'
					? (bruto as { codigo: string }).codigo
					: null;
		// A RPC falha fechada sem o suporte de `study` (adendo §2.2): o mesmo que 503.
		if (codigoBloqueio === 'ESTUDOS_SEM_SUPORTE_A_EXCLUSAO') return { tipo: 'indisponivel' };

		const contagens: Record<string, number> = {};
		if (corpo.contagens && typeof corpo.contagens === 'object') {
			for (const [chave, valor] of Object.entries(corpo.contagens as Record<string, unknown>)) {
				if (typeof valor === 'number' && Number.isFinite(valor)) contagens[chave] = valor;
			}
		}
		return {
			tipo: 'ok',
			resumo: {
				bloqueio:
					codigoBloqueio === 'CONTA_ADMIN' || codigoBloqueio === 'CONTA_COM_AUTORIA_EDITORIAL'
						? codigoBloqueio
						: codigoBloqueio
							? 'CONTA_COM_AUTORIA_EDITORIAL' // bloqueio desconhecido: trata como recusa com procedimento
							: null,
				contagens
			}
		};
	} catch {
		return { tipo: 'erro' };
	}
}

export interface OpcoesAcompanhamento {
	sleep?: (ms: number) => Promise<void>;
	/** Relógio em ms (injetável nos testes). */
	agora?: () => number;
	maxMs?: number;
	cancelado?: () => boolean;
	/** Chamado a cada consulta: progresso para a região aria-live. */
	aoConsultar?: (tentativa: number) => void;
}

/**
 * Polling do status com backoff 2 s → 30 s por no máximo 10 min.
 * Termina em `tempo_esgotado` (a página mostra "guarde o protocolo…, em 24 h escreva").
 */
export async function acompanharStatus(
	pedidoId: string,
	deps: ContaExclusaoDeps,
	opcoes: OpcoesAcompanhamento = {}
): Promise<ResultadoAcompanhamento> {
	const sleep = opcoes.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
	const agora = opcoes.agora ?? Date.now;
	const limite = agora() + (opcoes.maxMs ?? POLLING_MAX_MS);

	for (let tentativa = 0; ; tentativa++) {
		if (opcoes.cancelado?.()) return { tipo: 'cancelado' };
		await sleep(proximoAtrasoMs(tentativa));
		if (opcoes.cancelado?.()) return { tipo: 'cancelado' };

		opcoes.aoConsultar?.(tentativa);
		const resposta = await consultarStatus(pedidoId, deps);
		if (resposta.tipo === 'status') {
			if (resposta.status === 'concluida') return { tipo: 'concluida' };
			if (resposta.status === 'falhou_sem_efeito') return { tipo: 'nada_apagado' };
		} else if (resposta.tipo === 'desconhecido') {
			return { tipo: 'desconhecido' };
		}
		if (agora() >= limite) return { tipo: 'tempo_esgotado' };
	}
}

/** ReenvioStore em sessionStorage (marca `reenviado=1` por pedido). */
export function chaveReenviado(id: string): string {
	return `excluir_conta.reenviado.${id}`;
}

export function criarReenvioStore(storage: Pick<Storage, 'getItem' | 'setItem'> | null): ReenvioStore {
	const chave = chaveReenviado;
	const memoria = new Set<string>();
	return {
		foiReenviado(id) {
			if (memoria.has(id)) return true;
			try {
				return storage?.getItem(chave(id)) === '1';
			} catch {
				return false;
			}
		},
		marcarReenviado(id) {
			memoria.add(id);
			try {
				storage?.setItem(chave(id), '1');
			} catch {
				/* sessionStorage indisponível: a marca em memória basta nesta aba */
			}
		}
	};
}

/** UUID v4 do protocolo (gerado no cliente, validado de novo no servidor). */
export function gerarPedidoId(): string {
	if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
		return crypto.randomUUID();
	}
	const b = new Uint8Array(16);
	crypto.getRandomValues(b);
	b[6] = (b[6] & 0x0f) | 0x40;
	b[8] = (b[8] & 0x3f) | 0x80;
	const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
	return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** "Digite EXCLUIR": trim + sem diferenciar maiúsculas (igual ao servidor). */
export function confirmacaoValida(texto: string): boolean {
	return texto.trim().toUpperCase() === 'EXCLUIR';
}
