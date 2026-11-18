/**
 * Job que classifica por tema as perguntas feitas à IA (perguntas_temas.service.ts).
 * Roda a cada 6 h, fora do caminho da resposta ao aluno. Iniciado por `index.ts`
 * e parado no shutdown.
 *
 * Inativo sem ANTHROPIC_API_KEY. Se as funções SQL ainda não existem (backend
 * implantado antes da migration 20261116), avisa uma vez e segue tentando em
 * silêncio. Com mais de uma réplica, duas podem classificar a mesma pergunta:
 * a gravação ignora a repetida (ON CONFLICT DO NOTHING).
 */

import type { LogSink } from "./conta_exclusao.service";
import type { PerguntasTemasService } from "./perguntas_temas.service";

export const CLASSIFICACAO_INTERVALO_MS = 6 * 60 * 60_000;
export const CLASSIFICACAO_ATRASO_INICIAL_MS = 2 * 60_000;

export interface ClassificacaoJob {
    stop(): void;
    /** Uma passada imediata (testes e CLI). */
    runOnce(): Promise<void>;
}

export function iniciarClassificacaoPerguntas(
    servico: Pick<PerguntasTemasService, "classificarPendentes" | "isAvailable">,
    log: LogSink,
    opts: { intervaloMs?: number; atrasoInicialMs?: number } = {},
): ClassificacaoJob {
    const intervalo = opts.intervaloMs ?? CLASSIFICACAO_INTERVALO_MS;
    let parado = false;
    let rodando = false;
    let avisouIndisponivel = false;
    let timer: NodeJS.Timeout | undefined;

    const runOnce = async (): Promise<void> => {
        if (parado || rodando || !servico.isAvailable()) return;
        rodando = true;
        try {
            const r = await servico.classificarPendentes();
            if (r.indisponivel) {
                if (!avisouIndisponivel) {
                    avisouIndisponivel = true;
                    log.warn("[perguntas temas] funções SQL ausentes; job inativo até a migration 20261116_ia_perguntas_temas");
                }
            } else {
                avisouIndisponivel = false;
                if (r.classificadas > 0) {
                    log.info(`[perguntas temas] classificadas=${r.classificadas} pela_claude=${r.pelaClaude} sensiveis_apagadas=${r.sensiveis}`);
                }
            }
        } catch (e) {
            log.error(`[perguntas temas] passada lançou: ${e instanceof Error ? e.message.slice(0, 120) : "erro"}`);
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
    agendar(opts.atrasoInicialMs ?? CLASSIFICACAO_ATRASO_INICIAL_MS);

    return {
        stop() {
            parado = true;
            if (timer) clearTimeout(timer);
        },
        runOnce,
    };
}
