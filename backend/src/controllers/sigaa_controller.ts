/**
 * SigaaController — botão "Conectar SIGAA" (EPIC #394, F5; DEC-UFRN-002).
 *
 *   GET  /sigaa/status       (autenticada)  o botão aparece? já conectado, como quem?
 *   POST /sigaa/iniciar      (autenticada)  URL de autorização da UFRN com state de uso único
 *   POST /sigaa/concluir     (autenticada)  { code, state } → troca o código e guarda o refresh token cifrado
 *   POST /sigaa/conectar-scrape     (autenticada)  { username, password } → login por senha (temporário)
 *   GET  /sigaa/vinculos            (autenticada)  vínculos do discente
 *   POST /sigaa/selecionar-vinculo  (autenticada)  vínculo escolhido
 *   POST /sigaa/importar-historico  (autenticada)  histórico do SIGAA no formato do parser de PDF
 *   POST /sigaa/desconectar  (autenticada)  apaga a conta conectada e o token
 *
 * Teste fechado: enquanto a conexão usa login por senha (autorizado pela UFRN de forma temporária,
 * até o OAuth normal), só os emails de SIGAA_EMAILS_PERMITIDOS conectam; os demais não veem o botão
 * e recebem 403 SIGAA_TESTE_FECHADO. Desconectar vale para todos.
 *
 * Nenhuma rota devolve token ao navegador. A lógica vive em services/sigaa_conexao.service.ts;
 * aqui só se autentica o bearer do Supabase (Utils.getAuthenticatedUser) e se traduz `Resposta`
 * em HTTP. Toda exceção é capturada aqui, sem a mensagem crua na resposta.
 *
 * O login por senha tem limite de tentativas por IP (config/rate_limit.ts) e por usuário (aqui).
 */

import { EndpointController, RequestType } from "../interfaces";
import { Pair, Utils } from "../utils";
import { Request, Response } from "express";
import { SupabaseWrapper } from "../supabase_wrapper";
import { createControllerLogger } from "../utils/controller_logger";
import { UFRNSigaaService } from "../services/ufrn_sigaa.service";
import { lerChavesSigaa } from "../utils/sigaa_cripto";
import { SIGAA_SCRAPE_JANELA_MS, criarLimitePorChave, resolveSigaaScrapeLimits } from "../config/rate_limit";
import { sanitizarErro } from "../services/conta_exclusao.service";
import { criarApiHistoricoUfrn, criarCatalogoSupabase } from "../services/sigaa_historico.service";
import {
    SigaaConexaoService,
    acessoTesteFechado,
    criarRepositorioSupabase,
    lerEmailsPermitidos,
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

export function criarServicoSigaa(liberado: boolean): SigaaConexaoService {
    const l = createControllerLogger("SigaaController", "conexao");
    return new SigaaConexaoService({
        repo: criarRepositorioSupabase(SupabaseWrapper.get()),
        cliente: clienteSigaa(),
        chaves: lerChavesSigaa(process.env.SIGAA_TOKEN_KEYS),
        log: { info: (m) => l.info(m), warn: (m) => l.warn(m), error: (m) => l.error(m) },
        liberado,
        historico: process.env.UFRN_API_KEY
            ? { api: criarApiHistoricoUfrn(process.env.UFRN_API_KEY), catalogo: criarCatalogoSupabase(SupabaseWrapper.get()) }
            : null,
    });
}

const LOGIN_NECESSARIO: Resposta = { http: 401, body: { codigo: "LOGIN_NECESSARIO" } };
const MUITAS_TENTATIVAS: Resposta = { http: 429, body: { codigo: "MUITAS_TENTATIVAS" } };

/**
 * Login por senha: limite por usuário autenticado (5 a cada 15 min por padrão), além do limite por IP de
 * config/rate_limit.ts. Conta toda tentativa, certa ou errada.
 */
const limiteScrapePorUsuario = criarLimitePorChave(resolveSigaaScrapeLimits().porUsuario, SIGAA_SCRAPE_JANELA_MS);

/** Importação do histórico: cada uma faz várias chamadas à API da UFRN com o token do aluno. */
export const IMPORTACOES_POR_USUARIO_15MIN = 10;
const limiteImportacaoPorUsuario = criarLimitePorChave(IMPORTACOES_POR_USUARIO_15MIN, SIGAA_SCRAPE_JANELA_MS);

type UsuarioSessao = { id: string; email?: string | null; email_confirmed_at?: string | null };

async function usuarioDe(req: Request): Promise<UsuarioSessao | null> {
    const u = (await Utils.getAuthenticatedUser(req)) as UsuarioSessao | null;
    return u?.id ? u : null;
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
        const usuario = await usuarioDe(req);
        if (!usuario) return responder(res, LOGIN_NECESSARIO);
        // Teste fechado (temporário, enquanto a conexão usa login por senha): só os emails de
        // SIGAA_EMAILS_PERMITIDOS conectam. Lida a cada pedido; mudar a lista exige reiniciar o backend.
        const liberado = acessoTesteFechado(usuario, lerEmailsPermitidos(process.env.SIGAA_EMAILS_PERMITIDOS));
        return responder(res, await fn(criarServicoSigaa(liberado), usuario.id));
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
            executar(req, res, "conectar-scrape", async (s, id) =>
                limiteScrapePorUsuario.permitir(id) ? s.conectarScrape(id, req.body) : MUITAS_TENTATIVAS,
            ),
        ),
        vinculos: new Pair(RequestType.GET, async (req: Request, res: Response) =>
            executar(req, res, "vinculos", (s, id) => s.listarVinculos(id)),
        ),
        "selecionar-vinculo": new Pair(RequestType.POST, async (req: Request, res: Response) =>
            executar(req, res, "selecionar-vinculo", (s, id) => s.selecionarVinculo(id, req.body)),
        ),
        "importar-historico": new Pair(RequestType.POST, async (req: Request, res: Response) =>
            executar(req, res, "importar-historico", async (s, id) =>
                limiteImportacaoPorUsuario.permitir(id) ? s.importarHistorico(id) : MUITAS_TENTATIVAS,
            ),
        ),
        desconectar: new Pair(RequestType.POST, async (req: Request, res: Response) =>
            executar(req, res, "desconectar", (s, id) => s.desconectar(id)),
        ),
    },
};
