/**
 * ufrn_sigaa.service.ts
 *
 * Cliente de integração com a API do SIGAA / UFRN baseado na implementação do worker.js.
 * Utiliza as credenciais seguras do ambiente (.env).
 */

import axios, { AxiosInstance } from "axios";
import logger from "../logger";

export interface UFRNConfig {
    clientId: string;
    clientSecret: string;
    m2mClientId: string;
    m2mClientSecret: string;
    apiKey: string;
    mobileRedirectUri: string;
    tokenEndpoint: string;
    authEndpoint: string;
    userAgent: string;
}

export interface UFRNTokens {
    access_token: string;
    refresh_token?: string;
    token_type: string;
    expires_in: number;
    scope?: string;
}

export interface UFRNUsuarioInfo {
    "id-usuario": number;
    nome: string;
    login: string;
    email: string;
    cpf_cnpj: number;
    [key: string]: any;
}

export interface UFRNVinculo {
    "id-vinculo": number;
    matricula: string;
    "tipo-vinculo": string;
    ativo: boolean;
    [key: string]: any;
}

export interface UFRNDiscente {
    "id-discente": number;
    "id-curso": number;
    matricula: string;
    nome: string;
    [key: string]: any;
}

export class UFRNSigaaService {
    private config: UFRNConfig;
    private m2mTokenCache: { token: string; expiresAt: number } | null = null;

    constructor(customConfig?: Partial<UFRNConfig>) {
        this.config = {
            // Credenciais só do ambiente (backend/.env), nunca no código.
            clientId: process.env.UFRN_CLIENT_ID ?? "",
            clientSecret: process.env.UFRN_CLIENT_SECRET ?? "",
            m2mClientId: process.env.UFRN_M2M_CLIENT_ID ?? "",
            m2mClientSecret: process.env.UFRN_M2M_CLIENT_SECRET ?? "",
            apiKey: process.env.UFRN_API_KEY ?? "",
            mobileRedirectUri: process.env.UFRN_MOBILE_REDIRECT_URI || "https://mobile.sti.ufrn.br/callback",
            tokenEndpoint: "https://autenticacao.ufrn.br/authz-server/oauth/token",
            authEndpoint: "https://autenticacao.ufrn.br/authz-server/oauth/authorize",
            userAgent: "Dart/3.9 (dart:io)",
            ...customConfig
        };
    }

    /**
     * Gera URL de autorização OAuth
     */
    public getAuthorizationUrl(state: string): string {
        const params = new URLSearchParams({
            client_id: this.config.clientId,
            redirect_uri: this.config.mobileRedirectUri,
            response_type: "code",
            state
        });
        return `${this.config.authEndpoint}?${params.toString()}`;
    }

    /**
     * Troca o authorization code pelos tokens OAuth
     */
    public async exchangeCodeForTokens(code: string): Promise<UFRNTokens> {
        const params = new URLSearchParams();
        params.append("client_id", this.config.clientId);
        params.append("client_secret", this.config.clientSecret);
        params.append("redirect_uri", this.config.mobileRedirectUri);
        params.append("grant_type", "authorization_code");
        params.append("code", code);

        const response = await axios.post<UFRNTokens>(this.config.tokenEndpoint, params.toString(), {
            headers: {
                "Content-Type": "application/x-www-form-urlencoded",
                "User-Agent": this.config.userAgent
            }
        });

        return response.data;
    }

    /**
     * Atualiza o access token utilizando o refresh token
     */
    public async refreshAccessToken(refreshToken: string): Promise<UFRNTokens> {
        const params = new URLSearchParams();
        params.append("client_id", this.config.clientId);
        params.append("client_secret", this.config.clientSecret);
        params.append("grant_type", "refresh_token");
        params.append("refresh_token", refreshToken);

        const response = await axios.post<UFRNTokens>(this.config.tokenEndpoint, params.toString(), {
            headers: {
                "Content-Type": "application/x-www-form-urlencoded",
                "User-Agent": this.config.userAgent
            }
        });

        return response.data;
    }

    /**
     * Obtém Access Token via Client Credentials (M2M) com cache em memória
     */
    public async getM2MAccessToken(): Promise<string> {
        const now = Date.now();
        if (this.m2mTokenCache && this.m2mTokenCache.expiresAt > now + 60000) {
            return this.m2mTokenCache.token;
        }

        const params = new URLSearchParams();
        params.append("client_id", this.config.m2mClientId);
        params.append("client_secret", this.config.m2mClientSecret);
        params.append("grant_type", "client_credentials");

        const response = await axios.post<{ access_token: string; expires_in: number }>(
            this.config.tokenEndpoint,
            params.toString(),
            {
                headers: {
                    "Content-Type": "application/x-www-form-urlencoded",
                    "User-Agent": this.config.userAgent
                }
            }
        );

        const token = response.data.access_token;
        const expiresIn = response.data.expires_in || 3600;
        this.m2mTokenCache = {
            token,
            expiresAt: now + expiresIn * 1000
        };

        return token;
    }

    /**
     * Cria uma instância de Axios configurada para chamar a API da UFRN
     */
    private createApiClient(baseUrl: string, accessToken?: string): AxiosInstance {
        const headers: Record<string, string> = {
            "x-api-key": this.config.apiKey,
            "User-Agent": this.config.userAgent
        };

        if (accessToken) {
            headers["Authorization"] = `Bearer ${accessToken}`;
        }

        return axios.create({
            baseURL: baseUrl,
            headers
        });
    }

    /**
     * Busca dados do usuário autenticado (/usuarios/info)
     */
    public async getUsuarioInfo(userAccessToken: string): Promise<UFRNUsuarioInfo> {
        const client = this.createApiClient("https://api.ufrn.br/usuario/v1", userAccessToken);
        const response = await client.get<UFRNUsuarioInfo>("/usuarios/info");
        return response.data;
    }

    /**
     * Busca vínculos do usuário (/vinculos).
     * Se houver vínculos ativos, retorna-os prioritariamente.
     * Se não houver nenhum vínculo ativo (estudante concluinte/egresso/desativado),
     * busca e retorna os vínculos inativos para interação normal (como no SIGAA Web).
     */
    public async getVinculos(userAccessToken: string, idUsuario?: string | number): Promise<UFRNVinculo[]> {
        let userId = idUsuario;
        if (!userId) {
            try {
                const info = await this.getUsuarioInfo(userAccessToken);
                userId = info["id-usuario"] || info.id;
            } catch (err: any) {
                logger.warn(`Não foi possível obter id-usuario para buscar vínculos: ${err.message}`);
            }
        }

        const client = this.createApiClient("https://api.ufrn.br/vinculo/v1", userAccessToken);
        const paramsBase: Record<string, any> = {};
        if (userId) {
            paramsBase["id-usuario"] = userId;
        }

        // 1. Tenta buscar primeiro os vínculos ativos
        try {
            const resAtivos = await client.get<UFRNVinculo[]>("/vinculos", {
                params: { ...paramsBase, ativo: true }
            });
            const listaAtivos = Array.isArray(resAtivos.data) ? resAtivos.data : [];
            if (listaAtivos.length > 0) {
                return listaAtivos;
            }
        } catch (e: any) {
            const detalhe = e.response?.data ? JSON.stringify(e.response.data) : e.message;
            logger.warn(`Aviso ao buscar vínculos ativos na UFRN: ${detalhe}`);
        }

        // 2. Se não houver vínculos ativos, busca os vínculos inativos (egresso / desativado)
        try {
            const resInativos = await client.get<UFRNVinculo[]>("/vinculos", {
                params: { ...paramsBase, ativo: false }
            });
            const listaInativos = Array.isArray(resInativos.data) ? resInativos.data : [];
            if (listaInativos.length > 0) {
                return listaInativos;
            }
        } catch (e: any) {
            const detalhe = e.response?.data ? JSON.stringify(e.response.data) : e.message;
            logger.warn(`Aviso ao buscar vínculos inativos na UFRN: ${detalhe}`);
        }

        // 3. Fallback: busca sem o parâmetro ativo (traz todos)
        try {
            const resTodos = await client.get<UFRNVinculo[]>("/vinculos", {
                params: paramsBase
            });
            if (Array.isArray(resTodos.data) && resTodos.data.length > 0) {
                return resTodos.data;
            }
        } catch (e: any) {
            const detalhe = e.response?.data ? JSON.stringify(e.response.data) : e.message;
            logger.warn(`Aviso ao buscar todos os vínculos na UFRN: ${detalhe}`);
        }

        return [];
    }

    /**
     * Busca informações de um discente por ID (/discentes/{id})
     */
    public async getDiscente(idDiscente: number | string, userAccessToken: string): Promise<UFRNDiscente> {
        const client = this.createApiClient("https://api.ufrn.br/discente/v1", userAccessToken);
        const response = await client.get<UFRNDiscente>(`/discentes/${idDiscente}`);
        return response.data;
    }

    /**
     * Busca matrizes curriculares de um curso (/matrizes-curriculares)
     */
    public async getMatrizesCurriculares(idCurso: number | string, accessToken?: string): Promise<any[]> {
        const token = accessToken || (await this.getM2MAccessToken());
        const client = this.createApiClient("https://api.ufrn.br/curso/v1", token);
        const response = await client.get<any[]>("/matrizes-curriculares", {
            params: { "id-curso": idCurso }
        });
        return response.data;
    }

    /**
     * Realiza o fluxo de scraping de login para obtenção de Authorization Code (fallback do worker.js)
     */
    public async scrapeCode(username: string, password: string): Promise<string> {
        let cookies: Array<{ name: string; value: string; path: string }> = [];

        const updateCookies = (setCookieHeaders?: string[] | string) => {
            if (!setCookieHeaders) return;
            const headersArr = Array.isArray(setCookieHeaders) ? setCookieHeaders : [setCookieHeaders];
            for (const header of headersArr) {
                const parts = header.split(";");
                const first = parts[0];
                const [name, value] = first.split("=");
                if (name && value) {
                    let path = "/";
                    for (const part of parts) {
                        if (part.trim().toLowerCase().startsWith("path=")) {
                            path = part.trim().substring(5);
                        }
                    }
                    cookies = cookies.filter(c => !(c.name === name.trim() && c.path === path));
                    cookies.push({ name: name.trim(), value: value.trim(), path });
                }
            }
        };

        const getCookieHeader = (targetUrl: string) => {
            const urlObj = new URL(targetUrl);
            return cookies
                .filter(c => urlObj.pathname.startsWith(c.path))
                .map(c => `${c.name}=${c.value}`)
                .join("; ");
        };

        const resolveUrl = (currentUrl: string, nextUrl: string) => {
            if (nextUrl.startsWith("http")) return nextUrl;
            const urlObj = new URL(currentUrl);
            if (nextUrl.startsWith("/")) {
                return `${urlObj.protocol}//${urlObj.host}${nextUrl}`;
            }
            const parts = urlObj.pathname.split("/");
            parts.pop();
            return `${urlObj.protocol}//${urlObj.host}${parts.join("/")}/${nextUrl}`;
        };

        const authorizeUrl = `${this.config.authEndpoint}?client_id=${this.config.clientId}&redirect_uri=${encodeURIComponent(
            this.config.mobileRedirectUri
        )}&response_type=code`;

        let resp = await axios.get(authorizeUrl, {
            headers: { "User-Agent": this.config.userAgent },
            maxRedirects: 0,
            validateStatus: status => status >= 200 && status < 400
        });

        updateCookies(resp.headers["set-cookie"]);
        let location = resp.headers.location;

        if (location) {
            location = resolveUrl(authorizeUrl, location);
            resp = await axios.get(location, {
                headers: {
                    "User-Agent": this.config.userAgent,
                    Cookie: getCookieHeader(location)
                },
                maxRedirects: 0,
                validateStatus: status => status >= 200 && status < 400
            });
            updateCookies(resp.headers["set-cookie"]);
        }

        const html = typeof resp.data === "string" ? resp.data : JSON.stringify(resp.data);
        const ltMatch = html.match(/name="lt" value="([^"]+)"/);
        const executionMatch = html.match(/name="execution" value="([^"]+)"/);
        const eventIdMatch = html.match(/name="_eventId" value="([^"]+)"/);

        if (!ltMatch || !executionMatch || !eventIdMatch) {
            throw new Error("Não foi possível encontrar tokens de login CAS na página.");
        }

        const loginUrl = "https://autenticacao.ufrn.br/sso-server/login?service=https%3A%2F%2Fautenticacao.ufrn.br%2Fauthz-server%2Flogin%2Fcas";
        const formParams = new URLSearchParams();
        formParams.append("username", username);
        formParams.append("password", password);
        formParams.append("lt", ltMatch[1]);
        formParams.append("execution", executionMatch[1]);
        formParams.append("_eventId", eventIdMatch[1]);
        formParams.append("submit", "Submit");

        resp = await axios.post(loginUrl, formParams.toString(), {
            headers: {
                "User-Agent": this.config.userAgent,
                "Content-Type": "application/x-www-form-urlencoded",
                Cookie: getCookieHeader(loginUrl)
            },
            maxRedirects: 0,
            validateStatus: status => status >= 200 && status < 400
        });

        updateCookies(resp.headers["set-cookie"]);
        location = resp.headers.location;
        if (!location) {
            throw new Error("Falha no login CAS: redirecionamento não encontrado.");
        }

        location = resolveUrl(loginUrl, location);
        resp = await axios.get(location, {
            headers: {
                "User-Agent": this.config.userAgent,
                Cookie: getCookieHeader(location)
            },
            maxRedirects: 0,
            validateStatus: status => status >= 200 && status < 400
        });
        updateCookies(resp.headers["set-cookie"]);

        const nextLocation = resp.headers.location;
        if (nextLocation) {
            location = resolveUrl(location, nextLocation);
        }

        while (location && !location.includes("code=")) {
            resp = await axios.get(location, {
                headers: {
                    "User-Agent": this.config.userAgent,
                    Cookie: getCookieHeader(location)
                },
                maxRedirects: 0,
                validateStatus: status => status >= 200 && status < 400
            });
            updateCookies(resp.headers["set-cookie"]);
            const loopLoc = resp.headers.location;
            if (loopLoc) {
                location = resolveUrl(location, loopLoc);
            } else {
                location = null;
            }
        }

        if (!location) {
            throw new Error("Código de autorização não encontrado nos redirecionamentos.");
        }

        const urlObj = new URL(location);
        const code = urlObj.searchParams.get("code");
        if (!code) {
            throw new Error("Código de autorização ausente na URL final.");
        }

        return code;
    }
}
