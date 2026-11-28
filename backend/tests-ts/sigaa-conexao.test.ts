/**
 * "Conectar SIGAA" (EPIC #394, F5; DEC-UFRN-002): cifra do refresh token, regras do serviço e
 * contrato do controller. O cliente do SIGAA é falso; nada sai para a UFRN.
 */
const mockUser = jest.fn();
jest.mock("../src/utils", () => {
    const actual = jest.requireActual("../src/utils");
    return { ...actual, Utils: { getAuthenticatedUser: (...a: unknown[]) => mockUser(...a) } };
});
jest.mock("../src/supabase_wrapper", () => ({ SupabaseWrapper: { get: () => ({}) } }));
jest.mock("../src/services/ufrn_sigaa.service", () => ({ UFRNSigaaService: jest.fn(() => ({})) }));
const mockSvc = { status: jest.fn(), iniciar: jest.fn(), concluir: jest.fn(), desconectar: jest.fn(), conectarScrape: jest.fn() };
jest.mock("../src/services/sigaa_conexao.service", () => ({
    ...jest.requireActual("../src/services/sigaa_conexao.service"),
    SigaaConexaoService: jest.fn(() => mockSvc),
}));

import fs from "fs";
import path from "path";
import {
    cifrarToken,
    decifrarToken,
    deByteaHex,
    lerChavesSigaa,
    paraByteaHex,
    type ChavesSigaa,
} from "../src/utils/sigaa_cripto";
import { SigaaController } from "../src/controllers/sigaa_controller";

// O controller acima usa o serviço mockado; as regras são testadas na classe real.
const real = jest.requireActual("../src/services/sigaa_conexao.service") as typeof import("../src/services/sigaa_conexao.service");
const { SigaaConexaoService, extrairPerfilSigaa, hashState, VALIDADE_STATE_MS } = real;
type ClienteSigaa = import("../src/services/sigaa_conexao.service").ClienteSigaa;
type RepositorioSigaa = import("../src/services/sigaa_conexao.service").RepositorioSigaa;
type UsuarioNoFluxo = import("../src/services/sigaa_conexao.service").UsuarioNoFluxo;
type LinhaToken = import("../src/services/sigaa_conexao.service").LinhaToken;

const chave = (byte: number) => Buffer.alloc(32, byte).toString("base64");
const CHAVES = lerChavesSigaa(`1:${chave(1)}`)!;

describe("sigaa_cripto", () => {
    it("sem SIGAA_TOKEN_KEYS a conexão fica desligada (null)", () => {
        expect(lerChavesSigaa(undefined)).toBeNull();
        expect(lerChavesSigaa("  ")).toBeNull();
    });

    it("recusa entrada malformada sem expor a chave na mensagem", () => {
        const curta = Buffer.alloc(16, 7).toString("base64");
        expect(() => lerChavesSigaa(`1:${curta}`)).toThrow(/não tem 32 bytes/);
        expect(() => lerChavesSigaa(`1:${curta}`)).not.toThrow(new RegExp(curta.slice(0, 8)));
        expect(() => lerChavesSigaa(chave(1))).toThrow(/sem versão válida/);
        expect(() => lerChavesSigaa(`0:${chave(1)}`)).toThrow(/sem versão válida/);
        expect(() => lerChavesSigaa(`1:${chave(1)},1:${chave(2)}`)).toThrow(/repetida/);
    });

    it("cifra com a maior versão e decifra a versão antiga depois da rotação", () => {
        const antigas = lerChavesSigaa(`1:${chave(1)}`)!;
        const antigo = cifrarToken("rt-antigo", antigas, "sigaa_tokens:7");
        const rotacionadas = lerChavesSigaa(`1:${chave(1)},2:${chave(2)}`)!;
        expect(rotacionadas.atual).toBe(2);
        const novo = cifrarToken("rt-novo", rotacionadas, "sigaa_tokens:7");
        expect(novo.versao).toBe(2);
        expect(decifrarToken(antigo.dados, antigo.versao, rotacionadas, "sigaa_tokens:7")).toBe("rt-antigo");
        expect(decifrarToken(novo.dados, novo.versao, rotacionadas, "sigaa_tokens:7")).toBe("rt-novo");
    });

    it("não decifra com outro contexto, dado alterado ou versão ausente", () => {
        const c = cifrarToken("rt", CHAVES, "sigaa_tokens:7");
        expect(c.dados.includes(Buffer.from("rt"))).toBe(false);
        expect(() => decifrarToken(c.dados, 1, CHAVES, "sigaa_tokens:8")).toThrow();
        const alterado = Buffer.from(c.dados);
        alterado[14] ^= 1;
        expect(() => decifrarToken(alterado, 1, CHAVES, "sigaa_tokens:7")).toThrow();
        expect(() => decifrarToken(c.dados, 3, CHAVES, "sigaa_tokens:7")).toThrow(/versão 3/);
    });

    it("nonce novo a cada cifra; bytea hex vai e volta", () => {
        const a = cifrarToken("rt", CHAVES, "x");
        const b = cifrarToken("rt", CHAVES, "x");
        expect(a.dados.equals(b.dados)).toBe(false);
        const hex = paraByteaHex(a.dados);
        expect(hex.startsWith("\\x")).toBe(true);
        expect(deByteaHex(hex).equals(a.dados)).toBe(true);
        expect(() => deByteaHex("abc")).toThrow();
    });
});

describe("extrairPerfilSigaa", () => {
    it.each([
        [{ "id-usuario": 4242, login: "aluno.ufrn" }, { id: "4242", login: "aluno.ufrn" }],
        [{ idUsuario: "77", username: "x" }, { id: "77", login: "x" }],
        [{ id: 5 }, { id: "5", login: null }],
        [{ login: "sem-id" }, null],
        [{ "id-usuario": "" }, null],
        [{ "id-usuario": "9".repeat(65) }, null],
        [[{ id: 1 }], null],
        [null, null],
        ["texto", null],
    ])("%j → %j", (entrada, esperado) => {
        expect(extrairPerfilSigaa(entrada)).toEqual(esperado);
    });
});

// --- Serviço com repositório em memória ---------------------------------------------------------

const UFRN: UsuarioNoFluxo = { id_user: 2, universidade: "ufrn" };
const UFRN_B: UsuarioNoFluxo = { id_user: 3, universidade: "ufrn" };
const UNB: UsuarioNoFluxo = { id_user: 1, universidade: "unb" };

function repoEmMemoria() {
    const usuarios: Record<string, UsuarioNoFluxo> = { "auth-ufrn": UFRN, "auth-ufrn-b": UFRN_B, "auth-unb": UNB };
    const states = new Map<string, { state_hash: string; id_user: number; universidade: string; expira_em: string }>();
    const contas = new Map<number, Record<string, unknown>>();
    const tokens = new Map<number, LinhaToken>();
    const repo: RepositorioSigaa = {
        async usuarioPorAuthId(a) {
            return usuarios[a] ?? null;
        },
        async trocarState(l, agoraIso) {
            for (const [h, s] of states) if (s.id_user === l.id_user || s.expira_em < agoraIso) states.delete(h);
            states.set(l.state_hash, l);
        },
        async consumirState(h) {
            const s = states.get(h);
            states.delete(h);
            return s ? { id_user: s.id_user, universidade: s.universidade, expira_em: s.expira_em } : null;
        },
        async contaPorUsuario(id) {
            const c = contas.get(id);
            return c
                ? {
                      id_user: id,
                      id_usuario_externo: String(c.id_usuario_externo),
                      login_externo: (c.login_externo as string | null) ?? null,
                      conectado_em: String(c.conectado_em),
                  }
                : null;
        },
        async donoDaContaExterna(u, ext) {
            for (const [id, c] of contas) if (c.universidade === u && c.id_usuario_externo === ext) return id;
            return null;
        },
        // Upsert do PostgREST: só as colunas enviadas mudam.
        async salvarConta(l) {
            contas.set(l.id_user, { ...contas.get(l.id_user), ...l });
        },
        async salvarToken(l) {
            tokens.set(l.id_user, l);
        },
        async apagarToken(id) {
            tokens.delete(id);
        },
        async apagarConta(id) {
            contas.delete(id);
            tokens.delete(id);
        },
    };
    return { repo, states, contas, tokens };
}

const REDIRECT = "https://mobile.sti.ufrn.br/callback";

function clienteFalso(over: Partial<ClienteSigaa> = {}) {
    const trocas: string[] = [];
    const cliente: ClienteSigaa = {
        getAuthorizationUrl: (state) =>
            `https://autenticacao.ufrn.br/authz-server/oauth/authorize?client_id=c&redirect_uri=${encodeURIComponent(REDIRECT)}&response_type=code&state=${encodeURIComponent(state)}`,
        exchangeCodeForTokens: async (code) => {
            trocas.push(code);
            return { access_token: "AT-segredo", refresh_token: "RT-segredo" };
        },
        getUsuarioInfo: async () => ({ "id-usuario": 4242, login: "aluno.ufrn", "nome-pessoa": "Aluno Teste" }),
        scrapeCode: async (u, _p) => {
            if (u === "invalido") throw new Error("credenciais invalidas");
            return "code-scraped-123";
        },
        ...over,
    };
    return { cliente, trocas };
}

function montar(o: { cliente?: ClienteSigaa | null; chaves?: ChavesSigaa | null } = {}) {
    const mem = repoEmMemoria();
    const relogio = { t: Date.parse("2026-11-28T12:00:00Z") };
    const logs: string[] = [];
    const log = { info: (m: string) => logs.push(m), warn: (m: string) => logs.push(m), error: (m: string) => logs.push(m) };
    let n = 0;
    const servico = new SigaaConexaoService({
        repo: mem.repo,
        cliente: o.cliente === undefined ? clienteFalso().cliente : o.cliente,
        chaves: o.chaves === undefined ? CHAVES : o.chaves,
        log,
        agora: () => new Date(relogio.t),
        gerarState: () => `state-de-teste-${++n}-xxxxxxxxxxxxxxxx`,
    });
    return { servico, relogio, logs, ...mem };
}

async function iniciarEPegarState(s: InstanceType<typeof SigaaConexaoService>, authId = "auth-ufrn") {
    const r = await s.iniciar(authId);
    expect(r.http).toBe(200);
    return String(r.body.state);
}

describe("SigaaConexaoService.status", () => {
    it("UnB, integração sem chaves ou sem credenciais: botão escondido", async () => {
        expect((await montar().servico.status("auth-unb")).body).toMatchObject({ disponivel: false, conectado: false });
        expect((await montar({ chaves: null }).servico.status("auth-ufrn")).body.disponivel).toBe(false);
        expect((await montar({ cliente: null }).servico.status("auth-ufrn")).body.disponivel).toBe(false);
        expect((await montar().servico.status("auth-desconhecido")).body.disponivel).toBe(false);
    });

    it("UFRN configurada: disponível e, depois de conectar, mostra o login", async () => {
        const m = montar();
        expect((await m.servico.status("auth-ufrn")).body).toEqual({
            disponivel: true,
            conectado: false,
            login: null,
            conectado_em: null,
        });
        const state = await iniciarEPegarState(m.servico);
        await m.servico.concluir("auth-ufrn", { code: "c1", state });
        expect((await m.servico.status("auth-ufrn")).body).toEqual({
            disponivel: true,
            conectado: true,
            login: "aluno.ufrn",
            conectado_em: "2026-11-28T12:00:00.000Z",
        });
    });
});

describe("SigaaConexaoService.iniciar", () => {
    it("só usuário da UFRN (403) e só com integração configurada (503)", async () => {
        expect((await montar().servico.iniciar("auth-unb")).body).toEqual({ codigo: "SIGAA_SO_UFRN" });
        expect((await montar().servico.iniciar("auth-desconhecido")).http).toBe(403);
        expect((await montar({ chaves: null }).servico.iniciar("auth-ufrn")).body).toEqual({ codigo: "SIGAA_INDISPONIVEL" });
    });

    it("devolve a URL com o state e guarda só o hash, válido por 10 minutos", async () => {
        const m = montar();
        const r = await m.servico.iniciar("auth-ufrn");
        const state = String(r.body.state);
        expect(new URL(String(r.body.url)).searchParams.get("state")).toBe(state);
        expect([...m.states.keys()]).toEqual([hashState(state)]);
        expect(JSON.stringify([...m.states.values()])).not.toContain(state);
        const linha = m.states.get(hashState(state))!;
        expect(linha).toMatchObject({ id_user: 2, universidade: "ufrn" });
        expect(Date.parse(linha.expira_em) - m.relogio.t).toBe(VALIDADE_STATE_MS);
    });

    it("um novo início descarta o state pendente anterior do usuário", async () => {
        const m = montar();
        const primeiro = await iniciarEPegarState(m.servico);
        await iniciarEPegarState(m.servico);
        expect(m.states.size).toBe(1);
        expect((await m.servico.concluir("auth-ufrn", { code: "c", state: primeiro })).body).toEqual({
            codigo: "STATE_INVALIDO",
        });
    });
});

describe("SigaaConexaoService.concluir", () => {
    it("pedido sem code ou com state curto: 400 sem chamar a UFRN", async () => {
        const { cliente, trocas } = clienteFalso();
        const m = montar({ cliente });
        for (const body of [undefined, {}, { code: "c" }, { code: "", state: "x".repeat(20) }, { code: "c", state: "curto" }]) {
            expect((await m.servico.concluir("auth-ufrn", body)).body).toEqual({ codigo: "PEDIDO_INVALIDO" });
        }
        expect(trocas).toEqual([]);
    });

    it("state desconhecido, de outro usuário ou já usado: STATE_INVALIDO sem trocar o código", async () => {
        const { cliente, trocas } = clienteFalso();
        const m = montar({ cliente });
        expect((await m.servico.concluir("auth-ufrn", { code: "c", state: "y".repeat(40) })).body).toEqual({
            codigo: "STATE_INVALIDO",
        });
        const deOutro = await iniciarEPegarState(m.servico, "auth-ufrn-b");
        expect((await m.servico.concluir("auth-ufrn", { code: "c", state: deOutro })).body).toEqual({
            codigo: "STATE_INVALIDO",
        });
        const meu = await iniciarEPegarState(m.servico);
        expect((await m.servico.concluir("auth-ufrn", { code: "c1", state: meu })).http).toBe(200);
        expect((await m.servico.concluir("auth-ufrn", { code: "c2", state: meu })).body).toEqual({
            codigo: "STATE_INVALIDO",
        });
        expect(trocas).toEqual(["c1"]);
    });

    it("state vencido: STATE_EXPIRADO", async () => {
        const m = montar();
        const state = await iniciarEPegarState(m.servico);
        m.relogio.t += VALIDADE_STATE_MS;
        expect((await m.servico.concluir("auth-ufrn", { code: "c", state })).body).toEqual({ codigo: "STATE_EXPIRADO" });
    });

    it("conecta: guarda o refresh token cifrado e não devolve nenhum token", async () => {
        const m = montar();
        const state = await iniciarEPegarState(m.servico);
        const r = await m.servico.concluir("auth-ufrn", { code: "codigo-ufrn", state });
        expect(r).toEqual({
            http: 200,
            body: { disponivel: true, conectado: true, login: "aluno.ufrn", conectado_em: "2026-11-28T12:00:00.000Z" },
        });
        expect(JSON.stringify(r)).not.toMatch(/AT-segredo|RT-segredo/);
        expect(m.contas.get(2)).toMatchObject({ universidade: "ufrn", id_usuario_externo: "4242", login_externo: "aluno.ufrn" });
        const token = m.tokens.get(2)!;
        expect(token.chave_versao).toBe(1);
        expect(token.refresh_token).not.toContain(Buffer.from("RT-segredo").toString("hex"));
        expect(decifrarToken(deByteaHex(token.refresh_token), 1, CHAVES, "sigaa_tokens:2")).toBe("RT-segredo");
        expect(m.logs.join("\n")).not.toMatch(/segredo|codigo-ufrn/);
    });

    it("UFRN recusa a troca: 502 SIGAA_RECUSOU, sem gravar e sem o código no log", async () => {
        const { cliente } = clienteFalso({
            exchangeCodeForTokens: async () => {
                throw new Error("invalid_grant para eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ4In0.abc");
            },
        });
        const m = montar({ cliente });
        const state = await iniciarEPegarState(m.servico);
        expect((await m.servico.concluir("auth-ufrn", { code: "codigo-ufrn", state })).body).toEqual({
            codigo: "SIGAA_RECUSOU",
        });
        expect(m.contas.size).toBe(0);
        expect(m.logs.join("\n")).not.toMatch(/codigo-ufrn|eyJhbGci/);
    });

    it("perfil sem id: 502 e o log só tem os nomes dos campos", async () => {
        const { cliente } = clienteFalso({ getUsuarioInfo: async () => ({ nome: "Fulana", email: "f@ufrn.br" }) });
        const m = montar({ cliente });
        const state = await iniciarEPegarState(m.servico);
        expect((await m.servico.concluir("auth-ufrn", { code: "c", state })).body).toEqual({
            codigo: "SIGAA_RESPOSTA_INESPERADA",
        });
        const log = m.logs.join("\n");
        expect(log).toContain("campos: nome,email");
        expect(log).not.toMatch(/Fulana|f@ufrn/);
    });

    it("conta do SIGAA já conectada a outro usuário: 409", async () => {
        const m = montar();
        await m.servico.concluir("auth-ufrn-b", { code: "c", state: await iniciarEPegarState(m.servico, "auth-ufrn-b") });
        const state = await iniciarEPegarState(m.servico);
        expect((await m.servico.concluir("auth-ufrn", { code: "c", state })).body).toEqual({
            codigo: "SIGAA_JA_CONECTADO",
        });
        expect(m.contas.has(2)).toBe(false);
    });

    it("sem refresh token: conecta e apaga o token antigo", async () => {
        const m = montar();
        await m.servico.concluir("auth-ufrn", { code: "c", state: await iniciarEPegarState(m.servico) });
        expect(m.tokens.has(2)).toBe(true);
        const semRefresh = montar({
            cliente: clienteFalso({ exchangeCodeForTokens: async () => ({ access_token: "AT" }) }).cliente,
        });
        semRefresh.tokens.set(2, m.tokens.get(2)!);
        const r = await semRefresh.servico.concluir("auth-ufrn", {
            code: "c",
            state: await iniciarEPegarState(semRefresh.servico),
        });
        expect(r.http).toBe(200);
        expect(semRefresh.tokens.has(2)).toBe(false);
    });

    it("reconectar a mesma conta mantém o vínculo escolhido; outra conta o zera", async () => {
        const info = { atual: { "id-usuario": 4242, login: "aluno.ufrn" } as Record<string, unknown> };
        const m = montar({ cliente: clienteFalso({ getUsuarioInfo: async () => info.atual }).cliente });
        await m.servico.concluir("auth-ufrn", { code: "c", state: await iniciarEPegarState(m.servico) });
        m.contas.set(2, { ...m.contas.get(2), id_discente_externo: "d1", matricula: "2024001" });

        await m.servico.concluir("auth-ufrn", { code: "c", state: await iniciarEPegarState(m.servico) });
        expect(m.contas.get(2)).toMatchObject({ id_discente_externo: "d1", matricula: "2024001" });

        info.atual = { "id-usuario": 9999, login: "outra.conta" };
        await m.servico.concluir("auth-ufrn", { code: "c", state: await iniciarEPegarState(m.servico) });
        expect(m.contas.get(2)).toMatchObject({
            id_usuario_externo: "9999",
            id_discente_externo: null,
            matricula: null,
        });
    });
});

describe("SigaaConexaoService.desconectar", () => {
    it("apaga conta e token", async () => {
        const m = montar();
        await m.servico.concluir("auth-ufrn", { code: "c", state: await iniciarEPegarState(m.servico) });
        expect((await m.servico.desconectar("auth-ufrn")).body).toEqual({
            disponivel: true,
            conectado: false,
            login: null,
            conectado_em: null,
        });
        expect(m.contas.size + m.tokens.size).toBe(0);
    });
});

describe("SigaaConexaoService.conectarScrape", () => {
    it("conecta com usuario e senha validos, grava conta e token cifrado", async () => {
        const m = montar();
        const r = await m.servico.conectarScrape("auth-ufrn", { username: "aluno", password: "123" });
        expect(r.http).toBe(200);
        expect(r.body).toEqual({
            disponivel: true,
            conectado: true,
            login: "aluno.ufrn",
            conectado_em: "2026-11-28T12:00:00.000Z",
        });
        expect(m.contas.get(2)?.id_usuario_externo).toBe("4242");
        expect(m.tokens.has(2)).toBe(true);
    });

    it("pedido sem usuario ou senha devolve 400 PEDIDO_INVALIDO", async () => {
        const m = montar();
        expect((await m.servico.conectarScrape("auth-ufrn", { username: "" })).http).toBe(400);
        expect((await m.servico.conectarScrape("auth-ufrn", {})).body).toEqual({ codigo: "PEDIDO_INVALIDO" });
    });

    it("falha no scrape devolve 401 SIGAA_RECUSOU", async () => {
        const m = montar();
        const r = await m.servico.conectarScrape("auth-ufrn", { username: "invalido", password: "err" });
        expect(r.http).toBe(401);
        expect(r.body).toEqual({ codigo: "SIGAA_RECUSOU" });
    });

    it("aluno da UnB devolve 403 SIGAA_SO_UFRN", async () => {
        const m = montar();
        const r = await m.servico.conectarScrape("auth-unb", { username: "aluno", password: "123" });
        expect(r.http).toBe(403);
        expect(r.body).toEqual({ codigo: "SIGAA_SO_UFRN" });
    });
});

// --- Controller ----------------------------------------------------------------------------------

function res() {
    const r: any = { headers: {} };
    r.setHeader = (k: string, v: string) => ((r.headers[k] = v), r);
    r.status = (c: number) => ((r.code = c), r);
    r.json = (b: unknown) => ((r.body = b), r);
    return r;
}
const req = (o: any = {}) => ({ headers: { authorization: "Bearer tok" }, body: {}, ...o }) as any;

describe("SigaaController", () => {
    beforeEach(() => jest.clearAllMocks());

    it("registra as rotas com os métodos certos", () => {
        expect(SigaaController.name).toBe("sigaa");
        expect(Object.fromEntries(Object.entries(SigaaController.routes).map(([k, v]) => [k, v.key]))).toEqual({
            status: "GET",
            iniciar: "POST",
            concluir: "POST",
            "conectar-scrape": "POST",
            desconectar: "POST",
        });
    });

    it("está registrado no index.ts", () => {
        const index = fs.readFileSync(path.join(__dirname, "../src/index.ts"), "utf8");
        expect(index).toContain("import { SigaaController } from './controllers/sigaa_controller';");
        expect(index).toMatch(/const controllers: EndpointController\[\] = \[[^\]]*\bSigaaController,/);
    });

    it("toda rota exige login (401) e não chama o serviço sem usuário", async () => {
        mockUser.mockResolvedValue(null);
        for (const nome of Object.keys(SigaaController.routes)) {
            const r = res();
            await SigaaController.routes[nome].value(req(), r);
            expect(r.code).toBe(401);
            expect(r.body).toEqual({ codigo: "LOGIN_NECESSARIO" });
        }
        expect(Object.values(mockSvc).every((f) => f.mock.calls.length === 0)).toBe(true);
    });

    it("concluir repassa o auth id e o body; resposta sem cache", async () => {
        mockUser.mockResolvedValue({ id: "auth-ufrn" });
        mockSvc.concluir.mockResolvedValue({ http: 200, body: { conectado: true } });
        const r = res();
        await SigaaController.routes.concluir.value(req({ body: { code: "c", state: "s" } }), r);
        expect(mockSvc.concluir).toHaveBeenCalledWith("auth-ufrn", { code: "c", state: "s" });
        expect(r.code).toBe(200);
        expect(r.headers["Cache-Control"]).toBe("no-store");
    });

    it("exceção vira 500 genérico sem a mensagem", async () => {
        mockUser.mockResolvedValue({ id: "auth-ufrn" });
        mockSvc.iniciar.mockRejectedValue(new Error("segredo a@b.com"));
        const r = res();
        await SigaaController.routes.iniciar.value(req(), r);
        expect(r.code).toBe(500);
        expect(JSON.stringify(r.body)).not.toContain("segredo");
    });
});
