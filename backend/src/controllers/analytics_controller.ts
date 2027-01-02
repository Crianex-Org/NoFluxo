import { Request, Response } from "express";
import { EndpointController, RequestType } from "../interfaces";
import { Pair } from "../utils";
import { SupabaseWrapper } from "../supabase_wrapper";
import { createControllerLogger } from "../utils/controller_logger";
import {
    CacheTokenUsuario,
    DependenciasAcesso,
    registrarAcesso,
    statusIndicaTokenInvalido,
    tokenDoHeader,
} from "../services/analytics/acessos";

const cache = new CacheTokenUsuario();
const SEGREDO_MINIMO = 32;
let avisouSemSegredo = false;
let avisouSemMigration = false;

function dependencias(): DependenciasAcesso {
    const logger = createControllerLogger("AnalyticsController", "acesso");
    const bruto = process.env.ANALYTICS_HASH_SECRET?.trim() ?? "";
    // Segredo curto é adivinhável por força bruta: trata como ausente.
    const segredo = bruto.length >= SEGREDO_MINIMO ? bruto : null;
    if (!segredo && !avisouSemSegredo) {
        avisouSemSegredo = true;
        logger.warn(
            `ANALYTICS_HASH_SECRET ausente ou com menos de ${SEGREDO_MINIMO} caracteres: ` +
                "acessos contam por rota, mas não entram no DAU.",
        );
    }
    return {
        segredo,
        cache,
        resolverUsuario: async (token) => {
            const { data, error } = await SupabaseWrapper.get().auth.getUser(token);
            if (error) {
                // 4xx = token inválido/expirado (cacheável); 429 e o resto são transitórios.
                const status = (error as { status?: number }).status ?? 0;
                if (statusIndicaTokenInvalido(status)) return null;
                throw new Error(error.message);
            }
            return data?.user?.id ?? null;
        },
        gravar: async (rota, usuarioHash, dia) => {
            const { error } = await SupabaseWrapper.get().rpc("registrar_acesso", {
                p_rota: rota,
                p_usuario_hash: usuarioHash,
                p_dia: dia,
            });
            if (!error) return;
            // Migration aplicada à mão: sem ela a função não existe. Avisa uma vez.
            const semFuncao = error.code === "PGRST202" || error.code === "42883";
            if (semFuncao) {
                if (!avisouSemMigration) {
                    avisouSemMigration = true;
                    logger.warn("registrar_acesso não existe: aplique 20261117000000_analytics_acessos.sql.");
                }
                return;
            }
            throw new Error(error.message);
        },
    };
}

export const AnalyticsController: EndpointController = {
    name: "analytics",
    routes: {
        /**
         * POST /analytics/acesso { rota } — uma navegação do frontend.
         * Responde 204 antes de gravar: a métrica nunca atrasa a tela.
         */
        acesso: new Pair(RequestType.POST, async (req: Request, res: Response) => {
            const rota = (req.body as { rota?: unknown } | undefined)?.rota;
            const token = tokenDoHeader(req.headers["authorization"]);
            res.status(204).end();

            registrarAcesso(rota, token, dependencias()).catch((e: unknown) => {
                createControllerLogger("AnalyticsController", "acesso").error(
                    `Falha ao registrar acesso: ${e instanceof Error ? e.message : String(e)}`,
                );
            });
        }),
    },
};
