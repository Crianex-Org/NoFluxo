/**
 * Nomes das matérias citadas numa resposta da Darcy (services/chat/nomes_materias.ts):
 * o chip do chat mostra o nome, não só o código. Caso real (29/11/2026): nas telas
 * /assistente e Montador de Grade, "dicas de disciplinas" vinham só com os códigos.
 */

var mockIn = jest.fn();
var mockEq = jest.fn();
var mockFrom = jest.fn();
jest.mock("../src/supabase_wrapper", () => ({
    SupabaseWrapper: {
        get: () => ({
            from: (tabela: string) => {
                mockFrom(tabela);
                return {
                    select: () => ({
                        eq: (...a: unknown[]) => {
                            mockEq(...a);
                            return { in: (...b: unknown[]) => mockIn(...b) };
                        },
                    }),
                };
            },
        }),
    },
}));

import { MAX_CODIGOS_NOMES, codigosDoTexto, nomesDasMaterias } from "../src/services/chat/nomes_materias";

beforeEach(() => {
    jest.clearAllMocks();
});

describe("codigosDoTexto", () => {
    it("acha os códigos no padrão do chip, sem repetir", () => {
        expect(codigosDoTexto("Faça CIC0287 e MAT0025; depois CIC0287 de novo, ou FGA0138.")).toEqual(["CIC0287", "MAT0025", "FGA0138"]);
    });

    it("ignora o que não é código", () => {
        expect(codigosDoTexto("cic0287, CI0287, CIC02871, 2026.2 e ABCDE1234")).toEqual([]);
    });

    it("corta no teto", () => {
        const texto = Array.from({ length: MAX_CODIGOS_NOMES + 5 }, (_, i) => `MAT${String(1000 + i)}`).join(" ");
        expect(codigosDoTexto(texto)).toHaveLength(MAX_CODIGOS_NOMES);
    });
});

describe("nomesDasMaterias", () => {
    it("busca só os códigos da resposta, numa consulta, e devolve código -> nome", async () => {
        mockIn.mockResolvedValue({
            data: [
                { codigo_materia: "CIC0287", nome_materia: "REDES NEURAIS ARTIFICIAIS E APRENDIZAGEM PROFUNDA" },
                { codigo_materia: "MAT0025", nome_materia: "CÁLCULO 1" },
            ],
            error: null,
        });
        const nomes = await nomesDasMaterias("Recomendo CIC0287 e MAT0025.", "unb");
        expect(mockFrom).toHaveBeenCalledWith("materias");
        expect(mockEq).toHaveBeenCalledWith("universidade", "unb");
        expect(mockIn).toHaveBeenCalledTimes(1);
        expect(mockIn).toHaveBeenCalledWith("codigo_materia", ["CIC0287", "MAT0025"]);
        expect(nomes).toEqual({ CIC0287: "REDES NEURAIS ARTIFICIAIS E APRENDIZAGEM PROFUNDA", MAT0025: "CÁLCULO 1" });
    });

    it("código repetido no catálogo fica com o primeiro nome não vazio", async () => {
        mockIn.mockResolvedValue({
            data: [
                { codigo_materia: "CIC0004", nome_materia: "" },
                { codigo_materia: "CIC0004", nome_materia: "ALGORITMOS E PROGRAMAÇÃO DE COMPUTADORES" },
                { codigo_materia: "CIC0004", nome_materia: "OUTRO NOME" },
            ],
            error: null,
        });
        expect(await nomesDasMaterias("CIC0004", "unb")).toEqual({ CIC0004: "ALGORITMOS E PROGRAMAÇÃO DE COMPUTADORES" });
    });

    it("resposta sem código não consulta o banco", async () => {
        expect(await nomesDasMaterias("Qual área te interessa?", "unb")).toEqual({});
        expect(await nomesDasMaterias(undefined, "unb")).toEqual({});
        expect(mockFrom).not.toHaveBeenCalled();
    });

    it("erro do banco degrada para vazio (o chip mostra o código)", async () => {
        mockIn.mockResolvedValueOnce({ data: null, error: { message: "timeout" } });
        expect(await nomesDasMaterias("CIC0287", "unb")).toEqual({});
        mockIn.mockRejectedValueOnce(new Error("rede"));
        expect(await nomesDasMaterias("CIC0287", "unb")).toEqual({});
    });
});
