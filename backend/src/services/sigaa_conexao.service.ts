/**
 * "Conectar SIGAA" (EPIC #394, F5; DEC-UFRN-001 e DEC-UFRN-002).
 *
 * O login continua no Supabase. Um usuário da UFRN já logado no NoFluxo autoriza o acesso no
 * SIGAA (OAuth 2, authorization code); o backend troca o código por tokens, guarda só o refresh
 * token, cifrado (utils/sigaa_cripto.ts), e devolve ao navegador apenas o que a tela mostra.
 * O access token é descartado: quem importar o histórico depois pede outro com o refresh token.
 *
 * State: aleatório, de uso único, válido por 10 minutos; o banco guarda só o hash
 * (`sigaa_oauth_states`). O `concluir` exige o bearer do NoFluxo E um state emitido para o mesmo
 * usuário, então um código colado na conta errada não é aceito.
 *
 * Lógica pura com dependências injetadas (repositório, cliente do SIGAA, relógio); o Supabase
 * real entra por `criarRepositorioSupabase`. Respostas no formato `{ http, body }` com `codigo`
 * estável para o frontend.
 */

import { createHash, randomBytes } from "crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { cifrarToken, decifrarToken, paraByteaHex, deByteaHex, type ChavesSigaa } from "../utils/sigaa_cripto";
import { sanitizarErro } from "./conta_exclusao.service";
import {
    completarComponentes,
    montarHistorico,
    type ApiHistoricoUfrn,
    type CatalogoUfrn,
    type MatriculaUfrn,
} from "./sigaa_historico.service";

/** Única universidade com SIGAA conectável por enquanto. */
export const UNIVERSIDADE_SIGAA = "ufrn";
export const VALIDADE_STATE_MS = 10 * 60 * 1000;

export interface TokensSigaa {
    access_token: string;
    refresh_token?: string | null;
}

export interface VinculoNormalizado {
    id: string; // id-vinculo / id-discente
    matricula: string;
    curso: string;
    tipo: string;
    ativo: boolean;
}

/** O que o serviço usa de `UFRNSigaaService`. */
export interface ClienteSigaa {
    getAuthorizationUrl(state: string): string;
    exchangeCodeForTokens(code: string): Promise<TokensSigaa>;
    getUsuarioInfo(accessToken: string): Promise<unknown>;
    scrapeCode?(username: string, password: string): Promise<string>;
    getVinculos?(accessToken: string, idUsuario?: string | number): Promise<unknown[]>;
    refreshAccessToken?(refreshToken: string): Promise<TokensSigaa>;
    getDiscente?(idDiscente: number | string, accessToken: string): Promise<unknown>;
}

export interface UsuarioNoFluxo {
    id_user: number;
    universidade: string;
}

export interface StatePendente {
    id_user: number;
    universidade: string;
    expira_em: string;
}

export interface ContaSigaa {
    id_user: number;
    id_usuario_externo: string;
    login_externo: string | null;
    conectado_em: string;
    id_discente_externo?: string | null;
    matricula?: string | null;
    id_matriz_externo?: string | null;
}

export interface LinhaConta {
    id_user: number;
    universidade: string;
    id_usuario_externo: string;
    login_externo: string | null;
    conectado_em: string;
    id_discente_externo?: string | null;
    id_matriz_externo?: string | null;
    matricula?: string | null;
    ultima_importacao_em?: string | null;
}

export interface LinhaToken {
    id_user: number;
    refresh_token: string; // bytea em hex (`\x...`)
    chave_versao: number;
    expira_em: string | null;
    atualizado_em: string;
}

export interface RepositorioSigaa {
    usuarioPorAuthId(authId: string): Promise<UsuarioNoFluxo | null>;
    /** Apaga o state pendente anterior do usuário e os vencidos, e grava o novo. */
    trocarState(linha: StatePendente & { state_hash: string }, agoraIso: string): Promise<void>;
    /** Apaga e devolve o state (uso único). */
    consumirState(stateHash: string): Promise<StatePendente | null>;
    contaPorUsuario(idUser: number): Promise<ContaSigaa | null>;
    donoDaContaExterna(universidade: string, idExterno: string): Promise<number | null>;
    /** Upsert por id_user. Lança `ContaExternaJaVinculada` se a conta externa for de outro usuário. */
    salvarConta(linha: LinhaConta): Promise<void>;
    atualizarVinculo(idUser: number, dados: { id_discente_externo: string; matricula: string; id_matriz_externo?: string | null }): Promise<void>;
    salvarToken(linha: LinhaToken): Promise<void>;
    tokenPorUsuario(idUser: number): Promise<{ refresh_token: string; chave_versao: number } | null>;
    apagarToken(idUser: number): Promise<void>;
    /** Apaga a conta (o token sai por cascade). */
    apagarConta(idUser: number): Promise<void>;
    registrarImportacao(idUser: number, dados: { id_matriz_externo: string | null; ultima_importacao_em: string }): Promise<void>;
}

export class ContaExternaJaVinculada extends Error {
    constructor() {
        super("conta do SIGAA já vinculada a outro usuário");
        this.name = "ContaExternaJaVinculada";
    }
}

export type Resposta = { http: number; body: Record<string, unknown> };

export interface LogSigaa {
    info(m: string): void;
    warn(m: string): void;
    error(m: string): void;
}

export interface DepsSigaa {
    repo: RepositorioSigaa;
    /** null: credenciais OAuth da UFRN ausentes no ambiente. */
    cliente: ClienteSigaa | null;
    /** null: SIGAA_TOKEN_KEYS ausente. */
    chaves: ChavesSigaa | null;
    log: LogSigaa;
    /**
     * Teste fechado: a sessão pode conectar o SIGAA? Decidido pelo controller com `acessoTesteFechado`
     * a partir do email da sessão do Supabase. Sem liberação, o botão some e as rotas de conexão
     * respondem 403 SIGAA_TESTE_FECHADO; desconectar continua valendo.
     */
    liberado: boolean;
    /** Importação do histórico (API com o token do aluno + catálogo da UFRN no banco); null: indisponível. */
    historico?: { api: ApiHistoricoUfrn; catalogo: CatalogoUfrn } | null;
    agora?: () => Date;
    gerarState?: () => string;
}

/**
 * Lista do teste fechado em `SIGAA_EMAILS_PERMITIDOS`: emails separados por vírgula, sem diferença de
 * maiúsculas. Vazia ou ausente: ninguém. `*`: qualquer conta da UFRN (fim do teste fechado).
 */
export function lerEmailsPermitidos(valor: string | undefined): { todos: boolean; emails: ReadonlySet<string> } {
    const itens = (valor ?? "")
        .split(",")
        .map((e) => e.trim().toLowerCase())
        .filter(Boolean);
    return { todos: itens.includes("*"), emails: new Set(itens.filter((e) => e !== "*")) };
}

/**
 * A sessão entra no teste fechado? Usa o email do usuário do Supabase Auth (validado pelo bearer), não
 * `users.email`, que o próprio usuário pode alterar. Exige email confirmado.
 */
export function acessoTesteFechado(
    usuario: { email?: string | null; email_confirmed_at?: string | null },
    permitidos: { todos: boolean; emails: ReadonlySet<string> },
): boolean {
    if (permitidos.todos) return true;
    const email = (usuario.email ?? "").trim().toLowerCase();
    return Boolean(email) && Boolean(usuario.email_confirmed_at) && permitidos.emails.has(email);
}

const CAMPOS_ID = ["id-usuario", "idUsuario", "id_usuario", "id"] as const;
const CAMPOS_LOGIN = ["login", "username", "nome-usuario"] as const;

function textoCurto(v: unknown): string | null {
    if (typeof v === "number" && Number.isFinite(v)) return String(v);
    if (typeof v === "string" && v.trim()) return v.trim();
    return null;
}

/**
 * Id e login do usuário na resposta de `getUsuarioInfo`. Aceita os nomes de campo da API da
 * UFRN (`id-usuario`, `login`) e variações; sem id utilizável devolve null.
 */
export function extrairPerfilSigaa(info: unknown): { id: string; login: string | null } | null {
    if (!info || typeof info !== "object" || Array.isArray(info)) return null;
    const o = info as Record<string, unknown>;
    const id = CAMPOS_ID.map((k) => textoCurto(o[k])).find((v) => v !== null) ?? null;
    if (!id || id.length > 64) return null;
    const login = CAMPOS_LOGIN.map((k) => textoCurto(o[k])).find((v) => v !== null) ?? null;
    return { id, login: login && login.length <= 64 ? login : null };
}

export function extrairVinculos(itens: unknown): VinculoNormalizado[] {
    if (!Array.isArray(itens)) return [];
    const out: VinculoNormalizado[] = [];
    for (const v of itens) {
        if (!v || typeof v !== "object") continue;
        const o = v as Record<string, unknown>;
        const rawId = o["id-vinculo"] ?? o["idVinculo"] ?? o["id_vinculo"] ?? o["id"];
        if (rawId === undefined || rawId === null || rawId === "") continue;
        const id = String(rawId);
        const matricula = String(o["matricula"] ?? o["identificador"] ?? "");
        const curso = String(o["lotacao"] ?? o["nome-curso"] ?? o["curso"] ?? o["nome_curso"] ?? "");
        const tipo = String(o["tipo-vinculo"] ?? o["tipoVinculo"] ?? o["tipo"] ?? "Vínculo");
        const ativo = o["ativo"] !== false;
        out.push({ id, matricula, curso, tipo, ativo });
    }
    return out;
}

/**
 * Currículo do discente na API da UFRN. A grade (`/curso/v1/componentes-curriculares?id-matriz-curricular=`)
 * usa o `id-curriculo`; o `id-matriz-curricular` do discente é outra coisa (curso, turno e ênfase) e só
 * serve de reserva.
 */
export function idCurriculoDoDiscente(discente: unknown): string | null {
    if (!discente || typeof discente !== "object") return null;
    const o = discente as Record<string, unknown>;
    return textoCurto(o["id-curriculo"]) ?? textoCurto(o["id-matriz-curricular"]) ?? textoCurto(o["id-matriz"]);
}

export function hashState(state: string): string {
    return createHash("sha256").update(state, "utf8").digest("hex");
}

function lerPedidoConcluir(body: unknown): { code: string; state: string } | null {
    const b = (body && typeof body === "object" ? body : {}) as { code?: unknown; state?: unknown };
    const code = typeof b.code === "string" ? b.code.trim() : "";
    const state = typeof b.state === "string" ? b.state.trim() : "";
    if (code.length < 1 || code.length > 2048) return null;
    if (state.length < 16 || state.length > 512) return null;
    return { code, state };
}

const DESCONECTADO = { conectado: false, login: null, conectado_em: null };

export class SigaaConexaoService {
    private readonly agora: () => Date;
    private readonly gerarState: () => string;

    constructor(private readonly deps: DepsSigaa) {
        this.agora = deps.agora ?? (() => new Date());
        this.gerarState = deps.gerarState ?? (() => randomBytes(32).toString("base64url"));
    }

    private configurado(): boolean {
        return this.deps.cliente !== null && this.deps.chaves !== null;
    }

    private async usuarioUfrn(authId: string): Promise<UsuarioNoFluxo | Resposta> {
        const usuario = await this.deps.repo.usuarioPorAuthId(authId);
        if (!usuario || usuario.universidade !== UNIVERSIDADE_SIGAA) {
            return { http: 403, body: { codigo: "SIGAA_SO_UFRN" } };
        }
        if (!this.deps.liberado) return { http: 403, body: { codigo: "SIGAA_TESTE_FECHADO" } };
        if (!this.configurado()) return { http: 503, body: { codigo: "SIGAA_INDISPONIVEL" } };
        return usuario;
    }

    /** `disponivel` diz se a tela deve mostrar o botão (usuário da UFRN e integração configurada). */
    async status(authId: string): Promise<Resposta> {
        const usuario = await this.deps.repo.usuarioPorAuthId(authId);
        const disponivel = usuario?.universidade === UNIVERSIDADE_SIGAA && this.deps.liberado && this.configurado();
        if (!usuario || !disponivel) return { http: 200, body: { disponivel: false, ...DESCONECTADO } };
        const conta = await this.deps.repo.contaPorUsuario(usuario.id_user);
        if (!conta) return { http: 200, body: { disponivel: true, ...DESCONECTADO } };
        return {
            http: 200,
            body: {
                disponivel: true,
                conectado: true,
                login: conta.login_externo,
                conectado_em: conta.conectado_em,
                id_discente_externo: conta.id_discente_externo ?? null,
                matricula: conta.matricula ?? null,
                id_matriz_externo: conta.id_matriz_externo ?? null,
                precisa_selecionar_vinculo: !conta.id_discente_externo,
            },
        };
    }

    async iniciar(authId: string): Promise<Resposta> {
        const usuario = await this.usuarioUfrn(authId);
        if ("http" in usuario) return usuario;
        const state = this.gerarState();
        const agora = this.agora();
        await this.deps.repo.trocarState(
            {
                state_hash: hashState(state),
                id_user: usuario.id_user,
                universidade: usuario.universidade,
                expira_em: new Date(agora.getTime() + VALIDADE_STATE_MS).toISOString(),
            },
            agora.toISOString(),
        );
        const url = this.deps.cliente!.getAuthorizationUrl(state);
        return { http: 200, body: { url, state } };
    }

    async concluir(authId: string, body: unknown): Promise<Resposta> {
        const pedido = lerPedidoConcluir(body);
        if (!pedido) return { http: 400, body: { codigo: "PEDIDO_INVALIDO" } };
        const usuario = await this.usuarioUfrn(authId);
        if ("http" in usuario) return usuario;

        const pendente = await this.deps.repo.consumirState(hashState(pedido.state));
        if (!pendente || pendente.id_user !== usuario.id_user || pendente.universidade !== usuario.universidade) {
            return { http: 400, body: { codigo: "STATE_INVALIDO" } };
        }
        const agora = this.agora();
        if (new Date(pendente.expira_em).getTime() <= agora.getTime()) {
            return { http: 400, body: { codigo: "STATE_EXPIRADO" } };
        }

        const cliente = this.deps.cliente!;
        let tokens: TokensSigaa;
        let info: unknown;
        try {
            tokens = await cliente.exchangeCodeForTokens(pedido.code);
        } catch (e) {
            this.deps.log.warn(`troca do código recusada: ${sanitizarErro(e)}`);
            return { http: 502, body: { codigo: "SIGAA_RECUSOU" } };
        }
        if (!tokens || typeof tokens.access_token !== "string" || !tokens.access_token) {
            this.deps.log.warn("troca do código sem access_token");
            return { http: 502, body: { codigo: "SIGAA_RESPOSTA_INESPERADA" } };
        }
        try {
            info = await cliente.getUsuarioInfo(tokens.access_token);
        } catch (e) {
            this.deps.log.warn(`leitura do usuário recusada: ${sanitizarErro(e)}`);
            return { http: 502, body: { codigo: "SIGAA_RECUSOU" } };
        }
        const perfil = extrairPerfilSigaa(info);
        if (!perfil) {
            // Só os NOMES dos campos, nunca os valores: ajuda a ajustar extrairPerfilSigaa sem logar dado pessoal.
            const campos = info && typeof info === "object" ? Object.keys(info).slice(0, 30).join(",") : typeof info;
            this.deps.log.warn(`perfil do SIGAA sem id reconhecido; campos: ${campos}`);
            return { http: 502, body: { codigo: "SIGAA_RESPOSTA_INESPERADA" } };
        }

        const dono = await this.deps.repo.donoDaContaExterna(usuario.universidade, perfil.id);
        if (dono !== null && dono !== usuario.id_user) {
            return { http: 409, body: { codigo: "SIGAA_JA_CONECTADO" } };
        }
        const anterior = await this.deps.repo.contaPorUsuario(usuario.id_user);
        const mesmaConta = anterior?.id_usuario_externo === perfil.id;
        const conectadoEm = agora.toISOString();
        const linha: LinhaConta = {
            id_user: usuario.id_user,
            universidade: usuario.universidade,
            id_usuario_externo: perfil.id,
            login_externo: perfil.login,
            conectado_em: conectadoEm,
            ...(mesmaConta
                ? {}
                : { id_discente_externo: null, id_matriz_externo: null, matricula: null, ultima_importacao_em: null }),
        };
        try {
            await this.deps.repo.salvarConta(linha);
        } catch (e) {
            if (e instanceof ContaExternaJaVinculada) return { http: 409, body: { codigo: "SIGAA_JA_CONECTADO" } };
            throw e;
        }

        const refresh = typeof tokens.refresh_token === "string" ? tokens.refresh_token : "";
        if (refresh) {
            const cifrado = cifrarToken(refresh, this.deps.chaves!, `sigaa_tokens:${usuario.id_user}`);
            await this.deps.repo.salvarToken({
                id_user: usuario.id_user,
                refresh_token: paraByteaHex(cifrado.dados),
                chave_versao: cifrado.versao,
                expira_em: null,
                atualizado_em: conectadoEm,
            });
        } else {
            // Sem refresh token não há ressincronização; um token antigo seria de outra autorização.
            await this.deps.repo.apagarToken(usuario.id_user);
            this.deps.log.warn("UFRN não devolveu refresh_token; conta conectada sem ressincronização");
        }

        let vinculos: VinculoNormalizado[] = [];
        let idDiscente = mesmaConta ? (anterior?.id_discente_externo ?? null) : null;
        let matricula = mesmaConta ? (anterior?.matricula ?? null) : null;

        if (!idDiscente) {
            const processado = await this.processarVinculosIniciais(usuario.id_user, tokens.access_token, perfil.id);
            vinculos = processado.vinculos;
            idDiscente = processado.id_discente_externo;
            matricula = processado.matricula;
        } else if (this.deps.cliente && typeof this.deps.cliente.getVinculos === "function") {
            try {
                const raw = await this.deps.cliente.getVinculos(tokens.access_token, perfil.id);
                vinculos = extrairVinculos(raw);
            } catch (e) {
                this.deps.log.warn(`aviso: falha ao buscar vinculos: ${sanitizarErro(e)}`);
            }
        }

        this.deps.log.info(`SIGAA conectado (id_user ${usuario.id_user})`);
        return {
            http: 200,
            body: {
                disponivel: true,
                conectado: true,
                login: perfil.login,
                conectado_em: conectadoEm,
                vinculos,
                id_discente_externo: idDiscente,
                matricula,
                precisa_selecionar_vinculo: vinculos.length > 1 && !idDiscente,
            },
        };
    }

    /**
     * Conecta a conta institucional diretamente via scraping de login CAS com usuário e senha informados no app.
     */
    async conectarScrape(authId: string, body: unknown): Promise<Resposta> {
        const { username, password } = (body as any) || {};
        if (!username || !password || typeof username !== "string" || typeof password !== "string") {
            return { http: 400, body: { codigo: "PEDIDO_INVALIDO" } };
        }
        const usuario = await this.usuarioUfrn(authId);
        if ("http" in usuario) return usuario;

        const cliente = this.deps.cliente;
        if (!cliente || typeof cliente.scrapeCode !== "function") {
            return { http: 503, body: { codigo: "SIGAA_INDISPONIVEL" } };
        }

        let code: string;
        try {
            code = await cliente.scrapeCode(username, password);
        } catch (e) {
            this.deps.log.warn(`login scrape recusado: ${sanitizarErro(e)}`);
            return { http: 401, body: { codigo: "SIGAA_RECUSOU" } };
        }

        let tokens: TokensSigaa;
        let info: unknown;
        try {
            tokens = await cliente.exchangeCodeForTokens(code);
        } catch (e) {
            this.deps.log.warn(`troca do código recusada: ${sanitizarErro(e)}`);
            return { http: 502, body: { codigo: "SIGAA_RECUSOU" } };
        }
        if (!tokens || typeof tokens.access_token !== "string" || !tokens.access_token) {
            this.deps.log.warn("troca do código sem access_token");
            return { http: 502, body: { codigo: "SIGAA_RESPOSTA_INESPERADA" } };
        }
        try {
            info = await cliente.getUsuarioInfo(tokens.access_token);
        } catch (e) {
            this.deps.log.warn(`leitura do usuário recusada: ${sanitizarErro(e)}`);
            return { http: 502, body: { codigo: "SIGAA_RECUSOU" } };
        }
        const perfil = extrairPerfilSigaa(info);
        if (!perfil) {
            const campos = info && typeof info === "object" ? Object.keys(info).slice(0, 30).join(",") : typeof info;
            this.deps.log.warn(`perfil do SIGAA sem id reconhecido; campos: ${campos}`);
            return { http: 502, body: { codigo: "SIGAA_RESPOSTA_INESPERADA" } };
        }

        const dono = await this.deps.repo.donoDaContaExterna(usuario.universidade, perfil.id);
        if (dono !== null && dono !== usuario.id_user) {
            return { http: 409, body: { codigo: "SIGAA_JA_CONECTADO" } };
        }
        const anterior = await this.deps.repo.contaPorUsuario(usuario.id_user);
        const mesmaConta = anterior?.id_usuario_externo === perfil.id;
        const agora = this.agora();
        const conectadoEm = agora.toISOString();
        const linha: LinhaConta = {
            id_user: usuario.id_user,
            universidade: usuario.universidade,
            id_usuario_externo: perfil.id,
            login_externo: perfil.login,
            conectado_em: conectadoEm,
            ...(mesmaConta
                ? {}
                : { id_discente_externo: null, id_matriz_externo: null, matricula: null, ultima_importacao_em: null }),
        };
        try {
            await this.deps.repo.salvarConta(linha);
        } catch (e) {
            if (e instanceof ContaExternaJaVinculada) return { http: 409, body: { codigo: "SIGAA_JA_CONECTADO" } };
            throw e;
        }

        const refresh = typeof tokens.refresh_token === "string" ? tokens.refresh_token : "";
        if (refresh) {
            const cifrado = cifrarToken(refresh, this.deps.chaves!, `sigaa_tokens:${usuario.id_user}`);
            await this.deps.repo.salvarToken({
                id_user: usuario.id_user,
                refresh_token: paraByteaHex(cifrado.dados),
                chave_versao: cifrado.versao,
                expira_em: null,
                atualizado_em: conectadoEm,
            });
        } else {
            await this.deps.repo.apagarToken(usuario.id_user);
            this.deps.log.warn("UFRN não devolveu refresh_token; conta conectada sem ressincronização");
        }

        let vinculos: VinculoNormalizado[] = [];
        let idDiscente = mesmaConta ? (anterior?.id_discente_externo ?? null) : null;
        let matricula = mesmaConta ? (anterior?.matricula ?? null) : null;

        if (!idDiscente) {
            const processado = await this.processarVinculosIniciais(usuario.id_user, tokens.access_token, perfil.id);
            vinculos = processado.vinculos;
            idDiscente = processado.id_discente_externo;
            matricula = processado.matricula;
        } else if (this.deps.cliente && typeof this.deps.cliente.getVinculos === "function") {
            try {
                const raw = await this.deps.cliente.getVinculos(tokens.access_token, perfil.id);
                vinculos = extrairVinculos(raw);
            } catch (e) {
                this.deps.log.warn(`aviso: falha ao buscar vinculos: ${sanitizarErro(e)}`);
            }
        }

        this.deps.log.info(`SIGAA conectado via scrape (id_user ${usuario.id_user})`);
        return {
            http: 200,
            body: {
                disponivel: true,
                conectado: true,
                login: perfil.login,
                conectado_em: conectadoEm,
                vinculos,
                id_discente_externo: idDiscente,
                matricula,
                precisa_selecionar_vinculo: vinculos.length > 1 && !idDiscente,
            },
        };
    }

    private async processarVinculosIniciais(
        idUser: number,
        accessToken: string,
        idUsuarioExterno?: string,
    ): Promise<{
        vinculos: VinculoNormalizado[];
        id_discente_externo: string | null;
        matricula: string | null;
    }> {
        let vinculos: VinculoNormalizado[] = [];
        if (this.deps.cliente && typeof this.deps.cliente.getVinculos === "function") {
            try {
                const raw = await this.deps.cliente.getVinculos(accessToken, idUsuarioExterno);
                vinculos = extrairVinculos(raw);
            } catch (e) {
                this.deps.log.warn(`aviso: falha ao buscar vinculos iniciais: ${sanitizarErro(e)}`);
            }
        }

        let idDiscente: string | null = null;
        let matricula: string | null = null;

        if (vinculos.length === 1) {
            idDiscente = vinculos[0].id;
            matricula = vinculos[0].matricula;
        } else if (vinculos.length > 1) {
            const ativos = vinculos.filter((v) => v.ativo);
            if (ativos.length === 1) {
                idDiscente = ativos[0].id;
                matricula = ativos[0].matricula;
            }
        }

        if (idDiscente) {
            await this.deps.repo.atualizarVinculo(idUser, {
                id_discente_externo: idDiscente,
                matricula: matricula || "",
                id_matriz_externo: null,
            });
        }

        return { vinculos, id_discente_externo: idDiscente, matricula };
    }

    private async obterAccessToken(usuario: UsuarioNoFluxo): Promise<string | Resposta> {
        const cliente = this.deps.cliente;
        if (!cliente) return { http: 503, body: { codigo: "SIGAA_INDISPONIVEL" } };
        const tokenRow = await this.deps.repo.tokenPorUsuario(usuario.id_user);
        if (!tokenRow || !tokenRow.refresh_token) {
            return { http: 401, body: { codigo: "SIGAA_SESSAO_EXPIRADA" } };
        }
        let refreshToken: string;
        try {
            const dados = deByteaHex(tokenRow.refresh_token);
            refreshToken = decifrarToken(
                dados,
                tokenRow.chave_versao,
                this.deps.chaves!,
                `sigaa_tokens:${usuario.id_user}`,
            );
        } catch (e) {
            this.deps.log.warn(`falha ao decifrar refresh token: ${sanitizarErro(e)}`);
            return { http: 500, body: { codigo: "SIGAA_FALHA_INTERNA" } };
        }

        if (typeof cliente.refreshAccessToken !== "function") {
            return { http: 503, body: { codigo: "SIGAA_INDISPONIVEL" } };
        }

        let novosTokens: TokensSigaa;
        try {
            novosTokens = await cliente.refreshAccessToken(refreshToken);
        } catch (e) {
            this.deps.log.warn(`falha ao atualizar token do SIGAA: ${sanitizarErro(e)}`);
            return { http: 502, body: { codigo: "SIGAA_RECUSOU" } };
        }

        if (!novosTokens || !novosTokens.access_token) {
            return { http: 502, body: { codigo: "SIGAA_RESPOSTA_INESPERADA" } };
        }

        if (novosTokens.refresh_token) {
            const cifrado = cifrarToken(
                novosTokens.refresh_token,
                this.deps.chaves!,
                `sigaa_tokens:${usuario.id_user}`,
            );
            await this.deps.repo.salvarToken({
                id_user: usuario.id_user,
                refresh_token: paraByteaHex(cifrado.dados),
                chave_versao: cifrado.versao,
                expira_em: null,
                atualizado_em: this.agora().toISOString(),
            });
        }

        return novosTokens.access_token;
    }

    async listarVinculos(authId: string): Promise<Resposta> {
        const usuario = await this.usuarioUfrn(authId);
        if ("http" in usuario) return usuario;

        const conta = await this.deps.repo.contaPorUsuario(usuario.id_user);
        if (!conta) return { http: 404, body: { codigo: "SIGAA_NAO_CONECTADO" } };

        const accessTokenOuErro = await this.obterAccessToken(usuario);
        if (typeof accessTokenOuErro !== "string") return accessTokenOuErro;

        const cliente = this.deps.cliente;
        if (!cliente || typeof cliente.getVinculos !== "function") {
            return { http: 503, body: { codigo: "SIGAA_INDISPONIVEL" } };
        }

        let rawVinculos: unknown[];
        try {
            rawVinculos = await cliente.getVinculos(accessTokenOuErro, conta.id_usuario_externo);
        } catch (e) {
            this.deps.log.warn(`falha ao listar vinculos: ${sanitizarErro(e)}`);
            return { http: 502, body: { codigo: "SIGAA_RECUSOU" } };
        }

        const vinculos = extrairVinculos(rawVinculos);
        return {
            http: 200,
            body: {
                vinculos,
                vinculo_selecionado: conta.id_discente_externo ?? null,
                matricula_selecionada: conta.matricula ?? null,
            },
        };
    }

    async selecionarVinculo(authId: string, body: unknown): Promise<Resposta> {
        const { idVinculo } = (body as any) || {};
        if (idVinculo === undefined || idVinculo === null || String(idVinculo).trim() === "") {
            return { http: 400, body: { codigo: "PEDIDO_INVALIDO" } };
        }
        const idVinculoStr = String(idVinculo).trim();

        const usuario = await this.usuarioUfrn(authId);
        if ("http" in usuario) return usuario;

        const conta = await this.deps.repo.contaPorUsuario(usuario.id_user);
        if (!conta) return { http: 404, body: { codigo: "SIGAA_NAO_CONECTADO" } };

        const accessTokenOuErro = await this.obterAccessToken(usuario);
        if (typeof accessTokenOuErro !== "string") return accessTokenOuErro;

        const cliente = this.deps.cliente!;
        let rawVinculos: unknown[] = [];
        if (typeof cliente.getVinculos === "function") {
            try {
                rawVinculos = await cliente.getVinculos(accessTokenOuErro, conta.id_usuario_externo);
            } catch (e) {
                this.deps.log.warn(`falha ao validar vinculos: ${sanitizarErro(e)}`);
                return { http: 502, body: { codigo: "SIGAA_RECUSOU" } };
            }
        }

        const vinculos = extrairVinculos(rawVinculos);
        const escolhido = vinculos.find((v) => v.id === idVinculoStr);
        if (!escolhido && vinculos.length > 0) {
            return { http: 404, body: { codigo: "VINCULO_NAO_ENCONTRADO" } };
        }

        const matricula = escolhido?.matricula || "";
        let idMatriz: string | null = null;
        if (typeof cliente.getDiscente === "function") {
            try {
                const discente = (await cliente.getDiscente(idVinculoStr, accessTokenOuErro)) as any;
                idMatriz = idCurriculoDoDiscente(discente);
            } catch (e) {
                this.deps.log.warn(`aviso: falha ao buscar discente: ${sanitizarErro(e)}`);
            }
        }

        await this.deps.repo.atualizarVinculo(usuario.id_user, {
            id_discente_externo: idVinculoStr,
            matricula,
            id_matriz_externo: idMatriz,
        });

        this.deps.log.info(`Vínculo selecionado para usuário ${usuario.id_user}: discente ${idVinculoStr}`);

        return {
            http: 200,
            body: {
                ok: true,
                id_discente_externo: idVinculoStr,
                matricula,
                curso: escolhido?.curso || "",
                tipo: escolhido?.tipo || "",
            },
        };
    }

    /**
     * Lê o histórico no SIGAA com o token do aluno e devolve o JSON do parser de PDF, com a matriz já
     * resolvida, para o frontend seguir o fluxo do upload (`casar_disciplinas` e salvar). Não grava o
     * fluxograma: só marca a importação e o currículo na conta.
     */
    async importarHistorico(authId: string): Promise<Resposta> {
        const usuario = await this.usuarioUfrn(authId);
        if ("http" in usuario) return usuario;
        const conta = await this.deps.repo.contaPorUsuario(usuario.id_user);
        if (!conta) return { http: 404, body: { codigo: "SIGAA_NAO_CONECTADO" } };
        if (!conta.id_discente_externo) return { http: 409, body: { codigo: "VINCULO_NECESSARIO" } };
        const historico = this.deps.historico;
        const cliente = this.deps.cliente;
        if (!historico || !cliente) return { http: 503, body: { codigo: "SIGAA_INDISPONIVEL" } };

        const token = await this.obterAccessToken(usuario);
        if (typeof token !== "string") return token;
        const idDiscente = conta.id_discente_externo;

        let idCurriculo = conta.id_matriz_externo ?? null;
        if (typeof cliente.getDiscente === "function") {
            try {
                idCurriculo = idCurriculoDoDiscente(await cliente.getDiscente(idDiscente, token)) ?? idCurriculo;
            } catch (e) {
                this.deps.log.warn(`importar: falha ao ler o discente: ${sanitizarErro(e)}`);
            }
        }
        if (!idCurriculo) return { http: 502, body: { codigo: "SIGAA_RESPOSTA_INESPERADA" } };

        const matriz = await historico.catalogo.matrizPorCurriculo(idCurriculo);
        if (!matriz) {
            this.deps.log.warn(`importar: currículo ${idCurriculo} fora do catálogo`);
            return { http: 409, body: { codigo: "CATALOGO_AUSENTE" } };
        }

        let matriculas: MatriculaUfrn[];
        try {
            matriculas = await historico.api.matriculasComponentes(token, idDiscente);
        } catch (e) {
            this.deps.log.warn(`importar: falha ao ler matrículas: ${sanitizarErro(e)}`);
            return { http: 502, body: { codigo: "SIGAA_RECUSOU" } };
        }
        if (matriculas.length === 0) return { http: 422, body: { codigo: "HISTORICO_VAZIO" } };

        const ids = [...new Set(matriculas.map((m) => String(m["id-componente"])))];
        const componentes = await completarComponentes(
            historico.api,
            token,
            matriculas,
            await historico.catalogo.materiasPorComponente(ids),
        );
        const [cargaHoraria, ira] = await Promise.all([
            historico.api.cargaHoraria(token, idDiscente).catch(() => null),
            historico.api.ira(token, idDiscente).catch(() => null),
        ]);

        const r = montarHistorico({ matriculas, componentes, matriz, matricula: conta.matricula ?? "", cargaHoraria, ira });
        if (!r.ok) {
            this.deps.log.warn(`importar: situações desconhecidas ${r.situacoesDesconhecidas.join(",")}`);
            return { http: 422, body: { codigo: "SITUACAO_DESCONHECIDA", situacoes: r.situacoesDesconhecidas } };
        }

        await this.deps.repo.registrarImportacao(usuario.id_user, {
            id_matriz_externo: idCurriculo,
            ultima_importacao_em: this.agora().toISOString(),
        });
        this.deps.log.info(
            `importar: usuário ${usuario.id_user}, ${r.historico.extracted_data.length} itens, ` +
                `${r.foraDoCatalogo} fora do catálogo`,
        );
        return { http: 200, body: { dados: r.historico, fora_do_catalogo: r.foraDoCatalogo } };
    }

    /**
     * Apaga a conta e, por cascade, o refresh token. O cliente do SIGAA não oferece revogação; apagar
     * a linha descarta a única cópia do token.
     */
    async desconectar(authId: string): Promise<Resposta> {
        const usuario = await this.deps.repo.usuarioPorAuthId(authId);
        if (usuario) await this.deps.repo.apagarConta(usuario.id_user);
        const disponivel = usuario?.universidade === UNIVERSIDADE_SIGAA && this.deps.liberado && this.configurado();
        return { http: 200, body: { disponivel, ...DESCONECTADO } };
    }
}

type ErroPostgrest = { message?: string; code?: string } | null;

function falhar(op: string, error: ErroPostgrest): void {
    if (error) throw Object.assign(new Error(`${op}: ${error.message ?? "erro"}`), { code: error.code });
}

/** Repositório sobre o Supabase de serviço (service role; as três tabelas não têm grant para anon). */
export function criarRepositorioSupabase(db: SupabaseClient): RepositorioSigaa {
    return {
        async usuarioPorAuthId(authId) {
            const { data, error } = await db
                .from("users")
                .select("id_user, universidade")
                .eq("auth_id", authId)
                .maybeSingle();
            falhar("users", error);
            return data ? { id_user: Number(data.id_user), universidade: String(data.universidade) } : null;
        },
        async trocarState(linha, agoraIso) {
            const doUsuario = await db.from("sigaa_oauth_states").delete().eq("id_user", linha.id_user);
            falhar("sigaa_oauth_states (do usuário)", doUsuario.error);
            const vencidos = await db.from("sigaa_oauth_states").delete().lt("expira_em", agoraIso);
            falhar("sigaa_oauth_states (vencidos)", vencidos.error);
            const novo = await db.from("sigaa_oauth_states").insert(linha);
            falhar("sigaa_oauth_states (novo)", novo.error);
        },
        async consumirState(stateHash) {
            const { data, error } = await db
                .from("sigaa_oauth_states")
                .delete()
                .eq("state_hash", stateHash)
                .select("id_user, universidade, expira_em");
            falhar("sigaa_oauth_states (consumir)", error);
            const l = data?.[0];
            return l
                ? { id_user: Number(l.id_user), universidade: String(l.universidade), expira_em: String(l.expira_em) }
                : null;
        },
        async contaPorUsuario(idUser) {
            const { data, error } = await db
                .from("contas_sigaa")
                .select("id_user, id_usuario_externo, login_externo, conectado_em, id_discente_externo, matricula, id_matriz_externo")
                .eq("id_user", idUser)
                .maybeSingle();
            falhar("contas_sigaa", error);
            return data
                ? {
                      id_user: Number(data.id_user),
                      id_usuario_externo: String(data.id_usuario_externo),
                      login_externo: data.login_externo ?? null,
                      conectado_em: String(data.conectado_em),
                      id_discente_externo: data.id_discente_externo ?? null,
                      matricula: data.matricula ?? null,
                      id_matriz_externo: data.id_matriz_externo ?? null,
                  }
                : null;
        },
        async atualizarVinculo(idUser, dados) {
            const { error } = await db.from("contas_sigaa").update(dados).eq("id_user", idUser);
            falhar("contas_sigaa (atualizar vínculo)", error);
        },
        async registrarImportacao(idUser, dados) {
            const { error } = await db.from("contas_sigaa").update(dados).eq("id_user", idUser);
            falhar("contas_sigaa (importação)", error);
        },
        async donoDaContaExterna(universidade, idExterno) {
            const { data, error } = await db
                .from("contas_sigaa")
                .select("id_user")
                .eq("universidade", universidade)
                .eq("id_usuario_externo", idExterno)
                .maybeSingle();
            falhar("contas_sigaa (externa)", error);
            return data ? Number(data.id_user) : null;
        },
        async salvarConta(linha) {
            const { error } = await db.from("contas_sigaa").upsert(linha, { onConflict: "id_user" });
            if (error?.code === "23505") throw new ContaExternaJaVinculada();
            falhar("contas_sigaa (salvar)", error);
        },
        async salvarToken(linha) {
            const { error } = await db.from("sigaa_tokens").upsert(linha, { onConflict: "id_user" });
            falhar("sigaa_tokens (salvar)", error);
        },
        async tokenPorUsuario(idUser) {
            const { data, error } = await db
                .from("sigaa_tokens")
                .select("refresh_token, chave_versao")
                .eq("id_user", idUser)
                .maybeSingle();
            falhar("sigaa_tokens (ler)", error);
            return data
                ? { refresh_token: String(data.refresh_token), chave_versao: Number(data.chave_versao) }
                : null;
        },
        async apagarToken(idUser) {
            const { error } = await db.from("sigaa_tokens").delete().eq("id_user", idUser);
            falhar("sigaa_tokens (apagar)", error);
        },
        async apagarConta(idUser) {
            const { error } = await db.from("contas_sigaa").delete().eq("id_user", idUser);
            falhar("contas_sigaa (apagar)", error);
        },
    };
}
