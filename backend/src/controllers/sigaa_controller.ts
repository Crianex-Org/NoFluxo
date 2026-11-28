/**
 * SigaaController — botão "Conectar SIGAA" (EPIC #394, F5; DEC-UFRN-002).
 *
 *   GET  /sigaa/status       (autenticada)  o botão aparece? já conectado, como quem?
 *   POST /sigaa/iniciar      (autenticada)  URL de autorização da UFRN com state de uso único
 *   POST /sigaa/concluir     (autenticada)  { code, state } → troca o código e guarda o refresh token cifrado
 *   POST /sigaa/desconectar  (autenticada)  apaga a conta conectada e o token
 *
 * Nenhuma rota devolve token ao navegador. A lógica vive em services/sigaa_conexao.service.ts;
 * aqui só se autentica o bearer do Supabase (Utils.getAuthenticatedUser) e se traduz `Resposta`
 * em HTTP. Toda exceção é capturada aqui, sem a mensagem crua na resposta.
 *
 * As rotas /ufrn/* (ufrn_auth_controller.ts) são outra coisa: não exigem login no NoFluxo e
 * devolvem tokens ao cliente. O botão não as usa.
 */

import { EndpointController, RequestType } from "../interfaces";
import { Pair, Utils } from "../utils";
import { Request, Response } from "express";
import { SupabaseWrapper } from "../supabase_wrapper";
import { createControllerLogger } from "../utils/controller_logger";
import { UFRNSigaaService } from "../services/ufrn_sigaa.service";
import { lerChavesSigaa } from "../utils/sigaa_cripto";
import { sanitizarErro } from "../services/conta_exclusao.service";
import {
    SigaaConexaoService,
    criarRepositorioSupabase,
    type ClienteSigaa,
    type Resposta,
} from "../services/sigaa_conexao.service";

let clienteCache: ClienteSigaa | null | undefined;

/** O cliente só existe com as credenciais OAuth da UFRN no ambiente. */
function clienteSigaa(): ClienteSigaa | null {
    if (clienteCache === undefined) {
        clienteCache =
            process.env.UFRN_CLIENT_ID && process.env.UFRN_CLIENT_SECRET ? new UFRNSigaaService() : null;
    }
    return clienteCache;
}

export function criarServicoSigaa(): SigaaConexaoService {
    const l = createControllerLogger("SigaaController", "conexao");
    return new SigaaConexaoService({
        repo: criarRepositorioSupabase(SupabaseWrapper.get()),
        cliente: clienteSigaa(),
        chaves: lerChavesSigaa(process.env.SIGAA_TOKEN_KEYS),
        log: { info: (m) => l.info(m), warn: (m) => l.warn(m), error: (m) => l.error(m) },
    });
}

const LOGIN_NECESSARIO: Resposta = { http: 401, body: { codigo: "LOGIN_NECESSARIO" } };

async function authIdDe(req: Request): Promise<string | null> {
    const u = await Utils.getAuthenticatedUser(req);
    return u?.id ?? null;
}

function responder(res: Response, r: Resposta): Response {
    res.setHeader("Cache-Control", "no-store");
    return res.status(r.http).json(r.body);
}

async function executar(
    req: Request,
    res: Response,
    nome: string,
    fn: (servico: SigaaConexaoService, authId: string) => Promise<Resposta>,
): Promise<Response> {
    try {
        const authId = await authIdDe(req);
        if (!authId) return responder(res, LOGIN_NECESSARIO);
        return responder(res, await fn(criarServicoSigaa(), authId));
    } catch (e) {
        createControllerLogger("SigaaController", nome).error(`falha inesperada: ${sanitizarErro(e)}`);
        return responder(res, { http: 500, body: { error: "Internal server error" } });
    }
}

export const SigaaController: EndpointController = {
    name: "sigaa",
    routes: {
        status: new Pair(RequestType.GET, async (req: Request, res: Response) =>
            executar(req, res, "status", (s, id) => s.status(id)),
        ),
        iniciar: new Pair(RequestType.POST, async (req: Request, res: Response) =>
            executar(req, res, "iniciar", (s, id) => s.iniciar(id)),
        ),
        concluir: new Pair(RequestType.POST, async (req: Request, res: Response) =>
            executar(req, res, "concluir", (s, id) => s.concluir(id, req.body)),
        ),
        "conectar-scrape": new Pair(RequestType.POST, async (req: Request, res: Response) =>
            executar(req, res, "conectar-scrape", (s, id) => s.conectarScrape(id, req.body)),
        ),
        vinculos: new Pair(RequestType.GET, async (req: Request, res: Response) =>
            executar(req, res, "vinculos", (s, id) => s.listarVinculos(id)),
        ),
        "selecionar-vinculo": new Pair(RequestType.POST, async (req: Request, res: Response) =>
            executar(req, res, "selecionar-vinculo", (s, id) => s.selecionarVinculo(id, req.body)),
        ),
        desconectar: new Pair(RequestType.POST, async (req: Request, res: Response) =>
            executar(req, res, "desconectar", (s, id) => s.desconectar(id)),
        ),
    },
};
