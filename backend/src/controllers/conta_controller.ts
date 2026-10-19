/**
 * ContaController — exclusão de conta por autoatendimento
 * (plans/2026-10-18_exclusao-de-conta-autoatendimento.md, §4.1).
 *
 *   GET  /conta/exclusao-resumo   (autenticada)  contagens + bloqueios, sem efeito
 *   POST /conta/excluir           (autenticada)  fluxo completo (§4.4)
 *   POST /conta/exclusao-status   (SEM auth)     status por protocolo, 404 uniforme
 *
 * A lógica vive em services/conta_exclusao.service.ts (pura, Supabase injetado). Aqui só se
 * autentica o token (Utils.getAuthenticatedUser; nunca checkAuthorization nem o header User-ID)
 * e se traduz `Resposta` em HTTP. Toda exceção é capturada AQUI: o wrapper de index.ts a
 * transformaria em 500 genérico e logaria a mensagem crua; as respostas com `codigo`
 * (NADA_APAGADO, CONTA_ADMIN, ...) saem direto de `res.status().json()`.
 */

import { EndpointController, RequestType } from "../interfaces";
import { Pair, Utils } from "../utils";
import { Request, Response } from "express";
import { SupabaseWrapper } from "../supabase_wrapper";
import { createControllerLogger } from "../utils/controller_logger";
import {
    ContaExclusaoService,
    resolveContaConfig,
    sanitizarErro,
    type ContaSupabase,
    type Resposta,
    type UsuarioConta,
} from "../services/conta_exclusao.service";

/** Cria o serviço com o Supabase de serviço (service role) e a configuração do ambiente. */
export function criarServicoConta(logTag = "ContaController"): ContaExclusaoService {
    const l = createControllerLogger(logTag, "exclusao");
    return new ContaExclusaoService({
        supabase: SupabaseWrapper.get() as unknown as ContaSupabase,
        log: { info: (m) => l.info(m), warn: (m) => l.warn(m), error: (m) => l.error(m) },
        config: resolveContaConfig(process.env),
    });
}

function tokenDe(req: Request): string {
    const h = req.headers["authorization"];
    if (!h || typeof h !== "string") return "";
    return h.startsWith("Bearer ") ? h.slice(7) : h;
}

async function usuarioAutenticado(req: Request): Promise<UsuarioConta | null> {
    const u = await Utils.getAuthenticatedUser(req);
    if (!u?.id) return null;
    return { id: u.id, is_anonymous: (u as { is_anonymous?: boolean }).is_anonymous === true };
}

function responder(res: Response, r: Resposta): Response {
    res.setHeader("Cache-Control", "no-store");
    return res.status(r.http).json(r.body);
}

async function executar(res: Response, nome: string, fn: () => Promise<Resposta>): Promise<Response> {
    try {
        return responder(res, await fn());
    } catch (e) {
        createControllerLogger("ContaController", nome).error(`falha inesperada: ${sanitizarErro(e)}`);
        return responder(res, { http: 500, body: { error: "Internal server error" } });
    }
}

export const ContaController: EndpointController = {
    name: "conta",
    routes: {
        "exclusao-resumo": new Pair(RequestType.GET, async (req: Request, res: Response) =>
            executar(res, "exclusao-resumo", async () => {
                const user = await usuarioAutenticado(req);
                if (!user) return { http: 401, body: { codigo: "LOGIN_NECESSARIO" } };
                return criarServicoConta().resumo(user);
            }),
        ),

        excluir: new Pair(RequestType.POST, async (req: Request, res: Response) =>
            executar(res, "excluir", async () => {
                const user = await usuarioAutenticado(req);
                if (!user) return { http: 401, body: { codigo: "LOGIN_NECESSARIO" } };
                return criarServicoConta().excluir(tokenDe(req), user, req.body);
            }),
        ),

        // Sem autenticação: depois do ban o token deixa de valer. O id vai no body (POST) para não
        // cair na query string dos logs de acesso. 404 uniforme para id desconhecido ou inválido.
        "exclusao-status": new Pair(RequestType.POST, async (req: Request, res: Response) =>
            executar(res, "exclusao-status", async () => {
                const body = req.body as { pedido_id?: unknown } | undefined;
                return criarServicoConta().statusPedido(body?.pedido_id);
            }),
        ),
    },
};
