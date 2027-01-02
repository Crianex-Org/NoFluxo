/**
 * Analytics de uso (#353): registra um acesso por navegação do frontend nos
 * contadores diários do banco (migration 20261117000000_analytics_acessos.sql).
 *
 * Privacidade: só a rota normalizada (padrão do SvelteKit, sem IDs, query ou
 * hash) e, para usuário logado, um HMAC do dia + id — não reversível sem o
 * segredo e diferente a cada dia. Nada de IP, user-agent ou payload.
 */
import { createHmac } from "crypto";
import { ROTAS_CONHECIDAS } from "./rotas-conhecidas";

/** Mesmo formato do CHECK da tabela: o que não casa vira '/outros'. */
export const RE_ROTA_ANALYTICS = /^\/[A-Za-z0-9/:_-]{0,80}$/;
export const ROTA_OUTROS = "/outros";

/** Rota recebida do cliente → rota que pode ir para o banco. */
export function validarRotaAnalytics(rota: unknown): string {
    if (typeof rota !== "string") return ROTA_OUTROS;
    const r = rota.trim();
    if (!RE_ROTA_ANALYTICS.test(r) || r.includes("//")) return ROTA_OUTROS;
    // barra final não cria uma rota nova no ranking
    const sem = r.length > 1 && r.endsWith("/") ? r.slice(0, -1) : r;
    // endpoint público: só rotas que existem no app entram no ranking
    return ROTAS_CONHECIDAS.has(sem) ? sem : ROTA_OUTROS;
}

/**
 * Erro do Supabase Auth ao validar o token → o token é inválido (cacheável)?
 * 429 é limite de taxa do Auth, não um veredito sobre o token: tratar como
 * inválido tiraria o aluno do DAU por todo o TTL do cache.
 */
export function statusIndicaTokenInvalido(status: number): boolean {
    return status >= 400 && status < 500 && status !== 429;
}

/** Dia corrente em Brasília (AAAA-MM-DD), o mesmo dia que o banco usa. */
export function diaBrasilia(agora: Date = new Date()): string {
    return new Intl.DateTimeFormat("en-CA", {
        timeZone: "America/Sao_Paulo",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
    }).format(agora);
}

/** HMAC-SHA256(segredo, "dia:id"): conta o usuário no DAU sem identificá-lo. */
export function hashUsuarioDia(userId: string, dia: string, segredo: string): string {
    return createHmac("sha256", segredo).update(`${dia}:${userId}`).digest("hex");
}

/** Formato de um JWT (três partes base64url) com tamanho razoável. */
const RE_JWT = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
export function pareceJwt(token: string): boolean {
    return token.length <= 4096 && RE_JWT.test(token);
}

/**
 * Cache curto token → id do usuário: cada navegação manda o mesmo token, e
 * validar no Supabase a cada clique custaria uma ida e volta por acesso.
 * Também junta validações simultâneas do mesmo token numa chamada só.
 */
export class CacheTokenUsuario {
    private readonly mapa = new Map<string, { userId: string | null; expira: number }>();
    readonly pendentes = new Map<string, Promise<string | null>>();

    constructor(
        private readonly ttlMs = 5 * 60 * 1000,
        private readonly maxEntradas = 2000,
    ) {}

    get(token: string, agora = Date.now()): string | null | undefined {
        const e = this.mapa.get(token);
        if (!e) return undefined;
        if (e.expira <= agora) {
            this.mapa.delete(token);
            return undefined;
        }
        return e.userId;
    }

    set(token: string, userId: string | null, agora = Date.now()): void {
        if (this.mapa.size >= this.maxEntradas) {
            // descarta o mais antigo (Map mantém a ordem de inserção)
            const primeiro = this.mapa.keys().next().value;
            if (primeiro !== undefined) this.mapa.delete(primeiro);
        }
        this.mapa.set(token, { userId, expira: agora + this.ttlMs });
    }
}

export interface DependenciasAcesso {
    /**
     * Valida o token no Supabase; `null` = inválido/expirado (vai para o
     * cache). Falha transitória (rede, 5xx) deve LANÇAR: não é cacheada, para
     * não tirar o aluno do DAU por 5 minutos por um soluço do Supabase.
     */
    resolverUsuario: (token: string) => Promise<string | null>;
    /** Chama a RPC registrar_acesso com o dia (Brasília) usado no hash. */
    gravar: (rota: string, usuarioHash: string | null, dia: string) => Promise<void>;
    cache: CacheTokenUsuario;
    /** ANALYTICS_HASH_SECRET; sem ele o acesso conta só na rota, não no DAU. */
    segredo: string | null;
    agora?: () => Date;
}

/** Token Bearer do header Authorization, ou null. */
export function tokenDoHeader(authorization: unknown): string | null {
    if (typeof authorization !== "string") return null;
    const t = authorization.startsWith("Bearer ") ? authorization.slice(7) : authorization;
    return t.trim() || null;
}

/** Registra um acesso: rota sempre; usuário (hash do dia) só se logado e com segredo. */
export async function registrarAcesso(
    rotaBruta: unknown,
    token: string | null,
    deps: DependenciasAcesso,
): Promise<{ rota: string; contouUsuario: boolean }> {
    const rota = validarRotaAnalytics(rotaBruta);
    // Um dia só para o hash e para a gravação (a validação do token pode
    // atravessar a meia-noite).
    const dia = diaBrasilia(deps.agora?.() ?? new Date());
    let usuarioHash: string | null = null;

    // Token que nem tem cara de JWT não vale uma ida ao Supabase.
    if (token && deps.segredo && pareceJwt(token)) {
        let userId = deps.cache.get(token);
        if (userId === undefined) {
            let pendente = deps.cache.pendentes.get(token);
            if (!pendente) {
                pendente = deps
                    .resolverUsuario(token)
                    .then((id) => {
                        deps.cache.set(token, id);
                        return id;
                    })
                    .finally(() => deps.cache.pendentes.delete(token));
                deps.cache.pendentes.set(token, pendente);
            }
            userId = await pendente.catch(() => null);
        }
        if (userId) {
            usuarioHash = hashUsuarioDia(userId, dia, deps.segredo);
        }
    }

    await deps.gravar(rota, usuarioHash, dia);
    return { rota, contouUsuario: usuarioHash !== null };
}
