/**
 * ufrn_auth_controller.ts
 *
 * Controller para rotas de autenticação e consulta do SIGAA / UFRN.
 * Expõe endpoints sob /ufrn:
 *  - GET  /ufrn/auth-url     -> Retorna URL para redirecionamento OAuth
 *  - POST /ufrn/callback     -> Valida authorization code e obtém perfil
 *  - POST /ufrn/login-scrape -> Login alternativo via scraping de credenciais (conforme worker.js)
 *  - GET  /ufrn/vinculos     -> Lista vínculos do discente
 *  - GET  /ufrn/discente/:id -> Detalhes do discente
 *  - GET  /ufrn/matrizes/:idCurso -> Matrizes do curso
 */

import { EndpointController, RequestType } from "../interfaces";
import { Pair } from "../utils";
import { Request, Response } from "express";
import { createControllerLogger } from "../utils/controller_logger";
import { UFRNSigaaService } from "../services/ufrn_sigaa.service";

const ufrnService = new UFRNSigaaService();

export class UFRNAuthController implements EndpointController {
    name = "ufrn";

    routes = {
        "auth-url": new Pair(RequestType.GET, async (req: Request, res: Response) => {
            const logger = createControllerLogger("UFRNAuthController", "auth-url");
            try {
                const state = (req.query.state as string) || Math.random().toString(36).substring(2);
                const url = ufrnService.getAuthorizationUrl(state);
                return res.status(200).json({ url, state });
            } catch (err: any) {
                logger.error(`Erro ao gerar auth-url: ${err.message}`);
                return res.status(500).json({ error: "Erro ao gerar URL de autorização" });
            }
        }),

        "callback": new Pair(RequestType.POST, async (req: Request, res: Response) => {
            const logger = createControllerLogger("UFRNAuthController", "callback");
            try {
                const { code } = req.body;
                if (!code) {
                    return res.status(400).json({ error: "Código de autorização ausente" });
                }

                const tokens = await ufrnService.exchangeCodeForTokens(code);
                const userInfo = await ufrnService.getUsuarioInfo(tokens.access_token);

                return res.status(200).json({
                    tokens: {
                        access_token: tokens.access_token,
                        token_type: tokens.token_type,
                        expires_in: tokens.expires_in,
                        refresh_token: tokens.refresh_token
                    },
                    user: userInfo
                });
            } catch (err: any) {
                logger.error(`Erro no callback UFRN: ${err.message}`);
                return res.status(500).json({ error: "Falha na troca de código por token UFRN" });
            }
        }),

        "login-scrape": new Pair(RequestType.POST, async (req: Request, res: Response) => {
            const logger = createControllerLogger("UFRNAuthController", "login-scrape");
            try {
                const { username, password } = req.body;
                if (!username || !password) {
                    return res.status(400).json({ error: "Usuário e senha são obrigatórios" });
                }

                const code = await ufrnService.scrapeCode(username, password);
                const tokens = await ufrnService.exchangeCodeForTokens(code);
                const userInfo = await ufrnService.getUsuarioInfo(tokens.access_token);

                return res.status(200).json({
                    tokens: {
                        access_token: tokens.access_token,
                        token_type: tokens.token_type,
                        expires_in: tokens.expires_in,
                        refresh_token: tokens.refresh_token
                    },
                    user: userInfo
                });
            } catch (err: any) {
                logger.error(`Erro no login-scrape UFRN: ${err.message}`);
                return res.status(401).json({ error: "Credenciais inválidas ou erro no SIGAA UFRN" });
            }
        }),

        "vinculos": new Pair(RequestType.GET, async (req: Request, res: Response) => {
            const logger = createControllerLogger("UFRNAuthController", "vinculos");
            try {
                const authHeader = req.headers.authorization;
                if (!authHeader || !authHeader.startsWith("Bearer ")) {
                    return res.status(401).json({ error: "Bearer token de acesso do SIGAA é obrigatório" });
                }
                const token = authHeader.substring(7);
                const vinculos = await ufrnService.getVinculos(token);
                return res.status(200).json({ vinculos });
            } catch (err: any) {
                logger.error(`Erro ao buscar vínculos: ${err.message}`);
                return res.status(500).json({ error: "Erro ao buscar vínculos no SIGAA" });
            }
        }),

        "discente": new Pair(RequestType.GET, async (req: Request, res: Response) => {
            const logger = createControllerLogger("UFRNAuthController", "discente");
            try {
                const authHeader = req.headers.authorization;
                if (!authHeader || !authHeader.startsWith("Bearer ")) {
                    return res.status(401).json({ error: "Bearer token de acesso do SIGAA é obrigatório" });
                }
                const token = authHeader.substring(7);
                const idDiscente = req.query.id as string;
                if (!idDiscente) {
                    return res.status(400).json({ error: "id do discente é obrigatório" });
                }

                const discente = await ufrnService.getDiscente(idDiscente, token);
                return res.status(200).json(discente);
            } catch (err: any) {
                logger.error(`Erro ao buscar discente: ${err.message}`);
                return res.status(500).json({ error: "Erro ao buscar discente no SIGAA" });
            }
        }),

        "matrizes": new Pair(RequestType.GET, async (req: Request, res: Response) => {
            const logger = createControllerLogger("UFRNAuthController", "matrizes");
            try {
                const idCurso = req.query.idCurso as string;
                if (!idCurso) {
                    return res.status(400).json({ error: "idCurso é obrigatório" });
                }

                const authHeader = req.headers.authorization;
                const token = authHeader && authHeader.startsWith("Bearer ") ? authHeader.substring(7) : undefined;

                const matrizes = await ufrnService.getMatrizesCurriculares(idCurso, token);
                return res.status(200).json({ matrizes });
            } catch (err: any) {
                logger.error(`Erro ao buscar matrizes: ${err.message}`);
                return res.status(500).json({ error: "Erro ao buscar matrizes curriculares" });
            }
        })
    };
}
