/**
 * `parseFluxograma` só devolve como "em curso" as matrículas (MATR) do período
 * em curso — mesma regra de `resumirDisciplinas` no frontend (/perfil).
 *
 * Antes, toda MATR entrava: uma matrícula que ficou sem consolidação num
 * semestre passado inflava o semestre corrente do plano de formatura, descontava
 * horas e fazia o plano pular o semestre (offsetSemestre).
 */
import { parseFluxograma } from "../src/services/plano_formatura.service";

type Linha = Record<string, unknown>;

const fluxo = (...linhas: Linha[]) => JSON.stringify({ dados_fluxograma: [linhas] });
const d = (codigo: string, status: string, ano_periodo: string | null, extra: Linha = {}): Linha => ({
    codigo,
    status,
    ano_periodo,
    tipo_dado: "Disciplina Regular",
    ...extra,
});
const emCurso = (s: string) => parseFluxograma(s).currentSemester.map((m) => m.codigo).sort();

describe("parseFluxograma — matrículas em curso", () => {
    it("só conta as MATR do período mais recente", () => {
        const s = fluxo(d("ANT001", "MATR", "2025.2"), d("ATU001", "MATR", "2026.2"), d("ATU002", "MATR", "2026.2"));
        expect(emCurso(s)).toEqual(["ATU001", "ATU002"]);
    });

    it("MATR sem período não conta quando há MATR datada", () => {
        expect(emCurso(fluxo(d("SEM001", "MATR", null), d("ATU001", "MATR", "2026.2")))).toEqual(["ATU001"]);
    });

    it("sem nenhuma MATR datada (dado legado), as MATR sem período são as em curso", () => {
        expect(emCurso(fluxo(d("SEM001", "MATR", ""), d("SEM002", "MATR", null)))).toEqual(["SEM001", "SEM002"]);
        expect(emCurso(fluxo(d("SEM001", "MATR", null), d("SEM001", "APR", "2025.1")))).toEqual([]);
    });

    it("ignora linhas 'Disciplina Pendente' (inclusive 'Matriculado em Equivalente')", () => {
        const s = fluxo(d("ATU001", "MATR", "2026.2"), d("MAT999", "MATR", "", { tipo_dado: "Disciplina Pendente" }));
        expect(emCurso(s)).toEqual(["ATU001"]);
    });

    it("MATR mais recente é sobra quando um semestre regular posterior já tem menção", () => {
        const s = fluxo(d("VEL001", "MATR", "2025.1"), d("NOV001", "APR", "2025.2", { mencao: "MS" }));
        expect(emCurso(s)).toEqual([]);
    });

    it("menção num período de verão (.3) não prova que a MATR é sobra", () => {
        const s = fluxo(d("ATU001", "MATR", "2026.2"), d("VER001", "APR", "2026.3"));
        // 2026.3 é posterior em ordem, mas não é semestre regular: não prova sobra.
        expect(emCurso(s)).toEqual(["ATU001"]);
    });

    it("mesma matéria em duas linhas MATR conta uma vez", () => {
        expect(emCurso(fluxo(d("ATU001", "MATR", "2026.2"), d("ATU001", "MATR", "2026.2")))).toEqual(["ATU001"]);
    });

    it("par matriz/equivalente conta uma vez", () => {
        const s = fluxo(
            d("MAT001", "MATR", "2026.2", { codigo_equivalente: "EQV001" }),
            d("EQV001", "MATR", "2026.2")
        );
        expect(emCurso(s)).toEqual(["MAT001"]);
    });

    it("aprovação no mesmo período ou sem período (CUMP) tira a matrícula", () => {
        expect(emCurso(fluxo(d("ATU001", "MATR", "2026.2"), d("ATU001", "CUMP", null)))).toEqual([]);
        expect(emCurso(fluxo(d("ATU001", "MATR", "2026.2"), d("ATU001", "APR", "2026.2")))).toEqual([]);
    });

    it("aprovação de período anterior (repetível) mantém a matrícula atual", () => {
        expect(emCurso(fluxo(d("EXT001", "APR", "2025.2"), d("EXT001", "MATR", "2026.2")))).toEqual(["EXT001"]);
    });

    it("completed conta APR/CUMP/DISP (mesma regra do fluxograma)", () => {
        const { completed } = parseFluxograma(
            fluxo(d("A1", "APR", "2025.1"), d("A2", "CUMP", null), d("A3", "REP", "2025.1"), d("A4", "DISP", "2026.2"))
        );
        expect([...completed].sort()).toEqual(["A1", "A2", "A4"]);
    });

    it("dispensas (DISP) não voltam como pendentes — caso real ECL0014/ENC0035/EPR0068", () => {
        const { completed } = parseFluxograma(
            fluxo(d("ECL0014", "DISP", "2026.2"), d("ENC0035", "DISP", "2026.2"), d("EPR0068", "DISP", "2026.2"))
        );
        expect([...completed].sort()).toEqual(["ECL0014", "ENC0035", "EPR0068"]);
    });

    it("preserva turma/professor da matrícula", () => {
        const [m] = parseFluxograma(
            fluxo(d("ATU001", "MATR", "2026.2", { turma: " 01 ", professor: " Fulano ", nome: "X", creditos: 4 }))
        ).currentSemester;
        expect(m).toMatchObject({ codigo: "ATU001", turma: "01", professor: "Fulano", creditos: 4, ano_periodo: "2026.2" });
    });
});
