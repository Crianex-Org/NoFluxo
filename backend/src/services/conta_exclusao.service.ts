/**
 * Exclusão de conta por autoatendimento (plano 2026-10-18_exclusao-de-conta-autoatendimento.md,
 * v3.1, + adendo de produção 2026-10-19).
 *
 * Serviço PURO: recebe o cliente Supabase (service role) por injeção e não conhece Express.
 * O controller (`controllers/conta_controller.ts`) autentica o token e traduz `Resposta` em HTTP.
 *
 * Ordem do POST (§4.4): passo 0 (sem efeito) → `iniciar` → signOut(global, não fatal) → ban →
 * lotes de estudo → RPC final → Storage → deleteUser → `login_removido`. A 2ª passagem
 * (`segunda_passagem`) e as retomadas são da reconciliação (`reconciliar`, §4.5).
 *
 * Regra de ouro: enquanto o pedido está `iniciada`, nada foi apagado; a primeira transação que
 * apaga algo (o 1º lote) grava `apagando` no mesmo commit. Depois disso o pedido só anda para a
 * frente: erro vira 202 `em_andamento` e a reconciliação termina o trabalho. NUNCA se faz unban
 * depois de `apagando`.
 *
 * Logs: nunca email, token ou id de conta; só `pedido_id` e os 8 primeiros caracteres do sha256
 * do `auth_id` (o mesmo hash do registro do pedido).
 */

import { createHash } from "crypto";

// ───────────────────────── constantes ─────────────────────────

/** Timeout do fetch de cada RPC. Precisa ser MAIOR que o statement_timeout do `authenticator` (8 s). */
export const RPC_TIMEOUT_MS = 20_000;
/** statement_timeout efetivo do papel `authenticator` (preflight de produção confirma). */
export const STATEMENT_TIMEOUT_DB_MS = 8_000;
/** Timeout das chamadas admin do Auth (signOut/ban/deleteUser), que não aceitam AbortSignal. */
export const ADMIN_TIMEOUT_MS = 20_000;
export const BAN_DURATION = "876000h";
export const UNBAN_DURATION = "none";
/** Idade máxima do `amr` mais recente (D2). */
export const AMR_MAX_AGE_S = 600;
/** Relógio máximo de uma requisição no laço de lotes (§4.4 passo 4). */
export const LOTES_WALL_MS = 60_000;
export const DEFAULT_MAX_LOTES = 200;
export const DEFAULT_JWT_EXPIRY_S = 3600;
export const DELETE_USER_TENTATIVAS = 3;
export const STORAGE_BUCKET = "ticket-attachments";
/** Pedidos parados há mais que isto entram na reconciliação (§4.5). */
export const RECONCILIAR_IDADE_MIN_MS = 2 * 60_000;
/** Folga depois da validade do JWT antes da 2ª passagem (§4.4 passo 8). */
export const SEGUNDA_PASSAGEM_FOLGA_MS = 10 * 60_000;
export const ALERTA_APOS_MS = 24 * 60 * 60_000;
export const RECONCILIAR_LIMITE = 20;
const STORAGE_PAGINA = 100;
const STORAGE_MAX_ITERACOES = 500;

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const UUID_QUALQUER = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
const EMAIL_RE = /[^\s@<>"']+@[^\s@<>"']+/g;
const JWT_RE = /eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]*/g;

const STATUS_EM_ANDAMENTO = new Set(["iniciada", "apagando", "dados_apagados", "arquivos_pendentes"]);
const STATUS_CONCLUIDA = new Set(["login_removido", "concluida"]);

// ───────────────────────── tipos ─────────────────────────

export interface Resposta {
    http: number;
    body: Record<string, unknown>;
}

export interface LogSink {
    info(message: string): void;
    warn(message: string): void;
    error(message: string): void;
}

interface RpcResultado {
    data: unknown;
    error: { message?: string; code?: string } | null;
}
interface RpcBuilder extends PromiseLike<RpcResultado> {
    abortSignal(signal: AbortSignal): RpcBuilder;
}

/** Subconjunto do SupabaseClient que o serviço usa (facilita o fake dos testes). */
export interface ContaSupabase {
    auth: {
        getClaims(jwt: string): Promise<{ data: { claims: Record<string, unknown> } | null; error: unknown }>;
        admin: {
            signOut(jwt: string, scope?: "global" | "local" | "others"): Promise<{ error: unknown }>;
            updateUserById(id: string, attrs: { ban_duration: string }): Promise<{ data?: unknown; error: unknown }>;
            getUserById(id: string): Promise<{ data: { user: { banned_until?: string | null } | null } | null; error: unknown }>;
            deleteUser(id: string, shouldSoftDelete?: boolean): Promise<{ data?: unknown; error: unknown }>;
        };
    };
    rpc(fn: string, args?: Record<string, unknown>): RpcBuilder;
    storage: {
        from(bucket: string): {
            list(path: string, options?: Record<string, unknown>): Promise<{ data: Array<Record<string, unknown>> | null; error: unknown }>;
            remove(paths: string[]): Promise<{ data: unknown; error: unknown }>;
        };
    };
}

export interface ContaConfig {
    /** ACCOUNT_DELETION_ENABLED (padrão false). */
    enabled: boolean;
    /** EXCLUSAO_MAX_LOTES (padrão 200). */
    maxLotes: number;
    /** EXCLUSAO_JWT_EXPIRY_S: validade do JWT do projeto, base do atraso da 2ª passagem. */
    jwtExpiryS: number;
    /** Relógio máximo do laço de lotes por requisição. */
    lotesWallMs: number;
}

export function resolveContaConfig(env: NodeJS.ProcessEnv = process.env): ContaConfig {
    const inteiro = (v: string | undefined, d: number) => {
        const n = Number.parseInt(v ?? "", 10);
        return Number.isInteger(n) && n > 0 ? n : d;
    };
    return {
        enabled: (env.ACCOUNT_DELETION_ENABLED ?? "").trim().toLowerCase() === "true",
        maxLotes: inteiro(env.EXCLUSAO_MAX_LOTES, DEFAULT_MAX_LOTES),
        jwtExpiryS: inteiro(env.EXCLUSAO_JWT_EXPIRY_S, DEFAULT_JWT_EXPIRY_S),
        lotesWallMs: LOTES_WALL_MS,
    };
}

export interface ContaDeps {
    supabase: ContaSupabase;
    log: LogSink;
    config?: Partial<ContaConfig>;
    now?: () => number;
    sleep?: (ms: number) => Promise<void>;
}

export interface UsuarioConta {
    id: string;
    is_anonymous?: boolean;
}

/** Linha devolvida por `exclusao_conta_reivindicar` (campos que a reconciliação usa). */
export interface PedidoReivindicado {
    pedido_id: string;
    status: string;
    auth_id_pendente?: string | null;
    solicitado_em?: string | null;
    apagando_em?: string | null;
    dados_apagados_em?: string | null;
    auth_apagado_em?: string | null;
    desbanido_em?: string | null;
}

export interface ResumoReconciliacao {
    indisponivel: boolean;
    reivindicados: number;
    resolvidos: number;
    adiados: number;
    erros: number;
}

// ───────────────────────── utilidades ─────────────────────────

export function isUuidV4(v: unknown): v is string {
    return typeof v === "string" && UUID_V4.test(v);
}

/** 8 primeiros caracteres do sha256 do auth_id (mesma função do registro do pedido). */
export function hashCurto(authId: string): string {
    return createHash("sha256").update(authId).digest("hex").slice(0, 8);
}

/** Tira de uma mensagem de erro qualquer id, email ou JWT antes de logar ou gravar. */
export function sanitizarErro(e: unknown, max = 200): string {
    const bruto = e instanceof Error ? e.message : typeof e === "string" ? e : (e as { message?: unknown })?.message;
    const msg = typeof bruto === "string" ? bruto : "erro";
    return msg.replace(JWT_RE, "[jwt]").replace(EMAIL_RE, "[email]").replace(UUID_QUALQUER, "[id]").slice(0, max);
}

function msgDe(e: unknown): string {
    if (!e) return "";
    if (typeof e === "string") return e;
    const m = (e as { message?: unknown }).message;
    return typeof m === "string" ? m : "";
}

function statusDe(e: unknown): number | undefined {
    const s = (e as { status?: unknown })?.status;
    return typeof s === "number" ? s : undefined;
}

function codeDe(e: unknown): string {
    const c = (e as { code?: unknown })?.code;
    return typeof c === "string" ? c : "";
}

function ehUserNotFound(e: unknown): boolean {
    return /user.?not.?found/i.test(msgDe(e)) || /user_not_found/i.test(codeDe(e)) || statusDe(e) === 404;
}

function ehErroDeFk(e: unknown): boolean {
    return /foreign key|23503|violates|Database error deleting user/i.test(msgDe(e) + " " + codeDe(e));
}

export function statusPublico(interno: string | null | undefined): "em_andamento" | "concluida" | "falhou_sem_efeito" | null {
    if (!interno) return null;
    if (STATUS_EM_ANDAMENTO.has(interno) || interno === "em_andamento") return "em_andamento";
    if (STATUS_CONCLUIDA.has(interno)) return "concluida";
    if (interno === "falhou_sem_efeito") return "falhou_sem_efeito";
    return null;
}

/** Função RPC ausente no PostgREST (migração não aplicada): a rota recusa com 503, sem efeito. */
function rpcAusente(e: unknown): boolean {
    return codeDe(e) === "PGRST202" || /could not find the function|does not exist/i.test(msgDe(e));
}

const INDISPONIVEL: Resposta = { http: 503, body: { codigo: "EXCLUSAO_INDISPONIVEL" } };

function ehObjeto(v: unknown): v is Record<string, unknown> {
    return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** Código de bloqueio vindo do SQL → resposta HTTP. `null` = sem bloqueio. */
export function mapearBloqueio(codigo: unknown): Resposta | null {
    if (typeof codigo !== "string" || !codigo) return null;
    const c = codigo.toUpperCase();
    if (c === "ESTUDOS_SEM_SUPORTE_A_EXCLUSAO") {
        return { http: 503, body: { codigo: "EXCLUSAO_INDISPONIVEL" } };
    }
    if (c === "CONTA_ADMIN" || c === "ADMIN") {
        return { http: 409, body: { codigo: "CONTA_ADMIN" } };
    }
    if (
        c === "CONTA_COM_AUTORIA_EDITORIAL" ||
        c === "EDITORIAL_AUTHOR_ERASURE_REQUIRES_MAINTAINER" ||
        c === "MODERATOR_ERASURE_REQUIRES_MAINTAINER"
    ) {
        return { http: 409, body: { codigo: "CONTA_COM_AUTORIA_EDITORIAL" } };
    }
    return { http: 409, body: { codigo: "CONTA_COM_AUTORIA_EDITORIAL" } };
}

function extrairBloqueio(v: unknown): string | null {
    if (typeof v === "string") return v || null;
    if (ehObjeto(v) && typeof v.codigo === "string") return v.codigo;
    return null;
}

const ERRO_INTERNO: Resposta = { http: 500, body: { error: "Internal server error" } };
const NADA_APAGADO: Resposta = { http: 500, body: { error: "Nada foi apagado.", codigo: "NADA_APAGADO" } };

// ───────────────────────── serviço ─────────────────────────

/** Contexto de um pedido em execução. `token` só existe no caminho da requisição. */
interface Ctx {
    pedido: string;
    authId: string;
    tag: string;
    modo: "requisicao" | "job";
    iniciouEm: number;
}

type Fase = { tipo: "ok" } | { tipo: "resposta"; resp: Resposta } | { tipo: "adiado" };

export class ContaExclusaoService {
    private readonly sb: ContaSupabase;
    private readonly log: LogSink;
    private readonly cfg: ContaConfig;
    private readonly now: () => number;
    private readonly sleep: (ms: number) => Promise<void>;

    constructor(deps: ContaDeps) {
        this.sb = deps.supabase;
        this.log = deps.log;
        this.cfg = { ...resolveContaConfig({}), ...(deps.config ?? {}) };
        this.now = deps.now ?? (() => Date.now());
        this.sleep = deps.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
    }

    // ── primitivas de I/O ────────────────────────────────────

    /** RPC com timeout de 20 s; nunca lança. */
    private async rpc(fn: string, args: Record<string, unknown>): Promise<RpcResultado> {
        const ac = new AbortController();
        const timer = setTimeout(() => ac.abort(), RPC_TIMEOUT_MS);
        try {
            const r = await this.sb.rpc(fn, args).abortSignal(ac.signal);
            return { data: r?.data ?? null, error: r?.error ?? null };
        } catch (e) {
            return { data: null, error: { message: ac.signal.aborted ? "rpc timeout" : sanitizarErro(e) } };
        } finally {
            clearTimeout(timer);
        }
    }

    /** Chamada admin do Auth com teto de tempo; nunca lança. */
    private async admin<T extends { error: unknown }>(fn: () => Promise<T>): Promise<T> {
        let timer: NodeJS.Timeout | undefined;
        const limite = new Promise<T>((resolve) => {
            timer = setTimeout(() => resolve({ error: { message: "admin timeout" } } as T), ADMIN_TIMEOUT_MS);
        });
        try {
            return await Promise.race([fn(), limite]);
        } catch (e) {
            return { error: { message: sanitizarErro(e) } } as T;
        } finally {
            clearTimeout(timer);
        }
    }

    private mkCtx(pedido: string, authId: string, modo: Ctx["modo"]): Ctx {
        return { pedido, authId, modo, tag: `pedido=${pedido} h=${hashCurto(authId)}`, iniciouEm: this.now() };
    }

    private warn(ctx: Ctx, msg: string, err?: unknown): void {
        this.log.warn(`[exclusao ${ctx.tag}] ${msg}${err !== undefined ? `: ${sanitizarErro(err)}` : ""}`);
    }

    private info(ctx: Ctx, msg: string): void {
        this.log.info(`[exclusao ${ctx.tag}] ${msg}`);
    }

    // ── GET /conta/exclusao-resumo ───────────────────────────

    async resumo(user: UsuarioConta | null): Promise<Resposta> {
        if (!user?.id || user.is_anonymous) {
            return { http: 401, body: { codigo: "LOGIN_NECESSARIO" } };
        }
        if (!this.cfg.enabled) return { http: 503, body: { codigo: "EXCLUSAO_INDISPONIVEL" } };
        const r = await this.rpc("exclusao_conta_resumo", { p_auth_id: user.id });
        if (r.error && rpcAusente(r.error)) {
            this.log.warn("[exclusao resumo] RPC ausente (migração não aplicada)");
            return INDISPONIVEL;
        }
        if (r.error || !ehObjeto(r.data)) {
            this.log.warn(`[exclusao resumo] RPC falhou: ${sanitizarErro(r.error)}`);
            return ERRO_INTERNO;
        }
        const bloqueio = extrairBloqueio(r.data.bloqueio);
        const mapeado = mapearBloqueio(bloqueio);
        if (mapeado?.http === 503) return mapeado;
        const contagens: Record<string, number> = {};
        if (ehObjeto(r.data.contagens)) {
            for (const [k, v] of Object.entries(r.data.contagens)) {
                if (typeof v === "number" && Number.isFinite(v)) contagens[k] = v;
            }
        }
        return {
            http: 200,
            body: { bloqueio: mapeado ? (mapeado.body.codigo as string) : null, contagens },
        };
    }

    // ── POST /conta/exclusao-status ──────────────────────────

    async statusPedido(pedidoId: unknown): Promise<Resposta> {
        const desconhecido: Resposta = { http: 404, body: { codigo: "PEDIDO_DESCONHECIDO" } };
        if (!isUuidV4(pedidoId)) return desconhecido;
        const r = await this.rpc("exclusao_conta_status", { p_pedido: pedidoId.toLowerCase() });
        if (r.error) {
            this.log.warn(`[exclusao status] RPC falhou: ${sanitizarErro(r.error)}`);
            return ERRO_INTERNO;
        }
        let interno: string | null = null;
        let desbanidoEm: unknown = undefined;
        if (typeof r.data === "string") interno = r.data;
        else if (ehObjeto(r.data) && typeof r.data.status === "string") {
            interno = r.data.status;
            desbanidoEm = r.data.desbanido_em;
        }
        const publico = statusPublico(interno);
        if (!publico) return desconhecido;
        // falhou_sem_efeito só depois do unban confirmado (desbanido_em). Quando a RPC devolve só
        // texto, ela mesma aplica a regra (devolve outro valor enquanto o unban não foi confirmado).
        if (interno === "falhou_sem_efeito" && desbanidoEm !== undefined && !desbanidoEm) {
            return { http: 200, body: { status: "em_andamento" } };
        }
        return { http: 200, body: { status: publico } };
    }

    // ── POST /conta/excluir ──────────────────────────────────

    async excluir(token: string, user: UsuarioConta | null, body: unknown): Promise<Resposta> {
        // Passo 0 (§4.2): nada disto tem efeito.
        if (!token || !user?.id || user.is_anonymous) {
            return { http: 401, body: { codigo: "LOGIN_NECESSARIO" } };
        }
        const claimsRes = await this.lerClaims(token);
        if (!claimsRes) return { http: 401, body: { codigo: "REAUTENTICACAO_NECESSARIA" } };
        const { claims } = claimsRes;
        if (!this.amrRecente(claims)) return { http: 401, body: { codigo: "REAUTENTICACAO_NECESSARIA" } };
        if (!this.cfg.enabled) return { http: 503, body: { codigo: "EXCLUSAO_INDISPONIVEL" } };

        const b = ehObjeto(body) ? body : {};
        if (!isUuidV4(b.pedido_id)) return { http: 400, body: { codigo: "PEDIDO_ID_INVALIDO" } };
        if (typeof b.confirmacao !== "string" || b.confirmacao.trim().toUpperCase() !== "EXCLUIR") {
            return { http: 400, body: { codigo: "CONFIRMACAO_INVALIDA" } };
        }
        const pedido = b.pedido_id.toLowerCase();
        const sub = (typeof claims.sub === "string" && claims.sub ? claims.sub : user.id).toLowerCase();
        const esperado = typeof b.user_id_esperado === "string" ? b.user_id_esperado.trim().toLowerCase() : "";
        if (!esperado || esperado !== sub) return { http: 409, body: { codigo: "CONTA_DIFERENTE" } };

        const authId = sub;
        const ctx = this.mkCtx(pedido, authId, "requisicao");

        // Ban preexistente: o unban deste fluxo nunca pode levantar um ban que ele não aplicou.
        const u = await this.admin(() => this.sb.auth.admin.getUserById(authId));
        if (u.error || !u.data?.user) {
            this.warn(ctx, "getUserById falhou no passo 0", u.error);
            return ERRO_INTERNO;
        }
        const ate = u.data.user.banned_until ? Date.parse(u.data.user.banned_until) : NaN;
        if (Number.isFinite(ate) && ate > this.now()) return { http: 409, body: { codigo: "CONTA_BLOQUEADA" } };

        const resumo = await this.rpc("exclusao_conta_resumo", { p_auth_id: authId });
        if (resumo.error && rpcAusente(resumo.error)) {
            this.warn(ctx, "RPC de resumo ausente (migração não aplicada); sem efeito", resumo.error);
            return INDISPONIVEL;
        }
        if (resumo.error || !ehObjeto(resumo.data)) {
            this.warn(ctx, "resumo falhou no passo 0", resumo.error);
            return ERRO_INTERNO;
        }
        const bloqueio = mapearBloqueio(extrairBloqueio(resumo.data.bloqueio));
        if (bloqueio) return bloqueio; // 409 CONTA_ADMIN / CONTA_COM_AUTORIA_EDITORIAL ou 503, sem efeito

        // 1. iniciar
        const ini = await this.rpc("exclusao_conta_iniciar", { p_pedido: pedido, p_auth_id: authId });
        if (ini.error) {
            const m = msgDe(ini.error).toUpperCase();
            if (m.includes("PEDIDO_INVALIDO")) return { http: 409, body: { codigo: "PEDIDO_INVALIDO" } };
            if (m.includes("LIMITE")) return { http: 429, body: { codigo: "LIMITE_PEDIDOS" } };
            this.warn(ctx, "iniciar falhou", ini.error);
            return ERRO_INTERNO;
        }
        const decisao = this.decidirIniciar(ini.data, pedido);
        if (decisao) return decisao;

        // 2. signOut global, ainda sem ban. Não fatal: ban e deleteUser cobrem o caso.
        const so = await this.admin(() => this.sb.auth.admin.signOut(token, "global"));
        if (so.error) this.warn(ctx, "signOut(global) falhou; seguindo", so.error);

        // 3. ban
        const ban = await this.admin(() => this.sb.auth.admin.updateUserById(authId, { ban_duration: BAN_DURATION }));
        if (ban.error) {
            this.warn(ctx, "ban falhou; desfazendo", ban.error);
            return this.falhaNoBan(ctx);
        }

        // 4–7
        const fase = await this.executarDepoisDoBan(ctx);
        if (fase.tipo === "resposta") return fase.resp;
        if (fase.tipo === "adiado") return { http: 202, body: { status: "em_andamento", protocolo: pedido } };
        return { http: 200, body: { status: "concluida", protocolo: pedido } };
    }

    private async lerClaims(token: string): Promise<{ claims: Record<string, unknown> } | null> {
        try {
            const r = await this.sb.auth.getClaims(token);
            if (r.error || !r.data?.claims) return null;
            return { claims: r.data.claims };
        } catch {
            return null;
        }
    }

    private amrRecente(claims: Record<string, unknown>): boolean {
        const amr = claims.amr;
        if (!Array.isArray(amr) || amr.length === 0) return false;
        let max = -Infinity;
        for (const e of amr) {
            const t = ehObjeto(e) ? e.timestamp : undefined;
            if (typeof t === "number" && Number.isFinite(t) && t > max) max = t;
        }
        return Number.isFinite(max) && max >= this.now() / 1000 - AMR_MAX_AGE_S;
    }

    /** Resposta pronta se o `iniciar` não é um pedido novo; `null` se deve seguir o fluxo. */
    private decidirIniciar(data: unknown, pedido: string): Resposta | null {
        if (!ehObjeto(data)) return ERRO_INTERNO;
        const cod = typeof data.codigo === "string" ? data.codigo.toUpperCase() : "";
        const st = typeof data.status === "string" ? data.status : "";
        if (cod === "PEDIDO_INVALIDO") return { http: 409, body: { codigo: "PEDIDO_INVALIDO" } };
        if (cod === "PEDIDO_ATIVO") {
            return {
                http: 409,
                body: {
                    codigo: "PEDIDO_ATIVO",
                    pedido_id: typeof data.pedido_id === "string" ? data.pedido_id : null,
                    status: statusPublico(st) ?? "em_andamento",
                },
            };
        }
        if (cod === "LIMITE" || cod === "LIMITE_EXCEDIDO" || cod === "LIMITE_PEDIDOS") {
            return { http: 429, body: { codigo: "LIMITE_PEDIDOS" } };
        }
        if (cod === "CRIADO" || data.novo === true || data.criado === true) return null;
        // Pedido que já existia (mesmo pedido_id): nunca repete passo.
        if (STATUS_EM_ANDAMENTO.has(st)) return { http: 202, body: { status: "em_andamento", protocolo: pedido } };
        if (STATUS_CONCLUIDA.has(st)) return { http: 200, body: { status: "concluida", protocolo: pedido } };
        if (st === "falhou_sem_efeito") return { http: 409, body: { codigo: "PEDIDO_ENCERRADO" } };
        return ERRO_INTERNO;
    }

    // ── desfazer: unban + marcar ─────────────────────────────

    /** Unban idempotente (`ban_duration:'none'`). Devolve true se o Auth confirmou. */
    private async unban(ctx: Ctx): Promise<boolean> {
        const r = await this.admin(() => this.sb.auth.admin.updateUserById(ctx.authId, { ban_duration: UNBAN_DURATION }));
        if (r.error) {
            this.warn(ctx, "unban falhou", r.error);
            return false;
        }
        return true;
    }

    /**
     * Unban + releitura: um ban cujo PUT chegou ao Auth depois do nosso unban (timeout do admin,
     * resposta perdida) deixaria o usuário banido mesmo com `desbanido_em` gravado. Só devolve true
     * quando `banned_until` é nulo/passado; senão faz um unban a mais e relê. Nunca lança.
     */
    private async desfazerBan(ctx: Ctx): Promise<boolean> {
        for (let rodada = 0; rodada < 2; rodada++) {
            if (!(await this.unban(ctx))) return false;
            const u = await this.admin(() => this.sb.auth.admin.getUserById(ctx.authId));
            if (u.error) {
                if (ehUserNotFound(u.error)) return true;
                this.warn(ctx, "getUserById falhou após o unban", u.error);
                return false;
            }
            const ate = u.data?.user?.banned_until ? Date.parse(u.data.user.banned_until) : NaN;
            if (!(Number.isFinite(ate) && ate > this.now())) return true;
            this.warn(ctx, "usuário segue banido após o unban (ban tardio?)", "banned_until futuro");
        }
        return false;
    }

    private async marcarDesbanido(ctx: Ctx): Promise<void> {
        const r = await this.rpc("exclusao_conta_desbanido", { p_pedido: ctx.pedido });
        if (r.error) this.warn(ctx, "desbanido não gravado (a reconciliação refaz)", r.error);
    }

    /** `exclusao_conta_marcar`: devolve `{mudou,status}` ou `null` se a chamada falhou. */
    private async marcar(ctx: Ctx, erro: string): Promise<{ mudou: boolean; status: string } | null> {
        const r = await this.rpc("exclusao_conta_marcar", {
            p_pedido: ctx.pedido,
            p_status: "falhou_sem_efeito",
            p_erro: sanitizarErro(erro, 80),
        });
        if (r.error || !ehObjeto(r.data) || typeof r.data.status !== "string") {
            this.warn(ctx, "marcar falhou", r.error ?? "resposta inválida");
            return null;
        }
        return { mudou: r.data.mudou === true, status: r.data.status };
    }

    /**
     * Erro no ban: o ban pode ter sido aplicado mesmo assim, então SEMPRE se manda o unban.
     * unban OK → marcar → desbanido → NADA_APAGADO. unban com erro → nada é marcado; a linha fica
     * `iniciada` e a reconciliação refaz o unban.
     */
    private async falhaNoBan(ctx: Ctx): Promise<Resposta> {
        const ok = await this.desfazerBan(ctx);
        if (!ok) return ERRO_INTERNO; // sem marcar nem desbanido: a reconciliação refaz
        const m = await this.marcar(ctx, "ban");
        if (!m) return ERRO_INTERNO; // linha segue `iniciada`; a varredura de `iniciada` conclui
        await this.marcarDesbanido(ctx);
        return NADA_APAGADO;
    }

    /** Pedido `falhou_sem_efeito`: unban → desbanido → NADA_APAGADO (ou 500 sem código se o unban falhar). */
    private async encerrarSemEfeito(ctx: Ctx): Promise<Resposta> {
        const ok = await this.desfazerBan(ctx);
        if (!ok) return ERRO_INTERNO; // status segue `em_andamento` (sem desbanido_em): a varredura refaz
        await this.marcarDesbanido(ctx);
        return NADA_APAGADO;
    }

    /**
     * Falha de RPC no caminho da requisição: `marcar` PRIMEIRO (espera a transação em curso).
     * `mudou` → unban. Senão a RPC commitou (ou o pedido já andou): segue sem unban.
     */
    private async tratarFalhaRpc(ctx: Ctx, qual: string, err: unknown): Promise<{ resp: Resposta } | { continuar: string }> {
        this.warn(ctx, `${qual} falhou`, err);
        const m = await this.marcar(ctx, qual);
        if (!m) return { resp: ERRO_INTERNO };
        if (m.mudou || m.status === "falhou_sem_efeito") return { resp: await this.encerrarSemEfeito(ctx) };
        if (STATUS_CONCLUIDA.has(m.status)) return { resp: { http: 200, body: { status: "concluida", protocolo: ctx.pedido } } };
        return { continuar: m.status };
    }

    // ── passos 4–7 (compartilhados com a reconciliação) ──────

    private async executarDepoisDoBan(ctx: Ctx): Promise<Fase> {
        const lotes = await this.faseLotes(ctx);
        if (lotes.tipo !== "ok") return lotes;
        const final = await this.faseFinal(ctx);
        if (final.tipo !== "ok") return final;
        return this.faseFinalizar(ctx);
    }

    /** Laço de lotes (§4.4 passo 4). */
    private async faseLotes(ctx: Ctx): Promise<Fase> {
        for (let i = 0; i < this.cfg.maxLotes; i++) {
            if (this.now() - ctx.iniciouEm > this.cfg.lotesWallMs) {
                this.info(ctx, "relógio dos lotes esgotado; a reconciliação continua");
                return { tipo: "adiado" };
            }
            const r = await this.rpc("excluir_dados_estudo_lote", { p_pedido: ctx.pedido, p_auth_id: ctx.authId });
            if (r.error) {
                if (ctx.modo === "job") {
                    this.warn(ctx, "lote falhou (job)", r.error);
                    return { tipo: "adiado" };
                }
                const t = await this.tratarFalhaRpc(ctx, "lote", r.error);
                if ("resp" in t) return { tipo: "resposta", resp: t.resp };
                if (STATUS_CONCLUIDA.has(t.continuar)) return { tipo: "ok" };
                continue; // a RPC commitou ou o pedido já andou: próximo lote
            }
            if (!(ehObjeto(r.data) && r.data.restante === true)) return { tipo: "ok" };
        }
        this.info(ctx, "limite de lotes atingido; a reconciliação continua");
        return { tipo: "adiado" };
    }

    /** RPC final atômica (§4.4 passo 4). Até 2 execuções no caminho da requisição. */
    private async faseFinal(ctx: Ctx): Promise<Fase> {
        const max = ctx.modo === "requisicao" ? 2 : 1;
        for (let tentativa = 1; tentativa <= max; tentativa++) {
            const r = await this.rpc("excluir_dados_da_conta", { p_pedido: ctx.pedido, p_auth_id: ctx.authId });
            if (!r.error) return { tipo: "ok" };
            if (ctx.modo === "job") {
                this.warn(ctx, "RPC final falhou (job)", r.error);
                return { tipo: "adiado" };
            }
            const t = await this.tratarFalhaRpc(ctx, "final", r.error);
            if ("resp" in t) return { tipo: "resposta", resp: t.resp };
            if (t.continuar === "dados_apagados" || t.continuar === "arquivos_pendentes" || STATUS_CONCLUIDA.has(t.continuar)) {
                return { tipo: "ok" }; // a final commitou e a resposta se perdeu
            }
            // ainda `apagando`: a final voltou; tenta de novo uma vez
        }
        return { tipo: "adiado" };
    }

    /** Passos 5 → 7: Storage, deleteUser, login_removido. */
    private async faseFinalizar(ctx: Ctx): Promise<Fase> {
        try {
            await this.limparStorage(ctx.authId);
        } catch (e) {
            this.warn(ctx, "Storage falhou; arquivos_pendentes", e);
            // Melhor esforço: a função SQL pode não aceitar este status; a reconciliação cobre
            // `dados_apagados` do mesmo jeito.
            await this.rpc("exclusao_conta_marcar", { p_pedido: ctx.pedido, p_status: "arquivos_pendentes", p_erro: "storage" });
            return { tipo: "adiado" };
        }
        const apagado = await this.apagarLogin(ctx);
        if (!apagado) return { tipo: "adiado" };
        const lr = await this.rpc("exclusao_conta_login_removido", { p_pedido: ctx.pedido });
        if (lr.error) {
            // O login já foi apagado; a reconciliação regrava (deleteUser "not found" = sucesso).
            this.warn(ctx, "login_removido não gravado", lr.error);
            return { tipo: "adiado" };
        }
        return { tipo: "ok" };
    }

    /** Remove `ticket-attachments/<auth_id>/…` por páginas (recursivo em subpastas). */
    private async limparStorage(authId: string): Promise<void> {
        await this.limparPrefixo(authId, 0);
    }

    private async limparPrefixo(prefixo: string, nivel: number): Promise<void> {
        if (nivel > 4) throw new Error("storage: profundidade excedida");
        const bucket = this.sb.storage.from(STORAGE_BUCKET);
        for (let it = 0; it < STORAGE_MAX_ITERACOES; it++) {
            const l = await bucket.list(prefixo, { limit: STORAGE_PAGINA, offset: 0 });
            if (l.error) {
                if (/bucket.?not.?found/i.test(msgDe(l.error))) return; // sem bucket, sem arquivos
                throw new Error(`storage list: ${sanitizarErro(l.error)}`);
            }
            const itens = l.data ?? [];
            if (itens.length === 0) return;
            const arquivos = itens.filter((i) => i.id !== null && typeof i.name === "string").map((i) => `${prefixo}/${i.name as string}`);
            const pastas = itens.filter((i) => i.id === null && typeof i.name === "string").map((i) => `${prefixo}/${i.name as string}`);
            if (arquivos.length > 0) {
                const rm = await bucket.remove(arquivos);
                if (rm.error) throw new Error(`storage remove: ${sanitizarErro(rm.error)}`);
            }
            for (const p of pastas) await this.limparPrefixo(p, nivel + 1);
            if (arquivos.length === 0 && pastas.length === 0) return;
        }
        throw new Error("storage: iterações excedidas");
    }

    /** deleteUser(id,false) com até 3 tentativas. "user not found" = sucesso. */
    private async apagarLogin(ctx: Ctx): Promise<boolean> {
        let reexecutouFinal = false;
        for (let tentativa = 1; tentativa <= DELETE_USER_TENTATIVAS; tentativa++) {
            const r = await this.admin(() => this.sb.auth.admin.deleteUser(ctx.authId, false));
            if (!r.error || ehUserNotFound(r.error)) return true;
            this.warn(ctx, `deleteUser falhou (tentativa ${tentativa})`, r.error);
            if (ehErroDeFk(r.error) && !reexecutouFinal) {
                // Dado criado na janela do JWT: a RPC final é idempotente para `dados_apagados`.
                reexecutouFinal = true;
                const f = await this.rpc("excluir_dados_da_conta", { p_pedido: ctx.pedido, p_auth_id: ctx.authId });
                if (f.error) this.warn(ctx, "RPC final (reexecução) falhou", f.error);
            } else if (tentativa < DELETE_USER_TENTATIVAS) {
                await this.sleep(250 * 2 ** (tentativa - 1)); // deadlock/transitório: backoff
            }
        }
        return false;
    }

    // ── reconciliação (§4.5) ─────────────────────────────────

    /** Uma passada: reivindica pedidos com lease e processa cada um. Nunca lança. */
    async reconciliar(limite = RECONCILIAR_LIMITE): Promise<ResumoReconciliacao> {
        const resumo: ResumoReconciliacao = { indisponivel: false, reivindicados: 0, resolvidos: 0, adiados: 0, erros: 0 };
        const r = await this.rpc("exclusao_conta_reivindicar", { p_limite: limite });
        if (r.error) {
            if (rpcAusente(r.error)) {
                resumo.indisponivel = true;
                return resumo;
            }
            this.log.warn(`[exclusao reconciliacao] reivindicar falhou: ${sanitizarErro(r.error)}`);
            resumo.erros++;
            return resumo;
        }
        const linhas = Array.isArray(r.data) ? (r.data as PedidoReivindicado[]) : [];
        resumo.reivindicados = linhas.length;
        for (const linha of linhas) {
            try {
                const concluiu = await this.processarLinha(linha);
                if (concluiu) resumo.resolvidos++;
                else resumo.adiados++;
            } catch (e) {
                resumo.erros++;
                this.log.error(`[exclusao pedido=${String(linha?.pedido_id)}] reconciliação lançou: ${sanitizarErro(e)}`);
            }
        }
        return resumo;
    }

    private idadeMs(ref: string | null | undefined): number {
        const t = ref ? Date.parse(ref) : NaN;
        return Number.isFinite(t) ? this.now() - t : Number.POSITIVE_INFINITY;
    }

    /** `true` quando o pedido chegou a um estado terminal nesta passada. */
    private async processarLinha(l: PedidoReivindicado): Promise<boolean> {
        if (!l || !isUuidV4(l.pedido_id) || typeof l.status !== "string") return false;
        const authId = l.auth_id_pendente ?? null;
        const ctx = this.mkCtx(l.pedido_id, authId ?? "", "job");
        let terminou = false;

        switch (l.status) {
            case "iniciada": {
                if (!authId) return false;
                if (this.idadeMs(l.solicitado_em) < RECONCILIAR_IDADE_MIN_MS) return false;
                // marcar espera qualquer transação em curso; só então decide.
                const m = await this.marcar(ctx, "reconciliacao");
                if (!m) return false;
                if (m.mudou || m.status === "falhou_sem_efeito") {
                    terminou = (await this.encerrarSemEfeito(ctx)).body.codigo === "NADA_APAGADO";
                } else {
                    terminou = await this.continuarJob(ctx, m.status);
                }
                break;
            }
            case "falhou_sem_efeito": {
                if (l.desbanido_em) return true;
                if (!authId) return false;
                terminou = await this.varrerUnban(ctx);
                break;
            }
            case "apagando":
            case "dados_apagados":
            case "arquivos_pendentes": {
                if (!authId) return false;
                const ref = l.status === "apagando" ? (l.apagando_em ?? l.solicitado_em) : (l.dados_apagados_em ?? l.apagando_em ?? l.solicitado_em);
                if (this.idadeMs(ref) < RECONCILIAR_IDADE_MIN_MS) return false;
                terminou = await this.continuarJob(ctx, l.status);
                break;
            }
            case "login_removido": {
                const vence = Date.parse(l.auth_apagado_em ?? "");
                const devido = Number.isFinite(vence) ? vence + this.cfg.jwtExpiryS * 1000 + SEGUNDA_PASSAGEM_FOLGA_MS : Number.NEGATIVE_INFINITY;
                if (this.now() < devido) return false;
                const r = await this.rpc("exclusao_conta_segunda_passagem", { p_pedido: l.pedido_id });
                if (r.error) {
                    this.warn(ctx, "2ª passagem falhou", r.error);
                    return false;
                }
                terminou = true;
                break;
            }
            default:
                return false;
        }

        if (!terminou && this.idadeMs(l.solicitado_em) > ALERTA_APOS_MS) {
            this.log.error(`[exclusao ${ctx.tag}] ALERTA: pedido pendente há mais de 24 h (status=${l.status})`);
        }
        return terminou;
    }

    /** Retoma um pedido já em `apagando`/`dados_apagados`/`arquivos_pendentes`. Nunca faz unban. */
    private async continuarJob(ctx: Ctx, status: string): Promise<boolean> {
        if (STATUS_CONCLUIDA.has(status)) return true;
        if (status === "apagando") {
            const lotes = await this.faseLotes(ctx);
            if (lotes.tipo !== "ok") return false;
            const final = await this.faseFinal(ctx);
            if (final.tipo !== "ok") return false;
        }
        const fim = await this.faseFinalizar(ctx);
        return fim.tipo === "ok";
    }

    /** `falhou_sem_efeito` sem `desbanido_em`: confirma o estado real do ban e desfaz. */
    private async varrerUnban(ctx: Ctx): Promise<boolean> {
        const u = await this.admin(() => this.sb.auth.admin.getUserById(ctx.authId));
        if (u.error) {
            if (ehUserNotFound(u.error)) {
                await this.marcarDesbanido(ctx); // usuário inexistente conta como desbanido
                return true;
            }
            this.warn(ctx, "getUserById falhou na varredura de unban", u.error);
            return false;
        }
        const ate = u.data?.user?.banned_until ? Date.parse(u.data.user.banned_until) : NaN;
        if (Number.isFinite(ate) && ate > this.now()) {
            if (!(await this.desfazerBan(ctx))) return false;
        }
        await this.marcarDesbanido(ctx);
        return true;
    }
}
