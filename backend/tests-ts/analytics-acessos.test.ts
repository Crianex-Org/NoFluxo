/**
 * Analytics de uso (#353): validação da rota, hash do usuário por dia e o
 * fluxo de registro (sem banco — a RPC é testada no PGlite).
 */
import {
    CacheTokenUsuario,
    DependenciasAcesso,
    diaBrasilia,
    hashUsuarioDia,
    pareceJwt,
    registrarAcesso,
    tokenDoHeader,
    validarRotaAnalytics,
    statusIndicaTokenInvalido,
} from "../src/services/analytics/acessos";

// Tokens com formato de JWT (três partes base64url).
const VALIDO = "aaa.bbb.valido";
const EXPIRADO = "aaa.bbb.expirado";

describe("pareceJwt", () => {
    it("só aceita três partes base64url de tamanho razoável", () => {
        expect(pareceJwt(VALIDO)).toBe(true);
        expect(pareceJwt("lixo")).toBe(false);
        expect(pareceJwt("a.b")).toBe(false);
        expect(pareceJwt("a.b.c d")).toBe(false);
        expect(pareceJwt("a.b." + "c".repeat(5000))).toBe(false);
    });
});

describe("validarRotaAnalytics", () => {
    it("aceita o padrão de rota normalizado", () => {
        expect(validarRotaAnalytics("/meu-fluxograma/:courseName")).toBe("/meu-fluxograma/:courseName");
        expect(validarRotaAnalytics("/")).toBe("/");
        expect(validarRotaAnalytics("/planejamento/grade/")).toBe("/planejamento/grade");
    });

    it("rota bem formada mas desconhecida vira /outros (endpoint é público)", () => {
        expect(validarRotaAnalytics("/a1")).toBe("/outros");
        expect(validarRotaAnalytics("/meu-fluxograma/:outro")).toBe("/outros");
        expect(validarRotaAnalytics("/admin/dashboard")).toBe("/outros");
    });

    it("rejeita o que pode carregar dado pessoal ou lixo", () => {
        for (const ruim of [
            "/perfil?email=a@b.com",
            "/x#token",
            "https://evil.com/",
            "sem-barra",
            "/a b",
            "//dupla",
            "/" + "a".repeat(90),
            42,
            null,
            undefined,
            { rota: "/" },
        ]) {
            expect(validarRotaAnalytics(ruim)).toBe("/outros");
        }
    });
});

describe("statusIndicaTokenInvalido", () => {
    it("4xx é token inválido, mas 429 (limite do Auth) e 5xx são transitórios", () => {
        expect(statusIndicaTokenInvalido(401)).toBe(true);
        expect(statusIndicaTokenInvalido(403)).toBe(true);
        expect(statusIndicaTokenInvalido(429)).toBe(false);
        expect(statusIndicaTokenInvalido(500)).toBe(false);
        expect(statusIndicaTokenInvalido(0)).toBe(false);
    });
});

describe("diaBrasilia", () => {
    it("usa o fuso de Brasília, não UTC", () => {
        // 02:00 UTC de 18/11 ainda é 17/11 em Brasília (UTC-3)
        expect(diaBrasilia(new Date("2026-11-18T02:00:00Z"))).toBe("2026-11-17");
        expect(diaBrasilia(new Date("2026-11-18T03:00:00Z"))).toBe("2026-11-18");
    });
});

describe("hashUsuarioDia", () => {
    it("é estável no dia, muda entre dias e depende do segredo", () => {
        const a = hashUsuarioDia("u1", "2026-11-17", "s");
        expect(a).toMatch(/^[0-9a-f]{64}$/);
        expect(hashUsuarioDia("u1", "2026-11-17", "s")).toBe(a);
        expect(hashUsuarioDia("u1", "2026-11-18", "s")).not.toBe(a);
        expect(hashUsuarioDia("u2", "2026-11-17", "s")).not.toBe(a);
        expect(hashUsuarioDia("u1", "2026-11-17", "outro")).not.toBe(a);
        expect(a).not.toContain("u1");
    });
});

describe("tokenDoHeader", () => {
    it("extrai o Bearer", () => {
        expect(tokenDoHeader("Bearer abc")).toBe("abc");
        expect(tokenDoHeader("abc")).toBe("abc");
        expect(tokenDoHeader("Bearer ")).toBeNull();
        expect(tokenDoHeader(undefined)).toBeNull();
        expect(tokenDoHeader(["Bearer a"])).toBeNull();
    });
});

describe("CacheTokenUsuario", () => {
    it("expira e respeita o tamanho máximo", () => {
        const c = new CacheTokenUsuario(1000, 2);
        c.set("t1", "u1", 0);
        expect(c.get("t1", 999)).toBe("u1");
        expect(c.get("t1", 1000)).toBeUndefined();
        c.set("a", "1", 0);
        c.set("b", null, 0);
        c.set("c", "3", 0);
        expect(c.get("a", 1)).toBeUndefined();
        expect(c.get("b", 1)).toBeNull();
        expect(c.get("c", 1)).toBe("3");
    });
});

function deps(over: Partial<DependenciasAcesso> = {}) {
    const gravacoes: [string, string | null][] = [];
    const dias: string[] = [];
    const resolverUsuario = jest.fn(async (token: string) => (token === VALIDO ? "user-1" : null));
    const d: DependenciasAcesso = {
        resolverUsuario,
        gravar: async (rota, hash, dia) => {
            gravacoes.push([rota, hash]);
            dias.push(dia);
        },
        cache: new CacheTokenUsuario(),
        segredo: "segredo",
        agora: () => new Date("2026-11-17T15:00:00Z"),
        ...over,
    };
    return { d, gravacoes, dias, resolverUsuario };
}

describe("registrarAcesso", () => {
    it("logado: conta a rota e o hash do dia, gravando no mesmo dia do hash", async () => {
        const { d, gravacoes, dias } = deps();
        const r = await registrarAcesso("/perfil", VALIDO, d);
        expect(r).toEqual({ rota: "/perfil", contouUsuario: true });
        expect(gravacoes).toEqual([["/perfil", hashUsuarioDia("user-1", "2026-11-17", "segredo")]]);
        expect(dias).toEqual(["2026-11-17"]);
    });

    it("token sem formato de JWT nem vai ao Supabase", async () => {
        const { d, gravacoes, resolverUsuario } = deps();
        await registrarAcesso("/perfil", "lixo-aleatorio", d);
        expect(resolverUsuario).not.toHaveBeenCalled();
        expect(gravacoes).toEqual([["/perfil", null]]);
    });

    it("falha transitória não vai para o cache: a próxima navegação tenta de novo", async () => {
        let chamadas = 0;
        const { d, gravacoes } = deps({
            resolverUsuario: async () => {
                chamadas += 1;
                if (chamadas === 1) throw new Error("503");
                return "user-1";
            },
        });
        await registrarAcesso("/a", VALIDO, d);
        await registrarAcesso("/b", VALIDO, d);
        expect(chamadas).toBe(2);
        expect(gravacoes[0][1]).toBeNull();
        expect(gravacoes[1][1]).toBe(hashUsuarioDia("user-1", "2026-11-17", "segredo"));
    });

    it("navegações simultâneas com o mesmo token validam uma vez só", async () => {
        const { d, resolverUsuario } = deps();
        await Promise.all([1, 2, 3, 4].map((i) => registrarAcesso(`/r${i}`, VALIDO, d)));
        expect(resolverUsuario).toHaveBeenCalledTimes(1);
    });

    it("anônimo ou token inválido: só a rota", async () => {
        const { d, gravacoes } = deps();
        await registrarAcesso("/", null, d);
        await registrarAcesso("/", EXPIRADO, d);
        expect(gravacoes).toEqual([
            ["/", null],
            ["/", null],
        ]);
    });

    it("sem segredo não valida o token nem conta no DAU", async () => {
        const { d, gravacoes, resolverUsuario } = deps({ segredo: null });
        await registrarAcesso("/perfil", VALIDO, d);
        expect(resolverUsuario).not.toHaveBeenCalled();
        expect(gravacoes).toEqual([["/perfil", null]]);
    });

    it("valida cada token no Supabase uma vez só (cache)", async () => {
        const { d, resolverUsuario } = deps();
        await registrarAcesso("/a", VALIDO, d);
        await registrarAcesso("/b", VALIDO, d);
        await registrarAcesso("/c", EXPIRADO, d);
        await registrarAcesso("/d", EXPIRADO, d);
        expect(resolverUsuario).toHaveBeenCalledTimes(2);
    });

    it("falha do Supabase ao validar não impede contar a rota", async () => {
        const { d, gravacoes } = deps({
            resolverUsuario: async () => {
                throw new Error("rede");
            },
        });
        await registrarAcesso("/perfil", VALIDO, d);
        expect(gravacoes).toEqual([["/perfil", null]]);
    });

    it("rota inválida vira /outros", async () => {
        const { d, gravacoes } = deps();
        await registrarAcesso("/perfil?x=1", null, d);
        expect(gravacoes).toEqual([["/outros", null]]);
    });
});
