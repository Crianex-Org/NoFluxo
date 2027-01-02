/**
 * Rate limiting do backend.
 *
 * Fica fora do index.ts pelo mesmo motivo do cors.ts: dá para testar sem subir
 * o servidor inteiro (Supabase, controllers etc.).
 *
 * Pré-mortem de 27/09/2026 (R2): o limiter global rodava sem `trust proxy`.
 * Atrás do Traefik, `req.ip` é o IP do proxy — todos os alunos caíam no MESMO
 * balde de 120 req/min e o 121º aluno do minuto levava 429. Na semana de
 * matrícula isso derruba o site.
 *
 * Pré-mortem R8: as rotas que chamam LLM pago (Maritaca/RAGFlow) ganham um
 * limiter por IP próprio, bem mais apertado que o global. Desde 29/09/2026 elas
 * também exigem login e descontam da cota diária por usuário (utils/ia_acesso.ts);
 * o limiter por IP continua como primeira barreira contra rajadas.
 */

import type { Express, Request } from "express";
import rateLimit, { type RateLimitRequestHandler } from "express-rate-limit";

/**
 * Quantos proxies confiáveis existem na frente do Express (Traefik no K3s = 1).
 * Configurável por `TRUST_PROXY` caso entre um CDN na frente (ex.: 2).
 * Nunca usar `true`: com isso o cliente escolhe o próprio IP via X-Forwarded-For
 * e fura o rate limit.
 */
export function resolveTrustProxy(env: NodeJS.ProcessEnv = process.env): number {
    const n = Number.parseInt(env.TRUST_PROXY ?? "", 10);
    return Number.isInteger(n) && n >= 0 ? n : 1;
}

/** Rotas que nunca devem levar 429 (probes do Kubernetes). */
const SEM_LIMITE = new Set(["/", "/health"]);

/**
 * Ingestão de analytics (#353): uma chamada por tela aberta. Tem balde próprio
 * para não gastar o limite global da API real (Wi-Fi do campus atrás de um IP
 * só). Um 429 aqui só perde a métrica, nunca atrapalha o aluno.
 */
export const ROTAS_ANALYTICS = ["/analytics/acesso"];

/** Rotas que disparam chamada a LLM pago. */
export const ROTAS_IA_PAGA = [
    "/assistente/analyze",
    "/assistente/analyze-sabia",
    "/assistente/analyze-sabia-stream",
    "/assistente/chat",
    "/planejamento/chat",
    "/chat/send",
];

export interface RateLimitOptions {
    globalPorMinuto?: number;
    iaPorMinuto?: number;
    analyticsPorMinuto?: number;
}

function inteiroPositivo(valor: string | undefined, padrao: number): number {
    const n = Number.parseInt(valor ?? "", 10);
    return Number.isInteger(n) && n > 0 ? n : padrao;
}

/**
 * Limites por IP por minuto. Atenção: o Wi-Fi do campus põe muitos alunos atrás
 * do MESMO IP público (NAT) — por isso o teto de IA não é baixo demais e os dois
 * são ajustáveis por env sem mexer em código.
 */
export function resolveLimits(env: NodeJS.ProcessEnv = process.env): Required<RateLimitOptions> {
    return {
        globalPorMinuto: inteiroPositivo(env.RATE_LIMIT_GLOBAL_PER_MIN, 120),
        iaPorMinuto: inteiroPositivo(env.RATE_LIMIT_IA_PER_MIN, 20),
        analyticsPorMinuto: inteiroPositivo(env.RATE_LIMIT_ANALYTICS_PER_MIN, 120),
    };
}

export function createGlobalLimiter(opts: RateLimitOptions = {}): RateLimitRequestHandler {
    return rateLimit({
        windowMs: 60 * 1000,
        limit: opts.globalPorMinuto ?? 120,
        standardHeaders: true,
        legacyHeaders: false,
        skip: (req: Request) => SEM_LIMITE.has(req.path) || ROTAS_ANALYTICS.includes(req.path),
        message: { error: "Muitas requisições. Tente novamente em instantes." },
    });
}

export function createAiLimiter(opts: RateLimitOptions = {}): RateLimitRequestHandler {
    return rateLimit({
        windowMs: 60 * 1000,
        limit: opts.iaPorMinuto ?? 20,
        standardHeaders: true,
        legacyHeaders: false,
        message: { erro: "Você fez muitas perguntas ao assistente em pouco tempo. Aguarde um minuto e tente de novo." },
    });
}

export function createAnalyticsLimiter(opts: RateLimitOptions = {}): RateLimitRequestHandler {
    return rateLimit({
        windowMs: 60 * 1000,
        limit: opts.analyticsPorMinuto ?? 120,
        standardHeaders: true,
        legacyHeaders: false,
        message: { error: "Muitas requisições." },
    });
}

/**
 * Exclusão de conta (plano 2026-10-18, §4.3). Janela de 15 min por IP, em memória e por pod (zera a
 * cada deploy: o limite real é o do banco — 5 pedidos por sujeito em 24 h).
 */
export const ROTAS_CONTA = {
    excluir: "/conta/excluir",
    resumo: "/conta/exclusao-resumo",
    status: "/conta/exclusao-status",
} as const;

export const CONTA_JANELA_MS = 15 * 60 * 1000;

export interface ContaLimits {
    excluirPor15Min: number;
    resumoPor15Min: number;
    statusPor15Min: number;
}

export function resolveContaLimits(env: NodeJS.ProcessEnv = process.env): ContaLimits {
    return {
        excluirPor15Min: inteiroPositivo(env.RATE_LIMIT_CONTA_EXCLUIR_PER_15MIN, 5),
        resumoPor15Min: inteiroPositivo(env.RATE_LIMIT_CONTA_RESUMO_PER_15MIN, 30),
        // Generoso: NAT de campus + polling do status (com backoff no cliente).
        statusPor15Min: inteiroPositivo(env.RATE_LIMIT_CONTA_STATUS_PER_15MIN, 120),
    };
}

function contaLimiter(limit: number): RateLimitRequestHandler {
    return rateLimit({
        windowMs: CONTA_JANELA_MS,
        limit,
        standardHeaders: true,
        legacyHeaders: false,
        message: { codigo: "MUITAS_TENTATIVAS", error: "Muitas tentativas. Tente novamente mais tarde." },
    });
}

export function createContaExcluirLimiter(limites: ContaLimits = resolveContaLimits({})): RateLimitRequestHandler {
    return contaLimiter(limites.excluirPor15Min);
}
export function createContaResumoLimiter(limites: ContaLimits = resolveContaLimits({})): RateLimitRequestHandler {
    return contaLimiter(limites.resumoPor15Min);
}
export function createContaStatusLimiter(limites: ContaLimits = resolveContaLimits({})): RateLimitRequestHandler {
    return contaLimiter(limites.statusPor15Min);
}

/**
 * "Conectar SIGAA" por usuário e senha (temporário, em teste fechado): cada chamada tenta um login no SIGAA
 * da UFRN. Sem um limite apertado, o backend vira um testador de senhas contra a UFRN e o IP do NoFluxo
 * pode ser bloqueado lá. Dois limites com janela de 15 min, em memória e por pod: por IP aqui, antes da
 * autenticação, e por usuário no controller, depois dela (`criarLimitePorChave`).
 */
export const ROTA_SIGAA_SCRAPE = "/sigaa/conectar-scrape";
export const SIGAA_SCRAPE_JANELA_MS = 15 * 60 * 1000;

export interface SigaaScrapeLimits {
    porIp: number;
    porUsuario: number;
}

export function resolveSigaaScrapeLimits(env: NodeJS.ProcessEnv = process.env): SigaaScrapeLimits {
    return {
        porIp: inteiroPositivo(env.RATE_LIMIT_SIGAA_SCRAPE_IP_PER_15MIN, 10),
        porUsuario: inteiroPositivo(env.RATE_LIMIT_SIGAA_SCRAPE_USUARIO_PER_15MIN, 5),
    };
}

export function createSigaaScrapeLimiter(
    limites: SigaaScrapeLimits = resolveSigaaScrapeLimits({}),
): RateLimitRequestHandler {
    return rateLimit({
        windowMs: SIGAA_SCRAPE_JANELA_MS,
        limit: limites.porIp,
        standardHeaders: true,
        legacyHeaders: false,
        message: { codigo: "MUITAS_TENTATIVAS", error: "Muitas tentativas. Tente novamente mais tarde." },
    });
}

/**
 * Janela fixa em memória por chave (ex.: id do usuário já autenticado). `permitir` conta a tentativa e diz se
 * ela cabe no limite. Por pod e zerada a cada deploy, como os limiters por IP.
 */
export function criarLimitePorChave(
    limite: number,
    janelaMs: number,
    agora: () => number = Date.now,
): { permitir(chave: string): boolean } {
    const baldes = new Map<string, { inicio: number; usadas: number }>();
    return {
        permitir(chave: string): boolean {
            const t = agora();
            if (baldes.size > 10_000) {
                for (const [k, b] of baldes) if (t - b.inicio >= janelaMs) baldes.delete(k);
            }
            const b = baldes.get(chave);
            if (!b || t - b.inicio >= janelaMs) {
                baldes.set(chave, { inicio: t, usadas: 1 });
                return true;
            }
            if (b.usadas >= limite) return false;
            b.usadas += 1;
            return true;
        },
    };
}

/** Aplica trust proxy + limiters. Chamar ANTES de registrar as rotas. */
export function applyRateLimits(app: Express, env: NodeJS.ProcessEnv = process.env): void {
    const limites = resolveLimits(env);
    const conta = resolveContaLimits(env);
    app.set("trust proxy", resolveTrustProxy(env));
    app.use(createGlobalLimiter(limites));
    app.use(ROTAS_IA_PAGA, createAiLimiter(limites));
    app.use(ROTAS_ANALYTICS, createAnalyticsLimiter(limites));
    app.use(ROTAS_CONTA.excluir, createContaExcluirLimiter(conta));
    app.use(ROTAS_CONTA.resumo, createContaResumoLimiter(conta));
    app.use(ROTAS_CONTA.status, createContaStatusLimiter(conta));
    app.use(ROTA_SIGAA_SCRAPE, createSigaaScrapeLimiter(resolveSigaaScrapeLimits(env)));
}
