import {
    MAX_CENARIOS,
    periodoAnterior,
    periodosParaApagar,
    periodoValido,
    validarEstadoGrade,
} from "../src/services/grade/grade_estado.service";

const cenario = (id: string, extra: Record<string, unknown> = {}) => ({
    id,
    nome: `Grade ${id}`,
    selecao: { FGA0060: 10, ifd0171: 20 },
    origem: "usuario",
    ...extra,
});

describe("validarEstadoGrade", () => {
    it("normaliza códigos, aplica padrões e escolhe o ativo existente", () => {
        const r = validarEstadoGrade({ grades: [cenario("a")], activeId: "inexistente", pool: ["fga0060"] });
        expect(r.ok).toBe(true);
        if (!r.ok) return;
        expect(r.estado.grades[0].selecao).toEqual({ FGA0060: 10, IFD0171: 20 });
        expect(r.estado.activeId).toBe("a");
        expect(r.estado.pool).toEqual(["FGA0060"]);
        expect(r.estado.turnos).toEqual(["M", "T", "N"]);
        expect(r.estado.incluirCursando).toBe(true);
    });

    it(`recusa mais de ${MAX_CENARIOS} cenários`, () => {
        const grades = Array.from({ length: MAX_CENARIOS + 1 }, (_, i) => cenario(String(i)));
        const r = validarEstadoGrade({ grades });
        expect(r.ok).toBe(false);
    });

    it("aceita exatamente o limite", () => {
        const grades = Array.from({ length: MAX_CENARIOS }, (_, i) => cenario(String(i)));
        expect(validarEstadoGrade({ grades }).ok).toBe(true);
    });

    it("recusa id duplicado, turma inválida e origem desconhecida vira 'usuario'", () => {
        expect(validarEstadoGrade({ grades: [cenario("a"), cenario("a")] }).ok).toBe(false);
        expect(validarEstadoGrade({ grades: [cenario("a", { selecao: { FGA0060: -1 } })] }).ok).toBe(false);
        expect(validarEstadoGrade({ grades: [cenario("a", { selecao: { "DROP TABLE": 1 } })] }).ok).toBe(false);
        const r = validarEstadoGrade({ grades: [cenario("a", { origem: "hacker" })] });
        expect(r.ok && r.estado.grades[0].origem).toBe("usuario");
    });

    it("limita o tamanho do estado (413)", () => {
        const selecao: Record<string, number> = {};
        for (let i = 0; i < 400; i++) selecao[`AAA${String(i).padStart(4, "0")}`] = 100000 + i;
        const grades = Array.from({ length: MAX_CENARIOS }, (_, i) => ({ ...cenario(String(i)), selecao }));
        const r = validarEstadoGrade({ grades });
        expect(r.ok).toBe(false);
        if (!r.ok) expect(r.status).toBe(413);
    });

    it("recusa lixo no topo", () => {
        expect(validarEstadoGrade(null).ok).toBe(false);
        expect(validarEstadoGrade({ grades: "x" }).ok).toBe(false);
    });
});

describe("períodos", () => {
    it("valida o formato", () => {
        expect(periodoValido("2026.1")).toBe(true);
        expect(periodoValido("2026-1")).toBe(false);
        expect(periodoValido(null)).toBe(false);
    });

    it("calcula o anterior", () => {
        expect(periodoAnterior("2026.2")).toBe("2026.1");
        expect(periodoAnterior("2026.1")).toBe("2025.2");
    });

    it("só marca como vencido o que passou de atual + anterior", () => {
        const lista = ["2025.1", "2025.2", "2026.1", "2026.2", "2027.1"];
        expect(periodosParaApagar(lista, "2026.2")).toEqual(["2025.1", "2025.2"]);
        // Nunca marca período futuro nem o atual.
        expect(periodosParaApagar(["2026.2", "2027.1"], "2026.2")).toEqual([]);
    });
});

describe("compatibilidade: removidas → dispensadas", () => {
    it("aceita o nome antigo (linhas já gravadas e clientes em cache) e devolve o novo", () => {
        const r = validarEstadoGrade({ grades: [cenario("a")], removidas: ["fga0060"] });
        expect(r.ok && r.estado.dispensadas).toEqual(["FGA0060"]);
        expect(r.ok && (r.estado as any).removidas).toBeUndefined();
    });

    it("o nome novo vale quando os dois vêm juntos", () => {
        const r = validarEstadoGrade({ grades: [cenario("a")], dispensadas: ["MAT0025"], removidas: ["FGA0060"] });
        expect(r.ok && r.estado.dispensadas).toEqual(["MAT0025"]);
    });
});

// ---------------------------------------------------------------------------
// Caixa-branca: MC/DC das decisões compostas e cobertura das demais decisões
// (L = linha de grade_estado.service.ts). Cada `it` de MC/DC reúne as linhas
// da tabela-verdade da decisão.
// ---------------------------------------------------------------------------
const erro = (r: ReturnType<typeof validarEstadoGrade>) => (r.ok ? null : r.erro);
const lista = (n: number) => Array.from({ length: n }, (_, i) => `A${String(i).padStart(5, "0")}`);

describe("MC/DC — decisões compostas", () => {
    // D1 (L41): typeof v === "object" && v !== null && !Array.isArray(v)
    it("recusa estado que não é objeto: texto, null e array", () => {
        expect(erro(validarEstadoGrade("x"))).toBe("estado inválido"); // C1 falsa
        expect(erro(validarEstadoGrade(null))).toBe("estado inválido"); // C2 falsa
        expect(erro(validarEstadoGrade([]))).toBe("estado inválido"); // C3 falsa
        expect(validarEstadoGrade({ grades: [] }).ok).toBe(true); // todas verdadeiras
    });

    // D2 (L45): !Array.isArray(v) || v.length > max; itens: L48, L50, L51
    it("lista de matérias: recusa objeto, mais de 200 itens e item inválido; remove duplicados", () => {
        // C1: objeto não iterável. Com uma string ("x") o mutante sem C1 sobreviveria: a string
        // seria percorrida caractere a caractere e recusada depois pelo regex.
        expect(erro(validarEstadoGrade({ grades: [], pool: {} }))).toBe("lista de matérias inválida");
        expect(validarEstadoGrade({ grades: [], pool: lista(201) }).ok).toBe(false); // C2
        const r = validarEstadoGrade({ grades: [], pool: lista(200) }); // ambas falsas
        expect(r.ok && r.estado.pool).toHaveLength(200);
        // itens: não string (L48) e malformado (L50) são recusados; duplicados somem (L51)
        expect(validarEstadoGrade({ grades: [], pool: [1] }).ok).toBe(false);
        expect(validarEstadoGrade({ grades: [], pool: ["FGA 0060"] }).ok).toBe(false);
        const dup = validarEstadoGrade({ grades: [], pool: ["fga0060", " FGA0060 ", "MAT0025"] });
        expect(dup.ok && dup.estado.pool).toEqual(["FGA0060", "MAT0025"]);
    });

    // D3 (L68): !ehObjeto(g) || typeof g.id !== "string" || !g.id || g.id.length > 64
    it("recusa cenário nulo ou com id que não é texto, vazio ou com mais de 64 caracteres", () => {
        const recusa = (g: unknown) => erro(validarEstadoGrade({ grades: [g] }));
        expect(recusa(null)).toBe("cenário inválido"); // C1
        expect(recusa(cenario("a", { id: 1 }))).toBe("cenário inválido"); // C2
        expect(recusa(cenario("a", { id: "" }))).toBe("cenário inválido"); // C3
        expect(recusa(cenario("a".repeat(65)))).toBe("cenário inválido"); // C4
        expect(validarEstadoGrade({ grades: [cenario("a".repeat(64))] }).ok).toBe(true); // todas falsas
    });

    // D4 (L76): !RE_CODIGO.test(c) || typeof idTurma !== "number" || !Number.isInteger(idTurma) || idTurma <= 0; seleção: L72
    it("recusa seleção que não é objeto, com código inválido ou com turma que não é inteiro positivo", () => {
        const sel = (selecao: unknown) => erro(validarEstadoGrade({ grades: [cenario("a", { selecao })] }));
        expect(sel({ "DROP TABLE": 1 })).toBe("seleção inválida"); // C1
        expect(sel({ FGA0060: "10" })).toBe("seleção inválida"); // C2
        expect(sel({ FGA0060: 1.5 })).toBe("seleção inválida"); // C3
        expect(sel({ FGA0060: 0 })).toBe("seleção inválida"); // C4 (limite)
        expect(sel({ FGA0060: 1 })).toBeNull(); // todas falsas (limite)
        // L72: seleção que não é objeto é recusada; vazia é aceita
        expect(sel("x")).toBe("seleção inválida");
        expect(sel([])).toBe("seleção inválida");
        expect(sel({})).toBeNull();
    });

    // D5 (L89): !pool || !prioritarias || !dispensadas
    it("recusa pool, prioritárias ou dispensadas que não sejam lista", () => {
        expect(erro(validarEstadoGrade({ grades: [] }))).toBeNull(); // todas falsas
        expect(erro(validarEstadoGrade({ grades: [], pool: "x" }))).toBe("lista de matérias inválida"); // C1
        expect(erro(validarEstadoGrade({ grades: [], prioritarias: "x" }))).toBe("lista de matérias inválida"); // C2
        expect(erro(validarEstadoGrade({ grades: [], dispensadas: "x" }))).toBe("lista de matérias inválida"); // C3
    });

    // D6 (L95): typeof bruto.activeId === "string" && ids.has(bruto.activeId)
    it("mantém o activeId existente; senão usa o primeiro cenário (ou null sem cenários)", () => {
        const ativo = (activeId: unknown) => {
            const r = validarEstadoGrade({ grades: [cenario("a"), cenario("b")], activeId });
            return r.ok ? r.estado.activeId : null;
        };
        expect(ativo("b")).toBe("b"); // C1 e C2 verdadeiras
        expect(ativo(7)).toBe("a"); // C1 falsa
        expect(ativo("inexistente")).toBe("a"); // C2 falsa
        const vazio = validarEstadoGrade({ grades: [] }); // sem cenários: `?? null`
        expect(vazio.ok && vazio.estado.activeId).toBeNull();
    });

    // D8 (L128): periodoValido(p) && !manter.has(p) && p < atual
    it("ignora período mal formado ao sinalizar o que apagar", () => {
        // "2025-1" é menor que o atual na ordem das strings: só a C1 o exclui.
        expect(periodosParaApagar(["2025-1", "2025.1"], "2026.2")).toEqual(["2025.1"]);
    });
});

describe("decisões simples", () => {
    // L71, L82
    it("nome que não é texto ou em branco vira 'Grade'; nome longo é cortado em 40", () => {
        const nome = (extra: Record<string, unknown>) => {
            const r = validarEstadoGrade({ grades: [cenario("a", extra)] });
            return r.ok ? r.estado.grades[0].nome : null;
        };
        expect(nome({ nome: 5 })).toBe("Grade");
        expect(nome({ nome: "   " })).toBe("Grade");
        expect(nome({ nome: "x".repeat(41) })).toBe("x".repeat(40));
    });

    // L91, L102, L104
    it("turnos filtrados, na ordem M, T, N e sem repetição; só false desliga incluirCursando", () => {
        const prefs = (extra: Record<string, unknown>) => {
            const r = validarEstadoGrade({ grades: [], ...extra });
            return r.ok ? r.estado : null;
        };
        expect(prefs({ turnos: ["N", "M"] })?.turnos).toEqual(["M", "N"]);
        expect(prefs({ turnos: ["T", "T", "M"] })?.turnos).toEqual(["M", "T"]);
        expect(prefs({ turnos: [] })?.turnos).toEqual(["M", "T", "N"]);
        expect(prefs({ turnos: ["X"] })?.turnos).toEqual(["M", "T", "N"]);
        expect(prefs({ incluirCursando: false })?.incluirCursando).toBe(false);
        expect(prefs({ incluirCursando: "false" })?.incluirCursando).toBe(true);
    });
});

// ---------------------------------------------------------------------------
// Complemento caixa-preta: classes de equivalência e valores-limite do contrato.
// Lacunas que a caixa-branca deixou: origens válidas, limites do tamanho do
// código, status/mensagem dos erros e limites dos períodos.
// ---------------------------------------------------------------------------
describe("complemento caixa-preta", () => {
    // V10
    it("aceita as três origens válidas", () => {
        for (const origem of ["usuario", "opcao-solver", "darcy"]) {
            const r = validarEstadoGrade({ grades: [cenario("a", { origem })] });
            expect(r.ok && r.estado.grades[0].origem).toBe(origem);
        }
    });

    // V8, I9, I10, I11
    it("código aceita de 3 a 12 caracteres (limites 2, 3, 12 e 13)", () => {
        const pool = (c: string) => validarEstadoGrade({ grades: [], pool: [c] }).ok;
        expect(pool("AB")).toBe(false);
        expect(pool("ABC")).toBe(true);
        expect(pool("A".repeat(12))).toBe(true);
        expect(pool("A".repeat(13))).toBe(false);
        expect(pool("FGA-0060")).toBe(false);
    });

    // I3, I4, S2
    it("erros de grades têm status 400 e mensagem", () => {
        const ausente = validarEstadoGrade({});
        expect(!ausente.ok && ausente.status).toBe(400);
        expect(erro(ausente)).toBe("grades inválido");
        const muitas = validarEstadoGrade({
            grades: Array.from({ length: MAX_CENARIOS + 1 }, (_, i) => cenario(String(i))),
        });
        expect(!muitas.ok && muitas.status).toBe(400);
        expect(erro(muitas)).toContain(`${MAX_CENARIOS}`);
    });

    // V19, I20; D7 (L113) caso 2: período numérico
    it("períodos .1 a .4 são válidos e o verão recua no mesmo ano; .0, .5, sobras e tipos errados não", () => {
        for (const p of ["2026.1", "2026.2", "2026.3", "2026.4"]) expect(periodoValido(p)).toBe(true);
        expect(periodoAnterior("2026.3")).toBe("2026.2");
        expect(periodoAnterior("2026.4")).toBe("2026.3");
        for (const p of ["2026.0", "2026.5", "202.1", "20261.1", "2026.1 ", " 2026.1", "2026.10", "abcd.1"]) {
            expect(periodoValido(p)).toBe(false);
        }
        for (const p of [undefined, 2026.1, {}, []]) expect(periodoValido(p)).toBe(false);
    });
});
