/**
 * Exclusão de conta (plano 2026-10-18 §8.1): serviço puro com Supabase falso.
 */
import {
    ContaExclusaoService,
    RPC_TIMEOUT_MS,
    STATEMENT_TIMEOUT_DB_MS,
    hashCurto,
    type ContaSupabase,
} from "../src/services/conta_exclusao.service";

const ID = "11111111-2222-4333-8444-555555555555";
const OUTRO = "99999999-2222-4333-8444-555555555555";
const PED = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
const PED2 = "aaaaaaaa-bbbb-4ccc-8ddd-ffffffffffff";
const EMAIL = "aluno@exemplo.com";
const TOKEN = "eyJhbGciOiJFUzI1NiJ9.eyJzdWIiOiJ4In0.assinaturaassinatura";
const NOW = Date.parse("2026-10-19T12:00:00Z");

type Res = { data: unknown; error: unknown };
type Handler = (args: any, n: number) => Res | Promise<Res>;

function montar(over: {
    rpc?: Record<string, Handler>;
    claims?: any;
    claimsErro?: boolean;
    signOutErro?: boolean;
    ban?: (n: number) => Res | Promise<Res>;
    unban?: (n: number) => Res | Promise<Res>;
    bannedUntil?: string | null;
    /** banned_until devolvido em cada getUserById, na ordem das chamadas (depois usa o padrão). */
    getUserSeq?: (string | null)[];
    deleteUser?: (n: number) => Res;
    list?: (n: number) => Res;
    remove?: () => Res;
    config?: any;
} = {}) {
    const calls: string[] = [];
    const logs: string[] = [];
    const counts: Record<string, number> = {};
    const bump = (k: string) => (counts[k] = (counts[k] ?? 0) + 1);
    let banido = false;
    const rpcDefaults: Record<string, Handler> = {
        exclusao_conta_resumo: () => ({ data: { bloqueio: null, contagens: { tentativas: 3 } }, error: null }),
        exclusao_conta_iniciar: () => ({ data: { codigo: "CRIADO", status: "iniciada" }, error: null }),
        excluir_dados_estudo_lote: () => ({ data: { restante: false }, error: null }),
        excluir_dados_da_conta: () => ({ data: {}, error: null }),
        exclusao_conta_marcar: () => ({ data: { mudou: true, status: "falhou_sem_efeito" }, error: null }),
        exclusao_conta_desbanido: () => ({ data: null, error: null }),
        exclusao_conta_login_removido: () => ({ data: null, error: null }),
        exclusao_conta_segunda_passagem: () => ({ data: null, error: null }),
        exclusao_conta_reivindicar: () => ({ data: [], error: null }),
        exclusao_conta_status: () => ({ data: null, error: null }),
    };
    const rpcH = { ...rpcDefaults, ...(over.rpc ?? {}) };
    const sb: ContaSupabase = {
        auth: {
            getClaims: async () => {
                calls.push("getClaims");
                if (over.claimsErro) return { data: null, error: { message: "x" } };
                return {
                    data: { claims: over.claims ?? { sub: ID, amr: [{ method: "password", timestamp: NOW / 1000 - 30 }] } },
                    error: null,
                };
            },
            admin: {
                signOut: async () => {
                    calls.push("signOut");
                    return { error: over.signOutErro ? { message: `falhou ${EMAIL}` } : null };
                },
                updateUserById: async (_id: string, a: { ban_duration: string }) => {
                    if (a.ban_duration === "none") {
                        calls.push("unban");
                        const r = over.unban ? await over.unban(bump("unban")) : { data: {}, error: null };
                        if (!r.error) banido = false;
                        return r as any;
                    }
                    calls.push("ban");
                    const r = over.ban ? await over.ban(bump("ban")) : { data: {}, error: null };
                    banido = true; // "erro mas aplicado"
                    return r as any;
                },
                getUserById: async () => {
                    calls.push("getUser");
                    const seq = over.getUserSeq?.[bump("getUser") - 1];
                    if (seq !== undefined) return { data: { user: { banned_until: seq } }, error: null };
                    const bu = over.bannedUntil !== undefined ? over.bannedUntil : banido ? "2999-01-01T00:00:00Z" : null;
                    return { data: { user: { banned_until: bu } }, error: null };
                },
                deleteUser: async () => {
                    calls.push("deleteUser");
                    return (over.deleteUser ? over.deleteUser(bump("deleteUser")) : { data: {}, error: null }) as any;
                },
            },
        },
        rpc: (fn: string, args: any = {}) => {
            calls.push(`rpc:${fn}`);
            const n = bump(`rpc:${fn}`);
            const h = rpcH[fn];
            const p = Promise.resolve(h ? h(args, n) : { data: null, error: { message: "sem handler" } });
            const b: any = {
                abortSignal: (s: AbortSignal) => {
                    b.signal = s;
                    return b;
                },
                then: (a: any, c: any) =>
                    new Promise<Res>((res, rej) => {
                        p.then(res, rej);
                        b.signal?.addEventListener?.("abort", () => rej(new Error("aborted")));
                    }).then(a, c),
            };
            (sb as any).lastRpc = b;
            return b;
        },
        storage: {
            from: () => ({
                list: async () => {
                    calls.push("storage:list");
                    return (over.list ? over.list(bump("list")) : { data: [], error: null }) as any;
                },
                remove: async () => {
                    calls.push("storage:remove");
                    return (over.remove ? over.remove() : { data: [], error: null }) as any;
                },
            }),
        },
    };
    const svc = new ContaExclusaoService({
        supabase: sb,
        log: { info: (m) => logs.push(m), warn: (m) => logs.push(m), error: (m) => logs.push(m) },
        now: () => NOW,
        sleep: async () => {},
        config: { enabled: true, ...(over.config ?? {}) },
    });
    return { svc, calls, logs, sb, counts };
}

const user = { id: ID, is_anonymous: false };
const corpo = (o: any = {}) => ({ pedido_id: PED, confirmacao: "EXCLUIR", user_id_esperado: ID, ...o });
const rpcs = (calls: string[]) => calls.filter((c) => c.startsWith("rpc:")).map((c) => c.slice(4));
const semEfeito = (calls: string[]) =>
    expect(calls.filter((c) => ["ban", "unban", "signOut", "deleteUser", "rpc:exclusao_conta_iniciar"].includes(c))).toEqual([]);

describe("passo 0 (sem efeito)", () => {
    it("401 sem token ou anônimo", async () => {
        const a = montar();
        expect((await a.svc.excluir("", user, corpo())).http).toBe(401);
        const b = montar();
        expect((await b.svc.excluir(TOKEN, { id: ID, is_anonymous: true }, corpo())).http).toBe(401);
        expect((await b.svc.excluir(TOKEN, null, corpo())).http).toBe(401);
        semEfeito(a.calls);
        semEfeito(b.calls);
    });

    it("401 REAUTENTICACAO com amr velho, sem chamada admin", async () => {
        const t = montar({ claims: { sub: ID, amr: [{ method: "password", timestamp: NOW / 1000 - 601 }] } });
        const r = await t.svc.excluir(TOKEN, user, corpo());
        expect(r).toEqual({ http: 401, body: { codigo: "REAUTENTICACAO_NECESSARIA" } });
        expect(t.calls).toEqual(["getClaims"]);
    });

    it("amr ausente ou getClaims com erro → 401", async () => {
        expect((await montar({ claims: { sub: ID } }).svc.excluir(TOKEN, user, corpo())).http).toBe(401);
        expect((await montar({ claimsErro: true }).svc.excluir(TOKEN, user, corpo())).http).toBe(401);
    });

    it("usa o MAIOR timestamp do amr", async () => {
        const t = montar({
            claims: { sub: ID, amr: [{ method: "password", timestamp: NOW / 1000 - 5000 }, { method: "otp", timestamp: NOW / 1000 - 10 }] },
        });
        expect((await t.svc.excluir(TOKEN, user, corpo())).http).toBe(200);
    });

    it("flag desligada → 503 EXCLUSAO_INDISPONIVEL, sem efeito", async () => {
        const t = montar({ config: { enabled: false } });
        expect(await t.svc.excluir(TOKEN, user, corpo())).toEqual({ http: 503, body: { codigo: "EXCLUSAO_INDISPONIVEL" } });
        semEfeito(t.calls);
    });

    it("confirmação ' excluir ' é aceita; outra é 400", async () => {
        expect((await montar().svc.excluir(TOKEN, user, corpo({ confirmacao: " excluir " }))).http).toBe(200);
        expect((await montar().svc.excluir(TOKEN, user, corpo({ confirmacao: "sim" }))).http).toBe(400);
    });

    it("pedido_id não-v4 → 400", async () => {
        for (const p of ["nao-uuid", "aaaaaaaa-bbbb-1ccc-8ddd-eeeeeeeeeeee", "aaaaaaaa-bbbb-4ccc-0ddd-eeeeeeeeeeee", undefined]) {
            const t = montar();
            expect((await t.svc.excluir(TOKEN, user, corpo({ pedido_id: p }))).http).toBe(400);
            semEfeito(t.calls);
        }
    });

    it("user_id_esperado ausente ou diferente → 409 CONTA_DIFERENTE sem chamar iniciar", async () => {
        for (const v of [undefined, OUTRO]) {
            const t = montar();
            const r = await t.svc.excluir(TOKEN, user, corpo({ user_id_esperado: v }));
            expect(r).toEqual({ http: 409, body: { codigo: "CONTA_DIFERENTE" } });
            expect(rpcs(t.calls)).not.toContain("exclusao_conta_iniciar");
            semEfeito(t.calls);
        }
    });

    it("banned_until futuro → 409 CONTA_BLOQUEADA sem efeito", async () => {
        const t = montar({ bannedUntil: "2999-01-01T00:00:00Z" });
        expect(await t.svc.excluir(TOKEN, user, corpo())).toEqual({ http: 409, body: { codigo: "CONTA_BLOQUEADA" } });
        semEfeito(t.calls);
    });

    it.each([
        ["CONTA_ADMIN", "CONTA_ADMIN"],
        ["CONTA_COM_AUTORIA_EDITORIAL", "CONTA_COM_AUTORIA_EDITORIAL"],
        ["EDITORIAL_AUTHOR_ERASURE_REQUIRES_MAINTAINER", "CONTA_COM_AUTORIA_EDITORIAL"],
        ["MODERATOR_ERASURE_REQUIRES_MAINTAINER", "CONTA_COM_AUTORIA_EDITORIAL"],
    ])("bloqueio %s → 409 %s sem efeito", async (cod, esperado) => {
        const t = montar({ rpc: { exclusao_conta_resumo: () => ({ data: { bloqueio: cod, contagens: {} }, error: null }) } });
        expect(await t.svc.excluir(TOKEN, user, corpo())).toEqual({ http: 409, body: { codigo: esperado } });
        semEfeito(t.calls);
    });

    it("resumo ESTUDOS_SEM_SUPORTE_A_EXCLUSAO → 503 EXCLUSAO_INDISPONIVEL antes de qualquer efeito", async () => {
        const t = montar({
            rpc: { exclusao_conta_resumo: () => ({ data: { bloqueio: "ESTUDOS_SEM_SUPORTE_A_EXCLUSAO" }, error: null }) },
        });
        expect(await t.svc.excluir(TOKEN, user, corpo())).toEqual({ http: 503, body: { codigo: "EXCLUSAO_INDISPONIVEL" } });
        semEfeito(t.calls);
        const g = await t.svc.resumo(user);
        expect(g.http).toBe(503);
    });

    it("GET resumo devolve bloqueio e só contagens numéricas", async () => {
        const t = montar({
            rpc: { exclusao_conta_resumo: () => ({ data: { bloqueio: "CONTA_ADMIN", contagens: { a: 2, b: "x" } }, error: null }) },
        });
        expect(await t.svc.resumo(user)).toEqual({ http: 200, body: { bloqueio: "CONTA_ADMIN", contagens: { a: 2 } } });
        expect((await t.svc.resumo(null)).http).toBe(401);
    });
});

describe("iniciar", () => {
    it("pedido de outro sujeito → 409 PEDIDO_INVALIDO", async () => {
        const t = montar({ rpc: { exclusao_conta_iniciar: () => ({ data: { codigo: "PEDIDO_INVALIDO" }, error: null }) } });
        expect(await t.svc.excluir(TOKEN, user, corpo())).toEqual({ http: 409, body: { codigo: "PEDIDO_INVALIDO" } });
        semEfeito(t.calls.filter((c) => c !== "rpc:exclusao_conta_iniciar"));
    });

    it("PEDIDO_ATIVO → 409 com o pedido_id ativo, sem signOut/ban", async () => {
        const t = montar({
            rpc: { exclusao_conta_iniciar: () => ({ data: { codigo: "PEDIDO_ATIVO", pedido_id: PED2, status: "apagando" }, error: null }) },
        });
        const r = await t.svc.excluir(TOKEN, user, corpo());
        expect(r).toEqual({ http: 409, body: { codigo: "PEDIDO_ATIVO", pedido_id: PED2, status: "em_andamento" } });
        expect(t.calls).not.toContain("signOut");
        expect(t.calls).not.toContain("ban");
    });

    it.each(["iniciada", "apagando", "dados_apagados", "arquivos_pendentes"])("mesmo pedido %s → 202 sem repetir passos", async (st) => {
        const t = montar({ rpc: { exclusao_conta_iniciar: () => ({ data: { codigo: "EXISTENTE", status: st }, error: null }) } });
        expect(await t.svc.excluir(TOKEN, user, corpo())).toEqual({ http: 202, body: { status: "em_andamento", protocolo: PED } });
        expect(t.calls).not.toContain("ban");
        expect(rpcs(t.calls)).not.toContain("excluir_dados_estudo_lote");
    });

    it.each(["concluida", "login_removido"])("mesmo pedido %s → 200 idêntico", async (st) => {
        const t = montar({ rpc: { exclusao_conta_iniciar: () => ({ data: { codigo: "EXISTENTE", status: st }, error: null }) } });
        expect(await t.svc.excluir(TOKEN, user, corpo())).toEqual({ http: 200, body: { status: "concluida", protocolo: PED } });
    });

    it("mesmo pedido falhou_sem_efeito → 409 PEDIDO_ENCERRADO; limite → 429", async () => {
        const a = montar({ rpc: { exclusao_conta_iniciar: () => ({ data: { codigo: "EXISTENTE", status: "falhou_sem_efeito" }, error: null }) } });
        expect((await a.svc.excluir(TOKEN, user, corpo())).body.codigo).toBe("PEDIDO_ENCERRADO");
        const b = montar({ rpc: { exclusao_conta_iniciar: () => ({ data: { codigo: "LIMITE" }, error: null }) } });
        expect((await b.svc.excluir(TOKEN, user, corpo())).http).toBe(429);
    });
});

describe("caminho feliz e ordem", () => {
    it("ordem exata: iniciar → signOut → ban → lotes → final → storage → deleteUser → login_removido", async () => {
        let l = 0;
        const t = montar({
            rpc: { excluir_dados_estudo_lote: () => ({ data: { restante: ++l < 3 }, error: null }) },
            list: (n) => ({ data: n === 1 ? [{ id: "x", name: "a.png" }] : [], error: null }),
        });
        const r = await t.svc.excluir(TOKEN, user, corpo());
        expect(r).toEqual({ http: 200, body: { status: "concluida", protocolo: PED } });
        const ord = t.calls.filter((c) => !["getClaims", "getUser", "rpc:exclusao_conta_resumo"].includes(c));
        expect(ord).toEqual([
            "rpc:exclusao_conta_iniciar",
            "signOut",
            "ban",
            "rpc:excluir_dados_estudo_lote",
            "rpc:excluir_dados_estudo_lote",
            "rpc:excluir_dados_estudo_lote",
            "rpc:excluir_dados_da_conta",
            "storage:list",
            "storage:remove",
            "storage:list",
            "deleteUser",
            "rpc:exclusao_conta_login_removido",
        ]);
    });

    it("signOut com erro → segue", async () => {
        const t = montar({ signOutErro: true });
        expect((await t.svc.excluir(TOKEN, user, corpo())).http).toBe(200);
        expect(t.calls).toContain("ban");
    });
});

describe("falha no ban", () => {
    const sembem = (calls: string[]) => {
        expect(calls).not.toContain("rpc:excluir_dados_estudo_lote");
        expect(calls).not.toContain("rpc:excluir_dados_da_conta");
    };

    it("ban com erro e unban OK → unban, marcar, desbanido, NADA_APAGADO, sem lotes nem final", async () => {
        const t = montar({ ban: () => ({ data: null, error: { message: "boom" } }) });
        const r = await t.svc.excluir(TOKEN, user, corpo());
        expect(r.http).toBe(500);
        expect(r.body.codigo).toBe("NADA_APAGADO");
        const i = t.calls.indexOf("unban");
        expect(i).toBeGreaterThan(t.calls.indexOf("ban"));
        expect(t.calls.indexOf("rpc:exclusao_conta_marcar")).toBeGreaterThan(i);
        expect(t.calls.indexOf("rpc:exclusao_conta_desbanido")).toBeGreaterThan(t.calls.indexOf("rpc:exclusao_conta_marcar"));
        sembem(t.calls);
    });

    it("ban com erro 'mas aplicado' e unban OK → usuário não fica banido", async () => {
        const t = montar({ ban: () => ({ data: null, error: { message: "5xx" } }) });
        await t.svc.excluir(TOKEN, user, corpo());
        const g = await (t.sb as any).auth.admin.getUserById(ID);
        expect(g.data.user.banned_until).toBeNull();
    });

    it("ban com erro e unban com erro → 500 sem código, nada marcado", async () => {
        const t = montar({
            ban: () => ({ data: null, error: { message: "boom" } }),
            unban: () => ({ data: null, error: { message: "boom2" } }),
        });
        const r = await t.svc.excluir(TOKEN, user, corpo());
        expect(r.http).toBe(500);
        expect(r.body.codigo).toBeUndefined();
        expect(t.calls).not.toContain("rpc:exclusao_conta_marcar");
        expect(t.calls).not.toContain("rpc:exclusao_conta_desbanido");
        sembem(t.calls);
    });
});

describe("ban tardio (a requisição de ban chega ao Auth depois do unban)", () => {
    const FUTURO = "2999-01-01T00:00:00Z";

    it("releitura mostra banido, segundo unban limpa → NADA_APAGADO e desbanido gravado", async () => {
        // getUserById: 1 = passo 0 (livre); 2 = após o 1º unban (ban tardio já aplicado); 3 = após o 2º unban
        const t = montar({
            ban: () => ({ data: null, error: { message: "timeout" } }),
            getUserSeq: [null, FUTURO, null],
        });
        const r = await t.svc.excluir(TOKEN, user, corpo());
        expect(r.body.codigo).toBe("NADA_APAGADO");
        expect(t.calls.filter((c) => c === "unban")).toHaveLength(2);
        expect(t.calls).toContain("rpc:exclusao_conta_desbanido");
    });

    it("segue banido após o 2º unban → 500 sem código, desbanido NÃO gravado (a reconciliação refaz)", async () => {
        const t = montar({
            ban: () => ({ data: null, error: { message: "timeout" } }),
            getUserSeq: [null, FUTURO, FUTURO],
        });
        const r = await t.svc.excluir(TOKEN, user, corpo());
        expect(r.http).toBe(500);
        expect(r.body.codigo).toBeUndefined();
        expect(t.calls.filter((c) => c === "unban")).toHaveLength(2);
        expect(t.calls).not.toContain("rpc:exclusao_conta_desbanido");
        expect(t.calls).not.toContain("rpc:exclusao_conta_marcar");
    });

    it("caminho encerrarSemEfeito (marcar mudou) também confere o ban antes de gravar desbanido", async () => {
        const t = montar({
            rpc: { excluir_dados_estudo_lote: () => ({ data: null, error: { message: "lote" } }) },
            getUserSeq: [null, FUTURO, FUTURO],
        });
        const r = await t.svc.excluir(TOKEN, user, corpo());
        expect(r.body.codigo).toBeUndefined();
        expect(t.calls).not.toContain("rpc:exclusao_conta_desbanido");
    });

    it("a linha falhou_sem_efeito sem desbanido_em continua na fila da reconciliação (status: em_andamento)", async () => {
        const t = montar({ rpc: { exclusao_conta_status: () => ({ data: { status: "falhou_sem_efeito", desbanido_em: null }, error: null }) } });
        expect((await t.svc.statusPedido(PED)).body).toEqual({ status: "em_andamento" });
    });
});

describe("migração ausente (PGRST202)", () => {
    const ausente = { code: "PGRST202", message: "Could not find the function public.exclusao_conta_resumo" };

    it("resumo → 503 EXCLUSAO_INDISPONIVEL", async () => {
        const t = montar({ rpc: { exclusao_conta_resumo: () => ({ data: null, error: ausente }) } });
        expect(await t.svc.resumo(user)).toEqual({ http: 503, body: { codigo: "EXCLUSAO_INDISPONIVEL" } });
    });

    it("excluir → 503 EXCLUSAO_INDISPONIVEL antes de qualquer efeito", async () => {
        const t = montar({ rpc: { exclusao_conta_resumo: () => ({ data: null, error: ausente }) } });
        expect(await t.svc.excluir(TOKEN, user, corpo())).toEqual({ http: 503, body: { codigo: "EXCLUSAO_INDISPONIVEL" } });
        semEfeito(t.calls);
    });

    it("outro erro de RPC segue 500 genérico", async () => {
        const t = montar({ rpc: { exclusao_conta_resumo: () => ({ data: null, error: { message: "boom" } }) } });
        expect((await t.svc.resumo(user)).http).toBe(500);
    });
});

describe("falha de RPC/lote (marcar primeiro)", () => {
    it("lote com erro e marcar mudou=true → marcar, unban, desbanido, NADA_APAGADO", async () => {
        const t = montar({ rpc: { excluir_dados_estudo_lote: () => ({ data: null, error: { message: "57014" } }) } });
        const r = await t.svc.excluir(TOKEN, user, corpo());
        expect(r.body.codigo).toBe("NADA_APAGADO");
        const ix = (c: string) => t.calls.indexOf(c);
        expect(ix("rpc:exclusao_conta_marcar")).toBeGreaterThan(ix("rpc:excluir_dados_estudo_lote"));
        expect(ix("unban")).toBeGreaterThan(ix("rpc:exclusao_conta_marcar"));
        expect(ix("rpc:exclusao_conta_desbanido")).toBeGreaterThan(ix("unban"));
    });

    it("RPC final com erro e mudou=true → mesmo desfecho", async () => {
        const t = montar({ rpc: { excluir_dados_da_conta: () => ({ data: null, error: { message: "timeout" } }) } });
        const r = await t.svc.excluir(TOKEN, user, corpo());
        expect(r.body.codigo).toBe("NADA_APAGADO");
        expect(t.calls.indexOf("rpc:exclusao_conta_marcar")).toBeLessThan(t.calls.indexOf("unban"));
    });

    it.each(["apagando", "dados_apagados"])("marcar mudou=false/%s → segue sem unban", async (st) => {
        let l = 0;
        const t = montar({
            rpc: {
                excluir_dados_estudo_lote: () => (++l === 1 ? { data: null, error: { message: "perdida" } } : { data: { restante: false }, error: null }),
                exclusao_conta_marcar: () => ({ data: { mudou: false, status: st }, error: null }),
            },
        });
        const r = await t.svc.excluir(TOKEN, user, corpo());
        expect(r.http).toBe(200);
        expect(t.calls).not.toContain("unban");
    });

    it("final perdida mas commitada (dados_apagados) → vai ao Storage, sem unban", async () => {
        const t = montar({
            rpc: {
                excluir_dados_da_conta: () => ({ data: null, error: { message: "perdida" } }),
                exclusao_conta_marcar: () => ({ data: { mudou: false, status: "dados_apagados" }, error: null }),
            },
        });
        expect((await t.svc.excluir(TOKEN, user, corpo())).http).toBe(200);
        expect(t.calls).not.toContain("unban");
        expect(t.calls).toContain("deleteUser");
    });

    it("marcar mudou=false/falhou_sem_efeito → unban idempotente e NADA_APAGADO", async () => {
        const t = montar({
            rpc: {
                excluir_dados_estudo_lote: () => ({ data: null, error: { message: "x" } }),
                exclusao_conta_marcar: () => ({ data: { mudou: false, status: "falhou_sem_efeito" }, error: null }),
            },
        });
        const r = await t.svc.excluir(TOKEN, user, corpo());
        expect(r.body.codigo).toBe("NADA_APAGADO");
        expect(t.calls).toContain("unban");
    });

    it("unban falha depois de marcar → 500 sem código; status consultado = em_andamento", async () => {
        const t = montar({
            rpc: {
                excluir_dados_estudo_lote: () => ({ data: null, error: { message: "x" } }),
                exclusao_conta_status: () => ({ data: "falhou_sem_efeito", error: null }),
            },
            unban: () => ({ data: null, error: { message: "nope" } }),
        });
        const r = await t.svc.excluir(TOKEN, user, corpo());
        expect(r.http).toBe(500);
        expect(r.body.codigo).toBeUndefined();
        expect(t.calls).not.toContain("rpc:exclusao_conta_desbanido");
        // o registro tem desbanido_em nulo: a RPC de status devolve objeto com a regra
        const t2 = montar({ rpc: { exclusao_conta_status: () => ({ data: { status: "falhou_sem_efeito", desbanido_em: null }, error: null }) } });
        expect((await t2.svc.statusPedido(PED)).body).toEqual({ status: "em_andamento" });
    });

    it("a própria marcar falha → 500 sem código", async () => {
        const t = montar({
            rpc: {
                excluir_dados_estudo_lote: () => ({ data: null, error: { message: "x" } }),
                exclusao_conta_marcar: () => ({ data: null, error: { message: "y" } }),
            },
        });
        const r = await t.svc.excluir(TOKEN, user, corpo());
        expect(r.http).toBe(500);
        expect(r.body.codigo).toBeUndefined();
        expect(t.calls).not.toContain("unban");
    });
});

describe("timeout e lotes", () => {
    it("timeout do fetch das RPCs = 20 s, acima do statement_timeout do banco", () => {
        expect(RPC_TIMEOUT_MS).toBe(20_000);
        expect(RPC_TIMEOUT_MS).toBeGreaterThan(STATEMENT_TIMEOUT_DB_MS);
    });

    it("RPC que não responde é abortada aos 20 s e vira erro", async () => {
        jest.useFakeTimers();
        try {
            const t = montar({ rpc: { exclusao_conta_resumo: () => new Promise(() => {}) } });
            const p = t.svc.resumo(user);
            await jest.advanceTimersByTimeAsync(RPC_TIMEOUT_MS + 10);
            expect((await p).http).toBe(500);
        } finally {
            jest.useRealTimers();
        }
    });

    it("para em restante=false", async () => {
        let l = 0;
        const t = montar({ rpc: { excluir_dados_estudo_lote: () => ({ data: { restante: ++l < 2 }, error: null }) } });
        await t.svc.excluir(TOKEN, user, corpo());
        expect(t.counts["rpc:excluir_dados_estudo_lote"]).toBe(2);
    });

    it("passa de EXCLUSAO_MAX_LOTES → 202, sem RPC final", async () => {
        const t = montar({
            config: { maxLotes: 3 },
            rpc: { excluir_dados_estudo_lote: () => ({ data: { restante: true }, error: null }) },
        });
        expect(await t.svc.excluir(TOKEN, user, corpo())).toEqual({ http: 202, body: { status: "em_andamento", protocolo: PED } });
        expect(t.counts["rpc:excluir_dados_estudo_lote"]).toBe(3);
        expect(t.calls).not.toContain("rpc:excluir_dados_da_conta");
        expect(t.calls).not.toContain("unban");
    });
});

describe("Storage e deleteUser", () => {
    it("Storage com erro → 202, sem deleteUser", async () => {
        const t = montar({ list: () => ({ data: null, error: { message: "s3 off" } }) });
        expect((await t.svc.excluir(TOKEN, user, corpo())).http).toBe(202);
        expect(t.calls).not.toContain("deleteUser");
        expect(t.calls).not.toContain("rpc:exclusao_conta_login_removido");
    });

    it("Storage paginado: remove até esvaziar", async () => {
        const t = montar({
            list: (n) => ({ data: n <= 2 ? [{ id: `i${n}`, name: `f${n}` }] : [], error: null }),
        });
        expect((await t.svc.excluir(TOKEN, user, corpo())).http).toBe(200);
        expect(t.calls.filter((c) => c === "storage:remove")).toHaveLength(2);
    });

    it("deleteUser falha 3 vezes → 202", async () => {
        const t = montar({ deleteUser: () => ({ data: null, error: { message: "boom" } }) });
        expect((await t.svc.excluir(TOKEN, user, corpo())).http).toBe(202);
        expect(t.calls.filter((c) => c === "deleteUser")).toHaveLength(3);
        expect(t.calls).not.toContain("rpc:exclusao_conta_login_removido");
    });

    it("'user not found' = sucesso", async () => {
        const t = montar({ deleteUser: () => ({ data: null, error: { message: "User not found", status: 404 } }) });
        expect((await t.svc.excluir(TOKEN, user, corpo())).http).toBe(200);
    });

    it("erro de FK → reexecuta a RPC final uma vez e tenta de novo", async () => {
        const t = montar({
            deleteUser: (n) => (n === 1 ? { data: null, error: { message: "violates foreign key constraint" } } : { data: {}, error: null }),
        });
        expect((await t.svc.excluir(TOKEN, user, corpo())).http).toBe(200);
        expect(t.counts["rpc:excluir_dados_da_conta"]).toBe(2);
    });

    it("deadlock transitório conta como tentativa e depois passa", async () => {
        const t = montar({
            deleteUser: (n) => (n < 3 ? { data: null, error: { message: "deadlock detected", code: "40P01" } } : { data: {}, error: null }),
        });
        expect((await t.svc.excluir(TOKEN, user, corpo())).http).toBe(200);
        expect(t.counts["rpc:excluir_dados_da_conta"]).toBe(1);
    });
});

describe("reconciliação", () => {
    const antigo = new Date(NOW - 10 * 60_000).toISOString();
    const linha = (o: any) => ({ pedido_id: PED, auth_id_pendente: ID, solicitado_em: antigo, ...o });
    const rec = (rows: any[], extra: any = {}) =>
        montar({ ...extra, rpc: { exclusao_conta_reivindicar: () => ({ data: rows, error: null }), ...(extra.rpc ?? {}) } });

    it("iniciada > 2 min: marcar, unban, desbanido", async () => {
        const t = rec([linha({ status: "iniciada" })]);
        const r = await t.svc.reconciliar();
        expect(r.resolvidos).toBe(1);
        const ix = (c: string) => t.calls.indexOf(c);
        expect(ix("rpc:exclusao_conta_marcar")).toBeLessThan(ix("unban"));
        expect(ix("unban")).toBeLessThan(ix("rpc:exclusao_conta_desbanido"));
    });

    it("iniciada recente é ignorada", async () => {
        const t = rec([linha({ status: "iniciada", solicitado_em: new Date(NOW - 30_000).toISOString() })]);
        await t.svc.reconciliar();
        expect(t.calls).not.toContain("rpc:exclusao_conta_marcar");
    });

    it("iniciada cuja marcar acha 'apagando' continua os lotes e nunca faz unban", async () => {
        const t = rec([linha({ status: "iniciada" })], { rpc: { exclusao_conta_marcar: () => ({ data: { mudou: false, status: "apagando" }, error: null }) } });
        await t.svc.reconciliar();
        expect(t.calls).toContain("rpc:excluir_dados_estudo_lote");
        expect(t.calls).not.toContain("unban");
    });

    it("falhou_sem_efeito sem desbanido_em e banned_until futuro → unban", async () => {
        const t = rec([linha({ status: "falhou_sem_efeito", desbanido_em: null })], {
            getUserSeq: ["2999-01-01T00:00:00Z", null],
        });
        await t.svc.reconciliar();
        expect(t.calls).toContain("unban");
        expect(t.calls).toContain("rpc:exclusao_conta_desbanido");
    });

    it("falhou_sem_efeito sem desbanido_em e ban tardio persistente: não grava desbanido (a varredura repete)", async () => {
        const t = rec([linha({ status: "falhou_sem_efeito", desbanido_em: null })], { bannedUntil: "2999-01-01T00:00:00Z" });
        const r = await t.svc.reconciliar();
        expect(r.resolvidos).toBe(0);
        expect(t.calls).not.toContain("rpc:exclusao_conta_desbanido");
    });

    it("falhou_sem_efeito com usuário já sem ban: só grava desbanido", async () => {
        const t = rec([linha({ status: "falhou_sem_efeito" })], { bannedUntil: null });
        await t.svc.reconciliar();
        expect(t.calls).not.toContain("unban");
        expect(t.calls).toContain("rpc:exclusao_conta_desbanido");
    });

    it("apagando > 2 min: lotes, final, passos 5–7, nunca unban", async () => {
        const t = rec([linha({ status: "apagando", apagando_em: antigo })]);
        const r = await t.svc.reconciliar();
        expect(r.resolvidos).toBe(1);
        expect(t.calls).toEqual(expect.arrayContaining(["rpc:excluir_dados_estudo_lote", "rpc:excluir_dados_da_conta", "deleteUser", "rpc:exclusao_conta_login_removido"]));
        expect(t.calls).not.toContain("unban");
    });

    it("apagando com lote falhando no job: adia, sem marcar nem unban", async () => {
        const t = rec([linha({ status: "apagando" })], { rpc: { excluir_dados_estudo_lote: () => ({ data: null, error: { message: "x" } }) } });
        const r = await t.svc.reconciliar();
        expect(r.adiados).toBe(1);
        expect(t.calls).not.toContain("rpc:exclusao_conta_marcar");
        expect(t.calls).not.toContain("unban");
    });

    it.each(["dados_apagados", "arquivos_pendentes"])("%s → passos 5–7", async (st) => {
        const t = rec([linha({ status: st, dados_apagados_em: antigo })]);
        await t.svc.reconciliar();
        expect(t.calls).toEqual(expect.arrayContaining(["storage:list", "deleteUser", "rpc:exclusao_conta_login_removido"]));
        expect(t.calls).not.toContain("rpc:excluir_dados_da_conta");
    });

    it("2ª passagem só depois de JWT_EXPIRY + 10 min", async () => {
        const cedo = rec([linha({ status: "login_removido", auth_apagado_em: new Date(NOW - 3600_000).toISOString() })]);
        await cedo.svc.reconciliar();
        expect(cedo.calls).not.toContain("rpc:exclusao_conta_segunda_passagem");
        const tarde = rec([linha({ status: "login_removido", auth_apagado_em: new Date(NOW - 3600_000 - 11 * 60_000).toISOString() })]);
        await tarde.svc.reconciliar();
        expect(tarde.calls).toContain("rpc:exclusao_conta_segunda_passagem");
        const curto = rec([linha({ status: "login_removido", auth_apagado_em: new Date(NOW - 12 * 60_000).toISOString() })], { config: { jwtExpiryS: 60 } });
        await curto.svc.reconciliar();
        expect(curto.calls).toContain("rpc:exclusao_conta_segunda_passagem");
    });

    it("alerta após 24 h pendente, só com pedido_id e hash curto", async () => {
        const t = rec([linha({ status: "apagando", solicitado_em: new Date(NOW - 25 * 3600_000).toISOString() })], {
            rpc: { excluir_dados_estudo_lote: () => ({ data: null, error: { message: "x" } }) },
        });
        await t.svc.reconciliar();
        const a = t.logs.find((l) => l.includes("ALERTA"));
        expect(a).toContain(PED);
        expect(a).toContain(hashCurto(ID));
        expect(a).not.toContain(ID);
    });

    it("funções SQL ausentes → indisponivel, sem lançar", async () => {
        const t = montar({ rpc: { exclusao_conta_reivindicar: () => ({ data: null, error: { code: "PGRST202", message: "Could not find the function" } }) } });
        expect((await t.svc.reconciliar()).indisponivel).toBe(true);
    });

    it("lease: duas instâncias não pegam o mesmo pedido", async () => {
        const fila = [linha({ status: "falhou_sem_efeito" })];
        const claim: Handler = () => ({ data: fila.splice(0), error: null });
        const a = montar({ rpc: { exclusao_conta_reivindicar: claim }, bannedUntil: null });
        const b = montar({ rpc: { exclusao_conta_reivindicar: claim }, bannedUntil: null });
        const [ra, rb] = [await a.svc.reconciliar(), await b.svc.reconciliar()];
        expect(ra.reivindicados + rb.reivindicados).toBe(1);
    });
});

describe("status", () => {
    const st = (v: unknown) => montar({ rpc: { exclusao_conta_status: () => ({ data: v, error: null }) } }).svc.statusPedido(PED);

    it("404 uniforme para id inválido ou desconhecido", async () => {
        const t = montar();
        const a = await t.svc.statusPedido("lixo");
        const b = await t.svc.statusPedido(PED);
        expect(a).toEqual({ http: 404, body: { codigo: "PEDIDO_DESCONHECIDO" } });
        expect(b).toEqual(a);
        expect(t.counts["rpc:exclusao_conta_status"]).toBe(1);
    });

    it.each([
        ["iniciada", "em_andamento"],
        ["apagando", "em_andamento"],
        ["dados_apagados", "em_andamento"],
        ["arquivos_pendentes", "em_andamento"],
        ["login_removido", "concluida"],
        ["concluida", "concluida"],
        ["falhou_sem_efeito", "falhou_sem_efeito"],
    ])("%s → %s", async (i, p) => {
        expect((await st(i)).body).toEqual({ status: p });
    });

    it("falhou_sem_efeito sem desbanido_em → em_andamento; com → falhou_sem_efeito", async () => {
        expect((await st({ status: "falhou_sem_efeito", desbanido_em: null })).body).toEqual({ status: "em_andamento" });
        expect((await st({ status: "falhou_sem_efeito", desbanido_em: "2026-10-19T00:00:00Z" })).body).toEqual({ status: "falhou_sem_efeito" });
    });
});

describe("logs", () => {
    it("nunca contêm email, token nem id da conta", async () => {
        const t = montar({
            signOutErro: true,
            ban: () => ({ data: null, error: { message: `ban ${EMAIL} ${ID} ${TOKEN}` } }),
        });
        await t.svc.excluir(TOKEN, user, corpo());
        const d = montar({ deleteUser: () => ({ data: null, error: { message: `x ${EMAIL} ${ID}` } }) });
        await d.svc.excluir(TOKEN, user, corpo());
        const todos = [...t.logs, ...d.logs].join("\n");
        expect(todos.length).toBeGreaterThan(0);
        expect(todos).not.toContain(EMAIL);
        expect(todos).not.toContain(ID);
        expect(todos).not.toContain(TOKEN);
        expect(todos).toContain(PED);
        expect(todos).toContain(hashCurto(ID));
    });
});
