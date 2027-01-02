import { calcularModuloLivre, filtrarEquivalenciasDoContexto, integralizadasDe } from "../src/services/agente/modulo_livre_cursado";
import { expressaoDeEquivalencia, parseExpressaoTextual } from "../src/utils/expressao_logica";

const catalogo = new Map([
    ["MUS0001", { nome: "CANTO", cargaHoraria: 30 }],
    ["ECO0001", { nome: "ECONOMIA", cargaHoraria: 60 }],
]);
const calcular = (disciplinas: object[], matriz: string[], equivalencias: any[] = []) =>
    calcularModuloLivre(integralizadasDe(disciplinas), new Set(matriz), equivalencias, catalogo);

describe("módulo livre cursado", () => {
    test("soma só o que está fora da matriz e integralizado", () => {
        const r = calcular(
            [
                { codigo: "OBR0001", status: "APR", carga_horaria: 60 },
                { codigo: "MUS0001", status: "APR" },
                { codigo: "ECO0001", status: "CUMP" },
                { codigo: "ART0001", status: "MATR", carga_horaria: 60 },
                { codigo: "ART0002", status: "REP", carga_horaria: 60 },
            ],
            ["OBR0001"]
        );
        expect(r.horasCursadas).toBe(90);
        expect(r.disciplinas.map((d) => d.codigo)).toEqual(["MUS0001", "ECO0001"]);
    });

    test("equivalência com a matriz não é módulo livre; incompleta é", () => {
        const cursou = [{ codigo: "MUS0001", status: "APR" }, { codigo: "ECO0001", status: "APR" }];
        expect(calcular(cursou, ["OBR0001"], ["MUS0001"]).disciplinas.map((d) => d.codigo)).toEqual(["ECO0001"]);
        const incompleta = { operador: "E", condicoes: ["MUS0001", "XXX0001"] };
        expect(calcular(cursou, ["OBR0001"], [incompleta]).horasCursadas).toBe(90);
    });

    test("respeita o par codigo_equivalente do histórico e não conta duas vezes no mesmo período", () => {
        const r = calcular(
            [
                { codigo: "OBR0001", status: "CUMP", codigo_equivalente: "MUS0001" },
                { codigo: "MUS0001", status: "APR" },
                { codigo: "ECO0001", status: "APR", ano_periodo: "2024.1" },
                { codigo: "ECO0001", status: "APR", ano_periodo: "2024.1" },
            ],
            ["OBR0001"]
        );
        expect(r.horasCursadas).toBe(60);
    });

    test("repetível aprovada em períodos diferentes soma cada vez", () => {
        const r = calcular(
            [
                { codigo: "ECO0001", status: "APR", ano_periodo: "2024.1" },
                { codigo: "ECO0001", status: "APR", ano_periodo: "2024.2" },
            ],
            ["OBR0001"]
        );
        expect(r.horasCursadas).toBe(120);
        expect(r.disciplinas.map((d) => d.periodo)).toEqual(["2024.1", "2024.2"]);
    });

    test("sem carga horária conhecida fica fora da soma e é informada; créditos viram horas", () => {
        expect(calcular([{ codigo: "ZZZ0001", status: "APR" }], ["OBR0001"])).toEqual({
            horasCursadas: 0,
            disciplinas: [],
            semCargaHoraria: ["ZZZ0001"],
        });
        expect(calcular([{ codigo: "ZZZ0001", status: "APR", creditos: 2 }], []).horasCursadas).toBe(30);
    });
});

describe("expressão de equivalência nos formatos do frontend", () => {
    const cursou = (expr: any, codigos: string[]) =>
        calcularModuloLivre(
            codigos.map((codigo) => ({ codigo, cargaHoraria: 60 })),
            new Set(["OBR0001"]),
            [expr],
            new Map()
        ).disciplinas.map((d) => d.codigo);

    test("texto com OU, E e parênteses", () => {
        expect(parseExpressaoTextual("( AAA0001 E BBB0001 ) OU CCC0001")).toEqual({
            operador: "OU",
            condicoes: [{ operador: "E", condicoes: ["AAA0001", "BBB0001"] }, "CCC0001"],
        });
        expect(parseExpressaoTextual("AAA0001 E ")).toBeNull();
        expect(parseExpressaoTextual("AAA0001 OU ")).toBe("AAA0001");
        expect(parseExpressaoTextual("  ")).toBeNull();
    });

    test("legado { materias, operador }, sem operador = OU", () => {
        expect(expressaoDeEquivalencia({ materias: ["aaa0001", "BBB0001"], operador: "E" })).toEqual({
            operador: "E",
            condicoes: ["AAA0001", "BBB0001"],
        });
        expect(cursou(expressaoDeEquivalencia({ materias: ["AAA0001", "BBB0001"] }), ["BBB0001", "LIV0001"])).toEqual(["LIV0001"]);
        expect(expressaoDeEquivalencia(JSON.stringify({ materias: ["AAA0001"] }))).toEqual({ operador: "OU", condicoes: ["AAA0001"] });
    });

    test("string textual na expressao_logica e fallback para expressao_original", () => {
        expect(cursou(expressaoDeEquivalencia('"AAA0001 OU BBB0001"'), ["BBB0001"])).toEqual([]);
        expect(cursou(expressaoDeEquivalencia(null, "AAA0001 OU BBB0001"), ["AAA0001"])).toEqual([]);
        expect(cursou(expressaoDeEquivalencia("{quebrado", "AAA0001"), ["AAA0001"])).toEqual([]);
        expect(expressaoDeEquivalencia({ outro: 1 }, null)).toBeNull();
    });
});

describe("filtrarEquivalenciasDoContexto (espelho do frontend)", () => {
    const hoje = new Date(2026, 11, 4);
    const linha = (id: number, extra: Record<string, unknown>) => ({ id_materia: id, tag: "", ...extra });

    test("curso+currículo > curso > global, por matéria", () => {
        const linhas = [
            linha(1, { id_curso: 10, curriculo: "8117/-2 - 2018.2", tag: "a" }),
            linha(1, { id_curso: 10, curriculo: null, tag: "b" }),
            linha(1, { id_curso: null, curriculo: null, tag: "c" }),
            linha(2, { id_curso: 10, curriculo: "", tag: "d" }),
            linha(2, { id_curso: null, tag: "e" }),
            linha(3, { id_curso: null, tag: "f" }),
            linha(4, { id_curso: 99, tag: "g" }),
        ];
        const tags = filtrarEquivalenciasDoContexto(linhas, 10, " 8117/-2 - 2018.2 ", hoje).map((l) => l.tag);
        expect(tags).toEqual(["a", "d", "f"]);
    });

    test("vigência futura sai antes da escolha do contexto", () => {
        const linhas = [
            linha(1, { id_curso: 10, data_vigencia: "2027-01-01", tag: "futura" }),
            linha(1, { id_curso: null, data_vigencia: "2026-12-04T00:00:00", tag: "global" }),
        ];
        expect(filtrarEquivalenciasDoContexto(linhas, 10, "X", hoje).map((l) => l.tag)).toEqual(["global"]);
    });
});
