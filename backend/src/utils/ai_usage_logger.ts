/**
 * Logger compartilhado de uso de IA — grava em `ai_usage_log` (custo no
 * dashboard admin, `get_ai_cost_metrics` faz JOIN com `ai_pricing` por `model`).
 *
 * Extraído de assistente_controller.ts pra ser reusado por qualquer endpoint
 * que chame um LLM (Sabiá, PlanejadorAgenteService, orquestrador via
 * @openai/agents) — antes só o endpoint de recomendação Sabiá logava, e nem
 * esse é o caminho que o chat de verdade usa hoje.
 *
 * Rastreabilidade (migration 20260929_darcy_cota.sql): cada linha leva o
 * `user_id` (auth.users.id de quem perguntou) e o `pergunta_id` (agrupa as
 * chamadas ao modelo feitas para a mesma pergunta). Os dois vêm dos parâmetros
 * ou, se ausentes, do contexto da requisição (`executarComContextoIA`) — assim
 * serviços chamados no meio da pergunta (ex.: a avaliação de dificuldade no
 * lazy load do plano) também ficam atribuídos sem passar o id de mão em mão.
 */

import { AsyncLocalStorage } from 'async_hooks';
import { SupabaseWrapper } from '../supabase_wrapper';
import { MaritacaSemCreditosError, isMaritacaSemCreditos } from '../config/maritaca_errors';

/**
 * Marcador em ai_usage_log.erro_codigo (migration 20260930_ai_saldo.sql) da
 * falha por falta de créditos na Maritaca. O dashboard admin mostra
 * "Créditos acabaram" quando há uma linha dessas nas últimas 24h.
 */
export const ERRO_CODIGO_SEM_CREDITOS = MaritacaSemCreditosError.code;

/** Código do erro para a coluna erro_codigo (null = nenhum marcador). */
export function erroCodigoDoErro(erro: unknown): string | null {
    if (erro === undefined || erro === null) return null;
    return isMaritacaSemCreditos(erro) ? ERRO_CODIGO_SEM_CREDITOS : null;
}

/**
 * Uso de uma chamada ao modelo. Na Claude com cache de prompt (ver
 * services/llm/claude_usage.ts): `prompt_tokens` é a entrada EQUIVALENTE a
 * preço cheio (gravação de cache a 1,25× e leitura a 0,1× já ponderadas) — é
 * o que o custo do dashboard multiplica pelo preço; `total_tokens` são os
 * tokens reais processados. Sem cache, total = prompt + completion.
 */
export interface LlmUsage {
    model: string;
    prompt_tokens: number;
    completion_tokens: number;
    total_tokens: number;
    /** Entrada lida do cache de prompt (0,1× do preço). Ausente fora da Claude. */
    cache_read_tokens?: number;
    /** Entrada gravada no cache de prompt (1,25× do preço). Ausente fora da Claude. */
    cache_creation_tokens?: number;
}

export interface ContextoIA {
    userId?: string;
    perguntaId?: string;
    /**
     * Chamadas de tool desta pergunta, preenchidas por medirTool. Usado pelo
     * orquestrador do /chat/send, cujas tools ficam dentro de atuadores (o
     * planejador mede no próprio loop).
     */
    toolCalls?: ToolCallLog[];
}

const contextoIA = new AsyncLocalStorage<ContextoIA>();

/** Roda `fn` com o usuário/pergunta atuais visíveis para logAiUsage. */
export function executarComContextoIA<T>(ctx: ContextoIA, fn: () => T): T {
    return contextoIA.run(ctx, fn);
}

/** Contexto da requisição corrente (vazio fora de executarComContextoIA). */
export function contextoIAAtual(): ContextoIA {
    return contextoIA.getStore() ?? {};
}

/**
 * Uso parcial preso a um erro: o que o modelo já cobrou antes de a pergunta
 * falhar (ex.: o loop de tools do PlanejadorAgenteService quebra na 3ª
 * chamada — as duas primeiras já foram pagas). O controller loga com
 * success=false; a pergunta continua estornada (a regra da cota não muda).
 */
const USAGE_PARCIAL = Symbol.for("nofluxo.usageParcial");

export function anexarUsageParcial<E>(erro: E, usage: LlmUsage[]): E {
    if (erro && typeof erro === "object") {
        try {
            Object.defineProperty(erro, USAGE_PARCIAL, { value: [...usage], configurable: true });
        } catch {
            /* objeto congelado: segue sem o parcial */
        }
    }
    return erro;
}

export function usageParcialDoErro(erro: unknown): LlmUsage[] {
    if (!erro || typeof erro !== "object") return [];
    const u = (erro as Record<symbol, unknown>)[USAGE_PARCIAL];
    return Array.isArray(u) ? (u as LlmUsage[]) : [];
}

/**
 * Usage acumulado de um run do @openai/agents (RunContext.usage) numa linha do
 * log. O @openai/agents-openai confia em `usage.total_tokens ?? 0` da resposta
 * sem recalcular — mesma falha já vista na Maritaca via mcp_agent — então o
 * total é recalculado da soma quando vier zerado.
 */
export function usageDoAgente(
    usage: {
        inputTokens: number;
        outputTokens: number;
        totalTokens: number;
        inputTokensDetails?: Array<Record<string, unknown>>;
    } | null | undefined,
    model: string
): LlmUsage[] {
    if (!usage) return [];
    const prompt_tokens = usage.inputTokens ?? 0;
    const completion_tokens = usage.outputTokens ?? 0;
    // Detalhe de cache de cada chamada do run (claude_agents_model.ts).
    const detalhes = usage.inputTokensDetails ?? [];
    const temCache = detalhes.some((d) => d && ("cache_read_tokens" in d || "cache_creation_tokens" in d));
    const soma = (campo: string) => detalhes.reduce((a, d) => a + (Number(d?.[campo]) || 0), 0);
    return [{
        model,
        prompt_tokens,
        completion_tokens,
        total_tokens: usage.totalTokens || (prompt_tokens + completion_tokens),
        ...(temCache
            ? { cache_read_tokens: soma("cache_read_tokens"), cache_creation_tokens: soma("cache_creation_tokens") }
            : {}),
    }];
}

/**
 * Registra uso de IA em ai_usage_log. Fire-and-forget: nunca lança nem
 * bloqueia a resposta ao usuário.
 *
 * `usage` vazio/ausente significa que nenhum modelo foi chamado — o chamador
 * não deve logar nesse caso (ver PlanejadorAgenteService: comandos diretos como
 * `/turmas` respondem sem LLM). Se ainda assim chegar vazio (ex.: erro antes de
 * qualquer resposta do modelo), grava UMA linha com 0 tokens e o modelo de
 * `modeloPadrao` (ou 'desconhecido'), para a requisição — e a falha — não
 * sumirem do dashboard.
 */
export function logAiUsage(params: {
    endpoint: string;
    durationMs: number;
    success: boolean;
    requestExcerpt: string;
    usage?: LlmUsage[];
    userId?: string | null;
    perguntaId?: string | null;
    /** Modelo da linha única gravada quando `usage` vem vazio. */
    modeloPadrao?: string;
    /**
     * O erro da falha (o que caiu no catch, ou a mensagem de erro do
     * upstream). Se for o 403 de saldo da Maritaca, a linha sai com
     * erro_codigo = 'ai_sem_creditos' — o evento que o alerta de saldo lê.
     */
    erro?: unknown;
}): void {
    const ctx = contextoIAAtual();
    const userId = params.userId ?? ctx.userId ?? null;
    const perguntaId = params.perguntaId ?? ctx.perguntaId ?? null;
    const erroCodigo = params.success ? null : erroCodigoDoErro(params.erro);
    void (async () => {
        try {
            const calls = params.usage && params.usage.length > 0
                ? params.usage
                : [{ model: params.modeloPadrao ?? 'desconhecido', prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 }];
            const rows = calls.map((u) => ({
                endpoint: params.endpoint,
                model: u.model,
                prompt_tokens: u.prompt_tokens ?? 0,
                completion_tokens: u.completion_tokens ?? 0,
                total_tokens: u.total_tokens ?? 0,
                duration_ms: params.durationMs,
                success: params.success,
                request_excerpt: params.requestExcerpt.slice(0, 120),
                user_id: userId,
                pergunta_id: perguntaId,
                // Colunas opcionais só quando há valor: num banco sem a
                // migration delas, as linhas comuns seguem sendo gravadas.
                ...(u.cache_read_tokens !== undefined ? { cache_read_tokens: u.cache_read_tokens } : {}),
                ...(u.cache_creation_tokens !== undefined ? { cache_creation_tokens: u.cache_creation_tokens } : {}),
                ...(erroCodigo ? { erro_codigo: erroCodigo } : {}),
            }));
            let { error } = await SupabaseWrapper.get().from('ai_usage_log').insert(rows);
            const temCache = rows.some((r) => 'cache_read_tokens' in r || 'cache_creation_tokens' in r);
            if (error && temCache) {
                // Banco sem as colunas de cache (migration 20261113b): o custo
                // não depende delas, então grava sem o detalhe.
                console.error('[logAiUsage] insert com detalhe de cache falhou, gravando sem ele:', error.message);
                ({ error } = await SupabaseWrapper.get().from('ai_usage_log')
                    .insert(rows.map(({ cache_read_tokens: _r, cache_creation_tokens: _c, ...r }) => r)));
            }
            if (error && erroCodigo) {
                // Banco sem a coluna erro_codigo: não perde o custo da falha.
                console.error('[logAiUsage] insert com erro_codigo falhou, gravando sem ele:', error.message);
                ({ error } = await SupabaseWrapper.get().from('ai_usage_log')
                    .insert(rows.map(({ erro_codigo: _e, cache_read_tokens: _r, cache_creation_tokens: _c, ...r }) => r)));
            }
            if (error) console.error('[logAiUsage] insert falhou:', error.message);
        } catch (e) {
            console.error('[logAiUsage] erro inesperado:', e);
        }
    })();
}

/** Uma chamada de ferramenta do agente, para a tabela `ai_tool_calls`. */
export interface ToolCallLog {
    tool: string;
    durationMs: number;
    /** Tamanho do resultado devolvido ao modelo, em caracteres. */
    resultadoChars: number;
    /** O resultado não trouxe dado nenhum (lista vazia). */
    vazio: boolean;
    /** A ferramenta devolveu erro ou lançou. */
    erro: boolean;
}

/**
 * Classifica o resultado de uma ferramenta sem guardar o conteúdo: `erro`
 * quando o JSON traz a chave `erro`/`error`; `vazio` quando é uma lista vazia
 * ou um objeto cujas listas estão todas vazias. Texto livre nunca é "vazio".
 */
export function classificarResultadoTool(resultado: string): { vazio: boolean; erro: boolean } {
    let v: unknown;
    try {
        v = JSON.parse(resultado);
    } catch {
        return { vazio: resultado.trim().length === 0, erro: false };
    }
    if (Array.isArray(v)) return { vazio: v.length === 0, erro: false };
    if (!v || typeof v !== "object") return { vazio: false, erro: false };
    const obj = v as Record<string, unknown>;
    // Contrato das tools (agente/tool_registry.ts): erro = falha do sistema,
    // erro_de_uso = chamada errada do modelo (os dois contam como erro);
    // situacao = resultado de negócio sem dado (matéria sem turma, já concluída…),
    // que conta como vazio. Até 24/11/2026 "sem turma" vinha como erro, e
    // consultar_turmas_materia aparecia com ~63% de erro no dashboard.
    const erro = Boolean(obj.erro ?? obj.error ?? obj.erro_de_uso);
    if (!erro && typeof obj.situacao === "string") return { vazio: true, erro: false };
    const listas = Object.values(obj).filter(Array.isArray) as unknown[][];
    return { vazio: !erro && listas.length > 0 && listas.every((l) => l.length === 0), erro };
}

/**
 * Registra as chamadas de ferramenta de UMA pergunta em `ai_tool_calls`
 * (migration 20261113b): nome, duração, tamanho do resultado e se voltou vazio
 * ou com erro. Não guarda argumentos nem conteúdo — só o que aponta onde o
 * agente gasta tokens à toa. Fire-and-forget; sem `pergunta_id` no contexto
 * (scripts, testes) não grava nada.
 */
/**
 * Executa uma tool e anota a chamada em `contextoIAAtual().toolCalls`, quando
 * houver lista no contexto (ver ContextoIA). Sem lista, só executa.
 */
export async function medirTool(nome: string, fn: () => Promise<string>): Promise<string> {
    const inicio = Date.now();
    const lista = contextoIAAtual().toolCalls;
    try {
        const resultado = await fn();
        lista?.push({ tool: nome, durationMs: Date.now() - inicio, resultadoChars: resultado.length, ...classificarResultadoTool(resultado) });
        return resultado;
    } catch (e) {
        lista?.push({ tool: nome, durationMs: Date.now() - inicio, resultadoChars: 0, vazio: false, erro: true });
        throw e;
    }
}

export function logAiToolCalls(calls: ToolCallLog[], perguntaId?: string | null): void {
    const pergunta_id = perguntaId ?? contextoIAAtual().perguntaId ?? null;
    if (!pergunta_id || calls.length === 0) return;
    void (async () => {
        try {
            const { error } = await SupabaseWrapper.get().from('ai_tool_calls').insert(
                calls.map((c, ordem) => ({
                    pergunta_id,
                    ordem,
                    tool: c.tool,
                    duration_ms: Math.round(c.durationMs),
                    resultado_chars: c.resultadoChars,
                    vazio: c.vazio,
                    erro: c.erro,
                }))
            );
            if (error) console.error('[logAiToolCalls] insert falhou:', error.message);
        } catch (e) {
            console.error('[logAiToolCalls] erro inesperado:', e);
        }
    })();
}
