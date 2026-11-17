/**
 * Regras puras do alerta de saldo da IA no dashboard admin (sem Svelte, sem
 * I/O). O banco decide os níveis (get_ai_saldo_status, limiares em
 * ai_saldo_config); aqui só se monta o texto que o admin lê e se valida o
 * valor digitado no formulário.
 */

import type { AiSaldoNivel, AiSaldoStatus, AiSaldoTipoRegistro } from '$lib/types/dashboard';
import { haQuanto } from '$lib/utils/dashboard-admin';

/** Painel onde o saldo real aparece (a chave comum da API não consulta saldo). */
export const URL_PAINEL_IA = 'https://platform.claude.com';

/** Painel da Maritaca (também sem API de saldo). */
export const URL_PAINEL_MARITACA = 'https://plataforma.maritaca.ai';

/** Link ao fim de um alerta. */
export interface LinkPainel {
	rotulo: string;
	href: string;
}

const PAINEL_CLAUDE: LinkPainel = { rotulo: 'Abrir platform.claude.com', href: URL_PAINEL_IA };
const PAINEL_MARITACA: LinkPainel = { rotulo: 'Abrir plataforma.maritaca.ai', href: URL_PAINEL_MARITACA };

/** Aviso fixo junto da estimativa. */
export const TEXTO_ESTIMATIVA =
	'Estimativa. Calculada pelos tokens registrados × preço de tabela da Claude; o saldo real está no painel da Anthropic.';

/** Tom visual do alerta: vira token de status no componente (sem cor fixa). */
export type TomAlerta = 'danger' | 'warning' | 'neutral';

export const TOM_DO_NIVEL: Record<Exclude<AiSaldoNivel, 'ok'>, TomAlerta> = {
	sem_creditos: 'danger',
	urgente: 'danger',
	atencao: 'warning',
	desatualizado: 'neutral'
};

export interface AlertaSaldo {
	nivel: Exclude<AiSaldoNivel, 'ok'>;
	tom: TomAlerta;
	titulo: string;
	texto: string;
	links: LinkPainel[];
}

export const ROTULO_TIPO: Record<AiSaldoTipoRegistro, string> = {
	saldo_atual: 'Saldo atual',
	recarga: 'Recarga'
};

/** "R$ 1.234,56" (moeda do ai_pricing; BRL por padrão). */
export function fmtMoeda(valor: number | null | undefined, moeda = 'BRL'): string {
	return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: moeda || 'BRL' }).format(
		Number(valor) || 0
	);
}

/** Símbolo da moeda no pt-BR: "R$", "US$". */
export function simboloMoeda(moeda = 'BRL'): string {
	const partes = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: moeda || 'BRL' }).formatToParts(0);
	return partes.find((p) => p.type === 'currency')?.value ?? moeda;
}

const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

/**
 * Quanto o saldo dura, em texto: "~12 dias", "menos de 1 dia", "mais de um
 * ano"; `null` quando não há previsão (sem saldo ou sem gasto).
 */
export function fmtDiasRestantes(dias: number | null | undefined): string | null {
	if (dias === null || dias === undefined || !Number.isFinite(Number(dias))) return null;
	const d = Number(dias);
	if (d < 1) return 'menos de 1 dia';
	if (d > 365) return 'mais de um ano';
	return `~${plural(Math.floor(d), 'dia', 'dias')}`;
}

/** Frase da previsão ("Dá para ~12 dias…"), honesta quando não há dado. */
export function textoPrevisao(s: AiSaldoStatus): string {
	const p = s.previsao;
	if (p.media_diaria === null || p.media_diaria === undefined) {
		return 'Sem uso da Claude registrado ainda — sem previsão.';
	}
	if (Number(p.media_diaria) <= 0) {
		return `Sem gasto na Claude nos últimos ${p.janela_dias} dias — sem previsão.`;
	}
	const media = `${fmtMoeda(p.media_diaria, s.moeda)}/dia`;
	const horas = p.horas_hoje === null || p.horas_hoje === undefined ? null : Number(p.horas_hoje);
	const base =
		horas !== null
			? `média de ${media} projetada de ${plural(Math.round(horas), 'hora', 'horas')} de uso hoje — menos de 1 dia de dados, estimativa instável`
			: p.parcial
				? `média de ${media} em ${plural(p.dias_considerados, 'dia', 'dias')} de dados (menos de ${p.janela_dias})`
				: `média de ${media} nos últimos ${p.janela_dias} dias`;
	const dias = fmtDiasRestantes(p.dias_restantes);
	if (!dias) return `Gasto: ${base}.`;
	return `Dá para ${dias} (${base}).`;
}

function motivoLimiar(s: AiSaldoStatus, reais: number, dias: number): string {
	const saldo = Number(s.saldo_estimado);
	const partes: string[] = [];
	if (saldo < reais) partes.push(`abaixo de ${fmtMoeda(reais, s.moeda)}`);
	const restantes = s.previsao.dias_restantes;
	if (restantes !== null && restantes !== undefined && Number(restantes) < dias) {
		partes.push(`menos de ${plural(dias, 'dia', 'dias')} de uso`);
	}
	return partes.join(' e ');
}

function resumoSaldo(s: AiSaldoStatus): string {
	const dias = fmtDiasRestantes(s.previsao.dias_restantes);
	return `Saldo estimado: ${fmtMoeda(s.saldo_estimado, s.moeda)}${dias ? ` — dá para ${dias}` : ''}`;
}

/** Saldo ou recarga registrado depois da recusa `evento` por falta de créditos. */
function registrouDepoisDaRecusa(s: AiSaldoStatus, evento: string | null): boolean {
	const reg = s.ultimo_registro?.registrado_em;
	if (!reg || !evento) return false;
	return new Date(reg).getTime() > new Date(evento).getTime();
}

/** Conta que cobra o modelo; null para modelo de nenhuma das duas. */
export function provedorDoModelo(model: string): 'Claude' | 'Maritaca' | null {
	if (model.startsWith('claude')) return 'Claude';
	if (model.startsWith('sabia')) return 'Maritaca';
	return null;
}

interface RecusasDoProvedor {
	/** 'Claude', 'Maritaca' ou o nome do modelo avulso. */
	nome: string;
	eventos: number;
	ultimo_evento: string;
}

/**
 * Recusas da janela agrupadas por conta (Claude, Maritaca, modelos avulsos).
 * null quando o status não traz por_modelo (migration 20261116 não aplicada).
 */
function recusasPorProvedor(sc: AiSaldoStatus['sem_creditos']): RecusasDoProvedor[] | null {
	const grupos = new Map<string, RecusasDoProvedor>();
	for (const [model, r] of Object.entries(sc.por_modelo ?? {})) {
		const nome = provedorDoModelo(model) ?? model;
		const g = grupos.get(nome);
		if (!g) grupos.set(nome, { nome, eventos: Number(r.eventos), ultimo_evento: r.ultimo_evento });
		else {
			g.eventos += Number(r.eventos);
			if (new Date(r.ultimo_evento) > new Date(g.ultimo_evento)) g.ultimo_evento = r.ultimo_evento;
		}
	}
	if (grupos.size === 0) return null;
	const ordem = (nome: string) => {
		const i = ['Claude', 'Maritaca'].indexOf(nome);
		return i < 0 ? 2 : i;
	};
	return [...grupos.values()].sort((a, b) => ordem(a.nome) - ordem(b.nome) || a.nome.localeCompare(b.nome));
}

/**
 * "Créditos acabaram": o mesmo marcador vale para a Claude e para a Maritaca,
 * então título, consequência e link saem de quem recusou. Só a Claude derruba
 * o Darcy e só ela tem saldo estimado neste painel.
 */
function alertaSemCreditos(s: AiSaldoStatus, agora: Date): Pick<AlertaSaldo, 'titulo' | 'texto' | 'links'> {
	const h = s.sem_creditos.janela_horas;
	// O banco mantém este alerta pelas `h` horas seguintes à última recusa,
	// mesmo com recarga registrada depois: o texto não promete que registrar
	// apaga o aviso.
	const some = `este aviso só some quando passarem ${h} h sem novas recusas.`;
	const recusou = (quem: string, n: number, ultimo: string | null) =>
		`${quem} recusou ${plural(n, 'chamada', 'chamadas')} por falta de créditos nas últimas ${h} h (a última ${haQuanto(ultimo, agora)}).`;

	const grupos = recusasPorProvedor(s.sem_creditos);
	if (!grupos) {
		return {
			titulo: 'Créditos acabaram',
			texto: `${recusou('Um provedor de IA', s.sem_creditos.eventos, s.sem_creditos.ultimo_evento)} Confira no painel da Claude e no da Maritaca qual conta ficou sem saldo — ${some}`,
			links: [PAINEL_CLAUDE, PAINEL_MARITACA]
		};
	}

	const claude = grupos.find((g) => g.nome === 'Claude');
	const maritaca = grupos.find((g) => g.nome === 'Maritaca');
	const frases = grupos.map((g) =>
		recusou(g === claude || g === maritaca ? `A ${g.nome}` : `O modelo ${g.nome}`, g.eventos, g.ultimo_evento)
	);
	if (claude) {
		frases.push(
			registrouDepoisDaRecusa(s, claude.ultimo_evento)
				? `Já há registro de saldo depois da última recusa da Claude; se o Darcy voltou a responder, ${some}`
				: `O Darcy fica fora do ar até a recarga em platform.claude.com. Depois de recarregar, registre a recarga aqui para o saldo estimado ficar certo — ${some}`
		);
		if (maritaca) frases.push('A Maritaca também precisa de recarga em plataforma.maritaca.ai.');
	} else if (maritaca) {
		frases.push(
			`O Darcy na Claude segue respondendo; só as funções que ainda usam a Maritaca falham até a recarga em plataforma.maritaca.ai. O saldo estimado deste painel é o da Claude e não muda — ${some}`
		);
	} else {
		frases.push(`Confira a conta que cobra esse modelo — ${some}`);
	}

	const contas = [claude, maritaca].filter((g) => g !== undefined).map((g) => `da ${g.nome}`);
	return {
		titulo: contas.length ? `Créditos ${contas.join(' e ')} acabaram` : 'Créditos acabaram',
		texto: frases.join(' '),
		links: [...(claude ? [PAINEL_CLAUDE] : []), ...(maritaca ? [PAINEL_MARITACA] : [])]
	};
}

/**
 * True se alguma recusa da janela é do provedor acompanhado no painel
 * (ai_saldo_config.modelos_maritaca — hoje, os modelos da Claude). Sem
 * por_modelo não dá para saber quem recusou: vale o que o banco decidiu.
 */
export function semCreditosNoPrincipal(s: AiSaldoStatus): boolean {
	const modelos = Object.keys(s.sem_creditos.por_modelo ?? {});
	if (modelos.length === 0) return true;
	return modelos.some((m) => s.modelos_maritaca.includes(m));
}

/** Nota discreta do topo do dashboard (uma linha, sem tom de alerta). */
export interface NotaRecusaSecundaria {
	texto: string;
	links: LinkPainel[];
}

/**
 * Recusa por falta de créditos em provedor que NÃO é o acompanhado no painel
 * (ex.: Maritaca numa função secundária, com a Darcy na Claude). Não é alerta:
 * vira uma linha discreta. null se não houve, ou se o alerta do provedor
 * principal já está no topo (ele cita os demais).
 */
export function notaRecusaSecundaria(s: AiSaldoStatus | null | undefined, agora: Date): NotaRecusaSecundaria | null {
	if (!s) return null;
	const porModelo = s.sem_creditos.por_modelo ?? {};
	const secundarios = Object.fromEntries(Object.entries(porModelo).filter(([m]) => !s.modelos_maritaca.includes(m)));
	if (Object.keys(secundarios).length === 0) return null;
	if (Object.keys(secundarios).length < Object.keys(porModelo).length) return null;
	const grupos = recusasPorProvedor({ ...s.sem_creditos, por_modelo: secundarios }) ?? [];
	const h = s.sem_creditos.janela_horas;
	const frases = grupos.map((g) => {
		const quem = g.nome === 'Claude' || g.nome === 'Maritaca' ? `A ${g.nome}` : `O modelo ${g.nome}`;
		return `${quem} recusou ${plural(g.eventos, 'chamada', 'chamadas')} por falta de créditos nas últimas ${h} h (a última ${haQuanto(g.ultimo_evento, agora)}).`;
	});
	return {
		texto: `${frases.join(' ')} Não é o provedor do chat da Darcy: só as funções que ainda usam essa conta falham.`,
		links: grupos.some((g) => g.nome === 'Maritaca') ? [PAINEL_MARITACA] : []
	};
}

/**
 * Alertas do topo do dashboard, na ordem que o banco devolveu (prioridade:
 * sem créditos, urgente, atenção, desatualizado). `agora` só formata o "há X".
 */
export function alertasSaldo(s: AiSaldoStatus | null | undefined, agora: Date): AlertaSaldo[] {
	if (!s) return [];
	// Recusa só de provedor secundário não é alerta de topo (banco sem a
	// migration 20261117 ainda devolve 'sem_creditos' nesse caso).
	const alertas = (s.alertas ?? []).filter((n) => n !== 'sem_creditos' || semCreditosNoPrincipal(s));
	return alertas.map((nivel): AlertaSaldo => {
		const tom = TOM_DO_NIVEL[nivel];
		switch (nivel) {
			case 'sem_creditos':
				return { nivel, tom, ...alertaSemCreditos(s, agora) };
			case 'urgente':
				return {
					nivel,
					tom,
					titulo: 'Urgente: saldo da IA acabando',
					texto: `${resumoSaldo(s)} (${motivoLimiar(s, s.limiares.urgente_reais, s.limiares.urgente_dias)}). Recarregue em platform.claude.com.`,
					links: [PAINEL_CLAUDE]
				};
			case 'atencao':
				return {
					nivel,
					tom,
					titulo: 'Atenção: saldo da IA baixo',
					texto: `${resumoSaldo(s)} (${motivoLimiar(s, s.limiares.atencao_reais, s.limiares.atencao_dias)}).`,
					links: [PAINEL_CLAUDE]
				};
			case 'desatualizado':
				return {
					nivel,
					tom,
					titulo: 'Saldo desatualizado — confira em platform.claude.com',
					texto: s.ultimo_registro
						? `O último registro foi ${haQuanto(s.ultimo_registro.registrado_em, agora)} (mais de ${s.limiares.desatualizado_dias} dias). Informe o saldo que aparece no painel da Claude.`
						: 'O saldo da Claude nunca foi informado. Informe o valor que aparece no painel para o dashboard estimar quanto ainda resta.',
					links: [PAINEL_CLAUDE]
				};
		}
	});
}

/** "Saldo atual de R$ 100,00 · Ana Admin · há 3 dias". */
export function textoUltimoRegistro(s: AiSaldoStatus | null | undefined, agora: Date): string {
	const r = s?.ultimo_registro;
	if (!r) return 'Nenhum saldo informado ainda.';
	const quem = r.nome || r.email || 'admin sem cadastro';
	return `${ROTULO_TIPO[r.tipo]} de ${fmtMoeda(r.valor, s!.moeda)} · ${quem} · ${haQuanto(r.registrado_em, agora)}`;
}

/**
 * Valor digitado no formulário → número. Aceita "1.234,56", "1234,56",
 * "1234.56", "R$ 50", "US$ 50". `null` quando não é um valor válido (vazio, negativo,
 * zero numa recarga, texto).
 */
export function parseValorReais(entrada: string, tipo: AiSaldoTipoRegistro = 'saldo_atual'): number | null {
	let t = entrada.replace(/(US|R)\$/gi, '').replace(/\s/g, '');
	if (!t) return null;
	if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.');
	if (!/^\d+(\.\d{1,2})?$/.test(t)) return null;
	const v = Number(t);
	if (!Number.isFinite(v) || v < 0) return null;
	if (tipo === 'recarga' && v === 0) return null;
	return v;
}

const fmtDataHoraBr = new Intl.DateTimeFormat('pt-BR', {
	timeZone: 'America/Sao_Paulo',
	day: '2-digit',
	month: '2-digit',
	year: 'numeric',
	hour: '2-digit',
	minute: '2-digit'
});

/** "27/09/2026, 14:00" no fuso de Brasília; '—' sem data. */
export function fmtDataHora(iso: string | null | undefined): string {
	if (!iso) return '—';
	const d = new Date(iso);
	return Number.isFinite(d.getTime()) ? fmtDataHoraBr.format(d) : '—';
}
