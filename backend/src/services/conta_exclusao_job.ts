/**
 * Job de reconciliação das exclusões de conta (plano §4.5): a cada 5 min reivindica pedidos com
 * lease (`exclusao_conta_reivindicar`) e os termina. Iniciado por `index.ts` e parado no shutdown.
 *
 * Roda mesmo com ACCOUNT_DELETION_ENABLED=false: pedidos já iniciados precisam terminar (e o
 * unban de um pedido que falhou não pode depender da flag). Se as funções SQL ainda não existem
 * (backend implantado antes da migração `public`), avisa uma vez e segue tentando em silêncio.
 */

import { ContaExclusaoService, type LogSink } from "./conta_exclusao.service";

export const RECONCILIACAO_INTERVALO_MS = 5 * 60_000;
export const RECONCILIACAO_ATRASO_INICIAL_MS = 30_000;

export interface ReconciliacaoJob {
    stop(): void;
    /** Uma passada imediata (testes e CLI). */
    runOnce(): Promise<void>;
}

export function iniciarReconciliacaoExclusao(
    servico: Pick<ContaExclusaoService, "reconciliar">,
    log: LogSink,
    opts: { intervaloMs?: number; atrasoInicialMs?: number } = {},
): ReconciliacaoJob {
    const intervalo = opts.intervaloMs ?? RECONCILIACAO_INTERVALO_MS;
    let parado = false;
    let rodando = false;
    let avisouIndisponivel = false;
    let timer: NodeJS.Timeout | undefined;

    const runOnce = async (): Promise<void> => {
        if (parado || rodando) return;
        rodando = true;
        try {
            const r = await servico.reconciliar();
            if (r.indisponivel) {
                if (!avisouIndisponivel) {
                    avisouIndisponivel = true;
                    log.warn("[exclusao reconciliacao] funções SQL de exclusão ausentes; job inativo até a migração `public`");
                }
            } else {
                avisouIndisponivel = false;
                if (r.reivindicados > 0) {
                    log.info(`[exclusao reconciliacao] reivindicados=${r.reivindicados} resolvidos=${r.resolvidos} adiados=${r.adiados} erros=${r.erros}`);
                }
            }
        } catch (e) {
            log.error(`[exclusao reconciliacao] passada lançou: ${e instanceof Error ? e.message.slice(0, 120) : "erro"}`);
        } finally {
            rodando = false;
        }
    };

    const agendar = (ms: number) => {
        if (parado) return;
        timer = setTimeout(async () => {
            await runOnce();
            agendar(intervalo);
        }, ms);
        timer.unref();
    };
    agendar(opts.atrasoInicialMs ?? RECONCILIACAO_ATRASO_INICIAL_MS);

    return {
        stop() {
            parado = true;
            if (timer) clearTimeout(timer);
        },
        runOnce,
    };
}
